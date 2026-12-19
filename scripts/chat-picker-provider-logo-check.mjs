/**
 * The chat picker draws an agent as its model's provider, and Gemini's mark in its own colours.
 *
 * An agent's `icon` is its workflow node icon - the picture a node drawn from it
 * starts with - and nearly every agent has one, the robot by default. It used to
 * win over the provider, so an agent on Anthropic was the robot in the same list
 * where the Anthropic model below it wore Anthropic's mark. The provider wins now
 * wherever it is known; the node icon is drawn only where it is not.
 *
 * And Gemini's mark is its four-pointed star filled with Gemini's colours, not a
 * sparkle in the text's colour: the drawn path is filled from a gradient in the
 * same SVG, and with two Gemini marks on the page each one's gradient ids are its
 * own - a shared id resolves every `url(#…)` to the first copy.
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
const geminiOne = await agent(`${STAMP} beta`);
const geminiTwo = await agent(`${STAMP} gamma`);
const PROVIDER = { [anthropic]: 'ANTHROPIC', [geminiOne]: 'GEMINI', [geminiTwo]: 'GEMINI' };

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
  await page.locator(`[data-picker-entry="${geminiTwo}"]`).waitFor({ timeout: 10_000 });

  /* ---- an agent on Anthropic, with the robot node icon, wears Anthropic's mark ---- */
  const row = page.locator(`[data-picker-entry="${anthropic}"]`);
  const face = await row.evaluate((one) => ({
    kind: one.querySelector('[data-agent-avatar]')?.getAttribute('data-agent-avatar') ?? null,
    paths: one.querySelectorAll('[data-agent-avatar] [data-provider-logo="ANTHROPIC"] svg path').length,
    robot: one.querySelector('[data-agent-avatar] img') !== null,
  }));
  record(
    face.kind === 'provider' && face.paths > 0 && !face.robot,
    `an agent on Anthropic is drawn with Anthropic's mark in the picker, not its robot node icon (${JSON.stringify(face)})`,
  );

  /* ---- Gemini's mark: filled from a gradient of its own, its ids unique on the page ---- */
  const marks = await page.evaluate((ids) =>
    ids.map((id) => {
      const svg = document.querySelector(`[data-picker-entry="${id}"] [data-provider-logo="GEMINI"] svg`);
      if (svg === null) return { id, drawn: false };
      const refs = [...svg.querySelectorAll('path')]
        .map((path) => (path.getAttribute('fill') ?? '').match(/^url\(#(.+)\)$/)?.[1])
        .filter((ref) => ref !== undefined);
      const gradients = refs.map((ref) => {
        const found = document.querySelectorAll(`[id="${ref}"]`);
        const element = found[0];
        return {
          ref,
          count: found.length,
          kind: element?.tagName.toLowerCase() ?? null,
          inside: element !== undefined && svg.contains(element),
          stops: element?.querySelectorAll('stop').length ?? 0,
        };
      });
      const firstPath = svg.querySelector('path');
      return {
        id,
        drawn: true,
        refs: refs.length,
        gradients,
        computed: firstPath === null ? '' : getComputedStyle(firstPath).fill,
      };
    }),
  [geminiOne, geminiTwo]);
  record(
    marks.every((one) => one.drawn && one.refs > 0),
    `both Gemini agents draw Gemini's mark, its paths filled from url(#…) references (${JSON.stringify(marks.map((one) => ({ id: one.id, drawn: one.drawn, refs: one.refs })))})`,
  );
  record(
    marks.every((one) => one.drawn && one.computed.startsWith('url(') && one.gradients.every((g) => (g.kind === 'lineargradient' || g.kind === 'radialgradient') && g.inside && g.stops >= 2)),
    `and each reference is a linear or radial gradient inside that mark, not the text's colour (${JSON.stringify(marks.map((one) => ({ computed: one.computed, gradients: one.gradients })))})`,
  );
  const allRefs = marks.flatMap((one) => (one.gradients ?? []).map((g) => g.ref));
  const unique = marks.every((one) => (one.gradients ?? []).every((g) => g.count === 1));
  const disjoint = (marks[0].gradients ?? []).every((g) => !(marks[1].gradients ?? []).some((h) => h.ref === g.ref));
  record(
    allRefs.length > 0 && unique && disjoint,
    `and with two on the page, no gradient id is shared between them or repeated anywhere (${allRefs.join(', ')})`,
  );
  await page.screenshot({ path: shot('chat-picker-provider-logo.png') }).catch(() => {});
} finally {
  await graphql(`mutation ($id: ID!) { deleteChat(id: $id) }`, { id: startChat.id }).catch(() => undefined);
  for (const id of [anthropic, geminiOne, geminiTwo]) {
    await graphql(`mutation ($id: ID!) { deleteAgent(id: $id) }`, { id }).catch(() => undefined);
  }
}

await finish(browser);
