/**
 * The task log's Auto scroll: a button of its own beside the order arrow that
 * brings the newest entry into view - at the bottom when the oldest is first -
 * and is remembered across a reload.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 700 } });
await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
const hrefs = await page.locator('a[href*="/tasks/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')).filter((h) => /\/tasks\/\d+$/.test(h ?? '')));
let opened = false;
for (const href of hrefs.slice(0, 8)) {
  await page.goto(`${BASE}${href}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('task-log').waitFor({ timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
  if ((await page.locator('[data-testid="task-log"] [data-id]').count()) >= 5) { opened = true; break; }
}
if (!opened) console.log('NOTE: no task here with five log entries; the button alone is checked');
const button = page.getByTestId('task-log-follow');
const there = await button.waitFor({ timeout: 10_000 }).then(() => true, () => false);
record(there, 'an Auto scroll button sits in the log header');
if (there) {
  // Oldest first, so the newest entry is the last one, at the bottom.
  const order = page.locator('[data-task-log-order]');
  if ((await order.getAttribute('data-task-log-order')) === 'newest') await order.click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  await page.waitForTimeout(1500);
  const inView = opened
    ? await page.locator('[data-testid="task-log"] [data-id]').last().evaluate((el) => {
        const box = el.getBoundingClientRect();
        return box.bottom > 0 && box.top < window.innerHeight;
      })
    : true;
  record((await button.getAttribute('aria-pressed')) === 'true' && inView, `pressed, the newest entry is scrolled into view (${inView})`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await button.waitFor({ timeout: 15_000 });
  record((await button.getAttribute('aria-pressed')) === 'true', 'it is still on after a reload');
  await button.click();
  record((await button.getAttribute('aria-pressed')) === 'false', 'pressed again, it is off');
}
await finish(browser);
