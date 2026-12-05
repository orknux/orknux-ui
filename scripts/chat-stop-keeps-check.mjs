/**
 * Stop pressed part way through a turn kept nothing of it on the screen.
 *
 * An agent said something, looked something up, and went on thinking; Stop
 * left the question and nothing under it. The server had kept all of it - its
 * session held the remark and the call - and a reload drew them. What lost them
 * was the order on the page: Stop sent the interrupt without waiting for it,
 * cancelled the stream at once, and read the chat back. That read reached the
 * server while the turn was still running, so it was answered with the question
 * alone, and the page drew that.
 *
 * So this presses Stop the way a person does, mid-thinking, against a model the
 * server really calls, and reads what is drawn afterwards without reloading.
 *
 * Needs the stub, started by hand where the server can reach it:
 *
 *   python scripts/suite/stop-midturn-stub.py 8198
 *
 * and ORKNUX_STOP_MIDTURN_STUB set to its address as the server sees it.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_STOP_MIDTURN_STUB ?? 'http://localhost:8198';
/** What the stub's agent says before its lookup; see stop-midturn-stub.py. */
const REMARK = 'Let me look at the scratchpad before I answer.';
const PREFIX = 'zzStopKeeps';
const stamp = Date.now();

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

/* ----------------------------------------------------------- the fixture */

async function sweep() {
  const found = await graphql(
    `query ($w: ID!) {
       modelProviders(workspaceId: $w) { id name }
       workspaceAgents(workspaceId: $w, page: 0, size: 200) { content { id name } }
       chatSessions(workspaceId: $w) { id title }
     }`,
    { w: WORKSPACE },
  );
  for (const old of found.chatSessions.filter((one) => (one.title ?? '').startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { deleteChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.workspaceAgents.content.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { deleteAgent(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.modelProviders.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { removeModelProvider(id: $id) }', { id: old.id }).catch(() => undefined);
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
    input: { providerId: provider.id, name: `${PREFIX}Model${stamp}`, modelId: 'stub-stop', kind: 'CHAT' },
  })
).createModel;
const agent = (await graphql('mutation ($m: ID!) { createAgentForModel(modelId: $m) { id } }', { m: model.id }))
  .createAgentForModel;
const chat = (
  await graphql('mutation($input: StartChatInput!) { startChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}` },
  })
).startChat.id;
await graphql('mutation($id: ID!, $a: ID!) { chooseChatAgent(id: $id, agentId: $a) { id } }', { id: chat, a: agent.id });

/* --------------------------------------------------------------- driving */

const said = () => page.evaluate((remark) => document.body.innerText.includes(remark), REMARK);
const stopOffered = () =>
  page.evaluate(() => [...document.querySelectorAll('form button')].some((one) => (one.textContent ?? '').trim() === 'Stop'));

async function until(what, ms) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(200);
  }
  return false;
}

await page.goto(`${BASE}/chat/${chat}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#chat-composer', { state: 'visible', timeout: 25_000 });
await page.waitForTimeout(500);
await page.fill('#chat-composer', 'Look it up and think hard about it');
await page.keyboard.press('Enter');

const live = await until(said, 20_000);
record(live, 'the agent\'s remark before its lookup is drawn while it works');
// Into the thinking after the lookup, which is where Stop was pressed.
await page.waitForTimeout(3_000);
record(await stopOffered(), 'Stop is offered while it is still thinking');

await page.click('form button:text-is("Stop")');
await until(async () => !(await stopOffered()), 15_000);
// Long enough for the page's read-back to have landed and been drawn.
await page.waitForTimeout(4_000);
await page.screenshot({ path: shot('chat-stop-keeps.png') });

record(await said(), 'after Stop, without a reload, the remark is still there');
const lookedUp = await page.evaluate(() => document.body.innerText.includes('scratchpad_list'));
record(lookedUp, 'and so is the lookup it made');

await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('#chat-composer', { state: 'visible', timeout: 25_000 });
record(await until(said, 10_000), 'and a reload draws the same');

await sweep();
await finish(browser);
