/**
 * @file apps/api/src/modules/calendar-sync/ical-parser.ts
 * @feature calendar-sync
 * @dependencies shared/dates
 * A small, strict reader for the calendar files Airbnb, Booking.com and similar sites publish (RFC 5545). Pure: no
 * network, no clock (today is passed in). It answers one question: which nights are busy? Everything else in the file
 * (names, descriptions, phone numbers a site might put there) is never kept.
 */

import { addDaysIso, isValidIsoDate } from '../../shared/dates/iso-date';

/** One busy range: nights from `start` up to, not including, `end` (the check-out day). `uid` is the entry's own id. */
export interface BusyRange {
  uid: string;
  start: string;
  end: string;
}

export interface ParseOptions {
  /** Today (YYYY-MM-DD): ranges that ended before it are ignored and ones that began earlier start today. */
  today: string;
  /** Ranges that start further ahead than this many days are ignored; one that runs past it is cut. */
  maxDaysAhead: number;
  /** More entries than this are ignored (a wrong file must not fill the calendar). */
  maxEvents: number;
}

export interface ParseSkips {
  past: number;
  cancelled: number;
  invalid: number;
  tooFar: number;
  extra: number;
  recurring: number;
}

export interface ParseResult {
  ranges: BusyRange[];
  skipped: ParseSkips;
  /** Plain notes for the admin (never the file's text). */
  warnings: string[];
}

/** What a person is told when the address gives back something that is not a calendar (a web page, a login screen, JSON). */
export const NOT_A_CALENDAR = 'The address did not return a calendar file.';

/** The file is not a calendar at all (for example a web page or a login screen). */
export class CalendarParseError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'CalendarParseError';
  }
}

interface Line {
  name: string;
  params: Record<string, string>;
  value: string;
}

/** RFC 5545 folding: a line that starts with a space or a tab continues the one before. */
function unfold(text: string): string[] {
  const raw = text.replace(/^﻿/, '').split(/\r\n|\n|\r/);
  const lines: string[] = [];
  for (const line of raw) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && lines.length > 0) {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
  }
  return lines;
}

function parseLine(text: string): Line | null {
  const colon = text.indexOf(':');
  if (colon <= 0) {
    return null;
  }
  // The name and parameters come before the first colon that is not inside a quoted parameter value.
  let split = -1;
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      quoted = !quoted;
    } else if (char === ':' && !quoted) {
      split = index;
      break;
    }
  }
  if (split <= 0) {
    return null;
  }
  const head = text.slice(0, split).split(';');
  const name = (head[0] ?? '').toUpperCase();
  const params: Record<string, string> = {};
  for (const part of head.slice(1)) {
    const equals = part.indexOf('=');
    if (equals > 0) {
      params[part.slice(0, equals).toUpperCase()] = part.slice(equals + 1).replace(/^"|"$/g, '');
    }
  }
  return { name, params, value: text.slice(split + 1).trim() };
}

/** A date or a date-time as the calendar date it names (the date as written; a trailing Z means that UTC date). */
function dateOf(line: Line): { date: string; hasTime: boolean } | null {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?Z?)?$/.exec(line.value);
  if (match === null) {
    return null;
  }
  const date = `${match[1] ?? ''}-${match[2] ?? ''}-${match[3] ?? ''}`;
  return isValidIsoDate(date) ? { date, hasTime: match[4] !== undefined } : null;
}

/** "P1D", "P2W", "PT24H" and "P1DT12H" as a number of whole days (a part day rounds up). */
function durationDays(value: string): number | null {
  const match = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value);
  if (match === null) {
    return null;
  }
  const weeks = Number(match[1] ?? 0);
  const days = Number(match[2] ?? 0);
  const hours = Number(match[3] ?? 0);
  const minutes = Number(match[4] ?? 0);
  const seconds = Number(match[5] ?? 0);
  const total = weeks * 7 + days + Math.ceil((hours * 3600 + minutes * 60 + seconds) / 86_400);
  return total >= 1 ? total : null;
}

function uidFor(raw: string | undefined, start: string, end: string): string {
  const cleaned = (raw ?? '').trim().slice(0, 150);
  return cleaned === '' ? `range-${start}-${end}` : cleaned;
}

/**
 * Reads the busy nights out of a calendar file. A cancelled entry and a "free time" entry are skipped; a repeating entry
 * counts once (the repeat rule is ignored and noted); entries wholly in the past or too far ahead are skipped; an entry
 * that began in the past counts from today. Throws CalendarParseError when the text is not a calendar.
 */
export function parseIcal(text: string, options: ParseOptions): ParseResult {
  const lines = unfold(text);
  if (!lines.some((line) => line.trim().toUpperCase() === 'BEGIN:VCALENDAR')) {
    throw new CalendarParseError(NOT_A_CALENDAR);
  }
  const skipped: ParseSkips = { past: 0, cancelled: 0, invalid: 0, tooFar: 0, extra: 0, recurring: 0 };
  const windowEnd = addDaysIso(options.today, options.maxDaysAhead);
  const ranges: BusyRange[] = [];
  const seen = new Set<string>();
  let events = 0;
  let current: Line[] | null = null;
  let nested = 0;

  const finish = (props: Line[]): void => {
    events += 1;
    if (events > options.maxEvents) {
      skipped.extra += 1;
      return;
    }
    const find = (name: string): Line | undefined => props.find((line) => line.name === name);
    const status = find('STATUS')?.value.toUpperCase();
    if (status === 'CANCELLED') {
      skipped.cancelled += 1;
      return;
    }
    // Every other entry is busy, whatever its text says (the SUMMARY is never read: the other sites word it their own way,
    // and a "free time" mark on an availability feed is more likely a mistake than an open night: a night wrongly kept
    // blocked costs a booking, a night wrongly freed costs a double booking).
    const startLine = find('DTSTART');
    const start = startLine === undefined ? null : dateOf(startLine);
    if (start === null) {
      skipped.invalid += 1;
      return;
    }
    const endLine = find('DTEND');
    const durationLine = find('DURATION');
    let end: string | null = null;
    if (endLine !== undefined) {
      end = dateOf(endLine)?.date ?? null;
    } else if (durationLine !== undefined) {
      const days = durationDays(durationLine.value);
      end = days === null ? null : addDaysIso(start.date, days);
    } else {
      // An all-day entry without an end lasts that one day; a timed one without an end is a moment: one night.
      end = addDaysIso(start.date, 1);
    }
    if (end === null) {
      skipped.invalid += 1;
      return;
    }
    // A timed entry that ends the same day it starts (a few hours) still holds the night it falls in.
    if (end <= start.date) {
      end = addDaysIso(start.date, 1);
    }
    if (end <= options.today) {
      skipped.past += 1;
      return;
    }
    if (start.date >= windowEnd) {
      skipped.tooFar += 1;
      return;
    }
    if (find('RRULE') !== undefined) {
      skipped.recurring += 1;
    }
    const from = start.date < options.today ? options.today : start.date;
    const to = end > windowEnd ? windowEnd : end;
    if (to <= from) {
      skipped.past += 1;
      return;
    }
    const uid = uidFor(find('UID')?.value, start.date, end);
    // A second entry with the same id (an edited copy of a repeat) is ignored: the first one stands.
    if (seen.has(uid)) {
      skipped.extra += 1;
      return;
    }
    seen.add(uid);
    ranges.push({ uid, start: from, end: to });
  };

  for (const text of lines) {
    const upper = text.trim().toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      current = [];
      nested = 0;
      continue;
    }
    if (upper === 'END:VEVENT') {
      if (current !== null) {
        finish(current);
      }
      current = null;
      continue;
    }
    // A part inside an entry (an alarm) has dates and durations of its own: they say nothing about the stay.
    if (current !== null && upper.startsWith('BEGIN:')) {
      nested += 1;
      continue;
    }
    if (current !== null && upper.startsWith('END:')) {
      nested = Math.max(0, nested - 1);
      continue;
    }
    if (current !== null && nested === 0) {
      const line = parseLine(text);
      if (line !== null && ['UID', 'DTSTART', 'DTEND', 'DURATION', 'STATUS', 'RRULE'].includes(line.name)) {
        current.push(line);
      }
    }
  }

  const warnings: string[] = [];
  if (skipped.recurring > 0) {
    warnings.push(`${String(skipped.recurring)} repeating entr${skipped.recurring === 1 ? 'y was' : 'ies were'} read once: repeats are not followed.`);
  }
  if (skipped.invalid > 0) {
    warnings.push(`${String(skipped.invalid)} entr${skipped.invalid === 1 ? 'y' : 'ies'} had dates that could not be read and ${skipped.invalid === 1 ? 'was' : 'were'} ignored.`);
  }
  if (skipped.extra > 0) {
    warnings.push(`${String(skipped.extra)} more entr${skipped.extra === 1 ? 'y was' : 'ies were'} ignored (too many entries, or the same entry twice).`);
  }
  return { ranges, skipped, warnings };
}
