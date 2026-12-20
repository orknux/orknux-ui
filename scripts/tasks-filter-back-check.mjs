/**
 * The Tasks list's filters: the state filter survives going into a task and back
 * (it lives in the address; it used to reset to All every time the list was left),
 * and the list can be narrowed to the agent doing the tasks.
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
await finish(browser);
