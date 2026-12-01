/**
 * @file apps/api/src/modules/calendar-sync/ical-parser.spec.ts
 * @feature calendar-sync
 */

import { CalendarParseError, parseIcal, type ParseOptions } from './ical-parser';

const OPTIONS: ParseOptions = { today: '2027-01-02', maxDaysAhead: 400, maxEvents: 2000 };

const wrap = (...events: string[]): string => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN', ...events, 'END:VCALENDAR', ''].join('\r\n');
const event = (...lines: string[]): string => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');

describe('parseIcal: calendars as the sites publish them', () => {
  it('reads an Airbnb feed: reserved nights and an owner block, and keeps none of the guest details', () => {
    const text = [
      'BEGIN:VCALENDAR',
      'PRODID;X-RICAL-TZSOURCE=TZINFO:-//Airbnb Inc//Hosting Calendar 1.0//EN',
      'CALSCALE:GREGORIAN',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'DTEND;VALUE=DATE:20270110',
      'DTSTART;VALUE=DATE:20270105',
      'UID:6fd4a95e1f5c-6a2b@airbnb.com',
      'DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/details/HMABCDE\\nPhone Number (Last 4 Digits): 1234',
      'SUMMARY:Reserved',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTEND;VALUE=DATE:20270201',
      'DTSTART;VALUE=DATE:20270120',
      'UID:1418fb94e984-ba5c@airbnb.com',
      'SUMMARY:Airbnb (Not available)',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const { ranges, skipped, warnings } = parseIcal(text, OPTIONS);

    expect(ranges).toEqual([
      { uid: '6fd4a95e1f5c-6a2b@airbnb.com', start: '2027-01-05', end: '2027-01-10' },
      { uid: '1418fb94e984-ba5c@airbnb.com', start: '2027-01-20', end: '2027-02-01' },
    ]);
    expect(JSON.stringify(ranges)).not.toMatch(/airbnb\.com\/hosting|1234|Reserved/);
    expect(skipped).toMatchObject({ past: 0, cancelled: 0, invalid: 0 });
    expect(warnings).toEqual([]);
  });

  it('reads a Booking.com feed', () => {
    const text = wrap(
      event('DTSTART;VALUE=DATE:20270301', 'DTEND;VALUE=DATE:20270305', 'SUMMARY:CLOSED - Not available', 'UID:20270301-20270305-1234@booking.com'),
    );
    expect(parseIcal(text, OPTIONS).ranges).toEqual([{ uid: '20270301-20270305-1234@booking.com', start: '2027-03-01', end: '2027-03-05' }]);
  });

  it('accepts LF line ends, a byte order mark, folded lines and lower-case names', () => {
    const text = '﻿BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nuid:folded-\n uid-1\ndtstart;value=date:20270105\ndtend;value=date:20270107\nEND:VEVENT\nEND:VCALENDAR\n';
    expect(parseIcal(text, OPTIONS).ranges).toEqual([{ uid: 'folded-uid-1', start: '2027-01-05', end: '2027-01-07' }]);
  });

  it('reads date-times: with a time zone, in UTC, and the day a stay ends is the check-out day', () => {
    const text = wrap(
      event('UID:a', 'DTSTART;TZID=Europe/Paris:20270105T150000', 'DTEND;TZID=Europe/Paris:20270108T110000'),
      event('UID:b', 'DTSTART:20270110T140000Z', 'DTEND:20270112T100000Z'),
    );
    expect(parseIcal(text, OPTIONS).ranges).toEqual([
      { uid: 'a', start: '2027-01-05', end: '2027-01-08' },
      { uid: 'b', start: '2027-01-10', end: '2027-01-12' },
    ]);
  });

  it('gives an entry without an end one night, and an end on the start day one night', () => {
    const text = wrap(event('UID:a', 'DTSTART;VALUE=DATE:20270105'), event('UID:b', 'DTSTART;VALUE=DATE:20270107', 'DTEND;VALUE=DATE:20270107'));
    expect(parseIcal(text, OPTIONS).ranges).toEqual([
      { uid: 'a', start: '2027-01-05', end: '2027-01-06' },
      { uid: 'b', start: '2027-01-07', end: '2027-01-08' },
    ]);
  });

  it('understands a duration instead of an end', () => {
    const text = wrap(event('UID:a', 'DTSTART;VALUE=DATE:20270105', 'DURATION:P3D'), event('UID:b', 'DTSTART;VALUE=DATE:20270201', 'DURATION:P1W'));
    expect(parseIcal(text, OPTIONS).ranges).toEqual([
      { uid: 'a', start: '2027-01-05', end: '2027-01-08' },
      { uid: 'b', start: '2027-02-01', end: '2027-02-08' },
    ]);
  });

  it('makes a stable id from the dates when the entry has none', () => {
    const text = wrap(event('DTSTART;VALUE=DATE:20270105', 'DTEND;VALUE=DATE:20270107'));
    expect(parseIcal(text, OPTIONS).ranges).toEqual([{ uid: 'range-2027-01-05-2027-01-07', start: '2027-01-05', end: '2027-01-07' }]);
  });
});

describe('parseIcal: what is left out', () => {
  it('skips only cancelled entries: anything else is busy, even one marked as free time', () => {
    const text = wrap(
      event('UID:a', 'DTSTART;VALUE=DATE:20270105', 'DTEND;VALUE=DATE:20270107', 'STATUS:CANCELLED'),
      event('UID:b', 'DTSTART;VALUE=DATE:20270108', 'DTEND;VALUE=DATE:20270109', 'TRANSP:TRANSPARENT'),
      event('UID:c', 'DTSTART;VALUE=DATE:20270110', 'DTEND;VALUE=DATE:20270111', 'STATUS:CONFIRMED'),
      event('UID:d', 'DTSTART;VALUE=DATE:20270112', 'DTEND;VALUE=DATE:20270113', 'STATUS:TENTATIVE'),
    );
    const { ranges, skipped } = parseIcal(text, OPTIONS);
    expect(ranges.map((range) => range.uid)).toEqual(['b', 'c', 'd']);
    expect(skipped).toMatchObject({ cancelled: 1 });
  });

  it('does not depend on the wording of an entry: any SUMMARY, none at all, other languages, emoji and odd characters', () => {
    const summaries = ['Reserved', 'Airbnb (Not available)', 'CLOSED - Not available', 'Réservé', '予約済み', '🏖️ Gast', 'Fred Smith (+33 6 12 34 56 78)', '<script>alert(1)</script>', '', undefined];
    const text = wrap(
      ...summaries.map((summary, index) =>
        event(
          `UID:s${String(index)}`,
          `DTSTART;VALUE=DATE:202701${String(10 + index * 2).padStart(2, '0')}`,
          `DTEND;VALUE=DATE:202701${String(11 + index * 2).padStart(2, '0')}`,
          ...(summary === undefined ? [] : [`SUMMARY:${summary}`]),
        ),
      ),
    );

    const { ranges } = parseIcal(text, OPTIONS);

    expect(ranges.map((range) => range.uid)).toEqual(summaries.map((_summary, index) => `s${String(index)}`));
    // The text of an entry is never kept: only dates and an id come out of the parser.
    expect(JSON.stringify(ranges)).not.toMatch(/Fred|Réservé|script/);
  });

  it('ignores entries that ended before today, and starts an entry that began earlier from today', () => {
    const text = wrap(
      event('UID:old', 'DTSTART;VALUE=DATE:20261220', 'DTEND;VALUE=DATE:20261228'),
      event('UID:ends-today', 'DTSTART;VALUE=DATE:20261230', 'DTEND;VALUE=DATE:20270102'),
      event('UID:running', 'DTSTART;VALUE=DATE:20261230', 'DTEND;VALUE=DATE:20270106'),
    );
    const { ranges, skipped } = parseIcal(text, OPTIONS);
    expect(ranges).toEqual([{ uid: 'running', start: '2027-01-02', end: '2027-01-06' }]);
    expect(skipped.past).toBe(2);
  });

  it('ignores entries beyond the booking window and cuts a long one at the window\'s end', () => {
    const text = wrap(
      event('UID:far', 'DTSTART;VALUE=DATE:20290101', 'DTEND;VALUE=DATE:20290105'),
      event('UID:long', 'DTSTART;VALUE=DATE:20270105', 'DTEND;VALUE=DATE:20310105'),
    );
    const { ranges, skipped } = parseIcal(text, { ...OPTIONS, maxDaysAhead: 100 });
    expect(skipped.tooFar).toBe(1);
    expect(ranges).toEqual([{ uid: 'long', start: '2027-01-05', end: '2027-04-12' }]);
  });

  it('reads a repeating entry once and says so', () => {
    const text = wrap(event('UID:a', 'DTSTART;VALUE=DATE:20270105', 'DTEND;VALUE=DATE:20270106', 'RRULE:FREQ=WEEKLY;COUNT=10'));
    const { ranges, warnings } = parseIcal(text, OPTIONS);
    expect(ranges).toHaveLength(1);
    expect(warnings.join(' ')).toContain('repeating');
  });

  it('counts entries with impossible or unreadable dates and keeps the rest', () => {
    const text = wrap(
      event('UID:a', 'DTSTART;VALUE=DATE:20270230', 'DTEND;VALUE=DATE:20270302'),
      event('UID:b', 'DTSTART;VALUE=DATE:soon'),
      event('UID:c'),
      event('UID:d', 'DTSTART;VALUE=DATE:20270105', 'DURATION:banana'),
      event('UID:ok', 'DTSTART;VALUE=DATE:20270105', 'DTEND;VALUE=DATE:20270106'),
    );
    const { ranges, skipped, warnings } = parseIcal(text, OPTIONS);
    expect(ranges.map((range) => range.uid)).toEqual(['ok']);
    expect(skipped.invalid).toBe(4);
    expect(warnings.join(' ')).toContain('could not be read');
  });

  it('keeps the first of two entries with the same id', () => {
    const text = wrap(
      event('UID:same', 'DTSTART;VALUE=DATE:20270105', 'DTEND;VALUE=DATE:20270106'),
      event('UID:same', 'DTSTART;VALUE=DATE:20270201', 'DTEND;VALUE=DATE:20270202'),
    );
    const { ranges, skipped } = parseIcal(text, OPTIONS);
    expect(ranges).toEqual([{ uid: 'same', start: '2027-01-05', end: '2027-01-06' }]);
    expect(skipped.extra).toBe(1);
  });

  it('stops at the event limit', () => {
    const events = Array.from({ length: 50 }, (_, index) =>
      event(`UID:e${String(index)}`, `DTSTART;VALUE=DATE:2027${String(Math.floor(index / 28) + 2).padStart(2, '0')}${String((index % 28) + 1).padStart(2, '0')}`),
    );
    const { ranges, skipped, warnings } = parseIcal(wrap(...events), { ...OPTIONS, maxEvents: 10 });
    expect(ranges).toHaveLength(10);
    expect(skipped.extra).toBe(40);
    expect(warnings.join(' ')).toContain('40 more entries were ignored');
  });

  it('copes with a calendar of no entries', () => {
    expect(parseIcal(wrap(), OPTIONS)).toMatchObject({ ranges: [], warnings: [] });
  });
});

describe('parseIcal: text that is not a calendar', () => {
  it.each([
    ['a web page', '<!doctype html><html><body>Log in to continue</body></html>'],
    ['an empty answer', ''],
    ['JSON', '{"error":"not found"}'],
  ])('refuses %s with a plain sentence', (_name, text) => {
    expect(() => parseIcal(text, OPTIONS)).toThrow(CalendarParseError);
    expect(() => parseIcal(text, OPTIONS)).toThrow('The address did not return a calendar file.');
  });

  it('survives a large file of nonsense lines without trouble', () => {
    const text = `BEGIN:VCALENDAR\r\n${'X-FILLER:aaaaaaaaaa\r\n'.repeat(50_000)}END:VCALENDAR\r\n`;
    expect(parseIcal(text, OPTIONS).ranges).toEqual([]);
  });
});
