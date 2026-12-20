/**
 * Chatting with a model directly: the picker above a chat offers the
 * workspace's chat models under a Models heading, and choosing one hands the
 * chat to that model alone - no agent at all.
 *
 * It used to be a hidden plain agent per model, which put a row nobody made on
 * the Agents list; a chat on a model now has its model and no agent. What only
 * a browser can say: that the Models group is drawn, that the model is in it
 * marked as a model, that choosing it leaves the chat with no agent and that
 * model, that the button above the chat names the model and draws its
 * provider's mark, that choosing an agent and the model again moves it back
 * and forth, and that no agent named after the model appears on the Agents
 * list.
 *
 * Makes its own provider - on a `.invalid` endpoint, since nothing here asks
 * the model anything - its own model and its own chat, never says a word into
 * any chat, and sweeps everything it made.
 */
import { BASE, WORKSPACE, open, drawn, record, finish } from './suite/harness.mjs';

const stamp = Date.now();
const PREFIX = 'zzPlain';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const sweep = async () => {
  const held = await graphql(
    `query($w: ID!) {
       workspaceAgents(workspaceId: $w, size: 200, search: "${PREFIX}") { content { id name } }
       modelProviders(workspaceId: $w) { id name }
     }`,
    { w: WORKSPACE },
  );
  // The agents first: a model an agent is on is not one to take away underneath it.
  for (const old of held.workspaceAgents.content.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
  for (const old of held.modelProviders.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
};
await sweep();

const provider = (
  await graphql(`mutation($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }`, {
    input: { workspaceId: WORKSPACE, name: `${PREFIX} Provider ${stamp}`, endpoint: 'http://plain-model.invalid', secret: 'sk-test' },
  })
).createModelProvider;
const model = (
  await graphql(`mutation($input: CreateModelInput!) { createModel(input: $input) { id name } }`, {
    input: { providerId: provider.id, name: `${PREFIX} Model ${stamp}`, modelId: 'plain-stub', kind: 'CHAT' },
  })
).createModel;
// A chat of its own, on whichever agent "+ New" would open it on; nothing is ever sent in it.
const CHAT = (
  await graphql('mutation($input: StartChatInput!) { startChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}` },
  })
).startChat.id;

/** Who answers the chat now, as the server has it. */
async function answering() {
  const { chatSession } = await graphql(`query($id: ID!) { chatSession(id: $id) { agentId agentName modelId modelName } }`, { id: CHAT });
  return chatSession;
}

/** Waits for the server to say the chat is on [want] - the model alone, or an agent - and answers what it said last. */
async function settled(want) {
  let now = null;
  for (let tries = 0; tries < 40; tries++) {
    now = await answering();
    if (want(now)) return now;
    await page.waitForTimeout(250);
  }
  return now;
}

/** Until the page has closed the picker after a choice, which it does once it has reloaded its chats. */
const pickerClosed = () =>
  page
    .waitForFunction(() => document.querySelector('[data-testid="chat-picker"]')?.getAttribute('aria-expanded') !== 'true', null, { timeout: 15_000 })
    .catch(() => undefined);

const onModel = (now) => now?.agentId === null && now?.modelId === model.id;

/** Chooses this model's entry, opening the picker first unless it is open; answers whether the entry was there to choose. */
async function chooseModel() {
  if ((await page.locator('[data-testid="chat-picker"]').getAttribute('aria-expanded')) !== 'true') {
    await page.locator('[data-testid="chat-picker"]').click();
  }
  const entry = page.locator(`[data-picker-entry="model:${model.id}"]`);
  const there = await entry.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true).catch(() => false);
  if (there) await entry.click();
  return there;
}

try {
  await page.goto(`${BASE}/chat/${CHAT}`, { waitUntil: 'domcontentloaded' });
  record(await drawn(page, 'the chat'), 'the chat is on screen');
  await page.locator('#chat-composer').waitFor({ state: 'visible', timeout: 20_000 });

  // The group, and the model in it, said to be a model.
  await page.locator('[data-testid="chat-picker"]').click();
  await page.locator('[class*="_picker"]').first().waitFor({ timeout: 10_000 });
  // The list uses the window: at 280px a workspace of agents and models was a five-row slot.
  const tall = await page.evaluate(() => {
    const list = document.querySelector('[class*="pickerList"]');
    return list === null ? null : { shown: Math.round(list.clientHeight), holds: Math.round(list.scrollHeight) };
  });
  record(tall !== null && tall.shown >= Math.min(tall.holds, 400), `the picker's list uses the room it has (${JSON.stringify(tall)})`);
  // An agent's row says which provider its model is on, as a model's row does.
  const agentRows = await page.evaluate(() => [...document.querySelectorAll('[data-picker-entry]')]
    .filter((one) => /^\d+$/.test(one.getAttribute('data-picker-entry') ?? ''))
    .map((one) => one.querySelector('[data-picker-provider]') !== null));
  record(agentRows.some(Boolean), `agent rows name their model's provider (${agentRows.filter(Boolean).length} of ${agentRows.length})`);
  const listed = await page.evaluate((id) => {
    const headings = [...document.querySelectorAll('[data-testid="chat-picker-heading"]')].map((one) => (one.textContent ?? '').trim());
    const entry = document.querySelector(`[data-picker-entry="model:${id}"]`);
    return {
      headings,
      entry: entry === null ? null : (entry.textContent ?? '').trim(),
      tag: entry?.querySelector('[data-kind-tag]')?.getAttribute('data-kind-tag') ?? null,
    };
  }, model.id);
  record(listed.headings.includes('Models'), `the picker has a Models heading (${JSON.stringify(listed.headings)})`);
  record(listed.entry !== null && listed.entry.includes(model.name), `the model is offered by name (${JSON.stringify(listed.entry)})`);
  record(listed.tag === 'MODEL', `and tagged as a model, not an agent (${listed.tag})`);

  // Chosen: the chat is on the model, with no agent.
  record(await chooseModel(), 'the model can be chosen');
  const first = await settled(onModel);
  record(onModel(first), `the chat is on the model with no agent (${JSON.stringify(first)})`);

  // The button names it, with its provider's mark beside the name - once the
  // page has drawn the chat again, which on a slow runner is after the server
  // has already answered.
  await page
    .waitForFunction(
      (name) => (document.querySelector('[data-testid="chat-picker"]')?.textContent ?? '').includes(name),
      model.name,
      { timeout: 10_000 },
    )
    .catch(() => undefined);
  const button = ((await page.locator('[data-testid="chat-picker"]').textContent()) ?? '').trim();
  record(button.includes(model.name), `the button above the chat names it (${JSON.stringify(button)})`);
  const mark = await page.locator('[data-testid="chat-model-mark"] [data-provider-logo]').count();
  record(mark === 1, `and draws the mark of the provider it is on (${mark})`);

  // An agent, then the model again: the chat moves between them, and back onto no agent.
  const agents = await graphql(
    `query($w: ID!) { workspaceAgents(workspaceId: $w, size: 50) { content { id enabled modelId } } }`,
    { w: WORKSPACE },
  );
  const agent = agents.workspaceAgents.content.find((one) => one.enabled && one.modelId !== null);
  if (agent !== undefined) {
    await pickerClosed();
    await page.locator('[data-testid="chat-picker"]').click();
    await page.locator(`[data-picker-entry="${agent.id}"]`).click();
    const onAgent = await settled((now) => now?.agentId === agent.id);
    record(onAgent?.agentId === agent.id, `choosing an agent moves the chat onto it (${JSON.stringify(onAgent)})`);
    /*
     * The server has it before the page does: the picker closes only once the
     * page has reloaded its chats. Choosing again before then found the entry
     * in a list about to close, and clicked it as it went - CI's 1.7.0 run
     * timed out on exactly that. So the page is waited for too.
     */
    await pickerClosed();
    await chooseModel();
    const back = await settled(onModel);
    record(onModel(back), `choosing the model again takes the agent off again (${JSON.stringify(back)})`);
  }

  // Nothing was made on the Agents list for it.
  const named = await graphql(
    `query($w: ID!, $s: String) { workspaceAgents(workspaceId: $w, size: 50, search: $s) { content { id name } } }`,
    { w: WORKSPACE, s: model.name },
  );
  record(named.workspaceAgents.content.length === 0, `no agent is made for the model (${JSON.stringify(named.workspaceAgents.content)})`);
  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents`, { waitUntil: 'domcontentloaded' });
  const search = page.locator('input[placeholder="Search agents..."]');
  await search.waitFor({ timeout: 20_000 });
  await search.fill(model.name);
  await page.waitForTimeout(1000);
  const rows = await page.locator(`a:has-text("${model.name}")`).count();
  record(rows === 0, `and the Agents list has no row for it (${rows})`);
} finally {
  await graphql('mutation($id: ID!) { deleteChat(id: $id) }', { id: CHAT }).catch(() => undefined);
  await sweep();
}

await finish(browser);
