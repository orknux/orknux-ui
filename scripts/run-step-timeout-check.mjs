/**
 * A step's panel on a run's page says the timeout it was held to.
 *
 * A step cut short reads against the number that cut it, and one still
 * running says how long it has - which until now meant opening the workflow
 * and the node. A step with a timeout shows it; one without says None; a
 * trigger, which times nothing, shows no row. What fills the field is the
 * server's (NodeTimeoutTest); here the drawing is under test, so the run is a
 * fixture. Makes nothing and removes nothing.
 */
import { BASE, WORKSPACE, open, record, drawn, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1500, height: 1000 } });

const DETAIL = {
  id: '99001',
  workspaceId: WORKSPACE,
  workflowId: '4242',
  workflowName: 'Incident response',
  status: 'COMPLETED',
  trigger: 'MANUAL',
  startedAt: '2026-09-24T09:00:00Z',
  finishedAt: '2026-09-24T09:00:20Z',
  durationSeconds: 20,
  error: null,
  workflowAssigned: true,
  stoppedAtNodeKey: null,
  stoppedReason: null,
  startedFrom: null,
  steps: [
    {
      key: 'start', kind: 'TRIGGER', name: 'Started', description: null, status: 'COMPLETED',
      startedAt: '2026-09-24T09:00:00Z', finishedAt: '2026-09-24T09:00:00Z', durationSeconds: 0,
      input: null, output: '{}', error: null, actionId: null, conditionId: null, agentId: null,
      sessionId: null, branch: null, attempts: 1, carriedOver: false, x: 0, y: 0,
    },
    {
      key: 'talker', kind: 'AGENT', name: 'Timed', description: null, status: 'COMPLETED',
      startedAt: '2026-09-24T09:00:01Z', finishedAt: '2026-09-24T09:00:12Z', durationSeconds: 11,
      input: '{}', output: 'Looked into it.', error: null, actionId: null, conditionId: null,
      agentId: '5', sessionId: null, branch: null, attempts: 1, timeoutSeconds: 330, carriedOver: false, x: 260, y: 0,
    },
    {
      key: 'quiet', kind: 'AGENT', name: 'Untimed', description: null, status: 'COMPLETED',
      startedAt: '2026-09-24T09:00:13Z', finishedAt: '2026-09-24T09:00:20Z', durationSeconds: 7,
      input: '{}', output: 'Done.', error: null, actionId: null, conditionId: null,
      agentId: '6', sessionId: null, branch: null, attempts: 1, carriedOver: false, x: 520, y: 0,
    },
  ],
  edges: [
    { source: 'start', target: 'talker', branch: null },
    { source: 'talker', target: 'quiet', branch: null },
  ],
  logs: [],
  pictures: [],
  speeches: [],
  temporalUrl: null,
  // What the page reads off every run, whatever its steps: the server always answers them.
  source: null,
  parentExecutionId: null,
  cost: { amount: null, partlyUnpriced: false, sessions: 0 },
  version: null,
  parameters: [],
};

await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  if (body.includes('execution(id:')) {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { execution: DETAIL } }) });
    return;
  }
  await route.continue();
});

await page.goto(`${BASE}/workspace/${WORKSPACE}/executions/${DETAIL.id}`, { waitUntil: 'domcontentloaded' });
record(await drawn(page, 'the run'), 'a run opens');

const node = (name) => page.locator('.react-flow__node', { hasText: name }).first();
const close = async () => {
  await page.getByRole('button', { name: /Close node details/ }).click({ force: true });
  await page.waitForTimeout(800);
};
const timeoutOf = async (name) => {
  await node(name).waitFor({ timeout: 30_000 }).catch(() => undefined);
  await node(name).click({ force: true });
  await page.locator('aside').filter({ hasText: name }).waitFor({ timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(300);
  if ((await page.locator('aside').filter({ hasText: name }).count()) === 0) return 'no panel opened';
  const row = page.locator('aside [data-testid="step-timeout"]');
  return (await row.count()) === 0 ? null : (await row.innerText()).trim();
};

const timed = await timeoutOf('Timed');
record(timed === '5m 30s', `a step with a timeout says it (${timed})`);
await close();
const untimed = await timeoutOf('Untimed');
record(untimed === 'None', `a step without one says None (${untimed})`);
await close();
const started = await timeoutOf('Started');
record(started === null, `a trigger shows no timeout row (${started})`);

await finish(browser);
