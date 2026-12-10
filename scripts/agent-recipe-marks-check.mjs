/**
 * An agent's own mark on a box's recipe, set on its settings and drawn again
 * after a reload.
 *
 * A scratch box (at a .invalid address: nothing is ever opened on it) carries
 * a label the scratch agent holds, and shows a recipe of General marked Always
 * by the box. The agent's settings list it under Boxes as Inherit, Box: Always;
 * pressed, it becomes Offer, then Always, then Hide for this agent - saved on
 * the press - and after a reload it still reads Hide, with the box's Always
 * beside it. Removes the box, the recipe and the agent, sweeping what a killed
 * run left behind.
 */
import { BASE, WORKSPACE, open, record, drawn, finish, shot } from './suite/harness.mjs';

const PREFIX = 'markCheck';
const LABEL = 'mark-check';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1100 } });

const sweep = async () => {
  const boxes = (await graphql('query { boxes { id name } }')).boxes;
  for (const one of boxes.filter((b) => b.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteBox(id: $id) }', { id: one.id }).catch(() => undefined);
  }
  const recipes = (await graphql('query { boxRecipes { id name } }')).boxRecipes;
  for (const one of recipes.filter((r) => r.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteBoxRecipe(id: $id) }', { id: one.id }).catch(() => undefined);
  }
  const agents = (await graphql('query ($w: ID!) { workspaceAgents(workspaceId: $w, size: 200) { content { id name } } }', { w: WORKSPACE }))
    .workspaceAgents.content;
  for (const one of agents.filter((a) => a.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteAgent(id: $id) }', { id: one.id }).catch(() => undefined);
  }
};
await sweep();

const stamp = Date.now();
const box = (
  await graphql('mutation ($i: BoxInput!) { createBox(input: $i) { id name } }', {
    i: { name: `${PREFIX}Box${stamp}`, label: LABEL, address: 'https://mark-check.invalid', token: 'x' },
  })
).createBox;
const general = (await graphql('query { boxRecipeCatalogs { id isDefault } }')).boxRecipeCatalogs.find((c) => c.isDefault);
const recipeName = `${PREFIX} Start Docker ${stamp}`;
const recipe = (
  await graphql('mutation ($i: BoxRecipeInput!) { createBoxRecipe(input: $i) { id } }', {
    i: { catalogId: general.id, name: recipeName, content: 'Run wait-for-docker first.', description: 'How Docker starts here' },
  })
).createBoxRecipe;
await graphql('mutation ($b: ID!, $c: [ID!]!, $a: [ID!]!) { setBoxRecipeGrants(boxId: $b, catalogIds: $c, always: $a, hidden: []) { boxId } }', {
  b: box.id,
  c: [general.id],
  a: [recipe.id],
});
const agent = (
  await graphql('mutation ($i: CreateAgentInput!) { createAgent(input: $i) { id } }', {
    i: { workspaceId: WORKSPACE, name: `${PREFIX}${stamp}`, type: 'LLM', boxLabels: [LABEL] },
  })
).createAgent;

const settings = `${BASE}/workspace/${WORKSPACE}/agents/${agent.id}/settings`;
await page.goto(settings, { waitUntil: 'domcontentloaded' });
record(await drawn(page, "the agent's settings"), "the agent's settings open");


/** Any box's recipes folded under their heading, opened. */
const unfoldRecipes = async () => {
  const folds = page.locator('[data-agent-box-recipes] [data-grant-fold][aria-expanded="false"]');
  await folds.first().waitFor({ timeout: 15_000 }).catch(() => undefined);
  for (let left = await folds.count(); left > 0; left = await folds.count()) await folds.first().click();
};

const list = page.locator(`[data-agent-box-recipes-box="${box.name}"]`);
const fold = list.locator('[data-grant-fold]');
await fold.waitFor({ timeout: 15_000 }).catch(() => undefined);
record(
  (await fold.getAttribute('aria-expanded', { timeout: 5_000 }).catch(() => null)) === 'true' && (await list.locator('[data-grant-name]').count()) > 0,
  "the box's recipes start open under their heading",
);
await fold.click();
record((await list.locator('[data-grant-name]').count()) === 0, 'and fold away when their heading is pressed');
await fold.click();
await unfoldRecipes();
const row = list.locator(`[data-grant-name="${recipeName}"]`);
const choice = row.locator('[data-grant-choice]');
const read = async () => ({
  choice: await choice.getAttribute('data-grant-choice'),
  effective: await choice.getAttribute('data-grant-effective'),
  meta: (await row.locator(`[data-agent-recipe-meta]`).innerText()).replace(/\s+/g, ' '),
});

const listed = await row.waitFor({ timeout: 15_000 }).then(() => true, () => false);
record(listed, `the box's recipe is listed under Boxes on the agent's settings (${box.name})`);
if (listed) {
  await row.scrollIntoViewIfNeeded();
  const first = await read();
  record(first.choice === 'inherit' && first.effective === 'always', `it starts at Inherit, Always as the box says (${JSON.stringify(first)})`);
  record(first.meta.includes('Box: Always'), `the box's mark is said beside it (${first.meta})`);

  // Inherit -> Offer -> Always -> Hide, each saved on the press.
  for (const wanted of ['offer', 'always', 'hide']) {
    await choice.click();
    await page.waitForFunction(
      ([sel, want]) => document.querySelector(sel)?.getAttribute('data-grant-choice') === want,
      [`[data-agent-box-recipes-box="${box.name}"] [data-grant-name="${recipeName}"] [data-grant-choice]`, wanted],
      { timeout: 10_000 },
    );
  }
  await page.screenshot({ path: shot('agent-recipe-marks.png'), fullPage: false });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await unfoldRecipes();
  await row.waitFor({ timeout: 15_000 });
  await row.scrollIntoViewIfNeeded();
  const after = await read();
  record(after.choice === 'hide' && after.effective === 'hide', `after a reload it still reads Hide for this agent (${JSON.stringify(after)})`);
  record(after.meta.includes('Box: Always') && after.meta.includes('For this agent: Hide'), `with the box's Always and the agent's Hide said (${after.meta})`);
  const box2 = await choice.boundingBox();
  record(box2 !== null && box2.width > 0 && box2.height > 0, `the control is drawn (${box2?.width}x${box2?.height})`);
  await page.screenshot({ path: shot('agent-recipe-marks-reloaded.png'), fullPage: false });

  const stored = (await graphql('query ($a: ID!) { agentBoxRecipes(agentId: $a) { recipes { name override visibility } } }', { a: agent.id }))
    .agentBoxRecipes[0].recipes.find((r) => r.name === recipeName);
  record(stored?.override === 'HIDE', `and the server holds Hide (${JSON.stringify(stored)})`);
}

await sweep();
await finish(browser);
