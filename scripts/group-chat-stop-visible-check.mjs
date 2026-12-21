/**
 * Stop is in plain sight beside every agent working in a channel (#61).
 *
 * It used to be only in the right-click menu of the "<Agent> is working…" line,
 * where nobody found it. Now each working agent carries a labelled Stop that a
 * mouse, a finger and the keyboard all reach, says whose reply it stops, and
 * stays inside the bar and the window at desktop and phone widths.
 *
 * The channel's stream is replayed in the page with two agents working, so no
 * model is needed and nothing really has to be stopped: the Stop request is
 * caught on its way out and only its arguments are checked. The fixture's model
 * provider is at a `.invalid` address nothing calls.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzStopVisible';
const stamp = Date.now();

const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 900 } });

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
    input: { workspaceId: WORKSPACE, name: `${PREFIX}Provider${stamp}`, endpoint: 'http://stop-visible.invalid', secret: 'sk-scratch' },
  })
).createModelProvider;
const model = (
  await graphql('mutation ($input: CreateModelInput!) { createModel(input: $input) { id } }', {
    input: { providerId: provider.id, name: `${PREFIX}Model${stamp}`, modelId: 'nothing', kind: 'CHAT' },
  })
).createModel;
const agent = (await graphql('mutation ($m: ID!) { createAgentForModel(modelId: $m) { id } }', { m: model.id })).createAgentForModel;
await graphql('mutation ($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }', {
  id: agent.id,
  input: { name: `${PREFIX}${stamp}`, modelId: model.id },
});
const group = (
  await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}`, agents: [{ agentId: agent.id, replies: 'MENTIONED' }] },
  })
).createGroupChat;

// Two agents working, one with a long name, as the channel's stream would say it.
const WORKERS = [
  { agentId: '9001', name: 'Researcher' },
  { agentId: '9002', name: 'A rather long agent name that has to give way' },
];
await page.addInitScript(
  ({ id, workers }) => {
    const real = window.fetch.bind(window);
    window.stopsSent = [];
    window.fetch = async (input, init) => {
      if (input === `/api/group-chats/${id}/follow`) {
        const stream = new ReadableStream({
          start(controller) {
            const frame = `event: state\ndata: ${JSON.stringify({ working: workers.map((one) => ({ ...one, sessionId: null, frames: [] })) })}\n\n`;
            controller.enqueue(new TextEncoder().encode(frame));
          },
        });
        return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
      }
      const body = typeof init?.body === 'string' ? init.body : '';
      if (body.includes('stopGroupChatAgent')) {
        window.stopsSent.push(JSON.parse(body).variables);
        return new Response(JSON.stringify({ data: { stopGroupChatAgent: true } }), { headers: { 'Content-Type': 'application/json' } });
      }
      return real(input, init);
    };
  },
  { id: group.id, workers: WORKERS },
);

const stops = page.locator('[data-testid="group-chat-working-stop"]');

async function measure() {
  return page.evaluate(() => {
    const bar = document.querySelector('[data-testid="group-chat-working"]');
    if (!bar) return null;
    const box = bar.getBoundingClientRect();
    return [...bar.querySelectorAll('[data-testid="group-chat-working-stop"]')].map((stop) => {
      const r = stop.getBoundingClientRect();
      const agent = stop.parentElement?.querySelector('[data-testid="group-chat-working-agent"]')?.getBoundingClientRect();
      const style = getComputedStyle(stop);
      return {
        id: stop.getAttribute('data-agent-id'),
        text: stop.textContent?.trim(),
        label: stop.getAttribute('aria-label'),
        visible: r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none',
        height: Math.round(r.height),
        inBar: r.left >= box.left - 1 && r.right <= box.right + 1,
        inWindow: r.left >= 0 && r.right <= window.innerWidth,
        besideAgent: agent ? r.left >= agent.right - 1 && Math.abs(r.top - agent.top) < 2 : false,
      };
    });
  });
}

for (const width of [1280, 1600, 390]) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await stops.first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
  const drawn = (await measure()) ?? [];
  await page.screenshot({ path: shot(`group-chat-stop-visible-${width}.png`) });
  record(drawn.length === 2 && drawn.every((one) => one.visible && one.text === 'Stop'), `at ${width} px every working agent shows a labelled Stop, no right-click needed (${JSON.stringify(drawn.map((one) => one.text))})`);
  record(drawn.length === 2 && drawn.every((one, n) => one.label?.includes(WORKERS[n].name)), `at ${width} px each Stop says whose reply it stops (${JSON.stringify(drawn.map((one) => one.label))})`);
  record(drawn.length === 2 && drawn.every((one) => one.inBar && one.inWindow), `at ${width} px each Stop stays inside the bar and the window (${JSON.stringify(drawn)})`);
  record(drawn.length === 2 && drawn.every((one) => one.besideAgent), `at ${width} px each Stop sits right beside its agent, on its line`);
  record(drawn.length === 2 && drawn.every((one) => one.height >= 24), `at ${width} px each Stop is tall enough to hit (${JSON.stringify(drawn.map((one) => one.height))})`);
  // A long name gives way on its own line: the pill does not wrap onto two.
  record(drawn.length === 2 && drawn.every((one) => one.height <= 32), `at ${width} px each agent and its Stop stay on one line (${JSON.stringify(drawn.map((one) => one.height))})`);
}

// The keyboard: from the agent's line, Tab reaches its Stop and Enter presses it.
await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
await stops.first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
await page.locator('[data-testid="group-chat-working-agent"]').first().focus();
await page.keyboard.press('Tab');
const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
record(focused === 'group-chat-working-stop', `Tab from the agent's line reaches its Stop (${focused})`);
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
const sent = await page.evaluate(() => window.stopsSent);
record(
  sent.length === 1 && sent[0].id === String(group.id) && sent[0].agentId === WORKERS[0].agentId,
  `Enter on it stops that agent in this channel, and only that one (${JSON.stringify(sent)})`,
);

// A click (or a tap) on the other one stops the other one.
await stops.last().click({ timeout: 5_000 }).catch(() => undefined);
await page.waitForTimeout(500);
const both = await page.evaluate(() => window.stopsSent);
record(both.length === 2 && both[1].agentId === WORKERS[1].agentId, `a click on the second Stop stops the second agent (${JSON.stringify(both)})`);

await sweep();
await finish(browser);
