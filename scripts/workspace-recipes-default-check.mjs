/**
 * A workspace's Recipes page opens on a catalog, not on "No catalogs yet": each
 * workspace has a General catalog of its own. And a catalog's first recipe
 * sits under its heading, not under a band of nothing the Add Recipe row left.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1400, height: 900 } });

await page.goto(`${BASE}/workspace/${WORKSPACE}/boxes/recipes`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
const none = await page.getByText('No catalogs yet.').count();
const general = page.locator('aside, nav').getByText('General', { exact: true }).first();
record(none === 0 && (await general.count()) === 1, `the workspace has a General catalog of its own (${none === 0 ? 'listed' : 'No catalogs yet'})`);

if ((await general.count()) === 1) {
  await general.click();
  const heading = page.locator('h1', { hasText: 'General' }).last();
  await heading.waitFor({ timeout: 10_000 });
  const add = page.getByRole('button', { name: '+ Add Recipe' });
  const [headingBox, addBox] = [await heading.boundingBox(), await add.boundingBox()];
  record(
    headingBox !== null && addBox !== null && Math.abs(headingBox.y + headingBox.height / 2 - (addBox.y + addBox.height / 2)) < 12,
    `+ Add Recipe sits in the heading's row (heading ${Math.round(headingBox?.y ?? -1)}, button ${Math.round(addBox?.y ?? -1)})`,
  );
}

await finish(browser);
