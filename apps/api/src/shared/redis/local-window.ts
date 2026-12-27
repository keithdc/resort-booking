/**
 * @file apps/api/src/shared/redis/local-window.ts
 * @shared Rate-limit counter kept in this process's memory (the stand-in while Redis is down)
 * @dependencies none
 */

/** Count and time left of one window. */
export interface LocalWindowState {
  count: number;
  ttlSeconds: number;
}

interface LocalWindow {
  count: number;
  resetAt: number;
}

/** Enough for a busy site; small enough that a flood of made-up callers cannot fill the memory. */
export const LOCAL_WINDOW_MAX_KEYS = 20_000;

/** Finished windows are dropped at most this often (so a flood of new keys does not mean a sweep per request). */
const SWEEP_EVERY_MS = 1_000;

/**
 * A fixed-window counter in memory. It is per process: with several servers each one counts for itself, so a caller
 * may get a few times the limit during an outage. That is still a limit, which is the point: a Redis outage must not
 * switch the limits off. The map is capped: when full, the oldest key is dropped.
 */
export class LocalWindowCounter {
  private readonly windows = new Map<string, LocalWindow>();
  private lastSweep = 0;

  public constructor(
    private readonly maxKeys: number = LOCAL_WINDOW_MAX_KEYS,
    private readonly now: () => number = Date.now,
  ) {}

  /** Counts one hit in the key's window (the window starts at the first hit). */
  public hit(key: string, windowSeconds: number): LocalWindowState {
    const now = this.now();
    const current = this.windows.get(key);
    if (current !== undefined && current.resetAt > now) {
      current.count += 1;
      return { count: current.count, ttlSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
    }
    this.makeRoom(now);
    this.windows.delete(key);
    this.windows.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { count: 1, ttlSeconds: windowSeconds };
  }

  /** How many keys are held (for tests and metrics). */
  public get size(): number {
    return this.windows.size;
  }

  public clear(): void {
    this.windows.clear();
    this.lastSweep = 0;
  }

  private makeRoom(now: number): void {
    if (now - this.lastSweep >= SWEEP_EVERY_MS) {
      this.lastSweep = now;
      for (const [key, window] of this.windows) {
        if (window.resetAt <= now) {
          this.windows.delete(key);
        }
      }
    }
    while (this.windows.size >= this.maxKeys) {
      const oldest = this.windows.keys().next();
      if (oldest.done === true) {
        return;
      }
      this.windows.delete(oldest.value);
    }
  }
}

/** The one counter every guest limiter falls back to. */
export const localWindows = new LocalWindowCounter();
