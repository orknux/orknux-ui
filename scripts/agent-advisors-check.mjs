/**
 * An agent's advisors (issue #87): the section on its settings page, and a question to one in a session.
 *
 * Asserted against the server as well as the page, since a card that shows a term and stores nothing is
 * the failure to catch. The session line is put into the page's own answer: what a model is asked and what
 * comes back is AdvisorToolsTest's.
 *
 * Makes three agents and removes them. No model.
 */
import { BASE, WORKSPACE, open, drawn, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzAdvisor';
const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1100 } });

async function until(what, ms = 8_000) {
  for (const stop = Date.now() + ms; Date.now() < stop; ) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(80);
  }
  return false;
}
async function sweep() {
  const held = (await graphql('query($w: ID!) { workspaceAgents(workspaceId: $w, size: 200) { content { id name } } }', { w: WORKSPACE })).workspaceAgents.content;
  // The one that has the others first, or they are refused as in use.
  for (const one of held.filter((it) => it.name.startsWith(PREFIX)).sort((a, b) => Number(b.name.endsWith('Builder')) - Number(a.name.endsWith('Builder')))) {
    await graphql('mutation($id: ID!) { deleteAgent(id: $id) }', { id: one.id });
  }
}
const make = async (name) =>
  (await graphql('mutation($input: CreateAgentInput!) { createAgent(input: $input) { id } }', { input: { workspaceId: WORKSPACE, name: `${PREFIX} ${name}`, type: 'LLM' } })).createAgent.id;

try {
  await sweep();
  const senior = await make('Senior');
  const security = await make('Security');
  const builder = await make('Builder');
  // A model for the first where the workspace has one: its card then says where the conversation goes. Nothing asks it.
  const model = (await graphql('query($w: ID!) { models(workspaceId: $w) { id name kind providerName } }', { w: WORKSPACE })).models.find((one) => one.kind === 'CHAT');
  if (model) await graphql('mutation($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }', { id: senior, input: { name: `${PREFIX} Senior`, modelId: model.id } });
  const stored = async () =>
    (await graphql('query($id: ID!) { agent(id: $id) { maxAdvisorQuestions advisors { agentId whenToAsk seesConversation mustAsk } } }', { id: builder })).agent;

  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents/${builder}/settings`, { waitUntil: 'domcontentloaded' });
  await drawn(page, 'the agent\'s settings');
  const field = page.locator('#agent-advisors');
  await field.scrollIntoViewIfNeeded();
  record((await field.getByText('at most').count()) === 0, 'with no advisor there is no limit to set');

  const add = async (search, name) => {
    await page.getByTestId('add-advisor').click();
    const picker = page.getByTestId('advisor-picker');
    record((await picker.locator(`[data-advisor-choice="${PREFIX} Builder"]`).count()) === 0, 'the list does not offer the agent itself');
    await picker.locator('input').fill(search);
    record(await until(async () => (await picker.locator('[data-advisor-choice]').count()) === 1), `searching "${search}" leaves one`);
    await picker.locator(`[data-advisor-choice="${PREFIX} ${name}"]`).click();
  };
  await add('advisor sen', 'Senior');
  await add('advisor sec', 'Security');
  const card = (name) => field.locator(`[data-advisor="${PREFIX} ${name}"]`);
  record((await field.locator('[data-advisor]').count()) === 2, 'each one added is a card');

  await card('Senior').getByLabel('When to ask').fill('Before changing the database');
  await card('Senior').getByTestId('advisor-must-ask').click();
  await page.getByRole('option', { name: 'Before opening a pull request' }).click();
  await card('Security').getByRole('switch').click();
  record((await card('Security').getByTestId('advisor-sees-note').innerText()) === 'Gets the question alone.', 'one switched off says it gets the question alone');
  const goes = (await card('Senior').getByTestId('advisor-sees-note').innerText()).trim();
  record(goes === (model ? `The conversation goes to ${model.providerName} with the question.` : ''), `one that sees it says where the conversation goes ("${goes}")`);
  record(await card('Security').getByText('It has no model, so it cannot be asked.').isVisible(), 'one with no model says it cannot be asked');
  await page.locator('#agent-advisor-questions').fill('5');

  for (const width of [1440, 1280, 390]) {
    await page.setViewportSize({ width, height: 1100 });
    // The menu slides away on a narrow window.
    await page.waitForTimeout(500);
    await field.scrollIntoViewIfNeeded();
    const out = await field.evaluate((one) => {
      const edge = one.getBoundingClientRect();
      return [...one.querySelectorAll('*')].filter((it) => it.getBoundingClientRect().right > edge.right + 1).map((it) => it.className || it.tagName);
    });
    record(out.length === 0, `nothing leaves the section at ${width} px (${out.slice(0, 3).join(', ')})`);
    await page.screenshot({ path: shot(`agent-advisors-${width}.png`) });
  }
  await page.setViewportSize({ width: 1440, height: 1100 });

  await page.getByRole('button', { name: /^Save/ }).first().click();
  record(await until(async () => (await stored()).advisors.length === 2), 'Save keeps them');
  const kept = await stored();
  const of = (id) => kept.advisors.find((one) => one.agentId === id);
  record(of(senior)?.whenToAsk === 'Before changing the database' && of(senior)?.mustAsk === 'BEFORE_PULL_REQUEST' && of(senior)?.seesConversation === true, `the first with its terms (${JSON.stringify(of(senior))})`);
  record(of(security)?.seesConversation === false && of(security)?.mustAsk === 'WHEN_IT_DECIDES', `the second with its own (${JSON.stringify(of(security))})`);
  record(kept.maxAdvisorQuestions === 5, `and the limit (${kept.maxAdvisorQuestions})`);

  await page.reload({ waitUntil: 'domcontentloaded' });
  record(await until(async () => (await card('Senior').getByLabel('When to ask').inputValue()) === 'Before changing the database'), 'after a reload they are drawn as saved');
  await card('Security').getByRole('button', { name: /^Remove/ }).click();
  await page.getByRole('button', { name: /^Save/ }).first().click();
  record(await until(async () => (await stored()).advisors.length === 1), 'one removed is gone once saved');

  // A question to an advisor, in a session.
  const sessions = (await graphql('query($w: ID!) { llmSessions(workspaceId: $w, page: 0, size: 20) { content { id } } }', { w: WORKSPACE })).llmSessions.content;
  if (sessions.length === 0) throw new Error('the workspace has no session to read');
  await page.route('**/graphql', async (route) => {
    const query = String(route.request().postDataJSON()?.query ?? '');
    if (!query.includes('llmSessionEvents(')) return route.continue();
    const real = await route.fetch();
    const parsed = await real.json();
    const like = parsed.data?.llmSessionEvents?.content?.[0];
    if (like !== undefined) {
      parsed.data.llmSessionEvents.content = [{
        ...like, id: '900001', kind: 'TOOL', actor: 'ask_advisor', decoratedBy: [],
        content: JSON.stringify({ advisor: 'Senior', question: 'Is dropping a column safe in a patch release?' }),
        result: JSON.stringify({ advisor: 'Senior', advice: 'No. Drop it in the next minor release.', tokens: 4210, seconds: 6, asked: 1, atMost: 3 }),
      }];
    }
    return route.fulfill({ response: real, body: JSON.stringify(parsed) });
  });
  await page.goto(`${BASE}/workspace/${WORKSPACE}/sessions/${sessions[0].id}`, { waitUntil: 'domcontentloaded' });
  const line = page.locator('article', { hasText: 'ask_advisor' }).first();
  await line.waitFor({ timeout: 15_000 });
  const said = await line.innerText();
  record(said.includes('Senior · 1 of 3 · 6 s · 4,210 tokens'), 'the session says who was asked, how many of how many, and what it cost');
  record(said.includes('Is dropping a column safe') && said.includes('No. Drop it in the next minor release.') && !said.includes('"advice"'), 'and shows the question and the advice as words, not as JSON');
  await page.screenshot({ path: shot('agent-advisors-session.png') });
} catch (cause) {
  record(false, `the check stopped: ${cause instanceof Error ? cause.message : String(cause)}`);
} finally {
  await page.unroute('**/graphql').catch(() => undefined);
  await sweep().catch(() => undefined);
}
await finish(browser);
