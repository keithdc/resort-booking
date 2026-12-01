/**
 * @file apps/api/src/modules/calendar-sync/calendar-export.service.spec.ts
 * @feature calendar-sync
 */

import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../../shared/database/database.service';
import { CalendarExportService, renderFeed } from './calendar-export.service';
import { CalendarSecret } from './calendar-secret';
import { CalendarLinksRepository } from './calendar-links.repository';

const HOUSE = '33333333-3333-4333-8333-333333333331';
const secret = new CalendarSecret(new ConfigService({ CALENDAR_SECRET_KEY: 'ab'.repeat(32) }));
const NOW = new Date('2027-03-04T10:20:30.456Z');

describe('renderFeed', () => {
  it('writes one all-day "Reserved" entry per stay with the check-out day as the (exclusive) end', () => {
    const text = renderFeed([{ id: 'b1', checkIn: '2027-05-01', checkOut: '2027-05-04' }], NOW, (id) => `entry-${id}`);

    expect(text).toContain('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n');
    expect(text).toContain('BEGIN:VEVENT\r\nUID:entry-b1@availability\r\nDTSTAMP:20270304T102030Z\r\n');
    expect(text).toContain('DTSTART;VALUE=DATE:20270501\r\nDTEND;VALUE=DATE:20270504\r\nSUMMARY:Reserved\r\n');
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(text.split('\r\n').every((line) => line.length <= 75)).toBe(true);
  });

  it('is a valid empty calendar when nothing is booked', () => {
    const text = renderFeed([], NOW, (id) => id);
    expect(text).toContain('BEGIN:VCALENDAR');
    expect(text).not.toContain('BEGIN:VEVENT');
  });

  it('says nothing about people, money or booking references, whatever the entry holds', () => {
    const entry = { id: 'b1', checkIn: '2027-05-01', checkOut: '2027-05-04', bookerName: 'Ada Lovelace', bookerEmail: 'ada@example.com', totalCents: 86400, reference: 'BK-ABC' };
    const text = renderFeed([entry], NOW, () => 'hash');
    for (const leak of ['Ada', 'Lovelace', 'ada@example.com', '86400', '864', 'BK-ABC', 'b1', 'EUR']) {
      expect(text).not.toContain(leak);
    }
  });
});

describe('CalendarExportService.render', () => {
  const feedVersionOfHouse = jest.fn();
  const feedEntries = jest.fn();
  /** A repository whose two feed reads are replaced; nothing else of it is used here. */
  class FakeLinks extends CalendarLinksRepository {
    public override feedVersionOfHouse = feedVersionOfHouse;
    public override feedEntries = feedEntries;
  }
  const service = new CalendarExportService(new FakeLinks(new DatabaseService(new ConfigService({ DATABASE_URL: 'postgres://u:p@localhost:5432/none', NODE_ENV: 'test' }))), secret);
  const file = (version: number): string => `${secret.feedToken(HOUSE, version)}.ics`;

  beforeEach(() => {
    feedVersionOfHouse.mockReset().mockResolvedValue(2);
    feedEntries.mockReset().mockResolvedValue([{ id: 'b1', checkIn: '2027-05-01', checkOut: '2027-05-04' }]);
  });

  it('answers with the calendar for the current address', async () => {
    const text = await service.render(file(2));
    expect(text).toContain('DTSTART;VALUE=DATE:20270501');
    expect(feedEntries).toHaveBeenCalledWith(HOUSE);
  });

  it('answers null for an old address (after "make a new link"), without reading any bookings', async () => {
    expect(await service.render(file(1))).toBeNull();
    expect(feedEntries).not.toHaveBeenCalled();
  });

  it('answers null for an unknown stay, a wrong signature and anything malformed, the same way', async () => {
    feedVersionOfHouse.mockResolvedValue(null);
    expect(await service.render(file(2))).toBeNull();
    feedVersionOfHouse.mockResolvedValue(2);
    expect(await service.render(`${HOUSE}.${'A'.repeat(43)}.ics`)).toBeNull();
    for (const bad of ['', '.ics', `${secret.feedToken(HOUSE, 2)}`, 'x.ics', `${'a'.repeat(300)}.ics`, `${HOUSE}.ics`, `../../etc/passwd.ics`]) {
      expect(await service.render(bad)).toBeNull();
    }
    expect(feedEntries).not.toHaveBeenCalled();
  });
});
