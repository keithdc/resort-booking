/**
 * @file apps/admin/src/features/property/utils/calendar-sync-labels.ts
 * @feature property
 * @dependencies shared-types
 * Plain words for the Calendar sync screen (display only: the API decides everything).
 */

import type { CalendarClash, CalendarImportSource, StayCalendarLink } from '@resort-booking/shared-types';
import { formatShortDate } from '@/shared/utils/format-date';

export const IMPORT_SOURCE_OPTIONS: readonly { value: CalendarImportSource; label: string }[] = [
  { value: 'airbnb', label: 'Airbnb' },
  { value: 'booking_com', label: 'Booking.com' },
  { value: 'other_site', label: 'Another website' },
];

/** The name offered for a new link: the site's own name, or empty for "another website" (the person names it). */
export function defaultLabelFor(source: CalendarImportSource): string {
  if (source === 'other_site') {
    return '';
  }
  return IMPORT_SOURCE_OPTIONS.find((option) => option.value === source)?.label ?? '';
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago" for the time of the last read. */
export function timeAgo(iso: string | null, now: Date = new Date()): string {
  if (iso === null) {
    return 'never';
  }
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) {
    return 'just now';
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${String(minutes)} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 48) {
    return `${String(hours)} ${hours === 1 ? 'hour' : 'hours'} ago`;
  }
  return `${String(Math.round(hours / 24))} days ago`;
}

/** The one line under a link's name: when it was last read, and how many busy ranges it holds. */
export function linkSummary(link: StayCalendarLink, now: Date = new Date()): string {
  if (link.status === 'paused') {
    return 'Not being read. Its nights are free for bookings here.';
  }
  if (link.status === 'never') {
    return 'Not read yet';
  }
  const ranges = `${String(link.rangeCount)} busy ${link.rangeCount === 1 ? 'range' : 'ranges'}`;
  return link.status === 'ok' ? `Read ${timeAgo(link.lastSyncedAt, now)} · ${ranges}` : `Last read ${timeAgo(link.lastSyncedAt, now)} · ${ranges}`;
}

/** "12 Jan → 15 Jan" for a clash (the second date is the first free night). */
export function clashText(clash: CalendarClash): string {
  return `${formatShortDate(clash.start)} → ${formatShortDate(clash.end)}`;
}

/** The result of a read or an add in one sentence. */
export function checkSentence(check: { ok: boolean; ranges: number; added: number; moved: number; released: number; conflicts: number; message: string | null }): string {
  if (!check.ok) {
    return check.message ?? 'The calendar could not be read.';
  }
  const parts = [`${String(check.added)} new`];
  if (check.moved > 0) {
    parts.push(`${String(check.moved)} changed`);
  }
  if (check.released > 0) {
    parts.push(`${String(check.released)} freed`);
  }
  const clashes =
    check.conflicts === 0
      ? ''
      : ` ${String(check.conflicts)} busy ${check.conflicts === 1 ? 'range clashes' : 'ranges clash'} with bookings made here: check them.`;
  return `Found ${String(check.ranges)} busy ${check.ranges === 1 ? 'range' : 'ranges'}: ${parts.join(', ')}.${clashes}`;
}
