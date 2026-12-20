/**
 * A task mid-turn says what it is doing now, in the Tasks list and in its own
 * header: the turn in progress, its rounds, and when its last step was
 * recorded. Issue #42.
 *
 * The list said "0/5000 · 23 minutes ago" for a task that had been at work for
 * half an hour, because the fraction counts turns that have *ended* and a first
 * turn can be an hour of model rounds and tool calls. Fourteen tasks read that
 * way while every one of them was busy - and after a restart some really were
 * stuck, reading exactly the same. Nothing on the screen told the two apart.
 *
 * So three rows, and the same three on the task page:
 *
 *  - busy: turn 1, 37 rounds, a step twenty seconds ago - "just now";
 *  - quiet: the same turn count, started at the same moment, and nothing
 *    written for twenty minutes - which is what it has to say;
 *  - done: one line a cell, as it always was.
 *
 * The turn limit stays where it was: it is still what stops a task.
 *
 * Fabricated in the browser, as `task-header-check` fabricates its task: what
 * is checked is one screen given one answer, and a task held thirty-seven
 * rounds into a turn with a step twenty seconds old is not a state a check can
 * hold a real model in.
 */
import { BASE, WORKSPACE, open, record, drawn, finish, shot } from './suite/harness.mjs';

const BUSY = '99999921';
const QUIET = '99999922';
const DONE = '99999923';
const SESSION = '99999924';

const ago = (seconds) => new Date(Date.now() - seconds * 1000).toISOString();

/**
 * Made again at every answer, so "twenty minutes ago" is twenty minutes before
 * the page asked rather than before the check began.
 */
const made = () => {
const base = {
  workspaceId: WORKSPACE,
  prompt: 'Do the thing.',
  agentId: null,
  agentName: 'gemini-helum',
  modelId: null,
  sessionId: SESSION,
  issueId: null,
  createdBy: 'alice',
  createdAt: ago(23 * 60),
  startedAt: ago(23 * 60),
  finishedAt: null,
  turnsAllowed: 5000,
  workedSeconds: 0,
  secondsAllowed: 7200,
  waitingUntil: null,
  outcome: null,
  endedBecause: null,
  requests: [],
  grants: [],
  messages: [],
  spent: { inputTokens: 1200, outputTokens: 420, cachedInputTokens: 0, cost: null, partlyUnpriced: true },
  // What another change to the same page reads (#40); null is "not paused".
  paused: null,
};

const tasks = {
  [BUSY]: { ...base, id: BUSY, title: 'zz Busy mid-turn', status: 'RUNNING', turnsSpent: 0, roundsThisTurn: 37, lastStepAt: ago(20) },
  [QUIET]: { ...base, id: QUIET, title: 'zz Quiet mid-turn', status: 'RUNNING', turnsSpent: 0, roundsThisTurn: 12, lastStepAt: ago(20 * 60) },
  [DONE]: {
    ...base,
    id: DONE,
    title: 'zz Finished',
    status: 'DONE',
    turnsSpent: 3,
    roundsThisTurn: null,
    lastStepAt: ago(10 * 60),
    finishedAt: ago(10 * 60),
    outcome: 'Done.',
    endedBecause: 'finished',
  },
};
return tasks;
};

/** The lines the task page is given for its log; a test below puts one in. */
let lines = [];

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

const json = (data) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });

await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  if (body.includes('workspaceTasks(')) {
    const tasks = made();
    return route.fulfill(json({ workspaceTasks: { totalElements: 3, content: [tasks[BUSY], tasks[QUIET], tasks[DONE]] } }));
  }
  if (body.includes('task(id: $id)')) {
    const id = String(JSON.parse(body).variables?.id ?? '');
    return route.fulfill(json({ task: made()[id] ?? null }));
  }
  if (body.includes('llmSessionEvents')) {
    return route.fulfill(
      json({ llmSessionEvents: { content: lines, page: 0, size: 200, totalElements: lines.length, totalPages: 1 } }),
    );
  }
  if (body.includes('sessionScratchpads')) return route.fulfill(json({ sessionScratchpads: [] }));
  return route.continue();
});

// One frame and a close: a real stream would carry a real task and replace these.
await page.route('**/api/tasks/*/stream*', (route) =>
  route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: 'event: end\ndata: {}\n\n' }),
);

/** English or Polish, whichever the account reads the interface in. */
const TURN = (turn, rounds) => new RegExp(`^(turn ${turn} · ${rounds} rounds|tura ${turn} · rundy: ${rounds})$`);
const STEP = (when) => new RegExp(`^(last step|ostatni krok:) ${when}$`);

const text = async (locator) => ((await locator.count()) > 0 ? (await locator.first().innerText()).trim() : '');

/* ------------------------------------------------------------------- the list */

await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks`, { waitUntil: 'domcontentloaded' });
if (!(await drawn(page, 'the tasks list'))) await finish(browser);

const row = (id) => page.locator(`a[href$="/tasks/${id}"]`);
await row(BUSY).waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);

const busyTurn = await text(row(BUSY).locator('[data-testid="task-row-turn"]'));
const busyStep = await text(row(BUSY).locator('[data-testid="task-row-last-step"]'));
const busyRow = (await text(row(BUSY))).replace(/\s+/g, ' ');
record(TURN(1, 37).test(busyTurn), `the list says the turn a busy task is in and its rounds (it reads "${busyTurn}")`);
record(STEP('just now').test(busyStep), `and that its last step was just now (it reads "${busyStep}")`);
record(busyRow.includes('0/5000'), `beside the turn limit, which is still what stops it ("${busyRow}")`);
record(busyRow.includes('23 minutes ago'), 'and when it started, which is not when it last did anything');

const quietTurn = await text(row(QUIET).locator('[data-testid="task-row-turn"]'));
const quietStep = await text(row(QUIET).locator('[data-testid="task-row-last-step"]'));
record(TURN(1, 12).test(quietTurn), `a task that has gone quiet still says where it had got to ("${quietTurn}")`);
record(
  STEP('20 minutes ago').test(quietStep),
  `and reads as quiet: its last step was twenty minutes ago, not just now ("${quietStep}")`,
);

record(
  (await row(DONE).locator('[data-testid="task-row-turn"]').count()) === 0 &&
    (await row(DONE).locator('[data-testid="task-row-last-step"]').count()) === 0,
  'a finished task says neither: it is in no turn and its row is one line',
);

/*
 * Drawn, not only present: each second line sits inside its own column and on
 * one line, rather than running under the column beside it or wrapping the row
 * to three.
 */
const fit = await row(QUIET).evaluate((element) =>
  ['task-row-turn', 'task-row-last-step'].map((name) => {
    const line = element.querySelector(`[data-testid="${name}"]`);
    const cell = line?.parentElement;
    if (!line || !cell) return { name, ok: false, why: 'not drawn' };
    // The words themselves, measured: the line is a block as wide as its cell whatever it holds.
    const words = document.createRange();
    words.selectNodeContents(line);
    const inner = words.getBoundingClientRect();
    const outer = cell.getBoundingClientRect();
    const right = outer.right - parseFloat(getComputedStyle(cell).paddingRight);
    return {
      name,
      ok: inner.right <= right + 0.5 && inner.height < 2 * parseFloat(getComputedStyle(line).fontSize),
      why: `ends at ${Math.round(inner.right)} of ${Math.round(right)}, ${Math.round(inner.height)}px high`,
    };
  }),
);
for (const one of fit) record(one.ok, `${one.name} fits its column on one line (${one.why})`);

await page.screenshot({ path: shot('task-turn-list.png') });

/* ----------------------------------------------------------------- the header */

await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks/${BUSY}`, { waitUntil: 'domcontentloaded' });
if (!(await drawn(page, 'the busy task page'))) await finish(browser);
const turns = page.locator('[data-testid="task-turns"]');
await turns.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);

const headTurns = await text(turns);
const headTurn = await text(page.locator('[data-testid="task-turn"]'));
const headStep = await text(page.locator('[data-testid="task-last-step"]'));
record(/^0\/5000 /.test(headTurns), `the header keeps the turn limit (it reads "${headTurns}")`);
record(TURN(1, 37).test(headTurn), `and says the turn in progress and its rounds ("${headTurn}")`);
record(STEP('just now').test(headStep), `and a last step that is recent ("${headStep}")`);
await page.screenshot({ path: shot('task-turn-header.png') });

await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks/${QUIET}`, { waitUntil: 'domcontentloaded' });
await drawn(page, 'the quiet task page');
await turns.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
const quietHead = await text(page.locator('[data-testid="task-last-step"]'));
record(STEP('20 minutes ago').test(quietHead), `a quiet task's header says how long it has been quiet ("${quietHead}")`);

/*
 * A step the page already holds is newer than what the task's own answer said:
 * the stream delivers lines before state, and the header goes by the newest.
 */
lines = [{ id: '99999925', kind: 'NOTE', actor: 'system', content: 'A step.', result: null, millis: null, at: ago(5), decoratedBy: [] }];
await page.reload({ waitUntil: 'domcontentloaded' });
await drawn(page, 'the quiet task page, with a new line in its log');
await page.locator('[data-testid="task-last-step"]').waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
const caughtUp = await text(page.locator('[data-testid="task-last-step"]'));
record(STEP('just now').test(caughtUp), `a line that has just arrived in the log makes it recent again ("${caughtUp}")`);
lines = [];

await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks/${DONE}`, { waitUntil: 'domcontentloaded' });
await drawn(page, 'the finished task page');
await turns.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
const doneTurns = await text(turns);
record(/^3\/5000 /.test(doneTurns), `a finished task's header says its turns ("${doneTurns}")`);
record(
  (await page.locator('[data-testid="task-turn"]').count()) === 0 &&
    (await page.locator('[data-testid="task-last-step"]').count()) === 0,
  'and no turn in progress or last step: nothing is in progress',
);

await finish(browser);
