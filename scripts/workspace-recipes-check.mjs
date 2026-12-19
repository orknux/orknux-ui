/**
 * A workspace's own recipes and boxes, under AI -> Boxes: the boxes listed
 * with what their recipes come to here; a catalog the workspace writes shown
 * on its Recipes tab and not on the administrator's; and on a box's page that
 * catalog's recipe offered to the workspace's agents, with the installation's
 * recipes locked to the administrator's assignment until the workspace chooses
 * them itself.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const stamp = Date.now();
const CATALOG = `zz ws recipes ${stamp}`;
const RECIPE = `zz ws recipe ${stamp}`;
let catalogId = null;

try {
  ({ createBoxRecipeCatalog: { id: catalogId } } = await graphql(
    'mutation($n: String!, $w: ID) { createBoxRecipeCatalog(name: $n, workspaceId: $w) { id } }',
    { n: CATALOG, w: WORKSPACE },
  ));
  await graphql('mutation($i: BoxRecipeInput!) { createBoxRecipe(input: $i) { id } }', {
    i: { catalogId, name: RECIPE, content: 'Run the build with ./gradlew build.' },
  });

  // The list: every box, what it is, and what its recipes come to here.
  await page.goto(`${BASE}/workspace/${WORKSPACE}/boxes`, { waitUntil: 'domcontentloaded' });
  const rows = page.locator('[data-workspace-boxes] [data-box-row]');
  await rows.first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  const count = await rows.count();
  record(count > 0, `AI -> Boxes lists the boxes (${count})`);
  const first = rows.first();
  const boxId = await first.getAttribute('data-box-row');
  const ownCell = (await first.locator('[data-box-cell="recipes"]').innerText().catch(() => '')).trim();
  record(/own/.test(ownCell), `and counts the workspace's own recipe on a box, given to every box when its catalog was made (${ownCell})`);
  record((await page.locator('text=Health').count()) === 0, 'and nothing of a box an administrator runs - no health, no address');

  // The Recipes tab: the workspace's catalog, and nothing from orknux.ai.
  await page.locator('[data-boxes-tabs] a', { hasText: /^Recipes$/ }).click();
  await page.waitForURL(/\/boxes\/recipes/, { timeout: 10_000 }).catch(() => undefined);
  const row = page.locator(`[data-catalog-row="${CATALOG}"]`);
  await row.waitFor({ timeout: 20_000 }).catch(() => undefined);
  record((await row.count()) === 1, 'its Recipes tab shows the catalog the workspace wrote');
  record((await page.locator('[data-recipe-market-open]').count()) === 0, 'with nothing to install from orknux.ai, which fills the installation’s catalogs');

  // The administrator's Recipes are the installation's and do not list it.
  await page.goto(`${BASE}/admin/recipes`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-catalog-row]').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  record((await page.locator(`[data-catalog-row="${CATALOG}"]`).count()) === 0, 'and Admin -> Recipes does not list it');

  // A box's page: what it is, read-only, and its recipes for this workspace.
  if (boxId !== null) {
    await page.goto(`${BASE}/workspace/${WORKSPACE}/boxes/${encodeURIComponent(boxId)}`, { waitUntil: 'domcontentloaded' });
    const card = page.locator('[data-workspace-box-recipes]');
    await card.locator('[data-recipes-override]').waitFor({ timeout: 20_000 }).catch(() => undefined);
    record((await page.locator('#workspace-box-name').getAttribute('readonly').catch(() => null)) !== null, "the box's page shows its name, not to be changed here");
    record((await card.getByText(RECIPE, { exact: true }).count()) > 0, "and offers the workspace's recipe among the box's recipes");
    const tick = card.locator('[data-recipes-override] input');
    const { installationSettings } = await graphql('query { installationSettings { boxRecipeWorkspaceOverride } }');
    if (installationSettings.boxRecipeWorkspaceOverride) {
      const was = await tick.isChecked();
      await tick.click();
      record((await tick.isChecked()) !== was, 'ticking “Choose the installation’s recipes here” switches who decides');
      record(await card.locator('[data-workspace-box-recipes-save]').isEnabled(), 'and leaves something to save');
    } else {
      record(await tick.isDisabled(), 'choosing the installation’s recipes cannot be ticked while Admin Settings keep workspaces on the administrator’s');
    }
  }
} finally {
  if (catalogId !== null) await graphql('mutation($id: ID!) { deleteBoxRecipeCatalog(id: $id) }', { id: catalogId }).catch(() => undefined);
}

await finish(browser);
