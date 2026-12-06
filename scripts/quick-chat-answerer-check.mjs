/**
 * Quick Chat can be answered by any chat model or agent of the workspace, and
 * the picker always shows who the question goes to.
 *
 * It offered only "The workspace's model" and My Claude Code. Asserted, on
 * what is drawn and what is sent:
 *
 *  - Answered by lists, in order, the workspace's model, its chat models, its
 *    agents that are switched on and have a model, and My Claude Code where
 *    the server offers it;
 *  - an agent chosen there is what the question is sent to, and the choice is
 *    remembered for the workspace across a reload;
 *  - a remembered choice that is no longer offered - a model since removed -
 *    shows the workspace's model *and* sends to it: the picker and what is
 *    sent are one value, so they cannot disagree;
 *  - the older browser-wide "My Claude Code" choice is still honoured where
 *    the workspace has none of its own.
 *
 * A model and an agent are added to what the server lists by routes, and the
 * question is answered by a route, so no model is asked and nothing is kept.
 * It sets the workspace's quick chat model and puts it back.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const SET = 'mutation($w: ID!, $id: ID) { setWorkspaceQuickChatModel(workspaceId: $w, modelId: $id) { id } }';

const { models } = await graphql('query($w: ID!) { models(workspaceId: $w) { id kind enabled } }', { w: WORKSPACE });
const chat = models.find((one) => one.kind === 'CHAT' && one.enabled);
record(chat !== undefined, 'the workspace has a chat model to point the panel at');
if (chat === undefined) await finish(browser);
const had = (await graphql('query($w: ID!) { workspace(id: $w) { quickChatModelId } }', { w: WORKSPACE })).workspace.quickChatModelId;
await graphql(SET, { w: WORKSPACE, id: chat.id });
const claude = (await graphql('query { claudeCodeChat { available } }')).claudeCodeChat?.available === true;

const MODEL_ID = '880001';
const AGENT_ID = '880002';
const OFF_AGENT_ID = '880003';
const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

/* What the server lists, with one more model and two more agents - one of them switched off. */
await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  if (!body.includes('query Models(') && !body.includes('query WorkspaceAgents(')) return route.fallback();
  const response = await route.fetch();
  const held = await response.json();
  if (held?.data?.models) {
    held.data.models.push({ ...(held.data.models.find((one) => one.kind === 'CHAT') ?? {}), id: MODEL_ID, name: 'Stand-in model', providerName: 'Check', kind: 'CHAT', enabled: true });
  }
  const agents = held?.data?.workspaceAgents;
  if (agents?.content) {
    const like = agents.content[0] ?? {};
    agents.content.push(
      { ...like, id: AGENT_ID, workspaceId: WORKSPACE, name: 'Stand-in agent', enabled: true, modelId: chat.id },
      { ...like, id: OFF_AGENT_ID, workspaceId: WORKSPACE, name: 'Switched-off agent', enabled: false, modelId: chat.id },
    );
  }
  return route.fulfill({ response, json: held });
});

/* The server's half stood in for: an empty conversation, and every question answered at once. */
const sent = [];
await page.route('**/quick-chat/thread', (route) => route.fulfill(json({ messages: [], pending: null, error: null })));
await page.route('**/quick-chat/asks', (route) => {
  sent.push(JSON.parse(route.request().postData() ?? '{}'));
  return route.fulfill(json({ id: '5', status: 'WAITING' }));
});
await page.route('**/quick-chat/asks/5?**', (route) => route.fulfill(json({ id: '5', status: 'ANSWERED', answer: 'Answered by the stand-in.' })));

const PER_WORKSPACE = `orknux.quickChat.answeredBy.${WORKSPACE}`;

/** Opens the panel on a fresh page, with what this browser remembers set first. */
async function opened(remembered) {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/executions`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(([key, held]) => {
    localStorage.removeItem(key);
    localStorage.removeItem('orknux.quickChat.claudeCode');
    for (const [name, value] of Object.entries(held)) localStorage.setItem(name === 'here' ? key : name, value);
  }, [PER_WORKSPACE, remembered]);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Ask AI' }).last().click();
  const panel = page.getByTestId('quick-chat-panel');
  await panel.getByTestId('quick-chat-answered-by').waitFor({ timeout: 10_000 }).catch(() => undefined);
  // The lists arrive after the panel does.
  await panel.locator(`option[value="agent:${AGENT_ID}"]`).waitFor({ state: 'attached', timeout: 10_000 }).catch(() => undefined);
  return panel;
}

/** Asks a question and answers what it was sent with. */
async function asked(panel, question) {
  const before = sent.length;
  await panel.locator('textarea').fill(question);
  await panel.locator('textarea').press('Enter');
  for (let waited = 0; sent.length === before && waited < 10_000; waited += 100) await page.waitForTimeout(100);
  await panel.getByText('Answered by the stand-in.').last().waitFor({ timeout: 10_000 }).catch(() => undefined);
  return sent.length > before ? sent[sent.length - 1] : null;
}

try {
  let panel = await opened({});
  const picker = panel.getByTestId('quick-chat-answered-by');
  const values = await picker.locator('option').evaluateAll((options) => options.map((one) => one.value));
  record(values[0] === '', `the workspace's model comes first (${values[0]})`);
  const modelAt = values.indexOf(`model:${MODEL_ID}`);
  const agentAt = values.indexOf(`agent:${AGENT_ID}`);
  record(modelAt > 0, 'every chat model of the workspace is offered');
  record(agentAt > modelAt, 'then every agent that is switched on and has a model');
  record(!values.includes(`agent:${OFF_AGENT_ID}`), 'and not an agent switched off');
  record(
    claude ? values[values.length - 1] === 'CLAUDE_CODE' : !values.includes('CLAUDE_CODE'),
    claude ? 'My Claude Code is last, where the server offers it' : 'My Claude Code is not offered where the server does not',
  );
  record((await picker.inputValue()) === '', "with nothing chosen, the workspace's model is shown");
  const plain = await asked(panel, 'Who answers by default?');
  record(plain !== null && plain.answeredBy === undefined, `and the question goes to it (${JSON.stringify(plain?.answeredBy)})`);

  await picker.selectOption(`agent:${AGENT_ID}`);
  const byAgent = await asked(panel, 'And now?');
  record(byAgent?.answeredBy === `agent:${AGENT_ID}`, `an agent chosen is who the question is sent to (${byAgent?.answeredBy})`);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Ask AI' }).last().click();
  panel = page.getByTestId('quick-chat-panel');
  await panel.locator(`option[value="agent:${AGENT_ID}"]`).waitFor({ state: 'attached', timeout: 10_000 }).catch(() => undefined);
  record(
    (await panel.getByTestId('quick-chat-answered-by').inputValue()) === `agent:${AGENT_ID}`,
    'and the choice is remembered for the workspace across a reload',
  );

  panel = await opened({ here: 'model:999999999' });
  const stale = await panel.getByTestId('quick-chat-answered-by').inputValue();
  record(stale === '', `a remembered model no longer offered shows the workspace's model (${JSON.stringify(stale)})`);
  const toStale = await asked(panel, 'Who now?');
  record(toStale !== null && toStale.answeredBy === undefined, `and the question goes to what the picker shows (${JSON.stringify(toStale?.answeredBy)})`);

  if (claude) {
    panel = await opened({ 'orknux.quickChat.claudeCode': 'true' });
    const older = await panel.getByTestId('quick-chat-answered-by').inputValue();
    record(older === 'CLAUDE_CODE', `the older browser-wide My Claude Code choice is still read (${older})`);
  }
} finally {
  await graphql(SET, { w: WORKSPACE, id: had }).catch(() => undefined);
}
await finish(browser);
