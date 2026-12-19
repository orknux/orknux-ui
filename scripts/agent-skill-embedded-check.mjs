/**
 * A skill's third mark, Embedded: its whole page written into the agent's
 * instructions, so it is in force with nothing to load.
 *
 * The control cycles Offer, Always, Embedded, Hide. What this measures is what
 * could be wrong without anybody noticing: that the press after Always reads
 * Embedded rather than Hide, that an embedded row says how many characters it
 * writes into every system turn - its page less the frontmatter, the number
 * the server counts against its cap - and that the save stores it as Embedded
 * and not also as Always, since a skill holds one of the two.
 *
 * It makes its own catalog, skill and agent, drives the form, and removes them.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

/** Nobody's catalog is called this. The sweep is by prefix. */
const MARK = `zzEmbedded${Date.now()}`;
/** The page below its frontmatter: what Embedded writes out, and so what the row counts. */
const BODY = `# ${MARK}\n\nAnswer in one line, and never in a table.`;

const { browser, page, graphql } = await open();

const catalogId = (
  await graphql(
    `mutation ($workspaceId: ID!, $name: String!) {
       createSkillCatalog(workspaceId: $workspaceId, name: $name) { id name }
     }`,
    { workspaceId: WORKSPACE, name: MARK },
  )
).createSkillCatalog.id;

const skill = (
  await graphql(
    `mutation ($input: CreateSkillInput!) { createSkill(input: $input) { id key name } }`,
    {
      input: {
        workspaceId: WORKSPACE,
        catalogId,
        name: `${MARK} page`,
        content: [`---`, `name: ${MARK} page`, `description: One line.`, `---`, ``, BODY].join('\n'),
      },
    },
  )
).createSkill;

const agent = (
  await graphql(
    `mutation ($input: CreateAgentInput!) { createAgent(input: $input) { id name } }`,
    { input: { workspaceId: WORKSPACE, name: `${MARK} agent`, type: 'LLM' } },
  )
).createAgent;

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents/${agent.id}/settings`, { waitUntil: 'networkidle' });

  const skills = page.locator('[data-grants="skills"]');
  await skills.waitFor({ state: 'visible', timeout: 15000 });

  const catalogs = page.locator('[data-grants="skill catalogs"]');
  await catalogs.locator(`[data-grant-name="${MARK}"] input[type="checkbox"]`).check();

  const row = skills.locator(`[data-grant-name="${MARK} page"]`);
  const state = row.locator('[data-tool-state]').first();
  const size = row.locator(`[data-embedded-size="${skill.key}"]`);
  record((await state.getAttribute('data-tool-state')) === 'offer', 'granting the catalog offers the skill');
  record((await size.count()) === 0, 'an offered skill shows no size');

  /* Offer -> Always -> Embedded, a press each. */
  await state.click();
  record((await state.getAttribute('data-tool-state')) === 'always', 'a press marks it Always');
  await state.click();
  record((await state.getAttribute('data-tool-state')) === 'embed', 'the next press marks it Embedded, not Hide');
  record((await state.textContent())?.trim() === 'Embedded', 'and the control says Embedded');

  /* The size beside it: the page less its frontmatter, in characters. */
  const said = (await size.textContent().catch(() => '')) ?? '';
  record(said.includes(String(BODY.length)), `an embedded skill shows its size, ${BODY.length} characters (${said})`);

  await page.getByRole('button', { name: /save changes/i }).first().click();
  await page.waitForTimeout(1200);

  const saved = (
    await graphql(`query ($id: ID!) { agent(id: $id) { requiredSkills embeddedSkills } }`, { id: agent.id })
  ).agent;
  record(saved.embeddedSkills.includes(skill.key), 'the Embedded mark is stored by the skill id');
  record(!saved.requiredSkills.includes(skill.key), 'and not as Always as well');

  /* Embedded -> Hide: out of reach, and the size goes with the mark. */
  await state.click();
  record((await state.getAttribute('data-tool-state')) === 'hide', 'a press after Embedded hides it');
  record((await size.count()) === 0, 'and its size is no longer shown');
} finally {
  await graphql('mutation ($id: ID!) { deleteAgent(id: $id) }', { id: agent.id }).catch(() => {});
  await graphql('mutation ($id: ID!) { deleteSkill(id: $id) }', { id: skill.id }).catch(() => {});
  await graphql('mutation ($id: ID!) { deleteSkillCatalog(id: $id) }', { id: catalogId }).catch(() => {});
}

await finish(browser);
