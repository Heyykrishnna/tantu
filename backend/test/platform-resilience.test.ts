import assert from "node:assert/strict";
import test from "node:test";
import {
  Bulkhead,
  BulkheadRejectedError,
  CircuitBreaker,
  CircuitOpenError,
  RetryBudget,
  TokenBucketRateLimiter,
  fullJitterDelayMs,
  retryWithBackoff,
} from "../src/platform/resilience.js";

test("CircuitBreaker opens at exact failure threshold and records transitions", async () => {
  const transitions: Array<string> = [];
  const breaker = new CircuitBreaker({
    name: "svc-a",
    failureThreshold: 3,
    cooldownMs: 5000,
    onTransition: (name, from, to) => transitions.push(`${name}:${from}->${to}`),
  });

  for (let i = 0; i < 2; i++) {
    await assert.rejects(
      breaker.execute(async () => {
        throw new Error("boom");
      }, () => 1000 + i),
    );
    assert.equal(breaker.snapshot(1000 + i).state, "closed");
  }

  await assert.rejects(
    breaker.execute(async () => {
      throw new Error("boom3");
    }, () => 1010),
  );
  assert.equal(breaker.snapshot(1010).state, "open");
  assert.deepEqual(transitions, ["svc-a:closed->open"]);

  await assert.rejects(
    breaker.execute(async () => "never", () => 2000),
    (err: unknown) => err instanceof CircuitOpenError && err.retryAfterSeconds === 5,
  );
});

for (const remainingMs of [1, 499, 1000, 1501, 29999]) {
  test(`CircuitOpenError computes ceil retryAfterSeconds for ${remainingMs}ms`, () => {
    const err = new CircuitOpenError("probe", remainingMs);
    assert.equal(err.retryAfterSeconds, Math.max(1, Math.ceil(remainingMs / 1000)));
    assert.equal(err.breakerName, "probe");
    assert.equal(err.name, "CircuitOpenError");
  });
}

test("CircuitBreaker transitions open -> half_open after cooldown and closes after halfOpenMaxCalls", async () => {
  let now = 10_000;
  const breaker = new CircuitBreaker({
    name: "recover",
    failureThreshold: 1,
    cooldownMs: 2000,
    halfOpenMaxCalls: 2,
  });

  await assert.rejects(
    breaker.execute(async () => {
      throw new Error("down");
    }, () => now),
  );
  assert.equal(breaker.snapshot(now).state, "open");

  now += 2000;
  assert.equal(breaker.snapshot(now).state, "half_open");
  assert.equal(await breaker.execute(async () => "ok1", () => now), "ok1");
  assert.equal(breaker.snapshot(now).state, "half_open");
  assert.equal(await breaker.execute(async () => "ok2", () => now), "ok2");
  assert.equal(breaker.snapshot(now).state, "closed");
  assert.equal(breaker.snapshot(now).consecutiveFailures, 0);
});

test("CircuitBreaker re-opens immediately on half_open failure", async () => {
  let now = 5000;
  const breaker = new CircuitBreaker({ name: "flaky", failureThreshold: 2, cooldownMs: 1000 });
  await assert.rejects(breaker.execute(async () => { throw new Error("1"); }, () => now));
  await assert.rejects(breaker.execute(async () => { throw new Error("2"); }, () => now));
  assert.equal(breaker.snapshot(now).state, "open");

  now += 1000;
  assert.equal(breaker.snapshot(now).state, "half_open");
  await assert.rejects(breaker.execute(async () => { throw new Error("3"); }, () => now));
  assert.equal(breaker.snapshot(now).state, "open");
});

test("CircuitBreaker rejects excessive concurrent probes while half_open", async () => {
  let now = 1000;
  const breaker = new CircuitBreaker({
    name: "conc",
    failureThreshold: 1,
    cooldownMs: 1000,
    halfOpenMaxCalls: 1,
  });
  await assert.rejects(breaker.execute(async () => { throw new Error("fail"); }, () => now));
  now += 1500;

  let release!: () => void;
  const inflight = breaker.execute(
    () => new Promise<string>((resolve) => {
      release = () => resolve("done");
    }),
    () => now,
  );

  await assert.rejects(
    breaker.execute(async () => "second", () => now),
    CircuitOpenError,
  );
  release();
  assert.equal(await inflight, "done");
});

test("CircuitBreaker resets consecutiveFailures on closed success", async () => {
  const breaker = new CircuitBreaker({ name: "reset", failureThreshold: 2 });
  await assert.rejects(breaker.execute(async () => { throw new Error("err"); }));
  assert.equal(breaker.snapshot().consecutiveFailures, 1);
  assert.equal(await breaker.execute(async () => 42), 42);
  assert.equal(breaker.snapshot().consecutiveFailures, 0);
});

test("Bulkhead validates constructor arguments", () => {
  assert.throws(() => new Bulkhead("bad", 0));
  assert.throws(() => new Bulkhead("bad", -1));
  assert.throws(() => new Bulkhead("bad", 1, -1));
});

test("Bulkhead enforces maxConcurrent and maxQueued limits cleanly", async () => {
  const bulkhead = new Bulkhead("db", 1, 1);
  let releaseFirst!: () => void;
  const first = bulkhead.run(() => new Promise<string>((r) => { releaseFirst = () => r("first"); }));
  const queued = bulkhead.run(async () => "second");

  assert.equal(bulkhead.stats().active, 1);
  assert.equal(bulkhead.stats().queued, 1);

  await assert.rejects(bulkhead.run(async () => "third"), BulkheadRejectedError);

  releaseFirst();
  assert.equal(await first, "first");
  assert.equal(await queued, "second");
  assert.equal(bulkhead.stats().active, 0);
  assert.equal(bulkhead.stats().queued, 0);
});

test("Bulkhead releases slot even when operation rejects", async () => {
  const bulkhead = new Bulkhead("err", 1, 0);
  await assert.rejects(bulkhead.run(async () => { throw new Error("fail"); }));
  assert.equal(bulkhead.stats().active, 0);
  assert.equal(await bulkhead.run(async () => "recovered"), "recovered");
});

test("RetryBudget enforces maxRatio and minRetriesPerWindow bounds", () => {
  const budget = new RetryBudget({ maxRatio: 0.2, minRetriesPerWindow: 2, windowMs: 60_000 });
  assert.equal(budget.tryConsumeRetry(1000), true);
  assert.equal(budget.tryConsumeRetry(1000), true);
  assert.equal(budget.tryConsumeRetry(1000), false);
  for (let i = 0; i < 15; i++) budget.recordRequest(1000);
  assert.equal(budget.tryConsumeRetry(1000), true);
});

for (let attempt = 0; attempt < 8; attempt++) {
  test(`fullJitterDelayMs stays bounded within [0, maxDelayMs] at attempt ${attempt}`, () => {
    for (const r of [0, 0.25, 0.5, 0.9999]) {
      const delay = fullJitterDelayMs(attempt, 100, 1500, () => r);
      assert.ok(delay >= 0);
      assert.ok(delay <= 1500);
    }
  });
}

test("retryWithBackoff succeeds on retry when predicate and budget allow", async () => {
  let calls = 0;
  const budget = new RetryBudget({ minRetriesPerWindow: 5, maxRatio: 0.2 });
  const result = await retryWithBackoff(
    async () => {
      calls++;
      if (calls < 3) throw new Error("transient");
      return "ok";
    },
    {
      maxAttempts: 4,
      baseDelayMs: 1,
      maxDelayMs: 2,
      budget,
      shouldRetry: (err) => err instanceof Error && err.message === "transient",
    },
  );
  assert.equal(result, "ok");
  assert.equal(calls, 3);
});

test("retryWithBackoff stops immediately when shouldRetry returns false", async () => {
  let calls = 0;
  await assert.rejects(
    retryWithBackoff(
      async () => {
        calls++;
        throw new Error("fatal");
      },
      { maxAttempts: 5, baseDelayMs: 1, maxDelayMs: 2, shouldRetry: () => false },
    ),
  );
  assert.equal(calls, 1);
});

test("retryWithBackoff stops when retryBudget is exhausted", async () => {
  const budget = new RetryBudget({ minRetriesPerWindow: 0, maxRatio: 0 });
  let calls = 0;
  await assert.rejects(
    retryWithBackoff(
      async () => {
        calls++;
        throw new Error("transient");
      },
      { maxAttempts: 5, baseDelayMs: 1, maxDelayMs: 2, budget, shouldRetry: () => true },
    ),
  );
  assert.equal(calls, 1);
});

test("TokenBucketRateLimiter enforces burst capacity, refill, and retryAfterSeconds", () => {
  const limiter = new TokenBucketRateLimiter(3, 1, 10);
  assert.equal(limiter.consume("ip1", 1, 0).allowed, true);
  assert.equal(limiter.consume("ip1", 1, 0).remaining, 1);
  assert.equal(limiter.consume("ip1", 1, 0).allowed, true);
  const blocked = limiter.consume("ip1", 1, 0);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.retryAfterSeconds, 1);

  const refilled = limiter.consume("ip1", 1, 1000);
  assert.equal(refilled.allowed, true);
});

test("TokenBucketRateLimiter evicts oldest bucket above maxKeys", () => {
  const limiter = new TokenBucketRateLimiter(5, 1, 3);
  limiter.consume("k1", 1, 0);
  limiter.consume("k2", 1, 0);
  limiter.consume("k3", 1, 0);
  limiter.consume("k4", 1, 0);
  assert.equal(limiter.consume("k1", 5, 0).allowed, true);
});

for (const [cap, rate, cost, elapsedMs, expectAllowed] of [
  [5, 2, 1, 0, true],
  [5, 2, 5, 0, true],
  [5, 2, 6, 0, false],
  [2, 10, 2, 500, true],
] as const) {
  test(`TokenBucketRateLimiter cap=${cap} rate=${rate} cost=${cost} elapsed=${elapsedMs}`, () => {
    const limiter = new TokenBucketRateLimiter(cap, rate);
    if (elapsedMs > 0 && cap === 2) {
      limiter.consume("user", 1, 0);
      limiter.consume("user", 1, 0);
    }
    const res = limiter.consume("user", cost, elapsedMs);
    assert.equal(res.allowed, expectAllowed);
  });
}
