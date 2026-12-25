/**
 * The task page's header: what the task has spent, the session it is, a way to
 * carry its conversation on in a chat - and the question it stopped to ask,
 * drawn as the markdown the agent wrote.
 *
 * The header said how many turns and how much time, and nothing of what the
 * work cost - which is the number somebody pays in. It now says it the way the
 * chat's line does ("19,383,678 tokens (16,299,530 cached) · $0.83"), and only
 * the tokens where no model carried a price: "$0" for an unpriced run would be
 * a price of nothing, which is not what unpriced means.
 *
 * The question box printed `**bold**`, `[a link](…)` and backticks as typed,
 * because it was a plain paragraph under an agent that writes markdown
 * everywhere else on the same page.
 *
 * Continue in chat opens a chat bound to the task's session - the session
 * page's own action, through the same `startChat` - and only once the task has
 * stopped, since a chat is seeded from the session when it opens and a task
 * still working would go on writing into the same transcript beside it.
 *
 * Fabricated in the browser, as `task-refresh-check` fabricates its task: what
 * is checked is one screen given one answer, and the answer that matters here -
 * a session with nineteen million tokens on it - is not one a check can spend.
 */
import { BASE, WORKSPACE, open, record, drawn, finish, shot } from './suite/harness.mjs';

const TASK = '99999911';
const SESSION = '99999912';
const CHAT = '99999913';

const ASKS = [
  'Before going on, see [Issue #3](http://localhost:8080/workspace/1/issues/3).',
  '',
  '**Missing box tools:**',
  '',
  '1. `orkbox_exec`',
  '2. `orkbox_write`',
].join('\n');

/** Parked on a question, with a priced session behind it. */
const task = {
  id: TASK,
  workspaceId: WORKSPACE,
  title: 'Add where to issue query language',
  prompt: 'Add **where** to the issue query language.',
  agentId: null,
  agentName: 'gemini-helum',
  modelId: null,
  status: 'WAITING',
  sessionId: SESSION,
  issueId: null,
  createdBy: 'alice',
  createdAt: new Date().toISOString(),
  startedAt: new Date().toISOString(),
  finishedAt: null,
  turnsSpent: 1,
  turnsAllowed: 40,
  workedSeconds: 40,
  secondsAllowed: 7200,
  waitingUntil: new Date(Date.now() + 86_400_000).toISOString(),
  outcome: null,
  endedBecause: null,
  requests: [
    {
      id: '99999914',
      kind: 'QUESTION',
      capability: null,
      subject: null,
      asks: ASKS,
      askedAt: new Date().toISOString(),
      decision: null,
      answer: null,
      decidedBy: null,
      decidedAt: null,
    },
  ],
  grants: [],
  messages: [],
  spent: {
    inputTokens: 19_000_000,
    outputTokens: 383_678,
    cachedInputTokens: 16_299_530,
    cost: '0.83',
    partlyUnpriced: false,
  },
};

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

/** What the page asked startChat with, when it did. */
let started = null;

const json = (data) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });

await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  if (body.includes('task(id: $id)')) return route.fulfill(json({ task }));
  if (body.includes('llmSessionEvents')) {
    return route.fulfill(json({ llmSessionEvents: { content: [], page: 0, size: 200, totalElements: 0, totalPages: 0 } }));
  }
  if (body.includes('sessionScratchpads')) return route.fulfill(json({ sessionScratchpads: [] }));
  if (body.includes('StartChat')) {
    started = JSON.parse(body).variables?.input ?? null;
    return route.fulfill(json({ startChat: { id: CHAT, workspaceId: WORKSPACE, title: task.title, llmSessionId: SESSION } }));
  }
  return route.continue();
});

// One frame and a close: a real stream would carry a real task and replace this one.
await page.route('**/api/tasks/*/stream*', (route) =>
  route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: 'event: end\ndata: {}\n\n' }),
);

await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks/${TASK}`, { waitUntil: 'domcontentloaded' });
if (!(await drawn(page, 'the task page'))) await finish(browser);

/* --------------------------------------------------------------- what it spent */

const spent = page.locator('[data-testid="task-spent"]');
await spent.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
const spentText = (await spent.count()) > 0 ? (await spent.innerText()).trim() : '';
record(
  // The chat's own wording and its four-place cost.
  spentText === '19,383,678 tokens (16,299,530 cached) · $0.8300',
  `the header says what it spent the way the chat does (it reads "${spentText}")`,
);

/* ----------------------------------------------------------------- the session */

const link = page.locator('[data-testid="task-session"]');
const href = (await link.count()) > 0 ? await link.getAttribute('href') : null;
record(
  href === `/workspace/${WORKSPACE}/sessions/${SESSION}`,
  `and links to its session's page (href "${href}")`,
);

/* ---------------------------------------------------------- the question asked */

const asks = page.locator('[data-testid="task-asks"]');
const asksLink = await asks.locator(`a[href="http://localhost:8080/workspace/1/issues/3"]`).count();
const asksStrong = await asks.locator('strong').count();
const asksCode = await asks.locator('code').count();
const asksText = (await asks.count()) > 0 ? await asks.innerText() : '';
record(asksLink === 1, `the question's link is drawn as a link (${asksLink})`);
record(asksStrong >= 1 && asksCode >= 2, `with its bold and code drawn (${asksStrong} strong, ${asksCode} code)`);
record(
  !asksText.includes('**') && !asksText.includes(']('),
  'and no markdown left showing as typed',
);

/* --------------------------------------------------- continue, not while it works */

const button = page.locator('[data-testid="task-continue"]');
record((await button.count()) === 1, 'Continue in chat is drawn beside the session');
// The stubbed task waits for its person: nothing writes into its session, so it may be carried on - it is stopped first.
record(await button.isEnabled().catch(() => false), 'a task waiting for you offers Continue in chat');
record(/Stops the task|Zatrzymuje zadanie/.test((await button.getAttribute('title')) ?? ''), `and says it stops the task first ("${await button.getAttribute('title')}")`);

await page.screenshot({ path: shot('task-header.png') });

/* ------------------------------------------- an unpriced, finished task carries on */

task.status = 'DONE';
// Ended, and asked to carry on three times: the days in between are not work (#147).
task.workedSecondsInAll = 4_350;
task.timesCarriedOn = 3;
task.finishedAt = new Date().toISOString();
task.requests = [];
task.waitingUntil = null;
task.outcome = 'Done.';
task.spent = { inputTokens: 1200, outputTokens: 420, cachedInputTokens: 0, cost: null, partlyUnpriced: true };

await page.reload({ waitUntil: 'domcontentloaded' });
await drawn(page, 'the finished task page');
await button.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);

const unpriced = (await spent.count()) > 0 ? (await spent.innerText()).trim() : '';
record(unpriced === '1,620 tokens', `an unpriced run says its tokens and no money (it reads "${unpriced}")`);

const carried = page.getByTestId('task-carried-on');
const inAll = (await carried.count()) > 0 ? (await carried.innerText()).trim() : '';
record(inAll === '· 1h 12m in all, carried on 3 times', `a task carried on says how long it worked in all, and how often it was ("${inAll}")`);
record((await page.getByTestId('task-worked').innerText()).startsWith('40s of 2h'), 'beside the time of its last run');

record(await button.isEnabled().catch(() => false), 'a finished task offers Continue in chat');
await button.click();
const confirm = page.locator('dialog[open] button:not([disabled])').last();
await confirm.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
await confirm.click().catch(() => undefined);
await page.waitForURL(`**/chat/${CHAT}`, { timeout: 10_000 }).catch(() => undefined);

record(
  new URL(page.url()).pathname === `/chat/${CHAT}`,
  `and lands on the chat it opened (${new URL(page.url()).pathname})`,
);
record(
  started !== null && String(started.llmSessionId) === SESSION,
  `bound to the task's session (${started === null ? 'never asked' : `llmSessionId ${started.llmSessionId}`})`,
);

await finish(browser);
