/**
 * @file apps/api/src/modules/inventory/browse-load-guard.ts
 * @feature inventory
 * @dependencies ConfigService
 * Protects the database from a flood of search, quote and availability requests (docs/22 section 9):
 * 1. Identical requests that are running at the same moment share ONE query and one answer (never an old answer:
 *    nothing is kept once the query finishes).
 * 2. Only a few of these queries run at once. The rest are told "busy, retry in 2 seconds" (503) straight away instead
 *    of queueing, so booking and payment keep their share of the database connections and guests recover as soon as the
 *    pressure drops. A fixed total cap would let an attacker use up everyone's allowance; this does not.
 * Per process: with several servers each has its own limit.
 */

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readIntEnv } from '../../shared/config/environment';
import { ServerBusyException } from '../../shared/http/server-busy.exception';

/** Below the database pool (10 by default), so browsing can never use every connection. */
export const BROWSE_MAX_CONCURRENT_DEFAULT = 8;
const RETRY_AFTER_SECONDS = 2;
/** The log line about shedding load, at most this often. */
const WARN_EVERY_MS = 30_000;

/** A stable key for a request's values: the same values in any order give the same key. */
export function browseKey(kind: string, values: object): string {
  const entries = Object.entries(values as Record<string, unknown>)
    .filter(([, value]): boolean => value !== undefined)
    .sort(([first], [second]): number => first.localeCompare(second));
  return `${kind}:${JSON.stringify(entries)}`;
}

@Injectable()
export class BrowseLoadGuard {
  private readonly logger = new Logger(BrowseLoadGuard.name);
  private readonly maxConcurrent: number;
  private readonly running = new Map<string, Promise<unknown>>();
  private lastWarnAt = 0;

  public constructor(config: ConfigService) {
    this.maxConcurrent = readIntEnv({ BROWSE_MAX_CONCURRENT: config.get<string>('BROWSE_MAX_CONCURRENT') }, 'BROWSE_MAX_CONCURRENT', BROWSE_MAX_CONCURRENT_DEFAULT, 1, 200);
  }

  /** How many different queries are running now (for tests and metrics). */
  public get active(): number {
    return this.running.size;
  }

  /**
   * Runs `work` for `key`, or joins the run already going for that key. Throws ServerBusyException (503) when the
   * limit of different queries at once is reached.
   */
  public run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const existing = this.running.get(key);
    if (existing !== undefined) {
      return existing as Promise<T>;
    }
    if (this.running.size >= this.maxConcurrent) {
      this.warnBusy();
      return Promise.reject(new ServerBusyException(RETRY_AFTER_SECONDS));
    }
    const started = work().finally((): void => {
      this.running.delete(key);
    });
    this.running.set(key, started);
    return started;
  }

  private warnBusy(): void {
    const now = Date.now();
    if (now - this.lastWarnAt >= WARN_EVERY_MS) {
      this.lastWarnAt = now;
      this.logger.warn(`browse.busy: ${String(this.maxConcurrent)} queries already running, answering 503`);
    }
  }
}
