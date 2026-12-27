/**
 * @file apps/api/src/modules/calendar-sync/ical-parser.fixtures.spec.ts
 * @feature calendar-sync
 * Reads whole sample feeds (see __fixtures__/README.md) the way the sync does, and checks the busy nights they give.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseIcal, type BusyRange, type ParseOptions } from './ical-parser';

const OPTIONS: ParseOptions = { today: '2027-01-02', maxDaysAhead: 400, maxEvents: 2000 };
const read = (name: string): string => readFileSync(join(__dirname, '__fixtures__', name), 'utf8');
const dates = (ranges: BusyRange[]): [string, string][] => ranges.map((range) => [range.start, range.end]);

describe('parseIcal: sample feeds', () => {
  it('Airbnb export: stays and a block, and nothing from the guest details', () => {
    const { ranges, warnings } = parseIcal(read('airbnb-export.ics'), OPTIONS);
    expect(dates(ranges)).toEqual([
      ['2027-01-05', '2027-01-10'],
      ['2027-01-10', '2027-01-15'],
      ['2027-01-20', '2027-02-01'],
    ]);
    expect(JSON.stringify(ranges)).not.toMatch(/HMABCDE|1234|5678|Reserved/);
    expect(warnings).toEqual([]);
  });

  it('Booking.com export', () => {
    expect(dates(parseIcal(read('booking-export.ics'), OPTIONS).ranges)).toEqual([
      ['2027-03-01', '2027-03-05'],
      ['2027-03-20', '2027-03-22'],
    ]);
  });

  it('Google Calendar export: the alarm is ignored, the cancelled entry is skipped, the repeat is read once and flagged', () => {
    const { ranges, skipped, warnings } = parseIcal(read('google-calendar-export.ics'), OPTIONS);
    expect(dates(ranges)).toEqual([
      ['2027-02-05', '2027-02-08'],
      ['2027-03-01', '2027-03-02'],
    ]);
    expect(skipped).toMatchObject({ cancelled: 1, recurring: 1, invalid: 0 });
    expect(warnings.join(' ')).toContain('repeating');
  });

  it('back-to-back stays share a day but never a night', () => {
    const { ranges } = parseIcal(read('back-to-back.ics'), OPTIONS);
    expect(dates(ranges)).toEqual([
      ['2027-01-05', '2027-01-08'],
      ['2027-01-08', '2027-01-11'],
      ['2027-01-11', '2027-01-12'],
    ]);
  });

  it('a cancellation shows up as a range that is no longer there', () => {
    const before = parseIcal(read('before-cancellation.ics'), OPTIONS).ranges;
    const after = parseIcal(read('after-cancellation.ics'), OPTIONS).ranges;
    const gone = before.filter((range) => !after.some((kept) => kept.uid === range.uid));
    expect(gone.map((range) => range.uid)).toEqual(['cancelled-later@mock']);
    expect(after.map((range) => range.uid)).toEqual(['kept@mock']);
  });

  it('a messy feed gives what can be trusted and counts the rest', () => {
    const { ranges, skipped, warnings } = parseIcal(read('messy.ics'), OPTIONS);
    expect(ranges.map((range) => range.uid)).toEqual(['ok@mock', 'edited@mock']);
    // The first copy of an entry with the same id stands.
    expect(dates(ranges)).toEqual([
      ['2027-01-05', '2027-01-07'],
      ['2027-01-20', '2027-01-23'],
    ]);
    expect(skipped).toMatchObject({ invalid: 2, extra: 1, past: 1 });
    expect(warnings.join(' ')).toContain('could not be read');
  });
});
