/**
 * @file apps/api/src/shared/database/dev-roles.ts
 * @shared CLI for `npm run db:dev-roles`: moves a DEVELOPMENT database from the single superuser login to the three roles
 * @dependencies pg, dotenv, roles, setup-roles
 *
 * Steps 2 to 4 of docs/11 in one safe command. It changes ONLY the database server (roles, ownership, privileges); it never
 * writes `apps/api/.env`: it PRINTS the lines to put there, with the new passwords, once. Dry run by default.
 * Never run it against a production database by hand: production roles are set up with `db:setup-roles` and a secrets manager.
 */

import { config } from 'dotenv';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { Client } from 'pg';
import { databaseNameOf, describeUrl, urlWithCredentials } from './database-urls';
import { buildRoleStatements, roleOptionsFromEnv, type RoleSetupOptions } from './roles';
import { runRoleStatements } from './setup-roles';

/** Why the command stopped, in a sentence a person can act on. */
export class DevRolesError extends Error {}

export interface DevRolesOptions {
  /** Change the server. Without it the command only says what it would do. */
  apply: boolean;
  /** Replace the passwords of roles that already exist (their old passwords stop working). */
  newPasswords: boolean;
}

export interface DevRolesReport {
  applied: boolean;
  database: string;
  roles: { owner: string; app: string; readonly: string };
  /** Which of the three roles already existed before this run. */
  existing: string[];
  /** The lines for `apps/api/.env`, with the passwords. Only when applied. */
  envLines: string[];
  /** Plain sentences for the person running it. */
  notes: string[];
}

const NAMES = ['DB_OWNER_PASSWORD', 'DB_APP_PASSWORD', 'DB_READONLY_PASSWORD'] as const;

/** A 24-character password with no characters that need quoting in a URL. */
export function generatePassword(): string {
  return randomBytes(18).toString('base64url');
}

/**
 * The admin connection: DATABASE_ADMIN_URL, else DATABASE_URL (the single development login). Either must be a superuser,
 * which is checked on connect.
 */
export function adminUrlFrom(env: NodeJS.ProcessEnv): string {
  const url = (env.DATABASE_ADMIN_URL ?? '').trim() || (env.DATABASE_URL ?? '').trim();
  if (url === '') {
    throw new DevRolesError('Set DATABASE_ADMIN_URL (or DATABASE_URL) in apps/api/.env: the superuser login of your development database.');
  }
  return url;
}

/** The passwords the run will use: the ones given in the environment, else new ones. Never fewer than three. */
export function passwordsFor(env: NodeJS.ProcessEnv): { given: boolean; env: Record<(typeof NAMES)[number], string> } {
  const given = NAMES.every((name) => (env[name] ?? '').length > 0);
  const values = Object.fromEntries(NAMES.map((name) => [name, given ? (env[name] ?? '') : generatePassword()])) as Record<(typeof NAMES)[number], string>;
  return { given, env: values };
}

/** The environment lines for the three roles, built from the admin URL's server and database. */
export function envLinesFor(adminUrl: string, options: RoleSetupOptions): string[] {
  return [
    `DATABASE_URL=${urlWithCredentials(adminUrl, options.appRole, options.appPassword, options.database)}`,
    `MIGRATION_DATABASE_URL=${urlWithCredentials(adminUrl, options.ownerRole, options.ownerPassword, options.database)}`,
    `READONLY_DATABASE_URL=${urlWithCredentials(adminUrl, options.readonlyRole, options.readonlyPassword, options.database)}`,
  ];
}

/**
 * Looks at the server and (with `apply`) sets the three roles up in one transaction. Refuses, with a plain reason, when the login
 * is not a superuser, the migrations have not been applied yet, or the roles already exist and no passwords were given (it will
 * not silently replace passwords you may have stored: pass `--new-passwords`, or set DB_*_PASSWORD).
 */
export async function setUpDevRoles(
  env: NodeJS.ProcessEnv,
  options: DevRolesOptions,
  print: (line: string) => void = (): void => undefined,
): Promise<DevRolesReport> {
  const adminUrl = adminUrlFrom(env);
  const database = databaseNameOf(adminUrl);
  if (database === null) {
    throw new DevRolesError('The admin URL must name the database, e.g. postgres://resort:resort@localhost:5433/resort_booking');
  }
  if ((env.NODE_ENV ?? '').toLowerCase() === 'production') {
    throw new DevRolesError('This helper is for development databases only. In production use db:setup-roles with a secrets manager (docs/11).');
  }
  const probe = new Client({ connectionString: adminUrl, application_name: 'resort-dev-roles' });
  let probeClosed = false;
  await probe.connect();
  let existing: string[];
  try {
    const who = await probe.query<{ rolsuper: boolean }>('SELECT rolsuper FROM pg_roles WHERE rolname = current_user');
    if (who.rows[0]?.rolsuper !== true) {
      throw new DevRolesError(`${describeUrl(adminUrl)} is not a superuser. Use the superuser login of your development database (the one in DATABASE_ADMIN_URL).`);
    }
    const ledger = await probe.query<{ present: boolean }>("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present");
    if (ledger.rows[0]?.present !== true) {
      throw new DevRolesError('The database has no tables yet. Run `npm run migrate` first (or start the API once), then run this again.');
    }
    const passwords = passwordsFor(env);
    const names = roleOptionsFromEnv({ ...env, ...passwords.env }, database);
    const found = await probe.query<{ rolname: string }>('SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])', [[names.ownerRole, names.appRole, names.readonlyRole]]);
    existing = found.rows.map((row) => row.rolname).sort();
    if (existing.length > 0 && !passwords.given && !options.newPasswords) {
      throw new DevRolesError(
        `The roles ${existing.join(', ')} already exist. Running this again would give them NEW passwords and your .env would stop working. ` +
          'If that is what you want, add --new-passwords. To keep the passwords you have, set DB_OWNER_PASSWORD, DB_APP_PASSWORD and DB_READONLY_PASSWORD and run it again.',
      );
    }
    const roleNames = { owner: names.ownerRole, app: names.appRole, readonly: names.readonlyRole };
    if (!options.apply) {
      return {
        applied: false,
        database,
        roles: roleNames,
        existing,
        envLines: [],
        notes: [
          `Dry run: nothing was changed. This would set up ${names.ownerRole} (migrations), ${names.appRole} (the API) and ${names.readonlyRole} (reports) in ${describeUrl(adminUrl)}.`,
          existing.length === 0 ? 'None of the three roles exist yet.' : `Already there (their passwords would be replaced): ${existing.join(', ')}.`,
          'Run it again with --apply to do it.',
        ],
      };
    }
    // Close the probe before the setup opens its own connection and transaction.
    await probe.end();
    probeClosed = true;
    await runRoleStatements(adminUrl, buildRoleStatements(names), print);
    return {
      applied: true,
      database,
      roles: roleNames,
      existing,
      envLines: envLinesFor(adminUrl, names),
      notes: [
        'Done. Copy these three lines into apps/api/.env (replace your current DATABASE_URL). The passwords are shown only now.',
        'Then restart the API. It starts as the app role; migrations run as the owner.',
        `Check it: npm run db:verify-roles -w @resort-booking/api (the lines above must be in the environment).`,
        'To go back: put your old DATABASE_URL (the single login) in apps/api/.env and delete the other two lines. Nothing in the data changes either way.',
      ],
    };
  } finally {
    if (!probeClosed) {
      await probe.end().catch((): undefined => undefined);
    }
  }
}

async function main(): Promise<void> {
  config({ path: join(__dirname, '../../../.env') });
  const flags = new Set(process.argv.slice(2));
  for (const flag of flags) {
    if (flag !== '--apply' && flag !== '--new-passwords') {
      throw new DevRolesError(`Unknown option ${flag}. Use --apply and, to replace the passwords of roles that exist, --new-passwords.`);
    }
  }
  const report = await setUpDevRoles(process.env, { apply: flags.has('--apply'), newPasswords: flags.has('--new-passwords') }, (line: string): void => {
    process.stdout.write(`${line}\n`);
  });
  process.stdout.write(`\n${report.notes.join('\n')}\n`);
  if (report.envLines.length > 0) {
    process.stdout.write(`\n${report.envLines.join('\n')}\n`);
  }
}

if (require.main === module) {
  main().catch((error: unknown): void => {
    process.stderr.write(`${error instanceof Error ? error.message : 'db:dev-roles failed'}\n`);
    process.exit(1);
  });
}
