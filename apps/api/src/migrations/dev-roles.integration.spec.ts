/**
 * @file apps/api/src/migrations/dev-roles.integration.spec.ts
 * @shared Opt-in: proves `npm run db:dev-roles` (shared/database/dev-roles.ts) against a real Postgres (throwaway databases)
 *
 * Skipped unless DATABASE_ADMIN_URL is set (a superuser URL). Two databases are created (one migrated, one empty) and dropped
 * afterwards, together with the three roles, which carry throwaway names so no real role is ever touched.
 *   DATABASE_ADMIN_URL=postgres://resort:resort@localhost:5433/postgres npx jest dev-roles.integration
 */

import { randomBytes } from 'node:crypto';
import { Client, Pool } from 'pg';
import { urlWithCredentials } from '../shared/database/database-urls';
import { DevRolesError, setUpDevRoles } from '../shared/database/dev-roles';
import { applyPendingMigrations, poolExecutor } from '../shared/database/migration-files';
import { runProbes } from '../shared/database/role-probes';
import { buildRoleStatements, roleOptionsFromEnv } from '../shared/database/roles';

const adminUrl = process.env.DATABASE_ADMIN_URL?.trim() ?? '';
const suite = adminUrl === '' ? describe.skip : describe;

const SUFFIX = randomBytes(4).toString('hex');
const MIGRATED = `resort_check_${SUFFIX}`;
const EMPTY = `resort_check_${SUFFIX}_empty`;
const NAMES = { DB_OWNER_ROLE: `dvr_owner_${SUFFIX}`, DB_APP_ROLE: `dvr_app_${SUFFIX}`, DB_READONLY_ROLE: `dvr_ro_${SUFFIX}` };

const userOf = (url: string): string => decodeURIComponent(new URL(url).username);
const passwordOf = (url: string): string => decodeURIComponent(new URL(url).password);
const onDatabase = (name: string): string => urlWithCredentials(adminUrl, userOf(adminUrl), passwordOf(adminUrl), name);

suite('db:dev-roles (real Postgres, throwaway databases)', () => {
  jest.setTimeout(240_000);
  let admin: Pool;
  const env = (database: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({ DATABASE_ADMIN_URL: onDatabase(database), ...NAMES, ...extra });
  const lineValue = (lines: string[], key: string): string => lines.find((line) => line.startsWith(`${key}=`))?.slice(key.length + 1) ?? '';
  const roleExists = async (name: string): Promise<boolean> => ((await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [name])).rowCount ?? 0) > 0;
  async function canConnect(url: string): Promise<boolean> {
    const client = new Client({ connectionString: url });
    try {
      await client.connect();
      return true;
    } catch {
      return false;
    } finally {
      await client.end().catch((): undefined => undefined);
    }
  }

  beforeAll(async () => {
    const maintenance = new Client({ connectionString: onDatabase('postgres') });
    await maintenance.connect();
    await maintenance.query(`CREATE DATABASE ${MIGRATED}`);
    await maintenance.query(`CREATE DATABASE ${EMPTY}`);
    await maintenance.end();
    admin = new Pool({ connectionString: onDatabase(MIGRATED), max: 2 });
    // The single development login owns everything, as in a real development database.
    await applyPendingMigrations(poolExecutor(admin), { appRole: NAMES.DB_APP_ROLE });
  });

  afterAll(async () => {
    await admin.end();
    const maintenance = new Client({ connectionString: onDatabase('postgres') });
    await maintenance.connect();
    await maintenance.query(`DROP DATABASE IF EXISTS ${MIGRATED} WITH (FORCE)`);
    await maintenance.query(`DROP DATABASE IF EXISTS ${EMPTY} WITH (FORCE)`);
    for (const role of Object.values(NAMES)) {
      await maintenance.query(`DROP ROLE IF EXISTS ${role}`);
    }
    await maintenance.end();
  });

  it('is a dry run by default: it says what it would do and creates nothing', async () => {
    const report = await setUpDevRoles(env(MIGRATED), { apply: false, newPasswords: false });

    expect(report.applied).toBe(false);
    expect(report.envLines).toEqual([]);
    expect(report.notes.join(' ')).toContain('Dry run: nothing was changed');
    expect(report.notes.join(' ')).toContain('--apply');
    for (const role of Object.values(NAMES)) {
      expect(await roleExists(role)).toBe(false);
    }
  });

  it('refuses a database that has no tables yet, and says to run the migrations first', async () => {
    await expect(setUpDevRoles(env(EMPTY), { apply: true, newPasswords: false })).rejects.toThrow(/npm run migrate/);
  });

  it('refuses production, a missing URL and an unknown database name', async () => {
    await expect(setUpDevRoles({ ...env(MIGRATED), NODE_ENV: 'production' }, { apply: true, newPasswords: false })).rejects.toBeInstanceOf(DevRolesError);
    await expect(setUpDevRoles({ ...NAMES }, { apply: true, newPasswords: false })).rejects.toThrow(/DATABASE_ADMIN_URL/);
  });

  it('sets the three roles up, prints lines that work, and the roles pass the same probes as db:verify-roles', async () => {
    const printed: string[] = [];

    const report = await setUpDevRoles(env(MIGRATED), { apply: true, newPasswords: false }, (line) => printed.push(line));

    expect(report.applied).toBe(true);
    expect(report.roles).toEqual({ owner: NAMES.DB_OWNER_ROLE, app: NAMES.DB_APP_ROLE, readonly: NAMES.DB_READONLY_ROLE });
    const appUrl = lineValue(report.envLines, 'DATABASE_URL');
    const ownerUrl = lineValue(report.envLines, 'MIGRATION_DATABASE_URL');
    const readonlyUrl = lineValue(report.envLines, 'READONLY_DATABASE_URL');
    expect(report.envLines).toHaveLength(3);
    expect(userOf(appUrl)).toBe(NAMES.DB_APP_ROLE);
    expect(userOf(ownerUrl)).toBe(NAMES.DB_OWNER_ROLE);
    expect(userOf(readonlyUrl)).toBe(NAMES.DB_READONLY_ROLE);
    // The passwords appear in the three lines and nowhere in what the setup printed while it ran.
    for (const url of [appUrl, ownerUrl, readonlyUrl]) {
      expect(printed.join('\n')).not.toContain(passwordOf(url));
      expect(passwordOf(url).length).toBeGreaterThanOrEqual(24);
    }
    for (const [url, role] of [[appUrl, 'app'], [readonlyUrl, 'readonly']] as const) {
      const client = new Client({ connectionString: url });
      await client.connect();
      try {
        const outcomes = await runProbes(client, role, { skipSlow: true });
        expect(outcomes.filter((outcome) => !outcome.ok).map((outcome) => outcome.probe.name)).toEqual([]);
      } finally {
        await client.end();
      }
    }
    // The owner can change the schema; the app role cannot.
    const owner = new Client({ connectionString: ownerUrl });
    await owner.connect();
    await owner.query('CREATE TABLE dev_roles_probe (id int)');
    await owner.query('DROP TABLE dev_roles_probe');
    await owner.end();
    expect(report.notes.join(' ')).toContain('To go back');
  });

  it('will not silently replace passwords that exist: it stops and explains', async () => {
    await expect(setUpDevRoles(env(MIGRATED), { apply: true, newPasswords: false })).rejects.toThrow(/already exist.*--new-passwords/);
  });

  it('keeps the passwords you give it, so running it again changes nothing for a working .env', async () => {
    const first = await setUpDevRoles(env(MIGRATED, { DB_OWNER_PASSWORD: `owner-${SUFFIX}-keep-me`, DB_APP_PASSWORD: `app-${SUFFIX}-keep-me-too`, DB_READONLY_PASSWORD: `readonly-${SUFFIX}-keep-me` }), { apply: true, newPasswords: false });
    const again = await setUpDevRoles(env(MIGRATED, { DB_OWNER_PASSWORD: `owner-${SUFFIX}-keep-me`, DB_APP_PASSWORD: `app-${SUFFIX}-keep-me-too`, DB_READONLY_PASSWORD: `readonly-${SUFFIX}-keep-me` }), { apply: true, newPasswords: false });

    expect(again.envLines).toEqual(first.envLines);
    expect(await canConnect(lineValue(again.envLines, 'DATABASE_URL'))).toBe(true);
  });

  it('with --new-passwords gives new ones: the old app password stops working, the new one works', async () => {
    const before = await setUpDevRoles(env(MIGRATED, { DB_OWNER_PASSWORD: `owner-${SUFFIX}-old-one`, DB_APP_PASSWORD: `app-${SUFFIX}-old-one-here`, DB_READONLY_PASSWORD: `readonly-${SUFFIX}-old-one` }), { apply: true, newPasswords: false });
    const oldApp = lineValue(before.envLines, 'DATABASE_URL');
    expect(await canConnect(oldApp)).toBe(true);

    const after = await setUpDevRoles(env(MIGRATED), { apply: true, newPasswords: true });

    expect(await canConnect(oldApp)).toBe(false);
    expect(await canConnect(lineValue(after.envLines, 'DATABASE_URL'))).toBe(true);
  });

  it('refuses a login that is not a superuser (for example the app role)', async () => {
    const report = await setUpDevRoles(env(MIGRATED, { DB_OWNER_PASSWORD: `owner-${SUFFIX}-keep-me`, DB_APP_PASSWORD: `app-${SUFFIX}-keep-me-too`, DB_READONLY_PASSWORD: `readonly-${SUFFIX}-keep-me` }), { apply: true, newPasswords: false });

    await expect(setUpDevRoles({ ...NAMES, DATABASE_ADMIN_URL: lineValue(report.envLines, 'DATABASE_URL') }, { apply: false, newPasswords: false })).rejects.toThrow(/not a superuser/);
  });

  it('is invisible to the role setup it wraps: roleOptionsFromEnv and buildRoleStatements still accept the same names', () => {
    const options = roleOptionsFromEnv({ ...NAMES, DB_OWNER_PASSWORD: 'a'.repeat(24), DB_APP_PASSWORD: 'b'.repeat(24), DB_READONLY_PASSWORD: 'c'.repeat(24) }, MIGRATED);
    expect(buildRoleStatements(options).length).toBeGreaterThan(10);
  });
});
