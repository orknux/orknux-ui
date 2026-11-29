/**
 * Recipes: a catalog written under Admin -> Recipes, given to a box on the
 * box's page, and each recipe in it marked Offer, Always or Hide there.
 *
 * Drives the local box's page: the Recipes card lists the catalogs as ticks,
 * a ticked catalog's recipes appear with a mark that cycles Offer -> Always ->
 * Hide, and Save writes what the server then reports. The recipes page draws
 * the catalog and finds a recipe by what its text says.
 *
 * Makes a scratch catalog with two recipes and deletes it, which also takes
 * what the box was given of it.
 */
import { BASE, open, record, drawn, finish } from './suite/harness.mjs';

const CATALOG = 'recipeCheckScratch';
const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1100 } });

const sweep = async () => {
  for (const one of (await graphql(`{ boxRecipeCatalogs { id name } }`)).boxRecipeCatalogs.filter((c) => c.name.startsWith(CATALOG))) {
    await graphql(`mutation ($id: ID!) { deleteBoxRecipeCatalog(id: $id) }`, { id: one.id }).catch(() => {});
  }
};
await sweep();

const name = `${CATALOG}${Date.now()}`;
const catalog = (await graphql(`mutation ($n: String!) { createBoxRecipeCatalog(name: $n) { id } }`, { n: name })).createBoxRecipeCatalog;
const recipe = async (title, content) =>
  (
    await graphql(`mutation ($input: BoxRecipeInput!) { createBoxRecipe(input: $input) { id } }`, {
      input: { catalogId: catalog.id, name: title, content },
    })
  ).createBoxRecipe;
const docker = await recipe(`Start Docker ${name}`, 'Run wait-for-docker before the tests.');
const mirror = await recipe(`Registry mirror ${name}`, 'Pull through the mirror at registry-check.invalid.');

try {
  /* The recipes page: the catalog in the rail, and a search by what a recipe says. */
  await page.goto(`${BASE}/admin/recipes?catalog=${catalog.id}`, { waitUntil: 'domcontentloaded' });
  record(await drawn(page, 'the recipes'), 'the recipes page opens');
  const cards = page.locator('[data-recipe-card]');
  await cards.first().waitFor({ timeout: 20_000 });
  record((await cards.count()) === 2, `the catalog's two recipes are drawn (${await cards.count()})`);
  record((await page.getByRole('button', { name: `Delete ${name}`, exact: true }).count()) === 1, 'a catalog of our own can be deleted');
  await page.locator('[data-recipe-search]').fill('registry-check');
  await page.waitForTimeout(300);
  const found = await page.locator('[data-recipe-card]').evaluateAll((all) => all.map((one) => one.getAttribute('data-recipe-card')));
  record(found.length === 1 && found[0].startsWith('Registry mirror'), `a search finds a recipe by its text (${found.join(', ')})`);
  record((await page.locator('[data-recipe-excerpt]').count()) === 1, 'and shows the line it was found in');

  /* The default catalog is always there, and draws no Delete. */
  const general = (await graphql(`{ boxRecipeCatalogs { id name isDefault } }`)).boxRecipeCatalogs.filter((c) => c.isDefault);
  record(general.length === 1, `there is exactly one default catalog (${general.map((c) => c.name).join(', ')})`);
  if (general.length === 1) {
    await page.goto(`${BASE}/admin/recipes?catalog=${general[0].id}`, { waitUntil: 'domcontentloaded' });
    const rename = page.getByRole('button', { name: `Rename ${general[0].name}`, exact: true });
    await rename.waitFor({ timeout: 20_000 });
    record((await page.getByRole('button', { name: `Delete ${general[0].name}`, exact: true }).count()) === 0, 'the default catalog can be renamed and has no Delete');
  }

  /*
   * Recipes is the Boxes page's second tab, not an entry of its own: the menu
   * has Boxes only, lit on both tabs, and the strip says which tab is open.
   */
  const tabs = async () => page.locator('[data-boxes-tabs] [role="tab"]').evaluateAll((all) =>
    all.map((one) => `${one.textContent.trim()}${one.getAttribute('aria-selected') === 'true' ? '*' : ''}`));
  const menu = async () => page.locator('nav a[href="/admin/recipes"], aside a[href="/admin/recipes"]').evaluateAll((all) =>
    all.filter((one) => !one.closest('[data-boxes-tabs]')).length);
  await page.goto(`${BASE}/admin/recipes?catalog=${catalog.id}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-boxes-tabs]').waitFor({ timeout: 20_000 });
  record(JSON.stringify(await tabs()) === JSON.stringify(['Boxes', 'Recipes*']), `the recipes are the Boxes page's Recipes tab (${await tabs()})`);
  record((await menu()) === 0, 'the admin menu has no Recipes entry of its own');
  // Read once the page has stopped moving: the heading's hint and the fonts land after the strip does.
  const stripTop = async () => {
    let last = null;
    for (let tries = 0; tries < 20; tries += 1) {
      const now = Math.round(await page.locator('[data-boxes-tabs]').evaluate((one) => one.getBoundingClientRect().top));
      if (now === last) return now;
      last = now;
      await page.waitForTimeout(150);
    }
    return last;
  };
  const onRecipes = await stripTop();
  record((await page.getByText('Shown on', { exact: false }).count()) === 0, "a catalog's page no longer lists the boxes it is shown on");
  /*
   * Under the tabs the rail is part of the page: no fill of its own. What the
   * tab is comes first, as text where the boxes table starts on the other tab,
   * and the rail's title under it.
   */
  const rail = await page.evaluate(() => {
    const strip = document.querySelector('[data-boxes-tabs]').getBoundingClientRect();
    const aside = document.querySelector('aside');
    const title = [...aside.querySelectorAll('p')].find((one) => /recipe catalogs/i.test(one.textContent));
    const intro = document.querySelector('[data-recipes-intro]')?.getBoundingClientRect() ?? null;
    return {
      fill: getComputedStyle(aside).backgroundColor,
      below: intro === null ? null : Math.round(intro.top - strip.bottom),
      titleUnder: intro === null ? null : Math.round(title.getBoundingClientRect().top - intro.bottom),
      left: Math.round(aside.getBoundingClientRect().left - strip.left),
    };
  });
  record(/rgba\(0, 0, 0, 0\)|transparent/.test(rail.fill), `the recipe catalogs rail has no background of its own (${rail.fill})`);
  record(rail.left === 0, `and starts where the tabs start (${rail.left}px off)`);
  record((await page.locator('aside button[aria-label="Recipes"], aside [aria-label*="Recipes"]').count()) === 0, 'the recipe catalogs title has no (?) beside it');
  const introText = (await page.locator('[data-recipes-intro]').innerText().catch(() => '')).trim();
  record(introText.startsWith('A recipe is how something is done on a box'), `what a recipe is is said under the tabs (${introText.slice(0, 40)})`);
  record(rail.titleUnder !== null && rail.titleUnder >= 12 && rail.titleUnder <= 40, `and "Recipe catalogs" starts below it (${rail.titleUnder}px)`);
  await page.locator('[data-boxes-tabs] [role="tab"]', { hasText: 'Boxes' }).click();
  await page.waitForURL(/\/admin\/boxes$/, { timeout: 10_000 }).catch(() => undefined);
  await page.locator('[data-boxes-tabs] [role="tab"][aria-selected="true"]', { hasText: 'Boxes' }).waitFor({ timeout: 20_000 }).catch(() => undefined);
  record(page.url().endsWith('/admin/boxes') && JSON.stringify(await tabs()) === JSON.stringify(['Boxes*', 'Recipes']), `and the Boxes tab goes back to the boxes (${page.url()}, ${await tabs()})`);
  const onBoxes = await stripTop();
  record(Math.abs(onBoxes - onRecipes) <= 1, `the tab strip does not move between the two tabs (${onRecipes}px, ${onBoxes}px)`);
  const tableBelow = await page.evaluate(() => {
    const strip = document.querySelector('[data-boxes-tabs]').getBoundingClientRect();
    const table = document.querySelector('[data-boxes-tabs]').nextElementSibling;
    return table ? Math.round(table.getBoundingClientRect().top - strip.bottom) : null;
  });
  record(tableBelow !== null && Math.abs(tableBelow - rail.below) <= 4,
    `the text under the tabs sits as far below the strip as the boxes table (${rail.below}px, ${tableBelow}px)`);

  /* The local box's page: the catalog ticked, one recipe Always, one Hide. */
  await page.goto(`${BASE}/admin/boxes/local`, { waitUntil: 'domcontentloaded' });
  record(await drawn(page, 'the local box'), "the local box's page opens");
  /* A box's page has the section menu Agent Settings has, down its left: one entry per card. */
  const sectionMenu = page.locator('[data-testid="section-menu"]');
  await sectionMenu.waitFor({ timeout: 20_000 }).catch(() => undefined);
  const entries = await sectionMenu.locator('a, button').evaluateAll((all) => all.map((one) => one.textContent.trim()).filter(Boolean));
  const leftOf = await page.evaluate(() => {
    const nav = document.querySelector('[data-testid="section-menu"]');
    const card = document.querySelector('[data-box-recipes]');
    return nav && card ? nav.getBoundingClientRect().right <= card.getBoundingClientRect().left : false;
  });
  record(['Details', 'Recipes', 'Sessions'].every((one) => entries.includes(one)) && leftOf,
    `the box's page lists its cards in a menu on the left (${JSON.stringify(entries)}, left of the cards: ${leftOf})`);
  const card = page.locator('[data-box-recipes]');
  await card.waitFor({ timeout: 20_000 });
  /* Edit recipes is smaller than the card's own Save, and the rows are written at the page's row size, not its body size. */
  const sizes = await card.evaluate((held) => {
    const box = (one) => one && one.getBoundingClientRect();
    const edit = box(held.querySelector('[data-edit-recipes]'));
    const save = [...held.querySelectorAll('button')].find((one) => /save recipes/i.test(one.textContent));
    const name = held.querySelector('[data-grants="recipe catalogs"] [data-grant-name]');
    return { edit: edit && Math.round(edit.height), save: save && Math.round(box(save).height), font: name && parseFloat(getComputedStyle(name).fontSize), body: parseFloat(getComputedStyle(document.body).fontSize) };
  });
  record(sizes.edit !== null && sizes.save !== null && sizes.edit < sizes.save, `Edit recipes is a smaller button than Save recipes (${sizes.edit}px, ${sizes.save}px)`);
  record(sizes.font !== null && sizes.font < 16, `a catalog's name is drawn at row size (${sizes.font}px)`);
  /* The same two grant lists an agent's settings draw for skill catalogs and skills. */
  record((await card.locator('[data-grants="recipe catalogs"]').count()) === 1 && (await card.locator('[data-grants="recipes"]').count()) === 1,
    "the box's recipes are drawn with the agent settings' grant lists");
  const tick = card.locator(`[data-grants="recipe catalogs"] [data-grant-name="${name}"] input[type="checkbox"]`);
  record((await tick.count()) === 1 && !(await tick.isChecked()), 'the catalog is a tick, unticked');
  await tick.check();
  const row = (title) => card.locator(`[data-grants="recipes"] [data-grant-name^="${title}"] [data-tool-state]`);
  await row('Start Docker').waitFor({ timeout: 5_000 });
  record((await row('Start Docker').getAttribute('data-tool-state')) === 'offer', 'a recipe in a ticked catalog starts at Offer');
  await row('Start Docker').click();
  record((await row('Start Docker').getAttribute('data-tool-state')) === 'always', 'a press marks it Always');
  await row('Registry mirror').click();
  await row('Registry mirror').click();
  record((await row('Registry mirror').getAttribute('data-tool-state')) === 'hide', 'and two press another to Hide');
  await card.locator('[data-box-recipes-save]').click();
  await page.waitForTimeout(1000);

  const held = (
    await graphql(`{ boxRecipeGrants(boxId: "local") { catalogIds recipes { recipe { id } visibility } } }`)
  ).boxRecipeGrants;
  const markOf = (id) => held.recipes.find((one) => one.recipe.id === id)?.visibility;
  record(held.catalogIds.includes(catalog.id), 'saved, the box is given the catalog');
  record(markOf(docker.id) === 'ALWAYS' && markOf(mirror.id) === 'HIDE', `and the marks are kept (${markOf(docker.id)}, ${markOf(mirror.id)})`);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await card.waitFor({ timeout: 20_000 });
  await row('Start Docker').waitFor({ timeout: 10_000 });
  record((await row('Start Docker').getAttribute('data-tool-state')) === 'always', 'and drawn again after a reload');
} finally {
  await sweep();
}

await finish(browser);
