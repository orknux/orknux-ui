/**
 * The Tasks list's filters: the state filter survives going into a task and back
 * (it lives in the address; it used to reset to All every time the list was left),
 * and the list can be narrowed to the agent doing the tasks.
 *
 * And the page's own "← Tasks" link comes back to the same filters as the
 * browser's Back does (rc.8 cross-test: it named the bare list, so State and
 * Doing it went back to All and Any agent). That half answers the list and the
 * task in the browser, so there is always a row to open whatever the server holds.
 */
import { BASE, WORKSPACE, open, record, finish, chooseOption } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 900 } });
await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks`, { waitUntil: 'domcontentloaded' });
await page.locator('#task-status').waitFor({ timeout: 20_000 });
await chooseOption(page, '#task-status', 'DONE');
await page.waitForTimeout(1500);
const row = page.locator('a[href*="/tasks/"]').first();
if (!(await row.count())) {
  console.log('NOTE: no Done task here to open; only the address is checked');
  record(/status=DONE/.test(page.url()), `the filter is in the address (${page.url()})`);
} else {
  await row.click();
  await page.waitForURL(/\/tasks\/\d+/, { timeout: 15_000 });
  await page.goBack({ waitUntil: 'domcontentloaded' });
  await page.locator('#task-status').waitFor({ timeout: 15_000 });
  await page.waitForTimeout(1000);
  const shown = ((await page.locator('#task-status').innerText().catch(() => '')) || '').trim();
  record(/status=DONE/.test(page.url()) && /Done/.test(shown), `back from a task, the filter still reads Done (${shown}, ${page.url().split('?')[1] ?? ''})`);
}

// Who is doing it: pick an agent that has a task, and every row left is that agent's.
await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks`, { waitUntil: 'domcontentloaded' });
const picker = page.locator('#task-agent');
const hasPicker = await picker.waitFor({ timeout: 15_000 }).then(() => true, () => false);
record(hasPicker, 'a Doing it filter sits beside State');
if (hasPicker) {
  await page.waitForTimeout(1500);
  const firstRow = page.locator('a[href*="/tasks/"]').first();
  const rowText = (await firstRow.count()) ? await firstRow.evaluate((a) => { let r = a; for (let i = 0; i < 6 && r; i++) r = r.parentElement; return r?.innerText ?? ''; }) : '';
  await picker.click();
  const list = page.locator(`[id="${await picker.getAttribute('aria-controls')}"]`);
  await list.waitFor({ timeout: 5000 }).catch(() => undefined);
  const names = (await list.locator('[role="option"]').allInnerTexts()).map((n) => n.trim());
  await page.keyboard.press('Escape');
  const name = names.find((n) => n && n !== 'Any agent' && rowText.includes(n));
  if (!name) console.log('NOTE: no task with a named agent to narrow to; options:', names.slice(0, 5));
  else {
    await chooseOption(page, '#task-agent', { label: name });
    await page.waitForTimeout(2000);
    const rows = await page.locator('a[href*="/tasks/"]').evaluateAll((as) => as.map((a) => { let r = a; for (let i = 0; i < 6 && r; i++) r = r.parentElement; return r?.innerText ?? ''; }));
    record(rows.length > 0 && rows.every((r) => r.includes(name)) && /agent=\d+/.test(page.url()), `narrowed to ${name}: ${rows.length} rows, all theirs, in the address`);
  }
}
// The page's own way back keeps the filters too - State and Doing it both, as they stood in the address.
const FAKE = '99999931';
const fakeTask = {
  id: FAKE, workspaceId: WORKSPACE, title: 'zz Stopped for the back link', prompt: 'Do the thing.', status: 'STOPPED',
  agentId: null, agentName: 'gemini-helum', modelId: null, sessionId: '99999932', issueId: null, createdBy: 'alice',
  createdAt: new Date(Date.now() - 600_000).toISOString(), startedAt: new Date(Date.now() - 600_000).toISOString(),
  finishedAt: new Date().toISOString(), turnsSpent: 1, turnsAllowed: 40, roundsThisTurn: null, lastStepAt: null,
  workedSeconds: 30, secondsAllowed: 7200, waitingUntil: null, outcome: null, endedBecause: 'stopped',
  requests: [], grants: [], messages: [], spent: null, paused: null, queuedBecause: null, queuePosition: null,
};
const json = (data) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  if (body.includes('workspaceTasks(')) return route.fulfill(json({ workspaceTasks: { totalElements: 1, content: [fakeTask] } }));
  if (body.includes('task(id: $id)')) return route.fulfill(json({ task: fakeTask }));
  if (body.includes('llmSessionEvents')) return route.fulfill(json({ llmSessionEvents: { content: [], page: 0, size: 100, totalElements: 0, totalPages: 0 } }));
  if (body.includes('sessionScratchpads')) return route.fulfill(json({ sessionScratchpads: [] }));
  return route.continue();
});
await page.route('**/api/tasks/*/stream*', (route) =>
  route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: 'event: end\ndata: {}\n\n' }),
);
const filters = 'status=STOPPED&agent=424242';
await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks?${filters}`, { waitUntil: 'domcontentloaded' });
const fakeRow = page.locator(`a[href$="/tasks/${FAKE}"]`);
await fakeRow.waitFor({ timeout: 20_000 }).catch(() => undefined);
if (!(await fakeRow.count())) record(false, 'the answered task is on the filtered list to open');
else {
  await fakeRow.click();
  await page.waitForURL(new RegExp(`/tasks/${FAKE}`), { timeout: 15_000 });
  const back = page.locator('[data-testid="task-back"]');
  await back.waitFor({ timeout: 15_000 });
  const href = (await back.getAttribute('href')) ?? '';
  await back.click();
  await page.waitForURL(/\/tasks(\?|$)/, { timeout: 15_000 });
  await page.locator('#task-status').waitFor({ timeout: 15_000 });
  const shown = ((await page.locator('#task-status').innerText().catch(() => '')) || '').trim();
  const query = page.url().split('?')[1] ?? '';
  record(
    query === filters && /Stopped|Zatrzyman/.test(shown),
    `"← Tasks" comes back to the same filters (link ${href}, landed on ?${query}, State reads ${shown})`,
  );
}
await finish(browser);
