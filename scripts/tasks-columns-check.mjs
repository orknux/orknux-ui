/**
 * The Tasks list's columns line up: every row's Doing it, State, Progress, Turns and Started start where
 * the header's do. Delete was drawn only on a finished row, so the title - the one column that grows -
 * was a different width on each row and pushed every column after it out of line with the header and with
 * the rows that could not be deleted (alice, on a narrower window).
 */
import { BASE, WORKSPACE, open, record, finish, chooseOption } from './suite/harness.mjs';

const COLUMNS = ['colWorker', 'colState', 'colProgress', 'colTurns', 'colWhen'];

// 1280 px with the sidebar open: the width the title was squeezed to nothing at (#69).
const { browser, page } = await open({ viewport: { width: 1280, height: 900 } });
// One row that can be deleted and one that cannot, whatever tasks this installation happens to have.
await page.route('**/graphql', async (route) => {
  if (!(route.request().postData() ?? '').includes('workspaceTasks(')) return route.continue();
  const answered = await route.fetch();
  const body = await answered.json();
  const content = body.data?.workspaceTasks?.content;
  if (Array.isArray(content)) {
    // A row of the check's own where the installation has no task, or it would measure nothing.
    const first = content[0] ?? {
      id: '99999930', workspaceId: WORKSPACE, title: 'Line up the columns of the tasks list', prompt: '', agentId: null, agentName: 'Report writer', modelId: null,
      sessionId: null, issueId: null, createdBy: 'alice', createdAt: new Date().toISOString(), startedAt: new Date().toISOString(), turnsSpent: 1, turnsAllowed: 40,
      roundsThisTurn: null, lastStepAt: null, workedSeconds: 60, secondsAllowed: 7200, waitingUntil: null, queuedAt: null, queuedBecause: null, queuePosition: null,
      outcome: null, endedBecause: null, requests: [], grants: [], messages: [], paused: null, lastActivity: null,
      spent: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, cost: null, partlyUnpriced: false },
    };
    content.push({ ...first, id: '99999931', status: 'RUNNING', finishedAt: null }, { ...first, id: '99999932', status: 'DONE', finishedAt: new Date().toISOString(), workedSecondsInAll: 4_350, timesCarriedOn: 3 });
  }
  return route.fulfill({ response: answered, json: body });
});
await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks`, { waitUntil: 'domcontentloaded' });
await page.locator('[data-testid="task-row-state"]').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
await page.waitForTimeout(1000);

const measured = await page.evaluate((columns) => {
  const header = document.querySelector('[class*="tableHeader"]');
  const rows = [...document.querySelectorAll('a[href*="/tasks/"][class*="row"]')];
  const leftOf = (root, column) => root?.querySelector(`[class*="${column}"]`)?.getBoundingClientRect().left ?? null;
  const want = Object.fromEntries(columns.map((column) => [column, leftOf(header, column)]));
  const off = [];
  rows.forEach((row, at) => {
    columns.forEach((column) => {
      const left = leftOf(row, column);
      if (left === null || want[column] === null || Math.abs(left - want[column]) > 1) {
        off.push({ row: at, column, left: left && Math.round(left), header: want[column] && Math.round(want[column]) });
      }
    });
  });
  const deletable = rows.filter((row) => row.querySelector('[data-testid="task-row-delete"]')).length;
  // And the title - the one column that gives way - still reads: its name has room on every row (#69).
  // The name itself, not only its cell: the cell kept 32 px while the words inside it were 0 px wide.
  // A name shows at least 120 px of itself, or all of it where it is shorter than that.
  const squeezed = rows
    .map((row) => row.querySelector('[class*="colTitle"] [class*="name"]'))
    .map((name) => ({ shown: Math.round(name?.getBoundingClientRect().width ?? 0), needs: Math.round(name?.scrollWidth ?? 0) }))
    // A missing name, or one with nothing in it, is squeezed too - not a pass by 0 < min(0, 120) being false (Codex).
    .filter((one) => one.needs <= 0 || one.shown <= 0 || one.shown < Math.min(one.needs, 120));
  // The list is as tall as its rows: made to scroll sideways it became a box the page shrank to the window (rc.7).
  const box = header?.parentElement;
  const clipped = box ? box.scrollHeight - box.clientHeight : null;
  return { rows: rows.length, deletable, off: off.slice(0, 6), count: off.length, squeezed: squeezed.slice(0, 4), squeezedCount: squeezed.length, clipped };
}, COLUMNS);

// Both kinds of row, or alignment between them is not tested at all: one that can be deleted and one that cannot.
record(measured.rows > 0 && measured.deletable > 0 && measured.deletable < measured.rows, `the list has both kinds of row to line up (${measured.rows}, ${measured.deletable} of them deletable)`);
record(measured.count === 0, `every row's columns start where the header's do (${measured.count} off: ${JSON.stringify(measured.off)})`);
record(measured.clipped !== null && measured.clipped <= 1, `the list is as tall as its rows, nothing scrolls inside it (${measured.clipped}px hidden)`);
const worked = page.locator('a[href*="/tasks/99999932"] [data-testid="task-row-worked"]');
record((await worked.count()) === 1 && (await worked.innerText()) === 'worked 1h 12m', `an ended task says how long it worked, under when it started (${(await worked.count()) === 1 ? await worked.innerText() : 'nothing'})`);
// Auto says its interval: at 1280 with the sidebar open its value was squeezed to 0 px and it read "Auto" alone (rc.8).
// What squeezed it was a long agent name chosen in Doing it, so one is answered in the browser and chosen.
await page.route('**/graphql', async (route) => {
  if (!(route.request().postData() ?? '').includes('workspaceAgents(')) return route.continue();
  const content = [{ id: '99999951', name: 'Quarterly report writer for finance', enabled: true, description: '' }];
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { workspaceAgents: { content, totalElements: 1, totalPages: 1, page: 0, size: 200 } } }) });
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.locator('#task-agent').waitFor({ timeout: 20_000 });
await page.waitForTimeout(800);
await chooseOption(page, '#task-agent', { label: 'Quarterly report writer for finance' });
await page.waitForTimeout(800);
const auto = await page.evaluate(() => {
  const button = document.querySelector('button[aria-label="Refresh automatically"], button[aria-label="Odświeżaj automatycznie"]');
  const value = button?.querySelector('[class*="value"]');
  // The chosen option's own words, which the box cuts with an ellipsis rather than overflowing: shown against needed.
  const chosen = [...(value?.children ?? [])].find((span) => getComputedStyle(span).visibility !== 'hidden');
  return button ? { text: chosen?.textContent?.trim() ?? '', value: Math.round(chosen?.clientWidth ?? 0), needs: Math.round(chosen?.scrollWidth ?? 0) } : null;
});
record(auto !== null && auto.value > 0 && auto.value >= auto.needs && /^(\d+[sm]|Off|Wył.*)$/.test(auto.text), `at 1280 Auto shows its whole value (${JSON.stringify(auto)})`);
// Nothing in the filter bar runs past the list's card: Refresh did, by 27 px, at 1280 with the sidebar open.
const overrun = await page.evaluate(() => {
  const bar = document.querySelector('#task-status')?.closest('[class*="filterBar"]');
  if (!bar) return null;
  const edge = bar.getBoundingClientRect().right;
  return Math.max(0, ...[...bar.querySelectorAll('button, select, input')].map((one) => Math.round(one.getBoundingClientRect().right - edge)));
});
record(overrun === 0, `nothing in the filter bar runs past its edge (${overrun}px over)`);
// And on a phone, where each filter row has to give way (Codex: 72 px over at 320).
for (const narrow of [320, 360]) {
  await page.setViewportSize({ width: narrow, height: 800 });
  await page.waitForTimeout(400);
  const over = await page.evaluate(() => {
    const bar = document.querySelector('#task-status')?.closest('[class*="filterBar"]');
    const edge = bar?.getBoundingClientRect().right ?? 0;
    return bar ? Math.max(0, ...[...bar.querySelectorAll('button, select, input')].map((one) => Math.round(one.getBoundingClientRect().right - edge))) : null;
  });
  record(over === 0, `at ${narrow} px nothing in the filter bar runs past its edge (${over}px over)`);
}
await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(400);
// On a phone the starter row keeps Start inside its card (Codex: 28 px past the window at 360).
await page.setViewportSize({ width: 360, height: 800 });
await page.waitForTimeout(500);
const start = await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find((b) => /^(Start|Starting…)$/.test(b.textContent?.trim() ?? ''));
  const card = button?.closest('section')?.getBoundingClientRect();
  const box = button?.getBoundingClientRect();
  return box && card ? { right: Math.round(box.right), card: Math.round(card.right), window: window.innerWidth } : null;
});
record(start !== null && start.right <= start.card && start.right <= start.window, `at 360 px Start stays inside its card and the window (${JSON.stringify(start)})`);
// The State filter's arrow sits inside its box: a rule meant for the starter row once widened every wrapper (rc.9).
const arrow = await page.evaluate(() => {
  const select = document.querySelector('#task-status');
  const img = select?.closest('[class*="selectWrapper"]')?.querySelector('img');
  return select && img ? Math.round(select.getBoundingClientRect().right - img.getBoundingClientRect().right) : null;
});
record(arrow !== null && arrow >= 0 && arrow <= 24, `the State filter's arrow is inside its box (${arrow}px from its right edge)`);
record(measured.squeezedCount === 0, `every task's name keeps room to be read (${measured.squeezedCount} squeezed: ${JSON.stringify(measured.squeezed)})`);

await finish(browser);
