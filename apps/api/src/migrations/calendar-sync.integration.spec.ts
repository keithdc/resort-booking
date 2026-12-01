/**
 * @file apps/api/src/migrations/calendar-sync.integration.spec.ts
 * @shared Opt-in: proves migration 047 and the calendar sync against a real Postgres (throwaway database)
 *
 * Skipped unless DATABASE_ADMIN_URL is set (a superuser URL). The database is created, migrated, given the three roles
 * and dropped afterwards. The repositories run as the least-privilege app role, exactly like the API. The network is faked.
 *   DATABASE_ADMIN_URL=postgres://resort:resort@localhost:5433/postgres npx jest calendar-sync.integration
 */

import { randomBytes } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Client, Pool } from 'pg';
import { CalendarFetcher } from '../modules/calendar-sync/calendar-fetcher';
import { CalendarLinksRepository } from '../modules/calendar-sync/calendar-links.repository';
import { CalendarSecret } from '../modules/calendar-sync/calendar-secret';
import { CalendarSyncService } from '../modules/calendar-sync/calendar-sync.service';
import type { CalendarLinkRow } from '../modules/calendar-sync/calendar-sync.types';
import { CalendarExportService } from '../modules/calendar-sync/calendar-export.service';
import { urlWithCredentials } from '../shared/database/database-urls';
import { DatabaseService } from '../shared/database/database.service';
import { applyPendingMigrations, poolExecutor } from '../shared/database/migration-files';
import { buildRoleStatements, roleOptionsFromEnv, type RoleSetupOptions } from '../shared/database/roles';

const adminUrl = process.env.DATABASE_ADMIN_URL?.trim() ?? '';
const suite = adminUrl === '' ? describe.skip : describe;

const SUFFIX = randomBytes(4).toString('hex');
const DATABASE = `resort_check_${SUFFIX}`;
const NAMES = { DB_OWNER_ROLE: `cal_owner_${SUFFIX}`, DB_APP_ROLE: `cal_app_${SUFFIX}`, DB_READONLY_ROLE: `cal_ro_${SUFFIX}` };
const PASSWORDS = { DB_OWNER_PASSWORD: `owner-${SUFFIX}-password`, DB_APP_PASSWORD: `app-${SUFFIX}-password`, DB_READONLY_PASSWORD: `readonly-${SUFFIX}-password` };

const ORG = '11111111-1111-1111-1111-111111111111';
const PROPERTY = '22222222-2222-2222-2222-222222222221';
const HOUSE = '33333333-3333-3333-3333-333333333331';
const OTHER_PROPERTY_HOUSE = '33333333-3333-3333-3333-333333333333';
const OTHER_ORG = '99999999-9999-9999-9999-999999999991';
const URL_TEXT = 'https://www.airbnb.com/calendar/ical/9.ics?s=top-secret-token';

const userOf = (url: string): string => decodeURIComponent(new URL(url).username);
const passwordOf = (url: string): string => decodeURIComponent(new URL(url).password);

/** Nights in the future but inside the booking window (the sync ignores anything further), so "today" never interferes. Day 0 is 420 days from now (past the demo bookings the migrations seed). */
const BASE = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()) + 420 * 86_400_000;
const day = (offset: number): string => new Date(BASE + offset * 86_400_000).toISOString().slice(0, 10);
const ics = (...events: { uid: string; start: number; end: number }[]): string =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    ...events.flatMap((event) => ['BEGIN:VEVENT', `UID:${event.uid}`, `DTSTART;VALUE=DATE:${day(event.start).replaceAll('-', '')}`, `DTEND;VALUE=DATE:${day(event.end).replaceAll('-', '')}`, 'END:VEVENT']),
    'END:VCALENDAR',
    '',
  ].join('\r\n');

suite('calendar sync (real Postgres, throwaway database)', () => {
  jest.setTimeout(240_000);
  let admin: Pool;
  let readonly: Pool;
  let database: DatabaseService;
  let links: CalendarLinksRepository;
  let service: CalendarSyncService;
  let exporter: CalendarExportService;
  let secret: CalendarSecret;
  let staffId = '';
  let feed = '';
  let fetchError: Error | null = null;
  let counter = 0;

  /** The real fetcher with its network call replaced: every read returns the text (or the error) a test sets. */
  class FakeFetcher extends CalendarFetcher {
    public override async fetchText(): Promise<string> {
      if (fetchError !== null) {
        throw fetchError;
      }
      return feed;
    }
  }

  /** A new link on HOUSE with its own address (the same address twice for one stay is refused). */
  async function makeLink(houseId = HOUSE, source: 'airbnb' | 'booking_com' | 'other_site' = 'airbnb'): Promise<CalendarLinkRow> {
    counter += 1;
    const url = `${URL_TEXT}-${String(counter)}`;
    const id = await links.insert(
      {
        organizationId: ORG,
        propertyId: PROPERTY,
        houseId,
        label: `Link ${String(counter)}`,
        source,
        urlEncrypted: secret.encryptLink(url, houseId),
        urlHash: secret.linkHash(url, houseId),
        createdByStaffId: staffId,
      },
      async () => undefined,
    );
    const row = await links.findById(ORG, id);
    if (row === null) {
      throw new Error('link was not saved');
    }
    return row;
  }

  const blocks = async (linkId: string): Promise<{ uid: string; start: string; end: string; status: string }[]> =>
    (
      await admin.query<{ uid: string; start: string; end: string; status: string }>(
        `SELECT external_uid AS uid, to_char(check_in, 'YYYY-MM-DD') AS start, to_char(check_out, 'YYYY-MM-DD') AS end, status
         FROM inventory_blocks WHERE calendar_link_id = $1 ORDER BY check_in, external_uid`,
        [linkId],
      )
    ).rows;

  async function realBooking(startOffset: number, endOffset: number, kind: 'reservation' | 'hold' = 'reservation'): Promise<string> {
    const result = await admin.query<{ id: string }>(
      `INSERT INTO inventory_blocks (organization_id, property_id, house_id, kind, status, check_in, check_out, guest_count, payment_method, payment_status,
         booker_name, booker_email, total_cents, paid_cents, currency_code, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6::date, $7::date, 2, $8, 'paid', 'Ada Guest', 'ada@example.com', 96000, 96000, 'EUR', $9) RETURNING id`,
      [
        ORG,
        PROPERTY,
        HOUSE,
        kind,
        kind === 'reservation' ? 'confirmed' : 'active',
        day(startOffset),
        day(endOffset),
        kind === 'reservation' ? 'card' : 'card',
        kind === 'hold' ? new Date(Date.now() + 600_000) : null,
      ],
    );
    return result.rows[0]?.id ?? '';
  }

  const failure = async (promise: Promise<unknown>): Promise<string> => {
    try {
      await promise;
    } catch (error: unknown) {
      return error instanceof Error ? error.message : String(error);
    }
    return '';
  };

  beforeAll(async () => {
    const maintenance = new Client({ connectionString: urlWithCredentials(adminUrl, userOf(adminUrl), passwordOf(adminUrl), 'postgres') });
    await maintenance.connect();
    await maintenance.query(`CREATE DATABASE ${DATABASE}`);
    await maintenance.end();
    admin = new Pool({ connectionString: urlWithCredentials(adminUrl, userOf(adminUrl), passwordOf(adminUrl), DATABASE), max: 3 });
    const options: RoleSetupOptions = roleOptionsFromEnv({ ...PASSWORDS, ...NAMES }, DATABASE);
    await applyPendingMigrations(poolExecutor(admin), { appRole: options.appRole });
    for (const statement of buildRoleStatements(options)) {
      await admin.query(statement.sql);
    }
    database = new DatabaseService(new ConfigService({ DATABASE_URL: urlWithCredentials(adminUrl, options.appRole, options.appPassword, DATABASE), NODE_ENV: 'test' }));
    readonly = new Pool({ connectionString: urlWithCredentials(adminUrl, options.readonlyRole, options.readonlyPassword, DATABASE), max: 1 });
    secret = new CalendarSecret(new ConfigService({ CALENDAR_SECRET_KEY: 'ab'.repeat(32) }));
    links = new CalendarLinksRepository(database);
    service = new CalendarSyncService(links, secret, new FakeFetcher(new ConfigService({})));
    exporter = new CalendarExportService(links, secret);
    staffId = (
      await admin.query<{ id: string }>(`INSERT INTO staff_users (organization_id, full_name, email, password_hash, role) VALUES ($1, 'Ada Admin', 'ada.admin@example.com', 'x:y', 'admin') RETURNING id`, [ORG])
    ).rows[0]?.id ?? '';
    await admin.query(`INSERT INTO organizations (id, name) VALUES ($1, 'Other workspace')`, [OTHER_ORG]);
  });

  afterAll(async () => {
    await database.onModuleDestroy();
    await readonly.end();
    await admin.end();
    const maintenance = new Client({ connectionString: urlWithCredentials(adminUrl, userOf(adminUrl), passwordOf(adminUrl), 'postgres') });
    await maintenance.connect();
    await maintenance.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
    for (const role of Object.values(NAMES)) {
      await maintenance.query(`DROP ROLE IF EXISTS ${role}`);
    }
    await maintenance.end();
  });

  beforeEach(() => {
    fetchError = null;
    feed = ics();
  });

  describe('the database refuses what must never exist', () => {
    const insertLink = (pool: Pool, fields: { org?: string; property?: string; house?: string; source?: string; hash?: string; label?: string }): Promise<unknown> =>
      pool.query(
        `INSERT INTO stay_calendar_links (organization_id, property_id, house_id, label, source, url_encrypted, url_hash)
         VALUES ($1, $2, $3, $4, $5, 'v1:a:b:c', $6)`,
        [fields.org ?? ORG, fields.property ?? PROPERTY, fields.house ?? HOUSE, fields.label ?? 'Test', fields.source ?? 'airbnb', fields.hash ?? randomBytes(32).toString('hex')],
      );

    it('refuses a link whose stay, property and organization do not belong together', async () => {
      expect(await failure(insertLink(admin, { org: OTHER_ORG }))).toContain('stay_calendar_links_house_fk');
      expect(await failure(insertLink(admin, { house: OTHER_PROPERTY_HOUSE }))).toContain('stay_calendar_links_house_fk');
      expect(await failure(insertLink(admin, {}))).toBe('');
    });

    it('refuses a bad source, a bad label, a bad hash and the same link twice for one stay', async () => {
      expect(await failure(insertLink(admin, { source: 'website' }))).toContain('source');
      expect(await failure(insertLink(admin, { source: 'phone_email' }))).toContain('source');
      expect(await failure(insertLink(admin, { label: '' }))).toContain('label');
      expect(await failure(insertLink(admin, { label: 'x'.repeat(61) }))).toContain('label');
      expect(await failure(insertLink(admin, { hash: 'not-a-hash' }))).toContain('url_hash');
      const hash = randomBytes(32).toString('hex');
      expect(await failure(insertLink(admin, { hash }))).toBe('');
      expect(await failure(insertLink(admin, { hash }))).toContain('stay_calendar_links_house_url_key');
    });

    it('only lets a calendar block (never a booking or a hold) carry a link, and only with another site as its source', async () => {
      const link = await makeLink();
      const insertBlock = (kind: string, source: string): Promise<unknown> =>
        admin.query(
          `INSERT INTO inventory_blocks (organization_id, property_id, house_id, kind, status, check_in, check_out, booking_source, calendar_link_id, external_uid)
           VALUES ($1, $2, $3, $4, 'active', $5::date, $6::date, $7, $8, $9)`,
          [ORG, PROPERTY, HOUSE, kind, day(500 + counter), day(502 + counter), source, link.id, `u-${String(counter)}-${kind}-${source}`],
        );
      expect(await failure(insertBlock('reservation', 'airbnb'))).toContain('inventory_blocks_imported_is_channel_block');
      expect(await failure(insertBlock('hold', 'airbnb'))).toContain('inventory_blocks_imported_is_channel_block');
      expect(await failure(insertBlock('block', 'website'))).toContain('inventory_blocks_imported_is_channel_block');
      expect(await failure(insertBlock('block', 'phone_email'))).toContain('inventory_blocks_imported_is_channel_block');
      expect(await failure(insertBlock('block', 'booking_com'))).toBe('');
    });

    it('keeps one block per feed entry per link', async () => {
      const link = await makeLink();
      const insertBlock = (offset: number): Promise<unknown> =>
        admin.query(
          `INSERT INTO inventory_blocks (organization_id, property_id, house_id, kind, status, check_in, check_out, booking_source, calendar_link_id, external_uid)
           VALUES ($1, $2, $3, 'block', 'released', $4::date, $5::date, 'airbnb', $6, 'same-entry')`,
          [ORG, PROPERTY, HOUSE, day(offset), day(offset + 1), link.id],
        );
      expect(await failure(insertBlock(600))).toBe('');
      expect(await failure(insertBlock(610))).toContain('inventory_blocks_link_uid_key');
    });

    it('lets the app role work with links and blocks, but not read them as the read-only role', async () => {
      const link = await makeLink();
      await expect(database.query('UPDATE stay_calendar_links SET label = $2 WHERE id = $1', [link.id, 'Renamed'])).resolves.toBeDefined();
      expect(await failure(readonly.query('SELECT url_encrypted FROM stay_calendar_links'))).toContain('permission denied');
    });
  });

  describe('reading a feed', () => {
    it('blocks the busy nights, never touches a booking, and a second read changes nothing', async () => {
      const link = await makeLink();
      feed = ics({ uid: 'a', start: 10, end: 13 }, { uid: 'b', start: 20, end: 22 });

      const first = await service.syncLink(link);

      expect(first).toMatchObject({ ok: true, ranges: 2, added: 2, released: 0, conflicts: 0 });
      expect(await blocks(link.id)).toEqual([
        { uid: 'a', start: day(10), end: day(13), status: 'active' },
        { uid: 'b', start: day(20), end: day(22), status: 'active' },
      ]);
      const second = await service.syncLink(link);
      expect(second).toMatchObject({ ok: true, ranges: 2, added: 0, moved: 0, released: 0 });
      expect(await blocks(link.id)).toHaveLength(2);
    });

    it('keeps no guest detail on an imported block', async () => {
      const link = await makeLink();
      feed = ics({ uid: 'p', start: 30, end: 31 });
      await service.syncLink(link);
      const row = (await admin.query('SELECT booker_name, booker_email, booker_phone, guest_note, total_cents, payment_method, kind, booking_source FROM inventory_blocks WHERE calendar_link_id = $1', [link.id])).rows[0] as Record<string, unknown>;
      expect(row).toMatchObject({ booker_name: null, booker_email: null, booker_phone: null, total_cents: null, payment_method: null, kind: 'block', booking_source: 'airbnb' });
      expect(row.guest_note).toBe('');
    });

    it('moves a range whose dates changed, and frees a range that left the feed', async () => {
      const link = await makeLink();
      feed = ics({ uid: 'a', start: 40, end: 43 }, { uid: 'b', start: 50, end: 52 });
      await service.syncLink(link);

      feed = ics({ uid: 'a', start: 41, end: 45 });
      const result = await service.syncLink(link);

      expect(result).toMatchObject({ ok: true, ranges: 1, added: 0, moved: 1, released: 1 });
      expect(await blocks(link.id)).toEqual([
        { uid: 'a', start: day(41), end: day(45), status: 'active' },
        { uid: 'b', start: day(50), end: day(52), status: 'released' },
      ]);
    });

    it('blocks a range again when it comes back after being released', async () => {
      const link = await makeLink();
      feed = ics({ uid: 'a', start: 60, end: 62 });
      await service.syncLink(link);
      feed = ics();
      await service.syncLink(link);
      expect((await blocks(link.id))[0]?.status).toBe('released');

      feed = ics({ uid: 'a', start: 60, end: 62 });
      const back = await service.syncLink(link);

      expect(back).toMatchObject({ ok: true, moved: 1 });
      expect((await blocks(link.id))[0]?.status).toBe('active');
    });

    it('NEVER overrides a real booking or a guest in checkout: the clash is reported, the rest of the feed is still read', async () => {
      const link = await makeLink();
      await realBooking(70, 73);
      await realBooking(80, 82, 'hold');
      feed = ics({ uid: 'clash-booking', start: 71, end: 74 }, { uid: 'clash-hold', start: 79, end: 81 }, { uid: 'fine', start: 90, end: 92 });

      const result = await service.syncLink(link);

      expect(result).toMatchObject({ ok: true, ranges: 3, added: 1, conflicts: 2 });
      expect(result.message).toContain('2 busy ranges clash with bookings made here');
      expect(await blocks(link.id)).toEqual([{ uid: 'fine', start: day(90), end: day(92), status: 'active' }]);
      const stored = await links.findById(ORG, link.id);
      expect(stored?.lastConflictCount).toBe(2);
      expect(stored?.lastConflicts).toEqual([
        { start: day(71), end: day(74) },
        { start: day(79), end: day(81) },
      ]);
      // The bookings are exactly as they were.
      const kept = await admin.query<{ n: string }>(`SELECT count(*)::text AS n FROM inventory_blocks WHERE house_id = $1 AND kind IN ('reservation','hold') AND status IN ('confirmed','active') AND check_in >= $2::date AND check_in <= $3::date`, [HOUSE, day(70), day(80)]);
      expect(kept.rows[0]?.n).toBe('2');
    });

    it('treats a range that moves onto a booking as a clash and frees its old nights', async () => {
      const link = await makeLink();
      feed = ics({ uid: 'm', start: 100, end: 102 });
      await service.syncLink(link);
      await realBooking(110, 113);

      feed = ics({ uid: 'm', start: 111, end: 113 });
      const result = await service.syncLink(link);

      expect(result).toMatchObject({ ok: true, conflicts: 1, released: 1 });
      expect(await blocks(link.id)).toEqual([{ uid: 'm', start: day(100), end: day(102), status: 'released' }]);
    });

    it('does not call it a clash when two links hold the same nights (already blocked)', async () => {
      const airbnb = await makeLink(HOUSE, 'airbnb');
      const booking = await makeLink(HOUSE, 'booking_com');
      feed = ics({ uid: 'a', start: 120, end: 124 });
      await service.syncLink(airbnb);

      const second = await service.syncLink(booking);

      expect(second).toMatchObject({ ok: true, ranges: 1, added: 0, conflicts: 0 });
      expect(await blocks(booking.id)).toEqual([]);
    });

    it('makes the blocked nights unavailable to a guest: the database refuses a booking on them', async () => {
      const link = await makeLink();
      feed = ics({ uid: 'z', start: 130, end: 133 });
      await service.syncLink(link);

      expect(await failure(realBooking(131, 132))).toContain('inventory_blocks_no_overlap');
    });

    it('records a failure plainly, adds to the failure count, and leaves the stay\'s blocks alone', async () => {
      const link = await makeLink();
      feed = ics({ uid: 'k', start: 140, end: 142 });
      await service.syncLink(link);

      fetchError = new Error('boom');
      const failed = await service.syncLink((await links.findById(ORG, link.id)) ?? link);
      const twice = await service.syncLink((await links.findById(ORG, link.id)) ?? link);

      expect(failed.ok).toBe(false);
      expect(twice.ok).toBe(false);
      const stored = await links.findById(ORG, link.id);
      expect(stored).toMatchObject({ lastStatus: 'error', consecutiveFailures: 2 });
      expect(stored?.lastError).not.toContain('boom');
      expect(await blocks(link.id)).toEqual([{ uid: 'k', start: day(140), end: day(142), status: 'active' }]);

      fetchError = null;
      await service.syncLink(stored ?? link);
      expect(await links.findById(ORG, link.id)).toMatchObject({ lastStatus: 'ok', consecutiveFailures: 0, lastError: null });
    });

    it('runs an admin\'s audit hook inside the reconcile transaction: a failing audit leaves the calendar as it was', async () => {
      const link = await makeLink();
      feed = ics({ uid: 'q', start: 150, end: 152 });

      const result = await service.syncLink(link, async () => {
        throw new Error('audit insert failed');
      });

      expect(result.ok).toBe(false);
      expect(await blocks(link.id)).toEqual([]);
    });
  });

  describe('removing a link', () => {
    it('frees its nights (released, not deleted), deletes the link, and audits in the same transaction', async () => {
      const link = await makeLink();
      feed = ics({ uid: 'r', start: 160, end: 163 });
      await service.syncLink(link);

      let audited = 0;
      const removed = await links.remove(ORG, link.id, async (_client, details) => {
        audited += details.released;
      });

      expect(removed).toBe(true);
      expect(audited).toBe(1);
      expect(await links.findById(ORG, link.id)).toBeNull();
      const left = (await admin.query('SELECT status, calendar_link_id FROM inventory_blocks WHERE external_uid = $1', ['r'])).rows[0];
      expect(left).toEqual({ status: 'released', calendar_link_id: null });
      // The nights can be booked again.
      expect(await failure(realBooking(161, 162))).toBe('');
    });

    it('keeps the link and the blocks when the audit row fails', async () => {
      const link = await makeLink();
      feed = ics({ uid: 's', start: 170, end: 172 });
      await service.syncLink(link);

      await expect(
        links.remove(ORG, link.id, async () => {
          throw new Error('audit insert failed');
        }),
      ).rejects.toThrow('audit insert failed');

      expect(await links.findById(ORG, link.id)).not.toBeNull();
      expect((await blocks(link.id))[0]?.status).toBe('active');
    });

    it('cannot remove a link of another workspace', async () => {
      const link = await makeLink();
      expect(await links.remove(OTHER_ORG, link.id, async () => undefined)).toBe(false);
      expect(await links.findById(OTHER_ORG, link.id)).toBeNull();
      expect(await links.findById(ORG, link.id)).not.toBeNull();
    });
  });

  describe('pausing a link', () => {
    it('frees its nights at once, forgets its clashes, keeps the link, and is no longer read by the schedule', async () => {
      const link = await makeLink();
      feed = ics({ uid: 'p1', start: 190, end: 193 });
      await service.syncLink(link);
      expect((await blocks(link.id))[0]?.status).toBe('active');
      await admin.query(`UPDATE stay_calendar_links SET last_conflict_count = 2, last_conflicts = '[{"start":"2027-01-01","end":"2027-01-02"}]'::jsonb WHERE id = $1`, [link.id]);
      let audited = -1;

      const changed = await links.setEnabled(ORG, link.id, false, async (_client, details) => {
        audited = details.released;
      });

      expect(changed).toBe(true);
      expect(audited).toBe(1);
      expect((await blocks(link.id))[0]?.status).toBe('released');
      const row = await links.findById(ORG, link.id);
      expect(row).toMatchObject({ enabled: false, lastConflictCount: 0, lastConflicts: [] });
      expect((await links.listDue(15, 500)).map((due) => due.id)).not.toContain(link.id);
      // The nights can be booked while the link is paused.
      expect(await failure(realBooking(191, 192))).toBe('');
    });

    it('makes a resumed link due at once, and the next read blocks its nights again', async () => {
      const link = await makeLink();
      feed = ics({ uid: 'p2', start: 200, end: 203 });
      await service.syncLink(link);
      await links.setEnabled(ORG, link.id, false, async () => undefined);
      await admin.query(`UPDATE stay_calendar_links SET last_attempt_at = now() WHERE id = $1`, [link.id]);

      expect(await links.setEnabled(ORG, link.id, true, async () => undefined)).toBe(true);

      expect((await links.listDue(15, 500)).map((due) => due.id)).toContain(link.id);
      const resumed = await links.findById(ORG, link.id);
      expect(resumed?.enabled).toBe(true);
      await service.syncLink(resumed ?? link);
      expect((await blocks(link.id))[0]?.status).toBe('active');
    });

    it('changes nothing when the audit row fails', async () => {
      const link = await makeLink();
      feed = ics({ uid: 'p3', start: 210, end: 212 });
      await service.syncLink(link);

      await expect(
        links.setEnabled(ORG, link.id, false, async () => {
          throw new Error('audit insert failed');
        }),
      ).rejects.toThrow('audit insert failed');

      expect((await links.findById(ORG, link.id))?.enabled).toBe(true);
      expect((await blocks(link.id))[0]?.status).toBe('active');
    });

    it('cannot pause a link of another workspace', async () => {
      const link = await makeLink();

      expect(await links.setEnabled(OTHER_ORG, link.id, false, async () => undefined)).toBe(false);
      expect((await links.findById(ORG, link.id))?.enabled).toBe(true);
    });
  });

  describe('which links are due', () => {
    it('lists a link never read first, skips one read a moment ago, and waits longer after repeated failures', async () => {
      const fresh = await makeLink();
      const recent = await makeLink();
      const broken = await makeLink();
      await admin.query(`UPDATE stay_calendar_links SET last_attempt_at = now() WHERE id = $1`, [recent.id]);
      await admin.query(`UPDATE stay_calendar_links SET last_attempt_at = now() - interval '20 minutes', consecutive_failures = 6 WHERE id = $1`, [broken.id]);

      const due = (await links.listDue(15, 500)).map((row) => row.id);

      expect(due).toContain(fresh.id);
      expect(due).not.toContain(recent.id);
      expect(due).not.toContain(broken.id);
      await admin.query(`UPDATE stay_calendar_links SET last_attempt_at = now() - interval '2 hours' WHERE id = $1`, [broken.id]);
      expect((await links.listDue(15, 500)).map((row) => row.id)).toContain(broken.id);
    });

    it('never lists a switched-off link, and a manual check has a cooldown', async () => {
      const off = await makeLink();
      await admin.query(`UPDATE stay_calendar_links SET enabled = false WHERE id = $1`, [off.id]);
      expect((await links.listDue(15, 500)).map((row) => row.id)).not.toContain(off.id);

      const link = await makeLink();
      expect(await links.claimCheck(ORG, link.id, 20)).toBe(true);
      expect(await links.claimCheck(ORG, link.id, 20)).toBe(false);
      expect(await links.claimCheck(OTHER_ORG, link.id, 0)).toBe(false);
    });
  });

  describe('the feed we publish', () => {
    it('lists confirmed bookings, a guest in checkout and manual blocks, and nothing else', async () => {
      const house = '33333333-3333-3333-3333-333333333332';
      const insert = (kind: string, status: string, offset: number, extra: { expires?: Date; link?: string } = {}): Promise<unknown> =>
        admin.query(
          `INSERT INTO inventory_blocks (organization_id, property_id, house_id, kind, status, check_in, check_out, guest_count, booking_source, expires_at, calendar_link_id, external_uid, booker_name, booker_email)
           VALUES ($1, $2, $3, $4, $5, $6::date, $7::date, CASE WHEN $4 = 'block' THEN NULL ELSE 2 END, $8, $9, $10, $11, $12, $13)`,
          [
            ORG,
            PROPERTY,
            house,
            kind,
            status,
            day(offset),
            day(offset + 2),
            extra.link === undefined ? 'website' : 'airbnb',
            extra.expires ?? null,
            extra.link ?? null,
            extra.link === undefined ? null : `feed-${String(offset)}`,
            kind === 'block' ? null : 'Secret Guest Name',
            kind === 'block' ? null : 'secret.guest@example.com',
          ],
        );
      const importedLink = await makeLink(house);
      await insert('reservation', 'confirmed', 200);
      await insert('reservation', 'cancelled', 210);
      await insert('hold', 'active', 220, { expires: new Date(Date.now() + 600_000) });
      await insert('hold', 'active', 230, { expires: new Date(Date.now() - 600_000) });
      await insert('hold', 'released', 240);
      await insert('block', 'active', 250);
      await insert('block', 'active', 260, { link: importedLink.id });

      const entries = await links.feedEntries(house);
      const starts = entries.filter((entry) => entry.checkIn >= day(200)).map((entry) => entry.checkIn);

      expect(starts).toEqual([day(200), day(220), day(250)]);
    });

    it('serves the file for the current address only, with no personal detail, and an old address after a renewal answers nothing', async () => {
      const house = '33333333-3333-3333-3333-333333333332';
      const version = await links.feedVersion(ORG, house);
      expect(version).toBe(1);
      const file = `${secret.feedToken(house, version ?? 1)}.ics`;

      const text = await exporter.render(file);

      expect(text).toContain('BEGIN:VCALENDAR');
      expect(text).toContain('SUMMARY:Reserved');
      for (const leak of ['Secret Guest', 'secret.guest', '96000', 'airbnb']) {
        expect(text).not.toContain(leak);
      }
      const next = await links.bumpFeedVersion(ORG, house, async () => undefined);
      expect(next).toBe(2);
      expect(await exporter.render(file)).toBeNull();
      expect(await exporter.render(`${secret.feedToken(house, 2)}.ics`)).toContain('BEGIN:VCALENDAR');
    });

    it('keeps the old version when the renewal\'s audit row fails, and cannot renew another workspace\'s stay', async () => {
      const before = await links.feedVersion(ORG, HOUSE);
      await expect(
        links.bumpFeedVersion(ORG, HOUSE, async () => {
          throw new Error('audit insert failed');
        }),
      ).rejects.toThrow('audit insert failed');
      expect(await links.feedVersion(ORG, HOUSE)).toBe(before);
      expect(await links.bumpFeedVersion(OTHER_ORG, HOUSE, async () => undefined)).toBeNull();
      expect(await links.feedVersion(OTHER_ORG, HOUSE)).toBeNull();
    });
  });

  describe('what needs a look', () => {
    it('counts links with repeated failures and ranges that clash, for one workspace only', async () => {
      const bad = await makeLink();
      await admin.query(`UPDATE stay_calendar_links SET consecutive_failures = 3 WHERE id = $1`, [bad.id]);
      const clash = await makeLink();
      await admin.query(`UPDATE stay_calendar_links SET last_status = 'ok', last_conflict_count = 4 WHERE id = $1`, [clash.id]);

      const mine = await links.attention(ORG, null);

      expect(mine.problemLinks).toBeGreaterThanOrEqual(1);
      expect(mine.clashDates).toBeGreaterThanOrEqual(4);
      expect(await links.attention(OTHER_ORG, null)).toEqual({ problemLinks: 0, clashDates: 0 });
    });
  });
});
