/**
 * "<Agent> is working…" in a group chat, as Slack says who is typing.
 *
 * - Naming an agent with @ starts its turn, and the line above the composer
 *   says so while it works.
 * - Clicking the line opens what the agent is doing: the lookup it made, as the
 *   chat draws a call.
 * - Right-clicking it offers Open session, pointing at the agent's session,
 *   and Stop - which ends the turn: the line goes, and the answer the model
 *   would have given never lands.
 *
 * Needs a model the server calls, which looks something up and then thinks for
 * long enough to do all of that in:
 *
 *   python3 scripts/suite/group-stub.py 8233
 *
 * with ORKNUX_GROUP_STUB set to its address as the server reaches it.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_GROUP_STUB ?? 'http://localhost:8233';
/** What the stub's agent would answer after its thinking; see group-stub.py. */
const ANSWER = 'Looked it up: nothing in the scratchpad.';
const PREFIX = 'zzGroupWorking';
const stamp = Date.now();

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

/* ----------------------------------------------------------- the fixture */

async function sweep() {
  const found = await graphql(
    `query ($w: ID!) {
       modelProviders(workspaceId: $w) { id name }
       workspaceAgents(workspaceId: $w, page: 0, size: 200) { content { id name } }
       groupChats(workspaceId: $w) { id title }
     }`,
    { w: WORKSPACE },
  );
  for (const old of found.groupChats.filter((one) => one.title.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.workspaceAgents.content.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteAgent(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.modelProviders.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { removeModelProvider(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

await sweep();

const provider = (
  await graphql('mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, name: `${PREFIX}Provider${stamp}`, endpoint: STUB, secret: 'sk-scratch' },
  })
).createModelProvider;
const model = (
  await graphql('mutation ($input: CreateModelInput!) { createModel(input: $input) { id } }', {
    input: { providerId: provider.id, name: `${PREFIX}Model${stamp}`, modelId: 'stub-group', kind: 'CHAT' },
  })
).createModel;
const agent = (await graphql('mutation ($m: ID!) { createAgentForModel(modelId: $m) { id name } }', { m: model.id })).createAgentForModel;
const agentName = `${PREFIX}${stamp}`;
await graphql('mutation ($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }', {
  id: agent.id,
  input: { name: agentName, modelId: model.id },
});
const group = (
  await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}`, agents: [{ agentId: agent.id, replies: 'MENTIONED' }] },
  })
).createGroupChat;

/* --------------------------------------------------------------- driving */

async function until(what, ms) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(200);
  }
  return false;
}

await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
await page.waitForTimeout(1000);
await page.fill('[data-testid="group-chat-input"]', `@${agentName} look it up please`);
await page.keyboard.press('Escape');
await page.click('[data-testid="group-chat-send"]');

const working = page.locator('[data-testid="group-chat-working-agent"]');
const shown = await until(async () => (await working.count()) === 1 && (await working.innerText()).includes(`${agentName} is working…`), 20_000);
record(shown, `"${agentName} is working…" is drawn above the composer while it works`);

await working.click();
const panel = page.locator('[data-testid="group-chat-work"]');
const lookedUp = await until(async () => (await panel.count()) === 1 && (await panel.innerText()).includes('scratchpad_list'), 15_000);
record(lookedUp, 'clicking it opens what the agent is doing - the lookup it made');
const thinking = await until(async () => (await panel.innerText()).includes('Thinking about the scratchpad'), 10_000);
record(thinking, 'and what it is thinking, as it thinks');
await page.screenshot({ path: shot('group-chat-working.png') });

await working.click({ button: 'right' });
const menu = page.locator('[data-testid="group-chat-working-menu"]');
await menu.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
const href = await page.locator('[data-testid="group-chat-open-session"]').getAttribute('href').catch(() => null);
record(href !== null && new RegExp(`/workspace/${WORKSPACE}/sessions/\\d+$`).test(href), `right-click offers Open session, at the agent's session (${href})`);
record((await page.locator('[data-testid="group-chat-stop-agent"]').count()) === 1, 'and Stop');
await page.screenshot({ path: shot('group-chat-working-menu.png') });

await page.click('[data-testid="group-chat-stop-agent"]');
const gone = await until(async () => (await working.count()) === 0, 15_000);
record(gone, 'Stop ends the turn: the working line goes');
const stoppedNote = await until(async () => (await page.locator('[data-testid="group-chat-note"]').innerText()).includes('was stopped'), 5_000);
record(stoppedNote, 'and the page says it was stopped');
// Past the whole of the stand-in's thinking (THINK_SECONDS in group-stub.py, 30 s from the turn's start):
// any sooner and the answer could not have landed yet whether Stop aborted anything or not.
await page.waitForTimeout(32_000);
record(!(await page.locator('[data-testid="group-chat-messages"]').innerText()).includes(ANSWER), 'and the answer it would have given never lands');

if (href !== null) {
  await page.goto(`${BASE}${href}`, { waitUntil: 'domcontentloaded' });
  const lookup = await until(async () => (await page.locator('body').innerText()).includes('scratchpad_list'), 20_000);
  record(lookup, 'the session it pointed at is the agent\'s, with the lookup in it');
}

await sweep();
await finish(browser);
