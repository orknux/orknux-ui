/**
 * A task that has no place for its turn is Queued, and says why. Issue #41.
 *
 * With the server's Agent turns at once at 1, a first task takes the one place
 * and holds it - its model is a stub that does not answer until it is told to.
 * A second task started behind it finds every place taken. It used to wait a
 * couple of minutes inside the turn and then fail, the page reading Working all
 * the while. What is asserted is what somebody looking would see:
 *
 *  - the list row says Queued, with the reason and the place in the queue;
 *  - the task's own page says Queued, with the same reason;
 *  - the list's State filter finds it by Queued;
 *  - and when the place frees, it takes its turn and both tasks end Done.
 *
 * It builds its own provider, model and agent, points the model at a stub it
 * runs itself, and puts Agent turns at once back where it found it.
 */
import http from 'node:http';

import { BASE, WORKSPACE, open, check, shot, finish, chooseOption } from './suite/harness.mjs';

const stamp = Date.now();
const PROVIDER = `zzScratchQueueProvider${stamp}`;
const MODEL = `zzScratchQueueModel${stamp}`;
const FIRST = `zz Scratch Queue ${stamp} first - holds the only place`;
const SECOND = `zz Scratch Queue ${stamp} second - has to wait for it`;

const { browser, context, page } = await open({ viewport: { width: 1440, height: 900 } });

async function gql(query, variables = {}) {
  const response = await context.request.post(`${BASE}/graphql`, { data: { query, variables } });
  const body = await response.json();
  if (body.errors !== undefined) throw new Error(JSON.stringify(body.errors));
  return body.data;
}

// --- a model that holds its answer until told ---------------------------------

let release = () => undefined;
const released = new Promise((resolve) => {
  release = resolve;
});
let asked = 0;
const stub = http.createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => {
    body += chunk;
  });
  request.on('end', async () => {
    // Only a chat is held. The provider is probed with other requests, and a probe that hangs says nothing.
    if (!request.url.includes('/chat/completions')) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{"data":[]}');
      return;
    }
    asked += 1;
    await released;
    const frames = [
      '{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"task_done","arguments":"{\\"summary\\":\\"Done.\\"}"}}]}}]}',
      '{"choices":[{"delta":{}}],"usage":{"prompt_tokens":7,"completion_tokens":2}}',
    ];
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.end(frames.map((frame) => `data: ${frame}\n\n`).join('') + 'data: [DONE]\n\n');
  });
});
// The server calls it: from a container, 127.0.0.1 is the container. ORKNUX_STUB_HOST is this machine as it reaches it.
const STUB_HOST = process.env.ORKNUX_STUB_HOST ?? '127.0.0.1';
await new Promise((resolve) => stub.listen(0, STUB_HOST === '127.0.0.1' ? '127.0.0.1' : '0.0.0.0', resolve));
const endpoint = `http://${STUB_HOST}:${stub.address().port}`;

// --- what an earlier run left, and the fixture ---------------------------------

const before = await gql(
  `query($workspaceId: ID!) {
     workspaceTasks(workspaceId: $workspaceId, page: 0, size: 200) { content { id title status } }
     modelProviders(workspaceId: $workspaceId) { id name }
     workspaceAgents(workspaceId: $workspaceId, page: 0, size: 200) { content { id name } }
     bulkheads { turnsEnabled turnsAtOnce turnWaitSeconds heapEnabled heapPercent memoryEnabled turnMemoryMb toolResultKb }
   }`,
  { workspaceId: WORKSPACE },
);
for (const old of before.workspaceTasks.content.filter((row) => row.title.startsWith('zz Scratch Queue'))) {
  if (!['DONE', 'FAILED', 'STOPPED'].includes(old.status)) {
    await gql(`mutation($id: ID!) { stopTask(id: $id) { id } }`, { id: old.id }).catch(() => undefined);
  }
  await gql(`mutation($id: ID!) { deleteTask(id: $id) }`, { id: old.id }).catch(() => undefined);
}
for (const old of before.modelProviders.filter((row) => row.name.startsWith('zzScratchQueueProvider'))) {
  await gql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: old.id }).catch(() => undefined);
}
for (const old of before.workspaceAgents.content.filter((row) => row.name.startsWith('zzScratchQueueModel'))) {
  await gql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: old.id }).catch(() => undefined);
}

const original = before.bulkheads;
const bulkheadsInput = (turnsAtOnce) => ({
  turnsEnabled: true,
  turnsAtOnce,
  turnWaitSeconds: original.turnWaitSeconds,
  heapEnabled: original.heapEnabled,
  heapPercent: original.heapPercent,
  memoryEnabled: original.memoryEnabled,
  turnMemoryMb: original.turnMemoryMb,
  toolResultKb: original.toolResultKb,
});
const setPlaces = (turnsAtOnce) =>
  gql(`mutation($input: BulkheadsInput!) { setBulkheads(input: $input) { turnsAtOnce } }`, {
    input: bulkheadsInput(turnsAtOnce),
  });

const provider = (
  await gql(`mutation($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }`, {
    input: { workspaceId: WORKSPACE, name: PROVIDER, endpoint, secret: 'sk-scratch' },
  })
).createModelProvider;
const model = (
  await gql(`mutation($input: CreateModelInput!) { createModel(input: $input) { id } }`, {
    input: { providerId: provider.id, name: MODEL, modelId: 'scratch', kind: 'CHAT' },
  })
).createModel;
const worker = (
  await gql(`mutation($m: ID!) { createAgentForModel(modelId: $m) { id name } }`, { m: model.id })
).createAgentForModel;

const start = async (prompt) =>
  (
    await gql(`mutation($input: StartTaskInput!) { startTask(input: $input) { id status } }`, {
      input: { workspaceId: WORKSPACE, prompt, title: prompt, agentId: worker.id },
    })
  ).startTask.id;
const stateOf = async (id) =>
  (
    await gql(`query($id: ID!) { task(id: $id) { status queuedBecause queuePosition turnsSpent endedBecause } }`, { id })
  ).task;
const until = async (what, done, within = 30_000) => {
  const limit = Date.now() + within;
  for (;;) {
    const found = await done();
    if (found) return found;
    if (Date.now() > limit) return null;
    await page.waitForTimeout(250);
  }
};

let first = null;
let second = null;
try {
  await setPlaces(1);

  // --- the first task takes the one place and holds it ---------------------------
  first = await start(FIRST);
  const holding = await until('the first task asked its model', () => asked >= 1);
  check(
    holding === true,
    'the first task has its place: its model was asked and is holding the answer',
    'the first task never reached its model',
  );

  // --- the second finds every place taken ----------------------------------------
  second = await start(SECOND);
  const queued = await until('the second is Queued', async () => {
    const one = await stateOf(second);
    return one.status === 'QUEUED' && one.queuedBecause !== null ? one : null;
  });
  check(
    queued !== null,
    `the second task is Queued, not Working and not Failed: "${queued?.queuedBecause}"`,
    `the second task was ${(await stateOf(second)).status} instead of Queued`,
  );
  check(
    queued !== null && queued.queuedBecause === 'waiting for a free place - 1 agent turn is running',
    'it says why: every place is taken',
    `it said "${queued?.queuedBecause}" instead of why`,
  );
  check(
    queued !== null && queued.queuePosition === 1 && queued.turnsSpent === 0,
    'it is first in the queue and has spent no turn waiting',
    `its place was ${queued?.queuePosition} with ${queued?.turnsSpent} turns spent`,
  );

  // --- the list says so ---------------------------------------------------------------
  await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks`, { waitUntil: 'domcontentloaded' });
  const row = page.locator(`a[href$="/tasks/${second}"]`);
  await row.first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  check(
    (await row.getAttribute('data-task-status')) === 'QUEUED',
    'the list row is marked Queued',
    `the list row was ${await row.getAttribute('data-task-status')}`,
  );
  check(
    (await row.locator('[data-state]').innerText()).trim() === 'Queued',
    'and the state column reads Queued',
    `the state column read "${(await row.locator('[data-state]').innerText()).trim()}"`,
  );
  const why = (await row.locator('[data-testid="task-queued-why"]').innerText()).trim();
  check(
    why.includes('waiting for a free place - 1 agent turn is running') && why.includes('number 1 in the queue'),
    `the list row says why and where it stands: "${why}"`,
    `the list row said "${why}"`,
  );
  // The row cuts a long reason to one line; the whole of it is on hover (rc.8 cross-test).
  const whyTitle = (await row.locator('[data-testid="task-queued-why"]').getAttribute('title')) ?? '';
  check(whyTitle === why, 'and the whole reason is its tooltip', `its tooltip was "${whyTitle}", not "${why}"`);
  await page.screenshot({ path: shot('task-queued-list.png'), fullPage: true });

  // --- and the State filter finds it by Queued -------------------------------------
  await chooseOption(page, '#task-status', 'QUEUED');
  await page.waitForFunction(
    () => [...document.querySelectorAll('a[data-task-status]')].every((el) => el.getAttribute('data-task-status') === 'QUEUED'),
    undefined,
    { timeout: 15_000 },
  );
  check(
    (await page.locator(`a[href$="/tasks/${second}"]`).count()) === 1 &&
      (await page.locator(`a[href$="/tasks/${first}"]`).count()) === 0,
    'the State filter on Queued lists the waiting task and leaves out the one that is Working',
    'the State filter on Queued did not list exactly the waiting task',
  );

  // --- its own page --------------------------------------------------------------
  await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks/${second}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="task-state"]', { timeout: 20_000 });
  check(
    (await page.locator('[data-testid="task-state"]').innerText()).trim() === 'Queued',
    'the task page reads Queued',
    `the task page read "${(await page.locator('[data-testid="task-state"]').innerText()).trim()}"`,
  );
  const pageWhy = (await page.locator('[data-testid="task-queued-why"]').innerText()).trim();
  check(
    pageWhy.includes('waiting for a free place - 1 agent turn is running') && pageWhy.includes('number 1 in the queue'),
    `and says why: "${pageWhy}"`,
    `the task page said "${pageWhy}"`,
  );
  await page.screenshot({ path: shot('task-queued-page.png'), fullPage: true });

  // --- the place frees: the first finishes, and the queued one takes its turn ---------
  release();
  const both = await until(
    'both are done',
    async () => {
      const a = await stateOf(first);
      const b = await stateOf(second);
      return ['DONE', 'FAILED', 'STOPPED'].includes(a.status) && ['DONE', 'FAILED', 'STOPPED'].includes(b.status)
        ? [a, b]
        : null;
    },
    90_000,
  );
  check(
    both !== null && both[0].status === 'DONE' && both[1].status === 'DONE',
    'when the place freed the queued task took its turn: both are Done',
    `the tasks ended ${both?.map((one) => `${one.status} (${one.endedBecause})`).join(' and ')}`,
  );
} finally {
  release();
  await setPlaces(original.turnsAtOnce).catch(() => undefined);
  for (const id of [first, second]) {
    if (id === null) continue;
    await gql(`mutation($id: ID!) { stopTask(id: $id) { id } }`, { id }).catch(() => undefined);
    await gql(`mutation($id: ID!) { deleteTask(id: $id) }`, { id }).catch(() => undefined);
  }
  await gql(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id: worker.id }).catch(() => undefined);
  await gql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: provider.id }).catch(() => undefined);
  stub.close();
}

await finish(browser);
