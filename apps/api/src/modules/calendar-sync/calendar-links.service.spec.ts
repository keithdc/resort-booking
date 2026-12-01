/**
 * @file apps/api/src/modules/calendar-sync/calendar-links.service.spec.ts
 * @feature calendar-sync
 */

import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Client, type PoolClient } from 'pg';
import { AuditService } from '../../shared/audit/audit.service';
import { CalendarFetcher } from './calendar-fetcher';
import { CalendarLinksRepository } from './calendar-links.repository';
import { CalendarLinksService, MAX_LINKS_PER_STAY, maskUrl } from './calendar-links.service';
import { CalendarSecret } from './calendar-secret';
import { CalendarSyncService } from './calendar-sync.service';
import type { CalendarLinkRow, SyncResult } from './calendar-sync.types';
import { CalendarFetchError } from './safe-fetch';

const HOUSE = '33333333-3333-4333-8333-333333333331';
const URL_TEXT = 'https://www.airbnb.com/calendar/ical/9.ics?s=top-secret-token';
const secret = new CalendarSecret(new ConfigService({ CALENDAR_SECRET_KEY: 'ab'.repeat(32) }));
const ADMIN = { id: 's-admin', organizationId: 'org-1', role: 'admin' as const };
const EMPLOYEE = { id: 's-emp', organizationId: 'org-1', role: 'employee' as const };
/** A stand-in for the transaction's connection: a real `pg` Client that never connects. */
const CLIENT: PoolClient = Object.assign(new Client(), { release: (): void => undefined });

function row(overrides: Partial<CalendarLinkRow> = {}): CalendarLinkRow {
  return {
    id: 'link-1',
    organizationId: 'org-1',
    propertyId: 'prop-1',
    houseId: HOUSE,
    houseName: 'Lake Chalet',
    timezone: 'Europe/Paris',
    label: 'Airbnb',
    source: 'airbnb',
    urlEncrypted: secret.encryptLink(URL_TEXT, HOUSE),
    enabled: true,
    createdAt: new Date('2027-01-01T00:00:00Z'),
    lastAttemptAt: new Date('2027-01-02T00:00:00Z'),
    lastSyncedAt: new Date('2027-01-02T00:00:00Z'),
    lastStatus: 'ok',
    lastError: null,
    lastRangeCount: 3,
    lastConflictCount: 0,
    lastConflicts: [],
    consecutiveFailures: 0,
    ...overrides,
  };
}

const OK: SyncResult = { ok: true, ranges: 3, added: 3, moved: 0, released: 0, conflicts: 0, message: null };

describe('maskUrl', () => {
  it('keeps the host and the last four characters, nothing that opens the link', () => {
    expect(maskUrl(URL_TEXT)).toBe('www.airbnb.com · …oken');
    expect(maskUrl(URL_TEXT)).not.toContain('top-secret');
    expect(maskUrl('not a url')).toBe('unreadable link');
  });
});

describe('CalendarLinksService', () => {
  const findHouse = jest.fn();
  const listForHouse = jest.fn();
  const findById = jest.fn();
  const countForHouse = jest.fn();
  const insert = jest.fn();
  const remove = jest.fn();
  const setEnabled = jest.fn();
  const claimCheck = jest.fn();
  const feedVersion = jest.fn();
  const bumpFeedVersion = jest.fn();
  const check = jest.fn();
  const read = jest.fn();
  const syncLink = jest.fn();
  const recordInTransaction = jest.fn();
  const recordBy = jest.fn();
  let service: CalendarLinksService;

  async function build(env: Record<string, string> = { API_PUBLIC_URL: 'https://api.example.com/' }): Promise<void> {
    const moduleRef = await Test.createTestingModule({
      providers: [
        CalendarLinksService,
        { provide: ConfigService, useValue: new ConfigService(env) },
        { provide: CalendarSecret, useValue: secret },
        { provide: CalendarFetcher, useValue: { check } },
        { provide: CalendarSyncService, useValue: { read, syncLink } },
        { provide: AuditService, useValue: { recordInTransaction, recordBy } },
        { provide: CalendarLinksRepository, useValue: { findHouse, listForHouse, findById, countForHouse, insert, remove, setEnabled, claimCheck, feedVersion, bumpFeedVersion } },
      ],
    }).compile();
    service = moduleRef.get(CalendarLinksService);
  }

  beforeEach(async () => {
    jest.resetAllMocks();
    findHouse.mockResolvedValue({ id: HOUSE, propertyId: 'prop-1', name: 'Lake Chalet', timezone: 'Europe/Paris' });
    listForHouse.mockResolvedValue([row()]);
    findById.mockResolvedValue(row());
    countForHouse.mockResolvedValue(0);
    insert.mockImplementation(async (_input: unknown, audit: (client: PoolClient, id: string) => Promise<void>) => {
      await audit(CLIENT, 'link-1');
      return 'link-1';
    });
    remove.mockImplementation(async (_org: string, _id: string, audit: (client: PoolClient, removed: { houseId: string; label: string; source: string; released: number }) => Promise<void>) => {
      await audit(CLIENT, { houseId: HOUSE, label: 'Airbnb', source: 'airbnb', released: 2 });
      return true;
    });
    setEnabled.mockImplementation(async (_org: string, _id: string, _enabled: boolean, audit: (client: PoolClient, changed: { houseId: string; label: string; source: string; released: number }) => Promise<void>) => {
      await audit(CLIENT, { houseId: HOUSE, label: 'Airbnb', source: 'airbnb', released: 4 });
      return true;
    });
    claimCheck.mockResolvedValue(true);
    feedVersion.mockResolvedValue(2);
    bumpFeedVersion.mockImplementation(async (_org: string, _house: string, audit: (client: PoolClient, version: number) => Promise<void>) => {
      await audit(CLIENT, 3);
      return 3;
    });
    check.mockReturnValue('www.airbnb.com');
    read.mockResolvedValue({ ranges: [], warnings: [], skipped: {} });
    syncLink.mockResolvedValue(OK);
    recordInTransaction.mockResolvedValue(undefined);
    recordBy.mockResolvedValue(true);
    await build();
  });

  describe('overview', () => {
    it('shows an admin the links (masked) and the private address of our own calendar', async () => {
      const overview = await service.overview(ADMIN, HOUSE);

      expect(overview.links).toHaveLength(1);
      expect(overview.links[0]).toMatchObject({ id: 'link-1', label: 'Airbnb', source: 'airbnb', status: 'ok', rangeCount: 3, maskedUrl: 'www.airbnb.com · …oken' });
      expect(JSON.stringify(overview.links)).not.toContain('top-secret');
      expect(overview.exportFeed?.path).toBe(`/calendar/${secret.feedToken(HOUSE, 2)}.ics`);
      expect(overview.exportFeed?.url).toBe(`https://api.example.com${overview.exportFeed?.path ?? ''}`);
    });

    it('shows an employee the links but NOT the private address', async () => {
      const overview = await service.overview(EMPLOYEE, HOUSE);
      expect(overview.links).toHaveLength(1);
      expect(overview.exportFeed).toBeNull();
      expect(feedVersion).not.toHaveBeenCalled();
    });

    it('gives only the path when the public address of the API is not set', async () => {
      await build({});
      expect((await service.overview(ADMIN, HOUSE)).exportFeed?.url).toBeNull();
    });

    it('says never, ok or problem, and carries the last error and the clashes', async () => {
      listForHouse.mockResolvedValue([
        row({ lastStatus: null, lastSyncedAt: null, lastAttemptAt: null }),
        row({ id: 'l2', lastStatus: 'error', lastError: 'The other site could not give the calendar right now.', consecutiveFailures: 4 }),
        row({ id: 'l3', lastConflicts: [{ start: '2027-06-01', end: '2027-06-03' }], lastConflictCount: 1 }),
      ]);
      const links = (await service.overview(ADMIN, HOUSE)).links;
      expect(links.map((link) => link.status)).toEqual(['never', 'problem', 'ok']);
      expect(links[1]).toMatchObject({ lastError: 'The other site could not give the calendar right now.', consecutiveFailures: 4 });
      expect(links[2]?.clashes).toEqual([{ start: '2027-06-01', end: '2027-06-03' }]);
    });

    it('survives a link that can no longer be decrypted', async () => {
      listForHouse.mockResolvedValue([row({ urlEncrypted: 'garbage' })]);
      expect((await service.overview(ADMIN, HOUSE)).links[0]?.maskedUrl).toContain('remove it and add it again');
    });

    it('answers 404 for a stay of another workspace', async () => {
      findHouse.mockResolvedValue(null);
      await expect(service.overview(ADMIN, HOUSE)).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('add', () => {
    const input = { label: ' Airbnb ', source: 'airbnb' as const, url: URL_TEXT };

    it('reads the calendar first, saves it ENCRYPTED, audits in the same transaction, then reads it for real', async () => {
      const added = await service.add(ADMIN, HOUSE, input);

      expect(check).toHaveBeenCalledWith(URL_TEXT);
      expect(read).toHaveBeenCalledWith(URL_TEXT, 'Europe/Paris');
      const saved = insert.mock.calls[0]?.[0] as { urlEncrypted: string; urlHash: string; label: string; organizationId: string };
      expect(saved.label).toBe('Airbnb');
      expect(saved.organizationId).toBe('org-1');
      expect(saved.urlEncrypted).not.toContain('airbnb');
      expect(secret.decryptLink(saved.urlEncrypted, HOUSE)).toBe(URL_TEXT);
      expect(saved.urlHash).toBe(secret.linkHash(URL_TEXT, HOUSE));
      expect(recordInTransaction).toHaveBeenCalledWith(CLIENT, { organizationId: 'org-1', staffUserId: 's-admin' }, 'calendar.link_added', {
        targetType: 'calendar_link',
        targetId: 'link-1',
        metadata: { source: 'airbnb', stayId: HOUSE },
      });
      expect(JSON.stringify(recordInTransaction.mock.calls)).not.toContain('top-secret');
      expect(JSON.stringify(recordInTransaction.mock.calls)).not.toContain('airbnb.com');
      expect(syncLink).toHaveBeenCalledTimes(1);
      expect(added.check).toMatchObject({ ok: true, ranges: 3, added: 3 });
      expect(JSON.stringify(added)).not.toContain('top-secret');
    });

    it('saves nothing when the address is not allowed (a private address, plain http, a web page)', async () => {
      check.mockImplementation(() => {
        throw new CalendarFetchError('invalid_link', 'The address must start with https://.');
      });
      await expect(service.add(ADMIN, HOUSE, input)).rejects.toMatchObject({ status: 400, response: { code: 'CALENDAR_LINK_INVALID', message: 'The address must start with https://.' } });
      expect(insert).not.toHaveBeenCalled();
    });

    it('saves nothing when the calendar cannot be read (refused, not a calendar, private after DNS)', async () => {
      read.mockRejectedValue(new CalendarFetchError('blocked_address', 'That address leads to a private network, so it cannot be read.'));
      await expect(service.add(ADMIN, HOUSE, input)).rejects.toMatchObject({ status: 400, response: { code: 'CALENDAR_LINK_INVALID' } });
      expect(insert).not.toHaveBeenCalled();
      expect(syncLink).not.toHaveBeenCalled();
    });

    it('hides an unexpected failure behind a plain sentence', async () => {
      read.mockRejectedValue(new Error(`socket hang up ${URL_TEXT}`));
      await expect(service.add(ADMIN, HOUSE, input)).rejects.toMatchObject({ status: 400, response: { code: 'CALENDAR_LINK_UNREADABLE' } });
      await service.add(ADMIN, HOUSE, input).catch((error: { response: { message: string } }) => {
        expect(error.response.message).not.toContain('top-secret');
      });
    });

    it.each(['', '   ', 'x'.repeat(61), 'bad\u0007label', 'two\nlines'])('refuses the name %j', async (label) => {
      await expect(service.add(ADMIN, HOUSE, { ...input, label })).rejects.toMatchObject({ status: 400, response: { code: 'CALENDAR_LABEL_INVALID' } });
      expect(insert).not.toHaveBeenCalled();
    });

    it('refuses a sixth link on one stay', async () => {
      countForHouse.mockResolvedValue(MAX_LINKS_PER_STAY);
      await expect(service.add(ADMIN, HOUSE, input)).rejects.toMatchObject({ status: 409, response: { code: 'CALENDAR_TOO_MANY_LINKS' } });
      expect(read).not.toHaveBeenCalled();
    });

    it('answers 409 for the same link twice', async () => {
      insert.mockRejectedValue(Object.assign(new Error('duplicate key value'), { code: '23505' }));
      await expect(service.add(ADMIN, HOUSE, input)).rejects.toMatchObject({ status: 409, response: { code: 'CALENDAR_LINK_EXISTS' } });
      expect(syncLink).not.toHaveBeenCalled();
    });

    it('answers 404 for a stay of another workspace, before anything is read', async () => {
      findHouse.mockResolvedValue(null);
      await expect(service.add(ADMIN, HOUSE, input)).rejects.toMatchObject({ status: 404 });
      expect(read).not.toHaveBeenCalled();
    });

    it('fails as a whole when its audit row cannot be written (the link is not kept)', async () => {
      recordInTransaction.mockRejectedValue(new Error('audit insert failed'));
      await expect(service.add(ADMIN, HOUSE, input)).rejects.toThrow('audit insert failed');
      expect(syncLink).not.toHaveBeenCalled();
    });
  });

  describe('check', () => {
    it('reads the link now and audits the change in the same transaction', async () => {
      syncLink.mockImplementation(async (_row: CalendarLinkRow, audit: (client: PoolClient, outcome: { added: number; moved: number; released: number; conflicts: unknown[] }) => Promise<void>) => {
        await audit(CLIENT, { added: 2, moved: 1, released: 0, conflicts: [] });
        return OK;
      });

      const result = await service.check(ADMIN, 'link-1');

      expect(claimCheck).toHaveBeenCalledWith('org-1', 'link-1', 20);
      expect(recordInTransaction).toHaveBeenCalledWith(CLIENT, { organizationId: 'org-1', staffUserId: 's-admin' }, 'calendar.link_checked', {
        targetType: 'calendar_link',
        targetId: 'link-1',
        metadata: { source: 'airbnb', added: 2, moved: 1, released: 0, conflicts: 0 },
      });
      expect(result.check.ok).toBe(true);
      expect(recordBy).not.toHaveBeenCalled();
    });

    it('logs a failed read on its own (nothing changed in the calendar)', async () => {
      syncLink.mockResolvedValue({ ok: false, ranges: 0, added: 0, moved: 0, released: 0, conflicts: 0, message: 'The other site could not give the calendar right now.' });
      const result = await service.check(ADMIN, 'link-1');
      expect(result.check).toMatchObject({ ok: false, message: 'The other site could not give the calendar right now.' });
      expect(recordBy).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org-1', staffUserId: 's-admin' }), 'calendar.link_checked', expect.objectContaining({ metadata: { source: 'airbnb', ok: false } }));
    });

    it('says wait when the link was read a moment ago (429)', async () => {
      claimCheck.mockResolvedValue(false);
      await expect(service.check(ADMIN, 'link-1')).rejects.toMatchObject({ status: 429, response: { code: 'CALENDAR_CHECK_TOO_SOON' } });
      expect(syncLink).not.toHaveBeenCalled();
    });

    it('answers 404 for a link of another workspace', async () => {
      findById.mockResolvedValue(null);
      await expect(service.check(ADMIN, 'link-1')).rejects.toMatchObject({ status: 404 });
      expect(claimCheck).not.toHaveBeenCalled();
    });
  });

  describe('pause and resume', () => {
    it('pauses a link: its nights are released with the audit row in the same transaction (counts only), and nothing is read', async () => {
      const result = await service.setPaused(ADMIN, 'link-1', true);

      expect(setEnabled).toHaveBeenCalledWith('org-1', 'link-1', false, expect.any(Function));
      expect(recordInTransaction).toHaveBeenCalledWith(CLIENT, { organizationId: 'org-1', staffUserId: 's-admin' }, 'calendar.link_paused', {
        targetType: 'calendar_link',
        targetId: 'link-1',
        metadata: { source: 'airbnb', stayId: HOUSE, released: 4 },
      });
      expect(syncLink).not.toHaveBeenCalled();
      expect(result.check).toBeNull();
    });

    it('resumes a paused link and reads it once straight away, so its nights are blocked again', async () => {
      findById.mockResolvedValue(row({ enabled: false }));

      const result = await service.setPaused(ADMIN, 'link-1', false);

      expect(setEnabled).toHaveBeenCalledWith('org-1', 'link-1', true, expect.any(Function));
      expect(recordInTransaction.mock.calls[0]?.[2]).toBe('calendar.link_resumed');
      expect(syncLink).toHaveBeenCalledTimes(1);
      expect(result.check).toMatchObject({ ok: true });
    });

    it('does nothing and writes no audit row when the link is already in that state', async () => {
      await service.setPaused(ADMIN, 'link-1', false);
      findById.mockResolvedValue(row({ enabled: false }));
      await service.setPaused(ADMIN, 'link-1', true);

      expect(setEnabled).not.toHaveBeenCalled();
      expect(recordInTransaction).not.toHaveBeenCalled();
    });

    it('shows a paused link as "paused", whatever its last read said', async () => {
      findById.mockResolvedValue(row({ enabled: false, lastStatus: 'ok' }));
      const result = await service.setPaused(ADMIN, 'link-1', true);

      expect(result.link.status).toBe('paused');
      expect(result.link.enabled).toBe(false);
    });

    it('refuses "Check now" on a paused link, so a paused calendar cannot block nights again behind the scenes', async () => {
      findById.mockResolvedValue(row({ enabled: false }));

      await expect(service.check(ADMIN, 'link-1')).rejects.toMatchObject({ status: 409, response: { code: 'CALENDAR_LINK_PAUSED' } });
      expect(syncLink).not.toHaveBeenCalled();
    });

    it('answers 404 for a link of another workspace', async () => {
      findById.mockResolvedValue(null);

      await expect(service.setPaused(ADMIN, 'link-1', true)).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('remove', () => {
    it('removes the link and audits it in the same transaction, with counts only', async () => {
      await service.remove(ADMIN, 'link-1');
      expect(remove).toHaveBeenCalledWith('org-1', 'link-1', expect.any(Function));
      expect(recordInTransaction).toHaveBeenCalledWith(CLIENT, { organizationId: 'org-1', staffUserId: 's-admin' }, 'calendar.link_removed', {
        targetType: 'calendar_link',
        targetId: 'link-1',
        metadata: { source: 'airbnb', stayId: HOUSE, released: 2 },
      });
      expect(JSON.stringify(recordInTransaction.mock.calls)).not.toContain('Airbnb"');
    });

    it('answers 404 for a link of another workspace', async () => {
      remove.mockResolvedValue(false);
      await expect(service.remove(ADMIN, 'link-1')).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('the export address', () => {
    it('makes a new address: the version goes up, the old address stops, and it is audited', async () => {
      const before = await service.exportFeed(ADMIN, HOUSE);
      const after = await service.renewExportFeed(ADMIN, HOUSE);

      expect(after.path).toBe(`/calendar/${secret.feedToken(HOUSE, 3)}.ics`);
      expect(after.path).not.toBe(before.path);
      expect(recordInTransaction).toHaveBeenCalledWith(CLIENT, { organizationId: 'org-1', staffUserId: 's-admin' }, 'calendar.export_link_renewed', {
        targetType: 'house',
        targetId: HOUSE,
        metadata: { version: 3 },
      });
    });

    it('answers 404 for a stay of another workspace', async () => {
      feedVersion.mockResolvedValue(null);
      await expect(service.exportFeed(ADMIN, HOUSE)).rejects.toMatchObject({ status: 404 });
      findHouse.mockResolvedValue(null);
      await expect(service.renewExportFeed(ADMIN, HOUSE)).rejects.toMatchObject({ status: 404 });
    });
  });
});
