# Dev database roles, explained in plain words

Read this if you want to know **what the three database logins are for**, what they change on your machine, and how to switch to them or back. The technical rules are in `docs/11-database-access.md`.

## The idea in one minute

A database login (a "role") decides what a program is allowed to do. Today your dev API logs in as **`resort`**, a login that can do everything: change tables, delete anything, switch off safety rules.

The real app should never run with that much power. If someone ever found a hole in the API, the damage would be limited to what its login is allowed to do. So production uses three smaller logins, and now your dev database has them too:

| Login | Used by | Can do | Cannot do |
| --- | --- | --- | --- |
| `resort_owner` | Migrations only (`npm run migrate`, and the dev API at start-up) | Create and change tables | Is not used for normal requests |
| `resort_app` | The API, every normal request | Read and write bookings, guests, rates and so on | Change table structure; delete audit, payment, refund, booking history, webhook or note rows; edit what a note says; read the privacy erasure ledger |
| `resort_readonly` | Reports and checks | Read the report views | Write anything; read guest emails, phones, the bank account or staff accounts |

**Why it helps in development:** if you write a query the real app would not be allowed to run, it fails on your laptop with "permission denied" instead of failing for the first time after launch.

## What happened on your machine

- The helper `npm run db:dev-roles -- --apply` created the three logins in your dev database `resort_booking` and set their permissions. **Your data and your tables were not changed.**
- `npm run db:verify-roles` then ran about 50 checks as each login (the app cannot delete audit rows, cannot rewrite a refund, the read-only login cannot see guest emails, and so on). **All checks passed.**
- **Your API still uses the old `resort` login** until you change `apps/api/.env`. The roles exist and are ready; nothing uses them yet.
- The helper never writes `.env` for you. The passwords were printed once at the end of the run. They are only for your local dev database, and they are not stored in the repository or in these docs. If you lost them, run `npm run db:dev-roles -- --apply --new-passwords` to make new ones (this changes the passwords of the three logins, nothing else).

## To start using them (about 2 minutes)

1. Open `apps/api/.env`.
2. Replace your `DATABASE_URL` line, and add the other two lines, with the three lines the helper printed:
   - `DATABASE_URL=` the **resort_app** login (the API uses this)
   - `MIGRATION_DATABASE_URL=` the **resort_owner** login (migrations use this)
   - `READONLY_DATABASE_URL=` the **resort_readonly** login (reports and checks)
3. Restart the API (`npm run dev:api`). It starts as `resort_app`, and when a migration is pending it runs it as `resort_owner`.
4. Check: `npm run db:verify-roles -w @resort-booking/api` should end with "All checks passed".

If the API stops with "permission denied", that is the point of this setup: a query needs a permission it should not have, or a migration was run as the wrong login. Tell me the message and I will fix the code, not the permission.

## To go back

Put your old single-login `DATABASE_URL` (the `resort` one) back in `apps/api/.env` and delete the other two lines. Nothing in your data changes either way. The roles can stay in the database unused.

## Things to know

- The helper only works on a development database (it refuses production) and never replaces existing passwords unless you ask with `--new-passwords`.
- The privacy and retention commands (`npm run privacy:*`) use `MIGRATION_DATABASE_URL` (the owner login), so keep that line in `.env`.
- The tests that make their own temporary databases are not affected.
- This is **optional for development** and **required for production**: the live app must run as `resort_app` only, with migrations run by the owner login from a separate secret (`docs/17`, go-live checklist).
