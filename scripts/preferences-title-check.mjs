/**
 * The Preferences page's title sits on top of its menu and its cards, lined up
 * with the menu's left edge - not as a third column beside them, which is how
 * 1.7.0 drew it on a wide window once the title had left the cards' column.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 2000, height: 1000 } });
await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
await page.locator('h1').first().waitFor({ timeout: 20_000 });
await page.waitForTimeout(800);

const box = await page.evaluate(() => {
  const rect = (element) => (element === null ? null : element.getBoundingClientRect());
  const title = rect(document.querySelector('h1'));
  const card = rect(document.querySelector('section h2#profile')?.closest('section') ?? null);
  const menu = rect(document.querySelector('nav') && [...document.querySelectorAll('nav')].find((one) => (one.textContent ?? '').includes('Connected clients')) || null);
  return { title, card, menu };
});
const { title, card, menu } = box;
record(title !== null && card !== null && title.bottom <= card.top + 1,
  `the title is above the cards (${title?.bottom} over ${card?.top})`);
record(title !== null && menu !== null && title.bottom <= menu.top + 1,
  `and above the section menu (${title?.bottom} over ${menu?.top})`);
const leftmost = Math.min(menu?.left ?? Infinity, card?.left ?? Infinity);
record(title !== null && Math.abs(title.left - leftmost) <= 2,
  `lined up with the left edge under it (${title?.left} and ${leftmost})`);

await finish(browser);
