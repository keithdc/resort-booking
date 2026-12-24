/**
 * @file scripts/a11y-browser-check.mjs
 * @shared Real-browser accessibility check (docs/21-accessibility.md, section 3)
 *
 * Runs axe-core inside Chrome against the RUNNING apps, with colour contrast on, which the jsdom unit tests cannot
 * measure. Also opens the interactive pieces (map card, menu, date picker, gallery, failed lookup) and walks the
 * keyboard Tab order checking that every stop shows a focus indicator.
 *
 *   npm run build && npm run start -w @resort-booking/web   (and the admin, and the API with some seed data)
 *   WEB_URL=http://localhost:3000 ADMIN_URL=http://localhost:3001 API_URL=http://localhost:3002 npm run a11y:browser
 *
 * Needs Google Chrome (set CHROME_PATH if it is not in the usual place). Exit code 1 when anything fails.
 * Pages behind the staff sign-in are not reached: run the same axe check by hand there (docs/21 section 3).
 */

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const WEB = (process.env.WEB_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const ADMIN = (process.env.ADMIN_URL ?? 'http://localhost:3001').replace(/\/$/, '');
const API = (process.env.API_URL ?? 'http://localhost:3002').replace(/\/$/, '');
const RULE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 375, height: 800 };

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);

let failures = 0;
const pass = (label) => console.log(`PASS  ${label}`);
const fail = (label, detail = []) => {
  failures += 1;
  console.log(`FAIL  ${label}`);
  for (const line of detail) {
    console.log(`        ${line}`);
  }
};
const check = (ok, label, detail = []) => (ok ? pass(label) : fail(label, detail));

async function reachable(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    return response.status < 500;
  } catch {
    return false;
  }
}

async function apiData(path) {
  const response = await fetch(`${API}${path}`, { signal: AbortSignal.timeout(8000) });
  const body = await response.json();
  return body.data;
}

async function runAxe(page) {
  if (!(await page.evaluate(() => Boolean(window.axe)))) {
    await page.addScriptTag({ content: axeSource });
  }
  return page.evaluate(async (tags) => {
    const result = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      count: violation.nodes.length,
      help: violation.help,
      where: violation.nodes.slice(0, 2).map((node) => node.target.join(' ')),
    }));
  }, RULE_TAGS);
}

async function axeCheck(page, label) {
  const violations = await runAxe(page);
  check(
    violations.length === 0,
    `axe: ${label}`,
    violations.map((v) => `${v.id} (${v.impact}) x${v.count}: ${v.help} [${v.where.join(' | ').slice(0, 200)}]`),
  );
}

async function openPage(browser, viewport, url) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const response = await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1000);
  return { page, status: response?.status() ?? 0 };
}

/** Tabs through the page and returns the stops that show neither an outline, a ring nor a field border. */
async function tabStopsWithoutIndicator(page, limit = 30) {
  const missing = [];
  let stops = 0;
  for (let i = 0; i < limit; i += 1) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const element = document.activeElement;
      if (element === null || element === document.body || element === document.documentElement) {
        return null;
      }
      const style = getComputedStyle(element);
      const outlined = style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0;
      const ringed = style.boxShadow !== 'none';
      const field = element.matches('input, textarea, select');
      const name = (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 30);
      return { name: `${element.tagName.toLowerCase()} "${name}"`, ok: outlined || ringed || field };
    });
    if (stop === null) {
      break; // focus left the page: every stop was visited
    }
    stops += 1;
    if (!stop.ok) {
      missing.push(stop.name);
    }
  }
  return { stops, missing };
}

async function guard(label, work) {
  try {
    await work();
  } catch (error) {
    fail(`${label} (could not run)`, [String(error.message).split('\n')[0]]);
  }
}

const executablePath = CHROME_CANDIDATES.find((candidate) => existsSync(candidate));
if (executablePath === undefined) {
  console.error('Google Chrome not found. Install it or set CHROME_PATH.');
  process.exit(2);
}
if (!(await reachable(WEB))) {
  console.error(`The guest site is not reachable at ${WEB}. Start it first (see the header of this file).`);
  process.exit(2);
}

const browser = await chromium.launch({ executablePath, headless: true });

// Pick real data to test with: the first property and its first stay.
let propertySlug = null;
let staySlug = null;
try {
  const properties = await apiData('/properties');
  propertySlug = properties[0]?.slug ?? null;
  if (propertySlug !== null) {
    staySlug = (await apiData(`/properties/${propertySlug}/houses`))[0]?.slug ?? null;
  }
} catch {
  console.log(`note: the API at ${API} gave no properties, so property, stay and checkout pages are skipped.`);
}
const dates = 'checkIn=2027-07-10&checkOut=2027-07-12&guests=2&nights=2&guestCount=2';
const stayBase = propertySlug && staySlug ? `${WEB}/properties/${propertySlug}/stays/${staySlug}` : null;

const pages = [
  ['guest home', `${WEB}/`],
  ['guest properties', `${WEB}/properties`],
  ['guest search', `${WEB}/search?${dates}`],
  ['guest manage booking', `${WEB}/manage`],
  ['guest 404', `${WEB}/this-page-does-not-exist`],
];
if (propertySlug !== null) pages.push(['guest property', `${WEB}/properties/${propertySlug}`]);
if (stayBase !== null) {
  pages.push(['guest stay', `${stayBase}?${dates}`]);
  pages.push(['guest checkout', `${stayBase}/book?${dates}`]);
}
const adminUp = await reachable(`${ADMIN}/login`);
if (adminUp) {
  pages.push(['admin sign-in', `${ADMIN}/login`], ['admin forgot password', `${ADMIN}/forgot-password`]);
} else {
  console.log(`note: the admin at ${ADMIN} is not reachable, so its public pages are skipped.`);
}

console.log('\n== Every page: axe, title, first Tab stop ==');
for (const [viewportName, viewport] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  for (const [name, url] of pages) {
    await guard(`${name} (${viewportName})`, async () => {
      const { page, status } = await openPage(browser, viewport, url);
      const title = (await page.title()).trim();
      check(title !== '', `title: ${name} (${viewportName}) is "${title.slice(0, 50)}" [${status}]`);
      await axeCheck(page, `${name} (${viewportName})`);
      if (name.startsWith('guest')) {
        await page.keyboard.press('Tab');
        const first = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
        check(first === 'Skip to main content', `skip link is the first Tab stop: ${name} (${viewportName})`, [`first stop: "${first}"`]);
      }
      await page.context().close();
    });
  }
}

console.log('\n== Keyboard focus is visible ==');
for (const [name, url] of pages.filter(([label]) => ['guest manage booking', 'guest home', 'guest property', 'admin sign-in'].includes(label))) {
  await guard(`focus indicator ${name}`, async () => {
    const { page } = await openPage(browser, DESKTOP, url);
    const { stops, missing } = await tabStopsWithoutIndicator(page);
    check(missing.length === 0 && stops > 0, `focus indicator on every Tab stop: ${name} (${stops} stops)`, missing.map((m) => `no indicator on ${m}`));
    await page.context().close();
  });
}

console.log('\n== Opened states ==');
if (stayBase !== null) {
  await guard('map preview card', async () => {
    const { page } = await openPage(browser, DESKTOP, `${WEB}/search?${dates}`);
    const pill = page.locator(`.maplibregl-marker a[href*="${staySlug}"]`).first();
    if ((await pill.count()) === 0) {
      console.log('note: no map pill found (the map may not have loaded), card checks skipped.');
    } else {
      await pill.focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(600);
      await axeCheck(page, 'map preview card open (desktop)');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const back = await pill.evaluate((element) => document.activeElement === element);
      check(back, 'Escape closes the card and focus returns to the pill');
    }
    await page.context().close();
  });

  await guard('map preview sheet and menu (phone)', async () => {
    const { page } = await openPage(browser, PHONE, `${WEB}/search?${dates}`);
    const pill = page.locator(`.maplibregl-marker a[href*="${staySlug}"]`).first();
    if ((await pill.count()) > 0) {
      // On a phone the pill can sit under the list sheet: fall back to the keyboard, which opens the same card.
      await pill.click({ timeout: 4000 }).catch(async () => {
        await pill.focus();
        await page.keyboard.press('Enter');
      });
      await page.waitForTimeout(800);
      await axeCheck(page, 'map preview bottom sheet open (phone)');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }
    // A CSS selector, not getByRole: once the menu is open the page behind it is hidden from the accessibility tree (correct for a modal).
    const menu = page.locator('button[aria-label="Open menu"]');
    await menu.click();
    await page.waitForTimeout(600);
    check((await menu.getAttribute('aria-expanded')) === 'true', 'menu button reports aria-expanded=true when open');
    check((await page.getByRole('dialog', { name: 'Menu' }).count()) === 1, 'open menu is a dialog named "Menu"');
    await axeCheck(page, 'mobile menu open (phone)');
    await page.context().close();
  });

  await guard('date picker', async () => {
    const { page } = await openPage(browser, DESKTOP, `${stayBase}?${dates}`);
    await page.getByRole('button', { name: /choose date/i }).first().click();
    await page.waitForTimeout(700);
    await axeCheck(page, 'date picker open (desktop)');
    await page.context().close();
  });

  await guard('photo gallery', async () => {
    const { page } = await openPage(browser, DESKTOP, `${stayBase}?${dates}`);
    await page.getByRole('button', { name: /photo|gallery|view all/i }).first().click();
    await page.waitForTimeout(700);
    await axeCheck(page, 'photo gallery open (desktop)');
    const statuses = await page.locator('[role=status]').allInnerTexts();
    check(statuses.some((text) => /Photo \d+ of \d+/.test(text)), 'gallery announces "Photo N of M"', [`status regions: ${JSON.stringify(statuses.filter(Boolean))}`]);
    await page.keyboard.press('Escape');
    await page.context().close();
  });
}

await guard('failed booking lookup', async () => {
  const { page } = await openPage(browser, DESKTOP, `${WEB}/manage`);
  await page.getByLabel(/booking reference/i).fill('BK-ZZZZZZZZZZ');
  await page.getByLabel(/^email/i).fill('nobody@example.com');
  await page.getByRole('button', { name: /find my booking/i }).click();
  await page.waitForTimeout(1500);
  check((await page.getByRole('alert').count()) > 0, 'a failed lookup is announced (role=alert)');
  check((await page.getByLabel(/booking reference/i).getAttribute('aria-describedby')) !== null, 'the reference field points at the error');
  await axeCheck(page, 'manage booking with an error (desktop)');
  await page.context().close();
});

await browser.close();
console.log(failures === 0 ? '\nAll browser accessibility checks passed.' : `\n${String(failures)} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
