/**
 * Skills: the catalog open is kept in the address.
 *
 * Choosing a catalog in the column writes `?catalog=<id>` (replacing the entry,
 * not adding one), so a reload or a copied link opens the catalog that was
 * being read rather than the first one - and an address naming a catalog still
 * opens it, as the grant list's links expect.
 */
import { BASE, WORKSPACE, finish, open, record, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open();
const PREFIX = 'zz-catalog-address';

async function sweep() {
  const held = (await graphql(`query ($w: ID!) { skillCatalogs(workspaceId: $w) { id name } }`, { w: WORKSPACE })).skillCatalogs;
  for (const one of held.filter((c) => c.name.startsWith(PREFIX))) {
    await graphql(`mutation ($id: ID!) { deleteSkillCatalog(id: $id) }`, { id: one.id }).catch(() => {});
  }
}
const make = async (name) =>
  (await graphql(`mutation ($w: ID!, $n: String!) { createSkillCatalog(workspaceId: $w, name: $n) { id } }`, { w: WORKSPACE, n: name })).createSkillCatalog.id;
const catalogOf = () => new URL(page.url()).searchParams.get('catalog');
const openRow = () => page.locator('[data-catalog-row][aria-current="true"]').getAttribute('data-catalog-row').catch(() => null);

await sweep();
try {
  const first = await make(`${PREFIX} A`);
  const second = await make(`${PREFIX} B`);
  const history = async () => page.evaluate(() => history.length);

  await page.goto(`${BASE}/workspace/${WORKSPACE}/skills?catalog=${first}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(`[data-catalog-row="${PREFIX} A"][aria-current="true"]`, { timeout: 20_000 });
  record(true, 'an address naming a catalog opens it');
  const before = await history();

  await page.click(`[data-catalog-row="${PREFIX} B"]`);
  await page.waitForTimeout(500);
  record(catalogOf() === String(second), `choosing another catalog writes it to the address (catalog=${catalogOf()})`);
  record((await history()) === before, 'replacing the entry rather than adding one');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-catalog-row][aria-current="true"]', { timeout: 20_000 });
  await page.waitForTimeout(300);
  record((await openRow()) === `${PREFIX} B`, `after a reload the chosen catalog is still open (${await openRow()})`);
  await page.screenshot({ path: shot('skill-catalog-address.png') });

  // A link to another catalog followed while the page is open moves to it.
  await page.evaluate((id) => {
    window.history.pushState({}, '', `${window.location.pathname}?catalog=${id}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, first);
  await page.waitForTimeout(500);
  record((await openRow()) === `${PREFIX} A`, `navigating to another catalog's address opens it (${await openRow()})`);
} finally {
  await sweep();
}

await finish(browser);
