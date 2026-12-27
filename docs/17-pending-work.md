# Pending work and open decisions

One place for everything that is **not built yet** or **waiting for an owner decision**. Written in plain words so the owner can read it. Details live in the doc named in brackets. When something here is done or decided, delete the line (or move it to the doc that describes the feature) so this file stays short.

Last reviewed after round 10 (the owner's answers to the open decisions, 1 December 2026).

## 1. Not built yet

> **Paused (owner decision, December 2026):** real payments (Stripe, the card payment link), the guest emails and the production keys wait until the owner knows which payment method the client will use. Nothing below in 1.1, 1.2 and 1.3 is being worked on. The go-live checklist in section 5 still lists them, so nothing is forgotten.

### 1.1 Card payment link for bookings made by staff (phase 2): PAUSED until the payment method is known

Today an admin or employee can make a booking **paid at the hotel** (pending until someone ticks Paid). The **Credit card** option in the New booking dialog is shown greyed out ("Payment link: coming soon"). Agreed direction: the staff member creates the booking, the dates are held, and the guest gets a **link to pay by card** on a secure payment page. No card numbers ever touch our system.

What the design must settle first:

- **Hold length.** The guest card hold is 15 minutes (`HOLD_TTL_SECONDS = 900`). A link sent by email or message needs hours, not minutes. Suggest a separate, configurable "payment link hold" (for example 24 hours), shown to the staff member before they send it.
- **A link nobody can guess.** A long random token (not the booking id), stored only as a hash, single booking, expiring with the hold, revocable. Never put it in logs or the audit log.
- **The pay page.** A page in `apps/web` that shows the stay, dates and total, then the payment form. It must work on a phone, show a clear "link expired" state, and never reveal anything about other bookings.
- **Sending and resending.** Copy the link, or email it (Resend, see `docs/12-email.md`). Resend or "new link" invalidates the old one (as invitations do). Every send is audited (who, when, never the link).
- **What the booking shows meanwhile.** A new status such as "Waiting for card payment" (distinct from Pay at hotel · Pending), with the time the hold ends, in the booking card, the day list and reports (it counts as to collect, not as collected).
- **When time runs out.** The hold is released and the booking is cancelled or expires with a clear note. No refund (nothing was paid).
- **Confirming.** The payment webhook confirms the booking (the existing late-success and idempotency rules in `docs/14` apply). Staff can also mark it paid by hand if the guest pays another way.
- **Refunds and date changes.** After a successful card payment the booking behaves like a normal online booking.

### 1.2 Real Stripe: PAUSED until the payment method is known

The payment code runs on a **mock** provider today (`docs/05`, `docs/14`). The real adapter must:

- send an `Idempotency-Key` on every create and refund call;
- throw `ProviderOutcomeUnknownError` on timeouts and 5xx answers, so the booking is never treated as failed when the money may have moved (the reconciler, `docs/14`, settles it);
- verify webhook signatures with the live secret, and be tested against Stripe's test mode before any live key is set;
- store only the provider reference, never card data;
- cancel the payment intent at the provider when a guest backs out of the payment step. Today `POST /holds/:holdId/cancel` (the guest's "Cancel and edit my details" button) ends our payment row and frees the dates; with the mock provider that is enough, with real Stripe the intent must also be cancelled there (and a payment that settles at the same moment follows the late-payment rules in `docs/14`).

### 1.3 Emails to the guest: PAUSED until the payment method is known

Guest booking **confirmation**, **hold expiry** and **cancellation/refund** emails are not built. Only the staff emails exist: invitation, access reset and "forgot your password" (`docs/12-email.md`).

### 1.3a Calendar sync with Airbnb and other sites (iCal): built, to be tested with the real sites

Built (docs/04 "Calendar sync with Airbnb and other sites", docs/13 section 15, migration 047). Import links per stay (up to 5, encrypted, read about every 15 minutes), a private export address per stay, clashes with real bookings reported (a booking always wins), imported nights shown as "Blocked" on the calendar and never counted in reports, audited changes, admin only. **Still to do:** try it with the real Airbnb and Booking.com addresses (docs/16 section 21, step 12) and note how long our calendar takes to show up on their side.

**Before launch (setup, not code):** set `CALENDAR_SECRET_KEY` (32 random bytes, hex) and `API_PUBLIC_URL` on the server; keep the key with the other secrets (losing it means the stored links must be added again and every export address changes); optionally set `CALENDAR_ALLOWED_HOSTS` to the sites actually used (for example `www.airbnb.com,ical.booking.com`); ask the host to keep access logs short (the export address is part of the path).

**Limits (known, not bugs):**
- iCal is not instant. We read the other site every ~15 minutes, but the other site reads OUR link on its own schedule, often hours apart, so a double booking is still possible in that window. Block the busiest dates by hand and watch the clash notice on the Reports home.
- Nights imported from one site are not passed on to another site (for example Airbnb to Booking.com): each site only learns about bookings made here and manual blocks.
- iCal carries dates only: no prices, messages, guest names or reviews.
- If double bookings still happen, the next step is a **channel manager** (a paid service that talks to Airbnb's own interface and updates in minutes, such as Smoobu, Lodgify, Hostaway or Guesty; check current prices and Airbnb's rules). It would replace the calendar links; our app would connect to it.
- Built after the owner's answers (round 10, `docs/13` section 16): a **pause switch** per link (admin; pausing frees the link's nights at once, resuming reads it right away), every entry counts as busy whatever its text says, plainer messages, and the facts from Airbnb's own page on the screen. **Airbnb says** (https://www.airbnb.com/help/article/99): it refreshes imported calendars about every 3 hours (the host can press "Refresh Calendar"), accepts only addresses ending in `.ics` (ours do), imports up to 2 years, cannot pause an imported calendar, and its calendar also holds nights it blocks for minimum stay, preparation time and advance notice, so those nights block ours too. **Booking.com** does not offer calendar links for every property (we found no current official page, only third-party guides).
- **Host allow-list:** off by default in code. Recommended production value for now: `CALENDAR_ALLOWED_HOSTS=www.airbnb.com` (add Booking.com's real host once the owner has a link; do not guess it; if a link from another Airbnb domain is refused, add that domain).
- **No email on a clash for now** (the notice on the stay and on the Reports home stays). Later option, only after guest emails exist: one daily summary email, sent only when there are clashes.
- Still ideas, not planned: forwarding nights between sites.

### 1.4 Booking features: decided to keep simple

Not planned, on purpose (owner decision, keep the app easy to use): switching to another stay (cancel and book again), extras re-quote or an on-request approval flow (use a staff note, or add the extra when making the booking), and the guest checkout choosing extras (use the note). Still open and small: a date change that needs more money supports card payment of the difference only (no bank-transfer balance), and automatic reminders for unpaid-at-hotel bookings (the report already lists them by arrival date).

### 1.5 Quality work

- **Refactoring pass:** low priority. Only do it when a file gets in the way of a change.
- **Upgrade Vitest and the Nest CLI:** lowest priority. `npm audit` still lists findings in these dev and build tools (Vitest and its helpers, and `glob`/`minimatch` through the Nest CLI). None ships to a server and `npm run audit:prod` is clean. Do it on its own branch (Vitest first); it needs `--force` and is a breaking upgrade. It becomes urgent only if a production dependency shows a high or critical finding, CI runs untrusted code with secrets, or an auditor asks for zero.
- **Browser testing of the recent admin screens:** low priority, owner will test over time (`docs/16-manual-test-guide.md` sections 14 and 15).
- **Least-privilege roles in development:** the helper is built (`npm run db:dev-roles`, dry run by default, `--apply` to do it; `docs/11` explains the steps and the way back). It has not been run on the owner's own development database: the owner switches when ready. It would catch permission mistakes earlier.

### 1.6 Search visibility: steps outside the code

The code side is done (`docs/04`, "Search visibility"). These steps need the owner and the real domain:

1. **Real domain and `SITE_URL`.** Buy the domain, point it at the web app, set `SITE_URL=https://...` on the server. Without it the sitemap is empty and there are no canonical links.
2. **Google Search Console.** Add the domain, verify it (DNS record), submit `https://<domain>/sitemap.xml`, and check "Pages" for anything marked excluded or erroring after a week.
3. **Google Business Profile.** Create the profile for each property: right category, exact pin, photos, phone, the website link, opening and check-in details. Reply to every review. This is the biggest factor for "best accommodation in [area]" searches.
4. **Reviews.** Email each guest after check-out with the direct link to leave a Google review (needs the guest emails, section 1.3). Show 3 to 5 testimonials with permission. No in-app reviews (decided: skip).
5. **Backlinks.** Ask the local tourism board, nearby restaurants and tour operators, and travel bloggers to link to the property page. A few good local links beat many poor ones.
6. **Content.** Real photos with a short description each (the photo text is used by Google Images and screen readers), a longer description for each stay that mentions the town and what is nearby, and one page about the area (not built yet: a small "Things to do near [town]" page would help the searches people make before they look for a place to stay).
7. **Social previews.** After launch, check a stay address in the Facebook Sharing Debugger and LinkedIn Post Inspector; use "Scrape again" after changing a photo.
8. **Measure.** Check Search Console monthly: impressions, clicks, average position for the town and "holiday stay" searches. No third-party tracking is installed (decision: privacy first); Search Console needs none.

**Decision for later: real 404 status.** An unknown or unpublished address shows the 404 screen and `noindex` but answers with status 200, because `app/loading.tsx` makes the page stream. Search engines treat this as a soft 404 and drop it, so it works. A true 404 status needs `loading.tsx` removed (visitors then see nothing until the page's data has loaded, instead of a spinner). Not done; say if you want it.

**Decision for later: page caching.** Every page is rendered per request (the security policy needs a fresh nonce on each response), so a CDN cannot cache the HTML and the speed depends on the API's response time. The alternative is a policy without nonces (hash-based or `unsafe-inline`), which weakens the protection against injected scripts. Not changed.

### 1.7 Small jobs for later

- **Unique one-time codes sent by email (design note, not built).** Model it as ONE discount with a batch of generated codes, not one discount row per code, so the Discounts list stays short. A `discount_codes` table holds `discount_id`, `code` (unique per property, random, 8+ characters from an unambiguous alphabet), an optional `email` (the guest it was sent to; personal data, so include it in the export, erasure and retention tools, `docs/15`), `used_at` and `booking_id` (filled when a booking uses it, in the same transaction as the redemption, with a unique index so one code is used once). The discount carries the effect, the run window, the stays and the stacking; the codes only say who may use it. Open the codes from that one discount in a **codes view**: search, filter used or unused, **generate N codes**, **export CSV**, and **send by email** (Resend, `docs/12`; every send audited without the code in the log). The guest types the code like any promo code; the API looks it up in `discount_codes` first. Keep the same rule as a coupon: the code works alone, with the run window and the use limits of the discount. This replaces "one discount per code", which would bury the list (the filters on the list are only a stopgap).
- **Stronger anti-abuse for coupons when real Stripe is live.** "Once per guest" is checked by email only (`docs/13` R7-02). Ideas, cheapest first: also limit by phone number; limit by the card fingerprint Stripe returns (one use per card, no card data stored); one code per email sent by us (the one-time codes above, so a guest cannot invent an address to receive it); and the rate limits that already exist on code attempts.

- **Commission per channel booking (only if wanted).** A booking from Airbnb or Booking.com records the total the guest paid there; the commission the site keeps is not tracked, so revenue from those bookings is gross. If the owner wants net income per source, add an optional "commission" amount to a channel booking and show net figures in the source report.
- **Privacy-friendly analytics, when paid ads start.** Not added now on purpose. When ads begin, add analytics that measure visits and bookings per source (ad, Google, Instagram, email) without tracking individuals, plus the cookie notice the rules require, so the cost per booking can be compared with the Airbnb fee it replaces. Start with a small ad test (about EUR 5 to 10 a day for 3 to 4 weeks) a few weeks before a busy period.
- **Guest email opt-in at checkout.** An optional, unticked checkbox ("Email me about offers and my next stay") stored with the date and wording, so past guests can be written to about booking direct. A guest who has not agreed is not emailed. Include it in the data export and erasure tools (`docs/15`).
- **"Things to do near" area page** for the property (searches people make before choosing a stay).
- **Book direct card for the property** (printed card or QR code: "Book direct next time and save X%") and the matching discount code. Not code, but plan it with the owner.

### 1.8 Guest accounts and stricter coupons (someday, billed separately)

Not built, and **not planned for now**. The owner will offer it to the client as a separate paid feature. Until then a coupon is limited by "once per guest (checked by email)" and by its maximum number of uses; a person with another email address can reuse a public code (accepted risk, `docs/13` R7-02).

**Why accounts alone do not make a coupon strict:** a person can register again with another email. Strictness comes from proof of a real email address or card plus a limit on use, not from the account itself. Accounts earn their cost only for loyalty features (saved details, booking history, member prices).

**Options for the client, cheapest first**

- **A. Nothing extra** (what exists): once per email plus a maximum number of uses.
- **B. Unique one-time codes sent by email:** strict for welcome offers, no accounts (design note in section 1.7). Smaller job. The recommended first step.
- **C. Verified email at checkout:** a 6-digit code sent to the guest's email before a coupon applies. No account. Needs the guest emails (section 1.3).
- **D. Full guest accounts:** everything below.
- **Later, with real Stripe:** block the same card (payment provider card fingerprint) on a coupon. Strong and invisible to the guest.

**What full guest accounts (D) would include**

1. Sign-up and sign-in by email and password, or by a one-time email link (simpler and safer for guests who book once or twice a year).
2. Email verification before a coupon can be used.
3. Coupon rules: usable only by a signed-in verified guest, once per account.
4. A guest area: "My bookings" with cancel and change dates (the guest manage page becomes part of it).
5. Account tools the EU privacy rules need: forgot login, change email, delete my account, download my data (`docs/15`).
6. Security and admin side: rate limits, bot protection on sign-up, block an account, merge duplicates, audit.
7. Emails: verification, login link, welcome (depends on section 1.3).

Size: medium to large, a few weeks, plus ongoing support (lost logins, duplicate accounts, privacy requests). Questions for the client: how much a reused coupon really costs them; whether they want repeat-guest features; whether guests must have an account to book or only to use a coupon; who answers guest support.

## 2. Waiting for an owner decision

Numbers refer to the doc that explains the question.

### 2.1 Security and database

Done in round 6 (`docs/13` section 11): the maintenance switch for the table owner only, 64-bit report sums, the invitation token after the `#`, scrypt N=2^17 with rehash on sign-in, audit rows in the same transaction for money and permission actions, and the password for bank or email changes. Still open from that round:

- **The older invitation link shape** (`/invite/<token>` and `GET /staff/invites/:token/preview`) is removed (round 10): links issued before round 6 stop working (use Team > New link).
- **Audit rows in the same transaction:** done for every staff action except the refund retry (it waits for the payment provider) and the sign-in events (`docs/13` section 14, Round 8).

- **Decided (owner, 1 December 2026):**
  - **Employees see totals and extras prices** on the booking card (R5-09 accepted: "they are the ones that manage the app"). Reports still hide money from employees without refund access.
  - **Staff notes are the team's log:** only an admin can remove a note, an employee cannot, and hidden text is kept as the record (erased only when the booking is anonymised). Built, `docs/13` R10-01.
  - **A cancelled booking gives its coupon use back.** Built, `docs/13` R10-02, migration 048.
  - **Everyone can reset their password at the login page with their email.** Built, `docs/13` R10-03, migration 049; it needs the email system (`docs/12`) in production. Without it an admin issues a link (Team > Reset access). This closes R2-27.
  - **`POST /holds` when Redis is down: fail OPEN** (keep taking bookings). The database itself prevents a double booking (the exclusion constraint on active and confirmed nights, and the hold's expiry time in the database); Redis only supplies rate limits and a fast timer. No change needed (R2-13).
  - **No new batch jobs are needed** to check pending things: the hold sweeper, the session sweeper, the refund reconciler, the calendar sync and the retention command already exist.
  - **Session limits stay:** 30 minutes idle, 12 hours for employees, 8 hours for admins (R2-08).
  - **Seed data out of the migrations (S-25)** stays on the go-live checklist: do it before launch (step 3 below), not now.
- **One operator or several** on one deployment, and who owns the public property slug (R2-02). `GET /identity/organization` returns the first organization today.
- **A distinct `owner` role above `admin`?** (R2-10)
- **Refund amount cap per person:** today refund access is all or nothing, set by an admin (R2-01).
- **`late_payment` refunds** record the initiator as "system"; confirm the wording the accountant wants.
- **Employee audit row** when someone's two-factor secret cannot be read (today: a log line only).

### 2.2 Data, backups and operations

- **Retention periods** (`docs/15`): guests, holds, invites, sessions, webhooks, audit log. All are proposals; confirm with a lawyer and an accountant for the operator's country.
- **Who runs the weekly retention job**, and where its output goes.
- **Backup target and key custody**, **RPO and RTO** (proposal: 15 minutes with point-in-time recovery, or 24 hours with daily dumps; 4 hours to restore), host log retention, who answers guest privacy requests (`docs/15`).
- **Alert recipients and thresholds** for stuck or failed refunds, late payments, webhook failures and login floods (`docs/13` section 6, `docs/14`).

### 2.3 Product

- **Cancellations made before migration 048** still hold their coupon use (only new cancellations release it). If the owner wants the old ones released too, it is one statement run by the owner role (`UPDATE discount_redemptions SET released_at = now() FROM inventory_blocks b WHERE b.id = inventory_block_id AND b.status = 'cancelled' AND released_at IS NULL`); ask before running it.

- **Extras prices:** the two default extras ("Baby mattress / travel cot", "Extra pillows") are created at EUR 0, on request. Set real prices per property.
- **Percent change fee on a date change** includes extras (same base as a cancellation refund). Confirmed as is.
- **Who can mark a booking paid:** admins and employees with refund access. Confirmed as is.
- **Employees with refund access see money figures** in Reports. Confirmed as is.

## 3. Decided: not wanted

- **Login lockout** (locking an account after failed attempts): **not wanted**. The per-IP and per-email rate limits and two-step verification stay.

## 4. Known caveats

- The **QR code for two-step verification** was scanned with a real authenticator app by the owner and works.
- `npm run test:full` runs with no errors on the owner's machine (confirmed December 2026). Messages that look like errors in its output (a failed audit row, "db down" in the calendar sync) come from tests that break things on purpose; the noisiest are now silenced.
- **Real email** (Resend) has been tested only with mocks. Send one real invitation once the key and domain are set.
- **Encrypted backups** (the `age` and `gpg` paths in `scripts/backup-db.sh`) and `shellcheck` have not been exercised.
- The **guest checkout after Pay** and the cancel dialogs are tested at component level only.
- The middleware on the admin app only checks that the session cookie **exists**; the API decides whether it is valid.
- Browser autofill colours: the theme removes the saved-login tint (`packages/ui`), checked only through tests and one screenshot round. Report it if the blue returns.

## 5. Go-live checklist (taking real bookings)

Do these in order. Do not announce the site before every box is ticked.

1. **Money:** the real Stripe adapter (section 1.2) tested in Stripe test mode, then live keys, webhook secret set, a real small payment and a real refund made and checked in the Stripe dashboard.
2. **Guest emails:** booking confirmation, hold expiry and cancellation or refund emails (section 1.3). Resend domain verified.
3. **Production settings:** `NODE_ENV=production`, no mock payments, strong secrets in the host's secret store, the app running as `resort_app` only, migrations run by the owner role, two-step verification on every admin (a reset email never switches it off, so it is the protection against a stolen mailbox), `RESEND_API_KEY`, `MAIL_FROM` and `ADMIN_APP_URL` set so "Forgot your password?" can email people (`docs/12`), and the **demo data taken out of the migrations** (the sample properties, discounts and staff accounts of early migrations: decide what to keep, move the rest to a development-only seed, S-25).
4. **Backups and monitoring:** daily backups, one restore drill done, an uptime monitor with phone alerts, alerts for stuck refunds and failed webhooks (`docs/15`, `docs/14`).
5. **Legal pages:** terms and cancellation policy, privacy notice, company and VAT details (the cookie notice bar is built, `docs/05`; the privacy notice text is still the owner's), tourist tax if it applies, the model for guest data requests (`docs/05`, `docs/15`).
6. **Content:** real photos and descriptions for every stay, real prices and extras, house rules, check-in instructions, a phone or WhatsApp number guests can reach.
7. **Calendar:** if Airbnb stays on, the calendar sync (section 1.3a) set up for each stay with the real links and `CALENDAR_SECRET_KEY` and `API_PUBLIC_URL` set; otherwise every existing Airbnb or agency booking blocked by hand. Then a double-check of the next 12 months.
8. **Test run:** two real bookings made by friends (card and pay at hotel), one cancelled with refund, one date change, each followed through the admin, the reports and the guest emails.
9. **Security test:** a penetration test of everything except payments first (`docs/22`), fixes done, then the payments test with the chosen payment method. The full regression (accessibility by hand, the whole workflow) runs together with that test, once the hardening is finished.
10. **Find guests:** the website domain, Google Business Profile, Instagram, an email to past guests who agreed to hear from the property, and a "book direct and save" discount.
11. **First weeks:** watch the audit log, refunds queue and unpaid-at-hotel report every day.

