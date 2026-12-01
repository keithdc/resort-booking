# Manual test guide for the hardening work

Run this after pulling the hardening commits. It takes about 45 minutes. Use **test data only** (test emails, a test booking). Each step says what to do and what you should see. If a step does not match, note the step number and the screenshot; that is enough to open a hotfix.

Ports used by the dev setup: web `3000`, admin `3001`, API `3002`.

## 0. Prepare

1. Stop the API, admin and web.
2. Admin env: in `apps/admin/.env` rename `NEXT_PUBLIC_API_URL` to `API_URL` (same value, `http://localhost:3002`). The old name still works as a fallback, but the API address should not be in the browser bundle.
3. Start everything with `npm run dev:api`, `npm run dev:admin` and `npm run dev:web` (use `npm run dev`, not a bare `next dev`).
4. In the API terminal, look for the migration lines. **Expected:** pending migrations up to `040` are applied once, then nothing on the next restart. No error lines.
5. Sign in as the dev owner (`STAFF_OWNER_EMAIL` / `STAFF_OWNER_PASSWORD` from `apps/api/.env`).

## 1. Startup safety (optional, 2 minutes)

1. Stop the API. In a terminal run `cd apps/api && node dist/main.js` **without** `NODE_ENV`.
2. **Expected:** it refuses to start and lists what is missing. Nothing listens on 3002.
3. Start it again with `npm run dev:api`. **Expected:** it starts normally.

## 2. Session and token storage

1. Sign in. Open the browser dev tools, Application tab.
2. **Expected:** Local Storage has only `staff_last_active`, no token. Cookies show `staff_token` with **HttpOnly** ticked. `document.cookie` in the console does not show it.
3. Network tab: open the Calendar. **Expected:** data requests go to `localhost:3001/api/proxy/staff/...`, none go to `:3002`.
4. Sign out. **Expected:** you land on the login page, the cookie is gone, and going back to `/team` sends you to login.

## 3. Signed-in devices

1. Sign in on a second browser (or a private window).
2. Account, "Signed-in devices". **Expected:** two cards, one marked "This device", with device names like "Chrome on macOS" and a last-active time.
3. Click "Sign out" on the other device, confirm. **Expected:** it disappears. Reloading the second browser sends it to login.
4. Sign in again there, then "Sign out all other devices". **Expected:** only this device remains.

## 4. Two-step verification with QR

1. Account, "Two-step verification", start setup. **Expected:** it asks for your password first. A wrong password is refused.
2. **Expected after the password:** a QR code, then "Can't scan? Enter this key" with a copy button, and a collapsed "Show setup link".
3. Scan the QR with Google Authenticator, Microsoft Authenticator or 1Password. **Expected:** the account appears with a changing 6-digit code.
4. Enter the code and confirm. **Expected:** recovery codes are shown once. Save them. A notice says other devices were signed out.
5. Sign out and sign in again. **Expected:** after the password a code step appears. The app's code works. A recovery code also works (once only).
6. Do not test five wrong codes unless you want to wait: five wrong codes block that sign-in for about 15 minutes.
7. Disable two-step verification (password plus a code). **Expected:** it turns off, other sessions are signed out.

## 5. Team, invitations and reset

1. Team, "Invite someone": a test email, a name, role **Employee**, leave "Can handle refunds and money actions" **unticked**.
2. **Expected:** a one-time link dialog with Copy. If email is not set up it says so. Copy the link.
3. Open the link in a private window. **Expected:** "Join <organization>", your email and role, and a password with a live rule checklist. The name the admin entered is shown (bold) with the email under it; there is no name field, and the name can be changed later in Account. Accept it. **Expected:** you are signed in as the employee with an "Employee" chip.
4. As the employee check: no Team, Audit log or Properties in the menu, Reports show no money figures (until an admin gives that employee refund access, see section 14, step 25), and opening `/team` shows "Only admins can open this page".
5. Back as admin, on the employee row choose **Reset access** and confirm. **Expected:** a one-time link. Open it in a private window. **Expected:** only **Password** and **Confirm password**, "Signing in as <email>", the heading "Reset your password" and the button "Set new password". No name field. After saving, the member's name on the Team page is unchanged.
6. Pending invitations: on an unused invitation click **New link** (or Copy new link). **Expected:** the old link stops working, the new one works.
7. Email (only when Resend is configured, see `docs/12-email.md`): tick "Email the link to them". **Expected:** a status like "Email sent to ..." and the link still shown.

## 6. Refund access and cancellations

Create a test booking first: on the guest site pick dates, pay with the mock payment, note the booking reference. Make a second one that **checks in today**.

1. As the employee **without** refund access: open the future booking, Cancel. **Expected:** only the "The guest is cancelling" option, the refund shown equals your property's "If they cancel" table for that date, and no custom amount. Confirm. **Expected:** cancelled, a refund created at the policy amount.
2. Open the booking that checks in **today**. **Expected:** Cancel is allowed but shows "Check-in is today: no refund applies" and the button reads "Cancel with no refund". "Change dates" is disabled with a message.
3. As admin, on the Team page choose **Give refund access** on the employee and confirm. **Expected:** the chip changes to "Refund access". The employee (reload) now sees the goodwill and custom-amount options and Retry or "Mark as refunded" on the Refunds page.
4. Remove the access again. **Expected:** the options disappear on reload.
5. Audit log (admin): **Expected:** entries for each action with who did it, their role, the booking reference and the refund amount, and no emails, notes or secrets.
6. As the employee, a booking in another property or organization is never visible (404).

## 7. New-property defaults

1. Properties, create a new property and save.
2. **Expected:** "If they cancel" has exactly one row, 0 days before check-in, 0% refund. Guest extras contain "Baby mattress / travel cot" and "Extra pillows" (on request, price 0). Set real prices.
3. **Expected:** existing properties are unchanged.

## 8. Refund statuses

1. Refunds page. **Expected:** the default "Needs attention" chip lists Pending and Failed. "Done" lists paid ones.
2. For a manual refund (no online payment), choose "Mark as refunded" with a note. **Expected:** it moves to Done and the audit log records who did it.

## 9. Payment safety

1. With `PAYMENT_PROVIDER=mock` and `ALLOW_MOCK_PAYMENTS=true` the mock payment works in development. Remove the second variable and restart. **Expected:** the API refuses to start.
2. Webhooks: `curl -i -X POST http://localhost:3002/payments/webhooks/mock -d '{}'`. **Expected:** `404` while no webhook secret is configured.

## 10. Database guardrails

Run these in a terminal. Each runs inside a transaction that is rolled back, so nothing changes.

```bash
docker exec -i resort-booking-postgres-1 psql -U resort -d resort_booking <<'SQL'
begin; delete from audit_log; rollback;
begin; update refunds set amount_cents = amount_cents + 1; rollback;
SQL
```

**Expected:** both statements fail with an error (the audit log is append-only and refund amounts cannot change), even though `resort` is the owner role.

Optional: switch the dev database to the least-privilege roles with `docs/11-database-access.md`, then run `npm run db:verify-roles -w @resort-booking/api`. **Expected:** all probes pass.

## 11. Privacy tools (dry run only)

1. The commands need the owner connection: set `MIGRATION_DATABASE_URL` to the same value as `DATABASE_URL` in development.
2. `npm run privacy:retention -w @resort-booking/api`. **Expected:** a dry run: step names with counts, "nothing changed". It only acts with `--apply`.
3. `npm run privacy:export-guest -w @resort-booking/api -- --email <a test guest email> --out /tmp/guest-export.json`. **Expected:** a file with mode 0600 and no terminal dump. Delete it afterwards.
4. Do **not** run `--apply` on real data until the retention periods are confirmed with a lawyer and accountant (`docs/15-data-retention-and-backups.md`).

## 12. Phone layout

1. Browser dev tools, device toolbar, 390 x 844.
2. **Admin:** the login background fills the screen. The calendar fits seven columns, tapping a day scrolls to its list. Team, Audit and Refunds are card lists. Dialogs are full screen. Icons look small and proportionate. There is no horizontal page scroll.
3. **Guest site:** the header has a menu button, search collapses to a one-line summary, the stay page has a sticky Reserve bar, the date picker is a full-screen dialog and the Pay button sticks to the bottom.

## 13. Public rate limits (optional)

Hammer a public read route: `for i in $(seq 1 320); do curl -s -o /dev/null -w "%{http_code}\n" localhost:3002/properties; done | sort | uniq -c`. **Expected:** mostly 200 and then some 429 once the per-minute limit is reached. Wait a minute to recover.

## 14. Bookings made by staff (pay at hotel)

Needs migrations `040`, `041` and `042` (restart the API first). Use a stay with future dates free. Test data only. Steps 1-14 are the pay-at-hotel basics, 15-18 who may mark paid and the unpaid-at-hotel report, 19-24 extras.

1. Calendar page, **New booking**. **Expected:** a dialog. If one property exists it is already chosen, and so is its stay when it has only one. Check-in starts on the day selected in the calendar.
2. Pick check-in, nights and guests. **Expected:** after a moment the price appears (nights by rate, any discount, total). A date in the past, or more guests than the stay sleeps, shows a sentence instead of a price.
3. **Expected:** the payment section has **Pay at hotel** selected, and **Credit card** greyed out with "Payment link: coming soon".
4. Enter a guest name and a valid email (phone and note are optional). **Expected:** the **Book it · pay at hotel** button turns on only when there is a price, a name and a valid email.
5. Book it. **Expected:** the calendar jumps to the check-in day and says "Booking BK-... created ... Payment is pending: pay at hotel". The day list shows the booking with a **Pay at hotel · Pending** chip.
6. Open the booking. **Expected:** the header chip, Payment says "Not paid yet: pay at hotel", Paid so far 0, "Booked by <your name> (staff)", and a green **Mark as paid** button.
7. Try the same dates again in **New booking**. **Expected:** the price area says those dates are not free and the book button stays off.
8. Open the booking, **Change dates**, pick other dates, **See price**. **Expected:** it is refused with "This booking has not been paid yet. Mark it as paid first, or cancel it and make a new booking."
9. On the guest site go to Manage booking, enter the reference and the guest email. **Expected:** it opens; cancelling would refund nothing; changing dates is not offered ("paid at the property ... contact the property").
10. Back in admin (as an admin) choose **Mark as paid**. **Expected:** a confirmation ("Use this once the guest has paid you at the hotel. It is recorded in the audit log with your name."). Confirm. **Expected:** the chip becomes **Paid at hotel**, Paid so far equals the total, and the button is gone. Reload: same.
11. Audit log (admin). **Expected:** `booking.created_by_staff` and `booking.marked_paid` with who did them, the reference and amounts, and no guest name, email, phone or note.
12. As an **employee** (no refund access), repeat steps 1-6. **Expected:** it all works (an employee can make a booking). A second booking: cancel it while pending. **Expected:** "Nothing has been paid for this booking yet ... nothing to refund", the booking is cancelled, and the Refunds page shows nothing to do.
13. Reports, Bookings tab. **Expected:** the booking reads "Pay at hotel · Pending" (or "Pay at hotel" once paid). More on this in steps 16-18.
14. Database check (rolled back, changes nothing): `docker exec -i resort-booking-postgres-1 psql -U resort -d resort_booking -c "begin; update inventory_blocks set payment_status = 'pending' where payment_status = 'paid' and payment_method = 'pay_at_hotel'; rollback;"` **Expected:** an error "a paid booking cannot go back to pending" (or 0 rows if you have none paid yet).

15. **Who may tick paid.** As the employee without refund access, open a pending booking. **Expected:** the **Mark as paid** button is greyed out and a note says "Ask an admin, or an admin can give you refund access on the Team page, to mark this booking as paid." (A direct API call returns 403.) As admin, Team, **Give refund access** to that employee, confirm (the text now mentions marking pay-at-hotel bookings as paid). **Expected:** after the employee reloads, the button works and the audit log row says it was done through refund access. The same employee now also sees the money figures in Reports (step 25). Remove the access again: the button greys out and the figures disappear again.
16. **Unpaid at hotel on the home page.** Make two pending bookings: one arriving within 7 days and one later. Reports page, "Needs your attention". **Expected:** an item **N unpaid at hotel** with "<amount> to collect · 1 arriving within 7 days" (the amount is for admins; as an employee without refund access you see only the count and the arrivals). Select it. **Expected:** the Bookings tab opens on the **Unpaid at hotel** filter, only the unpaid ones are listed, the soonest check-in first, with "Arrives in N days" next to the arrival within a week.
17. **To collect, not collected.** Same page. **Expected (admin):** under Revenue the small line says "Paid by guests ... · Refunded ... · To collect <amount>", the Bookings tab shows a yellow banner "N bookings are unpaid at the hotel in this period: <amount> still to collect" with **Show them**, and the Payments & offers tab adds "Of this, <amount> comes from pay-at-hotel bookings not marked as paid yet". Mark one booking as paid. **Expected:** after Refresh its amount moves out of To collect and into Paid by guests and Revenue, and the Unpaid count goes down by one. As an employee the amounts are not shown.
18. **CSV.** Download the CSV. **Expected:** the summary has "Unpaid at hotel (bookings in the period)" (and, for admins, "still to collect"); every booking row has "Payment method", "Payment status" (Paid, Pending, Awaiting payment) and "Paid on" (the day it was marked paid).
19. **Extras in the form.** New booking, choose a property that has guest extras (Properties, Guest extras tab: a priced one such as "Breakfast basket", and an on-request one such as the default "Extra pillows"). **Expected:** an **Extras** section lists exactly the property's published extras with the price or "On request · nothing charged now". An unpublished extra is not listed. Choose another property: its own list appears.
20. **Priced and requested extras.** Tick the priced extra and set 2. **Expected:** the price summary adds "Breakfast basket × 2" and the total grows by price x 2 (no discount on extras). Tick the on-request extra. **Expected:** it appears as "Extra pillows × 1 · on request" with "Not charged now" and the total does not change. Quantity stops at 20.
21. **Saved with the booking.** Save it. Open the booking. **Expected:** "Extras" lists both (the priced one with its amount, the request as "waiting for the property to confirm, nothing charged"), Total includes the priced extra, Paid so far is 0. Guest site, Manage booking: the "Extras" line shows the same. Audit log: `booking.created_by_staff` shows the number of extras and their names, nothing else.
22. **Price is a copy.** In Properties, Guest extras, change the price of the extra you booked (or delete it). Reopen the booking. **Expected:** the booking still shows the old name and price and the same total.
23. **Mark paid and cancel with extras.** Mark that booking as paid (admin). **Expected:** Paid so far equals the total including the extra. Cancel it. **Expected:** the refund is the policy percentage of that whole paid amount.
24. **Changing dates with extras.** Make a **paid** booking with a priced extra (today that is a staff-made pay-at-hotel booking with breakfast, then **Mark as paid**; the guest checkout does not save extras yet) and note its total. Choose **Change dates** (staff, on the booking card) or **Change dates** on the guest's Manage booking page. **Expected:** it is no longer refused. The price box lists the new nights, then a line **"Extras carried over: Breakfast × 2"** with the amount (a request or free extra shows "No charge"), then **New total** (new stay + the same extras), the change fee if any, **Already paid**, and one sentence. Try three date ranges:
    - a **cheaper** stay: the sentence says money comes back (staff: "The guest gets ... back"), and the amount is the old paid total minus the new total minus the fee;
    - a **dearer** stay: "You pay ... more" (staff: "The guest owes ... more"), only the difference, not the whole stay again;
    - a stay that costs the **same** as the old stay, with no fee: "Nothing more to pay and nothing to refund".
    Confirm one. **Expected:** the new booking (new reference) shows the same extras with the same names and prices and its total equals the **New total** you were shown. The old booking is cancelled and keeps its own extras. Change the price of that extra in Properties first if you like: the carried-over price does **not** change.
25. **Money figures in Reports for an employee with refund access.** As admin, Team, **Give refund access** to the employee (the dialog now says it also shows revenue and amounts in Reports). Employee reloads Reports. **Expected:** revenue, Paid by guests, To collect, refunds, the Payments tab and the CSV amounts are visible, like for an admin, and the grey note about money for admins is gone. Team, Audit log and Properties are still missing from the menu. Remove the access. **Expected:** after a reload the figures are hidden again and the note says "Ask an admin if you need the money figures."
26. **Audit log member filter.** As admin, Audit log. **Expected:** next to "What happened" there is a **Member** list: **Everyone** first, then every person on the Team page by name, including someone you have switched off ("(switched off)") and you ("(you)"). Pick the employee who made the bookings above. **Expected:** only the rows that person did (their bookings, marked paid, sign-ins); pick **Everyone** to see all again. Combine it with a date or a kind of action. **Expected:** both apply, "Load older entries" keeps the member filter, and "Clear filters" resets it. Pick a member who has done nothing. **Expected:** "Nothing matches these filters". (Database check, optional: `curl` with an admin session cookie to `/api/proxy/staff/audit?member=<an id from another workspace>` returns an empty list, never an error that names it.)

27. **Marked paid while someone cancels (race, optional).** Open the same unpaid pay-at-hotel booking in two browsers (an admin in each). In one, open Cancel and wait on the confirm button; in the other, Mark as paid. Now confirm the cancel. **Expected:** the cancel is refused with "This booking was just updated by someone else. Reload it and try again." and the booking stays confirmed and paid. (Before this check a cancel could record a refund of nothing for money already received.)
28. **Too large a booking.** In New booking choose an extra priced near its limit with quantity 20 on a long stay (or lower your test extra's price to €60,000 and tick 20). **Expected:** a plain "That booking is too large" message, not an error screen.
29. **Rate limit on New booking (optional).** Press the quote refresh quickly more than about 120 times a minute, or create more than 20 bookings in a minute with a script using your session. **Expected:** a "Too many ... Wait a moment" message and a Retry-After; normal use never sees it.
30. **Free dates are not refused for a stale guest hold.** On the guest site start a checkout for dates and let it run out of time (15 minutes) without paying. As staff, book the same dates at once. **Expected:** the booking is accepted (not "no longer available").

**Promo code on a staff booking.** In New booking (not for Airbnb or other-site bookings), type a code the property has under Discounts into "Promo code (optional)" and press Apply. **Expected:** the price drops and the field says the code was applied. A wrong code says why it did not apply and the price stays. Remove clears it. The saved booking keeps the discount and counts toward the code's use limit. Offers that apply by themselves (long stay, early bird) show in the price without a code.

**Promotions in the promo field.** The promo field has a dropdown arrow. Open it to see the property's coupons that fit the chosen stay: code, name, size, status, uses (for example "0 of 1 used") and whether the coupon is advertised to guests. The list scrolls inside itself, and typing filters it. Picking one applies it at once. A code typed by hand shows an Apply button (or press Enter). The X on the field removes the applied code and its discount; there is no separate Remove button. Under the field, "N automatic offers" opens a short list of the offers that apply by themselves (long stay and so on). Switched-off, ended and used-up promotions are not listed. Check it as an employee too: employees can read the list but still cannot edit discounts.

## 15. Guest page spacing and staff notes

Section 15 needs migration `043` (restart the API first) for the notes. Steps 1-2 are only layout and need no data.

1. **Pay button spacing (guest site).** Open a stay with dates in the address (for example `/properties/<property>/stays/<stay>?checkIn=2026-12-10&checkOut=2026-12-11&guests=2`). Scroll to "Book this stay". **Expected:** at every width (320, 360, 390, 430, tablet 820 and desktop 1280) the **Pay** button has the same left and right edge as the promo field, the totals and the checkbox above it. On a phone it stays pinned to the bottom of the screen with a gap to the card's edges. On desktop (the narrow panel next to the photos) it does **not** reach the card's border. No horizontal scrolling at any width.
2. **Search bar spacing (guest site).** Open the home page and `/search?checkIn=2026-12-10&checkOut=2026-12-11&guests=2`. **Expected:** on a laptop or desktop width **Check-in, Nights, Guests and Search** sit in one row with a clear gap between each (the three fields never touch). On a phone the fields stack, Nights and Guests share a row with a gap, and nothing touches the screen edge. Also check the stay page's "Check availability" bar and the one-line summary with **Edit** on the results page at phone width.
3. **Add a note.** As an employee, open a booking from the list under the calendar. **Expected:** a **Staff notes** section with a box ("Add a note for your team"), a counter like `0 / 2000`, **Add note** (greyed out while the box is empty) and "Only your team sees these notes. The guest never does." Type `Deposit of 50 EUR taken in cash` and press **Add note**. **Expected:** it appears at the top with your name and the time, the box empties.
4. **Icon in the list.** Close the card. **Expected:** that booking's row under the calendar now shows a small note icon with `1` (hover or a screen reader: "1 staff note"). A booking without notes shows no icon. Add a second note: the icon shows `2`.
5. **The guest's own note is separate.** In the same card, "Note from the guest" is unchanged and has no edit box. **Expected:** staff notes never appear inside it.
6. **Who can remove.** As the **employee**, **no** note has a Remove button, not even your own (the notes are the team's log). As **admin**, open the same booking: every note has **Remove note**; the confirmation says "The note is hidden from the list but kept in the record". Remove one as admin and confirm. **Expected:** it disappears for everyone after a reload, and the icon count drops. The Audit log shows who removed it (no text). (The API refuses an employee with 403 even if called directly.)
7. **Limits.** Type 2,001 characters: the counter turns red and **Add note** stays off. Paste text with a tab or a new line: it is kept. A note that looks like code (`<b>hi</b>`) is shown as plain text.
8. **Audit log.** As admin, Audit log, filter Member = the employee. **Expected:** `booking.note_added` and `booking.note_removed` rows with who and which booking, and **no note text** anywhere in the row.
9. **The guest never sees notes.** Open the guest's `/manage` page for that booking (reference + email). **Expected:** no staff notes, no staff names.
10. **Database check (read only).** In a terminal:
    ```bash
    docker exec -i resort-booking-postgres-1 psql -U resort -d resort_booking <<'SQL'
    begin; delete from booking_staff_notes; rollback;
    begin; update booking_staff_notes set body = 'changed'; rollback;
    SQL
    ```
    **Expected:** both statements fail with an error (notes are never deleted or edited), even for the owner role. With no notes yet the statements affect no row and the error may not show: add a note first.
11. **Erasure scrubs notes (dry run).** `npm run privacy:erase-guest -w @resort-booking/api -- --email <test guest email>` (no `--apply`). **Expected:** a dry run; nothing changes. With `--apply` on a **test** booking the note text becomes `[removed]` (the receipt says "staff notes scrubbed: N").

## 16. Search visibility

Start the web app with `SITE_URL=https://www.example.com npm run dev:web` (any address works for the test).

1. Open `/robots.txt`. **Expected:** `Allow: /`, `Disallow: /manage`, `/search` and `/*checkIn=`, and a `Sitemap:` line with your address.
2. Open `/sitemap.xml`. **Expected:** the home page, `/properties`, every published property and every published stay. Unpublish a stay in the admin, reload: it disappears. Switch it back on.
3. Open a stay page and View Source (not the inspector). **Expected:** a `<title>` such as "Lake Chalet at Alpine Lake Houses, Annecy | Humphreys", a `<meta name="description">` with "Sleeps N, from X per night", a `<link rel="canonical">` with the clean stay address, `og:title`, `og:image` and `twitter:card`, and two `application/ld+json` blocks (VacationRental and BreadcrumbList).
4. Open the same stay with `?checkIn=2027-07-01&promo=TEST`. **Expected:** the canonical link is still the clean address.
5. View Source of the property page. **Expected:** a LodgingBusiness block and a breadcrumb, with no email address and no "aggregateRating".
6. View Source of `/search?checkIn=2027-07-01&guestCount=2` and `/manage`. **Expected:** `noindex` in the robots tag.
7. Open `/properties/does-not-exist`. **Expected:** the "We can't find that page" screen and `noindex` in View Source.
8. Open `/properties/alpine-lake/houses/lake-chalet`. **Expected:** it redirects to the `/stays/` address.
9. Paste a stay address into a chat app or a preview tool (for example the Facebook Sharing Debugger or LinkedIn Post Inspector, once the site is public). **Expected:** the stay name, description and photo.
10. In the browser tab, **Expected:** the dark "H" icon.
11. After the site is public, run the page through Google's Rich Results Test (search.google.com/test/rich-results) and PageSpeed Insights (pagespeed.web.dev), mobile. Note any red items.

## 17. Hardening round 6 (links, hashing, bank changes, audit)

1. **New invitation links.** Team, invite a test email, copy the link. **Expected:** it looks like `http://localhost:3001/invite#token=...` (the token after the `#`). Open it in a private window: the page loads and the address bar immediately becomes `/invite` with no token. Accept it and sign in. **Expected:** the same flow as before.
2. **Reset links** (Team, Reset access) have the same shape and the same behaviour.
3. **The older link shape is gone.** A link like `/invite/<64 hex>` (from before this round) shows "This link is not valid": make a fresh one with Team > New link. A used, expired or revoked link also shows "This link is not valid".
4. **No Referer.** Browser dev tools, Network, any admin page, Response headers. **Expected:** `Referrer-Policy: no-referrer`.
5. **Stronger password hashing.** Sign in with an account made before this round. **Expected:** it works as before (a little slower, about a tenth of a second). Then in a terminal: `docker exec -i resort-booking-postgres-1 psql -U resort -d resort_booking -c "select email, split_part(password_hash,'$',2) as cost from staff_users"`. **Expected:** the accounts you signed in with now show `131072`; others still show `16384` until they sign in.
6. **Bank and email changes ask for your password.** Configuration, change the IBAN (or the booking notifications email), Save. **Expected:** a "Confirm it is you" dialog. A wrong password is refused and nothing is saved. The right password saves. If two-step verification is on for you, the dialog then asks for a code. Changing only the owner name, the phone or the VAT number saves with no dialog. Retyping the same IBAN with other spaces or lower case saves with no dialog.
7. **Audit rows are written with the action.** Mark a pay-at-hotel booking paid, cancel a booking and give an employee refund access, then open the Audit log. **Expected:** one row for each, with your name. (The proof that a failed audit row undoes the action is automated: `npm run test:db`.)
8. **The maintenance switch (needs the least-privilege roles of `docs/11`).** As `resort_app`: `begin; set local resort.record_maintenance='on'; update booking_staff_notes set body='x';` **Expected:** an error even with the switch on. `npm run test:db` proves this and the owner path.
9. **Big report totals.** Automated (`checked-number.spec.ts`, the report repository spec). Nothing to click.

## 18. Where a booking came from (booking source)

Use test data. Needs the API restarted so migration 045 runs.

1. **Existing bookings.** Reports, Bookings tab. **Expected:** a "Where bookings come from" section above the bookings, and a Source column. Bookings you made by hand earlier show "Phone or email", the guest checkouts show "Our website".
2. **New booking, your own source.** Calendar, New booking. **Expected:** the first question is "Where did the guest book?", starting on "Phone or email". Pick "Walk-in", fill the guest, save. **Expected:** pay at hotel, Pending, a "Walk-in" chip on the booking.
3. **New booking from Airbnb.** Pick "Airbnb". **Expected:** the price box and the extras disappear; a field "Total the guest paid on Airbnb (€)" appears; the payment shows "Paid through Airbnb"; the button reads "Add booking · paid on Airbnb". The button stays off until the total is a valid amount (try `abc`, then `1234,50`). Taken dates are still refused.
4. **After saving.** The booking card shows an "Airbnb" chip, "Paid on the other website", total 1.234,50 € paid in full, and **no** "Mark as paid". The booking is not in "Unpaid at hotel".
5. **Cancel it.** **Expected:** the cancel dialog says refunds are handled on that website and offers no refund amount; after cancelling, the Refunds page shows **no** new refund, and the audit log says no refund was issued. The Reports cancellations tab counts it with 0,00 € paid and refunded.
6. **Change dates** on a channel booking: **Expected:** refused with "This booking was made on another website...". Guest side: look it up on `/manage` (reference + email): **Expected:** no Cancel and no Change dates button and the same sentence, and the page never says Airbnb.
7. **Correct the source (admin only).** On an Airbnb booking: Where it came from, Change. **Expected:** only "Booking.com" and "Another website" are offered. On a "Phone or email" booking only "Our website" and "Walk-in". Save. **Expected:** the chip changes; the audit log has "booking.source_changed" with who, from and to. An employee sees no Change button.
8. **Report.** Reports, Bookings tab, period with several sources. **Expected:** one bar per source with bookings, nights, money and share (about 100 in total); source chips filter the list; with one source only there are no source chips. As an employee without refund access: counts, nights and shares but no money. Download the CSV: a Source column, and lines "Bookings from ..." (and "Revenue from ..." only with money access).
9. **Database guard (optional).** `docker exec -i resort-booking-postgres-1 psql -U resort -d resort_booking -c "begin; update inventory_blocks set booking_source='airbnb' where payment_method='card' and kind='reservation'; rollback;"` **Expected:** an error (a channel reservation must be paid by channel); nothing changes.

## 19. Coupons: own kind of discount, once per guest, and the filtered list

Property page, Discounts. Use test data only. Restart the API first so migration 046 runs.

1. **Add a discount**, name "Welcome test", 15%. Tick **Promo code** and type `WELCOMETEST`. **Expected:** "Always on", "Long booking", "Booked ahead", "Only for stays between these dates" and "Weekdays" are unticked and greyed out, with "A coupon is its own discount: it works with the code alone." The dates under "How long does it run?", the use limit, "Applies to", "Show on the website" and the stacking switch still work. **Each guest can use this code once (checked by email)** is **ticked**, with the line that explains it is checked by email and a different address could use the code again. Untick it to see it save as off.
2. **Untick Promo code, then tick "Long booking".** **Expected:** you can use the other rules again. With Long booking ticked, Promo code is greyed out until you untick Long booking.
3. **An older mixed discount.** If you have a discount that has a code and other rules, open it. **Expected:** a notice "This discount mixes a promo code with other rules...", **Save** is off, and two buttons: **Keep the code only** and **Keep the other rules**. Pick one; Save works. It still priced as saved until you changed it.
4. **Use the code twice with one email (guest site).** Save "Welcome test" with the box ticked. On the guest site book a stay with code `WELCOMETEST` and email `test.guest+a@gmail.com` (mock payment, pay). Book another stay with the code and the email `TestGuest@googlemail.com`. **Expected:** the price shows the discount, and when you press **Pay** a yellow message appears next to the promo field: "This code has already been used with this email address. The price now shows without the code: press Pay to continue." The code is cleared, the price refreshes, no dates are held, and pressing Pay again continues without the code. A different email (for example `someone.else@example.com`) can use the code.
5. **The same in the admin.** New booking, pick the stay, apply `WELCOMETEST`, guest email `testguest@gmail.com`, Book it. **Expected:** the message "This code has already been used with this email address. The price now shows without it." and the code is taken off.
6. **Not limited.** Untick the box on another coupon and use it twice with one email. **Expected:** both bookings get the discount.
7. **Date change and cancel.** Change the dates of the booking that used the code (guest or staff). **Expected:** it works and the code is not counted twice (the discount's use count stays the same). Cancel a booking that used a limited code and try to use the code again with the same email: **expected** it works now (a cancelled booking gives its use back, section 22). The Discounts list shows the lower "N of M used".
8. **The list shows it.** A coupon with the limit shows a **Once per guest** chip in the Discounts list. In New booking, open the promo field's dropdown: the coupon row says "Once per guest".
9. **Filters.** With a few discounts: type part of a name or a code in "Search by name or code" (any case); set Type to **Coupons (with a code)** then **Automatic**; set Status to **Live**, **Starts later**, **Used up**, **Ended**, **Off**. **Expected:** the count line ("Showing 3 of 3 matching, 12 in all") and **Clear filters** appear, nothing matches shows "No discounts match these filters", and Clear filters brings everything back. Live discounts come first, then those that start later, then the rest.
10. **Long lists.** With more than 20 discounts the list shows 20 rows and a **Show 20 more** button (the last click says how many are left). Changing a filter starts again at 20. On a phone width the filters stack and the rows are cards.
11. **Privacy (dry run).** `npm run privacy:erase-guest -w @resort-booking/api -- --email <the test email>` shows "coupon email keys cleared: 0" as a dry run and the real count with `--apply`; after applying, the same address can use the code again. Do this only with a test guest.

## 20. Audit rows with every change (round 8)

1. As an admin, change something small in each area: a property name, a stay, a rate period, a discount, a guest extra, the business settings, your profile name, and sign out another device. Open **Audit log**. **Expected:** one row for each, with your name, and the same wording as before.
2. Turn two-step verification off and on again, and make new recovery codes. **Expected:** three rows (turned off, turned on, new recovery codes) and no secret or code anywhere in them.
3. Make an invitation and open its link in a private window, set a password. **Expected:** the invite row, then "accepted an invitation" with the new person's name.
4. Try a change that is refused (for example save a rate period that clashes with another, or change business bank details with a wrong password). **Expected:** the screen shows the refusal and there is NO audit row for the refused change. The wrong-password attempt may add a "wrong password" style row (that one is meant to stay).
5. The automated proof is `npm run test:db` (real database, through a real Nest app): a change and its row exist together, a refused change leaves nothing, and a failing audit row undoes the change.

## 21. Calendar sync with Airbnb and other sites

You need an iCal address. Airbnb and Booking.com give one in the calendar settings of the listing ("Export calendar" or "iCal link"). To try without a real listing, use a public sample calendar file or export one of our own stays (step 7) and import it into a second stay.

1. **Set the key.** In `apps/api/.env` the sync works without any setting in development (a built-in key is used with a warning). On a server set `CALENDAR_SECRET_KEY` (32 random bytes as 64 hex characters) and `API_PUBLIC_URL`, then restart the API. **Expected:** it starts; with a malformed key it refuses to start.
2. **Open it.** Properties, Stays, the **Calendar sync** button on a stay. **Expected:** two sections, "Get bookings from other sites" and (admin only) "Send our bookings to other sites". As an employee: only the first, read-only, with "Only an admin can change it".
3. **Refusals.** Try `http://example.com/a.ics`, `https://localhost/a.ics`, `https://127.0.0.1/a.ics`, `https://169.254.169.254/latest/meta-data/` and the address of an ordinary web page. **Expected:** each is refused with a plain sentence ("must start with https://", "private network", "not a calendar") and **nothing is saved**.
4. **Add a link.** Paste a real calendar address, keep the name, **Add and check**. **Expected:** "Found N busy ranges: M new." The link shows "Working", "Read just now · N busy ranges" and the address only as the site plus the last 4 characters. Reload the page: the full address is never shown anywhere.
5. **The nights are blocked.** Open the calendar for those dates. **Expected:** a "N Blocked" pill on the days and, under the calendar, a row "Blocked by Airbnb" with no guest, price or reference. On the guest site those nights cannot be booked.
6. **A booking wins.** Make a booking here (New booking) on nights that the other calendar also marks busy, then press **Check now**. **Expected:** the booking is untouched, the link says "a booking made here already holds them" with the dates, and Reports shows "Calendar clashes" under Needs your attention.
7. **Our own calendar.** Copy "Our calendar link". Open it in a browser. **Expected:** a calendar file listing only "Reserved" nights: no names, emails, prices or references. Add it to a second stay as an import link (or to a calendar app) and check it reads.
8. **Make a new link.** Press it and confirm. **Expected:** the old address now answers "Not found" at once, the new one works.
9. **Remove a link.** **Expected:** the confirmation says the nights are free again; after confirming, the "Blocked" rows are gone and those nights can be booked. Bookings are untouched.
10. **A broken link.** Edit nothing: switch the other calendar off (or use a link that now answers 404) and press **Check now**. **Expected:** "Problem" with a plain sentence; the blocks stay; after 3 failed reads in a row Reports shows "calendar link cannot be read".
11. **Audit log.** **Expected:** rows for adding, checking, removing and renewing, with who did it, and no address or label text.
12. **Pause.** On a link press **Pause** and confirm. **Expected:** the link shows **Paused** and "Not being read", its "Blocked" rows are gone at once and those nights can be booked, "Check now" is not offered, **Resume** is. Press **Resume**: **Expected:** the calendar is read right away and the nights are blocked again. The Audit log shows `Paused a calendar link` and `Resumed a calendar link` (no address).
13. **The facts on the screen.** In the first section: "Airbnb reads our link about every 3 hours ... Refresh Calendar", "Nights Airbnb blocks for minimum stay, preparation time or advance notice also block this calendar", "Booking.com does not offer calendar links for every property".
14. **Allow-list (optional).** Set `CALENDAR_ALLOWED_HOSTS=www.airbnb.com` and restart: a link on another host is refused with "This address is not on the allowed list ...". Leave it empty in development.
15. **Not verified without the real site:** how often Airbnb reads our link, and whether its calendar settings accept ours. Test once with the real listing and note how long a new booking takes to appear there.

## 22. Round 10: notes, coupon returns, forgot password, dev roles

1. **Notes (admin only to remove).** See section 15 step 6: an employee sees no Remove button; an admin does, with the "kept in the record" wording.
2. **A cancelled booking gives its coupon use back.** Make a coupon with "Each guest can use this code once" ticked and a maximum of 1 use. Book with it (a test email), then cancel that booking. **Expected:** the Discounts list says "0 of 1 used" again, and the same email can book with the code a second time. Book again and do NOT cancel: the code now says "1 of 1 used" and a third try is refused.
3. **Date change keeps the use once.** Change the dates of a booking that used the coupon. **Expected:** "1 of 1 used" before and after (not 0, not 2).
4. **Forgot your password (needs email for the real thing).** On the login page click **Forgot your password?**, type an admin's email, **Send reset link**. **Expected:** "Check your email ... If that address has an account, we have sent a link". Do the same with an address that has no account: **exactly the same page**. Without Resend set up (development): no email comes; the API log has one warning ("email is not configured") and no address or link; use Team > Reset access instead.
5. **With Resend set up (see `docs/12`).** The email has the subject "Reset your password" and a button. Open the link: the address bar becomes `/reset-password` (no token). **Expected:** "Signing in as <email>", **Password** and **Confirm password** only, the rule checklist, the eye buttons. A weak password keeps the button off. Set a good one: **Expected:** "Password changed ... signed out everywhere"; sign in with the new password; the old one is refused. Open the same link again: "This link is not valid".
6. **Two-step stays on.** Do step 5 for an account with two-step verification: **Expected:** after the new password the sign-in still asks for the authenticator code.
7. **Sessions end.** Be signed in on a second browser, then reset that account's password: **Expected:** the second browser is signed out on its next action.
8. **Only the newest link works.** Ask for a link twice; use the first one: **Expected:** "This link is not valid"; the second works.
9. **Limits.** Ask for a link more than 3 times in an hour for one address: the page answers the same each time, but only the first 3 emails arrive. More than 10 requests an hour from one network: **Expected:** a "Too many reset requests" message.
10. **Audit log.** **Expected:** rows "Asked for a password reset link" (real accounts only) and "Chose a new password with a reset link", no token or email.
11. **Dev database roles (optional, development only).** `npm run db:dev-roles` (dry run, changes nothing), then `npm run db:dev-roles -- --apply`; copy the three printed lines into `apps/api/.env`, restart the API, run `npm run db:verify-roles`. **Expected:** all checks pass. Running `--apply` again without passwords stops with an explanation; `--new-passwords` replaces them. To go back, restore your old `DATABASE_URL` (see `docs/11`).

## Automated checks you can trigger yourself

Run from the repository root. Start Docker first (`npm run db:up`) for the database tests.

| Command | What it runs |
| --- | --- |
| `npm run test:full` | Every test suite in one go: API, admin, web and ui, including the real-database tests (about 2 minutes). |
| `npm run check` | Everything before a push: type-checks, lint, `test:full` and the security script. |
| `npm run test:api` / `test:admin` / `test:web` / `test:ui` | One app at a time. |
| `npm run test:db` | Only the real-database tests (migrations, guards, roles). Uses temporary `resort_check_*` databases and removes them. |
| `npm run typecheck` / `npm run lint:all` | Type-checks, or lint for api, admin and web. |
| `npm run security:check` | The banned-pattern and secret checks used by CI. |

`test:full` and `test:db` first run a short check (`scripts/test-preflight.mjs`) and stop with one plain message when the database cannot be reached or its user cannot create databases, instead of failing dozens of tests.

The database tests connect with `DATABASE_ADMIN_URL`; it defaults to the local Docker Postgres (`postgres://resort:resort@localhost:5433/postgres`). Set it yourself to use another server.

## If something fails

1. Note the step, what you did and what you saw (a screenshot helps).
2. The migrations are additive, so a code revert (`git revert <commit>`) is safe: the extra columns and tables stay and are ignored by older code. The append-only triggers also stay.
3. Never edit a migration that has already run. Add a new one. The migration runner checks checksums and will stop with a message if an applied file was changed.

**Default view and Promoted filter.** The Discounts list opens on **Live** discounts only, and the count line says how many exist in all ("Showing 3 of 3 matching, 87 in all"). A new discount that has not started yet, or one that is switched off, is therefore hidden until you choose another status or press **Clear filters** (which shows everything). The **Promoted** filter has three choices: Promoted or not, Promoted (shown to guests), Not promoted. Check that it combines with the search, Type and Status filters.

