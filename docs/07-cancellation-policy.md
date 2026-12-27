# Cancellation, refunds, and rebooking

There is **no EU-wide legal table** that says “3 days = 75% refund.” Those percentages are a **commercial policy** we choose, disclose, and encode. A lawyer in the operator’s country should still sign off before go-live.

## What EU law actually requires

| Topic | Rule | Source |
| --- | --- | --- |
| 14-day cooling-off | **Does not apply** to dated hotel / holiday-home bookings. Guests cannot cancel “for any reason” like an online T-shirt. | Consumer Rights Directive 2011/83/EU **Article 16(l)**; France **Code de la consommation L221-28 12°**; [Your Europe — returns](https://europa.eu/youreurope/citizens/consumers/shopping/returns/index_en.htm) |
| Tell them before pay | Checkout must state clearly that **the 14-day withdrawal right does not apply**, plus the cancellation ladder. | Same directive (pre-contract information) |
| Unfair terms | A hidden or extreme fee (e.g. keep 100% when they cancel a month ahead) can be challenged. A **published, stepped** fee that rises as check-in nears is normal. | Unfair terms / ECC hotel guidance |
| Package holidays | If we sold flight+hotel as one package, Package Travel Directive 2015/2302 would apply (including full refund for extraordinary circumstances). **We sell lodging only** — that directive does not set our guest ladder. | Do not bundle transport into the same checkout in v1 |
| Operator cancels | Guest gets **100% of what they paid**. Do not keep a penalty when we cannot host. | ECC / national consumer practice; France extra rules if the prepayment was *arrhes* |
| Force majeure | Often full refund even if the ladder would keep money. Staff override; not a fully automatic legal engine in v1. | National civil law (e.g. France Code civil 1218) |

[ECC — hotel cancellation](https://www.eccnet.eu/consumer-rights/what-are-my-consumer-rights/travel-and-passenger-rights/accommodation/hotels): compensation is usually a **percentage that increases toward arrival**, up to 100% at short notice. That is industry practice, not a mandated 75/25 split.

Treat prepaid amounts as payment for the booking (not French *arrhes*). If we called them *arrhes* and **we** cancelled, France can require **double** repayment. Product copy: “payment of the booking,” never “arrhes,” unless a lawyer says otherwise.

## Admin-configured ladder (source of truth)

**The system never owns the percentages.** Staff set the rules in admin; code only **looks up** the matching tier and **calculates** `refund = round(paidAmount * refundPercent / 100)`.

- Config lives on the **property** (each property can differ).
- Each row is: **minimum days before check-in** + **refund percent (0–100)**.
- Staff can add, edit, reorder, or remove rows (must keep at least one catch-all, usually `0 days → 0%`).
- A **new** property starts with exactly **one catch-all row: 0 days before check-in, 0% refund** ("No refund when cancelling"), created in the same transaction as the property (`DEFAULT_CANCELLATION_TIERS`, `PropertyRepository.createProperty`). The owner adds the real tiers on purpose (the refund tab shows a hint while only that row exists). Existing properties keep whatever they have saved; saving or updating a property never re-seeds it. **Do not** bake 75 or 25 into frontend or service `if` statements.
- When a guest **books**, copy the current ladder **and** rebooking flags onto the reservation (`policy_snapshot`). Cancel and rebook use **that snapshot**, not today’s admin edits.
- Checkout, stay page, and emails **render the snapshot or live property policy** from the API — never hardcoded copy.

Cutoff: **full days before check-in 00:00 in the property timezone**. Pick the tier with the greatest `minDaysBeforeCheckIn` that is still `<=` days remaining (or equivalent: sort tiers descending by days, first match).

### Example ladder (an illustration, not a default, not law, not hardcoded logic)

This used to be the seed of every new property. It is no longer applied to anything; it only shows what a typical ladder looks like.

| Guest cancels | Refund % (example only) |
| --- | --- |
| 7 days or more | 100 |
| 3 days or more | 75 |
| 1 day or more | 25 |
| 0 days / no-show | 0 |

Validation in admin: percents 0–100 integers; `minDaysBeforeCheckIn` unique per property; warn if a farther-out tier refunds **less** than a closer one (usually a mistake). Cannot publish a property with zero tiers.

On-request extras that were never approved or never paid are not refunded. Stripe/wallet **processing fees** are often not returned by Stripe; refund of **captured amount** minus PSP keep, unless staff top up. Show that in terms.

Bank-transfer bookings: same percent from config; payout by bank after the original transfer was verified.

## Checkout and emails (mandatory)

- Before Pay: the ladder, whether the booking is **rebookable**, any **rebook fee**, and “You have **no** 14-day right of withdrawal because this is a booking for specific dates.”
- Guest must tick that they have read it (record timestamp).
- Confirmation email repeats the ladder and rebook rule.
- Cancel in the guest portal: show the **exact refund amount** before they confirm.
- If not rebookable: no “Change dates” action — copy explains they must **cancel and book again** (refund ladder applies).

### Guest display (built)

- **Public endpoint:** `GET /properties/:slug/cancellation-policy` returns only what a guest may read: the refund ladder (highest days first), `rebookable`, and the rebook fee. No internal ids, no staff data. Unpublished or unknown properties are a 404.
- **Where guests see it:** a compact, scannable "Cancellation and changes" section on the **property page** (after the stays list, before location and map) and the **stay page**, before they book. It has a one-line headline from the ladder ("Full refund until 7 days before check-in"), then the refund steps as an ordered list, earliest first (7 or more days before: Full refund; 3 to 6 days before: 75% refund; ...; Less than 1 day, or no-show: No refund), each with its percent in text as well as colour. **When a check-in date is known** the days become dates ("Full refund until 3 Dec 2026", each step with its window, deadlines at 00:00 property local time): on the property page from the searched dates, on the stay page from the checkout's current quote (shared through the stay quote context; no quote means the generic steps). The rest is in a collapsed **Full cancellation terms** fold (still in the page; it opens when a guest follows the checkout's "cancellation terms" link): how days are counted, whether dates can be changed and the fee ("Dates cannot be changed after booking. You can cancel (the refund above applies) and book again."), that the property refunds 100% if it cancels, and that the 14-day withdrawal right does not apply to a booking for specific dates. The percentages and fees are always the API's; the page only words them and does date arithmetic for display.
- **Owner-editable full terms (built, migration `050`):** each property can store its own "Full cancellation terms" text (`property_rebook_settings.terms_text`, plain text, max 1,500 characters, set on the admin Refunds page). Empty means the standard wording above. When set, it replaces the three standard sentences; the sentence about changing dates is still generated from the rebooking settings so it cannot disagree with them. Blank lines start new paragraphs. The text is display only: refunds always come from the ladder, never from this text. The admin form warns (advisory, not blocking) if the text does not mention the 14-day withdrawal right. The standard wording lives in two places that must be kept in step: `cancellation-policy.tsx` (web) and `STANDARD_TERMS` in `property-refunds-form.tsx` (admin). The withdrawal wording needs a lawyer's review.
- **If the policy cannot load,** the page still renders and tells guests to contact the property before booking. If a property has no ladder yet, it says so instead of inventing one.
- **Checkout tick-box (built):** before the dates can be held, the guest must tick "I have read the cancellation terms and understand that I have no 14-day right of withdrawal for a booking on specific dates"; "cancellation terms" links to the terms on the page. The box starts unticked, the Hold button stays off until it is ticked, and it cannot be unticked while the dates are held. The API refuses a hold without it (`400`, `termsAccepted` must be a real boolean `true`; text such as "yes" or "false" is **not** accepted; the app converts no types, see `docs/02-coding-standards.md`), and a second check in the service (`TERMS_NOT_ACCEPTED`) stops any other caller skipping it. The **server clock** records when it was accepted in `inventory_blocks.terms_accepted_at`, next to the `policy_snapshot` the guest agreed to, and the value carries over when the hold becomes a confirmed booking. Holds made before this existed, and stays staff created, have it empty.
- **Not built yet:** the policy repeated in the confirmation email. The wording is product copy that still needs a local lawyer's review before go-live.

### Guest cancellation (built)

A guest can look up and cancel their own booking without an account. The **booking reference plus the email it was made with** is the key.

**Endpoints** (public, `apps/api/src/modules/bookings`):

| Call | Returns |
| --- | --- |
| `POST /bookings/lookup` `{ reference, email }` | the `GuestBooking`: dates, stay, status, `canCancel`, and the refund cancelling now would give (`refundQuote`), or the refund already issued (`refund`) |
| `POST /bookings/cancel` `{ reference, email }` | the same `GuestBooking`, now `status: "cancelled"` with `refund` filled |

- **Reference:** `BK-` plus the first 10 hex characters of the booking id (for example `BK-5185EFFCF7`). The API accepts it in any case, with or without the `BK-`/dash, with spaces. The lookup uses an id **range** so the primary-key index does the work. If the reference matches more than one booking for that email, it is treated as not found.
- **Privacy:** a wrong reference, a wrong email, an unreadable reference, and an ambiguous reference all return the **same** `404 BOOKING_NOT_FOUND` ("We could not find a booking with that reference and email."), so nobody can tell which half was right. The response never includes phone, email, staff notes, or internal ids beyond the booking id.
- **Rate limit:** 10 lookups or cancels per minute per IP (shared budget), then `429 LOOKUP_RATE_LIMITED`. If Redis is down the same limit is counted in the API's own memory (per server), and the reference and email are still checked.

**The policy is saved with the booking.** When a guest holds dates, the property's current ladder and rebook settings are copied onto the hold (`policy_snapshot`) and travel with it when it becomes a booking. Lookup and cancel always use THAT copy, never today's admin edits. Bookings made before this existed have no copy and use the property's current policy.

**Refund math** (`bookings.rules.ts`, pure and tested):

1. `days` = whole days from today to check-in, with "today" taken in the **property's timezone**. Cancelling is allowed up to and including the check-in date (0 days). After that: `canCancel: false` with "This booking has already started. Please contact the property." and `POST /bookings/cancel` answers `409 CANCELLATION_NOT_ALLOWED`.
2. Pick the tier with the greatest `minDaysBeforeCheckIn` that is at or below `days`. No tier reaching that far (or no ladder) means 0%.
3. `refund = round(paid × percent / 100)`, never more than paid and never negative.
4. `paid` is the succeeded payment for the booking, else the booking total.

**Cancel flow** (one transaction, then the provider):

1. Lock the booking row (`FOR UPDATE`), re-check it is still confirmed, set `status = cancelled` and `cancelled_at`. The dates are free again at once (the no-overlap constraint only covers active and confirmed rows).
2. In the same transaction insert the refund (`refunds`, unique per booking) as `pending`.
3. After the commit, ask the payment provider to refund. Success sets the refund to `succeeded` with the provider's reference.
4. **If the provider fails, the booking stays cancelled** and the refund is marked `failed` with the reason (and logged). The response shows `refund.status: "failed"` honestly. Staff retry it; the guest is never left with a half-cancelled booking.
5. A 0% refund is recorded as `succeeded` with amount 0 and the provider is never called.
6. If there is no online payment on record (or it was taken with a different provider than the active one) the refund is recorded as `pending` with provider `manual`: the operator must pay it back outside the app. `refund.simulated` is false for these because someone has real work to do.

**Idempotent:** cancelling an already-cancelled booking returns the same cancelled booking and creates no second refund. Two cancels at the same moment cannot both refund: the second waits on the row lock, sees it cancelled, and returns it.

**Discounts:** cancelling does **not** give a discount use back (`discount_redemptions` is left as is).

**Tables:** `inventory_blocks.policy_snapshot` and `.cancelled_at`; `refunds` (provider, provider reference, amount, percent, status, failure reason, who initiated it).

### Changing dates (built)

API only so far (the guest screen is separate). All three routes take the guest's `reference` + `email`, answer an unknown pair with the same 404 `BOOKING_NOT_FOUND` as lookup, and share the per-IP limit of 10 attempts per minute (429 `LOOKUP_RATE_LIMITED`) with lookup and cancel.

| Route | Returns | Mutates |
| --- | --- | --- |
| `POST /bookings/rebook/availability` | `HouseAvailability` for the booking's stay, **excluding the booking's own nights** (so shifting by a day is possible) | no |
| `POST /bookings/rebook/quote` (+ `newCheckIn`, `newCheckOut`) | `RebookQuote`: new total, fee, paid, `balanceCents`, `payCents`, `refundCents`, `available`, `problem` | no |
| `POST /bookings/rebook` (+ the same dates) | `RebookResult`: `outcome` `changed` (applied now) or `payment_required` (a balance payment is open) | yes |

`GuestBooking` (lookup and cancel) now also carries `canChangeDates`, `changeDatesBlockedReason` and `replacedByReference`.

**Rules**
- Allowed only if the booking's **saved policy snapshot** says `rebookable` (a later admin switch does not change an existing booking; bookings with no snapshot use the property's current policy). Not after check-in has started (`BOOKING_ALREADY_STARTED`), not on a cancelled booking (`BOOKING_CANCELLED`), same dates are `NO_CHANGE`.
- Fee: none, fixed, or percent of the amount **paid**. `balance = newTotal + fee − paid`. Positive: the guest pays it (`payCents`). Negative: refunded (`refundCents`). Zero: nothing moves. Same total on other dates with a fixed fee of 20 € gives a fee-only payment of 2000.
- Examples (stay at 140 €/night, fixed fee 20 €, paid 420 €): longer to 700 € gives `payCents` 30000; shorter to 140 € gives `refundCents` 26000.
- A quote for dates that are taken, or equal to the current ones, is **200** with `available: false` and a `problem`, with the numbers still filled. Invalid or past dates are 400 (`INVALID_DATES`, `PAST_CHECK_IN`). `rebook` on taken dates is 409 `DATES_UNAVAILABLE`.
- Invariant: after a change the new booking holds exactly `newTotal + fee` (`inventory_blocks.paid_cents`).

**How the swap works (two rows)**: in ONE transaction the old booking becomes `cancelled` first and a new `confirmed` reservation is inserted with `rebook_of_id` pointing at it (so overlapping own dates do not clash; the exclusion constraint violation becomes 409 `DATES_UNAVAILABLE`). The new booking gets a **new reference**, copies the policy snapshot and `terms_accepted_at`, and takes over the extras, succeeded payments and discount redemptions. A `booking_changes` row audits it. The old booking then shows `cancelled`, `replacedByReference`, `canChangeDates: false`, and **no** cancellation refund.

**Pay path**: `rebook` opens a payment with `purpose = rebook` and a stored payload (the agreed change). It is idempotent: repeating the call returns the same open payment, and a different change supersedes the old one. The guest's booking is unchanged until the payment settles (`POST /payments/:id/mock/complete`, which returns `rebookedBooking`). If the dates were taken meanwhile, settlement answers 409 `DATES_UNAVAILABLE`, the payment is cancelled and nothing changes. A declined payment leaves the booking as it was.

**Refund path**: applied immediately; the difference is refunded **after commit** through the same refund machinery as cancellation (kind `rebook_difference`; a pending manual refund if the provider cannot be used).

**Deliberate deviation (no hold)**: the new dates are NOT held while the guest pays the balance, unlike checkout. They are re-checked at settlement. A hold would need the guest's own dates and the new ones locked together; the fail-safe is a cancelled payment.

**Later cancellation** of the changed booking refunds from its new `paid_cents` (fee included) under the original saved policy, spread across all its payments, newest first.

**Not built yet (changing dates):** switching to another stay, re-quoting extras, a bank-transfer balance, emails, and a real-provider refund on the taken-dates path.

**Not built yet (other):** confirmation emails, and real provider refunds (the Stripe refund call goes behind the same `PaymentProvider.refund` method).

### Staff actions (built)

Staff can cancel or move a guest's booking and work the refunds queue. Every route is under `StaffGuard` (`x-staff-token`), answers `{ status: "ok", data }`, and only sees bookings and refunds of the staff member's own organization (anything else is a plain 404). A malformed id in the URL is `400 INVALID_ID`.

**Cancel.** `GET /staff/reservations/:id/cancel-preview` returns `StaffCancelPreview`: `canCancel` is true for any CONFIRMED booking, even after the stay began (the guest cannot cancel then, staff can). It is false, with a readable `blockedReason`, for a cancelled booking or a hold. `policyRefund` is what the policy saved with the booking would refund now (null when it has no ladder; 0% after check-in, because no tier applies).
`POST /staff/reservations/:id/cancel` takes `{ reason, refundCents, note }`:

| reason | refund |
| --- | --- |
| `guest_request` | per the booking's saved policy |
| `property_cancelled` | 100% of what was paid |
| `goodwill` | exactly `refundCents`, an integer from 0 to what was paid, else `400 INVALID_REFUND_AMOUNT` |

`note` is required (3 to 500 characters after trimming). It runs through the same shared core as the guest cancel (`BookingsService.cancelRow`): one transaction (lock, cancel, record the refund as pending), then the provider is asked after COMMIT. A failed provider call leaves the booking cancelled and the refund `failed`. Who, why and the note are kept on the booking (`cancelled_by_staff_id`, `cancel_reason`, `cancel_note`) and on the refund (`reason_code`, `created_by_staff_id`). A booking that is already cancelled is `409 BOOKING_CANCELLED` and never refunds a second time (also true when two people cancel at the same moment).

**Staff cancellations (who may do what).** Money access is a per-person permission, not only a role. **Money access** = an `admin` (always) or an `employee` an admin gave **"Can handle refunds and money actions"** (`staff_users.can_manage_refunds`, `canManageRefunds` on `GET /staff/me`; migration 031; read from the database on every request, so a grant or removal applies from the next call). With money access a person may use every reason above and override the ladder: any refund amount, `property_cancelled`, `goodwill`, `waiveFee`, `balanceSettledOutside`, retry a failed refund and mark a hand refund as paid, and cancel or change a booking on its check-in day under the same rules an admin has. **Without it (an employee by default) staff are policy only:** they can cancel or move a guest's dates only with reason `guest_request` (the refund is always the ladder in the booking's saved `policy_snapshot`, never a custom amount), with the normal rebook fee (no `waiveFee`) and no `balanceSettledOutside`; anything else is `403 FORBIDDEN_ROLE`, and refund retry / mark-paid are refused at the route (`@RequireMoneyAccess`). **Same-day rule (check-in today or already past in the property's timezone, whole days remaining <= 0, counted exactly like the ladder, `isCheckInTodayOrPast`):** a person without money access CAN still cancel, but the refund is forced to **zero** (percent 0, amount 0, the refund's text says "Staff cancelled on the check-in day without refund access: no refund"); the cancel preview shows `canCancel: true`, refund 0 and the note "Check-in is today: no refund applies. An admin or someone with refund access can decide otherwise.", and the dialog's confirm button reads "Cancel with no refund". **Changing dates on such a booking stays blocked** for them (`403 SAME_DAY_ADMIN_ONLY`, "Check-in is today (or has passed). An admin has to cancel or change this booking."), because it is a money difference; the quote is blocked too. Admins and permission holders get the normal ladder result (0% after check-in unless they choose `property_cancelled` or `goodwill`) and custom amounts. Guests on the public site are unaffected: the ladder decides for them. **Audit:** every one of these actions writes an audit row with the actor (id, plus name and role in the metadata, and whether the access came from the permission), the booking reference, the refund amount, percent, reason and status, and never a note, email or bank detail: `booking.cancelled_by_staff`, `booking.dates_changed_by_staff` (also the new reference, `waiveFee`, `balanceSettledOutside`), `refund.retried`, `refund.marked_paid`; granting or removing the permission is `team.refund_access_granted` / `team.refund_access_removed` (who changed whose access). The admin app mirrors this: `useCanManageRefunds` drives the Refunds page actions, the cancel dialog's reasons, the change-dates checkboxes and the stay detail buttons (a browser-day hint, the API is authoritative). Who can grant it: admins only, in Team (invite dialog checkbox for employees, or "Give refund access" / "Remove refund access" on a member row, each with a confirm that says what changes). It cannot be set on an admin (admins always have it), nor on yourself, and becoming an admin clears the stored flag so a later demotion never brings an old grant back.

**Change dates.** `POST /staff/reservations/:id/change-dates/quote` (`{ newCheckIn, newCheckOut, waiveFee }`) returns the same `RebookQuote` as the guest flow. It ignores the policy's `rebookable` switch, but a stay that already started is `409 BOOKING_ALREADY_STARTED`. `waiveFee` makes the fee 0.
`POST /staff/reservations/:id/change-dates` adds `note` (required) and `balanceSettledOutside`. Same atomic swap as the guest: the old booking is cancelled (reason `dates_changed`), a NEW linked booking is created, and `booking_changes` records `initiated_by = staff`, the staff member and the note.
- Cheaper (balance 0 or less): the difference is refunded, recorded against the NEW booking as a `rebook_difference` refund.
- Dearer: without `balanceSettledOutside: true` it is `409 BALANCE_REQUIRED` ("The guest owes X more. Confirm the guest has paid it, or choose different dates."). With it, the difference is recorded as a succeeded payment with provider `manual` and purpose `rebook`, then moves to the new booking with the other payments.
- Taken dates: `409 DATES_UNAVAILABLE`. Same dates: `409 NO_CHANGE`.

**Refunds queue.**
- `GET /staff/refunds?status=&propertyId=`: `status` is `pending`, `failed`, `succeeded`, `all`, or by default `needs_attention` (pending plus failed). Newest first, in ONE joined query.
- `POST /staff/refunds/:id/retry`: only for a failed refund, or an online refund pending whose processing lease is stale (nobody has held it for `REFUND_LEASE_SECONDS`, default 150: a crash, a deploy or a lost provider answer; docs/14). A refund staff must send by hand (provider `manual`, pending), one already paid, or one with a live lease (a provider call may still be in flight) is `409 REFUND_NOT_RETRYABLE`. The refund is claimed with one conditional update first (it sets the lease), so a double click sends it once (the second click gets the same 409). The provider call carries the refund's idempotency key, so a retry after a lost answer cannot pay twice. `mark-paid` is refused (`409 REFUND_BEING_PROCESSED`) while the lease is live. If the booking's online payments can no longer cover it, it goes back to `failed` with the same 409.
- `POST /staff/refunds/:id/mark-paid` (`{ note }`, required): for pending or failed refunds sets `succeeded`, provider `manual`, the note, who resolved it and when. An already paid refund is `409 REFUND_ALREADY_SETTLED`.

**Staff reads.** `StaffReservation` now carries `reference`, `paidCents`, `termsAcceptedAt`, `cancellation` (who, why, note, when), `replacedByReference`, `rebookOfReference`, `refunds[]` and `changes[]` (a change shows on both the old and the new booking). The day lists load refunds and changes with ONE query each for the whole list (3 statements in total however many bookings, tested); the aggregate-only range lists (used for counts) leave `refunds` and `changes` empty on purpose.

Migration `022_staff_actions.sql` adds the columns above.

## Operator / staff

- If **we** cancel: refund **100%**, stay released, email the guest. Target: refund initiated within **14 days**.
- Staff may issue a full refund (force majeure, goodwill). Who and why are logged: see "Staff actions (built)".
- Do not invent a second silent policy in code.

## Rebooking (change dates)

Also **admin config**, not hardcoded. Per property:

| Field | Meaning |
| --- | --- |
| `rebookable` | `true`: guest can change dates on the same stay (if free). `false`: no modify flow — they **cancel** (refund %) and **book again**. |
| `rebookFeeType` | `none` \| `fixed` \| `percent` |
| `rebookFeeValue` | Euros (fixed) or 0–100 (percent of the **original** booking paid). Ignored when type is `none`. |

Seed: `rebookable = false`, `rebookFeeType = none` (safest: cancel and book again until staff turn it on).

### If `rebookable` is false

- Guest portal: Cancel only.
- Do not run a modify API. Staff can still change a reservation in admin (ops override), logged.

### If `rebookable` is true

1. Guest picks new check-in / check-out on the **same stay**.
2. API checks availability (no overlap with others). As built there is no hold on the new dates while they pay a balance; see "Changing dates (built)".
3. Quote:
   - `newStayTotal` for the new nights (current rate periods and discounts, priced per night; see `docs/04-product-domain.md`, Pricing by date range and Discounts). Refunds always use the amount actually paid, after any discount.
   - `fee` from snapshot: `0`, or `rebookFeeValue`, or `round(originalPaid * rebookFeeValue / 100)`.
   - If `newStayTotal + fee > alreadyPaid`: guest pays the **difference** (card/wallet; bank transfer uses the pending-payment path).
   - If `newStayTotal + fee < alreadyPaid`: refund the **difference** (same channel rules as cancel refunds).
   - If equal except fee: charge the fee only.
4. Instant extras: keep if they still apply; drop ones that were date-specific and re-quote.
5. Old dates released and new dates occupied in **one transaction**. Fail if the new window is taken.
6. Cannot rebook after check-in has started. Cannot switch **stay** in v1 (that is cancel + new booking).

Fee and `rebookable` on the snapshot cannot be changed for that reservation by later admin edits.

## Data model

Property:

- `cancellation_policy_tiers`: `{ minDaysBeforeCheckIn: number, refundPercent: number }[]`
- `rebookable: boolean`
- `rebookFeeType: "none" | "fixed" | "percent"`
- `rebookFeeValue: number`
- `termsText: string` (display only, max 1,500 characters; empty = standard wording)

Reservation: `policy_snapshot` JSON with tiers + rebook fields at booking time.

API:

- `calculateRefund(paidAmount, checkInDate, now, tiers)`
- `calculateRebookQuote(reservation, newDates, snapshot)` — returns pay/refund/fee; **404-style reject** if `rebookable === false`

Frontends never hardcode rebookable or fee amounts.

## Bookings nobody has paid yet (pay at hotel)

A booking staff made for a guest who pays at the property (`docs/04-product-domain.md`) has `paid_cents = 0` until a person marks it paid, and the refund is worked out from what was **paid**, not from the total. So cancelling a pending booking always refunds **0** (a zero refund row, status `succeeded`, "no refund under the policy"), whoever cancels and whichever reason they pick, and a refund amount above 0 is refused. After it is marked paid, the booking behaves like any other: the saved policy applies, and because no online payment backs it the refund is a **manual** one. Changing dates is refused while payment is pending (`PAYMENT_PENDING`), for guests and for staff.

**Extras and refunds.** A booking's `total_cents` includes its instant (priced) extras, so once the booking is paid the policy refund is worked out on the whole paid amount, extras included; a pending booking still refunds 0. A booking with extras **can** have its dates changed: the extras are copied to the new booking with their saved name, quantity, price and status (never re-priced), and the new total is the new stay plus those same lines (`newTotalCents` in the quote; `extras` and `extrasCents` show them). What was paid already counts the extras, so only the stay's difference moves: new total + fee - paid is the amount to pay (positive), to refund (negative) or nothing (zero), exactly as for a booking without extras. The saved price of the new booking keeps the stay's own figures and `extrasCents` on top. Worked example: a booking paid 960,00 € (stay 900,00 €, two breakfasts 60,00 €), fee 20,00 €. New dates cost 600,00 €: new total 660,00 €, 960 - (660 + 20) = 280,00 € back. New dates cost 1 200,00 €: new total 1 260,00 €, the guest pays 320,00 € more. New dates cost 900,00 € and no fee: nothing moves.

## Bookings made on another site (Airbnb, Booking.com, another website)

Added with the booking source (docs/04, docs/13 section 12). Such a booking was paid and is refunded **on that site**, not through this app. So here:

- **Staff cancel:** allowed (it frees the dates). Whatever reason is chosen (guest asked, we cancel, goodwill) and whoever cancels (admin, employee, with or without refund access), the refund is **0**, **no refund row is created**, and the cancel dialog says "Refunds for it are handled on that website". The audit row says no refund was issued.
- **Guest `/manage`:** cancelling and changing dates are not offered, with the plain sentence "This booking was made on another website, so it is cancelled or changed there. Refunds are handled on that website." The API refuses a cancel with 409 `BOOKED_ON_CHANNEL`. The site is never named.
- **Change dates (staff and guest):** refused with 409 `BOOKED_ON_CHANNEL`: change it on that site, then cancel it here and add it again.
- **Reports:** a cancelled channel booking is counted as a cancellation; its paid and refunded money is 0 in the cancellations report.
