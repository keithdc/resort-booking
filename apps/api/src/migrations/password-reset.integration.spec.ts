/**
 * @file apps/api/src/migrations/password-reset.integration.spec.ts
 * @shared Opt-in: proves migration 049 and PasswordResetRepository (forgot your password) against a real Postgres
 *
 * Skipped unless DATABASE_ADMIN_URL is set (a superuser URL). The database is created, migrated, given the three roles
 * and dropped afterwards.
 *   DATABASE_ADMIN_URL=postgres://resort:resort@localhost:5433/postgres npx jest password-reset.integration
 */

import { createHash, randomBytes } from 'node:crypto';
import { Client, Pool, type PoolClient } from 'pg';
import { PasswordResetRepository } from '../modules/identity/password-reset.repository';
import { urlWithCredentials } from '../shared/database/database-urls';
import { applyPendingMigrations, poolExecutor } from '../shared/database/migration-files';
import { buildRoleStatements, roleOptionsFromEnv, type RoleSetupOptions } from '../shared/database/roles';

const adminUrl = process.env.DATABASE_ADMIN_URL?.trim() ?? '';
const suite = adminUrl === '' ? describe.skip : describe;

const SUFFIX = randomBytes(4).toString('hex');
const DATABASE = `resort_check_${SUFFIX}`;
const NAMES = { DB_OWNER_ROLE: `pwr_owner_${SUFFIX}`, DB_APP_ROLE: `pwr_app_${SUFFIX}`, DB_READONLY_ROLE: `pwr_ro_${SUFFIX}` };
const PASSWORDS = { DB_OWNER_PASSWORD: `owner-${SUFFIX}-password`, DB_APP_PASSWORD: `app-${SUFFIX}-password`, DB_READONLY_PASSWORD: `readonly-${SUFFIX}-password` };

const ORG = '11111111-1111-1111-1111-111111111111';
const userOf = (url: string): string => decodeURIComponent(new URL(url).username);
const passwordOf = (url: string): string => decodeURIComponent(new URL(url).password);
const hashOf = (token: string): string => createHash('sha256').update(token).digest('hex');
const newToken = (): string => randomBytes(32).toString('hex');

suite('forgot your password (real Postgres, throwaway database)', () => {
  jest.setTimeout(240_000);
  let admin: Pool;
  let app: Pool;
  let readonly: Pool;
  let repository: PasswordResetRepository;
  let counter = 0;

  /** The few parts of DatabaseService the repository uses, over the app role's pool. */
  const database = {
    query: (sql: string, params?: unknown[]) => app.query(sql, params),
    withTransaction: async <T>(work: (client: PoolClient) => Promise<T>): Promise<T> => {
      const client = await app.connect();
      try {
        await client.query('BEGIN');
        const value = await work(client);
        await client.query('COMMIT');
        return value;
      } catch (error: unknown) {
        await client.query('ROLLBACK').catch((): void => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  };

  async function person(active = true): Promise<string> {
    counter += 1;
    const result = await admin.query<{ id: string }>(
      `INSERT INTO staff_users (organization_id, full_name, email, password_hash, role, active) VALUES ($1, $2, $3, 'old:hash', 'employee', $4) RETURNING id`,
      [ORG, `Person ${String(counter)}`, `person${String(counter)}@example.com`, active],
    );
    return result.rows[0]?.id ?? '';
  }
  const noAudit = async (): Promise<void> => undefined;
  const failure = async (promise: Promise<unknown>): Promise<string> => {
    try {
      await promise;
    } catch (error: unknown) {
      return error instanceof Error ? error.message : String(error);
    }
    return '';
  };
  const hours = (n: number): Date => new Date(Date.now() + n * 3_600_000);

  beforeAll(async () => {
    const maintenance = new Client({ connectionString: urlWithCredentials(adminUrl, userOf(adminUrl), passwordOf(adminUrl), 'postgres') });
    await maintenance.connect();
    await maintenance.query(`CREATE DATABASE ${DATABASE}`);
    await maintenance.end();
    admin = new Pool({ connectionString: urlWithCredentials(adminUrl, userOf(adminUrl), passwordOf(adminUrl), DATABASE), max: 2 });
    const options: RoleSetupOptions = roleOptionsFromEnv({ ...PASSWORDS, ...NAMES }, DATABASE);
    await applyPendingMigrations(poolExecutor(admin), { appRole: options.appRole });
    for (const statement of buildRoleStatements(options)) {
      await admin.query(statement.sql);
    }
    app = new Pool({ connectionString: urlWithCredentials(adminUrl, options.appRole, options.appPassword, DATABASE), max: 4 });
    readonly = new Pool({ connectionString: urlWithCredentials(adminUrl, options.readonlyRole, options.readonlyPassword, DATABASE), max: 1 });
    repository = new PasswordResetRepository(database as never);
  });

  afterAll(async () => {
    await readonly.end();
    await app.end();
    await admin.end();
    const maintenance = new Client({ connectionString: urlWithCredentials(adminUrl, userOf(adminUrl), passwordOf(adminUrl), 'postgres') });
    await maintenance.connect();
    await maintenance.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
    for (const role of Object.values(NAMES)) {
      await maintenance.query(`DROP ROLE IF EXISTS ${role}`);
    }
    await maintenance.end();
  });

  it('keeps only a 64-character hash, a real expiry, and never two rows with the same hash', async () => {
    const id = await person();
    const token = newToken();
    await repository.issue(id, hashOf(token), hours(1), null, noAudit);

    expect(await failure(app.query(`INSERT INTO password_reset_tokens (staff_user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')`, [id, token.slice(0, 40)]))).toContain('password_reset_tokens_hash_shape');
    expect(await failure(app.query(`INSERT INTO password_reset_tokens (staff_user_id, token_hash, expires_at) VALUES ($1, $2, now() - interval '1 hour')`, [id, hashOf(newToken())]))).toContain('password_reset_tokens_expiry');
    expect(await failure(app.query(`INSERT INTO password_reset_tokens (staff_user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')`, [id, hashOf(token)]))).toContain('password_reset_tokens_hash_idx');
    const stored = await admin.query<{ token_hash: string }>('SELECT token_hash FROM password_reset_tokens WHERE staff_user_id = $1', [id]);
    expect(stored.rows.map((row) => row.token_hash)).toEqual([hashOf(token)]);
    expect(JSON.stringify(stored.rows)).not.toContain(token);
  });

  it('closes earlier links when a new one is asked for: only the newest works', async () => {
    const id = await person();
    const first = newToken();
    const second = newToken();
    await repository.issue(id, hashOf(first), hours(1), null, noAudit);
    await repository.issue(id, hashOf(second), hours(1), null, noAudit);

    expect(await repository.findOpen(hashOf(first))).toBeNull();
    expect(await repository.findOpen(hashOf(second))).toMatchObject({ staffUserId: id });
  });

  it('rolls the new link back when its audit row cannot be written', async () => {
    const id = await person();
    const token = newToken();

    await expect(repository.issue(id, hashOf(token), hours(1), null, () => Promise.reject(new Error('audit down')))).rejects.toThrow('audit down');

    expect(await repository.findOpen(hashOf(token))).toBeNull();
    expect((await admin.query('SELECT 1 FROM password_reset_tokens WHERE staff_user_id = $1', [id])).rowCount).toBe(0);
  });

  it('opens only for an unused, unexpired link of an account that is switched on', async () => {
    const active = await person();
    const off = await person(false);
    const good = newToken();
    const expired = newToken();
    const switchedOff = newToken();
    await repository.issue(active, hashOf(good), hours(1), null, noAudit);
    await admin.query(`INSERT INTO password_reset_tokens (staff_user_id, token_hash, expires_at, created_at) VALUES ($1, $2, now() - interval '1 minute', now() - interval '2 hours')`, [active, hashOf(expired)]);
    await repository.issue(off, hashOf(switchedOff), hours(1), null, noAudit);

    expect(await repository.findOpen(hashOf(good))).not.toBeNull();
    expect(await repository.findOpen(hashOf(expired))).toBeNull();
    expect(await repository.findOpen(hashOf(switchedOff))).toBeNull();
    expect(await repository.findOpen(hashOf(newToken()))).toBeNull();
  });

  describe('using a link', () => {
    async function withSessionAndTwoFactor(id: string): Promise<void> {
      await admin.query(`INSERT INTO staff_sessions (staff_user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '8 hours'), ($1, $3, now() + interval '8 hours')`, [id, hashOf(newToken()), hashOf(newToken())]);
      await admin.query(`INSERT INTO staff_two_factor (staff_user_id, secret_encrypted, enabled_at, recovery_code_hashes) VALUES ($1, 'secret-ciphertext', now(), ARRAY['rc1','rc2'])`, [id]);
      await admin.query(`INSERT INTO staff_two_factor_challenges (staff_user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '5 minutes')`, [id, hashOf(newToken())]);
    }

    it('sets the new password hash, ends every session and pending challenge, uses the link once, and leaves two-step verification as it was', async () => {
      const id = await person();
      await withSessionAndTwoFactor(id);
      const token = newToken();
      await repository.issue(id, hashOf(token), hours(1), null, noAudit);
      const audited: Array<{ who: string; ended: number }> = [];

      const done = await repository.complete(hashOf(token), 'new:hash', async (_client, who, ended) => {
        audited.push({ who: who.staffUserId, ended });
      });

      expect(done).toMatchObject({ staffUserId: id, organizationId: ORG });
      expect(audited).toEqual([{ who: id, ended: 2 }]);
      expect((await admin.query<{ password_hash: string }>('SELECT password_hash FROM staff_users WHERE id = $1', [id])).rows[0]?.password_hash).toBe('new:hash');
      expect((await admin.query('SELECT 1 FROM staff_sessions WHERE staff_user_id = $1', [id])).rowCount).toBe(0);
      expect((await admin.query('SELECT 1 FROM staff_two_factor_challenges WHERE staff_user_id = $1', [id])).rowCount).toBe(0);
      // Two-step verification is untouched: the next sign-in still asks for the code.
      const twoFactor = await admin.query<{ secret_encrypted: string; enabled_at: Date | null; recovery_code_hashes: string[] }>('SELECT secret_encrypted, enabled_at, recovery_code_hashes FROM staff_two_factor WHERE staff_user_id = $1', [id]);
      expect(twoFactor.rows[0]?.secret_encrypted).toBe('secret-ciphertext');
      expect(twoFactor.rows[0]?.enabled_at).not.toBeNull();
      expect(twoFactor.rows[0]?.recovery_code_hashes).toEqual(['rc1', 'rc2']);
      // Once: the same link now finds nothing, and the password stays as it was set.
      expect(await repository.complete(hashOf(token), 'other:hash', noAudit)).toBeNull();
      expect((await admin.query<{ password_hash: string }>('SELECT password_hash FROM staff_users WHERE id = $1', [id])).rows[0]?.password_hash).toBe('new:hash');
    });

    it('changes nothing when the audit row cannot be written: the link stays open and the old password stays', async () => {
      const id = await person();
      await withSessionAndTwoFactor(id);
      const token = newToken();
      await repository.issue(id, hashOf(token), hours(1), null, noAudit);

      await expect(repository.complete(hashOf(token), 'new:hash', () => Promise.reject(new Error('audit down')))).rejects.toThrow('audit down');

      expect((await admin.query<{ password_hash: string }>('SELECT password_hash FROM staff_users WHERE id = $1', [id])).rows[0]?.password_hash).toBe('old:hash');
      expect((await admin.query('SELECT 1 FROM staff_sessions WHERE staff_user_id = $1', [id])).rowCount).toBe(2);
      expect(await repository.findOpen(hashOf(token))).not.toBeNull();
    });

    it('lets only one of two simultaneous uses win', async () => {
      const id = await person();
      const token = newToken();
      await repository.issue(id, hashOf(token), hours(1), null, noAudit);

      const results = await Promise.all([repository.complete(hashOf(token), 'a:hash', noAudit), repository.complete(hashOf(token), 'b:hash', noAudit)]);

      expect(results.filter((result) => result !== null)).toHaveLength(1);
    });

    it('refuses a link whose account was switched off in the meantime', async () => {
      const id = await person();
      const token = newToken();
      await repository.issue(id, hashOf(token), hours(1), null, noAudit);
      await admin.query('UPDATE staff_users SET active = false WHERE id = $1', [id]);

      expect(await repository.complete(hashOf(token), 'new:hash', noAudit)).toBeNull();
      expect((await admin.query<{ password_hash: string }>('SELECT password_hash FROM staff_users WHERE id = $1', [id])).rows[0]?.password_hash).toBe('old:hash');
    });
  });

  it('tidies expired and used tokens older than a day, and keeps recent and open ones', async () => {
    const id = await person();
    const oldExpired = hashOf(newToken());
    const oldUsed = hashOf(newToken());
    const recentUsed = hashOf(newToken());
    const open = hashOf(newToken());
    await admin.query(
      `INSERT INTO password_reset_tokens (staff_user_id, token_hash, expires_at, used_at, created_at) VALUES
         ($1, $2, now() - interval '2 days', NULL, now() - interval '3 days'),
         ($1, $3, now() + interval '1 hour', now() - interval '2 days', now() - interval '3 days'),
         ($1, $4, now() + interval '1 hour', now() - interval '1 hour', now() - interval '2 hours'),
         ($1, $5, now() + interval '1 hour', NULL, now())`,
      [id, oldExpired, oldUsed, recentUsed, open],
    );

    expect(await repository.purge()).toBeGreaterThanOrEqual(2);

    const left = (await admin.query<{ token_hash: string }>('SELECT token_hash FROM password_reset_tokens WHERE staff_user_id = $1', [id])).rows.map((row) => row.token_hash);
    expect(left).toContain(recentUsed);
    expect(left).toContain(open);
    expect(left).not.toContain(oldExpired);
    expect(left).not.toContain(oldUsed);
  });

  it('is invisible to the read-only role and gone with the account', async () => {
    const id = await person();
    await repository.issue(id, hashOf(newToken()), hours(1), null, noAudit);

    expect(await failure(readonly.query('SELECT token_hash FROM password_reset_tokens'))).toContain('permission denied');
    await admin.query('DELETE FROM staff_users WHERE id = $1', [id]);
    expect((await admin.query('SELECT 1 FROM password_reset_tokens WHERE staff_user_id = $1', [id])).rowCount).toBe(0);
  });
});
