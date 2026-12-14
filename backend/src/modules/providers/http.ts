import type { Provider } from "./config.js";
import { Failure } from "../../platform/failure.js";
import { Bulkhead, CircuitBreaker } from "../../platform/resilience.js";

export class ProviderFailure extends Failure {
  constructor(readonly providerStatus: number, readonly retrySeconds: number) {
    super(
      providerStatus === 429 ? 429 : 502,
      providerStatus === 429 ? "provider_throttled" : "provider_failed",
      providerStatus === 429 ? "The provider asked us to wait before trying again." : "The provider request could not be confirmed.",
      providerStatus === 429 || providerStatus >= 500,
    );
  }
}

export function allowedUrl(provider: Provider, path: string): URL {
  const url = new URL(path, provider === "google" ? "https://gmail.googleapis.com" : "https://graph.microsoft.com");
  const roots = provider === "google" ? ["https://gmail.googleapis.com/gmail/v1/users/me/", "https://www.googleapis.com/calendar/v3/"] : ["https://graph.microsoft.com/v1.0/me/"];
  if (url.username || url.password || url.hash || !(roots.some((root) => url.href.startsWith(root)) || (provider === "microsoft" && url.origin === "https://graph.microsoft.com" && /^\/v1\.0\/subscriptions(?:\/[a-zA-Z0-9-]+)?$/.test(url.pathname) && !url.search))) {
    throw new Error("Provider URL is outside its allowed API boundary.");
  }
  return url;
}

export function retrySeconds(value: string | null, now = Date.now()): number {
  if (!value) return 60;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - now) / 1000);
  return Number.isFinite(seconds) ? Math.max(1, Math.min(3600, seconds)) : 60;
}

export class ProviderHttp {
  private readonly breakers: Record<Provider, CircuitBreaker>;
  private readonly bulkheads: Record<Provider, Bulkhead>;

  constructor(readonly fetcher: typeof fetch = fetch) {
    this.breakers = {
      google: new CircuitBreaker({ name: "provider:google", failureThreshold: 5, cooldownMs: 30_000, halfOpenMaxCalls: 2 }),
      microsoft: new CircuitBreaker({ name: "provider:microsoft", failureThreshold: 5, cooldownMs: 30_000, halfOpenMaxCalls: 2 }),
    };
    this.bulkheads = {
      google: new Bulkhead("provider:google", 16, 32),
      microsoft: new Bulkhead("provider:microsoft", 16, 32),
    };
  }

  async request(provider: Provider, token: string, path: string, method = "GET", body?: unknown, etag?: string): Promise<unknown> {
    const targetUrl = allowedUrl(provider, path);
    return this.bulkheads[provider].run(() =>
      this.breakers[provider].execute(async () => {
        const response = await this.fetcher(targetUrl, {
          method,
          redirect: "error",
          signal: AbortSignal.timeout(8_500),
          headers: {
            ...(etag ? { "if-match": etag } : {}),
            authorization: `Bearer ${token}`,
            ...(provider === "microsoft" ? { Prefer: 'IdType="ImmutableId", outlook.body-content-type="text", outlook.timezone="UTC"' } : {}),
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        if (!response.ok) {
          await response.body?.cancel();
          const failure = new ProviderFailure(response.status, retrySeconds(response.headers.get("retry-after")));
          if (response.status >= 500) throw failure;
          return { __clientFailure: failure };
        }
        if (response.status === 202 || response.status === 204) {
          await response.body?.cancel();
          return { accepted: true };
        }
        const reader = response.body?.getReader();
        if (!reader) throw new ProviderFailure(502, 10);
        const chunks: Uint8Array[] = [];
        let bytes = 0;
        try {
          for (;;) {
            const part = await reader.read();
            if (part.done) break;
            bytes += part.value.length;
            if (bytes > 2_097_152) throw new Failure(502, "provider_response_too_large", "Provider response limit exceeded.");
            chunks.push(part.value);
          }
        } finally {
          await reader.cancel();
          reader.releaseLock();
        }
        try {
          const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          return value;
        } catch {
          throw new ProviderFailure(502, 10);
        }
      }).then((result) => {
        if (typeof result === "object" && result !== null && "__clientFailure" in result) {
          throw (result as { __clientFailure: ProviderFailure }).__clientFailure;
        }
        return result;
      }),
    );
  }
}
