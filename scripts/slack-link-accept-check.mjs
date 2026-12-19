/**
 * Where a Slack Link button lands, /link/slack/accept#<token>: opened signed
 * out, the sign-in brings the person back with the token still after the `#`
 * (it travels there so no server log holds it), and a link that has run out or
 * was used says so and how to get another, rather than linking anything.
 */
import { chromium } from 'playwright';
import { BASE, USER, PASSWORD, record, finish } from './suite/harness.mjs';

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const token = `not-a-real-token-${Date.now()}`;

await page.goto(`${BASE}/link/slack/accept#${token}`, { waitUntil: 'domcontentloaded' });
const form = await page.locator('input[name="username"]').waitFor({ timeout: 15_000 }).then(() => true, () => false);
record(form && page.url().includes('/login'), `signed out, it asks for a sign-in first (${page.url()})`);
await page.fill('input[name="username"]', USER);
await page.fill('input[type="password"]', PASSWORD);
await page.keyboard.press('Enter');
await page.waitForURL('**/link/slack/accept**', { timeout: 15_000 }).catch(() => undefined);
record(page.url().endsWith(`/link/slack/accept#${token}`), `and comes back with the link after the # (${page.url()})`);

const gone = page.getByTestId('slack-link-accept-gone');
await gone.waitFor({ timeout: 15_000 }).catch(() => undefined);
record((await gone.count()) === 1 && /send link/i.test((await gone.textContent()) ?? ''), 'a link nobody made says it has run out, and how to get a new one');
record((await page.getByTestId('slack-link-accept-confirm').count()) === 0, 'and offers nothing to confirm');

await finish(browser);
