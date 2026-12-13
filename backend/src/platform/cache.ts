export interface CacheOptions {
  readonly ttlMs: number;
  readonly negativeTtlMs?: number;
  readonly maxEntries?: number;
  readonly jitterRatio?: number;
  readonly onAccess?: (hit: boolean) => void;
}

interface CacheEntry<V> {
  readonly value: V | undefined;
  readonly negative: boolean;
  readonly expiresAt: number;
}

export class SingleflightCache<V> {
  private readonly entries = new Map<string, CacheEntry<V>>();
  private readonly inFlight = new Map<string, Promise<V | undefined>>();
  private readonly ttlMs: number;
  private readonly negativeTtlMs: number;
  private readonly maxEntries: number;
  private readonly jitterRatio: number;
  private readonly onAccess?: (hit: boolean) => void;

  constructor(options: CacheOptions) {
    if (options.ttlMs < 1) throw new Error("Cache TTL must be positive.");
    this.ttlMs = options.ttlMs;
    this.negativeTtlMs = options.negativeTtlMs ?? Math.min(5_000, Math.max(100, Math.floor(options.ttlMs / 4)));
    this.maxEntries = options.maxEntries ?? 1000;
    this.jitterRatio = options.jitterRatio ?? 0.15;
    if (options.onAccess) {
      this.onAccess = options.onAccess;
    }
  }

  private jitteredExpiry(baseTtlMs: number, now: number, random: () => number): number {
    const factor = 1 - this.jitterRatio + random() * (2 * this.jitterRatio);
    return now + Math.max(1, Math.floor(baseTtlMs * factor));
  }

  get(key: string, now = Date.now()): { hit: true; value: V | undefined } | { hit: false } {
    const entry = this.entries.get(key);
    if (!entry) return { hit: false };
    if (entry.expiresAt <= now) {
      this.entries.delete(key);
      return { hit: false };
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return { hit: true, value: entry.value };
  }

  set(key: string, value: V | undefined, now = Date.now(), random: () => number = Math.random): void {
    if (this.entries.has(key)) this.entries.delete(key);
    else if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    const negative = value === undefined;
    const ttl = negative ? this.negativeTtlMs : this.ttlMs;
    this.entries.set(key, {
      value,
      negative,
      expiresAt: this.jitteredExpiry(ttl, now, random),
    });
  }

  async getOrLoad(key: string, loader: () => Promise<V | undefined>, cacheNegative = false): Promise<V | undefined> {
    const cached = this.get(key);
    if (cached.hit) {
      this.onAccess?.(true);
      return cached.value;
    }
    this.onAccess?.(false);

    const existingFlight = this.inFlight.get(key);
    if (existingFlight) return existingFlight;

    const promise = (async () => {
      try {
        const value = await loader();
        if (value !== undefined || cacheNegative) {
          this.set(key, value);
        }
        return value;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    return promise;
  }

  invalidate(key: string): void {
    this.entries.delete(key);
  }

  invalidatePrefix(prefix: string): number {
    let removed = 0;
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  clear(): void {
    this.entries.clear();
    this.inFlight.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
