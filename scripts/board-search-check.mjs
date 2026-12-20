/**
 * Search on a board: typing narrows the cards to those whose title, number,
 * label, type or assignee holds every word, the column counts read shown/total,
 * the search is in the address, and Escape clears it.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1600, height: 1000 } });
await page.goto(`${BASE}/workspace/${WORKSPACE}/issues`, { waitUntil: 'domcontentloaded' });
await page.getByTestId('issues-nav').waitFor({ timeout: 20_000 });
const ids = await page.locator('[data-issues-nav-board]').evaluateAll((all) => all.map((a) => a.getAttribute('data-issues-nav-board')));
let id = null; let titles = [];
for (const one of ids) {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${one}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  titles = await page.locator('[data-board-card-assignee]').count() >= 0
    ? await page.locator('a[href*="/issues/"] [class*="cardTitle"]').allInnerTexts() : [];
  if (titles.length >= 3) { id = one; break; }
}
record(id !== null, `a board with at least three cards (${titles.length})`);
const box = page.getByTestId('board-search');
const there = await box.waitFor({ timeout: 10_000 }).then(() => true, () => false);
record(there, 'a search box sits in the board header');
if (there && id !== null) {
  const word = titles[0].split(/\s+/).find((w) => w.length >= 4) ?? titles[0];
  const expected = titles.filter((t) => t.toLowerCase().includes(word.toLowerCase())).length;
  await box.fill(word);
  await page.waitForTimeout(800);
  const shown = await page.locator('a[href*="/issues/"] [class*="cardTitle"]').allInnerTexts();
  record(shown.length === expected && shown.every((t) => t.toLowerCase().includes(word.toLowerCase())) && shown.length < titles.length,
    `"${word}" leaves ${shown.length} of ${titles.length} cards, all matching (expected ${expected})`);
  const counts = await page.locator('[class*="columnCount"]').allInnerTexts();
  record(counts.some((c) => /^\d+\/\d+$/.test(c.trim())), `column counts read shown/total (${counts.slice(0, 4).join(', ')})`);
  record(page.url().includes('search='), 'the search is in the address');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await box.waitFor({ timeout: 15_000 });
  await page.waitForTimeout(2000);
  record((await box.inputValue()) === word, 'a reload keeps it');
  await box.press('Escape');
  await page.waitForTimeout(800);
  const back = await page.locator('a[href*="/issues/"] [class*="cardTitle"]').count();
  record((await box.inputValue()) === '' && back === titles.length, `Escape clears it and every card is back (${back})`);
}
await finish(browser);
