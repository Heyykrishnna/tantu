import { setTimeout as sleep } from "node:timers/promises";

export type CircuitState = "closed" | "open" | "half_open";

export interface CircuitBreakerOptions {
  readonly name: string;
  readonly failureThreshold?: number;
  readonly cooldownMs?: number;
  readonly halfOpenMaxCalls?: number;
  readonly onTransition?: (name: string, from: CircuitState, to: CircuitState) => void;
}

export class CircuitOpenError extends Error {
  readonly retryAfterSeconds: number;
  constructor(readonly breakerName: string, remainingMs: number) {
    super(`Circuit breaker '${breakerName}' is open.`);
    this.name = "CircuitOpenError";
    this.retryAfterSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
  }
}

export class CircuitBreaker {
  readonly name: string;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly halfOpenMaxCalls: number;
  private readonly onTransition?: (name: string, from: CircuitState, to: CircuitState) => void;
  private state: CircuitState = "closed";
  private consecutiveFailures = 0;
  private openedAt = 0;
  private halfOpenInFlight = 0;
  private halfOpenSuccesses = 0;

  constructor(options: CircuitBreakerOptions) {
    this.name = options.name;
    this.failureThreshold = options.failureThreshold ?? 5;
    this.cooldownMs = options.cooldownMs ?? 30_000;
    this.halfOpenMaxCalls = options.halfOpenMaxCalls ?? 2;
    if (options.onTransition) {
      this.onTransition = options.onTransition;
    }
  }

  snapshot(now = Date.now()): { name: string; state: CircuitState; consecutiveFailures: number; remainingCooldownMs: number } {
    this.evaluateCooldown(now);
    const remainingCooldownMs = this.state === "open" ? Math.max(0, this.openedAt + this.cooldownMs - now) : 0;
    return {
      name: this.name,
      state: this.state,
      consecutiveFailures: this.consecutiveFailures,
      remainingCooldownMs,
    };
  }

  private transition(next: CircuitState): void {
    if (this.state === next) return;
    const prev = this.state;
    this.state = next;
    this.onTransition?.(this.name, prev, next);
  }

  private evaluateCooldown(now: number): void {
    if (this.state === "open" && now - this.openedAt >= this.cooldownMs) {
      this.halfOpenInFlight = 0;
      this.halfOpenSuccesses = 0;
      this.transition("half_open");
    }
  }

  async execute<T>(fn: () => Promise<T>, nowProvider: () => number = Date.now): Promise<T> {
    const now = nowProvider();
    this.evaluateCooldown(now);
    if (this.state === "open") {
      throw new CircuitOpenError(this.name, this.openedAt + this.cooldownMs - now);
    }
    const isHalfOpen = this.state === "half_open";
    if (isHalfOpen) {
      if (this.halfOpenInFlight >= this.halfOpenMaxCalls) {
        throw new CircuitOpenError(this.name, 1000);
      }
      this.halfOpenInFlight += 1;
    }
    try {
      const result = await fn();
      this.recordSuccess(isHalfOpen);
      return result;
    } catch (error) {
      this.recordFailure(isHalfOpen, nowProvider());
      throw error;
    } finally {
      if (isHalfOpen && this.halfOpenInFlight > 0) {
        this.halfOpenInFlight -= 1;
      }
    }
  }

  private recordSuccess(wasHalfOpen: boolean): void {
    if (wasHalfOpen) {
      this.halfOpenSuccesses += 1;
      if (this.halfOpenSuccesses >= this.halfOpenMaxCalls) {
        this.consecutiveFailures = 0;
        this.halfOpenSuccesses = 0;
        this.transition("closed");
      }
      return;
    }
    this.consecutiveFailures = 0;
  }

  private recordFailure(wasHalfOpen: boolean, now: number): void {
    this.consecutiveFailures += 1;
    if (wasHalfOpen || this.consecutiveFailures >= this.failureThreshold) {
      this.openedAt = now;
      this.halfOpenSuccesses = 0;
      this.transition("open");
    }
  }
}

export class BulkheadRejectedError extends Error {
  constructor(readonly bulkheadName: string) {
    super(`Bulkhead '${bulkheadName}' capacity exceeded.`);
    this.name = "BulkheadRejectedError";
  }
}

export class Bulkhead {
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(
    readonly name: string,
    readonly maxConcurrent: number,
    readonly maxQueued = 0,
  ) {
    if (maxConcurrent < 1) throw new Error("Bulkhead maxConcurrent must be at least 1.");
    if (maxQueued < 0) throw new Error("Bulkhead maxQueued cannot be negative.");
  }

  stats(): { name: string; active: number; queued: number; maxConcurrent: number; maxQueued: number } {
    return {
      name: this.name,
      active: this.active,
      queued: this.waiters.length,
      maxConcurrent: this.maxConcurrent,
      maxQueued: this.maxQueued,
    };
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      if (this.waiters.length >= this.maxQueued) {
        throw new BulkheadRejectedError(this.name);
      }
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    this.active += 1;
    try {
      return await fn();
    } finally {
      this.active -= 1;
      const next = this.waiters.shift();
      if (next) next();
    }
  }
}

export interface RetryBudgetOptions {
  readonly maxRatio?: number;
  readonly minRetriesPerWindow?: number;
  readonly windowMs?: number;
}

export class RetryBudget {
  private readonly maxRatio: number;
  private readonly minRetriesPerWindow: number;
  private readonly windowMs: number;
  private windowStart = Date.now();
  private totalRequests = 0;
  private totalRetries = 0;

  constructor(options: RetryBudgetOptions = {}) {
    this.maxRatio = options.maxRatio ?? 0.2;
    this.minRetriesPerWindow = options.minRetriesPerWindow ?? 10;
    this.windowMs = options.windowMs ?? 60_000;
  }

  private roll(now: number): void {
    if (now - this.windowStart >= this.windowMs) {
      this.windowStart = now;
      this.totalRequests = 0;
      this.totalRetries = 0;
    }
  }

  recordRequest(now = Date.now()): void {
    this.roll(now);
    this.totalRequests += 1;
  }

  tryConsumeRetry(now = Date.now()): boolean {
    this.roll(now);
    const allowed = Math.max(this.minRetriesPerWindow, Math.floor(this.totalRequests * this.maxRatio));
    if (this.totalRetries >= allowed) return false;
    this.totalRetries += 1;
    return true;
  }
}

export interface RetryOptions {
  readonly maxAttempts?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly budget?: RetryBudget;
  readonly shouldRetry?: (error: unknown, attempt: number) => boolean;
  readonly random?: () => number;
  readonly wait?: (ms: number) => Promise<void>;
}

export function fullJitterDelayMs(attempt: number, baseDelayMs: number, maxDelayMs: number, random: () => number = Math.random): number {
  const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt - 1));
  return Math.max(0, Math.floor(random() * ceiling));
}

export async function retryWithBackoff<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const baseDelayMs = options.baseDelayMs ?? 100;
  const maxDelayMs = options.maxDelayMs ?? 2_000;
  const shouldRetry = options.shouldRetry ?? (() => true);
  const random = options.random ?? Math.random;
  const wait = options.wait ?? ((ms: number) => sleep(ms));
  options.budget?.recordRequest();

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !shouldRetry(error, attempt)) throw error;
      if (options.budget && !options.budget.tryConsumeRetry()) throw error;
      const delayMs = fullJitterDelayMs(attempt, baseDelayMs, maxDelayMs, random);
      if (delayMs > 0) await wait(delayMs);
    }
  }
  throw lastError;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

export class TokenBucketRateLimiter {
  private readonly buckets = new Map<string, { tokens: number; updatedAt: number }>();

  constructor(
    readonly capacity: number,
    readonly refillPerSecond: number,
    readonly maxKeys = 10_000,
  ) {
    if (capacity < 1 || refillPerSecond <= 0) throw new Error("Invalid rate limiter configuration.");
  }

  consume(key: string, cost = 1, now = Date.now()): RateLimitResult {
    const existing = this.buckets.get(key);
    let tokens = this.capacity;
    let updatedAt = now;
    if (existing) {
      const elapsedSeconds = Math.max(0, (now - existing.updatedAt) / 1000);
      tokens = Math.min(this.capacity, existing.tokens + elapsedSeconds * this.refillPerSecond);
      updatedAt = now;
      this.buckets.delete(key);
    } else if (this.buckets.size >= this.maxKeys) {
      const oldest = this.buckets.keys().next().value;
      if (oldest !== undefined) this.buckets.delete(oldest);
    }

    if (tokens < cost) {
      this.buckets.set(key, { tokens, updatedAt });
      const deficit = cost - tokens;
      return {
        allowed: false,
        limit: this.capacity,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil(deficit / this.refillPerSecond)),
      };
    }

    const nextTokens = tokens - cost;
    this.buckets.set(key, { tokens: nextTokens, updatedAt });
    return {
      allowed: true,
      limit: this.capacity,
      remaining: Math.floor(nextTokens),
      retryAfterSeconds: 0,
    };
  }
}
