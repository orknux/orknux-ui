/**
 * An empty skill or memory catalog says so once.
 *
 * Both pages wrote it twice - "Nothing in <catalog> yet" above the list and
 * "No skills in this catalog yet." in it - and Memory a third time under it,
 * "No memories" beside the page buttons. The list's own sentence is the one
 * kept: it is where the cards would be.
 *
 * Makes an empty catalog of each kind and deletes them.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const stamp = Date.now();
const skills = (await graphql('mutation ($w: ID!, $n: String!) { createSkillCatalog(workspaceId: $w, name: $n) { id } }', { w: WORKSPACE, n: `zz empty skills ${stamp}` })).createSkillCatalog;
const memories = (await graphql('mutation ($w: ID!, $n: String!) { createMemoryCatalog(workspaceId: $w, name: $n) { id } }', { w: WORKSPACE, n: `zz empty memories ${stamp}` })).createMemoryCatalog;

/* Every sentence on the page that says the catalog is empty, by what it says. */
const empties = () => page.evaluate(() => {
  const said = /nothing in .* yet|no skills in this catalog|nothing written down here|^no memories$/i;
  return [...document.querySelectorAll('main p, main span, p')]
    .filter((one) => one.children.length === 0 && said.test(one.textContent.trim()))
    .map((one) => one.textContent.trim())
    .filter((text, at, all) => all.indexOf(text) === at);
});

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/skills?catalog=${skills.id}`, { waitUntil: 'domcontentloaded' });
  await page.getByText('No skills in this catalog yet.').waitFor({ timeout: 20_000 }).catch(() => undefined);
  const onSkills = await empties();
  record(onSkills.length === 1 && onSkills[0] === 'No skills in this catalog yet.', `an empty skill catalog says so once (${JSON.stringify(onSkills)})`);

  await page.goto(`${BASE}/workspace/${WORKSPACE}/memory?catalog=${memories.id}`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Nothing written down here yet.').waitFor({ timeout: 20_000 }).catch(() => undefined);
  const onMemory = await empties();
  record(onMemory.length === 1 && onMemory[0] === 'Nothing written down here yet.', `an empty memory catalog says so once (${JSON.stringify(onMemory)})`);
} finally {
  await graphql('mutation ($id: ID!) { deleteSkillCatalog(id: $id) }', { id: skills.id }).catch(() => undefined);
  await graphql('mutation ($id: ID!) { deleteMemoryCatalog(id: $id) }', { id: memories.id }).catch(() => undefined);
}

await finish(browser);
