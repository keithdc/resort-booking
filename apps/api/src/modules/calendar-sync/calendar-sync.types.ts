/**
 * @file apps/api/src/modules/calendar-sync/calendar-sync.types.ts
 * @feature calendar-sync
 */

import type { CalendarImportSource } from '@resort-booking/shared-types';

/** One import link as the server reads it (the address is still encrypted). */
export interface CalendarLinkRow {
  id: string;
  organizationId: string;
  propertyId: string;
  houseId: string;
  houseName: string;
  /** The property's time zone: "today" for the feed is the property's today. */
  timezone: string;
  label: string;
  source: CalendarImportSource;
  urlEncrypted: string;
  enabled: boolean;
  createdAt: Date;
  lastAttemptAt: Date | null;
  lastSyncedAt: Date | null;
  lastStatus: 'ok' | 'error' | null;
  lastError: string | null;
  lastRangeCount: number;
  lastConflictCount: number;
  lastConflicts: { start: string; end: string }[];
  consecutiveFailures: number;
}

/** What one read of a feed changed in the calendar. */
export interface ReconcileOutcome {
  /** Busy ranges in the feed that now have a block (new or kept). */
  blocked: number;
  added: number;
  moved: number;
  released: number;
  /** Ranges that overlap a real booking or a guest in checkout: the booking stays, the range is not blocked. */
  conflicts: { start: string; end: string }[];
  /** Ranges already blocked by another link or a manual block: nothing to add. */
  alreadyBlocked: number;
}

export interface SyncResult {
  ok: boolean;
  /** Busy ranges found in the feed. */
  ranges: number;
  added: number;
  moved: number;
  released: number;
  conflicts: number;
  /** A plain sentence for the admin: what went wrong, or notes about the file. Never the address. */
  message: string | null;
}
