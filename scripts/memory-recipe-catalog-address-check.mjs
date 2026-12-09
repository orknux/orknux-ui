/**
 * Memories and recipes: the catalog open is kept in the address, as on Skills.
 *
 * On each page, choosing a catalog in the column writes `?catalog=<id>`
 * (replacing the entry, not adding one), so a reload or a copied link opens
 * the catalog that was being read rather than the first one; an address naming
 * a catalog still opens it; and moving to another catalog's address while the
 * page is open moves to it.
 *
 * Makes two scratch catalogs on each page and removes them, sweeping what a
 * killed run left behind.
 */
import { BASE, WORKSPACE, finish, open, record } from './suite/harness.mjs';

const { browser, page, graphql } = await open();
const PREFIX = 'zz-catalog-address';

const pages = [
  {
    what: 'Memories',
    path: `/workspace/${WORKSPACE}/memory`,
    list: async () => (await graphql(`query ($w: ID!) { memoryCatalogs(workspaceId: $w) { id name } }`, { w: WORKSPACE })).memoryCatalogs,
    make: async (name) => (await graphql(`mutation ($w: ID!, $n: String!) { createMemoryCatalog(workspaceId: $w, name: $n) { id } }`, { w: WORKSPACE, n: name })).createMemoryCatalog.id,
    remove: (id) => graphql(`mutation ($id: ID!) { deleteMemoryCatalog(id: $id) }`, { id }),
  },
  {
    what: 'Recipes',
    path: '/admin/recipes',
    list: async () => (await graphql('query { boxRecipeCatalogs { id name } }')).boxRecipeCatalogs,
    make: async (name) => (await graphql('mutation ($n: String!) { createBoxRecipeCatalog(name: $n) { id } }', { n: name })).createBoxRecipeCatalog.id,
    remove: (id) => graphql('mutation ($id: ID!) { deleteBoxRecipeCatalog(id: $id) }', { id }),
  },
];

const catalogOf = () => new URL(page.url()).searchParams.get('catalog');
const openRow = () => page.locator('[data-catalog-row][aria-current="true"]').getAttribute('data-catalog-row').catch(() => null);

for (const one of pages) {
  const sweep = async () => {
    for (const held of (await one.list()).filter((c) => c.name.startsWith(PREFIX))) await one.remove(held.id).catch(() => {});
  };
  await sweep();
  try {
    const first = await one.make(`${PREFIX} A`);
    const second = await one.make(`${PREFIX} B`);

    await page.goto(`${BASE}${one.path}?catalog=${first}`, { waitUntil: 'domcontentloaded' });
    const opened = await page.waitForSelector(`[data-catalog-row="${PREFIX} A"][aria-current="true"]`, { timeout: 20_000 }).then(() => true, () => false);
    record(opened, `${one.what}: an address naming a catalog opens it`);
    const before = await page.evaluate(() => history.length);

    await page.click(`[data-catalog-row="${PREFIX} B"]`);
    await page.waitForTimeout(500);
    record(catalogOf() === String(second), `${one.what}: choosing another catalog writes it to the address (catalog=${catalogOf()})`);
    record((await page.evaluate(() => history.length)) === before, `${one.what}: replacing the entry rather than adding one`);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-catalog-row][aria-current="true"]', { timeout: 20_000 });
    await page.waitForTimeout(300);
    record((await openRow()) === `${PREFIX} B`, `${one.what}: after a reload the chosen catalog is still open (${await openRow()})`);

    await page.evaluate((id) => {
      window.history.pushState({}, '', `${window.location.pathname}?catalog=${id}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, first);
    await page.waitForTimeout(500);
    record((await openRow()) === `${PREFIX} A`, `${one.what}: navigating to another catalog's address opens it (${await openRow()})`);
  } finally {
    await sweep();
  }
}

await finish(browser);
