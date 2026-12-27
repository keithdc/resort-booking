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
- With the free Vercel + Render setup in section 6, the two websites are behind a demo password but the API address is not.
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

## 6. Free demo online: Vercel + Render + Neon + Upstash

No server of your own to maintain: four free accounts, each doing one job. Free plans change, so check each one's current limits. This is a throw-away demo, not production.

| Job | Service | Notes |
| --- | --- | --- |
| Guest site and admin | Vercel (Hobby) | Two projects from this one repository. |
| API | Render (free web service, from `apps/api/Dockerfile`) | Sleeps after about 15 minutes idle; the first click then takes about a minute. Background jobs (calendar sync, hold expiry) pause while it sleeps. |
| Postgres | Neon (free) | Pauses when idle and wakes by itself. |
| Redis | Upstash (free) | TCP address starting with `rediss://` (TLS is switched on by the address; the API needs no change). |

### Region

The data in a demo is fake, so any region is allowed; the EU rule (`docs/05`, `docs/19` B2) applies to a real deployment with real guests. For a demo, pick the region closest to the people watching (for example Singapore) and use the **same region for every piece**, or each request crosses an ocean: Neon, Render and Upstash in Singapore, and the Vercel project's Function Region set to Singapore (`sin1`, Project Settings > Functions). Before real bookings, move everything to the EU region the owner and lawyer choose.

### Order

1. **Neon:** create a project in your demo region. Copy the **direct** connection string (the host WITHOUT `-pooler`). The pooled one rejects the query limits the API sends on every connection (section 4), so the API would not start.
2. **Upstash:** create a Redis database in the same region, copy the `rediss://default:<password>@<host>:6379` address (not the REST address).
3. **Render:** New > Web Service > this repository, branch of your choice. Runtime **Docker**, Dockerfile path `apps/api/Dockerfile`, build context the repository root (`.`). Health check path `/health`. Choose a hard-to-guess service name: its address is the API address. Settings (Environment tab):

```
NODE_ENV=development
PAYMENT_PROVIDER=mock
ALLOW_MOCK_PAYMENTS=true
DATABASE_URL=<Neon direct string>      # the API applies pending migrations itself in development mode
DATABASE_POOL_MAX=5
REDIS_URL=<Upstash rediss:// address>
CORS_ORIGINS=https://<guest project>.vercel.app
API_PUBLIC_URL=https://<service>.onrender.com
TRUST_PROXY=1
STAFF_OWNER_EMAIL=<your demo owner email>
STAFF_OWNER_PASSWORD=<a long password>
ALLOW_REGISTRATION=false
```

   The CORS address is known only after step 4: create the Vercel project first, copy its address, then come back and set it.
4. **Vercel, guest site:** Add New > Project > this repository. **Root Directory** `apps/web`. Keep "include source files outside of the Root Directory" ON (the apps use `packages/ui`). Settings:

```
NEXT_PUBLIC_API_URL=https://<service>.onrender.com
NEXT_PUBLIC_SITE_URL=https://<guest project>.vercel.app
SITE_URL=https://<guest project>.vercel.app
DEMO_GATE_USER=demo
DEMO_GATE_PASSWORD=<the demo password>
```

5. **Vercel, admin:** a second project, Root Directory `apps/admin`:

```
API_URL=https://<service>.onrender.com
DEMO_GATE_USER=demo
DEMO_GATE_PASSWORD=<the demo password>
```

6. Open both sites (the browser asks for the demo user and password), then do the checks in section 5, step 5. The first request after a pause is slow: that is Render waking up.

### The demo password (`DEMO_GATE_USER` + `DEMO_GATE_PASSWORD`)

Both apps ask for HTTP Basic credentials when, and only when, both settings are present (never set them on production). It protects the two websites. **It does not protect the API address:** the guest site calls the API from the browser, and the mock payment endpoint confirms a stay without paying. Anyone who learns the API address could call it directly. So keep the Render name hard to guess, do not post the address, keep sign-up closed, and remember the data is fake. This is one more reason a demo is not production.

### Vercel build notes

`next.config.ts` imports `../../packages/ui/src/...` and the apps transpile the shared packages, which is why the outside-the-root-directory setting must stay on. The `prebuild` script copies the MapLibre worker into `public/`; nothing else is needed.

## 7. One server of your own (later)

Any host that runs Docker images works: a small EU VPS running the three containers plus Postgres and Redis with Docker Compose and a reverse proxy (Caddy) for HTTPS and the password. Not written or tested yet. Cloudflare Tunnel plus Cloudflare Access is a free alternative for a demo on a laptop.

## 8. Still open

- A Compose file and proxy configuration for the one-server shape (not written or tested).
- A deploy workflow in GitHub Actions (today it only tests and scans).
- Image scanning and pinned base-image digests before production.
- Deploying to Vercel and Render themselves has not been tried yet: the steps in section 6 are from their documentation, not from a run. Fix this section with whatever turns out to differ.

## Keep the demo awake (test site only): not set up, on hold

Render's free plan puts the API to sleep after 15 minutes without traffic, and the first request afterwards waits up to a minute. The owner decided to hold off on any keep-alive for now (no scheduled job, no notification emails). The site copes meanwhile: the guest footer shows without its property list if the API is asleep or slow (it waits 3 seconds at most).

If it is wanted later:

1. In Render, set the API's **Health Check Path** to `/health` (it restarts an unhealthy instance by itself).
2. Ask `/health` every 5 minutes from outside, for example with a free HTTPS monitor at UptimeRobot or cron-job.org on `https://<service>.onrender.com/health`. A monitor can be created with no alert contact, so it sends no email.
3. A scheduled GitHub job is possible but not recommended: GitHub starts scheduled jobs late, a private repository would use up its free minutes (about 8,600 a month at 5-minute intervals against about 2,000 allowed), and failed runs email the person who last edited the schedule.

The free plan gives about 750 instance hours a month: enough for one always-on service, not two. At go-live, move the API and database to a paid always-on plan and keep an outside monitor for alerts only.
