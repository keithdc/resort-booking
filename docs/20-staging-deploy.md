# Staging and demo deployment

How to put the whole app online for the owner to try, before any real payment exists. Read `docs/11` (database), `docs/14` (payments) and `docs/19` (what is not built) with it.

## 1. The parts

Four things run. Each of the first three has a Dockerfile; build every image **from the repository root**.

| Part | Image | Port | Needs |
| --- | --- | --- | --- |
| API | `apps/api/Dockerfile` | 3002 | Postgres 16, Redis 7 |
| Guest site | `apps/web/Dockerfile` | 3000 | the API address |
| Staff admin | `apps/admin/Dockerfile` | 3001 | the API address |
| Postgres + Redis | managed service, or `docker-compose.yml` services on a private network | | never reachable from the internet |

The three images were built and started locally. The API answered `/health` and the admin showed its login page. The guest site needs a reachable API to render pages.

```bash
docker build -f apps/api/Dockerfile   -t resort-api .
docker build -f apps/api/Dockerfile   --target tools -t resort-api-tools .   # one-off jobs: migrate, db:setup-roles
docker build -f apps/web/Dockerfile   -t resort-web --build-arg NEXT_PUBLIC_API_URL=https://api.example.com --build-arg NEXT_PUBLIC_SITE_URL=https://www.example.com .
docker build -f apps/admin/Dockerfile -t resort-admin .
```

`NEXT_PUBLIC_*` values are **fixed into the guest build**: a new API address means a new build. The admin reads `API_URL` when it starts, so one admin image works everywhere.

## 2. Demo mode: read this before publishing

The mock payment provider lets anyone confirm a stay **without paying**. For that reason the API only allows it when `NODE_ENV` is exactly `development` or `test`, and refuses to start with mock payments in any other mode (`staging` counts as production). That is on purpose and must not be loosened.

So a public demo has to run the API as `NODE_ENV=development`, and that also switches on the other development conveniences: open sign-up, the built-in two-factor key, unsalted hashes, a start-up warning about the sample owner password. Therefore:

- **Fake data only.** No real guests, no real emails, no real photos of private people.
- **Keep it closed to the public.** Put a password in front of all three sites (the host's basic-auth or access-control feature, or a reverse proxy) and share it only with the people who should see the demo.
- Set your own `STAFF_OWNER_EMAIL` and a long `STAFF_OWNER_PASSWORD` (not the README login), `ALLOW_REGISTRATION=false`, and `CORS_ORIGINS` to the guest site's exact address.
- Never point a demo at a database that holds real data, and never reuse its keys for production.

When real payments are built, the same images run as `NODE_ENV=production` with the full list from `docs/11` (production checklist) and `docs/19` (section C). Nothing in the images changes.

## 3. Settings per service

**API** (secrets go in the host's secret store, never in git; full list in `apps/api/.env.example`):

```
NODE_ENV=development            # demo only, see section 2
PAYMENT_PROVIDER=mock
ALLOW_MOCK_PAYMENTS=true
DATABASE_URL=postgres://...     # see section 4
REDIS_URL=redis://...
CORS_ORIGINS=https://www.example.com
API_PUBLIC_URL=https://api.example.com
TRUST_PROXY=1                   # one proxy in front; without it rate limits see the proxy's address
STAFF_OWNER_EMAIL=...  STAFF_OWNER_PASSWORD=...
ALLOW_REGISTRATION=false
```

**Guest site:** build args above; at run time `SITE_URL=https://www.example.com` (sitemap and canonical links).
**Admin:** `API_URL=https://api.example.com` (or the API's private address: the admin server calls it, the browser never does).

## 4. Database

- Use a managed Postgres 16 in an **EU region**, or the `docker-compose.yml` service on a private network. Never expose port 5432.
- Best even for the demo: run `db:setup-roles` once (tools image) and give the API the `resort_app` login and the owner login to migrations. Then the demo behaves like production, including the role-level timeouts of `docs/11`.
- Whatever login the API uses, it also asks Postgres for a 15 s query limit, a 3 s lock wait and a 20 s idle-transaction limit on every connection (`DATABASE_STATEMENT_TIMEOUT_MS`, `DATABASE_LOCK_TIMEOUT_MS`, `DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS`). A database without the role setup is not unlimited any more.
- Add TLS (`DATABASE_SSL=true`) when the database is on another machine.

## 5. Release steps

1. Build and push the three images (and the `tools` image).
2. Run the migration with the tools image, owner login: `docker run --rm -e MIGRATION_DATABASE_URL=... -e DATABASE_URL=... resort-api-tools` (runs `npm run migrate`). The server never migrates in production mode; in `development` mode it applies pending migrations itself.
3. Start or restart the API, then the guest site and the admin.
4. Check `GET /health` on the API answers `{"ok":true}` and point an uptime monitor at it (`docs/15`).
5. Open the guest site: search, hold, mock payment, confirmation. Open the admin: sign in, see the booking.

## 6. Choosing where it runs (not decided yet)

Any host that runs Docker images and gives HTTPS works. Two practical shapes:

- **One small server** (a VPS in the EU) running the three containers plus Postgres and Redis with Docker Compose, and a reverse proxy such as Caddy for HTTPS and the password. Cheapest, one place to look.
- **A container platform** (three services plus managed Postgres and Redis). More to click through, less to maintain.

Ask the owner who pays for the hosting and which region the data must stay in (`docs/19` B2). Until that is decided, a staging copy on either shape is fine.

## 7. Still open

- A Compose file and proxy configuration for the one-server shape (not written or tested).
- A deploy workflow in GitHub Actions (today it only tests and scans).
- Image scanning and pinned base-image digests before production.
