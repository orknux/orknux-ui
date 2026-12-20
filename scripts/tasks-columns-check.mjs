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
record(measured.squeezedCount === 0, `every task's name keeps room to be read (${measured.squeezedCount} squeezed: ${JSON.stringify(measured.squeezed)})`);

await finish(browser);
