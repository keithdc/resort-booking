/**
 * @file apps/api/src/modules/calendar-sync/calendar-sync.service.ts
 * @feature calendar-sync
 * @dependencies CalendarLinksRepository, CalendarSecret, CalendarFetcher
 * Reads ONE import link: fetch, parse, make the stay's blocks match, and write how it went. The scheduled job and the
 * admin's "check now" both use it. It never throws for a bad feed: a failure becomes a plain sentence on the link.
 */

import { Injectable, Logger } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { isoDateInTimeZone } from '../../shared/dates/iso-date';
import { MAX_BOOKING_ADVANCE_DAYS } from '../inventory/inventory.rules';
import { CalendarFetcher } from './calendar-fetcher';
import { CalendarLinksRepository } from './calendar-links.repository';
import { CalendarSecret, UnreadableCalendarLinkError } from './calendar-secret';
import type { CalendarLinkRow, ReconcileOutcome, SyncResult } from './calendar-sync.types';
import { CalendarParseError, parseIcal, type ParseResult } from './ical-parser';
import { CalendarFetchError } from './safe-fetch';

/** Entries read from one file at most, and how far past the booking window a range is still kept (a margin, not a feature). */
export const MAX_FEED_EVENTS = 2000;
const WINDOW_MARGIN_DAYS = 30;

/** Plain words for a failure, safe to show and to store: never the address, never the other site's text. */
export function failureMessage(error: unknown): string {
  if (error instanceof CalendarFetchError || error instanceof CalendarParseError) {
    return error.message.slice(0, 190);
  }
  if (error instanceof UnreadableCalendarLinkError) {
    return 'The saved link can no longer be read. Remove it and add it again.';
  }
  return 'Something went wrong while reading the calendar. It will be tried again.';
}

@Injectable()
export class CalendarSyncService {
  private readonly logger = new Logger('CalendarSync');

  public constructor(
    private readonly links: CalendarLinksRepository,
    private readonly secret: CalendarSecret,
    private readonly fetcher: CalendarFetcher,
  ) {}

  /** Fetches and reads a calendar address once, without changing anything. Throws on failure (for the "add" check). */
  public async read(url: string, timezone: string): Promise<ParseResult> {
    const text = await this.fetcher.fetchText(url);
    return parseIcal(text, {
      today: isoDateInTimeZone(new Date(), timezone),
      maxDaysAhead: MAX_BOOKING_ADVANCE_DAYS + WINDOW_MARGIN_DAYS,
      maxEvents: MAX_FEED_EVENTS,
    });
  }

  /**
   * Reads one saved link and brings the stay's calendar in line with it. `audit` (an admin's check) runs inside the same
   * transaction as the changes. Never throws: the result says what happened, and the link records it.
   */
  public async syncLink(link: CalendarLinkRow, audit?: (client: PoolClient, outcome: ReconcileOutcome) => Promise<void>): Promise<SyncResult> {
    const id = this.logId(link);
    try {
      const url = this.secret.decryptLink(link.urlEncrypted, link.houseId);
      const parsed = await this.read(url, link.timezone);
      const outcome = await this.links.reconcile(link, parsed.ranges, audit);
      const message = [...parsed.warnings, ...(outcome.conflicts.length > 0 ? [`${String(outcome.conflicts.length)} busy range${outcome.conflicts.length === 1 ? '' : 's'} clash with bookings made here: check them.`] : [])].join(' ');
      await this.links.recordResult(link.id, {
        ok: true,
        error: message === '' ? null : message.slice(0, 190),
        ranges: parsed.ranges.length,
        conflicts: outcome.conflicts,
        conflictCount: outcome.conflicts.length,
      });
      this.logger.log(
        `calendar.sync link=${id} stay=${link.houseId} ranges=${String(parsed.ranges.length)} added=${String(outcome.added)} moved=${String(outcome.moved)} released=${String(outcome.released)} conflicts=${String(outcome.conflicts.length)}`,
      );
      return {
        ok: true,
        ranges: parsed.ranges.length,
        added: outcome.added,
        moved: outcome.moved,
        released: outcome.released,
        conflicts: outcome.conflicts.length,
        message: message === '' ? null : message,
      };
    } catch (error: unknown) {
      const message = failureMessage(error);
      const code = error instanceof CalendarFetchError ? error.code : error instanceof CalendarParseError ? 'not_calendar' : 'error';
      this.logger.warn(`calendar.sync_failed link=${id} stay=${link.houseId} reason=${code} failures=${String(link.consecutiveFailures + 1)}`);
      try {
        await this.links.recordResult(link.id, { ok: false, error: message, ranges: 0, conflicts: [], conflictCount: 0 });
      } catch {
        this.logger.error(`calendar.sync_record_failed link=${id}`);
      }
      return { ok: false, ranges: 0, added: 0, moved: 0, released: 0, conflicts: 0, message };
    }
  }

  /** A short id for logs: the link's own id, never any part of the address. */
  public logId(link: Pick<CalendarLinkRow, 'id'>): string {
    return link.id.slice(0, 8);
  }
}
