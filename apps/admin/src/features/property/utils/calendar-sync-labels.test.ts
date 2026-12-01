/**
 * @file apps/admin/src/features/property/utils/calendar-sync-labels.test.ts
 * @feature property
 */

import { describe, expect, it } from 'vitest';
import { checkSentence, clashText, defaultLabelFor, linkSummary, timeAgo } from './calendar-sync-labels';

const NOW = new Date('2027-03-04T12:00:00Z');
const ago = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();

describe('timeAgo', () => {
  it.each([
    [0.2, 'just now'],
    [1, '1 minute ago'],
    [5, '5 minutes ago'],
    [90, '2 hours ago'],
    [60 * 30, '30 hours ago'],
    [60 * 24 * 5, '5 days ago'],
  ])('%s minutes -> %s', (minutes, text) => {
    expect(timeAgo(ago(minutes), NOW)).toBe(text);
  });

  it('says never without a time', () => {
    expect(timeAgo(null, NOW)).toBe('never');
  });
});

describe('linkSummary', () => {
  const base = { id: 'l', houseId: 'h', label: 'Airbnb', source: 'airbnb' as const, maskedUrl: 'x', enabled: true, lastError: null, lastAttemptAt: null, clashes: [], consecutiveFailures: 0 };

  it('says when it was last read and how many ranges it holds, and "Not read yet" before the first read', () => {
    expect(linkSummary({ ...base, status: 'ok', lastSyncedAt: ago(5), rangeCount: 12 }, NOW)).toBe('Read 5 minutes ago · 12 busy ranges');
    expect(linkSummary({ ...base, status: 'ok', lastSyncedAt: ago(5), rangeCount: 1 }, NOW)).toBe('Read 5 minutes ago · 1 busy range');
    expect(linkSummary({ ...base, status: 'problem', lastSyncedAt: ago(180), rangeCount: 3 }, NOW)).toBe('Last read 3 hours ago · 3 busy ranges');
    expect(linkSummary({ ...base, status: 'never', lastSyncedAt: null, rangeCount: 0 }, NOW)).toBe('Not read yet');
  });
});

describe('defaultLabelFor and clashText', () => {
  it('names a link after its site, and leaves "another website" for the person to name', () => {
    expect(defaultLabelFor('airbnb')).toBe('Airbnb');
    expect(defaultLabelFor('booking_com')).toBe('Booking.com');
    expect(defaultLabelFor('other_site')).toBe('');
  });

  it('writes a clash as two dates', () => {
    expect(clashText({ start: '2027-06-01', end: '2027-06-03' })).toBe('1 Jun → 3 Jun');
  });
});

describe('checkSentence', () => {
  const base = { ok: true, ranges: 14, added: 9, moved: 0, released: 0, conflicts: 0, message: null };

  it('says what was found and what changed', () => {
    expect(checkSentence(base)).toBe('Found 14 busy ranges: 9 new.');
    expect(checkSentence({ ...base, ranges: 1, added: 0 })).toBe('Found 1 busy range: 0 new.');
    expect(checkSentence({ ...base, moved: 2, released: 1 })).toBe('Found 14 busy ranges: 9 new, 2 changed, 1 freed.');
  });

  it('adds the clashes, singular or plural', () => {
    expect(checkSentence({ ...base, conflicts: 1 })).toContain('1 busy range clashes with bookings made here: check them.');
    expect(checkSentence({ ...base, conflicts: 3 })).toContain('3 busy ranges clash with bookings made here: check them.');
  });

  it('gives the failure sentence when the read failed', () => {
    expect(checkSentence({ ...base, ok: false, message: 'The other site took too long to answer.' })).toBe('The other site took too long to answer.');
    expect(checkSentence({ ...base, ok: false, message: null })).toBe('The calendar could not be read.');
  });
});
