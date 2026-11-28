/**
 * A box label on an agent's settings carries a way to the box behind it.
 *
 * The rows of the Boxes grant are labels, and a label is a group of boxes: a
 * label one box carries links to that box's page, a label several carry links
 * to the list of boxes, where the label column says which. An administrator's
 * pages, so the check signs in as one; somebody else sees the rows unlinked.
 *
 * Makes three scratch boxes under `.invalid` addresses and a scratch agent,
 * and removes them, sweeping what a killed run left behind.
 */
import { BASE, WORKSPACE, open, record, drawn, finish } from './suite/harness.mjs';

const AGENT = 'boxLinkScratch_';
const BOX = 'boxLinkScratchBox';
const ONE = 'box-link-one';
const MANY = 'box-link-many';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const scratchBoxes = async () => (await graphql(`{ boxes { id name } }`)).boxes.filter((one) => one.name.startsWith(BOX));
const sweep = async () => {
  for (const one of await scratchBoxes()) await graphql(`mutation ($id: ID!) { deleteBox(id: $id) }`, { id: one.id }).catch(() => {});
  const agents = (
    await graphql(
      `query ($w: ID!, $s: String) { workspaceAgents(workspaceId: $w, page: 0, size: 50, search: $s) { content { id name } } }`,
      { w: WORKSPACE, s: AGENT },
    )
  ).workspaceAgents.content.filter((one) => one.name.startsWith(AGENT));
  for (const one of agents) await graphql(`mutation ($id: ID!) { deleteAgent(id: $id) }`, { id: one.id }).catch(() => {});
};
await sweep();

const made = async (name, label) =>
  (
    await graphql(`mutation ($input: BoxInput!) { createBox(input: $input) { id } }`, {
      input: { name, label, address: `http://${name.toLowerCase()}.invalid:8090`, token: null },
    })
  ).createBox;
const lone = await made(`${BOX}Lone`, ONE);
await made(`${BOX}A`, MANY);
await made(`${BOX}B`, MANY);

const agent = (
  await graphql(`mutation ($w: ID!, $n: String!) { createAgent(input: { workspaceId: $w, name: $n, type: LLM }) { id } }`, {
    w: WORKSPACE,
    n: `${AGENT}${Date.now()}`,
  })
).createAgent;

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents/${agent.id}/settings`, { waitUntil: 'domcontentloaded' });
  record(await drawn(page, "the agent's settings"), "the agent's settings open");
  const grant = page.locator('[data-box-grant]');
  await grant.waitFor({ timeout: 20_000 });

  const linkOf = async (label) => {
    const link = grant.locator(`[data-grant-name="${label}"] [data-grant-link]`);
    await link.waitFor({ timeout: 10_000 }).catch(() => undefined);
    return (await link.count()) === 1 ? link.getAttribute('href') : null;
  };
  const single = await linkOf(ONE);
  record(single === `/admin/boxes/${lone.id}`, `a label one box carries links to that box (${single})`);
  const shared = await linkOf(MANY);
  record(shared === '/admin/boxes', `a label several boxes carry links to the list of boxes (${shared})`);
  // The link sits beside the tick, not inside it: following it must not grant the label.
  const tick = grant.locator(`[data-grant-name="${ONE}"] input[type="checkbox"]`);
  record((await tick.count()) === 1 && !(await tick.isChecked()), 'and the label is still unticked beside it');
} finally {
  await sweep();
}

await finish(browser);
