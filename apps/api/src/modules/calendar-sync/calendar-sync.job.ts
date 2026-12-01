/**
 * @file apps/api/src/modules/calendar-sync/calendar-sync.job.ts
 * @feature calendar-sync
 * @dependencies CalendarLinksRepository, CalendarSyncService, DatabaseService, @nestjs/schedule
 * The scheduled read of every import link. It wakes every minute and reads only the links that are due: each link has
 * its own interval (CALENDAR_SYNC_INTERVAL_MINUTES, default 15) plus a small delay of its own that spreads them out, a
 * link that keeps failing is read less often, and nothing is read in the first 30 seconds after the server starts. A
 * Postgres advisory lock lets only one API instance read at a time. Never throws. Switch it off with
 * CALENDAR_SYNC_ENABLED=false.
 */

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { readIntEnv } from '../../shared/config/environment';
import { DatabaseService } from '../../shared/database/database.service';
import { CalendarLinksRepository } from './calendar-links.repository';
import { CalendarSyncService } from './calendar-sync.service';

/** One advisory-lock key for the whole pass, so only one API instance reads feeds at a time. */
export const CALENDAR_SYNC_LOCK_KEY = 47_001_001;
const STARTUP_DELAY_MS = 30_000;
const BATCH_SIZE = 50;

export interface CalendarSyncPass {
  skipped: boolean;
  read: number;
  failed: number;
}

@Injectable()
export class CalendarSyncJob {
  private readonly logger = new Logger('CalendarSync');
  private readonly startedAt = Date.now();
  private readonly enabled: boolean;
  private readonly intervalMinutes: number;
  private running = false;

  public constructor(
    private readonly links: CalendarLinksRepository,
    private readonly sync: CalendarSyncService,
    private readonly database: DatabaseService,
    config: ConfigService,
  ) {
    this.enabled = (config.get<string>('CALENDAR_SYNC_ENABLED') ?? 'true').trim().toLowerCase() !== 'false';
    this.intervalMinutes = readIntEnv({ v: config.get<string>('CALENDAR_SYNC_INTERVAL_MINUTES') }, 'v', 15, 5, 120);
  }

  @Cron('0 * * * * *')
  public async run(now: number = Date.now()): Promise<CalendarSyncPass> {
    if (!this.enabled || this.running || now - this.startedAt < STARTUP_DELAY_MS) {
      return { skipped: true, read: 0, failed: 0 };
    }
    this.running = true;
    try {
      return await this.database.withClient(async (client): Promise<CalendarSyncPass> => {
        const lock = await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1) AS locked', [CALENDAR_SYNC_LOCK_KEY]);
        if (lock.rows[0]?.locked !== true) {
          return { skipped: true, read: 0, failed: 0 };
        }
        try {
          return await this.pass();
        } finally {
          await client.query('SELECT pg_advisory_unlock($1)', [CALENDAR_SYNC_LOCK_KEY]);
        }
      });
    } catch (error: unknown) {
      this.logger.error('Calendar sync pass failed; it will retry', error instanceof Error ? error.message : 'unknown error');
      return { skipped: true, read: 0, failed: 0 };
    } finally {
      this.running = false;
    }
  }

  private async pass(): Promise<CalendarSyncPass> {
    const due = await this.links.listDue(this.intervalMinutes, BATCH_SIZE);
    let failed = 0;
    for (const link of due) {
      const result = await this.sync.syncLink(link);
      if (!result.ok) {
        failed += 1;
      }
    }
    return { skipped: false, read: due.length, failed };
  }
}
