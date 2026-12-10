/**
 * A box recipe's {{var:name}} slots are filled on the agent's settings.
 *
 * A box under a label of its own shows a recipe with two slots. Ticking the
 * label on an agent's form - before anything is saved - draws the recipe's row
 * under Boxes with its parameters folded under it; unfolded, there is a row per
 * slot, inside the recipe that asks for it; picking a secret for one and
 * saving stores it by catalog and name, the row says the environment variable
 * it is set as, and after a reload the pick is still there with what the
 * secret holds nowhere on the page.
 *
 * Makes its own box, recipe catalog, recipe, variable catalog, secret and
 * agent, and removes them.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

/** A box's recipes are folded under their heading until asked for; open every one. */
const unfoldRecipes = async () => {
  const folds = page.locator('[data-agent-box-recipes] [data-grant-fold][aria-expanded="false"]');
  await folds.first().waitFor({ timeout: 15_000 }).catch(() => undefined);
  for (let left = await folds.count(); left > 0; left = await folds.count()) await folds.first().click();
};

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const stamp = Date.now();
const LABEL = `zzrecipevars${stamp}`;
const SECRET = `rv-secret-${stamp}`;
const NAME = `RV_TOKEN_${stamp}`;
const CATALOG = `zz recipe vars ${stamp}`;

const box = (await graphql(`mutation ($input: BoxInput!) { createBox(input: $input) { id } }`, {
  input: { name: `zz recipe vars box ${stamp}`, label: LABEL, address: 'http://recipe-vars-check.invalid:8090', token: null },
}))?.createBox;
const recipeCatalog = (await graphql('mutation($n: String!) { createBoxRecipeCatalog(name: $n) { id } }', { n: `zz recipe vars ${stamp}` }))
  ?.createBoxRecipeCatalog;
const recipe = (await graphql('mutation($i: BoxRecipeInput!) { createBoxRecipe(input: $i) { id } }', {
  i: { catalogId: recipeCatalog?.id, name: `Pushing ${stamp}`, content: 'Push with https://x:{{var:git_token}}@github.com/{{var:repo}}.git' },
}))?.createBoxRecipe;
await graphql('mutation($b: ID!, $c: [ID!]!) { setBoxRecipeGrants(boxId: $b, catalogIds: $c, always: [], hidden: []) { boxId } }', {
  b: box?.id, c: [recipeCatalog?.id],
});
const catalog = (await graphql('mutation($w: ID!, $n: String!) { createVariableCatalog(workspaceId: $w, name: $n) { id } }', { w: WORKSPACE, n: CATALOG }))
  ?.createVariableCatalog;
const variable = (await graphql('mutation($i: CreateVariableInput!) { createVariable(input: $i) { id } }', {
  i: { workspaceId: WORKSPACE, catalogId: catalog?.id, name: NAME, type: 'STRING', kind: 'SECRET', value: SECRET },
}))?.createVariable;
const agent = (await graphql('mutation ($w: ID!, $n: String!) { createAgent(input: { workspaceId: $w, name: $n, type: LLM }) { id } }', {
  w: WORKSPACE, n: `zz recipe vars agent ${stamp}`,
}))?.createAgent;

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents/${agent.id}/settings`, { waitUntil: 'domcontentloaded' });
  const grant = page.locator('[data-box-grant]');
  await grant.waitFor({ timeout: 20_000 }).catch(() => undefined);
  const RECIPE = `Pushing ${stamp}`;
  const under = page.locator(`[data-agent-recipe-parameters="${RECIPE}"]`);
  const toggle = page.locator(`[data-agent-recipe-parameters-toggle="${RECIPE}"]`);
  const block = under.locator('[data-recipe-variables]');
  record((await page.locator('[data-recipe-variables]').count()) === 0, 'an agent holding no box label has no recipe variables to set');

  await grant.locator(`[data-grant-name="${LABEL}"] input[type="checkbox"]`).check({ timeout: 10_000 }).catch(() => undefined);
  await unfoldRecipes();
  await toggle.waitFor({ timeout: 10_000 }).catch(() => undefined);
  record(
    (await block.count()) === 0 && /0 of 2 set/.test(await toggle.innerText().catch(() => '')),
    `ticking the label draws the recipe with its parameters folded, counted (${await toggle.innerText().catch(() => '')})`,
  );
  await toggle.click().catch(() => undefined);
  await block.waitFor({ timeout: 10_000 }).catch(() => undefined);
  const slots = await block.locator('[data-recipe-variable]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-recipe-variable')));
  record(JSON.stringify(slots) === '["git_token","repo"]', `unfolded, a row per slot of the recipe, under the recipe (${JSON.stringify(slots)})`);
  const token = block.locator('[data-recipe-variable="git_token"]');

  await token.getByRole('button', { name: 'Variable for git_token' }).click().catch(() => undefined);
  await page.getByRole('combobox').last().fill(NAME).catch(() => undefined);
  await page.getByRole('option', { name: new RegExp(NAME) }).first().click().catch(() => undefined);
  record((await token.innerText().catch(() => '')).includes('set as $GIT_TOKEN'), 'a secret picked says the environment variable it is set as');

  await page.getByRole('button', { name: 'Save Changes' }).click().catch(() => undefined);
  await page.waitForTimeout(1200);
  const held = (await graphql('query($id: ID!) { agent(id: $id) { recipeVariables { parameter catalog variable kind } } }', { id: agent.id }))?.agent;
  record(
    JSON.stringify(held?.recipeVariables) === JSON.stringify([{ parameter: 'git_token', catalog: CATALOG, variable: NAME, kind: 'SECRET' }]),
    `saved, the agent holds the slot by catalog and name, and nothing for the one left unset (${JSON.stringify(held?.recipeVariables)})`,
  );

  await page.reload({ waitUntil: 'domcontentloaded' });
  await unfoldRecipes();
  await toggle.waitFor({ timeout: 20_000 }).catch(() => undefined);
  record(/1 of 2 set/.test(await toggle.innerText().catch(() => '')), `after a reload the fold counts the one set (${await toggle.innerText().catch(() => '')})`);
  await toggle.click().catch(() => undefined);
  await block.waitFor({ timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
  record((await block.locator('[data-recipe-variable="git_token"]').innerText().catch(() => '')).includes(NAME), 'after a reload the row names the variable');
  record(!(await page.content()).includes(SECRET), 'and what the secret holds is nowhere on the page');

  // The rows fit the form: nothing drawn past its right edge.
  const over = await block.evaluate((node) => {
    const edge = node.getBoundingClientRect().right;
    return [...node.querySelectorAll('*')].some((child) => child.getBoundingClientRect().right > edge + 1);
  }).catch(() => true);
  record(!over, 'nothing in the rows is drawn past the form');
} finally {
  if (agent?.id) await graphql('mutation($id: ID!) { deleteAgent(id: $id) }', { id: agent.id }).catch(() => undefined);
  if (variable?.id) await graphql('mutation($id: ID!) { deleteVariable(id: $id) }', { id: variable.id }).catch(() => undefined);
  if (catalog?.id) await graphql('mutation($id: ID!) { deleteVariableCatalog(id: $id) }', { id: catalog.id }).catch(() => undefined);
  if (recipe?.id) await graphql('mutation($id: ID!) { deleteBoxRecipe(id: $id) }', { id: recipe.id }).catch(() => undefined);
  if (recipeCatalog?.id) await graphql('mutation($id: ID!) { deleteBoxRecipeCatalog(id: $id) }', { id: recipeCatalog.id }).catch(() => undefined);
  if (box?.id) await graphql('mutation($id: ID!) { deleteBox(id: $id) }', { id: box.id }).catch(() => undefined);
}

await finish(browser);
