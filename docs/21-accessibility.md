# Accessibility (a11y)

Target: **WCAG 2.2 level AA** for both apps. The guest site matters most: it takes bookings and payments, so the European Accessibility Act (`docs/05`) applies to it. Admin follows the same rules.

## 1. Rules for every change

- **Native first.** Use `<Button>`, `<Link>`, `<TextField>`; never a `div` or `span` with `onClick`. If a custom control is unavoidable it needs a role, `tabIndex`, and Enter/Space handling.
- **Names.** Every field has a visible label (MUI `label`, or `htmlFor`). Icon-only buttons have `aria-label`. Informative images have `alt`; decorative ones `alt=""` or `aria-hidden`.
- **Keyboard.** Everything works with Tab, Shift+Tab, Enter, Space and Escape. Dialogs and sheets trap focus, close on Escape, and return focus to what opened them. Focus is always visible; never set `outline: none` without a replacement (the skip link target `#main-content` is the one exception, it is not a control).
- **Errors and status.** Validation messages are tied to the field (`helperText` / `aria-describedby`, `error`). Async results (toast, "saved", loading, no results) are announced through `role="status"` or `aria-live="polite"`; failures that block use `role="alert"`.
- **Contrast.** Text 4.5:1, large text and UI parts (borders, icons, focus ring) 3:1. Colour is never the only signal (add text or an icon).
- **Motion.** Honour `prefers-reduced-motion` for anything that moves.
- **Zoom and size.** Works at 200% zoom and 320px width without horizontal scrolling of the page. Touch targets are at least 24x24 px (44 px on phones where possible).
- **Structure.** One `h1` per page, headings in order, one `main` landmark. Both apps have a skip link (`SkipLink`) as the first Tab stop. `<html lang>` is set.
- **Maps and charts** need a text alternative: the list of stays next to the map, a table or summary for a chart.

## 2. What is enforced automatically

- `npm run lint:web` and `lint:admin` run the full `eslint-plugin-jsx-a11y` recommended rules (`apps/*/eslint.config.mjs`). `autoFocus` is allowed on MUI components (the first field of a dialog) and banned on plain DOM elements.
- Admin theme contrast pairs are tested (`docs/06`).
- Linting finds only a part of the problems. It cannot judge labels, focus order or announcements; use the manual check below.

## 3. Manual check (before a release, and for any new page or dialog)

0. Run `npm run a11y:browser` first (section 4). It clears the mechanical problems so the manual pass can spend its time on what only a person can judge.

1. **Keyboard only** (unplug the mouse): search a stay, open it, reserve, fill checkout, pay (mock), open the manage-booking link, cancel. Admin: sign in, open the calendar and a booking, create a booking, cancel. Nothing is unreachable, nothing traps focus, the focus ring is always visible.
2. **Screen reader** (VoiceOver on macOS: Cmd+F5; NVDA on Windows): the same flows. Fields are announced with their labels, errors are read out, dialogs announce their title, the map's stays are reachable as a list.
3. **Zoom** to 200% and a 320px-wide window: nothing is cut off or overlaps.
4. **Reduced motion:** enable it in the OS; nothing slides or fades in a way that matters.
5. **Contrast:** check new colours with the browser dev tools contrast picker.

Record gaps you cannot fix right away in `docs/17-pending-work.md`.

## 4. Status (2026-12-24: code pass done on every component of both apps; not yet checked with a screen reader)

Done: skip links, full jsx-a11y lint, a two-tone keyboard focus ring (`create-app-theme.ts`), guest-theme contrast test (`guest-theme-contrast.test.ts`), field borders at 3:1, heading order, labelled dialogs/regions/groups, live regions for loading and async results, announced photo order and gallery position, admin chart text alternative and keyboard columns, keyboard-reachable refund rows, reduced motion in both apps, a title on every admin page (template in `apps/admin/src/app/layout.tsx`), booked days announced as "booked" in the date picker, the home page photo strip has a Pause button and stops for reduced motion, manage-booking lookup errors are linked to the fields.

**Real-browser check (2026-12-24).** axe-core was run in Chrome, with colour contrast on, against the running apps (guest home, properties, property, stay, search, manage, 404, checkout, admin sign-in and forgot-password) at 1280px and 375px, plus the opened states (map preview card on desktop and phone, mobile menu, date picker, photo gallery, failed manage lookup). It found, and we fixed: a list wrapped in divs on the property page, a chip colour at 4.4:1, a map pill name that differed from its visible text, and **no visible keyboard focus on MUI buttons** (MUI's `outline: 0` beat the global ring; fixed in the theme's `MuiButtonBase`). Afterwards: no axe violations on those pages and a visible focus indicator on every Tab stop tested. Admin pages behind sign-in were not reached. Unit tests under jsdom missed all four, so repeat this after larger UI changes: it is now a script, `npm run a11y:browser` (`scripts/a11y-browser-check.mjs`). Start the API with seed data, then build and start both apps (`npm run build`, then `npm run start -w @resort-booking/web` and `-w @resort-booking/admin`), and run it with `WEB_URL`, `ADMIN_URL` and `API_URL` set to their addresses. It needs Google Chrome (or `CHROME_PATH`), prints PASS/FAIL per check and exits 1 on any failure.

**Automated checks.** `apps/web/src/test/a11y.test.tsx` and `apps/admin/src/test/a11y.test.tsx` run axe-core (WCAG 2.x A/AA rules) on the search bar, header, stay preview card, manage-booking page (form, error, found booking), admin sign-in, forgot-password and the report chart. Add the page or dialog you build to one of them (`a11yViolations(container)` must return `[]`). axe in jsdom cannot judge colour contrast or layout, which is why contrast is tested on the theme colours.

Open (do these next, or record in `docs/17`):

- **Admin pages behind sign-in** (calendar, reservations, properties, team, refunds, reports) have not been run in a real browser. Do that with a staff login.
- **axe unit tests** cover only the pieces listed above; the real-browser run above covers the guest pages.
- **Map pin (admin).** Set by drag or click; the keyboard route is the street search and the latitude/longitude fields. Confirm that is enough.
- **IBAN/BIC `autocomplete`** left unset on purpose.
- **Zoom (200%) and narrow width (320px):** tested by the owner, works well (27 Dec 2026).
- **Manual pass** (section 3) with VoiceOver and keyboard only has not been done. This is the main thing left: automated tools find roughly a third of real problems.
