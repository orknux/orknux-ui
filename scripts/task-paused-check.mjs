/**
 * A task whose agent is switched off says so, instead of Working. Issue #40.
 *
 * Task #23's agent was switched off while its task still read Working, and
 * nothing on the task page, the task list or the issue said why nothing was
 * happening. The server now answers `paused { kind reason ... }` on a task that
 * is held - its status is still RUNNING, because the fact is the agent's - and
 * three screens read it:
 *
 *   - the task page's header says Paused and why, links the agent's settings
 *     and offers its switch right there; a model switched off links the model
 *     and offers no switch, since that is not the agent's;
 *   - the task list's state column says Paused, with the reason under it, and
 *     a task at work beside it still says Working;
 *   - an issue's task row says "gpt-x · Paused - gpt-x is switched off";
 *   - switching an agent off from the Agents list asks first when it has tasks
 *     in flight, naming them, and switches nothing until it is confirmed.
 *
 * The tasks are answered in the browser, as `task-header-check` answers its
 * own: what is checked is a screen given one answer, and a task held mid-turn
 * on a real model is a race a check cannot win twice. That the server gives
 * that answer is the server's `TaskPauseTest`. The issue and the agent the last
 * two parts open are real - made here and removed again - so the row that is
 * read is the issue page's own and the switch that is pressed is the list's.
 */
import { BASE, WORKSPACE, open, record, drawn, finish, shot } from './suite/harness.mjs';

const TASK = '99999921';
const WORKING = '99999922';
const SESSION = '99999923';
const AGENT = '99999924';
const MODEL = '99999925';

const now = () => new Date().toISOString();

/** A task as the server describes one, at work unless told otherwise. */
const taskOf = (over = {}) => ({
  id: TASK,
  workspaceId: WORKSPACE,
  title: 'Label the task log lines',
  prompt: 'Label the task log lines.',
  agentId: AGENT,
  agentName: 'gpt-x',
  modelId: MODEL,
  status: 'RUNNING',
  sessionId: SESSION,
  issueId: null,
  createdBy: 'alice',
  createdAt: now(),
  startedAt: now(),
  finishedAt: null,
  turnsSpent: 3,
  turnsAllowed: 40,
  workedSeconds: 95,
  secondsAllowed: 7200,
  waitingUntil: null,
  outcome: null,
  endedBecause: null,
  requests: [],
  grants: [],
  messages: [],
  spent: null,
  paused: null,
  ...over,
});

const AGENT_OFF = {
  kind: 'AGENT_OFF',
  reason: 'gpt-x is switched off',
  agentId: AGENT,
  agentName: 'gpt-x',
  modelId: MODEL,
  modelName: 'gpt-x-large',
};

const MODEL_OFF = {
  kind: 'MODEL_OFF',
  reason: 'The model gpt-x-large is switched off',
  agentId: AGENT,
  agentName: 'gpt-x',
  modelId: MODEL,
  modelName: 'gpt-x-large',
};

/** What the page is answered with; the parts below change it between looks. */
let task = taskOf({ paused: AGENT_OFF });

/** Every `setAgentEnabled` the page sent: which agent, and which way. */
const switched = [];

/** What the Agents list is told the agent is doing; set once the agent exists. */
let inFlight = [];

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const json = (data) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });

await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  if (body.includes('task(id: $id)')) return route.fulfill(json({ task }));
  if (body.includes('workspaceTasks(')) {
    return route.fulfill(
      json({
        workspaceTasks: {
          totalElements: 2,
          content: [
            taskOf({ paused: AGENT_OFF }),
            taskOf({ id: WORKING, title: 'Write the changelog', agentName: 'sonnet' }),
          ],
        },
      }),
    );
  }
  if (body.includes('llmSessionEvents')) {
    return route.fulfill(json({ llmSessionEvents: { content: [], page: 0, size: 200, totalElements: 0, totalPages: 0 } }));
  }
  if (body.includes('sessionScratchpads')) return route.fulfill(json({ sessionScratchpads: [] }));
  if (body.includes('issueTasks(')) return route.fulfill(json({ issueTasks: [taskOf({ paused: AGENT_OFF })] }));
  if (body.includes('agentTasksInFlight(')) return route.fulfill(json({ agentTasksInFlight: inFlight }));
  if (body.includes('setAgentEnabled(')) {
    const sent = JSON.parse(body).variables ?? {};
    switched.push({ id: String(sent.id), enabled: sent.enabled });
    // The fabricated agent is nobody's to switch; the real one below goes through.
    if (String(sent.id) === AGENT) {
      task = taskOf();
      return route.fulfill(json({ setAgentEnabled: { id: AGENT, enabled: sent.enabled } }));
    }
  }
  return route.continue();
});

// One frame and a close: a real stream would carry a real task and replace this one.
await page.route('**/api/tasks/*/stream*', (route) =>
  route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: 'event: end\ndata: {}\n\n' }),
);

const text = async (locator) => ((await locator.count()) > 0 ? (await locator.first().innerText()).trim() : '');

/* ------------------------------------------------- the task page, agent off */

await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks/${TASK}`, { waitUntil: 'domcontentloaded' });
if (!(await drawn(page, 'the task page'))) await finish(browser);

const state = page.locator('[data-testid="task-state"]');
await state.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
const stateText = await text(state);
record(
  /^(Paused|Wstrzymane)$/.test(stateText),
  `a task whose agent is switched off says Paused in its header, not Working (it reads "${stateText}")`,
);

const why = page.locator('[data-testid="task-paused-reason"]');
const whyText = await text(why);
record(
  /^(Paused|Wstrzymane) - gpt-x is switched off$/.test(whyText),
  `and says why beside it (it reads "${whyText}")`,
);

const settings = page.locator('[data-testid="task-paused-agent"]');
const settingsHref = (await settings.count()) > 0 ? await settings.getAttribute('href') : null;
record(
  settingsHref === `/workspace/${WORKSPACE}/agents/${AGENT}/settings`,
  `with a link to the agent's settings (href "${settingsHref}")`,
);

await page.screenshot({ path: shot('task-paused.png') });

const switchOn = page.locator('[data-testid="task-switch-on"]');
record((await switchOn.count()) === 1, 'and a Switch it on button right there');
await switchOn.click().catch(() => undefined);
await page.waitForFunction(
  () => /^(Working|Pracuje)$/.test(document.querySelector('[data-testid="task-state"]')?.textContent?.trim() ?? ''),
  null,
  { timeout: 10_000 },
).catch(() => undefined);

record(
  switched.length === 1 && switched[0].id === AGENT && switched[0].enabled === true,
  `pressing it switches the task's agent on (${JSON.stringify(switched)})`,
);
const after = await text(state);
record(
  !/Paused|Wstrzymane/.test(after) && (await page.locator('[data-testid="task-paused"]').count()) === 0,
  `and the header goes back to its state with the paused line gone, without a reload (it reads "${after}")`,
);

/* ------------------------------------------------- the task page, model off */

task = taskOf({ paused: MODEL_OFF });
await page.reload({ waitUntil: 'domcontentloaded' });
await drawn(page, 'the task page, its model off');
await why.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);

const modelWhy = await text(why);
record(
  /^(Paused|Wstrzymane) - The model gpt-x-large is switched off$/.test(modelWhy),
  `a task whose model is switched off says which (it reads "${modelWhy}")`,
);
const model = page.locator('[data-testid="task-paused-model"]');
const modelHref = (await model.count()) > 0 ? await model.getAttribute('href') : null;
record(
  modelHref === `/workspace/${WORKSPACE}/models/${MODEL}` && (await switchOn.count()) === 0,
  `links the model, and offers no agent switch (href "${modelHref}")`,
);

/* ------------------------------------------- a task at work has no such line */

task = taskOf();
await page.reload({ waitUntil: 'domcontentloaded' });
await drawn(page, 'the task page, at work');
await state.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
const workingText = await text(state);
record(
  /^(Working|Pracuje)$/.test(workingText) && (await page.locator('[data-testid="task-paused"]').count()) === 0,
  `a task at work still says Working and has no paused line (it reads "${workingText}")`,
);

/* ---------------------------------------------------------------- the list */

await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks`, { waitUntil: 'domcontentloaded' });
await drawn(page, 'the task list');
const rows = page.locator('a[data-task-status]');
await rows.first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);

const heldRow = page.locator(`a[href="/workspace/${WORKSPACE}/tasks/${TASK}"]`);
const heldState = await text(heldRow.locator('[data-testid="task-row-state"]'));
const heldWhy = await text(heldRow.locator('[data-testid="task-row-paused"]'));
record(
  /^(Paused|Wstrzymane)$/.test(heldState),
  `the list's state column says Paused for it (it reads "${heldState}")`,
);
record(heldWhy === 'gpt-x is switched off', `with the reason under it (it reads "${heldWhy}")`);

// Read whole, not cut to an ellipsis, and never drawn over the next column.
const fits = await heldRow.evaluate((row) => {
  const line = row.querySelector('[data-testid="task-row-paused"]');
  const whyBox = line?.getBoundingClientRect();
  const cellBox = line?.parentElement?.getBoundingClientRect();
  return {
    inside: whyBox !== undefined && cellBox !== undefined && whyBox.right <= cellBox.right + 0.5,
    whole: line !== null && line !== undefined && line.scrollWidth <= line.clientWidth,
  };
}).catch(() => ({ inside: false, whole: false }));
record(fits.inside && fits.whole, `the reason is whole and inside the state column (inside ${fits.inside}, whole ${fits.whole})`);
// Where a longer reason is cut, the whole of it is still on hover (rc.8 cross-test).
const heldTitle = (await heldRow.locator('[data-testid="task-row-paused"]').getAttribute('title').catch(() => null)) ?? '';
record(heldTitle === heldWhy && heldTitle !== '', `and the whole reason is its tooltip (title "${heldTitle}")`);

const workingRow = page.locator(`a[href="/workspace/${WORKSPACE}/tasks/${WORKING}"]`);
const workingState = await text(workingRow.locator('[data-testid="task-row-state"]'));
record(
  /^(Working|Pracuje)$/.test(workingState) && (await workingRow.locator('[data-testid="task-row-paused"]').count()) === 0,
  `while the task at work beside it says Working and nothing more (it reads "${workingState}")`,
);

await page.screenshot({ path: shot('task-paused-list.png') });

/* --------------------------------------------------- the issue's task row */

const issue = await graphql(`mutation($input: IssueInput!) { createIssue(input: $input) { id number } }`, {
  input: { workspaceId: WORKSPACE, title: `Paused check ${Date.now()}`, description: 'A task was started from this.', labels: [], status: 'OPEN' },
});
try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${issue.createIssue.number}`, { waitUntil: 'domcontentloaded' });
  await drawn(page, 'the issue page');
  // The issue's task panel (#38) names the agent and, beside it, the state - which for a paused task says why.
  const row = page.locator('[data-testid="issue-tasks"] [data-testid="issue-task-link"]');
  await row.first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
  const rowText = await text(row);
  record(
    /gpt-x\s*(·\s*)?(Paused|Wstrzymane) - gpt-x is switched off/.test(rowText),
    `the issue's task row says it is paused and why (it reads "${rowText}")`,
  );
  await page.screenshot({ path: shot('task-paused-issue.png') });
} finally {
  await graphql(`mutation($id: ID!) { deleteIssue(id: $id) }`, { id: issue.createIssue.id }).catch(() => undefined);
}

/* --------------------------------------- switching an agent off asks first */

const NAME = `Paused check ${Date.now()}`;
const made = await graphql(
  `mutation ($input: CreateAgentInput!) { createAgent(input: $input) { id } }`,
  { input: { workspaceId: WORKSPACE, name: NAME, type: 'LLM' } },
);
const agentId = String(made.createAgent.id);
inFlight = [
  { id: '23', title: 'Label the task log lines', status: 'RUNNING' },
  { id: '29', title: 'Write the changelog', status: 'WAITING' },
];

try {
  // Searched for, so the row is on the page whatever else the workspace holds.
  await page.goto(`${BASE}/workspace/${WORKSPACE}/agents`, { waitUntil: 'domcontentloaded' });
  await drawn(page, 'the agents list');
  await page.locator('input[type="search"]').first().fill(NAME).catch(() => undefined);
  const toggle = page.locator(`button[role="switch"][aria-label="Disable ${NAME}"]`);
  await toggle.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
  const before = switched.length;
  await toggle.click().catch(() => undefined);

  const naming = page.locator('dialog[open] [data-testid="agent-off-tasks"]');
  await naming.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
  const named = await text(naming);
  record(
    /2.*#23, #29/.test(named),
    `switching off an agent with tasks in flight asks first, naming them ("${named}")`,
  );
  record(switched.length === before, 'and switches nothing until it is confirmed');
  await page.screenshot({ path: shot('task-paused-agent-off.png') });

  await page.locator('dialog[open] button:not([disabled])').last().click().catch(() => undefined);
  await page.locator(`button[role="switch"][aria-label="Enable ${NAME}"]`)
    .waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
  const sent = switched.slice(before);
  record(
    sent.length === 1 && sent[0].id === agentId && sent[0].enabled === false,
    `confirming switches it off (${JSON.stringify(sent)})`,
  );
  record(
    (await page.locator(`button[role="switch"][aria-label="Enable ${NAME}"]`).count()) === 1,
    'and the list draws it off',
  );

  // Nothing going on it: one click, no question.
  inFlight = [];
  await page.locator(`button[role="switch"][aria-label="Enable ${NAME}"]`).click().catch(() => undefined);
  await toggle.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
  await toggle.click().catch(() => undefined);
  await page.locator(`button[role="switch"][aria-label="Enable ${NAME}"]`)
    .waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
  record(
    (await page.locator('dialog[open]').count()) === 0 &&
      (await page.locator(`button[role="switch"][aria-label="Enable ${NAME}"]`).count()) === 1,
    'an agent with nothing in flight is switched off in one click, with no question',
  );
} finally {
  await graphql(`mutation ($id: ID!) { deleteAgent(id: $id) }`, { id: agentId }).catch(() => undefined);
}

await finish(browser);
