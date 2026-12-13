import { randomUUID } from "node:crypto";
import type { CircuitState } from "./resilience.js";

export interface RouteMetricSummary {
  readonly route: string;
  readonly count: number;
  readonly errors5xx: number;
  readonly errors4xx: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
}

export interface SloSummary {
  readonly targetAvailability: number;
  readonly errorBudgetMinutes: number;
  readonly observedAvailability: number;
  readonly burnRate: number;
  readonly totalRequests: number;
  readonly failedRequests: number;
  readonly p50LatencyMs: number;
  readonly p95LatencyMs: number;
  readonly p99LatencyMs: number;
  readonly rateLimitedCount: number;
  readonly cacheHitRate: number;
}

class LatencyWindow {
  private readonly samples: number[] = [];
  private cursor = 0;

  constructor(private readonly maxSamples = 512) {}

  record(durationMs: number): void {
    const clamped = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
    if (this.samples.length < this.maxSamples) {
      this.samples.push(clamped);
      return;
    }
    this.samples[this.cursor] = clamped;
    this.cursor = (this.cursor + 1) % this.maxSamples;
  }

  percentile(q: number): number {
    if (!this.samples.length) return 0;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
    return Number((sorted[index] ?? 0).toFixed(2));
  }
}

export function cleanRoute(rawPath: string): string {
  const pathOnly = rawPath.split("?")[0] ?? "/";
  return pathOnly
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "/:uuid")
    .replace(/\/[0-9a-f]{64}/gi, "/:hash")
    .replace(/\/\d+(?=\/|$)/g, "/:id");
}

export function traceContext(header: string | undefined): { traceId: string; spanId: string; traceparent: string } {
  if (header) {
    const match = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/i.exec(header.trim());
    if (match?.[1] && match[2]) {
      const traceId = match[1].toLowerCase();
      const spanId = randomUUID().replace(/-/g, "").slice(0, 16);
      return { traceId, spanId, traceparent: `00-${traceId}-${spanId}-01` };
    }
  }
  const traceId = randomUUID().replace(/-/g, "");
  const spanId = randomUUID().replace(/-/g, "").slice(0, 16);
  return { traceId, spanId, traceparent: `00-${traceId}-${spanId}-01` };
}

export class ObservabilityRegistry {
  private readonly startedAt = Date.now();
  private totalRequests = 0;
  private failed5xx = 0;
  private rateLimited = 0;
  private cacheHits = 0;
  private cacheMisses = 0;
  private readonly globalLatency = new LatencyWindow(1024);
  private readonly dbLatency = new LatencyWindow(512);
  private readonly routes = new Map<string, { count: number; errors5xx: number; errors4xx: number; window: LatencyWindow }>();
  private readonly circuits = new Map<string, CircuitState>();

  recordRequest(routeTemplate: string, statusCode: number, durationMs: number): void {
    const key = cleanRoute(routeTemplate);
    this.totalRequests += 1;
    if (statusCode >= 500) this.failed5xx += 1;
    if (statusCode === 429) this.rateLimited += 1;
    this.globalLatency.record(durationMs);

    let bucket = this.routes.get(key);
    if (!bucket) {
      if (this.routes.size >= 250) {
        const first = this.routes.keys().next().value;
        if (first !== undefined) this.routes.delete(first);
      }
      bucket = { count: 0, errors5xx: 0, errors4xx: 0, window: new LatencyWindow(256) };
      this.routes.set(key, bucket);
    }
    bucket.count += 1;
    if (statusCode >= 500) bucket.errors5xx += 1;
    else if (statusCode >= 400) bucket.errors4xx += 1;
    bucket.window.record(durationMs);
  }

  recordDbQuery(durationMs: number): void {
    this.dbLatency.record(durationMs);
  }

  recordCacheAccess(hit: boolean): void {
    if (hit) this.cacheHits += 1;
    else this.cacheMisses += 1;
  }

  recordCircuitState(name: string, state: CircuitState): void {
    this.circuits.set(name, state);
  }

  uptimeSeconds(now = Date.now()): number {
    return Math.max(0, Math.floor((now - this.startedAt) / 1000));
  }

  routeSummaries(): RouteMetricSummary[] {
    return Array.from(this.routes.entries()).map(([route, stats]) => ({
      route,
      count: stats.count,
      errors5xx: stats.errors5xx,
      errors4xx: stats.errors4xx,
      p50Ms: stats.window.percentile(0.5),
      p95Ms: stats.window.percentile(0.95),
      p99Ms: stats.window.percentile(0.99),
    }));
  }

  dbPercentiles(): { p50Ms: number; p95Ms: number; p99Ms: number } {
    return {
      p50Ms: this.dbLatency.percentile(0.5),
      p95Ms: this.dbLatency.percentile(0.95),
      p99Ms: this.dbLatency.percentile(0.99),
    };
  }

  circuitStates(): Record<string, CircuitState> {
    return Object.fromEntries(this.circuits.entries());
  }

  sloSummary(targetAvailability = 0.999): SloSummary {
    const errorBudgetFraction = Math.max(1e-9, 1 - targetAvailability);
    const windowMinutes = 30 * 24 * 60;
    const errorRate = this.totalRequests > 0 ? this.failed5xx / this.totalRequests : 0;
    const observedAvailability = Number((1 - errorRate).toFixed(6));
    const burnRate = Number((errorRate / errorBudgetFraction).toFixed(2));
    const cacheTotal = this.cacheHits + this.cacheMisses;
    return {
      targetAvailability,
      errorBudgetMinutes: Number((windowMinutes * errorBudgetFraction).toFixed(2)),
      observedAvailability,
      burnRate,
      totalRequests: this.totalRequests,
      failedRequests: this.failed5xx,
      p50LatencyMs: this.globalLatency.percentile(0.5),
      p95LatencyMs: this.globalLatency.percentile(0.95),
      p99LatencyMs: this.globalLatency.percentile(0.99),
      rateLimitedCount: this.rateLimited,
      cacheHitRate: cacheTotal > 0 ? Number((this.cacheHits / cacheTotal).toFixed(4)) : 1,
    };
  }
}
