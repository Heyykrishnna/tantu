import assert from "node:assert/strict";
import test from "node:test";
import { SingleflightCache } from "../src/platform/cache.js";
import { Failure } from "../src/platform/failure.js";
import {
  ObservabilityRegistry,
  cleanRoute,
  traceContext,
} from "../src/platform/observability.js";
import {
  readLimit,
  decodeCursor,
  encodeCursor,
  pageRows,
} from "../src/platform/pagination.js";
import { object } from "../src/platform/value.js";

for (const [raw, expected] of [
  ["/api/v1/workspaces/123e4567-e89b-12d3-a456-426614174000/tasks", "/api/v1/workspaces/:uuid/tasks"],
  ["/api/v1/workspaces/123e4567-e89b-12d3-a456-426614174000/tasks/999?limit=25", "/api/v1/workspaces/:uuid/tasks/:id"],
  ["/api/v1/audit-exports/" + "a".repeat(64), "/api/v1/audit-exports/:hash"],
  ["/health/live", "/health/live"],
] as const) {
  test(`cleanRoute scrubs cardinals in ${raw}`, () => {
    assert.equal(cleanRoute(raw), expected);
  });
}

test("traceContext parses valid incoming traceparent and spawns child span", () => {
  const incoming = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
  const parsed = traceContext(incoming);
  assert.equal(parsed.traceId, "4bf92f3577b34da6a3ce929d0e0e4736");
  assert.match(parsed.traceparent, /^00-4bf92f3577b34da6a3ce929d0e0e4736-[a-f0-9]{16}-01$/);
  assert.notEqual(parsed.spanId, "00f067aa0ba902b7");
});

for (const badTrace of [undefined, "", "invalid", "01-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", "bad-len"]) {
  test(`traceContext generates fresh root trace for header=${String(badTrace)}`, () => {
    const ctx = traceContext(badTrace);
    assert.match(ctx.traceparent, /^00-[a-f0-9]{32}-[a-f0-9]{16}-01$/);
  });
}

test("ObservabilityRegistry tracks request latency percentiles, errors, cache, DB, and circuits", () => {
  const obs = new ObservabilityRegistry();
  for (let i = 1; i <= 20; i++) {
    obs.recordRequest("/api/v1/tasks", i === 20 ? 500 : 200, i * 2);
  }
  obs.recordRequest("/api/v1/tasks", 429, 3);
  obs.recordCacheAccess(true);
  obs.recordCacheAccess(true);
  obs.recordCacheAccess(false);
  obs.recordDbQuery(10);
  obs.recordDbQuery(50);
  obs.recordCircuitState("google", "open");

  const slo = obs.sloSummary();
  assert.equal(slo.totalRequests, 21);
  assert.equal(slo.failedRequests, 1);
  assert.equal(slo.rateLimitedCount, 1);
  assert.ok(slo.p50LatencyMs > 0);
  assert.ok(slo.p95LatencyMs >= slo.p50LatencyMs);
  assert.ok(slo.p99LatencyMs >= slo.p95LatencyMs);
  assert.equal(slo.cacheHitRate, 0.6667);
  assert.equal(obs.dbPercentiles().p95Ms, 50);
  assert.equal(obs.circuitStates().google, "open");
});

test("SingleflightCache validates positive TTL", () => {
  assert.throws(() => new SingleflightCache({ ttlMs: 0 }));
  assert.throws(() => new SingleflightCache({ ttlMs: -10 }));
});

test("SingleflightCache coalesces concurrent loader calls (anti-stampede)", async () => {
  const cache = new SingleflightCache<string>({ ttlMs: 5000, jitterRatio: 0 });
  let executions = 0;
  const results = await Promise.all(
    Array.from({ length: 10 }, () =>
      cache.getOrLoad("k1", async () => {
        executions++;
        await new Promise((r) => setTimeout(r, 15));
        return "computed";
      }),
    ),
  );
  assert.equal(executions, 1);
  assert.ok(results.every((v) => v === "computed"));
  const second = await cache.getOrLoad("k1", async () => {
    executions++;
    return "recomputed";
  });
  assert.equal(second, "computed");
  assert.equal(executions, 1);
});

test("SingleflightCache stores negative cache entries for undefined values and expires properly", async () => {
  const events: boolean[] = [];
  const cache = new SingleflightCache<string>({
    ttlMs: 1000,
    negativeTtlMs: 25,
    jitterRatio: 0,
    onAccess: (hit) => events.push(hit),
  });
  let loads = 0;
  const loader = async () => {
    loads++;
    return undefined;
  };
  assert.equal(await cache.getOrLoad("missing", loader, true), undefined);
  assert.equal(await cache.getOrLoad("missing", loader, true), undefined);
  assert.equal(loads, 1);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(await cache.getOrLoad("missing", loader, true), undefined);
  assert.equal(loads, 2);
  assert.deepEqual(events, [false, true, false]);
});

test("SingleflightCache evicts LRU entry when exceeding maxEntries and supports invalidatePrefix", () => {
  const cache = new SingleflightCache<number>({ ttlMs: 10_000, maxEntries: 2, jitterRatio: 0 });
  cache.set("ws1:a", 1, 0);
  cache.set("ws1:b", 2, 0);
  assert.equal(cache.get("ws1:a", 10).hit, true);
  cache.set("ws2:c", 3, 20);
  assert.equal(cache.size, 2);
  assert.equal(cache.get("ws1:b", 30).hit, false);
  assert.equal(cache.invalidatePrefix("ws1:"), 1);
  assert.equal(cache.size, 1);
  cache.clear();
  assert.equal(cache.size, 0);
});

for (const [raw, fallback, max, expectVal] of [
  [undefined, 25, 100, 25],
  [1, 25, 100, 1],
  ["50", 25, 100, 50],
  [100, 25, 100, 100],
] as const) {
  test(`readLimit accepts valid input raw=${String(raw)}`, () => {
    assert.equal(readLimit(raw, fallback, max), expectVal);
  });
}

for (const invalidLimit of [0, -1, 101, 1.5, "0", "abc", "105"]) {
  test(`readLimit rejects invalid input ${String(invalidLimit)}`, () => {
    assert.throws(
      () => readLimit(invalidLimit, 25, 100),
      (err: unknown) => err instanceof Failure && err.statusCode === 400 && err.code === "invalid_pagination",
    );
  });
}

test("encodeCursor / decodeCursor roundtrips string and number cursor payloads", () => {
  const token = encodeCursor({ createdAt: "2026-11-01T00:00:00Z", id: "123", rank: 4 });
  const decoded = decodeCursor<{ createdAt: string; id: string; rank: number }>(token);
  assert.deepEqual(decoded, { createdAt: "2026-11-01T00:00:00Z", id: "123", rank: 4 });
  assert.equal(decodeCursor(undefined), null);
});

for (const badToken of [
  "not-json!!!",
  "x".repeat(513),
  Buffer.from("[]").toString("base64url"),
  Buffer.from("{}").toString("base64url"),
  Buffer.from('{"nested":{"a":1}}').toString("base64url"),
  Buffer.from('{"flag":true}').toString("base64url"),
]) {
  test(`decodeCursor rejects malformed token (${badToken.slice(0, 12)}...)`, () => {
    assert.throws(
      () => decodeCursor(badToken),
      (err: unknown) => err instanceof Failure && err.statusCode === 400 && err.code === "invalid_cursor",
    );
  });
}

test("pageRows slices to limit and omits nextCursor on final page", () => {
  const rows = [
    { id: "1", v: 1 },
    { id: "2", v: 2 },
    { id: "3", v: 3 },
  ];
  const hasMorePage = pageRows(rows, 2, (r) => ({ id: r.id }));
  assert.equal(hasMorePage.items.length, 2);
  assert.equal(hasMorePage.hasMore, true);
  assert.ok(hasMorePage.nextCursor);
  assert.deepEqual(decodeCursor(hasMorePage.nextCursor), { id: "2" });

  const finalPage = pageRows(rows.slice(0, 2), 2, (r) => ({ id: r.id }));
  assert.equal(finalPage.items.length, 2);
  assert.equal(finalPage.hasMore, false);
  assert.equal(finalPage.nextCursor, null);
});

for (const badVal of [null, "str", 123, [], true]) {
  test(`value.object throws 400 Failure on ${JSON.stringify(badVal)}`, () => {
    assert.throws(
      () => object(badVal),
      (err: unknown) => err instanceof Failure && err.statusCode === 400 && err.code === "validation_failed",
    );
  });
}
