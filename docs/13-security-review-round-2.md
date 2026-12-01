# Security and guardrail review, round 2

Fresh, adversarial, read-only second pass over the API, the application guardrails (API and both Next apps) and the database
guardrails. Question asked: "what else are we missing?". Round 1 is `docs/10-security-review.md` (S-01 to S-27); this file does
not repeat what that file fixed. Findings here are numbered R2-01 onwards. Anything round 1 left open and still open is listed
as a carry-over, with fresh evidence.

Method: read every controller, guard, DTO, service and repository touched since round 1 (registration, invites, team, roles,
audit log, TOTP 2FA, Resend mail, DB roles, tenancy guard) plus migrations 001-029, `roles.ts`, the Next apps' middleware,
session route and CSP builder, the compose file, CI workflow, gitleaks config and env examples. Ran `npm audit` (full and
`--omit=dev`) and the API unit tests (`npx jest --testPathIgnorePatterns integration`: 116 suites, 2074 tests, all pass; the
integration suite was skipped on purpose because it connects to Postgres). No server was started, no database was touched,
nothing was exploited. "Confirmed" below means the code path was read end to end.

Labels: **Defect** (the code does not do what the docs or the obvious intent say), **Hardening** (works as designed, design is
weaker than it should be), **Owner decision** (needs a business call before code), **Carry-over** (round 1 item, still open).
Effort: S (under a day), M (days), L (weeks).

## 1. Summary

Counts: 0 critical, 4 high, 10 medium, 11 low, 3 info (28 findings).

Top findings, in order of risk:

1. **R2-01 (High, defect):** an `employee` can cancel any booking with reason `property_cancelled` (100 percent refund) or `goodwill` (any amount up to what was paid) and the money goes out through the provider. The docs and the isolation test say no money-out route is open to employees.
2. **R2-02 (High, latent defect):** public property and stay pages are resolved by slug alone, but slugs are only unique per organization. A second workspace can create the same slug and shadow or collide with another operator's public page.
3. **R2-03 (High, defect):** `GET /staff/calendar` and `/staff/reports` accept any date range. `from=0001-01-01&to=9999-12-31` builds millions of day objects in the single Node thread (any staff role, including employee).
4. **R2-04 (High, hardening of the guard design):** every production safeguard is `NODE_ENV === 'production'`. An unset or different value (`staging`, `prod`) leaves the mock payment "pay" endpoint open to anyone, registration open, and the fixed development 2FA key in use.
5. **R2-05 (Medium):** `resort_app` can UPDATE and DELETE `audit_log`, `payments` and `refunds`; the app never needs to.
6. **R2-06 (Medium, defect):** the org settings audit entry always lists all 12 field names (the DTO requires all of them), so an IBAN change is invisible in the log, and nobody is told.
7. **R2-07 (Medium, defect):** 2FA setup and enable need only a session, not the password; enabling does not end other sessions. A stolen session can lock the owner out or plant its own authenticator.
8. **R2-08 / R2-09 (Medium):** sessions are a fixed 7 days with no server-side idle limit, no last-used data, no device list; the admin cookie has no `Secure` flag and `/api/session` stores any string.
9. **R2-10 (Medium):** an admin receives the reset link of another account and can sign in as that person; the audit log then attributes the actions to the victim.
10. **R2-11 / R2-13 (Medium, defects):** `IP_HASH_SALT` is optional, so IP and email hashes are reversible; IPv6 clients rotate inside a /64 and defeat every per-IP limit.
11. **R2-12 (Medium, readiness):** refund retry can fire while the first provider call is still in flight and the provider call carries no idempotency key; a crash after commit leaves a refund `pending` forever with no reconciler.

## 2. Findings table

| ID | Sev | Type | Area | Evidence | Effort |
| --- | --- | --- | --- | --- | --- |
| R2-01 | High | Defect | Authorization | `staff-bookings.controller.ts:52-55`, `staff-bookings.service.ts:136-147`, `staff-actions.dto.ts` | S |
| R2-02 | High | Defect (latent) | Multi-tenancy | `property.repository.ts:127,199`, `001_init.sql:29` | M |
| R2-03 | High | Defect | Availability (DoS) | `reservations.service.ts:81-88,115-136,388-395`, `reservations.rules.ts:86-97` | S |
| R2-04 | High | Hardening | Config | `environment.ts:23-25`, `payment-provider.factory.ts:25`, `team.service.ts:60`, `two-factor.cipher.ts` (constructor) | S |
| R2-05 | Medium | Hardening | Database | `roles.ts:202-214`, `028_staff_roles_invites_audit.sql:51` | S |
| R2-06 | Medium | Defect | Audit | `update-organization.dto.ts:20-60`, `audit.interceptor.ts:52`, `identity.controller.ts:168-175` | S |
| R2-07 | Medium | Defect | 2FA | `two-factor.service.ts:83-124`, `two-factor.controller.ts:45-65`, `two-factor.dto.ts` | S |
| R2-08 | Medium | Hardening | Sessions | `identity.service.ts:43`, `identity.repository.ts:204`, `010_staff_accounts.sql:25-31` | M |
| R2-09 | Medium | Defect + carry-over S-11 | Admin app | `app/api/session/route.ts:15-33`, `staff-session.ts:6,17` | S |
| R2-10 | Medium | Owner decision | Team | `team.service.ts:173-200,282`, `team.repository.ts:395-405` | M |
| R2-11 | Medium | Defect | Privacy | `audit.service.ts:27`, `login-limiter.ts:47`, `hold-rate-limiter.ts:42`, `identity.service.ts:338-340` | S |
| R2-12 | Medium | Readiness | Payments | `staff-refunds.repository.ts:87`, `refund-issuer.ts:102-122`, `payment-provider.ts` | M |
| R2-13 | Medium | Defect | Abuse limits | `client-ip.ts:19-21`, `hold-rate-limiter.ts:85`, `rate-limit.ts:79` | S |
| R2-14 | Low | Hardening | Rate limits | `payments.controller.ts:19,27`, `inventory.controller.ts:101`, property/offers/extras GETs | S |
| R2-15 | Low | Carry-over S-10 | API headers | `main.ts` (no helmet, no `x-powered-by` off, no Cache-Control) | S |
| R2-16 | Low | Defect | Validation | `validation-exception.factory.ts:19`, `upsert-property.dto.ts:85-90` and 6 more DTOs | S |
| R2-17 | Low | Hardening | Step-up | `identity.service.ts:236-275` | S |
| R2-18 | Low | Hardening / owner decision | Login | `identity.password.ts:21`, `login-limiter.ts:80-93` | S |
| R2-19 | Low | Hardening | 2FA | `two-factor.cipher.ts:119-121` | S |
| R2-20 | Low | Carry-over S-19 | Outbound | `geocode.service.ts:88,115,140,164` | S |
| R2-21 | Low | Hardening | Database | `001_init.sql`, `018_payments.sql`, `019_cancellation_and_refunds.sql` | M |
| R2-22 | Low | Hardening | Migrations | `migration-files.ts:87-121` | S |
| R2-23 | Medium | Owner decision (carry-over S-24) | Compliance | `audit_log`, `staff_invites`, `inventory_blocks` | L |
| R2-24 | Low | Hardening | Observability | `main.ts`, `role.guard.ts`, `tenant.guard.ts` | M |
| R2-25 | Low | Hardening | Mail | `team-mail.ts`, `team.service.ts:300-325` | S |
| R2-26 | Info | Note | Dependencies, CI | `npm audit`, `.github/workflows/security.yml` | S |
| R2-27 | Info | Owner decision | Passwords | `identity.password.ts:33-41` | S |
| R2-28 | Info | Carry-over S-27 | Payments | `main.ts:32-34`, `payments.service.ts:162` | M |

## 3. Detailed findings

### R2-01 Employees can move money out through staff cancel (High, defect, confirmed)

`POST /staff/reservations/:id/cancel` is `@AllowRoles('admin', 'employee')` (`staff-bookings.controller.ts:52-55`). The body
carries `reason` (`guest_request`, `property_cancelled`, `goodwill`) and, for goodwill, `refundCents` (`staff-actions.dto.ts`).
`StaffBookingsService.cancelInput` has no role check: `property_cancelled` refunds everything paid
(`staff-bookings.service.ts:136-138`), `goodwill` refunds any integer from 0 to what was paid (`:139-147`). `BookingsService.cancelRow`
then records the refund and `RefundIssuer.settle` asks the provider to pay it out immediately. Docs claim the opposite:
`docs/10` ("Everything that moves money out ... is admin only") and the test title at `tenant-isolation.spec.ts:344`
("no route is open to employees that moves money out"). The test passes because it only inspects routes it classifies as
money-out (refund retry, mark-paid); cancel is classed as day-to-day (`:98`).

Exploit: a compromised or disgruntled employee account cancels every future confirmed booking as `property_cancelled`. Each
guest is refunded 100 percent, the stays are released, the revenue is gone. One audit row per booking, no alert, no cap.
`change-dates` has the same shape: `waiveFee: true` and `balanceSettledOutside: true` (employee reachable) let staff write off a
fee or declare a balance paid with nothing but a free-text note.

Fix (S): in `StaffBookingsService`, an employee may cancel only with `guest_request` (policy refund, as computed); `property_cancelled`,
`goodwill`, `waiveFee` and `balanceSettledOutside` need `admin`. Add the case to `tenant-isolation.spec.ts` by testing the service
with an employee. **Owner decision:** whether employees should have an amount cap instead (for example goodwill up to X, or any
refund over X needs an admin).

**Status: fixed (Phase A, hardening part 1).** Re-verified: the finding was right (the cancel route had no role check). What changed: `StaffBookingsService` now takes the signed-in `StaffAccount` and answers `403 FORBIDDEN_ROLE` for an `employee` who asks for reason `property_cancelled` or `goodwill`, for any explicit `refundCents` (even with `guest_request`), for `waiveFee` (in the change-dates quote and in the change itself) and for `balanceSettledOutside`. Refund retry and mark-paid were already `@RequireRole('admin')` on the route (re-verified, no other staff route moves money: rate, discount, extra, property and organization routes are all admin only). **Decision recorded:** employees keep cancelling and moving dates under the guest policy only (policy refund as computed, normal rebook fee, a cheaper stay refunds the difference per the policy); everything that is a refund decision, a write-off or a manual payment declaration is admin only. This matches `docs/07-cancellation-policy.md`: the policy decides, staff overrides are an admin call. The amount-cap alternative is still available as an owner decision (section 6, item 1) and would be a small change in `requireAdminForCancel`. UI: `StaffCancelDialog` shows only the "Guest asked" choice (plus a note) to employees, `StaffChangeDatesDialog` hides "Waive the change fee" and the outside-payment checkbox (shows "an admin has to confirm"), `RefundDetailDialog` hides Retry and "Mark as refunded" (new `useIsAdmin` hook in `shared/hooks/use-staff-role.ts`, not-admin while loading). **Owner addition (same day):** an employee also gets `403 SAME_DAY_ADMIN_ONLY` for cancel, change-dates quote and change-dates when the booking's check-in is today or past in the PROPERTY's timezone (`isCheckInTodayOrPast` in `bookings.rules.ts`, which reuses `wholeDaysBetween`, the same day count as the refund ladder, with `BookingReader.todayFor`; the ladder and snapshot are unchanged). The cancel preview returns `canCancel: false` plus the message to an employee. Admins and guests are unaffected. Admin UI: stay detail disables Cancel and Change dates with the message, the change-dates dialog takes a `lockedReason`, and the cancel dialog still shows the exact policy refund for allowed bookings. Boundaries tested: check-in tomorrow allowed, today and past refused, a non-UTC property (Auckland vs Paris at 21:30 UTC), a daylight saving date, admin allowed. See also `docs/07-cancellation-policy.md`, "Staff cancellations". Tests: `staff-bookings.service.spec.ts` (employee matrix and admin still allowed), `tenant-isolation.spec.ts` (renamed and rewritten: `EMPLOYEE_MONEY_ROUTES_GATED_IN_SERVICE` must list exactly the employee-reachable money-touching writes, the pure money-out routes must be `['admin']`, and no employee route may match the forbidden path list), admin `staff-cancel-dialog`, `staff-change-dates-dialog`, `refund-detail-dialog`, `refunds-page` and `use-staff-role` tests.

**Status update (owner decisions, supersedes the employee rules above where they differ): money access is a per-person permission.** (A) Instead of "admin only", an admin can give an employee **"Can handle refunds and money actions"** (`staff_users.can_manage_refunds` and `staff_invites.can_manage_refunds`, migration 031, default false; `StaffAccount.canManageRefunds` is true for every admin and for an employee only with the flag, read from the database on every request in `findStaffBySessionTokenHash`, so a grant or removal applies from the next request with no session cache). With money access a person may: retry a failed refund and mark a hand refund as paid (route-level `@RequireMoneyAccess()` in `RoleGuard`, replacing `@RequireRole('admin')`), choose any amount and the reasons `property_cancelled` / `goodwill`, waive the rebook fee, mark `balanceSettledOutside`, and cancel or change a booking on its check-in day (`hasMoneyAccess` in `StaffBookingsService`). Without it nothing changes from the previous paragraph (policy only, `403 FORBIDDEN_ROLE`). **Audit:** every one of those routes is `@Audited` with a `details` builder (`staff-audit-details.ts`): actor id (the row), name, role and `viaRefundAccess` in the metadata, the booking reference, the refund amount / percent / reason / status, `waiveFee` and `balanceSettledOutside`; never a note, email, bank detail or token. Before this change retry, mark-paid, cancel and change-dates were audited by action and target id only (no role, amount or reference), so the metadata is new; no action was missing. Granting or removing the permission is admin only (`PATCH /staff/team/:staffId` with `canManageRefunds`, tenant-scoped through `staffUser`), writes `team.refund_access_granted` / `team.refund_access_removed` (who changed whose access, the member's name and the new value), is refused for an admin target (`REFUND_ACCESS_NOT_FOR_ADMIN`) and for yourself (`CANNOT_CHANGE_OWN_REFUND_ACCESS`, so nobody can grant themselves money access), and becoming an admin clears the stored flag so a later demotion never restores an old grant. The permission can also be set at invite time (employee invites only, copied to the account on accept, never stored for an admin invite). `tenant-isolation.spec.ts` now keeps two reviewed tables (service-gated money routes, route-gated `MONEY_ACCESS_ROUTES`), runs the real `RoleGuard` on the latter for an admin, an employee with and an employee without the permission, and still enumerates every route. (B) **Same-day rule corrected:** an employee WITHOUT money access can cancel a booking whose check-in is today or past (property timezone), but the refund is forced to zero (percent 0, amount 0, refund text "Staff cancelled on the check-in day without refund access: no refund"); the preview shows `canCancel: true`, refund 0 and the note; this replaces `403 SAME_DAY_ADMIN_ONLY` for cancel. Change-dates (and its quote) on such a booking stays `403 SAME_DAY_ADMIN_ONLY` for them (a money difference). Admins and permission holders get the ladder and custom amounts. `isCheckInTodayOrPast` and its boundary tests are unchanged. Admin UI: `useCanManageRefunds` (admin, or employee with the flag) drives the Refunds page, cancel and change-dates dialogs and the stay detail; Team shows "Full access" / "Refund access" / "Policy refunds only", an invite checkbox and a grant/remove action with a confirm. The "amount cap" alternative of the owner decision below is not built: the permission is all-or-nothing. See `docs/07-cancellation-policy.md` ("Staff cancellations") and `docs/04-product-domain.md` ("Staff accounts and roles"). New properties' defaults (one 0-day 0% refund row, two on-request guest extras) are in `docs/07` and `docs/04`, not a security item.

### R2-02 Public slug lookup is global, uniqueness is per organization (High, latent defect, confirmed)

`properties` has `UNIQUE (organization_id, slug)` (`001_init.sql:29`) and `houses` `UNIQUE (property_id, slug)` (`:46`), and the
staff check `slugTaken` is per organization (`property.repository.ts:304-315`). The guest routes resolve by slug only:
`WHERE p.slug = $1` (`:127`), `WHERE p.slug = $1 AND h.slug = $2` (`:199`), house lists and availability
(`:167`). Two workspaces can both own `beach-house`.

Scenario (needs registration open or a second organization, both supported by round 1's work): workspace B creates a published
property with the slug of workspace A's published property. `GET /properties/beach-house` and its houses, quotes and
availability return whichever row Postgres returns first (no `ORDER BY`); the guest site may show B's content, or A's guests may
be shown B's stays. A hostile tenant can deliberately squat the slug of a competitor or of a known brand. Holds use house ids,
so a guest on a confusing page books the wrong operator.

Fix (M): one globally unique public slug (unique index on `lower(slug)` for published properties, or on all) or resolve the
public site by organization (host name or `organization` path segment). Also make `GET /identity/organization` (first organization,
`identity.repository.ts:getSettings(null)`) follow the same decision. **Owner decision:** one operator forever, or several (round 1
decision 3).

**Status: fixed (Phase A, hardening part 1) as a global uniqueness rule.** Re-verified: right. What changed: migration `030_global_property_slug.sql` adds `UNIQUE INDEX properties_slug_lower_key ON properties (lower(slug))`, after settling any existing duplicates deterministically (the oldest property keeps the slug, later ones get their short id appended, each with a NOTICE; nothing is deleted; replayable; no new grants because there is no new table). Checked on a throwaway database (all migrations 001 to 029, a second organization with a duplicate slug in other case, then 030 twice): the later property was renamed `pine-coast-b1cd59de`, the replay was a no-op and a new duplicate was refused with 23505. `PropertyRepository.slugTaken(slug, exceptPropertyId)` now looks across every organization, ignoring case. `PropertyService`: a typed slug that is taken answers `409 SLUG_TAKEN` ("That web address is already used by another property. Please choose a different one.") on create and update, a database unique violation from a race maps to the same 409, and a slug derived from the name still gets a suffix (so a plain name keeps working). Houses are looked up by (property slug, house slug) and are unique inside the property, so they are covered. Not changed: `GET /identity/organization` still returns the first organization (owner decision: one operator or several, section 6 item 2). Tests: `property-slug.spec.ts`, `organization-scope.spec.ts`, `migrations/global-property-slug.spec.ts`. The owner applies the migration by restarting the API.

### R2-03 Unbounded date range on staff calendar and reports (High, defect, confirmed by reading; not run)

`StaffRangeQueryDto` validates only the shape of `from` and `to`. `assertRange` only requires `to` after `from`
(`reservations.service.ts:388-395`). `getCalendar` then runs `eachIsoDate(from, to).map(...)` (`:85`) and `getReport` calls
`eachIsoDate` again and loops over it (`:136`). `eachIsoDate` pushes one string per night (`reservations.rules.ts:86-97`). A range of
`0001-01-01` to `9999-12-31` is about 3.65 million nights, then an object per night, per request, on the single event loop; a few
parallel requests exhaust memory. Both routes are open to `employee`. (The guest availability endpoints do cap the window at 24 months,
`availability.rules.ts:11`; the staff ones forgot.)

Fix (S): in `assertRange` refuse more than 731 nights (calendar) and 1096 (reports); add the cap to the `previousRange` too. Add a test with the extreme dates.

**Status: fixed (Phase A, hardening part 1).** Re-verified: right, with one correction: the exact pair `0001-01-01` to `9999-12-31` was already refused (`Date.UTC` maps year 1 to 1901, so `parseUtcDate` returned null), but `0100-01-01` to `9999-12-31`, or `2000-01-01` to `2100-12-31`, was not. What changed: `staffRangeProblem` in `reservations.rules.ts` (used by `assertRange` for `GET /staff/calendar` and `/staff/reports`, and so for the report's previous-period window, which has the same length): both dates must be real, `to` (exclusive) after `from`, inside 2000-01-01 to 2100-12-31 (`400 INVALID_DATES`), and at most 400 nights (`400 RANGE_TOO_LONG`, message "Choose at most 400 days at a time"). 400 matches the admin app's own `MAX_CUSTOM_RANGE_DAYS`. Other range inputs checked: guest availability is already capped at 24 months, the audit log `from`/`to` only filter a paged query (limit 100), rate periods are stored as a start and end and never expanded per day. Admin: calendar asks for one month; every report preset is at most 366 nights, now pinned by a test over four years and every day of the year. Tests: `reservations.rules.spec.ts`, `reservations.service.spec.ts` (extreme dates, 400 and 401 nights, no query runs), admin `report-range.test.ts`.

### R2-04 Production guards depend on `NODE_ENV` being exactly `production` (High, hardening, confirmed)

**Status: fixed (hardening Phase A).** `environment.ts`: only `NODE_ENV=development` or `test` is a development run (`isDevelopmentMode`); `isProduction()` now means "production-like" and is true for unset, `staging`, `prod`, `Production` and typos. Startup validation then fails fast: an unset or unknown `NODE_ENV` is itself an error with a clear message, and every production check (CORS, TLS, database roles, `TWO_FACTOR_ENCRYPTION_KEY`, mail, `IP_HASH_SALT`) is an error instead of a warning. The mock payment provider needs `NODE_ENV` development/test AND `ALLOW_MOCK_PAYMENTS=true` (`payment-provider.factory.ts`); the start is refused when the mock is configured without the flag, when the mock is configured on a production-like run, and when `ALLOW_MOCK_PAYMENTS=true` is set on a production-like run, so `POST /payments/:id/mock/complete` cannot exist on a server. Registration (closed unless `ALLOW_REGISTRATION=true`), the 2FA key fallback, automatic migrations and the dev-password allowance all follow the same rule. `npm run start:dev` sets `NODE_ENV=development`, `npm test -w api` sets `NODE_ENV=test`; `apps/api/.env.example`, README, docs/05 and docs/11 updated. Both Next apps: CSP relaxation only for `NODE_ENV === 'development'` and HSTS for everything else (Next sets `NODE_ENV` itself for `dev`/`start`/`build`). Tests: `environment.spec.ts`, `payment-provider.factory.spec.ts`, `two-factor.cipher.spec.ts`, `team.service.spec.ts`, `database-settings.spec.ts`. Not done: a rate limit on the mock route (it no longer exists outside development; see R2-14).

`isProduction(env)` is `env.NODE_ENV === 'production'` (`environment.ts:23-25`). Round 1's S-26 added a startup check, but it
warns (not stops) when `NODE_ENV` is unset (`environment.ts` last warning) and treats anything other than `production` as "not
production". Consequences when a deploy has no `NODE_ENV` (the `start` script sets none, `apps/api/package.json`), or uses
`staging`, `prod` or `Production`:

- `createPaymentProvider` allows the mock (`payment-provider.factory.ts:25`) and `PAYMENT_PROVIDER` defaults to `mock`. `POST /payments/:paymentId/mock/complete` has no auth and no rate limit (`payments.controller.ts:27`, `payments.service.ts:162`): anyone holding a card hold can confirm a stay without paying. The payment id is returned by `POST /holds/:holdId/payment`, which is also public.
- Registration is open (`team.service.ts:60`): anyone creates a workspace and an admin (R2-02, R2-10).
- `TWO_FACTOR_ENCRYPTION_KEY` falls back to the fixed key whose seed is in the repo (`DEV_KEY_SEED` and the constructor fallback in `two-factor.cipher.ts`), so enrolled secrets can be decrypted by anyone with a database dump.
- Localhost CORS, the database-role and TLS checks, and the Redis/CORS errors become warnings.

Fix (S): invert the default. Refuse to start unless `NODE_ENV` is one of `development`, `test`, `production`; treat everything that is
not `development` or `test` as strict. Require an explicit `ALLOW_MOCK_PAYMENTS=true` (refused when strict) for the mock. Make
`mock/complete` return 404 unless that flag is on.

### R2-05 The app role can rewrite the audit log and financial history (Medium, hardening, confirmed)

**Status: fixed (Phase B, payments hardening).** Re-verified first: true (`roles.ts` granted `SELECT, INSERT, UPDATE, DELETE` on every table and by default privilege; the code never updates or deletes `audit_log`, never deletes `payments`, `refunds` or `booking_changes`). Fixed in two layers. Privileges (`restrictedTableStatements` in `roles.ts`, applied by `db:setup-roles` AND after every migration run by `applyPendingMigrations`, so a table the owner creates later cannot keep the blanket grant): `resort_app` has `SELECT, INSERT` only on `audit_log` and `booking_changes`; on `payments` and `refunds` `SELECT, INSERT` plus `UPDATE` of the settlement columns only (payments: `status, failure_reason, inventory_block_id, updated_at`; refunds: `status, provider, provider_ref, failure_reason, resolution_note, resolved_by_staff_id, resolved_at, updated_at, processing_started_at, attempts, key_generation`); no `DELETE` on any of them. Triggers (migration 032, defence in depth for ANY role, the owner included): `audit_log` and `booking_changes` raise on UPDATE, DELETE and TRUNCATE (the only exception: the `staff_user_id ON DELETE SET NULL` of an erased staff account); `payments` and `refunds` raise on DELETE and TRUNCATE, freeze amount, currency, provider, links, kind and reason after creation, and enforce the status machine (payment `requires_payment -> succeeded | failed | cancelled`, `failed | cancelled -> succeeded` for a late success, a succeeded payment never changes; refund `pending -> succeeded | failed`, `failed -> pending (retry) | succeeded`, a succeeded refund never changes). `payments.inventory_block_id` may move only on a succeeded payment (date changes move the money). Escape hatch for a retention or erasure job: the owner runs `SET LOCAL resort.record_maintenance = 'on'` inside one transaction (transaction-local, so it cannot be left on). `db:verify-roles` gained 17 probes (append to audit log allowed, rewrite/delete refused, amount/currency refused, delete refused, webhook table rules); the integration test proves the triggers as owner and the grants as `resort_app` on a throwaway database, and the replay of 032 to 034. Not done: writing the audit row in the same transaction as the money change (the audit write is still fire and forget; see docs/14, "what to alert on"). Files: `migrations/032_financial_record_guards.sql`, `shared/database/{roles,role-probes,migration-files}.ts`, `docs/11-database-access.md`.

`buildRoleStatements` grants `SELECT, INSERT, UPDATE, DELETE` on all tables to `resort_app` and the same by default privilege for every
future table (`roles.ts:202,213-214`). That includes `audit_log`, `payments`, `refunds`, `booking_changes`, `discount_redemptions` and
`inventory_blocks`. A SQL injection or a bug (or a compromised API process) can rewrite who did what, delete refunds, or edit a
payment. The application code never issues UPDATE or DELETE against `audit_log` and never deletes `payments`, `refunds` or
reservations (only `discount_redemptions`, rates, discounts, extras, sessions, challenges and similar; grep of `DELETE FROM`).
Also, `audit_log.staff_user_id` is `ON DELETE SET NULL` and the audit write is fire and forget
(`audit.interceptor.ts:39-55`, `audit.service.ts:34-43`): if the insert fails the action stands unlogged and only a log line says so.

Fix (S): in `buildRoleStatements` after the broad grant: `REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM resort_app` (and DELETE on `payments`, `refunds`,
`booking_changes`), plus a `BEFORE UPDATE OR DELETE` trigger on `audit_log` that raises, owned by the owner role. Add the probes to
`role-probes.ts`. For actions that move money or change bank details, write the audit row in the same transaction as the change.

### R2-06 The organization settings audit entry cannot show an IBAN change (Medium, defect, confirmed)

**Status: fixed (Phase B, payments hardening), notices not built.** Re-verified: true (every save recorded the same 12 body field names). `PATCH /staff/organization` is still `@Audited`, but with the new `changeSet: true` option: the service compares the saved row with the new values (`organization-settings-diff.ts`; an IBAN or BIC that differs only by spacing or case, or an email only by case, is not a change) and the controller hands the result to the audit row through `request.auditChanges` (never from the body). The `org.settings_changed` metadata is now `{ fields, sensitiveFields, changedCount, bankDetailsChanged, mailRoutingChanged, notice }`: names only, never a value and never a hash of one. `sensitiveFields` are `iban, bic, bankAccountName, bookingEmail, guestReplyEmail, contactEmail`; `notice` is `bank_details_changed`, else `mail_routing_changed`, else null, so a future "your bank details changed" mail to the other admins and the old booking address reads one field. A sensitive change also writes one WARN log line with the field names. Not done: the mail itself (needs the mail module's templates, owner decision on recipients), and step-up (R2-17). Files: `modules/identity/{organization-settings-diff,identity.service,identity.controller}.ts`, `shared/audit/{audit.interceptor,audited.decorator,audit.types}.ts`.

`PATCH /staff/organization` is `@Audited({ fieldNames: true })` (`identity.controller.ts:168-175`): the metadata is the sorted list of
body keys (`audit.interceptor.ts:52`, `bodyFieldNames`). `UpdateOrganizationDto` has all 12 fields required (`update-organization.dto.ts:20-60`) and
`updateSettings` writes every column. So every settings save records the same 12 names. Changing the IBAN, the BIC or the booking
email (which decides where guest payments and replies go) looks identical to changing the phone number. No before/after, no notice
to other admins or to the previous booking address, no step-up. Bank-detail redirection is the highest-yield fraud on a booking site that
shows an IBAN for bank transfers.

Fix (S/M): compare the stored row to the new values in the service and record the names of fields that actually changed; for `iban`,
`bic`, `bankAccountName`, `bookingEmail` record a masked old and new value (last four characters plus a hash). Email all other active
admins and the old `bookingEmail` when mail is configured. Consider re-asking the password (R2-17).

### R2-07 2FA setup and enable need no password; other sessions survive (Medium, defect, confirmed)

**Status: fixed (hardening Phase A).** `POST /staff/me/two-factor/setup` now needs `currentPassword`; `/enable` needs `currentPassword` plus the first code in the same request (`disable` and `recovery-codes/regenerate` already needed password and code). A wrong password is a 401 `STAFF_PASSWORD_MISMATCH` and counts toward the 2FA limiter. A successful `enable` deletes every OTHER session of the person (`deleteSessionsExcept`, the current token stays) and writes `auth.two_factor_enabled` with `metadata.otherSessionsRevoked`. Admin Account UI asks for the password in a dialog before the setup starts, sends it again with the first code and explains that other devices are signed out. Files: `two-factor.service.ts`, `two-factor.controller.ts`, `dto/two-factor.dto.ts`, `packages/shared-types/src/two-factor.ts`, `apps/admin/src/features/account/*`, `staff-identity-api.ts`. Not done: e-mailing the account owner when 2FA changes (Phase B, mail).

`POST /staff/me/two-factor/setup` and `/enable` take no credentials beyond the session (`EnableTwoFactorDto` is only `code`;
`two-factor.service.ts:83-124`). `disable` and `recovery-codes/regenerate` do ask for password and code (good). Enabling does not end the
other sessions (`enable` only calls `store.activate`).

Scenario: an attacker with a stolen session token (XSS, shared computer, `localStorage` read, R2-09) calls `setup`, scans the secret into their
own authenticator, calls `enable`, and saves the ten recovery codes. The legitimate owner's next login now demands a second factor they do not
have; only another admin can reset it (and if the owner was the only admin, nobody can). The attacker keeps a path in even after the owner changes
the password, because the password change ends other sessions but the attacker has the second factor (and the new password through any later phishing).

Fix (S): require the current password on `setup` and `enable`; on `enable` and `disable` delete every other session of that person (`deleteSessionsExcept`).
Email the account owner when 2FA changes.

### R2-08 Session lifecycle is thin (Medium, hardening, confirmed)

Sessions are 7 days from login with no sliding or idle expiry (`identity.service.ts:43`, lookup `identity.repository.ts:204`). The 30 minute idle
logout exists only in the browser (`idle.ts`, `use-idle-logout.ts`); a copied token ignores it for a week. `staff_sessions` stores no last-used time,
IP hash or user agent (`010_staff_accounts.sql:25-31`), so there is no "your active sessions" list, no way to spot a stolen one and no per-user cap
(every login adds a row; the hourly purge only removes expired ones). Good: tokens are 256 bits and stored hashed, a password change, deactivation,
reset and "sign out everywhere" all delete sessions, and a role change applies on the very next request because the role is joined live.

**Status: fixed (server-side hygiene, migration 039).** `staff_sessions` gained `last_used_at`, a coarse `device_label` (for example "Chrome on macOS", worked out from the User-Agent at sign-in; the raw User-Agent is NOT stored) and `created_ip_hash` (the audit log's salted IP hash, never the IP). The API now enforces an IDLE limit (default 30 minutes, `STAFF_SESSION_IDLE_MINUTES`, 5-480; the same number the admin UI uses) and an ABSOLUTE lifetime (`expires_at`; default 12 hours for employees, `STAFF_SESSION_MAX_HOURS`, and 8 hours for admins, `STAFF_ADMIN_SESSION_MAX_HOURS`; both 1-168; invalid values fall back to the default rather than switching a limit off). The lookup that every staff request makes refuses a session that is expired, idle or belongs to a switched-off account, and refreshes `last_used_at` at most once a minute per session (the `UPDATE` itself is conditional, so concurrent requests do not pile up writes; a failed refresh never refuses a valid session). The hourly sweeper (`SessionSweeperService`) deletes ended sessions of both kinds. New routes (own sessions only, tenant and owner checked in SQL, 404 for any other id, audited): `GET /staff/me/sessions` (device label, created, last used, absolute end, `current`; never a token, hash, IP or raw User-Agent), `DELETE /staff/me/sessions/:id` (`auth.session_revoked`), `POST /staff/me/sessions/revoke-others` (`auth.sessions_revoked_others`, with the count). Admin UI: Account page, "Signed-in devices" (cards, "Sign out" per device with a confirmation, "Sign out all other devices"). Not done: a per-user cap on concurrent sessions (the idle and absolute limits already bound the table; an owner can add a cap later); Tests: `identity.session-policy.spec.ts`, `identity.device-label.spec.ts`, `identity.repository.spec.ts`, `identity.service.spec.ts`, `identity.controller.spec.ts`, `migrations/staff-session-hygiene.spec.ts`, `signed-in-devices.test.tsx`.

Original fix (M): add `last_used_at` (updated at most once a minute), idle timeout (for example 8 hours) and absolute timeout (for example 24 hours to 7 days by owner choice);
store `ip_hash` and a short user-agent label; cap sessions per user (for example 10, oldest dropped); expose the list and "revoke" in Account.
**Owner decision:** the idle and absolute limits.

### R2-09 Admin session cookie and token storage (Medium, defect, carry-over S-11)

**Status: fixed (quick part in Phase A; the structural BFF fix is done, see docs/10 S-11).** Follow-up: the browser no longer holds the token at all, `POST /api/session` is deleted (the cookie is only set by the proxy's sign-in routes, from the token the API returns), the `localStorage` copy is gone, and `DELETE /api/session` only clears the cookie. What follows describes the Phase A state.

**Phase A state:** `apps/admin/src/app/api/session/route.ts`: the cookie is `HttpOnly`, `SameSite=Lax` and `Secure` everywhere except an explicit `next dev` run; POST and DELETE accept only same-origin browser requests (`Sec-Fetch-Site: same-origin`, else `Origin` equal to the forwarded or plain `Host`); POST requires `application/json` (a cross-site `text/plain` form cannot reach it), validates the token shape (64 hex characters, what the API issues), confirms it with `GET /staff/me` (5 second timeout; 401 stays 401, an unreachable API is 502, nothing is stored) and answers 400 for a malformed body instead of a 500. Responses are `no-store`. Test: `route.test.ts`. Still open: the `localStorage` copy of the token (the browser client sends it as `x-staff-token`), so an XSS can still read it; the real fix is the BFF design where route handlers add the header server side and the browser never holds the token. `middleware.ts` still checks cookie presence only. `SameSite=Strict` was not used because a link from e-mail would arrive without the cookie and bounce to the login page; the cookie authorizes nothing by itself (the API needs the header).

New evidence on the half-done S-11:

- The `staff_token` cookie is set without `secure` (`app/api/session/route.ts:24-31`), so in production it can travel over plain http on a first visit or a downgraded link.
- `POST /api/session` accepts any non-empty string as the token and never checks it with the API (`:15-22`), and checks no `Origin`. Anyone can make a victim's browser set or clear the cookie (`DELETE` too) with a cross-site form POST (`text/plain` body is enough because `request.json()` ignores the content type). Impact today is limited (the API calls use the `localStorage` copy), but it is login-CSRF style fixation. A malformed body throws an unhandled 500.
- The same bearer token is kept twice: in `localStorage` (readable by any script that runs in the origin, `staff-session.ts:17`) and in the cookie. The httpOnly cookie therefore adds no protection while the `localStorage` copy exists.
- The proxy-only check in `middleware.ts` is cookie presence, not validity: any value opens the admin shell (the API still enforces everything, so this is a UX issue, not an authorization hole).

Fix (S): set `secure: process.env.NODE_ENV === 'production'`, check `Origin` equals the admin origin, verify the token with `GET /staff/me` before setting the cookie, wrap `request.json()`.
Fix (M, the real one): the BFF design from round 1 (browser never holds the token; route handlers add `x-staff-token` server side).

### R2-10 An admin can sign in as another account; no owner tier (Medium, owner decision, confirmed)

`resetAccess` returns the one-time token to the calling admin (`team.service.ts:173-200`, `InviteIssued.inviteToken` at `:282`). Whoever opens that
link sets a new password for the target and is signed in as the target (`team.repository.ts:395-405`, `acceptInvite` then `startSession(used.account)`).
The `auth.access_reset_completed` audit row carries the target's staff id as the actor (`TeamService.accept`, `this.actorOf(used.account, context)`). Result: admin B resets admin or employee A,
accepts the link themselves, and every later action is logged as A. The target is not emailed. There is also no owner above `admin`: any admin can demote or
switch off any other admin, including the founder, as long as one admin remains (`LAST_ADMIN`). `reset-two-factor` removes the second factor of any member with no
extra proof.

Fix (M): when mail is configured, deliver reset links only by email to the account's own address and do not return the token; add `metadata.resetBy` to the
completion row; email the target ("your access was reset by X"); keep the link-handover path only when mail is off. **Owner decision:** is a distinct `owner`
role wanted (cannot be demoted, switched off or reset by other admins)?

### R2-11 `IP_HASH_SALT` is optional, so the hashes are not protective (Medium, defect, confirmed)

**Status: fixed (hardening Phase A), HMAC change deferred.** `resolveIpHashSalt()` (`environment.ts`) is used by `AuditService`, `LoginLimiter`, `TeamLimiter` and `HoldRateLimiter`: outside `NODE_ENV=development|test` a missing salt stops the start (and `validateEnvironment` also requires 32+ characters); a development run without one keeps the empty salt, exactly the old behaviour, so existing development hashes stay valid. The hash format is unchanged (`sha256(salt:value)`) on purpose: switching to HMAC would change every stored hash. **Rotating the salt changes every hash**: `audit_log.ip_hash` rows written before the change can no longer be matched to an address seen after it, `inventory_blocks.creator_ip_hash` of still-open holds stops counting toward the per-IP hold cap, and Redis limiter counters restart (they expire within minutes anyway). Rows written without a salt (anything before a salt was set) stay unsalted and reversible; new rows are protected. **Log line, fixed (Phase C hardening):** `describe()` in `identity.service.ts` no longer writes the raw IP or an unsalted email fingerprint: the login log line carries `email#<12 hex of the salted hash>`, `ip#<12 hex of the salted hash of the normalised network, see R2-13>` and the request id. A scan of every log call in `apps/api/src` found no other raw IP, email, token or password (log lines carry ids, counts, request ids and error messages); `shared/http/log-hygiene.spec.ts` now fails the build when a `logger.*`/`console.*` placeholder names an email, IP, token, password, phone, bank or free-text field (the scanner is tested on samples so it cannot silently stop matching). Still deferred, on purpose: HMAC instead of `sha256(salt:value)` (it would change every stored hash).

Every limiter and the audit log read `IP_HASH_SALT` with `?? ''` (`audit.service.ts:27`, `login-limiter.ts:47`, `team-limiter.ts:52`, `hold-rate-limiter.ts:42`); the
environment check never requires it. Without the salt, `fingerprint()` is plain SHA-256 of the address (`client-ip.ts:36-40`). The IPv4 space is 4.3 billion
values: a table is built in minutes, so `audit_log.ip_hash` and `inventory_blocks.creator_ip_hash` (migrations 026, 028) are reversible to IPs, which weakens the
pseudonymisation claim. `describe()` in the login log also writes the raw IP and an unsalted 12-hex email fingerprint on every attempt (`identity.service.ts:338-340`).

Fix (S): require a 32+ character salt in strict mode (R2-04); use `HMAC-SHA256(salt, value)`; log the hashed IP, not the raw one, or document raw IPs in logs with a 30-day retention.

### R2-12 Refund retry and the missing reconciler (Medium, readiness, confirmed)

**Status: fixed (Phase B, payments hardening).** Re-verified: all of (a) and (b) true (`claimForRetry` reclaimed a pending refund after 60 s, `markPaid` ignored a call in flight, provider calls had no key and no timeout, nothing swept `pending`). Now: (1) every provider refund carries a deterministic idempotency key `refund-<refund id>-g<key generation>-c<chunk>` (`RefundRequest.idempotencyKey`, required; the mock honours it like Stripe: same key and request returns the first result, the same key with other parameters is refused; the real provider sends it as `Idempotency-Key`). The key generation goes up only after the provider DEFINITIVELY refused and nothing was paid, so a staff retry then sends a fresh key while a lost answer is asked again with the SAME key. (2) A lease: `refunds.processing_started_at`, `attempts`, `key_generation` (migration 033). The lease is taken when the refund row is inserted (online, pending) and by every claim; `REFUND_LEASE_SECONDS` (default 150) is always above three provider timeouts plus 30 s (`REFUND_PROVIDER_TIMEOUT_MS`, default 20 s); an active lease answers the existing 409 "already being processed", a stale lease can be taken again; `markPaid` is refused (`REFUND_BEING_PROCESSED`) while a call may be in flight. A provider call that outlasts the timeout is an UNKNOWN outcome: the refund stays `pending` with a note (not `failed`). (3) `RefundReconcilerService` (cron every 2 minutes, `REFUND_RECONCILER_ENABLED=false` switches it off, Postgres advisory lock so one instance sweeps, plus the atomic lease per refund): online refunds `pending` for more than `REFUND_RECONCILE_AFTER_MINUTES` (default 10) with a stale lease are asked again with the same key, which settles the truth; after `REFUND_RECONCILE_MAX_ATTEMPTS` (default 5) passes without an answer the refund is marked `failed` for staff with a clear reason (key generation unchanged, so a retry stays safe). Each reconciled refund writes an ERROR line and a `refund.reconciled` audit entry. (4) A failed save after a provider success is retried three times, then left `pending` for the reconciler (same key, same result). Tests include fake-timer cases (timeout, lease running out, retried save) and a lost-answer story with the real mock provider. Files: `payment-provider.ts`, `mock-payment.provider.ts`, `bookings/{refund-issuer,refund-timings,refund-reconciler.service,staff-refunds.repository,staff-refunds.service,bookings.repository}.ts`, `migrations/033_refund_lease_and_late_payments.sql`, `docs/14-payments-operations.md`. Not done: idempotency keys on `createIntent` (the open-payment unique index already stops a second intent per hold; add the key when the real provider exists).

(a) `claimForRetry` lets a `pending` online refund be claimed again 60 seconds after its last update (`staff-refunds.repository.ts:87`). The first provider call
(`RefundIssuer.settle`, `refund-issuer.ts:102-122`) has no timeout of its own and the provider interface has no idempotency key (round 1 S-27, still true). If the first call is slow or its
answer is lost after the provider paid, a retry pays again. Also `markPaid` (admin) can mark a refund done manually while a provider call for it is still in flight.
(b) The refund row is committed as `pending` before the provider is called (`bookings.service.ts` `cancelRow`). A crash or deploy between commit and `settle` leaves it
`pending`; nothing sweeps those, and the admin queue only shows them if somebody looks (`needs_attention` does include pending).

Fix (M, do it before the real provider): pass the refund id as the provider idempotency key; set a provider timeout; have a scheduled job that retries
or alerts on refunds `pending` for more than 10 minutes; refuse `markPaid` on a refund claimed in the last 5 minutes.

### R2-13 Per-IP limits ignore IPv6 prefixes; guest limiters fail open (Medium, defect, confirmed)

**Status: IPv6 part fixed (Phase C hardening); fail-open policy unchanged (owner decision 5 still open).** Re-verified: true. `clientIp()` (`shared/http/client-ip.ts`) now returns `normalizeIp(request.ip)`: IPv4 stays as it is, an IPv4-mapped IPv6 address (`::ffff:203.0.113.9`, also the hex form `::ffff:cb00:7109`) becomes the plain IPv4 address (so a dual-stack socket and a plain IPv4 client are one key), every other IPv6 address becomes its /64 prefix (`2001:db8:1:2::/64`), a zone id (`%eth0`) and brackets are dropped, and anything that is not an IP is lower-cased and cut to 64 characters. Because every controller already takes the caller from `clientIp()`, all per-IP limits and hashes (holds, hold cap hash, browse, promo, booking lookup, webhook, login, 2FA, registration, invites, the new public limiter) use the prefix; the audit `ip_hash` of an IPv6 client is now the hash of the prefix. Existing IPv4 hashes are unchanged; IPv6 hashes stored before this change no longer match (a /64 prefix is not the old full address; open holds of IPv6 guests simply stop counting toward the per-IP cap). Tests: `client-ip.spec.ts` (IPv4, compressed, expanded, upper-case, bracketed, zoned, loopback, mapped in dotted and hex form, near-miss prefixes, garbage). Not done: `+tag` email aliases (the per-email limit still keys on the typed address; the per-IP limit is the control) and the fail-open/fail-closed decision for `POST /holds`.

`clientIp` returns `request.ip` untouched (`client-ip.ts:19-21`). The hold cap per IP (5 open holds, migration 026 hash) and the 10-per-10-minutes hold limit, the booking
lookup limit, the browse limit and registration limits are all keyed by that single address. An IPv6 client controls a /64 (2^64 addresses): it can rotate source addresses,
so S-06's inventory-denial fix is only effective against IPv4 and single-address abusers. Per-email limits are bypassed with `+tag` addresses, which are different strings.
Separately, all guest and team limiters skip the check when Redis is down (`rate-limit.ts:74-80`, documented trade-off); login and 2FA fail closed. That includes the per-booking-reference limiter (also a Redis counter): during an outage nothing slows guessing of booking references (still 40 bits plus the email).

Fix (S): normalise IPv6 to a /64 prefix (and IPv4-mapped to IPv4) before keying. **Owner decision:** keep guest limiters fail-open, or fail closed for `POST /holds` only (an outage then stops new bookings but stops flooding).

### R2-14 Public and staff routes with no rate limit (Low, hardening, confirmed)

**Status: fixed except two routes (Phase C hardening).** Re-verified: true. A global `@nestjs/throttler` would be a new dependency, so the existing Redis Lua window (`hitWindowWithTtl`, `enforceWindowLimit`) is used through one guard, `PublicRateLimitGuard` (`shared/http/public-rate-limit.ts`), switched on per route with `@PublicRateLimit('read' | 'payment')`. Buckets, per client network (IPv6 by /64, see R2-13): `read` 300 per 60 s (`PUBLIC_READ_LIMIT`, `PUBLIC_READ_WINDOW_SECONDS`) on `GET /properties`, `/properties/:slug`, `/houses`, `/houses/:houseSlug`, `/request-options`, `/extras`, `/offers`, `/cancellation-policy`, `GET /holds/:id` and `GET /identity/organization`; `payment` 30 per 600 s (`PUBLIC_PAYMENT_LIMIT`, `PUBLIC_PAYMENT_WINDOW_SECONDS`) on `POST /holds/:holdId/payment` and `POST /payments/:paymentId/mock/complete`. A property page needs about 6 reads, so 300 a minute is about 50 page loads a minute from one network; search, quotes and availability keep their own `BROWSE` limit (120 per minute). Answer: 429 `PUBLIC_RATE_LIMITED` / `PAYMENT_RATE_LIMITED` with `Retry-After`. **Redis down: the check is skipped with a warning, the same policy as every guest limiter** (guests must still browse and pay); login, 2FA and (new) geocode stay protected during an outage (geocode counts in memory). `shared/http/public-routes.spec.ts` reads every controller and fails when a public route has neither the guard nor an entry in a reviewed table naming what limits it instead (booking lookups, holds, webhooks, login, health ...), so a new public route cannot ship unlimited. Geocode: see R2-20. Not done: `POST /staff/logout` (a token delete that reads nothing; listed in the table as the open item) and `GET /staff/register/status` (no database access).

No limiter and no global throttle on: `POST /holds/:holdId/payment` and `POST /payments/:paymentId/mock/complete` (`payments.controller.ts:19,27`), `GET /holds/:id`,
`GET /properties`, `/properties/:slug`, `/houses`, `/request-options`, `/extras`, `/offers`, `/cancellation-policy`, `GET /identity/organization`, `GET /staff/register/status`,
`POST /staff/logout`. These are cheap reads, but each hits Postgres; there is nothing in front of them in the repo. Authenticated staff routes are unthrottled too, including
`/staff/geocode` and `/staff/geocode/reverse`, which forward to Photon and Nominatim (a loop can get the server IP banned by Nominatim's policy).

Fix (S): `@nestjs/throttler` globally (generous default, for example 300 per minute per IP) and a tighter bucket for geocode; or enforce at the proxy.

### R2-15 API still has no security headers and no `Cache-Control` (Low, carry-over S-10, confirmed)

**Status: fixed (Phase B, payments hardening).** `app.disable('x-powered-by')` and `securityHeadersMiddleware` (`shared/http/security-headers.middleware.ts`, no helmet): `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and a locked-down `Content-Security-Policy` (`default-src 'none'; frame-ancestors 'none'`) on every answer, `Cache-Control: no-store` (and `Pragma: no-cache`) under `/staff`, `/bookings`, `/holds` and `/payments` (whole path segments only). Verified live on a throwaway server (no `X-Powered-By`, `no-store` on the webhook and payment routes).

`main.ts` has no helmet: no `X-Content-Type-Options`, no `Cache-Control: no-store` on staff and booking JSON, and Express still sends `X-Powered-By: Express`. With a CDN or caching
proxy in front, a `GET /staff/...` or `POST /bookings/lookup` answer could be stored (the custom `x-staff-token` header is rarely part of a cache key). Browsers also
keep authenticated JSON in the back/forward cache after sign-out.

Fix (S): `app.disable('x-powered-by')`, small middleware setting `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` on `/staff/*`, `/bookings/*`, `/holds/*`, `/payments/*`, `Referrer-Policy: no-referrer`.

### R2-16 Implicit type conversion turns wrong types into valid values (Low, defect, confirmed)

The global pipe uses `enableImplicitConversion: true` (`validation-exception.factory.ts:19`). Round 1 knew this for legal acceptance and added `@KeepRawValue()` on some fields, but the
remaining `@IsBoolean()` fields do not have it: `published` in `upsert-property.dto.ts:85-90`, the same in `upsert-house.dto.ts`, `upsert-extra.dto.ts`, `upsert-request-option.dto.ts`, `save-booking-config.dto.ts`, and
three in `discount-write.dto.ts`. A body `{"published":"false"}` becomes `true` and publishes a draft. Strings fields also accept objects and arrays, which become `"[object Object]"` or `"a,b"` (a password `{}` is
the password `[object Object]`). Admin-only and low impact.

Fix (S/M): turn `enableImplicitConversion` off and add `@Type(() => Number)` only on query numbers; or add `@KeepRawValue()` to the remaining booleans and a `@IsString()` check on raw value.

**Status: fixed (Phase A, hardening part 1).** Re-verified, with a correction to the cause: besides the pipe option, the booleans and body numbers carried explicit `@Type(() => Boolean)` / `@Type(() => Number)` (in `upsert-property`, `upsert-house`, `upsert-extra`, `upsert-request-option`, `save-booking-config`, `create-hold`), which converts `"false"` to `true`, `null` or `[]` to `0` and `""` to `0` regardless of the pipe option. `discount-write`, `staff-actions`, `rate-period-write` and the team DTOs had only the implicit path. Fix at the root: `enableImplicitConversion` is now `false` in `apiValidationPipeOptions()` (the pipe still builds DTO instances, so nested `@Type(() => Class)` and defaults work), every body `@Type(Number|Boolean)` is removed so `@IsBoolean()`, `@IsInt()` and `@IsNumber()` judge the raw JSON value, and the only conversions left are explicit: the new `@QueryNumber()` (`shared/validation/query-number.ts`, plain decimals only; an empty, `abc`, `1e3` or repeated parameter stays as sent and fails) on `guestCount` (quote and search), reverse geocode `lat`/`lon` (an empty `lat` used to become 0) and the audit page `limit` (which relied on the implicit path). Text fields were checked one by one (metadata dump of every DTO): each has `@IsString`, `@Matches`, `@MaxLength`, `@IsEmail`, `@IsIn` or similar, which reject objects and arrays once nothing stringifies them, so the `{}` password is now refused too (the identity DTOs themselves were not touched). `KeepRawValue` stays as a second line of defence for confirmations. Docs: `docs/02-coding-standards.md` rewritten rule. Tests: new `shared/validation/dto-strict-types.spec.ts` through the real pipe (every affected DTO, every wrong boolean, text and object, query numbers, pipe options), existing DTO specs now run without conversion (`enableImplicitConversion: true` removed), `keep-raw-value.spec.ts` shows why conversion is off.

### R2-17 No step-up for sensitive self-service changes (Low, hardening, confirmed)

`changePassword` has no attempt limiter (`identity.service.ts:260-275`): a stolen session can try current passwords at the cost of one scrypt each, throttled only by the global semaphore.
`updateProfile` changes the sign-in email with no password and no ownership check of the new address (`:236-257`) and keeps all sessions. Together with R2-06 (IBAN) and R2-10 (reset), the account-takeover surface of a single stolen session is large.

**Status: partly fixed.** Done: a password change, turning two-factor on (R2-07) AND turning two-factor off now sign the person out of every other session and are audited (`auth.password_changed`, `auth.two_factor_enabled` / `auth.two_factor_disabled` with `otherSessionsRevoked`); changing the sign-in EMAIL now also signs out every other session (log line `email.changed`; the existing `auth.profile_changed` audit row names the changed fields); "sign out everywhere" (`auth.logout_all`) and the new "sign out other devices" are audited. Changing the password already needs the current password. Not done (not cheap): asking the password again to change the email or the IBAN/booking e-mail (needs a new request field and UI on the account and organization forms, plus the notice mail that does not exist yet), and a recent-sign-in window for high-risk actions. Owner decision still open.

Fix (S): reuse the login failure limiter for the current-password check; require the password to change email and to change IBAN or booking email; send a notice to the old address.

### R2-18 Login capacity and lock-out as denial of service (Low, hardening / owner decision, confirmed)

**Status: safe parts fixed (Phase C hardening); lock-out policy is an owner decision.** Done: (1) hashing fairness: `verifyPassword(password, stored, source)` takes the caller's network key and refuses a network that already has `MAX_HASHES_PER_SOURCE` (3) hashes running or waiting with the same 503 `LOGIN_BUSY`, so one source can no longer fill the shared `Semaphore(3, 50)` (login passes `context.ip`, already normalised per R2-13; 2FA and step-up checks do not pass one); (2) the password length cap (`LIMITS.password` = 200, the login DTO and the password policy) was already in place, so a huge body cannot make scrypt expensive; (3) scrypt cost and format: see R2-27; (4) `login.blocked`, `login.failed` and the 503s are now visible to alerts (see R2-24). Left for the owner: whether the per-email lock (5 failures, 15 minutes) may stay as the price of brute-force protection. The alternative is to lock per email AND network (a stranger then locks only himself) with a much higher per-email ceiling (for example 50 a window) for distributed guessing; it is a security trade-off, not a bug, so it is not built. Also open: alert thresholds for `LOGIN_BUSY` and lock-outs.

Password hashing runs through one process-wide `Semaphore(3, 50)` (`identity.password.ts:21`): about 53 concurrent login attempts fill it and everyone else (staff included) gets
`503 LOGIN_BUSY`. The per-IP limit counts failures only (20 per 15 minutes) so an attacker with many addresses, or one address with the right password, keeps it full.
The per-email lock (5 failures, 15 minutes) lets anyone lock a known staff address out by submitting wrong passwords (`login-limiter.ts:80-93`).

Fix (S): accept as a known trade-off and alert on `LOGIN_BUSY` and lock-out counts; optionally run hashing for each IP in its own small queue so one source cannot fill the shared one. **Owner decision.**

### R2-19 Recovery codes use plain SHA-256; the 2FA key cannot rotate (Low, hardening, confirmed)

**Status: fixed (Phase C hardening).** Re-verified: true. (1) Recovery codes are now stored as `h2:` + HMAC-SHA256 (key derived from `TWO_FACTOR_ENCRYPTION_KEY`, bound to the person), so a leaked database alone cannot be attacked offline; codes issued before keep working: on sign-in the service tries the current-key HMAC, the previous-key HMAC and the old plain SHA-256 (single use each, still removed in the same statement). New and regenerated codes use the HMAC. (2) Rotation: `TWO_FACTOR_ENCRYPTION_KEY_PREVIOUS` (validated at start like the key). Secrets are read with the current key, then the previous one, and re-encrypted with the current key after the person's next successful code (`replaceSecret`, a compare-and-swap on the ciphertext, never fails the sign-in); remove the previous key when no row is left on it. (3) A secret no key can read is a controlled 401 `TWO_FACTOR_UNAVAILABLE` ("ask an admin to reset it", the admin reset exists) plus an error log line `two_factor.secret_unreadable staff=<id>` to alert on, not a 500. Not done: an audit row for the unreadable secret (the call site has no organization id; the log line is the alert). Tests: `two-factor.cipher.spec.ts`, `two-factor.rotation.spec.ts`, `two-factor.repository.spec.ts`, `environment.spec.ts`.

Ten random characters from a 31-symbol alphabet (about 49.5 bits) are stored as `sha256(staffId:code)` (`two-factor.cipher.ts:119-121`). With a leaked database an offline attack is feasible per account (a GPU does 10^10 or more SHA-256 per second;
2^49.5 is hours). The ciphertext has a version tag (`v1`) but only one key slot, so rotating `TWO_FACTOR_ENCRYPTION_KEY` makes every enrolled secret unreadable (documented, and a decrypt error is a 500 in login for that user).

Fix (S): store `HMAC-SHA256(TWO_FACTOR_ENCRYPTION_KEY, staffId:code)`; support `TWO_FACTOR_ENCRYPTION_KEY_PREVIOUS` for rotation; map decrypt failure to a controlled 401 plus an admin notice.

### R2-20 Geocode calls still have no timeout or size cap (Low, carry-over S-19, confirmed)

**Status: fixed, partly (Phase B, payments hardening).** The four calls now go through `fetchBoundedJson` (`property/geocode-fetch.ts`): `AbortSignal.timeout(5000)` (covers reading the body), the body is read as a stream and dropped above 256 kB, and any failure (network, timeout, non-200, too large, not JSON) is "no result" instead of an unhandled error. **Rest fixed (Phase C hardening):** `GeocodeLimiter` limits `GET /staff/geocode` and `/staff/geocode/reverse` per signed-in person (30 per 60 s, `GEOCODE_STAFF_LIMIT`) and for the whole deployment (60 per 60 s, `GEOCODE_GLOBAL_LIMIT`), 429 `GEOCODE_RATE_LIMITED` with `Retry-After`, **before** anything is forwarded; if Redis is down the same limits are counted in this process's memory, so an outage never opens Nominatim to a loop. `GeocodeService` caches a found answer for 10 minutes (search by normalised query, reverse by the point rounded to 4 decimals; 500 entries, oldest out; "nothing found" is not cached so a hiccup is retried), returns at most 7 suggestions and cuts every text field to 200 characters, and sends `User-Agent: resort-booking/1.0 (booking software; address lookup[; <GEOCODE_CONTACT>])`: the application, never staff or guest data (`GEOCODE_CONTACT` is an optional operator URL, validated to printable characters). Tests: `geocode-limiter.spec.ts`, `geocode-cache.spec.ts`, `geocode.service.spec.ts`, `property.controller.geocode.spec.ts`.

The four `fetch` calls (`geocode.service.ts:88,115,140,164`) have no `signal` and call `response.json()` on an unbounded body. Round 1 listed it (S-19) but only S-18 and others were closed. A slow upstream pins admin requests (and, with R2-14, a loop pins many).
Hosts are fixed, so no SSRF.

Fix (S): `AbortSignal.timeout(5000)`, read at most 256 kB, cache by normalised query for a few minutes, limit per staff id.

### R2-21 Database integrity gaps beyond round 1 (Low, hardening, confirmed)

**Status: fixed except two items (Phase C hardening, migrations 035 and 036).** Re-verified: true, and `inventory_blocks`, `staff_sessions` and `audit_log` were left to other work. **035** adds CHECKs: three-capital-letter currency on `houses`, `extra_services`, `payments`, `refunds` (and the house and extra DTOs now require it, so a save is a 400, never a 500); `discount_redemptions.amount_cents >= 0` (already true for the other money columns, 018/019/027); `property_rebook_settings` fee range (percent at most 100); failed-attempt counter not negative; `booking_changes` check-out after check-in on the old and new stay; bulk rate applications end on or after they start; public slug shape, country code (two capitals, as the DTO already required), timezone not blank and coordinate ranges on `properties` and `houses`. **036** adds composite tenant foreign keys, each with a unique index on the parent: `houses`, `property_photos`, `property_request_options`, `extra_services`, `cancellation_tiers`, `property_rebook_settings`, `discounts`, `rate_period_bulk_applications`, `payments`, `refunds`, `booking_changes` -> `properties (id, organization_id)`; `house_photos`, `house_amenities`, `rate_periods` -> `houses (id, property_id, organization_id)` (same organization AND same property); `refunds.payment_id` and `booking_changes.payment_id` -> `payments (id, organization_id)`. The existing single-column keys stay and every cascade is repeated, so no delete that worked is blocked. **Safe on existing data:** nothing is rewritten; each constraint is added `NOT VALID` (enforced for new and changed rows at once) and validated only when no existing row breaks it, otherwise a WARNING names it and it stays `NOT VALID` for the owner to correct and `VALIDATE` (the money tables cannot be corrected by the app, their triggers forbid it). The development database had no violating row. No new tables, so no grants and no `RESTRICTED_TABLES` change; the helper function is created and dropped inside the migration (a temporary function would need the `TEMP` right, which the roles do not have). Tested on a throwaway database as the `resort_app` role (`migration-tooling.integration.spec.ts`: cross-organization house, extra, payment refused with 23503; lower-case currency, bad slug, coordinates with 23514; a consistent house with rate period and amenity saved and deleted with the cascades intact; replay changes nothing) and as SQL shape (`migrations/tenant-constraints.spec.ts`). **Not done:** (a) "refund at most what was paid / refunds add up to at most the succeeded payments": it needs a trigger across `inventory_blocks`, `payments` and `refunds` that carries the rebook rules, so it stays an application rule; (b) composite keys to `inventory_blocks`, and on the staff links (`created_by_staff_id` and similar; an erased account sets them to NULL). A rate-period overlap exclusion was not added (the overlap rules are an application decision).

- `organization_id` is copied onto almost every table but nothing ties it to the parent's organization (no composite foreign keys). A bug that inserts a house with a property of another organization is accepted by the database. Round 1 deliberately postponed row-level security; composite FKs (`(property_id, organization_id) REFERENCES properties (id, organization_id)`) are the cheap alternative.
- No CHECK that a refund is at most what was paid, or that the sum of refunds is at most the sum of succeeded payments (`019_cancellation_and_refunds.sql`; only the app enforces it). `discount_redemptions.amount_cents` has no CHECK. `currency_code` is unconstrained text on houses, payments and inventory (`001_init.sql:42`, `018_payments.sql:12`); a payments sum across currencies is possible.
- Money is correctly integer cents (`integer`, so a cap of about 21 million major units per row) with non-negative CHECKs from 018, 019 and 027.
- `staff_two_factor_challenges` are purged only when the same person logs in again or by `createChallenge` of anybody (expired rows swept in passing), not on a schedule; fine in practice.

Fix (M): add `CHECK (currency_code ~ '^[A-Z]{3}$')`, a trigger or constraint for refund totals, composite FKs on the three or four tables that hold money or stays.

### R2-22 Migration runner details (Low, hardening, confirmed)

**Status: fixed except seed data (Phase C hardening).** Re-verified: true. `applyPendingMigrations` (`migration-files.ts`) now: takes one session advisory lock (`pg_try_advisory_lock`, polled for 60 s, then a clear "another migration run holds the lock" error) for the whole run, so two API instances or an API plus `npm run migrate` never overlap (the second finds nothing pending); records `sha256` of each file (line endings normalised) in a new `schema_migrations.checksum` column in the same transaction as the file; before applying anything compares every applied file with its recorded checksum and stops (`npm run migrate`, and every non-development start) with a message naming the file and the fix (new migration; or, for a reviewed harmless edit, `UPDATE schema_migrations SET checksum = ...`), while a development API start only logs it; backfills the checksum of rows applied before this (trust on first use, so an edit made earlier cannot be found, later ones can); runs each file in its own transaction and names the failing file in the error ("failed and was rolled back ... nothing from it is applied"), with the Postgres message and error position. Tested with fakes (`migration-apply.spec.ts`) and against a real Postgres (`migration-tooling.integration.spec.ts`: two concurrent runners, an edited file, a failing file rolled back with no lock left behind). Not done: moving the seed rows (002 and later sample data) behind a development-only command (S-25, still open), and `btree_gist` needing rights on managed Postgres.

`applyPendingMigrations` takes no advisory lock (`migration-files.ts:87-121`): two API instances started with `RUN_MIGRATIONS_ON_START=true` race; the loser's transaction fails on the ledger insert and rolls back (safe, but noisy and a failed start).
There is no checksum of applied files, so an edited, already applied migration goes unnoticed. `CREATE EXTENSION btree_gist` in `001` needs rights the owner role may lack on managed Postgres (trusted extension on PG 13+ is fine). Seed data still ships in
migrations (round 1 S-25, still open).

Fix (S): `pg_advisory_lock` around the loop; store `sha256` per file and fail on mismatch; move seed rows behind a dev-only command.

### R2-23 Retention, erasure and backups (Medium, owner decision, carry-over S-24, confirmed)

Nothing deletes personal data. New since round 1: `audit_log` grows forever and writes one row per failed sign-in, including unknown emails with `organization_id NULL` that no admin can ever see (`login()` records them; the log query filters by organization); `staff_invites` keeps names and emails after use; failed holds keep names, emails, phones and free-text `guest_note` indefinitely; there is no export or erasure endpoint and
no restore drill. `docs/11` documents a `pg_dump` and says "test regularly" but there is no PITR plan, no encryption statement for backups, no owner for restores.

Fix (L): retention job (expired holds 90 days, invites 30 days after use, orphan audit rows 90 days, audit 24 months), anonymise-by-reference tool, managed Postgres with PITR and a quarterly restore test. **Owner decision:** RPO/RTO and retention periods (round 1 decisions 7 and 8).

**Status: fixed in code and docs; the periods, RPO/RTO and backup target remain owner decisions (`docs/15` section 7).** Built: `npm run privacy:retention` (dry run default, `--apply`, owner role through `MIGRATION_DATABASE_URL`, the `resort.record_maintenance` switch set inside each batch transaction only for steps that touch `audit_log`, `refunds` or `booking_changes`, batches, idempotent, one audit row per real run); steps and PROPOSED defaults: guest personal data on bookings anonymised 1095 days after check-out (financial record kept), abandoned or expired checkouts 30 days (docs/13 had said 90), closed invitations 30 days, sessions and 2FA challenges on expiry, finished webhook rows 90 days, audit IP hash and staff name removed after 365 days, orphan audit rows 90 days, audit rows deleted after 730 days. Bookings with an open refund are kept back. `privacy:erase-guest`, `privacy:export-guest`, `privacy:erase-staff`, `privacy:reapply-erasures` (re-anonymises after a restore, using an append-only ledger of keyed email hashes). Migrations 037 and 038; `resort_app` has no right at all on the ledger (`OWNER_ONLY_TABLES` in `roles.ts`, two new `db:verify-roles` probes). `scripts/backup-db.sh` (14 daily + 8 weekly + 12 monthly, age/gpg) and `scripts/restore-drill.sh` (monthly). Proven on a throwaway database by `privacy.integration.spec.ts`: dry run changes nothing, apply anonymises and leaves every financial column byte-identical, a second run changes nothing, the append-only triggers still refuse the owner without the switch, `resort_app` is refused. The R2-05 hatch use is now written down in the audit log (`privacy.retention_run`, `privacy.guest_erased`, `privacy.staff_erased`) in addition to the printed output. Not done: encryption at rest and PITR are provider settings; the audit rows of the retention job itself are subject to the same 24-month rule.

### R2-24 Observability gaps (Low, hardening, confirmed)

**Status: fixed except metrics export, CSP reports and read-auditing (Phase C hardening).** Re-verified: true. (1) **Access log:** `accessLogMiddleware` (`shared/http/access-log.ts`, registered first in `main.ts` so even a 413 from the body parser is logged) writes one line per request, `http {"event":"http","method","route","status","ms","req","org","role"}`: the route is the declared template (`/staff/invites/:token/preview`, never the URL), no query string, body, header, IP, email or token is read, `org` and `role` come from the signed-in staff record or are null, 5xx logs at error, 4xx at warn, the rest at log; a successful `/health` is counted but not logged. (2) **Counters:** `httpMetrics` counts by class and by 401, 403, 404, 429, 500, 502, 503 plus guard denials, offers a sink hook for a real metrics backend, and a once-a-minute line `http.counters {...}` is logged only when something happened. (3) **Guard denials:** `RoleGuard` (403 `FORBIDDEN_ROLE`) and `TenantGuard` (the 404) log at warn `guard.denied guard=role|tenant route=Controller.handler req=<id>` (tenant adds the resource name) and count it: no name, email, organization or row id. (4) **`/health`** was already a single boolean for the public, the detail (Postgres, Redis, schema) is staff-only (`GET /staff/system/health`, admin); nothing leaks. Not done: a Prometheus/StatsD exporter (the sink is the hook), CSP `report-to`, auditing reads of bank details and the audit log. **Alert suggestions** (match on these log lines; thresholds are a starting point):

| Signal | Alert when |
| --- | --- |
| `http.counters` with `byStatus.500`, `502` or `503` | any 5xx in two consecutive minutes, or more than 1 percent of `total` |
| `http.counters` with `guardDenied` | more than 20 in a minute (probing across roles or tenants), or any at all from a route that has never had one |
| `http.counters` with `byStatus.429` | more than 100 in a minute (a flood or a limit set too low); a single `PAYMENT_RATE_LIMITED` is worth a look |
| `http` lines with status 401 on `/staff/login` or `/staff/login/two-factor` | a spike against the weekly norm (credential stuffing), together with `login.failed` and `login.blocked` |
| `login.blocked` or a 503 `LOGIN_BUSY` / `LOGIN_UNAVAILABLE` | any: someone is locked out, or Redis is down (login fails closed) |
| `two_factor.secret_unreadable` | any: the 2FA key was changed without `TWO_FACTOR_ENCRYPTION_KEY_PREVIOUS`; staff are locked out of 2FA |
| `Redis unavailable` / `Geocode limit counted in memory` | any: guest limiters are skipping (fail open) |
| `Could not write audit row`, `Refund ... could not be reconciled` | any (see docs/14) |
| `Applied migration`, `edited after they ran`, `Another migration run holds the migration lock` | the second and third: a deploy is stuck or history was edited |
| `http` lines with `ms` above 2000 on a public route | p95 over a few minutes |

Who receives these is still owner decision 7.

No HTTP access log, no metrics, no alerts. `RoleGuard` and `TenantGuard` refusals (403 `FORBIDDEN_ROLE`, tenant 404) are not logged or counted, so probing across tenants or roles is invisible. Nothing watches failed or `pending` refunds, login or 2FA failure spikes, Redis being down (limiters silently skip), or `audit.record` failures (only a log line). There is no CSP `report-to`, so a policy violation or XSS attempt is never reported. Reading bank details, the team list and the audit log is not itself audited.

Fix (M): structured request log (method, route template, status, request id, hashed IP; never query strings), counters for 401/403/404-from-guard/429/5xx, alerts on: refund failed or pending over 10 minutes, `auth.login_failed` spikes, `audit.record` errors, Redis down; `report-uri` or `report-to` on the CSP.

### R2-25 Invitation mail as a branded phishing relay; token in URL path (Low, hardening, confirmed)

**Status: template fixed; token in the URL path is not (Phase C hardening).** Re-verified: true. `renderInviteMail` now has the anti-phishing shape: the subject is fixed wording ("You have been invited to join a workspace", "Reset your access to your workspace", no typed text, so no header injection and no branded subject for an attacker), the greeting is "Hello," (the recipient's typed name is no longer used), and the workspace name and the sender's name appear only inside quotes under "The details below were typed by the sender. We have not verified them", after `plainLabel`: control, zero-width and direction-changing characters dropped, one line, web addresses, email addresses and domain names removed, at most 60 characters. A footer says the message comes from the booking system, not from the workspace or the person named, and that we never ask for a password or code by email or phone. The link still always points at the fixed `ADMIN_APP_URL`. Registration stays closed in production (R2-04). Not done: moving the token from the URL path to a fragment or a POST body: it changes the invitation page and the preview route, which belong to the invite-page work (the Referrer-Policy already keeps it from third parties, and proxy access logs should drop the path of `/invite/*`). Tests: `team-mail.spec.ts`.

`renderInviteMail` escapes every value (good), but the subject and body contain attacker-chosen text (`organizationName`, `inviterName`, `recipientName`) sent from the product's verified domain to any address
(`team-mail.ts`). Limits are 4 per recipient and 30 per workspace per hour. Where registration is open anyone can create a workspace and use it. The link always points at the fixed `ADMIN_APP_URL`, so the link itself cannot be redirected. The invitation token travels in the URL path (`/staff/invites/:token/preview`, `/invite/<token>`), so it lands in proxy access logs and browser history (Referrer-Policy is `strict-origin-when-cross-origin`, so no leak to third parties).

Fix (S): keep registration closed in production (default), put a fixed template wording around the free text, send the token in a POST body or URL fragment.

### R2-26 Dependencies, CI, containers (Info)

**Status: fixed (Phase C hardening).** New workflow `.github/workflows/tests.yml` (pull requests and `main`): `npm ci --ignore-scripts`, `tsc --noEmit` for `apps/api`, `apps/admin`, `apps/web` and `packages/ui`, `lint:api`, `lint:admin`, `lint:web`, the API unit tests (`npx jest --testPathIgnorePatterns integration`; the integration suites need Postgres and are opt-in), and the admin, web and ui vitest suites. All third-party actions, in both workflow files, are pinned to a full commit SHA with the release in a comment, looked up from the actions' own repositories through the GitHub API: `actions/checkout` v4.4.0 `11d5960a326750d5838078e36cf38b85af677262`, `actions/setup-node` v4.4.0 `49933ea5288caeca8642d1e84afbd3f7d6820020`, `gitleaks/gitleaks-action` v2.3.9 `ff98106e4c7b2bc287b24eaf42907196329070c7` (the v2 line, as before; a v3.0.0 exists and was not adopted blind). The security jobs are unchanged. The dev-tooling `npm audit` findings below are still noted, not fixed.

`npm audit --omit=dev`: 0 vulnerabilities. Full `npm audit`: 31 (3 critical, 1 high, 27 moderate), all in dev tooling: `vitest`/`@vitest/mocker`/`tinypool` (critical), `handlebars` (critical, via test tooling), `vite` (high), `jest`/`glob`/`minimatch`/`@nestjs/cli`/`typescript-eslint` (moderate). Not shipped; noted, not fixed. CI (`.github/workflows/security.yml`) runs audit, gitleaks and `security-check.sh` only: no lint, typecheck or unit-test job on pull requests, and actions are pinned by tag
(`actions/checkout@v4`, `gitleaks-action@v2`), not by commit SHA. There is no Dockerfile or production compose to review; the dev compose binds Postgres and Redis to 127.0.0.1. Secrets: `.env` files are untracked; history contains only the three `.env.example` files; no key-like strings found.

### R2-27 Password hashing parameters and recovery path (Info, owner decision)

**Status: non-controversial part fixed; cost and reset path are owner decisions (Phase C hardening).** Done: a stored hash now carries its parameters, `scrypt$N$r$p$saltHex$keyHex` (`identity.password.ts`); the old `saltHex:keyHex` format (Node defaults) is still verified; after a correct sign-in a hash that is in the old format or below `TARGET_SCRYPT_PARAMS` is re-hashed and saved (never fails the sign-in); a stored cost above a sane bound (N over 2^20, r over 32, p over 16, N not a power of two) is treated as corrupt and cannot make one login allocate gigabytes. `TARGET_SCRYPT_PARAMS` is still Node's default N=16384, r=8, p=1: **owner/capacity decision** to raise it (OWASP: N=2^17 needs about 128 MiB per hash and about eight times the CPU, with three hashes at once that is about 400 MiB of memory and slower sign-ins); raising the constant is then the whole change, existing accounts upgrade themselves at their next sign-in. Still open as an owner decision: an emailed admin password reset (with the 2FA step) versus a documented operator procedure. Tests: `identity.password-cost.spec.ts`, `identity.service.spec.ts`.

scrypt runs with Node defaults (N=16384, r=8, p=1; `identity.password.ts:33-41`), below the current OWASP guidance (N=2^17), and the stored format (`salt:key`) carries no parameters, so cost can only be raised by a format change (store `scrypt$N$r$p$salt$key` and re-hash on login).
There is no self-service "forgot password": the only path is another admin's reset link, so a workspace whose only admin forgot the password needs a database edit. **Owner decision:** add an emailed reset for admins (with 2FA step), or document the operator procedure.

### R2-28 Payment webhook and idempotency readiness (Info, carry-over S-27)

**Status: built and tested against the mock (Phase B, payments hardening); the real provider's own verifier and event mapping are the only parts left for Stripe.** Re-verified: all true (no route, no event table, `rawBody` unset). Now: `POST /payments/webhooks/:provider` answers 404 unless `:provider` is the configured provider AND `PAYMENT_WEBHOOK_SECRET` is set (required by the start-up check for any real provider; 16+ characters; `PAYMENT_WEBHOOK_SECRET_PREVIOUS` keeps the old secret valid while rotating). The body parser keeps the exact bytes (`rawBody: true`), `dropRawBodyOutsideWebhooks` removes them from every other route and `webhookSizeGuard` refuses a webhook over 64 kB unread (413). The signature is checked behind the `WebhookVerifier` interface (Stripe-style `t=...,v1=...` HMAC-SHA256 over `<t>.<raw bytes>`, `crypto.timingSafeEqual`, replay tolerance `PAYMENT_WEBHOOK_TOLERANCE_SECONDS`, default 300); refusals are one uniform 401 (bad signature) or 400 (unreadable body), the reason goes to the log only, the secret never does. The event id is written to `payment_webhook_events` (migration 034, unique per provider and event id, a SHA-256 of the body and a short code, never the body) BEFORE anything is applied, then the change and the event row finish in ONE transaction; a duplicate id is acknowledged without reprocessing, a failed or abandoned one is taken again. Rate limited per IP (`PAYMENT_WEBHOOK_LIMIT`, default 300 per minute). Events: payment succeeded confirms the hold if still valid; LATE SUCCESS (hold expired, cancelled, attempt already failed or cancelled, dates no longer free, date change refused) records the payment as `succeeded` with reason `late_success`, creates an automatic full refund of kind `late_payment` through the normal refund path (pending, lease held, idempotency key from the refund id), writes an ERROR line and a `payment.late_success` audit entry, and shows in the staff refund queue; payment failed or cancelled ends the attempt and gives the dates back; `refund.updated` settles our refund idempotently (never moves a paid one back; a conflict is an ERROR line). Verified live on a throwaway server and database as the `resort_app` role. Files: `modules/payments/{webhook-verifier,webhook-config,webhook-event,payment-events,payment-webhook.*}.ts`, `bookings/payment-events.adapter.ts`, `shared/http/webhook-raw-body.ts`, `main.ts`, `migrations/033`, `034`.

Still true: no webhook route and no processed-event table; `NestFactory.create(AppModule, { bodyParser: false })` plus `useBodyParser('json')` does not keep the raw body that signature verification needs (`rawBody: true` is not set, `main.ts:32-34`);
`createIntent` and `refund` take no idempotency key; late success after hold expiry has no automatic refund. Payments already have strong DB guards (`UNIQUE (provider, provider_ref)`, one open and one succeeded payment per stay, `markSucceeded` is conditional), so the design is ready to receive a webhook handler that: verifies signature on the raw body, inserts the provider event id into a unique table first, settles inside one transaction, and refunds on late success.

## 4. Checked and clean (no finding)

Authorization and tenancy: every controller route has `StaffGuard`, `RoleGuard` (fail closed when a route declares no role) and either `@TenantScoped` or a justified `@TenantExempt`; the justifications read correctly (list filtered by `organization_id` in SQL, or session-derived id). Foreign rows answer 404 not 403. `TenantGuard` ids come from params, query and body, and a body list is checked as a set.
Mass assignment: the global pipe has `whitelist` and `forbidNonWhitelisted`; role and `organizationId` never come from a body (taken from the session). JSON limit 100 kB, URL 2048, `x-request-id` sanitised, error filter hides stack and SQL. Guest availability windows (24 months), stay length (120 nights), advance (800 days), hold lists (20 options), staff lists (200 refunds).
Enumeration: login uses a dummy hash and one message; the inactive-account path costs the same; invite preview and accept answer one 404 for unknown, used, revoked and expired; 2FA codes and challenge errors are uniform. Registration returns `EMAIL_TAKEN` by design and is closed in production.
Token handling: session, invite and challenge tokens are 256-bit random, stored as SHA-256, compared by indexed equality; recovery codes are single use; TOTP compares in constant time and refuses replay; challenges die after 5 failures and are single use.
Abuse and money: booking lookup needs a 40-bit reference and the email, limited per IP and per reference; cancel locks the booking row and `refunds` has `UNIQUE (inventory_block_id, kind)`, so double cancel and double refund cannot both win; `exclusion constraint inventory_blocks_no_overlap` blocks double booking; payment confirm is `expires_at > now()` inside the transaction; a staff retry is claimed atomically.
CORS: explicit origins, no credentials; the API accepts the token only in a custom header, so classic CSRF does not apply. CSP: nonce plus `strict-dynamic`, `object-src none`, `frame-ancestors none`, `base-uri self`; no `dangerouslySetInnerHTML` anywhere; mail HTML is escaped; open redirect on login fixed; no file upload; no Swagger; the only outbound fetches go to fixed hosts (Resend, Photon, Nominatim); health is minimal.
Frontend: password and one-time-code fields use `new-password`, `current-password`, `one-time-code`; role gating in the UI is mirrored by `RoleGuard`; tokens are never put in a URL.

## 5. Phased plan

**Phase A, before any public deploy (days):** R2-04 (strict mode, explicit mock flag), R2-01 (employee cancel limits), R2-03 (range cap), R2-07 (password at 2FA setup, revoke sessions), R2-09 quick part (`Secure`, Origin check, verify token), R2-11 (require salt), R2-02 decision plus the unique-slug fix if more than one operator is possible, R2-16 booleans.

**Phase B, with the payment provider (1-2 weeks):** (done: R2-05, R2-06 without the mail, R2-12, R2-28, R2-15, R2-20 without the per-user limit) R2-05 (revoke UPDATE/DELETE and audit trigger), R2-06 (real diff audit, notices), R2-12 (idempotency keys, reconciler, alerts), R2-28 (webhook table, raw body), R2-13 (IPv6 prefix), R2-15 (API headers), R2-10 (reset delivery, owner role decision), R2-17 (step-up), R2-20 (geocode timeout).

**Phase C, operations and compliance (ongoing):** R2-08 (server-side session limits and device list), R2-23 (retention, erasure, PITR, restore drill), R2-24 (access log, metrics, alerts, CSP reports), R2-14 (global throttle), R2-21 (composite FKs, checks), R2-19, R2-22, R2-25, R2-26 (CI tests job, pin actions), R2-27.

## 6. Owner decisions raised or sharpened

1. May employees refund at all, and up to what amount (R2-01)? **Answered:** per person, all or nothing, by an admin (`canManageRefunds`); an amount cap per person is still open if wanted.
2. One operator or several on one deployment, and who owns the public slug namespace (R2-02)?
3. Is a distinct `owner` role above `admin` wanted (R2-10)?
4. Session idle and absolute limits (R2-08): defaults chosen (30 minutes idle, 12 hours employees, 8 hours admins, all configurable); confirm or change them.
5. Should `POST /holds` fail closed when Redis is down (R2-13)?
6. Retention periods, RPO/RTO, and an emailed admin password reset (R2-23, R2-27).
7. Who receives alerts for failed or stuck refunds and login floods (R2-12, R2-24)?

## 7. Addendum: bookings made by staff, and money recorded by hand (migration 040)

New staff routes: `POST /staff/reservations/quote`, `POST /staff/reservations` (creates a confirmed pay-at-hotel booking) and `POST /staff/reservations/:id/mark-paid`. Checked against the same rules as the rest:

- **Tenancy:** `@TenantScoped` on the house (body) and the booking (param): another organization's id answers 404 before the handler runs; the creator also re-checks the house's organization. All three routes are in the reviewed role matrix (`BOTH`) and the two writes are audited.
- **A guest can never pick pay at hotel:** `CreateHoldDto` still accepts only `card` and `bank_transfer`; a test fails if that changes. The staff DTO accepts only `pay_at_hotel`, trims and bounds every string, validates email and phone, and refuses unknown fields, so `paymentStatus`, `paidCents`, `totalCents` and `organizationId` cannot be set from the request.
- **Money fields are server-set:** price comes from the same quote code a guest gets (rates, then automatic discounts), saved as a snapshot with the day's cancellation policy; `paid_cents` is 0 and `payment_status` is `pending` on insert, and only the conditional `UPDATE` in `markPaid` can change them.
- **Database:** CHECKs keep a pending booking unpaid and pay-at-hotel only; a trigger refuses `paid -> pending` (even for the owner role) and a tick without `paid_at`. The no-overlap constraint still decides double bookings (409, nothing saved). Tested against a real Postgres in `migrations/staff-bookings.integration.spec.ts`.
- **Privacy in the audit log:** `booking.created_by_staff` and `booking.marked_paid` record who, role, reference, stay id, dates, party size, amount and method; never the guest's name, email, phone or note (tested).
- **Who ticks paid (owner decision, done):** `POST /staff/reservations/:id/mark-paid` needs **money access** (`@RequireMoneyAccess()`: an admin, or an employee with the refund-access tick; the service checks it again). It makes the booking's `paid_cents` equal its total, which later feeds the policy refund, so it is a money action. It is in `MONEY_ACCESS_ROUTES` of `tenant-isolation.spec.ts` (the real `RoleGuard` is tested for an admin, an employee with the permission and one without). The audit row says whether it was done via refund access. A dual-control rule (a second person confirms) is not built.
- **Not covered:** per-user rate limit on creating bookings (staff are authenticated and audited; a runaway client could still fill a calendar), and an alert for pending bookings whose check-in has passed (SQL in docs/14).

## 8. Addendum: extras on a booking, and the unpaid-at-hotel report (migrations 041 and 042)

- **New table `reservation_extras`:** one row per extra, a copy of what was offered. Composite foreign keys tie it to the booking and the
  property of the **same organization**; the catalog link is a plain key set to NULL when the property deletes the extra. CHECKs keep an
  instant extra at price x quantity (status `confirmed`) and an on-request one at 0 (`pending` or `declined`) and the quantity at 1-20. A
  trigger refuses any change of price, quantity, name, kind, currency or booking (even for the owner) and any DELETE; the owner-run
  maintenance switch still works. The app role gets SELECT, INSERT and UPDATE of `status`/`updated_at` only (`RESTRICTED_TABLES`, two new
  probes in `db:verify-roles`). Tested against a real Postgres in `migrations/staff-bookings.integration.spec.ts`.
- **Cross-tenant extras:** the creator reads only `published` extras of THAT property and organization; an id from elsewhere is 404
  `EXTRA_NOT_FOUND`, exactly like an unknown id (no hint it exists). `GET /staff/properties/:id/booking-extras` is `@TenantScoped` on the property and
  in the role matrix (`BOTH`); the admin-only list with unpublished extras is unchanged.
- **No client-set money:** the request carries only `{ extraId, quantity }`; name, kind, price and status come from the catalog, the DTO
  refuses any other field and bounds the list (10 extras) and the quantity (1-20) (tested through the real validation pipe).
- **Audit:** `booking.created_by_staff` now also records `extrasCount`, `extrasCents` and the extras' **names** (never a note or guest data).
- **Report privacy:** the new money figures (`unpaidAtHotelCents`, `attention.unpaidAtHotelCents`, `previous.unpaidAtHotelCents`) are zeroed for
  employees **without** money access by `redactReportForEmployee`; counts stay. An employee with refund access sees them (decision
  after review: see "Round 4 decisions" below). `report_bookings` gets two columns (`payment_status`,
  `paid_at`) and no personal data; the guest data export now includes the booking's payment status and its extras.
- **Date changes:** first built as a refusal for priced extras; replaced, see "Round 4 decisions" below.

### Round 4 decisions (owner)

- **Report money for employees with refund access.** `GET /staff/reports` now chooses between the full and the redacted report with
  `hasMoneyAccess(staff)` (admin, or an employee with `can_manage_refunds`, read from the database on every request), not `role === 'admin'`.
  Without the tick the report is redacted exactly as before. The Team page's grant and remove dialogs and the invite checkbox say it
  ("see revenue and money figures in Reports"); every audit entry for the tick already existed. Team, Audit log and Properties stay
  admin-only. Why it is safe: the person already may decide refunds and see the amounts of each refund, so the totals add no new
  power; the permission is per person, audited and revocable from the next request. Specs: `reservations.controller.spec.ts` (employee with
  and without the tick), `redact-report.spec.ts`, `tenant-isolation.spec.ts` (the route stays `BOTH`).
- **Date changes carry extras.** `EXTRAS_ON_BOOKING` and its two messages are gone (no migration: `reservation_extras` rows are copied
  by the same `copyExtras` statement as before). The quote prices the stay today and adds the booking's own extras lines at their saved prices,
  read inside the same request, so the amount shown is the amount charged: the quote, the balance payment (`payload.newTotalCents`,
  `extrasCents`) and the new booking's `total_cents` are one number; a spec asserts they agree to the cent. Tenant and ownership are
  unchanged (`BookingRow` is found by reference+email or by the staff `TenantScoped` booking id), no client sends a price. An in-flight balance
  payment opened before the change has no `extrasCents` and settles as before (parsed as 0).
- **Audit log member filter.** `GET /staff/audit?member=<staff user id>` (admins only, as before): validated as a UUID (400 otherwise),
  bound as a SQL parameter, and always combined with the caller's organization, so another workspace's member id returns an empty page
  and nothing about it. Works with `action`, dates and paging (the cursor is built from the filtered rows). Tested with a real Postgres in
  `shared/audit/audit-member-filter.integration.spec.ts`.

## 9. Round 5: review of staff-made bookings, mark-paid, extras, unpaid report and the audit member filter

Adversarial pass over everything since `98aaf5b` (migrations 040 to 042, `StaffBookingCreator`, mark-paid, `reservation_extras`, the
report changes, rebook with carried extras, the audit member filter, employee money access in Reports). Checked: tenant isolation of every new
route and SQL, IDOR through house, extra, booking and member ids, DTO strictness, money integrity, the role matrix, redaction, DB guards and
grants, logs, rendering and CSV.

| ID | Severity | Finding | Status |
|---|---|---|---|
| R5-01 | Medium | A cancel (or date change) planned on a pay-at-hotel booking that was marked paid a moment later recorded a refund of nothing for money already received | fixed |
| R5-02 | Low | A staff booking total could overflow the 32-bit amount columns (10 extras x 20 x up to EUR 1M each) and end as a 500 | fixed |
| R5-03 | Low | The mark-paid UPDATE did not carry the organization in its own WHERE (it relied on the earlier read) | fixed |
| R5-04 | Low | No per-person limit on the staff New booking routes | fixed |
| R5-05 | Low | A guest checkout that timed out but was not swept yet blocked a staff booking of free dates with "no longer available" | fixed |
| R5-06 | Info | Three stale build files tracked in `packages/shared-types/src` (`index.js`, `index.d.ts`, `index.js.map`) | fixed |
| R5-07 | Medium | The `resort.record_maintenance` hatch is a plain setting: any database role, `resort_app` included, can switch it on inside its own transaction. If SQL injection ever existed, the triggers of 032, 040 and 041 would not stop it | open decision |
| R5-08 | Low | Report totals are summed and cast to 32-bit integers (a pattern from before this round); very many very large bookings could overflow a sum | open decision |
| R5-09 | Info | An employee without money access sees the price lines of extras (and a staff booking's total) on the booking card; only the report is redacted | open decision |

**R5-01. Status: fixed.** `cancelRow` and the date-change swap lock the booking row, but the refund plan was made from a read taken before the
lock. If an admin marked the booking paid in between, the cancel still refunded the planned 0. `markCancelled` now takes
`expectedPaymentStatus` (the status the plan was made on) and adds `AND payment_status = $5`; if no row matches it throws 409
`BOOKING_CHANGED` ("This booking was just updated by someone else. Reload it and try again.") and the transaction rolls back (no cancel, no refund
row). Both the guest/staff cancel (`bookings.service.ts`) and the date change (`rebook.service.ts`) pass it. Specs: `bookings.repository.spec.ts`
(SQL and the 409), `bookings.service.spec.ts` (status passed through, rollback and no refund on the 409). Manual check 14.27.

**R5-02. Status: fixed.** `StaffBookingCreator` refuses a total above `LIMITS.maxCents` (EUR 1,000,000, the same ceiling as any single price) with 400
`BOOKING_TOO_LARGE`, for the quote and the create. Spec: `staff-booking-creator.spec.ts`.

**R5-03. Status: fixed.** `markPaid(bookingId, staffId, organizationId)` adds `AND organization_id = $3`. The route and the service already refused another
workspace's booking (404, `TenantScoped` and `requireConfirmed`); the SQL no longer depends on that. Specs: `bookings.repository.spec.ts`,
`staff-bookings.service.spec.ts`.

**R5-04. Status: fixed.** `StaffBookingLimiter` (per signed-in staff member, Redis, `ratelimit:staffbooking:create:<id>` 20 a minute and
`ratelimit:staffbooking:quote:<id>` 120 a minute, tunable with `STAFF_BOOKING_CREATE_LIMIT`, `STAFF_BOOKING_QUOTE_LIMIT` and `*_WINDOW_SECONDS`), 429
`STAFF_BOOKING_RATE_LIMITED` with Retry-After. Fail-open if Redis is down (a signed-in, audited person; the no-overlap rule still protects the
dates), like the other booking limiters. Specs: `staff-booking-limiter.spec.ts`, `staff-booking-creator.spec.ts`.

**R5-05. Status: fixed.** The create transaction first marks that house's timed-out guest holds `expired` (the same statement the guest hold runs),
so the no-overlap rule is not tripped by a hold nobody swept. Spec: `staff-booking-creator.spec.ts`; manual check 14.30.

**R5-06. Status: fixed.** The three files were removed (`git rm`), nothing imported them (`package.json` points `main`, `types` and `exports` at `index.ts`;
`transpilePackages`, the tsconfig and the test configs do not mention them) and `.gitignore` now ignores emitted `.js`, `.js.map` and `.d.ts` next to the sources.

**R5-07. Status: fixed in round 6 (R6-01, migration 044).** *(Original finding follows.)* `resort_app` is deliberately given `UPDATE` on `payment_status` and `paid_cents` (mark-paid is a normal action), so for
those columns the trigger, not a privilege, forbids `paid -> pending`. The trigger lets everything through when `resort.record_maintenance = 'on'`, and that
setting can be switched on by any role for its own transaction. The privilege layer still holds without it (no `DELETE` on money tables, no `UPDATE` of frozen
columns, `OWNER_ONLY_TABLES`), but the status machines and the paid-status rule do not. The application never runs SQL built from input (all queries are parameterised,
the DTOs whitelist), so this needs a second flaw to matter. Proposed fix, as a new migration so no applied file changes: one helper
`resort_maintenance_allowed()` that requires the setting AND that `session_user` is the owner (or not the app role), used by every guard function.
It needs the real role names in each environment (`docs/11`), hence your decision. Until then the audit log is the detective control: every state change below is audited with
the actor.

**R5-08. Status: fixed in round 6 (R6-02).** *(Original finding follows.)* `report-summary.repository.ts` casts sums with `::int` (revenue, paid, refunded, discount, and the new unpaid total). The per-booking
ceiling of R5-02 keeps one booking small, but about 21 bookings of the maximum would overflow a period sum and fail the report. Real totals are far below this. Proposed: read the sums
as `bigint` and convert in the mapper; a small change touching several queries and specs, so left for a decision.

**R5-09. Status: open decision (info).** `StaffReservation.extras[].unitPriceCents` and `lineCents`, and the booking `totalCents`, are shown to every staff member on a booking card, as before this
round for totals; `redactReportForEmployee` zeroes only the report. Extras prices are public on the guest site, so nothing secret is added. If the owner wants employees without money access to
see no amounts at all on booking cards, it is a wider change than the report.

**Checked and clean (no finding).**

- **Tenant isolation:** `POST /staff/reservations/quote`, `POST /staff/reservations` (both `TenantScoped` on `houseId`, and the creator compares the house's organization again),
  `POST /staff/reservations/:id/mark-paid` (`TenantScoped` booking, org in SQL since R5-03), `GET /staff/properties/:id/booking-extras` (`TenantScoped` property; the query filters property and organization),
  `GET /staff/audit?member=` (organization always in the WHERE, a foreign id gives an empty page; covered by a real-database spec). The composite keys of 041 stop a booking extra pointing at another organization's booking or property.
- **IDOR and mass assignment:** the request carries only ids and counts (never a price, name, status or organization). `extraId` of another property or organization, an unpublished one, or an unknown id is the same 404
  `EXTRA_NOT_FOUND`. The DTO is whitelisted (unknown fields refused), `houseId` and `extraId` are checked as uuid-like, quantity 1-20, 10 extras, repeats refused, a priced extra in a different currency refused, dates are strict ISO and checked again
  for real calendar dates, nights and capacity by the quote, strings are trimmed and length-bounded, email and phone use the project validators (a phone number must be a real international number, so the `tel:` link cannot carry anything else).
- **Money integrity:** integer cents everywhere; instant extras are `unit x quantity` (checked again by a database CHECK), on-request extras 0; the booking keeps a copy of name and price (a trigger forbids changing them); mark-paid is one conditional UPDATE (a second tick is 409 `ALREADY_PAID`, an online booking `NOT_PAY_AT_HOTEL`, a cancelled one `BOOKING_CANCELLED`); creating twice for the same dates is
  refused by the no-overlap constraint (409), also against a guest's active hold; a rolled-back extras insert rolls the booking back.
- **Role matrix:** unauthenticated is refused by `StaffGuard`; create and quote are admin or employee; mark-paid needs money access (route and service); the audit log and its member filter are admin only; employees without money access get the redacted report, so the new money figures and the CSV amounts are withheld
  (the CSV is built from the redacted report, which also removes the amount columns).
- **Audit:** `booking.created_by_staff` and `booking.marked_paid` record who, with reference, amounts, dates and extras names, never email, phone or notes; cancellations and date changes of such bookings use the existing audited routes.
- **Rendering and export:** React escapes the guest's name, note and extras' names (no `dangerouslySetInnerHTML` in the new screens); the CSV guard puts an apostrophe before `=`, `+`, `-`, `@`, tab and carriage return (tested), so a guest named `=HYPERLINK(...)` cannot run as a formula.
- **Logs:** the new code writes no log lines with guest data; `log-hygiene.spec.ts` still passes. Error messages for another organization's ids are the same as for unknown ids.
- **Guest `/manage`:** shows the booking's own extras and payment state only; no staff name, no creator id, no internal catalog hints beyond the extra's name and price.
- **Database:** `reservation_extras` is in `RESTRICTED_TABLES` (no `DELETE`, update only `status` and `updated_at`); `report_bookings` gains two non-personal columns; the migrations are additive, replayable and checksummed.


## 10. Addendum: staff notes on a booking (migration 043)

**Design.** `booking_staff_notes` is an append-only list (author, time, text up to 2000 characters), not one editable box: nothing is overwritten silently and the history of who wrote what stays. A note is never edited. Removing hides it (`deleted_at`, `deleted_by_staff_id`); the app role cannot DELETE or edit text (`RESTRICTED_TABLES` allows only those two columns), and a trigger repeats the rule for any other role (an owner job can still scrub text with `resort.record_maintenance`).

**Checked.** Tenant isolation: the booking and note statements all carry the organization; the table has composite foreign keys to the booking and the property; another workspace's booking or note answers 404. Authorization: admin and employee may read and add; an employee may remove only their own note (404 for others), an admin any. Validation: text trimmed, 1 to 2000 characters, no control characters except newline and tab, plain text only (the admin renders it as text). Audit: `booking.note_added` (booking id, length) and `booking.note_removed` (booking id, note id), never the text. Limits: a per-person limiter (30 a minute, `STAFF_NOTE_LIMIT`) and 200 visible notes per booking. Leaks: no guest route, `report_` view or the read-only role can read the table (`staff-notes-isolation.spec.ts`, `staff-notes.integration.spec.ts`). Privacy: included in the guest export; `anonymiseBookingsSql` replaces the text with `[removed]` for retention and erasure.

**Open decisions.** (1) Hidden notes keep their text in the database until the booking is anonymised. If you want hidden text scrubbed sooner (for example 30 days after hiding), it is one more retention step. (2) Notes have no per-property permission: every admin and employee of the workspace can read every note. (3) Notes are plain text; there is no scan for card numbers or passwords typed into them (the card says not to).

## 11. Round 6: hardening decisions from the owner (migration 044)

The owner said "go" on the recommended option for each open item below. Each has a status line, tests and, where it changes how people work, a manual step in `docs/16`.

| ID | Severity | What |
| --- | --- | --- |
| R6-01 | Medium | The maintenance switch (`resort.record_maintenance`) works only for the OWNER of the table. |
| R6-02 | Low | Report sums are 64-bit; a total a number cannot hold exactly is an error, never a wrong figure. |
| R6-03 | Low | The invitation and reset token travels after the `#` of the link, never in a URL path. |
| R6-04 | Info | Password hashing cost raised to N=2^17 (128 MiB per hash), with rehash on the next sign-in. |
| R6-05 | Low | The audit row of the highest-value staff actions is saved in the SAME transaction as the action. |
| R6-06 | Low | Changing the bank details or an email address asks for the current password (and a code when two-step is on). |

**R6-01. Status: fixed (migration 044).** Every guard trigger used to skip itself when `resort.record_maintenance` was `on` in the session, and any role could set that inside its own transaction. Now the guards call `resort_maintenance_allowed(TG_RELID)`: the setting must be `on` AND the current role must be a superuser or a member of the role that OWNS the guarded table (read from the catalog, so it follows the roles setup: `resort_owner` in production, the table owner in development; nothing is hard-coded). `resort_app` and `resort_readonly` are not members of the owner role, so setting the switch gives them nothing: a paid booking still cannot go back to pending, an audit row cannot be edited, a note cannot be rewritten. The function is a plain SQL function (not `SECURITY DEFINER`, so `current_user` is the caller). The migration rewrites the existing guard functions in place from their own definition (`pg_get_functiondef`), so it copies no body by hand; an integration test lists every function that mentions the switch and fails if one still reads it directly. Owner-run privacy and retention jobs are unaffected. In a development database where one role (`resort`) owns the tables and also runs the API, that role is still the owner, so the switch still works there: switching development to the least-privilege roles (`docs/11`) closes it too. Tests: `maintenance-owner-only.spec.ts`, `maintenance-owner-only.integration.spec.ts` (app role refused even with the switch on; owner and superuser allowed; the helper is false for everyone while the switch is off).

**R6-02. Status: fixed.** `report-summary.repository.ts` summed money with `::int`, which fails (or, before a cast, wraps) above about 21 million euros of cents in one period. Money sums are now `::bigint`; the driver returns a bigint as a string and `toSafeNumber` (`shared/database/checked-number.ts`) turns it into a number only when it is a whole number a number holds exactly (up to 2^53 - 1), otherwise it throws, so a total is never shown quietly wrong. Counts stay 32-bit. Tests: `checked-number.spec.ts`, the report-summary repository spec with totals above 2^31 and one above 2^53. The per-payment sums in `bookings.repository.ts` and `staff-refunds.repository.ts` are bounded by one payment (inside 32 bits) and were left as they are.

**R6-03. Status: fixed (new links), old links still open for one release.** The link is now `/invite#token=<64 hex>`. A browser never sends the part after `#` to any server, so the token is in no access log, proxy log or `Referer` header. The invitation page reads it from `location.hash`, removes it from the address bar and the history entry at once (`history.replaceState`), and sends it in a POST body (`POST /staff/invites/preview`, strict 64-hex DTO) to preview and, as before, to accept. The admin app now sends `Referrer-Policy: no-referrer` on every page. The older shape `/invite/<token>` (and `GET /staff/invites/:token/preview`) still works for one release so links already handed out do not break; the page removes the token from the address bar as soon as it loads. Links are single use and expire (72 hours), so the older shape dies out by itself: remove the route `app/invite/[token]` and the deprecated GET with the next release (`docs/17`). The team mail, the "link" dialog and the copy button all produce the new shape. No log, audit row or error carries the token (existing log-hygiene and audit specs, plus the access-log spec that already shows only the route pattern). Tests: invite page (hash read, address bar cleaned, legacy path, malformed or missing token), BFF classifier, controller, DTO, mail link, security-headers.

**R6-04. Status: fixed.** New hashes use scrypt N=131072, r=8, p=1 (OWASP's recommendation): 128 MiB of memory per hash. Measured on the development laptop: about 150 ms per hash against about 20 ms before (roughly eight times the CPU). A stored hash carries its own parameters, so every existing hash still verifies; `passwordNeedsRehash` finds the ones made with the earlier default (or the older `salt:key` format) and the next successful sign-in saves a stronger one. Nobody is locked out and nothing is migrated in bulk. Capacity: hashing runs through a queue that lets 3 hashes run at once (3 x 128 MiB = about 384 MiB at the peak) with 50 waiting, and one network may hold at most 3 slots (R2-18); beyond that a caller gets a quick 503 `LOGIN_BUSY` instead of slowing everyone down. Size the API host with at least 1 GiB of free memory. Tests: `identity.password-cost.spec.ts` (new target, the earlier default is flagged and still verifies, a hash with a higher cost still verifies), the service specs that check the stored format.

**R6-05. Status: fixed for the highest-value paths; the rest are listed.** The audit row used to be written right after the action (and for `@Audited` routes by an interceptor after the response), so a crash in between lost the row while the action stayed. New `AuditService.recordInTransaction(client, actor, action, details)` writes the row on the action's OWN transaction client and, unlike `record`, THROWS on failure: the transaction rolls back and the action does not happen (for money and permission changes an action nobody can later see is worse than a refused one). The caller's network (hashed) and the request id come from a small request context (`shared/http/request-context.ts`, set after the body parsers), so services need no extra argument. Converted (the audit row now commits or rolls back together with the action): marking a booking paid (`booking.marked_paid`), cancelling a booking (`booking.cancelled_by_staff`), changing dates (`booking.dates_changed_by_staff`), creating a booking (`booking.created_by_staff`), adding and hiding a note (`booking.note_added`, `booking.note_removed`), marking a refund paid (`refund.marked_paid`), changing a role, switching someone on or off and giving or removing refund access (`team.role_changed`, `team.deactivated`, `team.reactivated`, `team.refund_access_granted`, `team.refund_access_removed`; one transaction, one or more rows), resetting two-step verification (`team.two_factor_reset`), creating and revoking an invitation (`team.invite_created`, `team.invite_revoked`) and resetting someone's access (`team.access_reset`). Their routes are no longer `@Audited` (so there is no second row) and are listed with the reason in `tenant-isolation.spec.ts`. Two small differences, on purpose: (1) the refund status in a cancel or date-change row is the one PLANNED at that moment (`pending` for an online refund); the refund list shows how it ended; (2) an invitation row says `emailRequested` (was `emailed`): whether the email was asked for is known inside the transaction, whether it arrived only after, and that result is shown to the admin. Still written after the action, by the interceptor or the service (they are not money or permission moves, or they need the provider's answer first): refund retry (`refund.retried`, needs the provider's answer), settings changes (`org.settings_changed`, `property.*`, `house.*`, `rate.*`, `discount.*`, `extra.*`), arrival status, two-step enable, disable and recovery codes, sessions, profile and password changes, registration and accepting an invitation, sign-in events. The same helper is the way to convert them; each is one hook on an existing transaction or a small new one. Tests: `audit.service.spec.ts`, `request-context.spec.ts`, a "failing audit rolls the action back" test per converted path (unit), and `audit-in-transaction.integration.spec.ts` against a real database (mark paid, a note, a role change: the audit row and the action exist together, and a failing audit row leaves the old state).

**R6-06. Status: fixed.** Saving the business settings now asks for the signed-in person's current password when the change touches the bank details (`iban`, `bic`, `bankAccountName`) or an email address (`bookingEmail`, `guestReplyEmail`, `contactEmail`), measured the same way the audit diff measures it (an IBAN in other spacing or case is the same IBAN). When two-step verification is on, a code or unused recovery code is required as well. Without the proof the API answers 403 `REAUTH_REQUIRED` (or `REAUTH_REQUIRED_2FA`), and a wrong password or code counts against the same limiter as sign-in and disabling two-step (`TwoFactorService.reauthenticate`), so it cannot be used to guess a password. A change to the name, owner, phone, legal name, VAT number or address needs nothing extra. The password and code are never stored, logged or put in the audit row (which names the changed fields only). Admin UI: a small "Confirm it is you" dialog opens on Save, asks for the password (with the show/hide eye) and, only after the server says it is needed, the code. Tests: DTO, `IdentityService`, `TwoFactorService.reauthenticate`, controller, dialog and form (a spacing-only IBAN change does not ask).

**Open after round 6** (unchanged): session limits (R2-08), a distinct `owner` role (R2-10), the refund amount cap, `POST /holds` when Redis is down, seed data out of the migrations, emailed admin password reset (R2-27), `late_payment` wording, an audit row for an unreadable two-step secret, R5-09 (employees and totals), hidden staff notes (scrub sooner).

## 12. Addendum: where a booking came from, and bookings paid on another site (migration 045)

**What it adds.** `inventory_blocks.booking_source` (six values), `payment_method = 'paid_by_channel'`, a source chip, filter and report, an admin-only source correction and the rule set in `docs/04` (section "Where a booking came from"), `docs/07` and `docs/14`.

**Checked and decided.**

- **Guests cannot choose or read it.** `CreateHoldDto` has no such field and the global pipe refuses unknown fields (test: a hold with `bookingSource`, `channelTotalCents` or `paid_by_channel` is refused). `GuestBooking` carries no source; `/manage` and the guest cancel answer with a generic sentence that never names the site (test: no `airbnb`, `booking_source`, `paid_by_channel` in the lookup JSON). The export of a guest's own data includes the source (it is their booking's fact).
- **The database keeps the payment record honest** (migration 045, tested against a real Postgres): `paid_by_channel` only with a channel source; a channel reservation is always `paid_by_channel`; so a correction across the groups is refused by the database as well as by the API. A paid booking still cannot go back to pending (migration 040 guard, now owner-only, R6-01).
- **Money cannot be invented through the typed total.** `channelTotalCents` is a whole number from 1 up to the booking ceiling (EUR 1M, the same as any booking), only valid for a channel source, refused for an own source (`CHANNEL_TOTAL_NOT_ALLOWED`), required for a channel source (`CHANNEL_TOTAL_REQUIRED`), no extras (`CHANNEL_NO_EXTRAS`), payment method must match the source (`SOURCE_PAYMENT_MISMATCH`). Nothing is paid through the app, so no refund path can pay anyone for a channel booking: the cancel creates no refund row at all (`skipRefundRow`), refund amounts typed by staff are ignored for these bookings, and guest cancel and every date change are refused (`BOOKED_ON_CHANNEL`).
- **Authorization.** Creating any booking is open to admins and employees (as before, rate limited, audited in the transaction with the source and the payment method). Correcting a source is **admin only** (`PATCH /staff/reservations/:id/source`, strict DTO, tenant scoped, 404 for another workspace, 409 across the groups, same-value 409, a race answers 409 `BOOKING_CHANGED`), audited in the same transaction (`booking.source_changed`: who, booking reference, from, to).
- **Reports and redaction.** The source section shows counts, nights and shares to everyone; money per source is zeroed for employees without refund access (like every other money figure; test in `redact-report.spec.ts`), and the CSV leaves the "Revenue from ..." lines out for them. The `report_bookings` view for the read-only role gets the source and no guest detail (tested).
- **Owner decision recorded:** a channel booking counts as income (its typed total) in revenue and "Paid by guests". The commission the site keeps is not tracked; if the owner wants net figures later, add an optional "commission" amount per channel booking (docs/17).

**Not done (on purpose).** No iCal import or export (docs/17 section 1.3a); a calendar block imported later can carry the source (the constraints allow `kind = 'block'` with a source and no payment method). No per-source price rules.

## 13. Round 7: coupons are their own kind of discount, and once per guest (migration 046)

**What it adds.** A promo code works with the code alone (the form and the API refuse a coupon that also carries minimum nights, booked-ahead, stay dates, weekdays or always-on; the dates it runs between, the use limit, the stays, the website switch and stacking stay), and a coupon can be limited to one use per guest, checked by email. Rules and wording are in `docs/04` (Discounts). Manual steps: `docs/16` section 19.

### R7-01 Coupon mixed with other rules (Low, correctness, fixed)

**Status: fixed.** A coupon that also carried eligibility rules priced oddly and was hard to reason about (the owner could not tell who qualified). `validateCouponShape` (API, on create and update, plain 400) and `applyDraftPatch` (admin form) now keep a coupon to the code plus the voucher's own limits. **Existing discounts are not rewritten:** pricing reads them as stored (no change to `applyDiscounts`), and editing one requires choosing "Keep the code only" or "Keep the other rules" first. A database CHECK for this was deliberately not added: a CHECK cannot read inside the JSON array without a function, and it would block updates of the older rows. Tests: `discounts.rules.spec.ts`, `discounts.service.spec.ts`, `discount-draft.test.ts`, `discount-dialog.test.tsx`.

### R7-02 Coupon abuse with many email addresses (Low, accepted residual risk)

**Status: accepted.** Guests have no accounts, so "once per guest" is "once per email". Someone who types a different address (a new mailbox, or another provider) can use a one-per-guest code again. The normalisation closes the cheap tricks (`+tag`, Gmail dots, googlemail.com, case, Unicode forms) but not a genuinely new address. The help text in the form says so. Existing brakes: the per-IP and per-code rate limits on code attempts, the use limit (`max_redemptions`), a run window, and the fact that a booking costs real money. Ideas for later, in `docs/17` section 1.7: also limit by phone, by the card fingerprint when real Stripe is live, and one-time codes sent by us.

### R7-03 What the email key stores and who can read it (Low, checked)

**Status: checked.** `discount_redemptions.email_key` is an HMAC-SHA-256 of the normalised email under `IP_HASH_SALT` (required, 32+ characters, outside development, so a server never starts with a guessable key; a different message prefix keeps it apart from the audit hashes), 64 hex characters (a CHECK refuses anything else, so an address can never be stored there by mistake). It is written only for a coupon with the limit, is never returned by any API (the staff discount routes, the guest quote, the report views and the export show at most "a use was counted"), and the read-only database role cannot read the table. It is personal data in hashed form: `anonymiseBookingsSql` sets it to NULL with the booking (retention and `privacy:erase-guest`), the receipt counts it, and `docs/15` lists it. Rotating `IP_HASH_SALT` makes old keys stop matching new ones, so every guest could use a limited code once more: keep the secret with the backups' key material, as for the audit hashes.

### R7-04 Races and the real-database proof (Info, checked)

Two checkouts with the same address racing for the same code: the unique partial index `(discount_id, email_key)` lets one through; the other becomes `409 PROMO_ALREADY_USED` and its transaction rolls back (a card payment that already succeeded is refused by the existing late-payment path and refunded, `docs/14`). `coupon-once-per-guest.integration.spec.ts` proves this against a real Postgres, with the date-change move, the cancelled-booking rule, the missing-email case and the anonymise step.

## 14. Round 8: the audit row is saved with the action for every staff action that can be

Round 6 (R6-05) converted the money and permission actions one by one. Round 8 closes the rest with ONE mechanism instead of one hook per service.

### R8-01 Audit rows written after the action (Low, fixed)

**Status: fixed, with the exceptions listed below.** Before, an `@Audited` route wrote its row from an interceptor after the handler had finished, and the two-step, registration and invitation paths wrote theirs after their own work. A crash or a database error in between kept the change and lost the row.

**How it works now (`shared/database/unit-of-work.ts`, `AuditInterceptor`, `DatabaseService.runInUnitOfWork`).** Every `@Audited` route runs inside ONE transaction. While it is open, every query the route's code makes through `DatabaseService` uses that one connection. A service that opens its own transaction (`BEGIN ... COMMIT`) gets a savepoint instead, so it still commits or rolls back its own part but the whole action stays atomic. When the handler returns, the interceptor writes the audit row on the same connection (`recordInTransaction`, which throws on failure) and commits. When the handler throws, or the row cannot be written, everything rolls back, so a refused action leaves nothing behind and an action never exists without its row. When the action ends, the unit is marked finished: work that outlives the request (a task a handler started) goes back to the normal pool and can never touch a connection that was given back. Action names and metadata shape are unchanged (the admin audit page reads them as before).

**What stays outside the transaction on purpose** (`DatabaseService.outsideUnitOfWork`, `outsideUnit`): things that must survive a refused action. (1) The best-effort log (`AuditService.record` and `recordBy`): the row of a failed sign-in or a wrong two-step code must stay although the surrounding action rolls back. (2) The replay guards and counters of two-step verification: `acceptStep` (a code is used up), `consumeRecoveryCode` (a recovery code is spent) and `recordChallengeFailure` (a wrong guess is counted). Without this, a refused "change my bank details" would roll back the spent code and allow it to be used again.

**Converted (the row commits or rolls back with the action).**
- By the interceptor (every `@Audited` route except the one below): rate periods (`rate.created`, `rate.updated`, `rate.deleted`, `rate.bulk_applied`); organization settings (`org.settings_changed`, with the password check done first); properties and houses and request options (`property.created`, `property.updated`, `property.configuration_updated`, `property.request_option_*`, `house.created`, `house.updated`); discounts (`discount.*`); guest extras (`extra.*`); the arrival status (`booking.arrival_changed`); signing out everywhere and one device (`auth.logout_all`, `auth.session_revoked`, `auth.sessions_revoked_others`); profile and password changes (`auth.profile_changed`, `auth.password_changed`).
- By the service, in its own unit: two-step verification switched on, off and new recovery codes (`auth.two_factor_enabled`, `auth.two_factor_disabled`, `auth.recovery_codes_regenerated`; the secret is never in the row), registration (`auth.register`: the workspace, its first admin, the session and the row are one transaction) and using an invitation or a reset link (`team.invite_accepted`, `auth.access_reset_completed`: the link is never spent without its row).
- Round 6 paths as before (mark paid, cancel, change dates, create booking, notes, refund mark paid, team changes, invitations).

**Not converted, with the reason.**
- `refund.retried`: the outcome depends on the payment provider's answer, which must not hold a database transaction open, so the row is written after the call, best effort (`atomic: false` on the route; `audited-routes.spec.ts` fails if any other route is marked that way).
- Sign-in events (`auth.login`, `auth.login_failed`, `auth.two_factor_failed`, `auth.recovery_code_used`): they record an event, not a change, a refused attempt must be recorded, and a sign-in must not fail because the log is down.
- System actions that have no staff member: the refund reconciler and the payment webhook rows (`refund.reconciled`, webhook events). They write their own best-effort row next to their own transaction.

**Costs and limits.** A route holds one database connection for its whole duration (a property save that geocodes an address holds it for the lookup, a few seconds at most; the pool is sized for it). A statement that fails inside the action poisons the transaction, so code in a route must not catch a database error and carry on (checked: the services behind these routes catch only to translate the error into a 409 or 404 and throw).

**Tests.** `unit-of-work.spec.ts` (savepoints, escape hatch, finished units), `audit.interceptor.spec.ts` (row on the unit's client, rollback when the handler or the row fails, the non-atomic route), `audited-routes.spec.ts` (only the listed route is non-atomic), a "failing audit rolls it back" test for registration, accepting an invitation and the three two-step actions, and `audit-in-transaction.integration.spec.ts` against a real database through a real Nest app: the change and its row together, nothing left after a refused action, a rollback when the row fails, savepoints inside a unit, the refused-attempt row that survives, work after the action goes back to the pool, and many requests in a row do not run the pool dry.

## 15. Calendar sync with Airbnb and other sites (migration 047)

**What it adds.** Each stay can read the calendar links of other sites (iCal) and publish its own private calendar link (`docs/04`, "Calendar sync with Airbnb and other sites"). The read runs from a scheduled job every ~15 minutes; the publish is one public address. This is the first feature in the app where the server fetches an address a person typed, so it gets its own threat model.

**Threat model.**
- *The staff member's address is hostile or careless* (SSRF). A typed address could aim the server at the cloud metadata service, the database, Redis or an internal admin page. Defences, all in `safe-fetch.ts` and tested: https only; no user name or password; no port other than 443; no IP numbers (including the integer and hex spellings the URL parser normalises) and no internal names (`localhost`, `.local`, `.internal`, a name without a dot); the name is resolved by us, EVERY answer must be public (loopback, private, link-local and the cloud metadata address, carrier-grade NAT, multicast, reserved, documentation ranges, IPv6 unique-local, link-local and multicast, and the IPv6 forms that carry an IPv4 address: mapped, NAT64, 6to4, compatible) and one bad answer refuses the whole name; the connection is then made to the address that was checked (a lookup override), so a name that answers differently a moment later (DNS rebinding) cannot reach somewhere else; at most 3 redirects and each hop is checked from the start (a redirect to http, an IP, localhost, another port or a private name is refused); a 10 s time limit; a 2 MB limit enforced while the file arrives; a content-type check (a web page is refused); an encoded (compressed) answer we did not ask for is refused; an optional allow-list of hosts (`CALENDAR_ALLOWED_HOSTS`, the host and its subdomains).
- *The other site's file is hostile.* The file is parsed by our own small reader (`ical-parser.ts`), never executed. It keeps only dates and an entry id; names, descriptions and phone numbers in the file are never stored. Limits: 2 MB, 2000 entries, nothing before today, nothing past the booking window, cancelled and "free time" entries skipped, repeat rules ignored (and said), impossible dates counted and skipped, a file that is not a calendar refused. A hostile file can at worst block nights on that stay until the link is removed; it can never touch a booking, because a range that overlaps a real booking or a guest in checkout is not applied (the booking wins, the clash is reported) and the sync only inserts, moves and releases its own link's blocks.
- *The calendar address is a secret.* An import address (Airbnb's carries a token) is stored ENCRYPTED (AES-256-GCM, key `CALENDAR_SECRET_KEY`, the stay's id authenticated so a copied row fails on another stay). The admin sees only the host and the last 4 characters; no API returns the address; errors, logs and the audit log never contain it (only a short link id, the stay id, counts and the source). The read-only database role cannot read the table at all. The export address is `<stay id>.<signature>.ics`, where the signature is an HMAC under the same key (a derived sub-key) over the stay and its version: nothing secret is stored, a database leak does not leak feed addresses, and **Make a new link** raises the version so the old address answers 404 at once. A wrong, malformed, old or unknown address all answer the same plain 404 and cost about one signature check.
- *Someone abuses the public feed.* It is read-only and shows only that nights are taken (all-day "Reserved", ids made with the secret so they cannot be matched to booking ids; never a name, email, phone, note, reference or amount; imported blocks are not forwarded). It is rate limited per network (`PUBLIC_CALENDAR_LIMIT`, default 60 a minute), never cached for more than 5 minutes, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`. The access log records the route as declared (`/calendar/:file`), never the real path, so the address does not reach our logs. A reverse proxy or host in front of the API may log the full path: configure it to drop or shorten access logs (it is the same advice as for the invitation link).
- *Staff misuse.* Only admins add, check, remove or renew (employees see how it is doing, never the feed address); every change is audited in the same transaction with names and counts only (`calendar.link_added`, `calendar.link_checked`, `calendar.link_removed`, `calendar.export_link_renewed`); at most 5 links per stay; "Check now" has a 20 second cooldown per link so it cannot be used to hammer another site; the schedule backs off after repeated failures; one Postgres advisory lock lets only one API instance read at a time.

### R9-01 Reading an address staff typed (SSRF) (Medium, designed in, tested)

**Status: built with the defences above.** `safe-fetch.spec.ts` (90 tests) covers every address class in the list, redirect hops (to http, an IP, the metadata address, localhost, another port, a file, a name that resolves to a private address), a mixed answer, a loop, content types, status codes, size and time limits (with a faked transport so no test touches the network), and that no error message contains the address or its token. **Not verifiable here:** a real connection to Airbnb or Booking.com, and the certificate check against a real server (the transport uses Node's normal TLS verification with the name kept for SNI).
**Residual risk.** The check resolves the name itself and connects to the address it checked; a system-wide proxy or a resolver that answers differently to the server than to the test would change that. The default is any public https host; set `CALENDAR_ALLOWED_HOSTS` to the two or three sites actually used to remove most of the remaining surface.

### R9-02 Secret addresses at rest, in logs and in transit (Low, designed in)

**Status: built.** Covered above. The key is required in production (`CALENDAR_SECRET_KEY`, 32 random bytes), rotated with `CALENDAR_SECRET_KEY_PREVIOUS` (stored import links are read with either and `reencryptLink` is ready for a re-save job; **export addresses cannot move to a new key**, every stay's address changes and has to be pasted into the other sites again). Losing the key makes the stored import links unreadable (the screen says so and asks to add them again).

### R9-03 A feed that overlaps a booking (Low, correctness, by design)

**Status: built.** A real booking or a guest in checkout is never overridden; the clash is shown on the link, in the stay's day list context and on the Reports home. Cancelling is a person's decision. Two imported links holding the same nights are not a clash (the second adds nothing); if the first is removed the second fills in at its next read (up to ~15 minutes).

### R9-04 Imported blocks and personal data (Info, checked)

**Status: checked.** An imported block has no booker name, email, phone, price or note (an integration test checks the row); `external_uid` is the other site's own opaque entry id. The guest export and erasure tools find bookings by the guest's email and never match a block. Reports are built from reservations only, so imported nights never become revenue, bookings or occupancy.

### R9-05 Limits that are not bugs (Info)

iCal is not instant: the other site reads OUR link on its own schedule (often hours), so a double booking can still happen in that window; no forwarding of nights from one site to another; iCal carries only dates. If double bookings happen, a channel manager is the next step (`docs/17`). The sync never changes prices, messages or reviews.

**Tests.** `ical-parser.spec.ts` (19, real Airbnb and Booking.com style files), `safe-fetch.spec.ts` (90), `calendar-secret.spec.ts`, `calendar-export.service.spec.ts` (no personal detail), `calendar-sync.service.spec.ts`, `calendar-links.service.spec.ts` (28), `calendar-sync.job.spec.ts`, DTO and controller specs, the route matrix and public-route specs, `047` shape spec, and `calendar-sync.integration.spec.ts` (24 tests against a real database: constraints, grants, reconcile with clashes, release, move, removal, the feed, renewal, attention counts, every audit failure rolling back). Admin: `house-calendar-sync-dialog.test.tsx`, `calendar-sync-labels.test.ts`, `blocked-nights.test.tsx`, attention items.
