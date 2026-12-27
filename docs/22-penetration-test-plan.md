# 22. Penetration test plan (non-payment areas)

Status: **plan only. No active testing has been run.** Everything so far (docs/10, docs/13, the static scan) was a read-only code review.

This plan covers everything except payments. Payments get their own, narrower test afterwards (see section 8).

## 1. Rules of engagement

Read this before running anything.

- **Authorization.** Test only systems you own or are allowed to test. Before running this plan, confirm that testing is allowed from the account and tools you use. If a company account or machine is involved, ask your IT or security team first.
- **Scope: local stack only.** The API on `:3002`, web `:3000`, admin `:3001`, local Postgres and Redis (docker). Never the Vercel or Render demo, never a third party (Stripe, email provider, hosting).
- **Non-destructive.** Use a throwaway local database. Take a `pg_dump` first or reseed afterwards.
- **No load or denial-of-service testing.** Rate limits are checked with a small burst (about 20 requests), not a flood.
- **No real data, no real secrets.** Use seeded test accounts and test keys only.
- Record every finding in section 11, with the exact request and response.

## 2. Setup: two builds

Run the checks against **both**:

1. **Development mode** (`NODE_ENV=development`). This matches the deployed demo: open sign-up, mock payments, built-in two-factor key (docs/20 section 2).
2. **Production mode** (`NODE_ENV=production`) with the production checklist from docs/11 and docs/19 section C. Mock payments are refused in this mode, so test the non-payment routes only. This is the build that matters for go-live.

Create these test identities in each build:

| Identity | Purpose |
| --- | --- |
| No login | anonymous guest |
| Owner of property A | staff, tenant A |
| Manager of property A | lower staff role |
| Owner of property B | staff, a different tenant |
| A guest booking in each tenant | to test booking reference lookup |

## 3. Tools

Burp Suite Community or OWASP ZAP (intercepting proxy), `curl`, `sqlmap` (local only, `--level 1`), `nuclei` (local only, safe templates), `npm audit`, gitleaks, the browser dev tools. For headers, `curl -sI`.

## 4. Test cases

Each line has a pass condition. Anything else is a finding.

### A. Authentication and sessions
- A1. Every staff route without a token returns 401. Walk all controllers, not only the ones in `public-routes.spec.ts`.
- A2. Garbage, truncated and expired tokens return 401, never 500.
- A3. After logout, password reset and password change, the old token stops working.
- A4. Login: same message and similar timing for unknown email and wrong password (no account enumeration). Check forgot-password the same way.
- A4b. Forgot password end to end, signed out, through the admin site (`/api/proxy/staff/password-reset/request|preview|complete`), not only against the API: each must reach the API without a session cookie. (A missing entry in the proxy's allow-list, `bff-http.ts`, once returned 401 here and locked people out; unit tests mock this layer, so only a real run catches it.)
- A5. Login and forgot-password are rate limited (small burst). Lockout or delay appears.
- A6. Password reset and invitation tokens: single use, expire, cannot be guessed (length and randomness), not logged.
- A7. Two-factor: cannot be skipped by calling later routes directly, codes cannot be brute-forced (limit), the built-in dev key is absent in production mode.
- A7b. Staff token header: the API reads only `x-staff-token`. Missing, empty, whitespace, very long (10 kB), wrong case of the value, a token in the query string or in `Authorization: Bearer` all return 401 `STAFF_UNAUTHORIZED`, never reach the handler, and never 500. A token from a deleted or disabled account, or one issued before a password change, is refused.
- A7d. Default deny: against the production-mode build, call every route in the route inventory (method + path from the specs) with no token, a bad token, and a valid token of the wrong role. Only the `@Public` routes may answer without a valid session. Any other 2xx without a token is Critical. Also try the verbs a route does not declare (PUT, DELETE, PATCH, OPTIONS, HEAD) and trailing-slash, double-slash, upper-case and `%2e` variants of staff paths: none may reach a handler without a session.
- A7c. Admin proxy: the browser cannot make the admin server forward a header it chose (`x-staff-token`, `Authorization`, cookies from another site). The proxy builds the API headers from an allow-list (`bff-http.ts`); confirm with a modified request.
- A8. Cookie flags in production mode: `httpOnly`, `Secure`, `SameSite`. Token never appears in a URL, response body or log.
- A9. Open sign-up is closed in production mode and with `ALLOW_REGISTRATION=false`.
- A10. Weak passwords are refused (length rule from the standards).

### B. Authorization and tenant isolation
- B1. Horizontal: as owner of A, request every property, booking, rate, extra, discount, team and audit resource of B by id. Expect 403 or 404, never data. Cover GET, PATCH, PUT, DELETE.
- B2. Vertical: as manager, call owner-only routes (team, configuration, refunds, audit log). Expect 403.
- B3. Mass assignment: send extra fields (`role`, `tenantId`, `propertyId`, `status`, `price`). The global `forbidNonWhitelisted` should return 400.
- B4. Change the tenant or property in the body and path of a valid request. The server must use the token's tenant, not the client's.
- B5. Id guessing: sequential or predictable ids on bookings, invitations, calendar feeds. Ids should be unguessable or access-checked.
- B6. Guest booking lookup (reference + contact): cannot be enumerated, is rate limited, and shows only that booking.
- B7. Calendar-sync feed URLs: token is long, random, revocable, and exposes no guest personal data.
- B8. Re-run the existing inventory specs (`public-routes`, `tenant-isolation`, `audited-routes`) and confirm every route is listed. A new route missing from them is a finding.

### C. Input handling
- C1. SQL injection on every string, id, sort, filter and date parameter (the code is parameterized; this confirms it). `sqlmap` at level 1 on local routes.
- C2. Wrong types: arrays for strings, objects for numbers, huge numbers, negative prices and quantities, dates in the past, check-out before check-in, 0 guests, huge guest counts.
- C3. Oversized bodies and very long strings are refused (body size limit), with 413 or 400.
- C4. Stored XSS: put `<script>`, `<img onerror>`, `javascript:` URLs into every free-text field (property name, description, guest name, notes, extras, discount names, team names). View them in web, admin, emails and exports. Nothing executes.
- C5. File and photo upload (property photos): wrong type, double extension, SVG with script, huge file, path traversal in the name, image bombs. Stored files are served with a safe content type and no execution.
- C6. CSV or export injection: cells starting with `=`, `+`, `-`, `@` in guest-supplied fields, then open the export.
- C7. Header and URL handling: host header spoofing on reset links and email links, open redirects (`next=`, `returnTo=`), CRLF in values.
- C8. SSRF: any feature that fetches a URL (calendar import, image URL, webhooks). Try `http://127.0.0.1`, `169.254.169.254`, `file://`. Expect refusal.

### D. Business logic (non-payment)
- D1. Double booking: two parallel holds or bookings for the same dates, in a small race (2 to 5 requests). Only one wins.
- D2. Price tampering: change totals, nights, rates, discount values or extras in the request. The server must recompute.
- D3. Discount codes: stacking, reuse beyond limit, expired, other tenant's code, case tricks.
- D4. Cancellation and change flows: cancel twice, cancel after check-in, refund more than paid, cancel another guest's booking.
- D5. Booking state machine: skip steps (confirm without hold, edit a cancelled booking).
- D6. Hold expiry: held dates are released and cannot be extended by replaying requests.
- D6b. Stay length: exactly 90 nights is accepted and 91 returns 400 `STAY_TOO_LONG` on search, quote, hold, and the staff booking form. A check-out before check-in returns `INVALID_DATES`. A range of years in search is refused before any database work (watch the database query log: no house or rate query should appear). Check-in more than 800 days ahead returns `CHECK_IN_TOO_FAR` for guests.
- D7. Availability and calendar: block dates, then book through the public API.

### E. Transport, headers and configuration
- E1. Compare response headers on API, web and admin with `packages/ui/src/security/security-headers.ts`: HSTS, nosniff, referrer policy, frame protection, CSP.
- E2. CORS: preflight from an unlisted origin is refused, `*` is never returned, credentials are not allowed for unknown origins. Production mode refuses to start with `CORS_ORIGINS` unset or `*`.
- E3. Errors: no stack traces, SQL text, file paths or framework versions in 4xx and 5xx responses.
- E4. `X-Powered-By` and server banners are off. Swagger and health routes expose nothing sensitive in production mode.
- E5. Source maps and `.env` are not served by web or admin builds.
- E6. TLS and HSTS on the API host (the API sends no HSTS itself, so confirm the host does). Only relevant after deploy; note as open.
- E7. Demo gate: with `DEMO_GATE_USER` set, every page needs Basic auth; with it unset, the site is open (expected on the web project).
- E8. Admin: cookie is set only by the same-origin proxy; direct calls to the API from the browser cannot read the token.

### F. Dependencies and secrets
- F1. `npm run audit:prod` is clean (it is as of this writing). Full `npm audit` findings are dev tooling only (docs/17).
- F2. gitleaks on the full git history, not just the last commit.
- F3. No secrets in the web or admin bundles: search `.next` output for key names and `NEXT_PUBLIC_` values. Only public values appear.
- F4. `docker` images run as non-root, contain no `.env`, and do not include dev dependencies.

### G. Availability (light only)
- G1. Rate limits exist on login, forgot-password, booking lookup and public search (small burst, expect 429).
- G1b. Real Redis outage (stop the local Redis container, local stack only). Expect all of the following:
  - Public reads, search, quotes and booking lookups still answer 429 after the limit (counted in the API's memory), and `Retry-After` is present.
  - No response hangs longer than about 2 seconds (connect timeout 2 s, command timeout 1.5 s); after the first failure the API stops asking Redis for 5 seconds, so later requests are not slower.
  - Login and two-factor refuse attempts (they fail closed), they do not allow unlimited tries.
  - The log shows one "counted in memory: Redis unavailable" line per 30 seconds, not one per request.
  - Start Redis again: counting returns to Redis within a few seconds, with no restart.
- G1c. Redis outage and holds: create a hold, stop Redis, then complete payment and let the hold expire. Record what the guest sees and what the database says. The no-overlap rule in the database must still prevent a double booking. (Behaviour of the hold timer during an outage has not been tested yet.)
- G1d. Memory fallback cap: with Redis stopped, send requests from many made-up caller addresses (local only, a few thousand). API memory must stay flat (the counter holds at most 20,000 callers and drops the oldest).
- G1e. Per-server fallback: with two local API instances and Redis stopped, a caller gets up to the limit on each. Record it; it is expected.
- G1f. `TRUST_PROXY`: with it unset, a forged `X-Forwarded-For` must not change the caller identity; with it set to the real hop count, it is used. On the deployed host, confirm a guest's real IP is what the limit counts (not the proxy's, not a spoofed one). Do this as a settings check, not an attack.
- G1g. Across-caller flood (local only, small): fire more than 8 different search requests at once (different dates each). Expect some `503 SERVER_BUSY` with `Retry-After: 2`, none hanging, and a hold and a booking made during the burst still succeed. Fire 50 identical searches at once: the database log should show one search query. After the burst, normal requests succeed again with no restart.
- G2. A slow or failing API makes the guest site show a friendly error, not a crash (known: root layout footer fetch has no fallback; see the earlier Vercel "Application error").

## 5. Order of work

1. Section 2 setup, record versions and commit hash.
2. A and B (highest impact), then C, then D.
3. E and F in production mode.
4. G last.

## 6. Reporting

Use one row per finding:

| ID | Area | Severity | Steps (exact request) | Result | Fix | Status |
| --- | --- | --- | --- | --- | --- | --- |

Severity: Critical (data of other tenants, account takeover, payment bypass), High (privilege escalation, stored XSS), Medium (enumeration, missing limits, info leaks), Low (headers, hardening).

Fix every Critical and High before go-live. Add a regression test for each fix, and add new routes to the inventory specs.

## 7. Known facts to confirm, not assume

- Guards are per controller (`StaffGuard`, `TenantGuard`, `RoleGuard`), not one global guard. A new controller with no guard would be open. The inventory specs are the safety net; test the real routes anyway.
- The deployed demo runs in development mode (docs/20). It is not a model of production. Do not draw conclusions about production from it.
- The API sets no HSTS header itself.
- Staff routes authenticate with the `x-staff-token` header. A global `DefaultDenyGuard` requires it on every route unless the method says `@Public()` (37 routes), then `TenantGuard` and `RoleGuard` apply. A route with no guard at all is refused, not open. Guest routes are public on purpose and rely on rate limits and booking reference + email.
- Public read routes: 300 per minute per caller; search, quotes and availability have their own browse limit (120 per minute); payments 30 per 10 minutes; callers are grouped by IPv4 address or IPv6 /64.
- A search or quote for more than 90 nights is refused (`STAY_TOO_LONG`), and search checks this before touching the database.
- The guest search form skips a request identical to the page already shown, and one still loading. The API itself does not cache or merge identical requests; a version-based cache was considered and left out as more complex than needed.
- Redis-down limits are per server and held in memory (docs/13, R2-13 follow-up), so with several servers a caller can get a few times the limit during an outage.

## 8. After this: payments

Run a separate, smaller test once the payment method is chosen (docs/17, docs/19). It covers: webhook signature and replay, idempotency, amount tampering, refund limits, test-mode keys only, and no card data stored. Use the provider's test environment, never live keys.

## 9. Abuse and denial-of-service resistance (what is in place, what is not)

In place: a limit on how many different search, quote and availability queries run at once (`BROWSE_MAX_CONCURRENT`, default 8; the rest get 503 `SERVER_BUSY` with `Retry-After`) and a merge of identical overlapping requests into one query, per-caller limits in Redis, an in-memory fallback when Redis is down, Redis connect and command timeouts and a 5-second pause after a failure, a request body size cap, a Postgres `statement_timeout`, a connection pool timeout, a 90-night stay cap checked before any query, and 429 answers with `Retry-After`.

Not in place (decide, then add a test case above): host-level or CDN flood protection (outside the app; Cloudflare in front of the API is the proposal, it needs a custom domain and a correct `TRUST_PROXY` hop count), and a Redis password and TLS check (start-up only warns).

Out of scope for this plan: volumetric flood testing. Do not run it from a company or shared account; if it is ever needed, use the hosting provider's own test procedure.

## 10. Public route review (code reading, 27 Dec 2026)

Every route marked `@Public()` (37) was read: its controller, what it returns (types in `packages/shared-types`), what limits it, and what gates it in production. This is a desk review, not a test: service internals were not read line by line, and the items under "Test it" are for the pen test.

| Group | Routes | Returns | Protection | Verdict |
| --- | --- | --- | --- | --- |
| Browsing | `GET /properties`, `/properties/:slug`, `/houses`, `/houses/:houseSlug`, `/request-options`, `/extras`, `/offers`, `/cancellation-policy` | Published properties and stays; property phone, email and address (intended contact details) | `@PublicRateLimit('read')` 300/min per caller | OK. Confirm the contact fields hold business details, not an owner's private ones (ask the client). |
| Search and price | `GET /search`, `/quotes`, `/properties/:slug/availability`, `/houses/:houseSlug/availability`, `POST /quotes/promo-check` | Prices, availability (no guest data) | Browse limiter 120/min, promo limiter, 90-night cap checked first | OK. See F-3. |
| Holds | `POST /holds`, `GET /holds/:id` | A hold, including booker name, email, phone, note and `organizationId` | Hold limiter per IP and per email, open-hold caps, read limit | See F-1. |
| Payments | `POST /holds/:holdId/payment`, `/holds/:holdId/cancel`, `/payments/:paymentId/mock/complete` | Payment summary; mock result | Payment limiter 30 per 10 min; the mock provider is refused at start-up in production (`ALLOW_MOCK_PAYMENTS`, `payment-provider.factory.ts`) | OK in production. The demo runs in development mode: F-6. |
| Webhook | `POST /payments/webhooks/:provider` | Nothing useful | Per-IP limit, then signature check on the raw body | OK on paper. Test it in the payments pen test. |
| Guest booking | `POST /bookings/lookup`, `/cancel`, `/rebook`, `/rebook/availability`, `/rebook/quote` | The guest's own booking: reference, stay, dates, name, totals, extras (no email, phone or payment details) | Reference + email both required; limiter per IP and per reference | OK. Test it: B6. |
| Staff sign-in and recovery | `POST /staff/login`, `/login/two-factor`, `/logout`, `/password-reset/request|preview|complete`, `/invites/preview|accept`, `/register`, `GET /register/status` | Sessions, challenge tokens, same answer for any address | Login and two-factor limiters (fail closed), reset and team limiters, registration closed by default in production | OK. See F-5. |
| Machines | `GET /calendar/:file`, `GET /health`, `GET /identity/organization` | Calendar: dates only, entry ids hashed. Health: one boolean. Organization: id and name | Calendar: signed token in the address, 60/min, `noindex`, no referrer. Health: none, by design. | OK. |

Findings from the review (none are exploits found by testing):

- **F-1 (Low).** `GET /holds/:id` needs only the hold id and returns the booker's name, email, phone and note, plus the internal `organizationId`. The id is a random UUID (`gen_random_uuid()`, 122 bits, malformed ids get a 400), so it cannot be guessed, and it acts like a private link. Risk is leakage of the checkout address (history, screenshots, logs). Do: keep `Referrer-Policy` on the web app, never log the full address, and consider dropping `organizationId` from the guest response. Test it: the web app sends no referrer to other sites from checkout.
- **F-2 (Info).** The payment start and hold cancel routes also act on the hold id alone. Same private-link model as F-1.
- **F-3 (Low).** `POST /quotes/promo-check` takes an email and answers `PROMO_ALREADY_USED`, so it tells a caller whether that email used a once-per-guest code. The promo limiter slows it down. Accepted trade-off unless the client objects; list it in the findings log if confirmed.
- **F-4 (Info).** Lookup routes rely on the reference (about 40 bits) plus the email. Since the Redis hardening, an outage no longer removes the per-reference limit (it is counted in memory per server). Test it: G1b.
- **F-5 (Info).** `POST /staff/logout` is public: it deletes the session of the token it is given and reads nothing. `GET /staff/register/status` answers from configuration only.
- **F-6 (Medium for the demo only).** The deployed demo runs the API in development mode, so sign-up is open (`/staff/register`) and mock payments confirm without paying. Anyone who finds the demo can create a workspace and book for free. Production mode refuses both. Keep the demo behind its Basic-auth gate or take it down after testing, and never point real data at it.

Not covered by this review and left to testing: error wording and timing on lookup and login (account enumeration, A4, B6), the webhook signature and replay handling (payments pen test), and the service code behind each route.

## 11. Findings log

(Empty. No testing has been run yet.)
