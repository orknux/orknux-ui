/**
 * The chat picker draws an agent as its model's provider, with letters of our own and never the vendor's logo.
 *
 * An agent's `icon` is its workflow node icon - the picture a node drawn from it
 * starts with - and nearly every agent has one, the robot by default. It used to
 * win over the provider, so an agent on Anthropic was the robot in the same list
 * where the Anthropic model below it was drawn as Anthropic. The provider wins now
 * wherever it is known; the node icon is drawn only where it is not.
 *
 * OpenAI, Anthropic and Google show their logos only with their permission (#117), so
 * each is a letter: legible at the size it is drawn, and in a colour that tells them apart.
 *
 * Three scratch agents on the workspace's chat model, made and deleted here. Which
 * provider each is on, and the robot icon on all three, are answered in the
 * browser, so the check does not depend on what providers the workspace has.
 */
import { BASE, WORKSPACE, open, record, drawn, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const STAMP = `zzFaces${Date.now()}`;

const { models } = await graphql(`query ($w: ID!) { models(workspaceId: $w) { id enabled kind } }`, { w: WORKSPACE });
const model = models.find((one) => one.enabled && one.kind === 'CHAT');
if (model === undefined) {
  record(false, `workspace ${WORKSPACE} has a chat model to give the scratch agents`);
  await finish(browser);
}

async function agent(name) {
  const { createAgent } = await graphql(`mutation ($input: CreateAgentInput!) { createAgent(input: $input) { id } }`, {
    input: { workspaceId: WORKSPACE, name, type: 'LLM' },
  });
  await graphql(`mutation ($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }`, {
    id: createAgent.id,
    input: { name, modelId: model.id },
  });
  return createAgent.id;
}

const anthropic = await agent(`${STAMP} alpha`);
const gemini = await agent(`${STAMP} beta`);
const openai = await agent(`${STAMP} gamma`);
const PROVIDER = { [anthropic]: 'ANTHROPIC', [gemini]: 'GEMINI', [openai]: 'OPENAI' };

await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  if (!body.includes('query WorkspaceAgents(')) {
    await route.continue();
    return;
  }
  const response = await route.fetch();
  const json = await response.json();
  for (const one of json.data?.workspaceAgents?.content ?? []) {
    const type = PROVIDER[String(one.id)];
    // The robot node icon most agents carry: what used to be drawn instead of the provider.
    if (type !== undefined) Object.assign(one, { providerType: type, icon: 'bot' });
  }
  await route.fulfill({ response, json });
});

const { startChat } = await graphql(`mutation ($input: StartChatInput!) { startChat(input: $input) { id } }`, {
  input: { workspaceId: WORKSPACE, title: `zz faces ${Date.now()}` },
});

try {
  await page.goto(`${BASE}/chat/${startChat.id}`, { waitUntil: 'domcontentloaded' });
  if (!(await drawn(page, 'the chat'))) await finish(browser);

  await page.locator('button[class*="_modelButton_"]').first().click();
  const search = page.getByLabel('Search models');
  await search.waitFor({ timeout: 10_000 });
  await search.fill(STAMP);
  await page.locator(`[data-picker-entry="${openai}"]`).waitFor({ timeout: 10_000 });

  const faces = await page.evaluate((wanted) => wanted.map(([id, type]) => {
    const row = document.querySelector(`[data-picker-entry="${id}"]`);
    const face = row?.querySelector('[data-agent-avatar]');
    const badge = face?.querySelector(`[data-provider-logo="${type}"]`);
    if (!badge) return { type, drawn: false };
    const outer = face.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(badge);
    const text = range.getBoundingClientRect();
    return {
      type,
      drawn: true,
      kind: face.getAttribute('data-agent-avatar'),
      letters: badge.textContent,
      pictures: face.querySelectorAll('svg, img').length,
      colour: getComputedStyle(badge).color,
      size: parseFloat(getComputedStyle(badge).fontSize),
      inside: text.left >= outer.left && text.right <= outer.right && text.top >= outer.top - 1 && text.bottom <= outer.bottom + 1,
    };
  }), [[anthropic, 'ANTHROPIC'], [gemini, 'GEMINI'], [openai, 'OPENAI']]);
  const said = JSON.stringify(faces);
  record(faces.every((one) => one.drawn && one.kind === 'provider'), `each agent is drawn as its model's provider, not its robot node icon (${said})`);
  record(faces.every((one) => one.pictures === 0), 'with no logo in it: these three ask for permission first');
  record(faces.map((one) => one.letters).join(' ') === 'A G O' && faces.every((one) => one.inside && one.size >= 8), 'but its letter, inside the face and large enough to read');
  record(new Set(faces.map((one) => one.colour)).size === 3, 'and each in a colour of its own');
  await page.screenshot({ path: shot('chat-picker-provider-logo.png') }).catch(() => {});
} finally {
  await graphql(`mutation ($id: ID!) { deleteChat(id: $id) }`, { id: startChat.id }).catch(() => undefined);
  for (const id of [anthropic, gemini, openai]) {
    await graphql(`mutation ($id: ID!) { deleteAgent(id: $id) }`, { id }).catch(() => undefined);
  }
}

await finish(browser);
