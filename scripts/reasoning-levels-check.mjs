/**
 * The levels a model has, listed on its page, are the ones offered wherever one
 * is chosen - and a task keeps the one it was started at. Issue #149.
 *
 * - The model's page takes a list, stores it in the order typed, and says so
 *   where the model is set to a level that is not on it, with the way to clear
 *   that.
 * - The agent's page and a chat's composer then offer those levels and no others.
 * - The Tasks page and an issue's Start by AI offer them too, on Default to
 *   begin with, which says what the agent's own is; the task that was started
 *   carries the level, and its page and its row in the list show it.
 * - On a phone nothing beside the Start by AI button runs past its panel.
 *
 * Makes its own provider on an `.invalid` host, model, agent, chat and issue,
 * and removes them.
 */
import { BASE, WORKSPACE, open, record, finish, shot, chooseOption, chosenOption, optionsOffered } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1500, height: 1000 } });
const stamp = Date.now();
const LEVELS = ['low', 'high', 'max'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const select = (id) => page.locator(`[data-select]#${id}`);
const offeredBy = async (id) => (await optionsOffered(page, select(id))).map((one) => one.value);

const provider = (await graphql(
  `mutation($w: ID!, $n: String!) { createModelProvider(input: { workspaceId: $w, name: $n, type: LLAMA_CPP, endpoint: "http://levels.example.invalid:8080" }) { id } }`,
  { w: WORKSPACE, n: `zz levels ${stamp}` },
)).createModelProvider;
let agent = null;
let chat = null;
let issue = null;
const started = [];
try {
  const model = (await graphql(
    `mutation($p: ID!) { createModel(input: { providerId: $p, name: "zz levels model", modelId: "glm", kind: CHAT, reasoningEffort: "medium" }) { id } }`,
    { p: provider.id },
  )).createModel;
  agent = (await graphql(`mutation($i: CreateAgentInput!) { createAgent(input: $i) { id name } }`, { i: { workspaceId: WORKSPACE, name: `zz levels agent ${stamp}`, type: 'LLM' } })).createAgent;
  await graphql(`mutation($id: ID!, $n: String!, $m: ID) { updateAgent(id: $id, input: { name: $n, modelId: $m }) { id } }`, { id: agent.id, n: agent.name, m: model.id });

  /* ------------------------------------------------------- the model's page */
  await page.goto(`${BASE}/workspace/${WORKSPACE}/models/${model.id}`, { waitUntil: 'domcontentloaded' });
  const box = page.locator('#reasoning-levels');
  record(await box.waitFor({ timeout: 20_000 }).then(() => true, () => false), "the model's page takes a list of its levels");
  record((await box.inputValue()) === '' && (await box.getAttribute('placeholder'))?.includes('minimal') === true, 'empty to begin with, showing what its provider takes');
  const note = page.locator('[data-testid="model-level-unlisted"]');
  record((await note.count()) === 0, 'and nothing is said of the level it is set to');
  // On a row of its own: beside the numbers it took their room, and one label ran over the next.
  const over = await page.locator('#context-window').evaluate((input) => {
    const labels = [...input.closest('section, form, div[class*="card"], main').querySelectorAll('label')].map((one) => one.getBoundingClientRect()).filter((one) => one.width > 0);
    return labels.filter((a, i) => labels.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)).length;
  });
  const width = await page.locator('#context-window').evaluate((input) => Math.round(input.getBoundingClientRect().width));
  record(over === 0 && width >= 60, `no label runs over another, and the numbers keep their room (${over} over, ${width}px)`);
  await box.fill('low, high, max, low');
  record((await note.innerText().catch(() => '')).includes('Medium'), 'a list without the level it is set to says so');
  await page.screenshot({ path: shot('reasoning-levels-model.png') });
  await note.locator('button').click();
  record((await note.count()) === 0, 'and Clear it takes that level off');
  await page.getByRole('button', { name: /^Save/ }).first().click();
  await page.getByText('Saved.', { exact: true }).waitFor({ timeout: 10_000 }).catch(() => undefined);
  const held = (await graphql(`query($id: ID!) { model(id: $id) { reasoningEffort reasoningLevels } }`, { id: model.id })).model;
  record(same(held.reasoningLevels, LEVELS) && held.reasoningEffort === null, `saved in the order typed, each once (${JSON.stringify(held)})`);

  /* ------------------------------------------- the agent's page, and a chat */
  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents/${agent.id}/settings`, { waitUntil: 'domcontentloaded' });
  await select('agent-reasoning-effort').waitFor({ timeout: 20_000 }).catch(() => undefined);
  const onAgent = await offeredBy('agent-reasoning-effort').catch(() => []);
  record(same(onAgent, ['', ...LEVELS]), `the agent's page offers those levels only (${onAgent.join(',')})`);
  await graphql(`mutation($id: ID!, $n: String!, $m: ID) { updateAgent(id: $id, input: { name: $n, modelId: $m, reasoningEffort: "high" }) { id } }`, { id: agent.id, n: agent.name, m: model.id });

  chat = (await graphql(`mutation($w: ID!, $a: ID!) { startChat(input: { workspaceId: $w, agentId: $a, title: "zz levels" }) { id } }`, { w: WORKSPACE, a: agent.id })).startChat;
  await page.goto(`${BASE}/chat/${chat.id}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="chat-effort"]').click({ timeout: 20_000 });
  const onChat = await page.locator('[data-testid="chat-effort-menu"] [data-effort]').evaluateAll((all) => all.map((one) => one.getAttribute('data-effort')));
  record(same(onChat, ['', ...LEVELS]), `and so does the chat's composer (${onChat.join(',')})`);

  /* -------------------------------------------------------- the Tasks page */
  await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks`, { waitUntil: 'domcontentloaded' });
  await select('task-worker').waitFor({ timeout: 20_000 });
  record((await select('task-reasoning-effort').count()) === 0, 'the Tasks page offers no level before there is an agent');
  await chooseOption(page, select('task-worker'), agent.id);
  await select('task-reasoning-effort').waitFor({ timeout: 10_000 }).catch(() => undefined);
  const onTask = await offeredBy('task-reasoning-effort').catch(() => []);
  record(same(onTask, ['', ...LEVELS]), `with one it offers its model's levels (${onTask.join(',')})`);
  record((await chosenOption(page, select('task-reasoning-effort'))) === '', 'on Default to begin with');
  record((await select('task-reasoning-effort').innerText()).includes('High'), "which says what the agent's own level is");
  const lines = await page.locator('label[for="task-reasoning-effort"]').evaluate((label) => Math.round(label.getBoundingClientRect().height));
  record(lines <= 22, `and its label stands on one line (${lines}px)`);
  await chooseOption(page, select('task-reasoning-effort'), 'max');
  await page.fill('#task-prompt', `zz levels task ${stamp}`);
  await page.screenshot({ path: shot('reasoning-levels-tasks.png') });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.waitForURL(/\/tasks\/\d+/, { timeout: 20_000 });
  const taskId = page.url().match(/tasks\/(\d+)/)[1];
  started.push(taskId);
  const task = (await graphql(`query($id: ID!) { task(id: $id) { reasoningEffort } }`, { id: taskId })).task;
  record(task.reasoningEffort === 'max', `the task was started at the level chosen (${task.reasoningEffort})`);
  const line = page.locator('[data-testid="task-level"]');
  await line.waitFor({ timeout: 10_000 }).catch(() => undefined);
  record((await line.innerText().catch(() => '')).includes('Max'), "the task's page shows it");
  await page.screenshot({ path: shot('reasoning-levels-task.png') });
  await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks`, { waitUntil: 'domcontentloaded' });
  const row = page.locator(`a[href$="/tasks/${taskId}"]`).first();
  await row.waitFor({ timeout: 20_000 });
  record((await row.locator('[data-testid="task-row-level"]').innerText().catch(() => '')) === 'Max', 'and so does its row in the list');

  /* ------------------------------------------------------- Start by AI */
  issue = (await graphql(`mutation($i: IssueInput!) { createIssue(input: $i) { id number } }`, {
    i: { workspaceId: WORKSPACE, title: `zz levels issue ${stamp}`, description: 'Do it.', assigneeKind: 'AGENT', assigneeId: agent.id },
  })).createIssue;
  for (const width of [390, 1500]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${issue.number}`, { waitUntil: 'domcontentloaded' });
    await select('issue-reasoning-effort').waitFor({ timeout: 20_000 }).catch(() => undefined);
    const fit = await page.locator('[data-testid="issue-ai"]').evaluate((element) => {
      const whole = element.getBoundingClientRect();
      const inside = [...element.querySelectorAll('button')].map((one) => one.getBoundingClientRect());
      return { count: inside.length, over: Math.max(...inside.map((one) => Math.round(one.right - whole.right))), page: document.documentElement.scrollWidth - window.innerWidth };
    });
    record(fit.over <= 0 && fit.page <= 0, `at ${width} Start by AI and its level fit their panel (${JSON.stringify(fit)})`);
    await page.locator('[data-testid="issue-ai"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot(`reasoning-levels-issue-${width}.png`) });
  }
  const onIssue = await offeredBy('issue-reasoning-effort').catch(() => []);
  record(same(onIssue, ['', ...LEVELS]), `Start by AI offers the same levels (${onIssue.join(',')})`);
  await chooseOption(page, select('issue-reasoning-effort'), 'low');
  await page.locator('[data-testid="issue-start-ai"]').click();
  await page.locator('[data-testid="issue-task-link"]').first().waitFor({ timeout: 30_000 });
  const own = (await graphql(`query($id: ID!) { issueTasks(issueId: $id) { id reasoningEffort } }`, { id: issue.id })).issueTasks;
  started.push(...own.map((one) => one.id));
  record(own.length === 1 && own[0].reasoningEffort === 'low', `and its task runs at the one chosen (${JSON.stringify(own)})`);
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  for (const id of started) {
    await graphql(`mutation($id: ID!) { stopTask(id: $id) { id } }`, { id }).catch(() => undefined);
    await graphql(`mutation($id: ID!) { deleteTask(id: $id) }`, { id }).catch(() => undefined);
  }
  if (issue !== null) await graphql(`mutation($id: ID!) { deleteIssue(id: $id) }`, { id: issue.id }).catch(() => undefined);
  if (chat !== null) await graphql(`mutation($id: ID!) { deleteChat(id: $id) }`, { id: chat.id }).catch(() => undefined);
  if (agent !== null) await graphql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: agent.id }).catch(() => undefined);
  await graphql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: provider.id }).catch(() => undefined);
}
await finish(browser);
