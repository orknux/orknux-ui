/**
 * A recipe in Admin -> Recipes is drawn close: its name, its key, one line and
 * its switches, with no "Changed ... by" line under it, and no more padding than
 * a row of controls needs - not the memory card's, sized for a page of text.
 *
 * Read off the card's box and computed padding. Makes a scratch catalog with
 * one recipe and removes it, sweeping what a killed run left behind.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const PREFIX = 'zz-recipe-card';

const sweep = async () => {
  for (const one of (await graphql('query { boxRecipeCatalogs { id name } }')).boxRecipeCatalogs.filter((c) => c.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteBoxRecipeCatalog(id: $id) }', { id: one.id }).catch(() => {});
  }
};
await sweep();
try {
  const catalog = (await graphql('mutation ($n: String!) { createBoxRecipeCatalog(name: $n) { id } }', { n: `${PREFIX} ${Date.now()}` })).createBoxRecipeCatalog.id;
  await graphql('mutation ($input: BoxRecipeInput!) { createBoxRecipe(input: $input) { id } }', {
    input: { catalogId: catalog, name: 'Card check', key: 'card-check', description: 'How to test a box', content: 'Run the tests.' },
  });
  await page.goto(`${BASE}/admin/recipes?catalog=${catalog}`, { waitUntil: 'domcontentloaded' });
  const card = page.locator('[data-recipe-card="Card check"]');
  const shown = await card.waitFor({ timeout: 20_000 }).then(() => true, () => false);
  record(shown, 'the recipe is drawn as a card');
  const look = await card.evaluate((one) => {
    const style = getComputedStyle(one);
    return { height: Math.round(one.getBoundingClientRect().height), top: parseFloat(style.paddingTop), left: parseFloat(style.paddingLeft), text: one.innerText };
  });
  record(!/Changed/.test(look.text), `it says no "Changed ... by" line (${JSON.stringify(look.text)})`);
  record(look.top <= 12 && look.left <= 16 && look.height <= 72, `and is drawn close: padding ${look.top}px by ${look.left}px, ${look.height}px tall`);
} finally {
  await sweep();
}
await finish(browser);
