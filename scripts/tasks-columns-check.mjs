/**
 * The Tasks list's columns line up: every row's Doing it, State, Progress, Turns and Started start where
 * the header's do. Delete was drawn only on a finished row, so the title - the one column that grows -
 * was a different width on each row and pushed every column after it out of line with the header and with
 * the rows that could not be deleted (alice, on a narrower window).
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const COLUMNS = ['colWorker', 'colState', 'colProgress', 'colTurns', 'colWhen'];

// 1280 px with the sidebar open: the width the title was squeezed to nothing at (#69).
const { browser, page } = await open({ viewport: { width: 1280, height: 900 } });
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
  const titles = rows.map((row) => Math.round(row.querySelector('[class*="colTitle"]')?.getBoundingClientRect().width ?? 0));
  return { rows: rows.length, deletable, off: off.slice(0, 6), count: off.length, narrowestTitle: titles.length ? Math.min(...titles) : 0 };
}, COLUMNS);

record(measured.rows > 0, `the list has rows to line up (${measured.rows}, ${measured.deletable} of them deletable)`);
record(measured.count === 0, `every row's columns start where the header's do (${measured.count} off: ${JSON.stringify(measured.off)})`);
record(measured.narrowestTitle >= 180, `every task's title keeps room to be read (narrowest ${measured.narrowestTitle}px)`);

await finish(browser);
