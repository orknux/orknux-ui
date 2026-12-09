/**
 * A recipe's page says what uses it: under Used by, the recipe extending it,
 * the box offering it with its mark, and the agent meeting it on that box, in
 * its workspace - each a link to its own page. A recipe nothing reaches says so.
 *
 * Scratch everything: a catalog granted only to a scratch box at a .invalid
 * address (nothing is opened on it), a recipe marked Always there and one
 * extending it, and an agent holding the box's label. Swept before and after.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'usedByCheck';
const LABEL = 'used-by-check';
const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1100 } });

const sweep = async () => {
  for (const one of (await graphql('query { boxes { id name } }')).boxes.filter((b) => b.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteBox(id: $id) }', { id: one.id }).catch(() => undefined);
  }
  // Children first: a recipe extended by another is refused deletion.
  const recipes = (await graphql('query { boxRecipes { id name } }')).boxRecipes.filter((r) => r.name.startsWith(PREFIX));
  for (const one of [...recipes].sort((a, b) => b.name.length - a.name.length)) {
    await graphql('mutation ($id: ID!) { deleteBoxRecipe(id: $id) }', { id: one.id }).catch(() => undefined);
  }
  for (const one of (await graphql('query { boxRecipeCatalogs { id name } }')).boxRecipeCatalogs.filter((c) => c.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteBoxRecipeCatalog(id: $id) }', { id: one.id }).catch(() => undefined);
  }
  const agents = (await graphql('query ($w: ID!) { workspaceAgents(workspaceId: $w, size: 200) { content { id name } } }', { w: WORKSPACE })).workspaceAgents.content;
  for (const one of agents.filter((a) => a.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteAgent(id: $id) }', { id: one.id }).catch(() => undefined);
  }
};

const rows = () => page.locator('[data-recipe-used-by] [data-recipe-use]').evaluateAll((all) =>
  all.map((one) => `${one.getAttribute('data-recipe-use')}|${one.textContent.replace(/\s+/g, ' ').trim()}`));

await sweep();
try {
  const stamp = Date.now();
  const box = (await graphql('mutation ($i: BoxInput!) { createBox(input: $i) { id name } }', {
    i: { name: `${PREFIX}Box${stamp}`, label: LABEL, address: 'https://used-by-check.invalid', token: 'x' },
  })).createBox;
  const catalog = (await graphql('mutation ($n: String!) { createBoxRecipeCatalog(name: $n) { id } }', { n: `${PREFIX} ${stamp}` })).createBoxRecipeCatalog;
  const parent = (await graphql('mutation ($i: BoxRecipeInput!) { createBoxRecipe(input: $i) { id key } }', {
    i: { catalogId: catalog.id, name: `${PREFIX} Start Docker`, content: 'Run wait-for-docker first.', description: 'How Docker starts here' },
  })).createBoxRecipe;
  const child = (await graphql('mutation ($i: BoxRecipeInput!) { createBoxRecipe(input: $i) { id } }', {
    i: { catalogId: catalog.id, name: `${PREFIX} Start Docker on ARM`, content: 'Then set the platform.', extendsKey: parent.key },
  })).createBoxRecipe;
  await graphql('mutation ($b: ID!, $c: [ID!]!, $a: [ID!]!) { setBoxRecipeGrants(boxId: $b, catalogIds: $c, always: $a, hidden: []) { boxId } }', {
    b: box.id, c: [catalog.id], a: [parent.id],
  });
  const agent = (await graphql('mutation ($i: CreateAgentInput!) { createAgent(input: $i) { id } }', {
    i: { workspaceId: WORKSPACE, name: `${PREFIX}Agent${stamp}`, type: 'LLM', boxLabels: [LABEL] },
  })).createAgent;

  await page.goto(`${BASE}/admin/recipes/${parent.id}`, { waitUntil: 'domcontentloaded' });
  // Folded at first, saying how many: the details panel keeps its foot in view.
  const toggle = page.locator('[data-recipe-used-by-toggle]');
  await toggle.waitFor({ timeout: 20_000 });
  record(
    (await toggle.getAttribute('aria-expanded')) === 'false' && (await page.locator('[data-recipe-used-by] [data-recipe-use]').count()) === 0,
    'Used by is folded when the recipe opens',
  );
  record(/Used by\s*3/.test((await toggle.innerText()).replace(/\s+/g, ' ')), `and its heading says how many use it (${(await toggle.innerText()).replace(/\s+/g, ' ')})`);
  await toggle.click();
  await page.waitForSelector('[data-recipe-used-by] [data-recipe-use]', { timeout: 20_000 });
  await page.waitForTimeout(300);
  const listed = await rows();
  console.log(listed.join('\n'));
  record(listed.some((one) => one.startsWith('RECIPE|') && one.includes(`${PREFIX} Start Docker on ARM`) && /recipe extending it/.test(one)), 'the recipe extending it is listed');
  record(listed.some((one) => one.startsWith('BOX|') && one.includes(box.name) && /box · Always/.test(one)), 'the box offering it, with its mark');
  record(listed.some((one) => one.startsWith('AGENT|') && one.includes(`${PREFIX}Agent${stamp}`) && /agent · Always · in \S/.test(one)), 'the agent meeting it, in its workspace');
  await page.locator('[data-recipe-used-by]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: shot('recipe-used-by.png') });

  await page.click(`[data-recipe-use="AGENT"][data-recipe-use-name="${PREFIX}Agent${stamp}"]`);
  await page.waitForURL(`**/agents/${agent.id}/settings`, { timeout: 10_000 }).catch(() => undefined);
  record(page.url().includes(`/workspace/${WORKSPACE}/agents/${agent.id}/settings`), `the agent's row opens its settings (${new URL(page.url()).pathname})`);

  await page.goto(`${BASE}/admin/recipes/${child.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-recipe-used-by-toggle]', { timeout: 20_000 });
  await page.locator('[data-recipe-used-by-toggle]').click();
  await page.waitForTimeout(300);
  // The child is in the same granted catalog, so the box and the agent meet it too - but nothing extends it.
  const childRows = await rows();
  record(!childRows.some((one) => one.startsWith('RECIPE|')), 'a recipe nothing extends lists no recipe');
} finally {
  await sweep();
}
await finish(browser);
