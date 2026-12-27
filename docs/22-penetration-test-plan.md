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
- Record every finding in section 9, with the exact request and response.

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
- A5. Login and forgot-password are rate limited (small burst). Lockout or delay appears.
- A6. Password reset and invitation tokens: single use, expire, cannot be guessed (length and randomness), not logged.
- A7. Two-factor: cannot be skipped by calling later routes directly, codes cannot be brute-forced (limit), the built-in dev key is absent in production mode.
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

## 8. After this: payments

Run a separate, smaller test once the payment method is chosen (docs/17, docs/19). It covers: webhook signature and replay, idempotency, amount tampering, refund limits, test-mode keys only, and no card data stored. Use the provider's test environment, never live keys.

## 9. Findings log

(Empty. No testing has been run yet.)
