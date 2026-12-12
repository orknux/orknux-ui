/**
 * Somebody signed out who opens an address the server answers itself - a
 * hosted report at /api/artifacts/N/preview - is shown the sign-in page, and
 * signing in takes them back to it.
 *
 * It used to answer a bare 401, which the browser draws as "This page isn't
 * working - HTTP ERROR 401": nowhere to sign in, and the link was dead until
 * the person found the interface, signed in there and opened the link again.
 * An artifact that may not exist is fine - where the browser ends up is what
 * is checked, not what is there. Nothing is written.
 */
import { chromium } from 'playwright';
import { BASE, USER, PASSWORD, record, finish } from './suite/harness.mjs';

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const going = '/api/artifacts/1/preview';

try {
  const first = await page.goto(`${BASE}${going}`, { waitUntil: 'domcontentloaded' });
  record(first?.status() !== 401, `opening ${going} signed out does not end on a 401 (got ${first?.status()})`);
  const form = await page.locator('input[name="username"]').waitFor({ timeout: 15_000 }).then(() => true, () => false);
  const at = new URL(page.url());
  record(form && at.pathname === '/login', `the sign-in page is shown (at ${at.pathname})`);
  record(at.searchParams.get('from') === going, `it carries where the person was going (from=${at.searchParams.get('from')})`);

  if (form) {
    await page.fill('input[name="username"]', USER);
    await page.fill('input[type="password"]', PASSWORD);
    await page.keyboard.press('Enter');
    const back = await page.waitForURL((url) => url.pathname === going, { timeout: 15_000 }).then(() => true, () => false);
    record(back, `signing in goes back to ${going} (at ${new URL(page.url()).pathname})`);
  }
} finally {
  await finish(browser);
}
