/**
 * Who a line of a task's log is drawn as being from.
 *
 * Issue #23. The answer a person typed into "It has a question" came up as
 * `ASKED · task`: the page saying the task had asked the question, and naming
 * the machinery where the person's name belongs. On the task it was seen on, the
 * line alice had just answered was the one that read as the machine talking to
 * itself.
 *
 * Two things were wrong, they were fixed in two repositories, and either half on
 * its own leaves the same line unreadable, so this asserts the pair:
 *
 *   - **The word.** A line from a person is something they *said* - their answer
 *     to a question, a message sent with Say something, or the prompt the task
 *     was started with. "Asked" described the agent's act, not theirs.
 *   - **The name.** The server signed all three of those lines `task`, which is
 *     the actor the loop writes its own lines under. `TaskService.resume` now
 *     records a person's words under the person, the way `TaskLoop.pickUp` had
 *     always recorded a message they sent unasked for.
 *
 * Fabricated in the browser, as `task-refresh-check` and `task-unread-check`
 * fabricate theirs and for the same reason: parking a real task on a question
 * needs a model that answers, and what is being checked is one screen given one
 * transcript. The three USER lines below are the three kinds of line a person's
 * writing makes.
 */
import { BASE, WORKSPACE, open, record, drawn, finish, shot } from './suite/harness.mjs';

const TASK = '99999906';
const SESSION = '99999907';
const AT = new Date().toISOString();

const PROMPT = 'Write up last week failed runs as a table.';
const ANSWER = 'Email it to ops@example.com';
const MESSAGE = 'Make the third column a count, not a percentage.';

/** A line as the session records it, once a person's words carry the person. */
const line = (id, kind, actor, content) => ({
  id,
  kind,
  actor,
  content,
  result: null,
  millis: null,
  at: AT,
  agentDetails: null,
});

const lines = [
  line('1', 'AGENT_DETAILS', 'Worker', null),
  line('2', 'USER', 'alice', PROMPT),
  line('3', 'AGENT', 'Worker', 'Where should I put the report?'),
  line('4', 'USER', 'alice', ANSWER),
  line('5', 'USER', 'alice', MESSAGE),
];

const task = {
  id: TASK,
  workspaceId: WORKSPACE,
  title: 'Write up last week failed runs',
  prompt: PROMPT,
  agentId: null,
  agentName: 'Reporter',
  modelId: null,
  status: 'RUNNING',
  sessionId: SESSION,
  issueId: null,
  createdBy: 'alice',
  createdAt: AT,
  startedAt: AT,
  finishedAt: null,
  turnsSpent: 2,
  turnsAllowed: 40,
  workedSeconds: 44,
  secondsAllowed: 7200,
  waitingUntil: null,
  outcome: null,
  endedBecause: null,
  // Settled rather than open: an open question would put the answer box on the
  // page, and this is about the log. A settled one still says what it was given.
  requests: [
    {
      id: '1',
      kind: 'QUESTION',
      capability: null,
      subject: null,
      asks: 'Where should I put the report?',
      askedAt: AT,
      decision: 'ANSWERED',
      answer: ANSWER,
      decidedBy: 'alice',
      decidedAt: AT,
    },
  ],
  grants: [],
  messages: [{ id: '1', saidBy: 'alice', body: MESSAGE, sentAt: AT, readAt: AT }],
};

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  if (body.includes('task(id: $id)')) {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { task } }) });
  }
  if (body.includes('llmSessionEvents')) {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { llmSessionEvents: { totalElements: lines.length, totalPages: 1, content: lines } } }),
    });
  }
  // Who is signed in, the workspace, the sidebar: the real installation's answers.
  return route.continue();
});

// One frame and a close, as task-refresh-check answers its stream. Nothing here
// is about following, and a stream left open would leave the page waiting on it.
await page.route('**/api/tasks/*/stream*', async (route) =>
  route.fulfill({
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
    body: 'event: end\ndata: {}\n\n',
  }));

await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks/${TASK}`, { waitUntil: 'domcontentloaded' });
if (!(await drawn(page, 'the task page'))) await finish(browser);
await page.waitForSelector('[data-testid="task-log"]', { timeout: 20_000 });
await page.waitForTimeout(900);

/**
 * Every line of the log as its kind, its label and the whole line's text.
 *
 * `textContent`, not `innerText`: the label is CSS-uppercased, and what is being
 * pinned is the word the page chose - "Answered" - not what the stylesheet makes
 * of it. The label span carries `data-kind` too, and a row's own attribute is
 * not one of its descendants, so this finds the label and not the row.
 */
const read = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="task-log"] div[data-kind]')].map((one) => ({
      kind: one.getAttribute('data-kind'),
      label: one.querySelector('[data-kind]')?.textContent ?? '',
      text: one.textContent ?? '',
    })),
  );

const shown = await read();
const byContent = (said) => shown.find((one) => one.kind === 'USER' && one.text.includes(said));

const prompt = byContent(PROMPT);
const answered = byContent(ANSWER);
const message = byContent(MESSAGE);

record(prompt !== undefined, 'the prompt is drawn as a line of the log');
record(answered !== undefined, 'so is the answer to the question the task stopped for');
record(message !== undefined, 'and so is a message sent with Say something');

if (answered !== undefined) {
  record(
    /^Answered$|^Odpowiedz/i.test(answered.label),
    `the answer is labelled as an answer, not as something the task asked ("${answered.label}")`,
  );
  record(
    !/asked|pytan/i.test(answered.label),
    `and the word "Asked" is off it altogether ("${answered.label}")`,
  );
  record(
    answered.text.includes('alice'),
    `and it stands under the name of whoever typed it ("${answered.text.replace(/\s+/g, ' ').trim()}")`,
  );
}

if (prompt !== undefined) {
  record(
    /^Prompt$|^Polecenie/i.test(prompt.label),
    `the line the task was started with says what it is ("${prompt.label}")`,
  );
  record(prompt.text.includes('alice'), 'under the name of whoever started the task');
}

if (message !== undefined) {
  record(
    /^Said$|^Powiedz/i.test(message.label),
    `a message nobody asked for is drawn as something they said ("${message.label}")`,
  );
  record(message.text.includes('alice'), 'under its sender\u2019s name');
}

/*
 * And the log as a whole, because the report was about a line nobody had
 * written: no person's line anywhere may still be attributed to the task.
 */
const persons = shown.filter((one) => one.kind === 'USER');
record(persons.length === 3, `all three of the person\u2019s lines are drawn (${persons.length})`);
record(
  persons.every((one) => one.text.includes('alice')),
  'every one of them names the person who said it',
);
record(
  persons.every((one) => !one.text.includes('task')),
  'and not one of them is credited to the task',
);

await page.screenshot({ path: shot('task-speaker.png') });

await finish(browser);
