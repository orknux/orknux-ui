/**
 * A recipe built on another, with a parameter, filled on an agent's settings
 * and read back as the agent would be handed it.
 *
 * A parent recipe is made over GraphQL; the child is written on its own page:
 * Based on the parent, a required text parameter `check_user`, and text that
 * uses it. Saved, the page draws the parent's text above the child's,
 * read-only. A scratch box at a .invalid address carries a label the scratch
 * agent holds; the agent's settings list `check_user` under Boxes with its
 * label, a value is typed and the form saved, and Preview as this agent shows
 * the parent's text, the child's under its name, and the value in place.
 * Removes what it made, sweeping what a killed run left behind.
 */
import { BASE, WORKSPACE, open, record, drawn, finish, shot, chooseOption } from './suite/harness.mjs';

const PREFIX = 'paramCheck';
const LABEL = 'param-check';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1200 } });

const sweep = async () => {
  const boxes = (await graphql('query { boxes { id name } }')).boxes;
  for (const one of boxes.filter((b) => b.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteBox(id: $id) }', { id: one.id }).catch(() => undefined);
  }
  // Children before parents: a parent with children is refused.
  for (let round = 0; round < 3; round += 1) {
    const recipes = (await graphql('query { boxRecipes { id name } }')).boxRecipes;
    for (const one of recipes.filter((r) => r.name.startsWith(PREFIX))) {
      await graphql('mutation ($id: ID!) { deleteBoxRecipe(id: $id) }', { id: one.id }).catch(() => undefined);
    }
  }
  const agents = (await graphql('query ($w: ID!) { workspaceAgents(workspaceId: $w, size: 200) { content { id name } } }', { w: WORKSPACE }))
    .workspaceAgents.content;
  for (const one of agents.filter((a) => a.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteAgent(id: $id) }', { id: one.id }).catch(() => undefined);
  }
};
await sweep().catch(() => undefined);

const stamp = Date.now();
const general = (await graphql('query { boxRecipeCatalogs { id isDefault } }')).boxRecipeCatalogs.find((c) => c.isDefault);
const parentName = `${PREFIX} Chromium ${stamp}`;
const childName = `${PREFIX} Open reddit ${stamp}`;
const parent = (
  await graphql('mutation ($i: BoxRecipeInput!) { createBoxRecipe(input: $i) { id key } }', {
    i: { catalogId: general.id, name: parentName, content: 'Open the session on the Playwright image.' },
  })
).createBoxRecipe;
const child = (
  await graphql('mutation ($i: BoxRecipeInput!) { createBoxRecipe(input: $i) { id key } }', {
    i: { catalogId: general.id, name: childName, content: '' },
  })
).createBoxRecipe;

// The child, written on its own page.
await page.goto(`${BASE}/admin/recipes/${child.id}`, { waitUntil: 'domcontentloaded' });
const basedOn = page.locator('[data-recipe-based-on]');
const editorReady = await basedOn.waitFor({ timeout: 15_000 }).then(() => true, () => false);
record(editorReady, 'the recipe page has a Based on picker');
let previewText = '';
if (editorReady) {
  await chooseOption(page, '[data-recipe-based-on]', parent.key);
  await page.locator('[data-recipe-parameter-add]').click();
  await page.locator('[data-recipe-parameter] [data-parameter-name]').last().fill('check_user');
  await page.getByLabel('Label, as an agent’s settings show it').last().fill('Reddit user');
  await page.locator('[data-recipe-parameter]').last().getByLabel('Required').check();
  await page.getByLabel('Recipe text').fill('Log in as {{param:check_user}}.');
  await page.locator('[data-recipe-save]').click();
  const inherited = page.locator('[data-recipe-inherited]');
  record(await inherited.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'saved, the parent\'s text is drawn above the child\'s');
  record((await inherited.innerText()).includes('Open the session on the Playwright image.'), 'and it is the parent\'s text');
  await page.screenshot({ path: shot('recipe-parameters-editor.png') });

  // A box and an agent to read it.
  const box = (
    await graphql('mutation ($i: BoxInput!) { createBox(input: $i) { id name } }', {
      i: { name: `${PREFIX}Box${stamp}`, label: LABEL, address: 'https://param-check.invalid', token: 'x' },
    })
  ).createBox;
  const agent = (
    await graphql('mutation ($i: CreateAgentInput!) { createAgent(input: $i) { id } }', {
      i: { workspaceId: WORKSPACE, name: `${PREFIX}${stamp}`, type: 'LLM', boxLabels: [LABEL] },
    })
  ).createAgent;

  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents/${agent.id}/settings`, { waitUntil: 'domcontentloaded' });
  record(await drawn(page, "the agent's settings"), "the agent's settings open");
  const slot = page.locator('[data-recipe-variable="check_user"]');
  const listed = await slot.waitFor({ timeout: 15_000 }).then(() => true, () => false);
  record(listed, 'the parameter is listed under Boxes on the agent\'s settings');
  if (listed) {
    record((await slot.innerText()).includes('Reddit user'), 'with its label');
    await slot.locator('[data-recipe-variable-typed="check_user"]').fill('check_bot');
    // The preview reads what is saved, so wait for the save to land.
    const saved = page.waitForResponse((answer) => answer.url().includes('/graphql') && answer.request().postData()?.includes('updateAgent') === true, { timeout: 10_000 }).catch(() => undefined);
    await page.getByRole('button', { name: 'Save Changes' }).first().click();
    await saved;
    const pick = page.locator('[data-agent-recipe-preview-pick]');
    await pick.scrollIntoViewIfNeeded();
    await chooseOption(page, '[data-agent-recipe-preview-pick]', child.id);
    const preview = page.locator('[data-agent-recipe-preview-text]');
    await preview.waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => document.querySelector('[data-agent-recipe-preview-text]')?.textContent?.includes('check_bot'), null, { timeout: 10_000 }).catch(() => undefined);
    previewText = (await preview.innerText()).replace(/\s+/g, ' ');
    await preview.scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot('recipe-parameters-preview.png') });
  }
  await graphql('mutation ($id: ID!) { deleteBox(id: $id) }', { id: box.id }).catch(() => undefined);
}
record(previewText.includes('Open the session on the Playwright image.'), `the preview starts with the parent's text (${previewText.slice(0, 120)})`);
record(previewText.includes(childName), 'then the child\'s under its name');
record(previewText.includes('Log in as check_bot.'), 'with the value typed on the agent\'s settings in place');

await sweep();
await finish(browser);
