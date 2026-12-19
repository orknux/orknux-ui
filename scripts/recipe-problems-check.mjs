/**
 * A problem in a recipe's text found where it stands: underlined in the text
 * itself, listed under it by the text it is about rather than by a line
 * number - the text wraps, so a line number named a row nobody could count -
 * and a press on it scrolls the editor to it and selects it.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 900 } });

const stamp = Date.now();
let recipeId = null;
let catalogId = null;

try {
  ({ createBoxRecipeCatalog: { id: catalogId } } = await graphql('mutation($n: String!) { createBoxRecipeCatalog(name: $n) { id } }', { n: `zz problems ${stamp}` }));
  // Eighty lines of text, long enough to wrap, and a secret written into it near the end.
  const filler = Array.from({ length: 80 }, (_, i) => `${i + 1}. Step ${i + 1} of the build, explained at a length that wraps on any screen this editor is drawn on.`).join('\n');
  const content = `${filler}\nUse the token {{param:deploy_token}} to push.`;
  ({ createBoxRecipe: { id: recipeId } } = await graphql(
    'mutation($i: BoxRecipeInput!) { createBoxRecipe(input: $i) { id } }',
    { i: { catalogId, name: `zz problems ${stamp}`, content, parameters: [{ name: 'deploy_token', kind: 'SECRET' }] } },
  ));

  await page.goto(`${BASE}/admin/recipes/${recipeId}`, { waitUntil: 'domcontentloaded' });
  const problem = page.locator('[data-recipe-text-problem]').first();
  await problem.waitFor({ timeout: 20_000 }).catch(() => undefined);
  const label = ((await problem.textContent().catch(() => '')) ?? '').trim();
  record(label.includes('{{param:deploy_token}}'), `the problem is named by the text it is about (${label})`);

  const underlined = await page.evaluate(() =>
    [...document.querySelectorAll('pre span')].some((one) => one.textContent === '{{param:deploy_token}}' && /wavy/.test(getComputedStyle(one).textDecorationStyle + getComputedStyle(one).textDecoration)),
  );
  record(underlined, 'and it is underlined where it stands in the text');

  const area = page.locator('textarea[aria-label="Recipe text"]');
  const before = await area.evaluate((one) => one.scrollTop);
  await problem.click();
  await page.waitForTimeout(300);
  const after = await area.evaluate((one) => ({
    top: one.scrollTop,
    selected: one.value.slice(one.selectionStart, one.selectionEnd),
    height: one.clientHeight,
    scrollHeight: one.scrollHeight,
  }));
  record(after.selected === '{{param:deploy_token}}', `a press selects it (${after.selected})`);
  record(after.top > before && after.top > after.scrollHeight - after.height * 3, `and scrolls the editor down to it (${before} -> ${after.top} of ${after.scrollHeight})`);
} finally {
  if (catalogId !== null) await graphql('mutation($id: ID!) { deleteBoxRecipeCatalog(id: $id) }', { id: catalogId }).catch(() => undefined);
}

await finish(browser);
