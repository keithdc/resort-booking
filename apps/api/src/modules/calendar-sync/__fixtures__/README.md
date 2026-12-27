# Calendar feed fixtures

Sample `.ics` files shaped like the real feeds, for tests and for trying calendar sync by hand. Made-up data only.
Dates are in January to March 2027; the tests pass "today" as 2 January 2027.

| File | Shaped like | What it shows |
| --- | --- | --- |
| `airbnb-export.ics` | Airbnb host calendar export | `Reserved` stays with guest details in the description, an `Airbnb (Not available)` block, two stays that touch |
| `booking-export.ics` | Booking.com | `CLOSED - Not available` entries |
| `google-calendar-export.ics` | Google Calendar | time zone rules, timed stays, an alarm inside an entry, a cancelled entry, a repeating entry |
| `back-to-back.ics` | any | check-out day is the next check-in day |
| `before-cancellation.ics`, `after-cancellation.ics` | any | the same feed before and after a booking is cancelled (the entry disappears) |
| `messy.ics` | a broken feed | bad date, missing start, the same id twice, an old stay |

To try one by hand, serve the folder and add the address as a calendar link in the admin
(set `CALENDAR_ALLOWED_HOSTS` and use a local https address, or an https tunnel; the app only reads https):

    npx http-server apps/api/src/modules/calendar-sync/__fixtures__ -p 8099
