/**
 * @file apps/api/src/modules/calendar-sync/calendar-export.service.ts
 * @feature calendar-sync
 * @dependencies CalendarLinksRepository, CalendarSecret
 * Our own calendar for another site to read (iCal). It lists only WHEN a stay is taken: confirmed bookings, a guest who is
 * paying right now, and manual blocks. Never a name, an email, a phone number, a note, a reference or an amount; the entry
 * ids are made with a server secret so they cannot be guessed or matched to our booking ids. Imported blocks are left out,
 * so a night the other site gave us is not handed back to it (and two sites are not chained together).
 */

import { Injectable } from '@nestjs/common';
import { CalendarLinksRepository } from './calendar-links.repository';
import { CalendarSecret } from './calendar-secret';

const compact = (isoDate: string): string => isoDate.replaceAll('-', '');

function stamp(now: Date): string {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/** One calendar file. Pure: the caller gives the entries, the time and how to name an entry. */
export function renderFeed(entries: readonly { id: string; checkIn: string; checkOut: string }[], now: Date, entryId: (id: string) => string): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Resort Booking//Availability//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Availability',
    'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
  ];
  for (const entry of entries) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${entryId(entry.id)}@availability`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${compact(entry.checkIn)}`,
      `DTEND;VALUE=DATE:${compact(entry.checkOut)}`,
      'SUMMARY:Reserved',
      'TRANSP:OPAQUE',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

@Injectable()
export class CalendarExportService {
  public constructor(
    private readonly links: CalendarLinksRepository,
    private readonly secret: CalendarSecret,
  ) {}

  /**
   * The calendar file for an address like `<stay id>.<signature>.ics`, or null for anything else: a malformed address, an
   * unknown stay, a wrong or old signature all answer the same way, so a caller learns nothing from the difference.
   */
  public async render(file: string): Promise<string | null> {
    if (!file.endsWith('.ics') || file.length > 200) {
      return null;
    }
    const token = file.slice(0, -4);
    const houseId = this.secret.houseIdOf(token);
    if (houseId === null) {
      return null;
    }
    const version = await this.links.feedVersionOfHouse(houseId);
    // A stay that does not exist still costs one signature check, so the answer takes about as long either way.
    if (!this.secret.isValidFeedToken(token, houseId, version ?? 0) || version === null) {
      return null;
    }
    const entries = await this.links.feedEntries(houseId);
    return renderFeed(entries, new Date(), (id) => this.secret.feedEntryId(houseId, id));
  }
}
