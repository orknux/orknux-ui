/**
 * A tool row's last state, Blocked: after Always (and Delegate) in the row's
 * cycle and before Hide, drawn as its own state and offered by the status
 * filter. Blocked and saved, the server keeps the tool in `blockedTools` and
 * out of the grant - which is what keeps an agent from being told of it or
 * asking for it - the row reads Blocked after a reload, and one more press
 * takes it back to Hide, unblocked.
 *
 * Read off the row's `data-tool-state` and the agent the server keeps. Makes
 * a scratch workspace tool and a scratch agent and removes them, sweeping
 * what a killed run left behind.
 */
import { BASE, WORKSPACE, open, drawn, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1400 } });

const PREFIX = 'zzBlocked';
const TOOL = `zz_blocked_${Date.now()}`;

const sweep = async () => {
  const held = await graphql(
    `query($w: ID!) { workspaceAgents(workspaceId: $w, size: 200) { content { id name } } workspaceTools(workspaceId: $w, size: 200) { content { id name } } }`,
    { w: WORKSPACE },
  );
  for (const old of held.workspaceAgents.content.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
  for (const old of held.workspaceTools.content.filter((one) => one.name.startsWith('zz_blocked_'))) {
    await graphql(`mutation($id: ID!) { deleteTool(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
};
await sweep();

await graphql(`mutation($input: CreateToolInput!) { createTool(input: $input) { id } }`, {
  input: { workspaceId: WORKSPACE, name: TOOL, description: 'A scratch tool for the Blocked check.' },
});
const agent = (await graphql(`mutation($input: CreateAgentInput!) { createAgent(input: $input) { id } }`, {
  input: { workspaceId: WORKSPACE, name: `${PREFIX} ${Date.now()}`, type: 'LLM' },
})).createAgent;
const stored = async () => (await graphql(`query($id: ID!) { agent(id: $id) { tools blockedTools } }`, { id: agent.id })).agent;
const saved = async (wanted) => {
  await page.getByRole('button', { name: /^Save/ }).first().click();
  let held = null;
  for (let tries = 0; tries < 40; tries += 1) {
    held = await stored();
    if (wanted(held)) break;
    await page.waitForTimeout(250);
  }
  return held;
};

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents/${agent.id}/settings`, { waitUntil: 'domcontentloaded' });
  record(await drawn(page, "the agent's page"), "the agent's settings are on screen");
  const toggle = page.locator(`[data-grants="tools"] [data-grant-name="${TOOL}"] [data-tool-state]`);
  const there = await toggle.waitFor({ timeout: 20_000 }).then(() => true, () => false);
  record(there, 'the workspace tool has a row with a visibility control');

  const states = [];
  for (let press = 0; press < 4; press += 1) {
    await toggle.click();
    states.push(await toggle.getAttribute('data-tool-state'));
  }
  record(states.join(',') === 'offer,always,delegate,block', `from Hide it cycles Offer, Always, Delegate, Blocked (${states.join(', ')})`);
  record((await toggle.textContent())?.trim() === 'Blocked', 'and says Blocked');
  const filter = page.locator('[data-grants="tools"] [role="combobox"]').filter({ hasText: /Any status/ }).first();
  await filter.click();
  const options = (await page.locator('[role="listbox"] [role="option"]').allTextContents()).map((one) => one.trim());
  await page.keyboard.press('Escape');
  record(options.includes('Blocked'), `the status filter offers Blocked (${options.join(', ')})`);

  const blocked = await saved((held) => held.blockedTools.includes(TOOL));
  record(blocked.blockedTools.includes(TOOL) && !blocked.tools.includes(TOOL), `saved, the server keeps it blocked and out of the grant (${JSON.stringify(blocked)})`);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await toggle.waitFor({ timeout: 20_000 });
  record((await toggle.getAttribute('data-tool-state')) === 'block', 'after a reload the row reads Blocked');

  await toggle.click();
  record((await toggle.getAttribute('data-tool-state')) === 'hide', 'one more press takes it to Hide');
  const unblocked = await saved((held) => !held.blockedTools.includes(TOOL));
  record(!unblocked.blockedTools.includes(TOOL) && !unblocked.tools.includes(TOOL), `saved, it is unblocked and still not granted (${JSON.stringify(unblocked)})`);
} finally {
  await sweep();
}

await finish(browser);
