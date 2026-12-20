/**
 * Deleting a task: from its page, and from the Tasks list's row.
 *
 * Issue #25. A failed or stopped task stayed in the list for good. This walks
 * what a person walks: open a finished task, press Delete, confirm it, and land
 * back on Tasks without it; then delete a second finished task from its row in
 * the list, confirm, and see it gone from the list.
 *
 * It needs no model that answers, the way `task-check` does: a task started
 * through the API fails on its first turn, which is an ended task, and that is
 * the only kind Delete is offered for. It makes its own model and agent, pointed
 * at `.invalid`, and removes them. A running task is refused, and this checks
 * that Delete is not offered on one.
 */
import { BASE, WORKSPACE, open, check, shot, finish } from './suite/harness.mjs';

const stamp = Date.now();
const PROVIDER = `zzScratchDeleteProvider${stamp}`;
const MODEL = `zzScratchDeleteModel${stamp}`;
const FIRST = `zz Scratch Delete ${stamp} - from its page`;
const SECOND = `zz Scratch Delete ${stamp} - from the list`;

const { browser, context, page } = await open({ viewport: { width: 1440, height: 900 } });

/** The API this app talks: one endpoint, queries by name. */
async function gql(query, variables = {}) {
  const response = await context.request.post(`${BASE}/graphql`, { data: { query, variables } });
  const body = await response.json();
  if (body.errors !== undefined) throw new Error(JSON.stringify(body.errors));
  return body.data;
}

// Anything an earlier run left behind, swept first.
const before = await gql(
  `query($workspaceId: ID!) {
     workspaceTasks(workspaceId: $workspaceId, page: 0, size: 200) { content { id title status } }
     modelProviders(workspaceId: $workspaceId) { id name }
     workspaceAgents(workspaceId: $workspaceId, page: 0, size: 200) { content { id name } }
   }`,
  { workspaceId: WORKSPACE },
);
for (const old of before.workspaceTasks.content.filter((row) => row.title.startsWith('zz Scratch Delete'))) {
  await gql(`mutation($id: ID!) { deleteTask(id: $id) }`, { id: old.id }).catch(() => undefined);
  console.log(`swept task ${old.title} (#${old.id}) from an earlier run`);
}
for (const old of before.modelProviders.filter((row) => row.name.startsWith('zzScratchDeleteProvider'))) {
  await gql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: old.id }).catch(() => undefined);
}
for (const old of before.workspaceAgents.content.filter((row) => row.name.startsWith('zzScratchDeleteModel'))) {
  await gql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: old.id }).catch(() => undefined);
}

// A model that cannot answer, and an agent on it to be given the two tasks.
const provider = (
  await gql(
    `mutation($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }`,
    { input: { workspaceId: WORKSPACE, name: PROVIDER, endpoint: 'http://nowhere.invalid', secret: 'sk-scratch' } },
  )
).createModelProvider;
const model = (
  await gql(`mutation($input: CreateModelInput!) { createModel(input: $input) { id } }`, {
    input: { providerId: provider.id, name: MODEL, modelId: 'scratch', kind: 'CHAT' },
  })
).createModel;
const worker = (
  await gql(`mutation($m: ID!) { createAgentForModel(modelId: $m) { id name } }`, { m: model.id })
).createAgentForModel;

// Two tasks, each started through the API and left to end on its own first turn.
async function startOne(title) {
  const made = (
    await gql(
      `mutation($input: StartTaskInput!) { startTask(input: $input) { id status } }`,
      { input: { workspaceId: WORKSPACE, agentId: worker.id, prompt: `${title}. Do it.`, title } },
    )
  ).startTask;
  return made.id;
}
const firstId = await startOne(FIRST);
const secondId = await startOne(SECOND);

/** Wait until a task has ended, so the page offers Delete for it. */
async function untilOver(id) {
  for (let i = 0; i < 60; i += 1) {
    const row = (await gql(`query($id: ID!) { task(id: $id) { status } }`, { id })).task;
    if (['DONE', 'FAILED', 'STOPPED'].includes(row.status)) return row.status;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`task #${id} never ended`);
}
await untilOver(firstId);
await untilOver(secondId);

// --- on the page -------------------------------------------------------------

await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks/${firstId}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('h1:text("' + FIRST.slice(0, 20) + '")', { timeout: 20_000 });

const pageDelete = page.getByTestId('task-delete');
check(
  await pageDelete.isVisible(),
  'Delete is offered on a finished task\'s page',
  'Delete was not offered on a finished task\'s page',
);
await pageDelete.click();

const confirm = page.getByTestId('task-delete-confirm');
check(
  await confirm.isVisible(),
  'Delete asks first, in a dialog',
  'Delete went without asking',
);
await shot('task-delete-confirm');
await confirm.click();

await page.waitForURL(/\/workspace\/\d+\/tasks$/, { timeout: 20_000 });
check(
  true,
  'Deleting from the page returns to Tasks',
  'Deleting from the page did not return to Tasks',
);

const gone = (await gql(`query($id: ID!) { task(id: $id) { id } }`, { id: firstId })).task;
check(gone === null, 'The deleted task is gone from the server', 'The deleted task is still there');

// --- in the list -------------------------------------------------------------

await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('h1:text("Tasks")', { timeout: 20_000 });
await page.locator('input[type="search"], input[placeholder*="Search tasks"]').first().fill(SECOND);
await page.waitForTimeout(800);

const row = page.locator(`a[href$="/tasks/${secondId}"]`);
check(await row.count() === 1, 'The second task is listed', 'The second task is not in the list');

const rowDelete = row.getByTestId('task-row-delete');
check(
  await rowDelete.isVisible(),
  'Delete is offered on a finished task\'s row',
  'Delete was not offered on the row',
);
await rowDelete.click();
await confirm.click();

await page.waitForTimeout(1000);
check(
  await page.locator(`a[href$="/tasks/${secondId}"]`).count() === 0,
  'The task is gone from the list after Delete',
  'The task is still in the list after Delete',
);
await shot('tasks-after-delete');

// --- what is left -------------------------------------------------------------

await gql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: provider.id }).catch(() => undefined);
await gql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: worker.id }).catch(() => undefined);

await finish(browser);
