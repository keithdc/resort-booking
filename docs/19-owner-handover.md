# Owner handover: what is not built yet and what we need from you

Plain words, for the owner. Everything here is either **not built yet** (waiting for the payment method) or **a decision only the owner can make**. Technical detail lives in the doc named in brackets. When an item is done or decided, delete it here and move the answer to the doc that describes the feature. The full engineering list is `docs/17-pending-work.md`.

**Plan:** the owner can try the app as a password-protected demo with the mock payment (no real money, fake data) while the payment method is decided. Production is planned for **June 2027**; real payments, guest emails and the rest of section A are set up before then. How to publish the demo: `docs/20-staging-deploy.md`.

## A. Not built yet (blocks real bookings)

These are **paused on purpose** until the owner knows which payment method the client will use. Until they are built the app can be shown as a demo, but it must not take real money or real guests.

| # | What | Why it blocks going live | Doc |
| --- | --- | --- | --- |
| A1 | **Real card payments (Stripe).** Today a mock provider stands in. The real adapter must send idempotency keys, treat timeouts as "outcome unknown" (never as failed), verify webhook signatures, and be tested in Stripe test mode before any live key. | No real money can move without it. | `docs/05`, `docs/14`, `docs/17` 1.2 |
| A2 | **Guest emails.** Booking confirmation, hold-expiry and cancellation/refund emails. Only staff emails exist (invitation, access reset, forgot password). | A guest gets no proof of booking. | `docs/12`, `docs/17` 1.3 |
| A3 | **Card payment link for bookings made by staff.** The "Credit card" option in the New booking dialog is greyed out. Staff create the booking, the guest pays through a secure link. Needs a longer hold (for example 24 hours) and a new status "Waiting for card payment". | Optional. Staff can use "paid at the hotel" meanwhile. | `docs/17` 1.1 |

## B. Decisions we need from the owner

### B1. Money and payments

- **Which payment method will the client use?** This unlocks A1 to A3.
- **Refund limits per person:** today refund access is all or nothing, set by an admin. Do you want an amount cap?
- **Wording for `late_payment` refunds** (recorded as made by "system"): what does the accountant want to see?

### B2. Data, backups and legal (confirm with a lawyer and an accountant for the operator's country)

- **Retention periods** for guests, holds, invitations, sessions, webhooks and the audit log. All are proposals today (`docs/15`).
- **Who runs the weekly retention job**, and where its result and failure alerts go.
- **Backups:** where they are stored (a different account and EU region), who holds the encryption key and its deputy, and how much loss is acceptable (proposal: 15 minutes with point-in-time recovery, or 24 hours with daily dumps; back in service within 4 hours).
- **Backups and erasure:** accept "backups expire on schedule (about 12 months at most) and every restore is followed by re-applying erasures", or shorten the monthly tier.
- **Who answers guest privacy requests** (access, correction, erasure).
- **Legal pages:** terms and cancellation policy, privacy notice, cookie notice, company and VAT details, tourist tax if it applies.

### B3. Access and roles

- **One operator or several** on one deployment, and who owns the public property address (slug). Today the first organization is returned.
- **A separate `owner` role above `admin`?**
- **Who gets alerts** for stuck or failed refunds, late payments, webhook failures and sign-in floods, and at what thresholds.

### B4. Content and product

- **Real photos and descriptions** for every stay, real prices, house rules, check-in instructions, and a phone or WhatsApp number guests can reach.
- **Extras prices:** the two default extras ("Baby mattress / travel cot", "Extra pillows") are created at EUR 0, on request. Set real prices per property.
- **Cancellations made before migration 048** still hold their coupon use. Release them too? (One statement, run only after the owner says yes.)
- **Domain name** and the production `SITE_URL` (needed for Google, sitemap and canonical links).

### B5. Calendar sync with Airbnb (iCal)

- The sync is built. The owner provides the **real Airbnb calendar link** (and Booking.com's if it offers one) for each stay so it can be tried once with real data.
- Confirm that a double booking inside the "other site reads our link hours later" window is acceptable, or that busy dates are blocked by hand. If not, the next step is a paid channel manager (`docs/17` 1.3a).

## C. Checklist before real bookings

1. Payments built and tested in Stripe test mode, then live keys (A1).
2. Guest emails built, sending domain verified (A2).
3. Production settings, secrets in the host's secret store, demo data removed from the migrations, two-step verification on every admin.
4. Daily backups, one restore drill done, an uptime check with an alert.
5. Legal pages and real content in place (B2, B4).
6. Two real test bookings by friends, one cancel with refund, one date change.
7. An outside security test, with fixes.
