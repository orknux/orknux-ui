/**
 * A board exports the issues it shows, as a file.
 *
 *   control - Export sits among the board's actions, beside Board settings:
 *             one button, its two formats in a menu, worded as the reports'
 *             Export is
 *   csv     - CSV downloads a file named after the board whose first line is
 *             the headings and whose rows are the issues the board's query
 *             finds - by column, then in the board's order - each with its
 *             number, title, status, labels and address
 *   xlsx    - Excel workbook downloads a real .xlsx
 *   only    - an issue the board's query does not find is not in the file
 *
 * Three issues and a board are made for the check and removed at the end. What
 * the rows hold, their order and who may have them is IssueBoardTest's, on
 * the server; this is that the control is there and the files arrive.
 */
import { readFileSync } from 'node:fs';

import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const marker = `zz-export-${Date.now()}`;
const file = (title, labels) => graphql(
  'mutation($w: ID!, $t: String!, $l: [String!]) { createIssue(input: { workspaceId: $w, title: $t, labels: $l }) { id number status } }',
  { w: WORKSPACE, t: title, l: labels },
).then((made) => made.createIssue);
// A comma and a quote in the title: the file has to carry them as one cell.
const first = await file(`Export card "one", ${marker}`, [marker]);
const second = await file(`Export card two ${marker}`, [marker]);
const outside = await file(`Not on the board ${marker}`, []);
const { createIssueBoard } = await graphql(
  'mutation($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
  { w: WORKSPACE, n: marker, q: `labels = ${marker} ORDER BY number DESC` },
);

/** Opens Export and picks [format]: the file that arrives, or nothing. */
async function exported(box, format) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30_000 }).catch(() => null),
    box.locator('[data-report-export-open]').click().then(() => box.locator(`[data-report-export-format="${format}"]`).click()),
  ]);
  const saved = download === null ? null : await download.path().catch(() => null);
  return { name: download?.suggestedFilename() ?? 'nothing', bytes: saved === null ? Buffer.alloc(0) : readFileSync(saved) };
}

/** A CSV line as its cells: quoted cells unwrapped, a doubled quote one quote. */
const cellsOf = (line) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].slice(0, -1)
  .map((at) => (at[1].startsWith('"') ? at[1].slice(1, -1).replace(/""/g, '"') : at[1]));

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${createIssueBoard.id}`, { waitUntil: 'domcontentloaded' });
  const drawn = await page.getByTestId('board-columns').waitFor({ timeout: 20_000 }).then(() => true, () => false);
  record(drawn, 'the board is drawn');
  const holder = page.getByTestId('board-export');
  const box = holder.locator('[data-report-export]');
  const there = drawn && (await box.waitFor({ timeout: 10_000 }).then(() => true, () => false));
  record(there, 'control: the board has Export');
  if (there) {
    const beside = await page.evaluate(() => {
      const one = document.querySelector('[data-testid="board-export"] [data-report-export-open]');
      const settings = document.querySelector('[data-testid="board-settings"]');
      if (one === null || settings === null) return null;
      const a = one.getBoundingClientRect();
      const b = settings.getBoundingClientRect();
      return { sameParent: one.closest('header') === settings.closest('header'), a: [Math.round(a.top), Math.round(a.height)], b: [Math.round(b.top), Math.round(b.height)], says: one.textContent };
    });
    record(beside !== null && beside.sameParent && Math.abs(beside.a[0] - beside.b[0]) <= 1 && beside.a[1] === beside.b[1],
      `control: it stands beside Board settings, on its line and its height (${JSON.stringify(beside)})`);
    record(/^Export/.test(beside?.says ?? ''), `control: it says Export (${beside?.says})`);

    await box.locator('[data-report-export-open]').click();
    const formats = await box.locator('[role="menu"] [role="menuitem"]').allInnerTexts();
    record(formats.length === 3 && formats[0] === 'CSV, plain text' && formats[1] === 'Excel workbook (.xlsx)' && formats[2] === 'Board definition (.json)', `control: its formats are a menu of three (${formats.join(' · ')})`);
    await page.mouse.click(2, 2);
    record((await box.locator('[role="menu"]').count()) === 0, 'control: the menu closes on a press elsewhere');

    const csv = await exported(box, 'csv');
    const lines = csv.bytes.toString('utf8').replace(/^\uFEFF/, '').split(/\r\n/).filter((line) => line !== '');
    record(csv.name === `board-${marker}-${new Date().toLocaleDateString('sv-SE')}.csv`, `csv: the file is named after the board and the day (${csv.name})`);
    record(lines[0] === 'Number,Title,Type,Status,Assignee,Reporter,Labels,Created,Updated,URL', `csv: the first line is the headings (${lines[0]})`);
    const rows = lines.slice(1).map(cellsOf);
    // Both issues start in one status, so the board's order - number, descending - is the file's.
    record(rows.length === 2 && rows[0][0] === String(second.number) && rows[1][0] === String(first.number),
      `csv: a row per issue the board finds, in its order (${rows.map((row) => row[0]).join(', ')})`);
    const one = rows.find((row) => row[0] === String(first.number)) ?? [];
    record(one[1] === `Export card "one", ${marker}` && one[6] === marker && one.length === 10, `csv: a title with a comma and a quote is one cell (${one[1]})`);
    record((one[9] ?? '').endsWith(`/workspace/${WORKSPACE}/issues/${first.number}`) && /^https?:\/\//.test(one[9] ?? ''), `csv: a row carries the issue's address (${one[9]})`);
    record((one[3] ?? '') !== '' && /^\d{4}-\d\d-\d\dT/.test(one[7] ?? '') && /^\d{4}-\d\d-\d\dT/.test(one[8] ?? ''), `csv: and its status and dates (${one[3]}, ${one[7]}, ${one[8]})`);
    record(!csv.bytes.toString('utf8').includes('Not on the board'), 'only: an issue the query does not find is not in the file');

    const xlsx = await exported(box, 'xlsx');
    record(xlsx.name.endsWith('.xlsx') && xlsx.bytes.length > 0 && xlsx.bytes[0] === 0x50 && xlsx.bytes[1] === 0x4b,
      `xlsx: the workbook downloads as a real .xlsx (${xlsx.name}, ${xlsx.bytes.length} bytes)`);
    record((await page.locator('[data-testid="board-export"] [role="alert"]').count()) === 0, 'neither export said it failed');
  }
} finally {
  await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id: createIssueBoard.id }).catch(() => undefined);
  for (const made of [first, second, outside]) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id: made.id }).catch(() => undefined);
}

await finish(browser);
