/**
 * @file apps/api/src/modules/calendar-sync/calendar-sync.service.spec.ts
 * @feature calendar-sync
 * The network and the database are faked: this checks what reading one link does and records.
 */

import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { CalendarFetcher } from './calendar-fetcher';
import { CalendarLinksRepository, type LinkResult } from './calendar-links.repository';
import { CalendarSecret } from './calendar-secret';
import { CalendarSyncService, failureMessage } from './calendar-sync.service';
import type { CalendarLinkRow, ReconcileOutcome } from './calendar-sync.types';
import { CalendarParseError } from './ical-parser';
import { CalendarFetchError } from './safe-fetch';

const HOUSE = '33333333-3333-4333-8333-333333333331';
const URL_TEXT = 'https://www.airbnb.com/calendar/ical/9.ics?s=top-secret-token';
const secret = new CalendarSecret(new ConfigService({ CALENDAR_SECRET_KEY: 'ab'.repeat(32) }));
const TODAY_ISO = new Date().toISOString().slice(0, 10);
const day = (offset: number): string => new Date(Date.parse(`${TODAY_ISO}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
const FEED = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:a@x', `DTSTART;VALUE=DATE:${day(10)}`, `DTEND;VALUE=DATE:${day(13)}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');

function link(overrides: Partial<CalendarLinkRow> = {}): CalendarLinkRow {
  return {
    id: '11111111-aaaa-4aaa-8aaa-111111111111',
    organizationId: 'org-1',
    propertyId: 'prop-1',
    houseId: HOUSE,
    houseName: 'Lake Chalet',
    timezone: 'Europe/Paris',
    label: 'Airbnb',
    source: 'airbnb',
    urlEncrypted: secret.encryptLink(URL_TEXT, HOUSE),
    enabled: true,
    createdAt: new Date(),
    lastAttemptAt: null,
    lastSyncedAt: null,
    lastStatus: null,
    lastError: null,
    lastRangeCount: 0,
    lastConflictCount: 0,
    lastConflicts: [],
    consecutiveFailures: 0,
    ...overrides,
  };
}

const OUTCOME: ReconcileOutcome = { blocked: 1, added: 1, moved: 0, released: 0, conflicts: [], alreadyBlocked: 0 };

describe('CalendarSyncService.syncLink', () => {
  const fetchText = jest.fn();
  const reconcile = jest.fn();
  const recordResult = jest.fn();
  const logs: string[] = [];
  let service: CalendarSyncService;

  beforeEach(async () => {
    jest.resetAllMocks();
    logs.length = 0;
    for (const level of ['log', 'warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]): void => {
        logs.push(String(args[0]));
      });
    }
    fetchText.mockResolvedValue(FEED);
    reconcile.mockResolvedValue(OUTCOME);
    recordResult.mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        CalendarSyncService,
        { provide: CalendarSecret, useValue: secret },
        { provide: CalendarFetcher, useValue: { fetchText } },
        { provide: CalendarLinksRepository, useValue: { reconcile, recordResult } },
      ],
    }).compile();
    service = moduleRef.get(CalendarSyncService);
  });

  it('reads the saved address, brings the stay in line, and records a success', async () => {
    const result = await service.syncLink(link());

    expect(fetchText).toHaveBeenCalledWith(URL_TEXT);
    const ranges = reconcile.mock.calls[0]?.[1] as { uid: string }[];
    expect(ranges.map((range) => range.uid)).toEqual(['a@x']);
    expect(result).toMatchObject({ ok: true, ranges: 1, added: 1, conflicts: 0, message: null });
    expect(recordResult).toHaveBeenCalledWith('11111111-aaaa-4aaa-8aaa-111111111111', { ok: true, error: null, ranges: 1, conflicts: [], conflictCount: 0 });
  });

  it('passes an admin\'s audit hook to the reconcile, so the change and its row share a transaction', async () => {
    const audit = jest.fn();
    await service.syncLink(link(), audit);
    expect(reconcile.mock.calls[0]?.[2]).toBe(audit);
  });

  it('reports clashes with real bookings in a plain sentence and remembers them', async () => {
    reconcile.mockResolvedValue({ ...OUTCOME, conflicts: [{ start: '2027-06-01', end: '2027-06-03' }, { start: '2027-07-01', end: '2027-07-02' }] });

    const result = await service.syncLink(link());

    expect(result.ok).toBe(true);
    expect(result.conflicts).toBe(2);
    expect(result.message).toContain('2 busy ranges clash with bookings made here');
    const recorded = recordResult.mock.calls[0]?.[1] as LinkResult;
    expect(recorded.conflictCount).toBe(2);
    expect(recorded.conflicts).toHaveLength(2);
  });

  it('records a failure with a plain sentence and never throws, whatever goes wrong', async () => {
    for (const failure of [
      new CalendarFetchError('refused', 'The other site did not give the calendar.'),
      new CalendarParseError('The address did not return a calendar file.'),
      new Error(`connect ECONNREFUSED ${URL_TEXT}`),
    ]) {
      recordResult.mockClear();
      fetchText.mockRejectedValueOnce(failure);
      const result = await service.syncLink(link({ consecutiveFailures: 1 }));
      expect(result.ok).toBe(false);
      expect(reconcile).not.toHaveBeenCalled();
      const recorded = recordResult.mock.calls[0]?.[1] as LinkResult;
      expect(recorded.ok).toBe(false);
      expect(recorded.error).not.toContain('top-secret');
      expect(recorded.error).not.toContain('airbnb.com');
      expect(recorded.error).not.toContain('ECONNREFUSED');
    }
  });

  it('says so plainly when the saved link can no longer be read (another key)', async () => {
    const other = new CalendarSecret(new ConfigService({ CALENDAR_SECRET_KEY: 'cd'.repeat(32) }));
    const result = await service.syncLink(link({ urlEncrypted: other.encryptLink(URL_TEXT, HOUSE) }));
    expect(result.ok).toBe(false);
    expect(result.message).toContain('add it again');
    expect(fetchText).not.toHaveBeenCalled();
  });

  it('turns a database failure while reading into a recorded problem', async () => {
    reconcile.mockRejectedValue(new Error('deadlock detected'));
    const result = await service.syncLink(link());
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain('deadlock');
  });

  it('still returns when even recording the failure fails', async () => {
    fetchText.mockRejectedValue(new Error('boom'));
    recordResult.mockRejectedValue(new Error('db down'));
    await expect(service.syncLink(link())).resolves.toMatchObject({ ok: false });
  });

  it('logs counts and a short id, never the address or the other site\'s text', async () => {
    await service.syncLink(link());
    fetchText.mockRejectedValueOnce(new CalendarFetchError('refused', 'nope'));
    await service.syncLink(link());
    const text = logs.join('\n');
    expect(text).toContain('calendar.sync link=11111111');
    expect(text).toContain('calendar.sync_failed');
    expect(text).not.toContain('top-secret');
    expect(text).not.toContain('airbnb.com');
    expect(text).not.toContain('a@x');
  });
});

describe('failureMessage', () => {
  it('keeps the words of the errors made for people, and replaces everything else', () => {
    expect(failureMessage(new CalendarFetchError('timeout', 'The other site took too long to answer.'))).toBe('The other site took too long to answer.');
    expect(failureMessage(new Error('internal detail with a secret'))).toBe('Something went wrong while reading the calendar. It will be tried again.');
  });
});
