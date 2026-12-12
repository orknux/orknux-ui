/**
 * A slash command's answer is drawn, not dumped.
 *
 *   schedules - /schedules answers with a table, a row per thing coming, and no
 *               JSON braces; it used to be the tool's JSON as one paragraph
 *   runs      - /runs is a table too, each run's number a link to it
 *   enter     - Enter on a command typed in full runs it; it used to complete
 *               it into itself, with the menu open, and nothing happened
 *
 * The server's answers are handed to the page (page.route), shaped as the
 * orknux tools answer, so an empty workspace still proves the drawing.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const { startChat } = await graphql('mutation($w: ID!) { startChat(input: { workspaceId: $w, title: "zz command tables" }) { id } }', { w: WORKSPACE });
const chatId = startChat.id;

const handed = {
  timezone: 'Etc/UTC',
  count: 2,
  coming: [
    { kind: 'workflow trigger', what: 'Every morning', who: null, when: 'cron 0 7 * * *', next: '2026-12-13T07:00Z', id: 87 },
    { kind: 'reminder', what: 'Stretch | now', who: 'Helper', when: 'once', next: '2026-12-12T15:30Z', id: null },
  ],
  note: null,
};
const handedRuns = {
  total: 40,
  executions: [
    { id: 40, workflow: 'Slack agent', status: 'RUNNING', trigger: 'SLACK', startedAt: '2026-12-12T14:18:00Z', durationSeconds: null, error: null, url: `${BASE}/workspace/${WORKSPACE}/executions/40` },
    { id: 39, workflow: 'Nightly', status: 'FAILED', trigger: 'SCHEDULED', startedAt: '2026-12-12T02:00:00Z', durationSeconds: 12.4, error: 'model unreachable', url: `${BASE}/workspace/${WORKSPACE}/executions/39` },
  ],
};
const answers = { schedules: handed, runs: handedRuns };
await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON?.() ?? null;
  const name = body?.query?.includes('runChatCommand') ? body.variables?.name?.toLowerCase() : undefined;
  if (name !== undefined && answers[name] !== undefined) {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { runChatCommand: JSON.stringify(answers[name]) } }) });
  }
  return route.continue();
});

async function say(line) {
  const box = page.locator('#chat-composer');
  await box.fill(line);
  // Enter, as a person does: the menu is open over a command typed in full, and Enter used to
  // complete it into itself for ever instead of running it.
  await box.press('Enter');
}

try {
  await page.goto(`${BASE}/chat/${chatId}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#chat-composer').waitFor({ timeout: 20_000 });

  await say('/schedules');
  const table = page.locator('table').last();
  const drawn = await table.waitFor({ timeout: 10_000 }).then(() => true, () => false);
  record(drawn, 'schedules: the answer is a table');
  if (drawn) {
    const rows = await table.locator('tbody tr').count();
    record(rows === 2, `schedules: a row per thing coming (${rows})`);
    const said = await table.innerText();
    record(said.includes('Every morning') && said.includes('Stretch | now'), 'schedules: each row says what it is, a | in a name kept whole');
    record(!said.includes('{"') && !said.includes('"kind"'), 'schedules: no JSON on the screen');
  }

  const before = await page.locator('table').count();
  await say('/runs');
  const appeared = await page.waitForFunction((n) => document.querySelectorAll('table').length > n, before, { timeout: 15_000 })
    .then(() => true, () => false);
  record(appeared, 'runs: the answer is a table');
  if (appeared) {
    const runs = page.locator('table').last();
    const first = runs.locator('tbody tr').first().locator('a');
    const href = (await first.count()) > 0 ? await first.first().getAttribute('href') : null;
    record(href !== null && href.endsWith('/executions/40'), `runs: a run's number links to it (${href})`);
    const failed = await runs.locator('tbody tr').nth(1).innerText();
    record(failed.includes('model unreachable') && failed.includes('12 s'), `runs: a failure says why, and how long it took (${failed.replace(/\s+/g, ' ')})`);
  }
} finally {
  await graphql('mutation($id: ID!) { deleteChat(id: $id) }', { id: chatId }).catch(() => undefined);
  await finish(browser);
}
