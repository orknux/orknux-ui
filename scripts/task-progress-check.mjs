/**
 * A task publishes from its own tool, and the list and header follow it.
 *
 * The provider is a tiny OpenAI-shaped stub the server can reach; unlike a
 * browser route fixture, this exercises the real task shed, persistence,
 * GraphQL and state stream. Start scripts/suite/task-progress-stub.py where the
 * server can reach it and set ORKNUX_PROGRESS_STUB to that address.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_PROGRESS_STUB ?? 'http://localhost:8201';
const stamp = Date.now();
const title = `zz progress check ${stamp}`;
const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
let provider, worker, task;
try {
  provider = (await graphql(`mutation($input: CreateModelProviderInput!) {
    createModelProvider(input: $input) { id }
  }`, { input: { workspaceId: WORKSPACE, name: `zzProgress${stamp}`, endpoint: STUB, secret: 'sk-scratch' } })).createModelProvider;
  const model = (await graphql(`mutation($input: CreateModelInput!) { createModel(input: $input) { id } }`, {
    input: { providerId: provider.id, name: `zzProgress${stamp}`, modelId: 'progress-stub', kind: 'CHAT' },
  })).createModel;
  worker = (await graphql(`mutation($id: ID!) { createAgentForModel(modelId: $id) { id } }`, { id: model.id })).createAgentForModel;
  task = (await graphql(`mutation($input: StartTaskInput!) { startTask(input: $input) { id } }`, {
    input: { workspaceId: WORKSPACE, agentId: worker.id, title, prompt: 'Publish progress for the browser check.' },
  })).startTask;

  const query = `query($id: ID!) { task(id: $id) { status progressPercent progressNote progressAt expectedFinishAt } }`;
  const waitForProgress = async (percent) => {
    const until = Date.now() + 50_000;
    while (Date.now() < until) {
      const found = (await graphql(query, { id: task.id })).task;
      if (found.progressPercent === percent) return found;
      if (['FAILED', 'STOPPED'].includes(found.status)) throw new Error(`Task stopped: ${JSON.stringify(found)}`);
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    throw new Error(`Progress never reached ${percent}%`);
  };
  const first = await waitForProgress(25);
  record(first.progressNote === 'Plan ready' && first.progressAt && first.expectedFinishAt, 'GraphQL reads the first published estimate');

  await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks/${task.id}`, { waitUntil: 'domcontentloaded' });
  const progress = page.getByTestId('task-progress');
  await progress.waitFor({ state: 'visible', timeout: 20_000 });
  record((await progress.innerText()).includes('25%'), 'the task header shows the bar and first percent');
  record((await progress.getAttribute('title')) === 'Plan ready', 'the header exposes the note as its hover title');
  record((await progress.getByRole('progressbar').getAttribute('aria-valuenow')) === '25', 'the bar has an accessible value');
  record((await progress.innerText()).includes('min left'), 'the header shows the estimated time left');

  await waitForProgress(50);
  await page.waitForFunction(() => document.querySelector('[data-testid="task-progress"]')?.textContent?.includes('50%'), null, { timeout: 20_000 });
  record((await progress.getAttribute('title')) === 'Half done', 'the header updates live without a reload');
  await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks`, { waitUntil: 'domcontentloaded' });
  const row = page.locator(`a[href$="/tasks/${task.id}"]`);
  await row.waitFor({ state: 'visible', timeout: 20_000 });
  record((await page.getByText('Progress', { exact: true }).count()) > 0, 'the list has a Progress column');
  record((await row.getByTestId('task-progress').innerText()).includes('50%'), 'the list shows the published bar and percent');
  record((await row.getByTestId('task-progress').innerText()).includes('min left'), 'the list shows time left');

  await waitForProgress(75);
  await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks/${task.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('[data-testid="task-progress"]')?.textContent?.includes('overdue'), null, { timeout: 20_000 });
  record((await page.getByTestId('task-progress').innerText()).includes('overdue'), 'an elapsed estimate is overdue while still working');
  console.log(`task ${task.id}: ${JSON.stringify(await graphql(query, { id: task.id }))}`);
} finally {
  if (task) {
    await graphql(`mutation($id: ID!) { stopTask(id: $id) { id } }`, { id: task.id }).catch(() => undefined);
    await graphql(`mutation($id: ID!) { deleteTask(id: $id) }`, { id: task.id }).catch(() => undefined);
  }
  if (worker) await graphql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: worker.id }).catch(() => undefined);
  if (provider) await graphql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: provider.id }).catch(() => undefined);
}
await finish(browser);
