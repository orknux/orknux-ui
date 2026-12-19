/**
 * The workspace's box list draws its words at one size: "Recipes from"'s
 * Administrator was the page's body size beside the small numbers next to it,
 * and the Agents and Recipes headings were bigger than the other headings.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1400, height: 900 } });

await page.goto(`${BASE}/workspace/${WORKSPACE}/boxes`, { waitUntil: 'domcontentloaded' });
const row = page.locator('[data-box-row]').first();
await row.waitFor({ timeout: 20_000 }).catch(() => undefined);
if ((await row.count()) === 0) {
  record(false, 'the workspace has a box to draw (none listed)');
} else {
  const size = (locator) => locator.evaluate((one) => {
    const leaf = one.querySelector('span') ?? one;
    return parseFloat(getComputedStyle(leaf).fontSize);
  });
  const source = await size(row.locator('[data-box-cell="source"]'));
  const agents = await size(row.locator('[data-box-cell="agents"]'));
  record(source === agents, `"Recipes from" is drawn at the size of the numbers beside it (${source}px, agents ${agents}px)`);

  const headings = await page.locator('[data-workspace-boxes] > div').first().evaluate((header) =>
    [...header.children].map((cell) => `${cell.textContent.trim()}:${parseFloat(getComputedStyle(cell).fontSize)}`),
  );
  const sizes = new Set(headings.map((one) => one.split(':').pop()));
  record(sizes.size === 1, `every column heading is one size (${headings.join(', ')})`);
}

await finish(browser);
