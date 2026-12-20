/**
 * A box's page says who holds each session: its task, its agent, its branch
 * and when it was last used.
 *
 * Issue #43: a full box was a list of session ids and agent names, and the
 * agents that could not get a session asked a person to "free one" - which
 * meant guessing whose work was safe to throw away. The sessions table now has
 * a Task column, linking the task the session works for, and a Branch column
 * beside Agent and Last activity, so a session whose task finished an hour ago
 * can be told from one in the middle of a build.
 *
 * Canned: `boxSessions` is answered here with four sessions, on a scratch box
 * at an address under `.invalid` that the check makes and removes again.
 */
import { BASE, open, record, drawn, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const NAME = 'boxSessionHoldersScratch';
for (const old of (await graphql(`{ boxes { id name } }`)).boxes.filter((one) => one.name === NAME)) {
  await graphql(`mutation ($id: ID!) { deleteBox(id: $id) }`, { id: old.id }).catch(() => undefined);
}
const box = (await graphql(`mutation ($input: BoxInput!) { createBox(input: $input) { id } }`, {
  input: { name: NAME, label: 'box-session-holders', address: 'http://box-session-holders.invalid:8090', token: null },
})).createBox;

const minutesAgo = (n) => new Date(Date.now() - n * 60_000).toISOString();
const session = (id, more) => ({
  id,
  status: 'ready',
  runtime: 'docker',
  image: 'orknux/orkbox-toolchain:latest',
  labels: '{}',
  createdAt: minutesAgo(200),
  lastActivityAt: minutesAgo(1),
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  runningExecutions: 0,
  totalExecutions: 3,
  orknuxSessionId: null,
  orknuxSessionUrl: null,
  agentName: 'Mira',
  active: true,
  taskId: null,
  taskTitle: null,
  taskStatus: null,
  taskUrl: null,
  branch: null,
  ...more,
});
const LONG = 'Rebuild the exporter so that a board comes out as a workbook with one sheet for every column it has';
const SESSIONS = [
  session('ses_task', {
    lastActivityAt: minutesAgo(1),
    agentName: 'Ada',
    taskId: '41',
    taskTitle: 'Tasks queue when busy',
    taskStatus: 'RUNNING',
    taskUrl: '/workspace/1/tasks/41',
    branch: 'feature/41-task-queue',
  }),
  session('ses_long', {
    lastActivityAt: minutesAgo(2),
    agentName: 'Lin',
    taskId: '7',
    taskTitle: LONG,
    taskStatus: 'WAITING',
    taskUrl: '/workspace/1/tasks/7',
    branch: 'orknux-server: feature/19-export-board, orknux-ui: feature/19-export-board',
  }),
  // A chat's session: an agent, and nobody's task.
  session('ses_chat', { lastActivityAt: minutesAgo(3), agentName: 'Bo' }),
  // Another client of the box: no agent here, but the branch its label says.
  session('ses_other', { lastActivityAt: minutesAgo(4), agentName: null, branch: 'main' }),
];

await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON() ?? {};
  if (!(body.query ?? '').includes('boxSessions')) return route.continue();
  return route.fulfill({ json: { data: { boxSessions: SESSIONS } } });
});

await page.goto(`${BASE}/admin/boxes/${box.id}`, { waitUntil: 'domcontentloaded' });
record(await drawn(page, "the box's page", { within: 60_000 }), "the box's page opens");
const card = page.locator('[data-box-sessions]');
const rows = card.locator('[data-box-session]');
await rows.first().waitFor({ timeout: 20_000 }).catch(() => undefined);
const row = (id) => card.locator(`[data-box-session="${id}"]`);

const headings = await card.locator('[aria-sort] button').allInnerTexts();
record(
  headings.map((one) => one.trim().toUpperCase()).join('|') === 'SESSION|AGENT|TASK|BRANCH|RUNTIME|LAST ACTIVITY|EXPIRES|COMMANDS',
  `the table names the holder: Task and Branch beside Agent and Last activity (${headings.join(' | ')})`,
);

// The task, as a link to its page.
const taskLink = row('ses_task').locator('[data-box-session-task] a');
const linkText = ((await taskLink.innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
record(linkText === '#41 Tasks queue when busy', `a task's session names its task (${linkText})`);
const href = await taskLink.getAttribute('href').catch(() => null);
record(href === '/workspace/1/tasks/41', `and links to it (${href})`);
const taskTitle = await row('ses_task').locator('[data-box-session-task]').getAttribute('title');
record(/RUNNING/.test(taskTitle ?? ''), `with its state on hover (${taskTitle})`);
const branch = (await row('ses_task').locator('[data-box-session-branch]').innerText().catch(() => '')).trim();
record(branch === 'feature/41-task-queue', `and the branch its clone is on (${branch})`);

// A session that is nobody's task says so with a dash, not with a blank that reads as still loading.
const chatTask = (await row('ses_chat').locator('[data-box-session-task]').innerText().catch(() => '')).trim();
const chatBranch = (await row('ses_chat').locator('[data-box-session-branch]').innerText().catch(() => '')).trim();
record(chatTask === '—' && chatBranch === '—', `a chat's session has neither (${chatTask} / ${chatBranch})`);
record((await row('ses_chat').locator('[data-box-session-task] a').count()) === 0, 'and links nowhere');
const otherBranch = (await row('ses_other').locator('[data-box-session-branch]').innerText().catch(() => '')).trim();
record(otherBranch === 'main', `another client's session still shows the branch its box holds for it (${otherBranch})`);

// How far, not whether: both columns are wide enough to read, and a long task does not push the row out of its card.
const widths = await row('ses_long').evaluate((one) => ({
  task: one.querySelector('[data-box-session-task]').getBoundingClientRect().width,
  branch: one.querySelector('[data-box-session-branch]').getBoundingClientRect().width,
  row: one.getBoundingClientRect().width,
  card: one.closest('[data-box-sessions]').getBoundingClientRect().width,
  scrolls: getComputedStyle(one.parentElement).overflowX,
  table: one.parentElement.scrollWidth,
  page: document.documentElement.scrollWidth,
  window: window.innerWidth,
  rowHeight: one.getBoundingClientRect().height,
  plainHeight: document.querySelector('[data-box-session="ses_chat"]').getBoundingClientRect().height,
}));
record(widths.task >= 120, `the Task column is at least 120px wide at 1440 (${Math.round(widths.task)}px)`);
record(widths.branch >= 120, `and so is Branch (${Math.round(widths.branch)}px)`);
// Eight columns are wider than the card, so the table scrolls inside it; what must not happen is the page growing sideways.
record(
  widths.scrolls === 'auto' && widths.row <= widths.table + 1 && widths.card <= widths.window && widths.page <= widths.window,
  `a long task scrolls with its table inside the card, not the page (row ${Math.round(widths.row)}px in a table of ${widths.table}px, card ${Math.round(widths.card)}px, page ${widths.page}px in ${widths.window}px)`,
);
record(
  Math.abs(widths.rowHeight - widths.plainHeight) <= 1,
  `on one line, cut short (${Math.round(widths.rowHeight)}px against ${Math.round(widths.plainHeight)}px)`,
);
const longTitle = await row('ses_long').locator('[data-box-session-task]').getAttribute('title');
record((longTitle ?? '').includes(LONG), 'with the whole of it on hover');

// Both order the list.
const ids = async () => rows.evaluateAll((all) => all.map((one) => one.getAttribute('data-box-session')));
await card.locator('[aria-sort] button', { hasText: /^Task$/ }).click();
await page.waitForTimeout(200);
const byTask = await ids();
record(byTask.join(',') === 'ses_chat,ses_other,ses_long,ses_task', `Task orders by the task's number, 7 before 41, those with none first (${byTask.join(',')})`);
await card.locator('[aria-sort] button', { hasText: /^Branch$/ }).click();
await page.waitForTimeout(200);
const byBranch = await ids();
record(byBranch.join(',') === 'ses_chat,ses_task,ses_other,ses_long', `Branch orders by branch from A (${byBranch.join(',')})`);

await graphql(`mutation ($id: ID!) { deleteBox(id: $id) }`, { id: box.id }).catch(() => undefined);
await finish(browser);
