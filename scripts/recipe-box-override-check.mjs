/**
 * One recipe on two boxes, and an agent giving its parameters: the same on
 * both by default, a box's own where it is switched to one - and a secret held
 * on the recipe itself.
 *
 *   shared  - a value given under one box is the value under the other
 *   own     - "Only on <box>" gives that box its own value, and the other box
 *             keeps the shared one; saved, the agent holds both. The switch
 *             is Overwrite, and the last box keeping the shared value cannot
 *             tick it
 *   secret  - on the recipe's page a secret parameter takes its value typed in
 *             place; saved, it is held but never sent back, and the field says
 *             it is stored. The agent's settings take no typed secret, and say
 *             the recipe holds one
 *
 * Makes two boxes, a recipe catalog, a recipe and an agent, and removes them.
 */
import { BASE, WORKSPACE, open, record, finish, drawn } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1100 } });
const stamp = Date.now();
const LABEL = `zz-override-${stamp}`;
const TYPED = `typed-secret-${stamp}`;
const made = { boxes: [], catalog: null, recipe: null, agent: null, more: [] };

const unfold = async () => {
  for (const selector of ['[data-agent-box-recipes] [data-grant-fold][aria-expanded="false"]', '[data-agent-recipe-parameters-toggle][aria-expanded="false"]']) {
    const folds = page.locator(selector);
    await folds.first().waitFor({ timeout: 15_000 }).catch(() => undefined);
    for (let left = await folds.count(); left > 0; left = await folds.count()) await folds.first().click();
  }
};
const under = (box) => page.locator(`[data-agent-box-recipes-box="${box.name}"]`);

try {
  for (const name of ['A', 'B']) {
    made.boxes.push((await graphql('mutation ($i: BoxInput!) { createBox(input: $i) { id name } }', {
      i: { name: `zz-override-${name}-${stamp}`, label: LABEL, address: `https://zz-override-${name.toLowerCase()}.invalid`, token: 'x' },
    })).createBox);
  }
  made.catalog = (await graphql(`mutation { createBoxRecipeCatalog(name: "zz override ${stamp}") { id } }`)).createBoxRecipeCatalog.id;
  made.recipe = (await graphql('mutation ($i: BoxRecipeInput!) { createBoxRecipe(input: $i) { id } }', {
    i: {
      catalogId: made.catalog,
      name: `zz override ${stamp}`,
      content: 'Clone {{param:repo}} with $PUSH_TOKEN.',
      parameters: [{ name: 'repo', label: 'Repository', kind: 'TEXT' }, { name: 'push_token', label: 'Push token', kind: 'SECRET' }],
    },
  })).createBoxRecipe.id;
  // Six more on the same boxes, so a box lists seven: more than the five its list shows before it scrolls.
  for (let more = 1; more <= 6; more += 1) {
    made.more.push((await graphql('mutation ($i: BoxRecipeInput!) { createBoxRecipe(input: $i) { id } }', {
      i: { catalogId: made.catalog, name: `zz override ${stamp} more ${more}`, content: `Step ${more}.` },
    })).createBoxRecipe.id);
  }
  for (const box of made.boxes) {
    await graphql(`mutation { setBoxRecipeGrants(boxId: "${box.id}", catalogIds: [${made.catalog}], always: [], hidden: []) { boxId } }`);
  }
  made.agent = (await graphql('mutation ($i: CreateAgentInput!) { createAgent(input: $i) { id } }', {
    i: { workspaceId: WORKSPACE, name: `zz-override-${stamp}`, type: 'LLM', boxLabels: [LABEL] },
  })).createAgent.id;

  const [a, b] = made.boxes;
  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents/${made.agent}/settings`, { waitUntil: 'domcontentloaded' });
  await drawn(page, "the agent's settings");
  await unfold();

  /* Five rows, then a scroll, and a handle to drag it taller. */
  const list = under(a).locator('[data-grant-rows]');
  const fit = await list.evaluate((box) => {
    const rows = [...box.children].filter((row) => row.getBoundingClientRect().height > 0);
    const shown = rows.filter((row) => row.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom + 1).length;
    return { rows: rows.length, shown, scrolls: box.scrollHeight > box.clientHeight + 1 };
  }).catch(() => null);
  record(fit !== null && fit.rows >= 7 && fit.shown === 5 && fit.scrolls, `rows: a box's list shows five recipes and scrolls to the rest (${JSON.stringify(fit)})`);
  record((await under(a).locator('[role="separator"]').count()) === 1, 'rows: with a handle under it to drag it taller');

  /* Shared. */
  await under(a).locator('[data-recipe-variable-typed="repo"]').fill('acme/shared');
  record((await under(b).locator('[data-recipe-variable-typed="repo"]').inputValue()) === 'acme/shared', 'shared: a value given under one box is the value under the other');

  /* A box's own. */
  const own = under(b).locator('[data-recipe-variable-own="repo"]');
  record(await own.isVisible().catch(() => false), 'own: on two boxes, each parameter offers to overwrite');
  const ownA = under(a).locator('[data-recipe-variable-own="repo"]');
  record(
    (await own.textContent({ timeout: 2_000 }).catch(() => null)) !== null && /Overwrite/.test(await own.locator('xpath=..').innerText().catch(() => '')),
    'own: the switch is called Overwrite',
  );
  record((await ownA.isEnabled()) && (await own.isEnabled()), 'own: with two boxes sharing, either may overwrite');
  await own.check();
  record(await ownA.isDisabled(), 'own: once the other box overwrites, the last box keeping the shared value cannot');
  await under(b).locator('[data-recipe-variable-typed="repo"]').fill('acme/own');
  record((await under(a).locator('[data-recipe-variable-typed="repo"]').inputValue()) === 'acme/shared', 'own: the other box keeps the shared value');

  const saved = page.waitForResponse((answer) => answer.url().includes('/graphql') && answer.request().postData()?.includes('updateAgent') === true, { timeout: 10_000 }).catch(() => undefined);
  await page.getByRole('button', { name: 'Save Changes' }).first().click();
  const answer = await saved;
  record(answer !== undefined, 'own: the agent is saved');

  const held = (await graphql(`query { agent(id: ${made.agent}) { recipeVariables { parameter literal boxRef } } }`)).agent.recipeVariables;
  const said = JSON.stringify(held);
  record(held.some((one) => one.parameter === 'repo' && one.literal === 'acme/shared' && one.boxRef === null), `own: the shared value is held for every box (${said})`);
  record(held.some((one) => one.parameter === 'repo' && one.literal === 'acme/own' && one.boxRef === b.id), 'own: and the box\'s own for that box');

  /* Read back. */
  await page.reload({ waitUntil: 'domcontentloaded' });
  await drawn(page, "the agent's settings");
  await unfold();
  record(await under(b).locator('[data-recipe-variable-own="repo"]').isChecked().catch(() => false), 'own: reopened, the box is still on its own');
  record((await under(b).locator('[data-recipe-variable-typed="repo"]').inputValue()) === 'acme/own', 'own: with its own value');

  /* A secret on the recipe itself. */
  await page.goto(`${BASE}/admin/recipes/${made.recipe}`, { waitUntil: 'domcontentloaded' });
  const field = page.locator('[data-recipe-parameter]').nth(1).locator('[data-parameter-secret]');
  record(await field.waitFor({ timeout: 15_000 }).then(() => true, () => false), 'secret: the recipe\'s secret parameter takes its value typed in place');
  await field.fill(TYPED);
  const stored = page.waitForResponse((reply) => reply.url().includes('/graphql') && reply.request().postData()?.includes('updateBoxRecipe') === true, { timeout: 10_000 }).catch(() => undefined);
  await page.locator('[data-recipe-save]').click();
  const reply = await stored;
  const replied = reply ? await reply.text() : '';
  record(replied !== '' && !replied.includes(TYPED) && replied.includes('"secretSet":true'), 'secret: saved, the answer says one is held and does not carry it');
  await page.reload({ waitUntil: 'domcontentloaded' });
  const shown = page.locator('[data-recipe-parameter]').nth(1).locator('[data-parameter-secret]');
  await shown.waitFor({ timeout: 15_000 }).catch(() => undefined);
  const placeholder = await shown.getAttribute('placeholder', { timeout: 5_000 }).catch(() => '');
  record(placeholder?.includes('Stored') === true && (await shown.inputValue()) === '', `secret: reopened, the field is empty and says one is stored (${placeholder})`);

  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents/${made.agent}/settings`, { waitUntil: 'domcontentloaded' });
  await drawn(page, "the agent's settings");
  await unfold();
  record((await page.locator('[data-recipe-variable-secret]').count()) === 0, 'secret: the agent\'s settings take no typed secret');
  const note = await under(a).locator('[data-recipe-variable="push_token"] [data-recipe-variable-otherwise]').innerText().catch(() => '');
  record(note.includes('recipe holds a secret'), `secret: and say the recipe holds one (${note})`);
} finally {
  if (made.agent !== null) await graphql(`mutation { deleteAgent(id: ${made.agent}) }`).catch(() => {});
  if (made.recipe !== null) await graphql(`mutation { deleteBoxRecipe(id: ${made.recipe}) }`).catch(() => {});
  for (const one of made.more) await graphql(`mutation { deleteBoxRecipe(id: ${one}) }`).catch(() => {});
  for (const box of made.boxes) await graphql(`mutation { deleteBox(id: "${box.id}") }`).catch(() => {});
  if (made.catalog !== null) await graphql(`mutation { deleteBoxRecipeCatalog(id: ${made.catalog}) }`).catch(() => {});
}

await finish(browser);
