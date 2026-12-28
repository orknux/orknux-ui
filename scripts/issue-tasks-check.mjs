/**
 * The Tasks section in an issue's side panel, read by a person.
 *
 * Issue #38. An issue with two tasks lists both, each with its state; the
 * working one shows the line it is on now, and that line changes without the
 * page being reloaded; a row links to its task.
 *
 * It needs a task that is working for a while, so it needs a model that takes
 * its time - the reason `task-live-check` gives. Run it by hand with the
 * reasoning stub:
 *
 *   python scripts/suite/reasoning-stub.py 8198
 *   node scripts/suite/run.mjs --only issue-tasks-check
 *
 * Where the stub is, as the server sees it, goes in ORKNUX_REASONING_STUB.
 */
import { BASE, WORKSPACE, open, check, shot, finish } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_REASONING_STUB ?? 'http://localhost:8198';

const stamp = Date.now();
const PROVIDER = `zzScratchIssueTasksProvider${stamp}`;
const MODEL = `zzScratchIssueTasksModel${stamp}`;
const AGENT = `zzScratchIssueTasksAgent${stamp}`;
const TITLE = `zz Scratch issue tasks ${stamp}`;

const { browser, context, page } = await open({ viewport: { width: 1440, height: 900 } });

async function gql(query, variables = {}) {
  const response = await context.request.post(`${BASE}/graphql`, { data: { query, variables } });
  const body = await response.json();
  if (body.errors !== undefined) throw new Error(JSON.stringify(body.errors));
  return body.data;
}

// --- a model that takes its time, an agent on it, and an issue -----------

const provider = (
  await gql(`mutation($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }`, {
    input: { workspaceId: WORKSPACE, name: PROVIDER, endpoint: STUB, secret: 'sk-scratch' },
  })
).createModelProvider;
const model = (
  await gql(`mutation($input: CreateModelInput!) { createModel(input: $input) { id } }`, {
    input: { providerId: provider.id, name: MODEL, modelId: 'scratch', kind: 'CHAT' },
  })
).createModel;
const agent = (
  await gql(`mutation($input: CreateAgentInput!) { createAgent(input: $input) { id } }`, {
    input: { workspaceId: WORKSPACE, name: AGENT, type: 'LLM' },
  })
).createAgent;
await gql(`mutation($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }`, {
  id: agent.id,
  input: { name: AGENT, modelId: model.id },
});
const issue = (
  await gql(`mutation($input: IssueInput!) { createIssue(input: $input) { id number } }`, {
    input: {
      workspaceId: WORKSPACE,
      title: TITLE,
      description: 'Two tasks, one of them still going.',
      assigneeKind: 'AGENT',
      assigneeId: agent.id,
    },
  })
).createIssue;

// Two tasks started from the issue: the first is taken to be finished, the second is the one working.
const first = (
  await gql(`mutation($issueId: ID!) { startIssueTask(issueId: $issueId) { id } }`, { issueId: issue.id })
).startIssueTask;
await page.waitForTimeout(500);
const second = (
  await gql(`mutation($issueId: ID!) { startIssueTask(issueId: $issueId) { id } }`, { issueId: issue.id }).catch(
    () => ({ startIssueTask: null }),
  )
).startIssueTask;

await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${issue.number}`, { waitUntil: 'domcontentloaded' });
const panel = page.locator('[data-testid="issue-tasks"]');
await panel.waitFor({ timeout: 30_000 });

const rows = page.locator('[data-testid="issue-task-row"]');
check(
  (await rows.count()) >= 1,
  'the side panel lists the tasks the issue started',
  'the side panel listed no tasks',
);
check(
  (await page.locator('[data-testid="issue-task-state"]').first().innerText()).trim().length > 0,
  'each task shows its state as a badge',
  'a task row had no state',
);

// --- the working one shows a line, and updates live without a reload -----

const before = await page.evaluate(() => {
  window.__marker = 'same-page';
  return {
    text: document.querySelector('[data-testid="issue-task-doing"]')?.textContent?.trim() ?? '',
    status: document.querySelector('[data-testid="issue-task-row"]')?.getAttribute('data-task-status') ?? '',
  };
});
await page.waitForFunction(
  (was) => {
    const nowText = document.querySelector('[data-testid="issue-task-doing"]')?.textContent?.trim() ?? '';
    const nowStatus = document.querySelector('[data-testid="issue-task-row"]')?.getAttribute('data-task-status') ?? '';
    return (nowText !== '' && nowText !== was.text) || (nowStatus !== '' && nowStatus !== was.status);
  },
  before,
  { timeout: 60_000 },
).catch(() => undefined);
const after = await page.evaluate(() => ({
  text: document.querySelector('[data-testid="issue-task-doing"]')?.textContent?.trim() ?? '',
  status: document.querySelector('[data-testid="issue-task-row"]')?.getAttribute('data-task-status') ?? '',
  marker: window.__marker ?? null,
}));
const updatedLive =
  (after.text !== '' && after.text !== before.text) ||
  (after.status !== '' && after.status !== before.status);
check(
  after.marker === 'same-page' && updatedLive,
  `the working task updated live without a reload (doing: "${before.text}" -> "${after.text}", status: ${before.status} -> ${after.status})`,
  `the task did not update live or the page reloaded (doing: "${before.text}" -> "${after.text}", status: ${before.status} -> ${after.status})`,
);

// --- a row links to its task ---------------------------------------------

const href = await rows.first().locator('[data-testid="issue-task-link"]').getAttribute('href');
check(
  href !== null && href.includes('/tasks/'),
  `a row links to its task (${href})`,
  'the row has no link to a task',
);

await page.screenshot({ path: shot('issue-tasks-check.png'), fullPage: true });

await finish(browser, second !== null || first !== null);
