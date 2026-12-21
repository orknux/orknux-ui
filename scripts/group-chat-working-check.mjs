/**
 * "<Agent> is working…" in a group chat, as Slack says who is typing.
 *
 * - Naming an agent with @ starts its turn, and the line above the composer
 *   says so while it works.
 * - Clicking the line opens what the agent is doing: the lookup it made, as the
 *   chat draws a call.
 * - Right-clicking it offers Open session, pointing at the agent's session,
 *   and Stop. The labelled Stop beside the line (#61) ends the turn: the line goes, and the answer the model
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

// Stopped by the Stop in plain sight beside it (#61), against the real turn: the menu's Stop is the same call.
await page.keyboard.press('Escape');
await page.mouse.click(5, 5);
await page.click('[data-testid="group-chat-working-stop"]');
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

/*
 * An agent that cannot answer says so where its answer would have been: in its own row, under its name, after
 * the line it was answering - not as a note in the middle of the page. Its model is somewhere nothing listens:
 * the stand-in's host, on a port it does not serve.
 */
const dead = new URL(STUB);
dead.port = '1';
const deadProvider = (
  await graphql('mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }', {
    // Anthropic's kind, so its row draws Anthropic's mark: nothing listens there whichever kind it is.
    input: { workspaceId: WORKSPACE, name: `${PREFIX}DeadProvider${stamp}`, type: 'ANTHROPIC', endpoint: dead.origin, secret: 'sk-scratch' },
  })
).createModelProvider;
const deadModel = (
  await graphql('mutation ($input: CreateModelInput!) { createModel(input: $input) { id } }', {
    input: { providerId: deadProvider.id, name: `${PREFIX}DeadModel${stamp}`, modelId: 'stub-dead', kind: 'CHAT' },
  })
).createModel;
const deadAgent = (await graphql('mutation ($m: ID!) { createAgentForModel(modelId: $m) { id } }', { m: deadModel.id })).createAgentForModel;
const deadName = `${PREFIX}Dead${stamp}`;
await graphql('mutation ($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }', {
  id: deadAgent.id,
  input: { name: deadName, modelId: deadModel.id },
});
const deadGroup = (
  await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} dead ${stamp}`, agents: [{ agentId: deadAgent.id, replies: 'MENTIONED' }] },
  })
).createGroupChat;
await page.goto(`${BASE}/chat/group/${deadGroup.id}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
await page.waitForTimeout(1000);
await page.fill('[data-testid="group-chat-input"]', `@${deadName} are you there?`);
await page.keyboard.press('Escape');
await page.click('[data-testid="group-chat-send"]');
// Whatever the page draws for it, found by what it says: the reason the model could not be reached.
const failure = async () =>
  page.evaluate((name) => {
    const log = document.querySelector('[data-testid="group-chat-messages"]');
    const said = [...(log?.querySelectorAll('[data-testid="group-chat-message"]') ?? [])].find((one) => one.textContent?.includes('are you there?'));
    const reason = [...(log?.querySelectorAll('*') ?? [])].find(
      (el) => el.children.length === 0 && /could not|refused|reach|connect/i.test(el.textContent ?? '') && !(el.textContent ?? '').includes('are you there?'),
    );
    if (!said || !reason) return null;
    const row = reason.closest('[data-testid="group-chat-failure"], [data-testid="group-chat-message"]');
    const r = (row ?? reason).getBoundingClientRect();
    const logBox = log.getBoundingClientRect();
    return {
      text: reason.textContent,
      // Its face: the chip, or since agents are drawn as their provider, that provider's mark.
      inRow: row !== null && (row.textContent ?? '').includes(name) && row.querySelector('img, [data-agent-avatar]') !== null,
      anthropic: row?.querySelector('[data-agent-avatar="provider"] [data-provider-logo="ANTHROPIC"] svg path') != null,
      below: r.top >= said.getBoundingClientRect().bottom - 1,
      left: Math.round(r.left - logBox.left),
      danger: getComputedStyle(reason).color,
    };
  }, deadName);
await until(async () => (await failure()) !== null, 30_000);
const failed = await failure();
await page.screenshot({ path: shot('group-chat-failure.png') });
record(
  failed !== null && failed.inRow && failed.below && failed.left < 80,
  `an agent that could not answer says so in its own row, with its name, on the left and under the line it was answering (${JSON.stringify(failed)})`,
);
record(failed?.anthropic === true, `and its face there is its model's provider: Anthropic's mark (${JSON.stringify(failed)})`);

// Replay a long turn at the channel stream boundary so neither a slow model nor
// the timing of Stop decides whether the panel overflows (#63).
await page.addInitScript((id) => {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    if (input !== `/api/group-chats/${id}/follow`) return real(input, init);
    const stream = new ReadableStream({
      start(controller) {
        const send = (event, data) => controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        const line = (agentId, n) => ({ agentId, n, event: 'said', payload: { text: `Step ${n}` } });
        const agents = ['1', '2'].map((agentId) => ({
          agentId, name: `Worker ${agentId}`, sessionId: null,
          frames: Array.from({ length: 60 }, (_, n) => line(agentId, n)),
        }));
        send('state', { working: agents });
        window.nextStep = (n) => send('work', line('1', n));
      },
    });
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
  };
}, group.id);
await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
await working.first().click();
const body = panel.locator('header + div');
const atEnd = () => body.evaluate((el) => el.scrollHeight > el.clientHeight && el.scrollHeight - el.clientHeight - el.scrollTop < 2);
record(await until(atEnd, 2000), 'opening a long turn shows the latest activity');
await page.evaluate(() => window.nextStep(60));
await panel.getByText('Step 60', { exact: true }).waitFor();
record(await until(atEnd, 2000), 'the working panel follows new events');
await body.hover({ position: { x: 4, y: 4 } });
await page.mouse.wheel(0, -10000);
const atStart = () => body.evaluate((el) => el.scrollTop < 2);
const up = await until(atStart, 2000);
await page.evaluate(() => window.nextStep(61));
await panel.getByText('Step 61', { exact: true }).waitFor();
record(up && (await atStart()), 'new events leave a reader looking back in place');
await working.first().click();
await working.first().click();
record(await until(atEnd, 2000), 'reopening a turn returns to the latest activity');
await body.hover({ position: { x: 4, y: 4 } });
await page.mouse.wheel(0, -10000);
const back = await until(atStart, 2000);
await working.last().click();
record(back && (await until(atEnd, 2000)), 'switching agents opens the other turn at its latest activity');

await sweep();
await finish(browser);
