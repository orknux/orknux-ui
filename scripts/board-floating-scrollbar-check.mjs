/**
 * Board floating horizontal scrollbar (#132):
 * - When a tall board overflows horizontally, a synchronized sticky horizontal scrollbar
 *   stays visible at the bottom of the viewport without scrolling to the bottom of the page.
 * - Dragging/scrolling the sticky bar scrolls the board columns, and scrolling the columns
 *   keeps the sticky bar in sync.
 * - When the viewport is wide enough that the board no longer overflows horizontally, the
 *   sticky bar hides automatically, and reappears when narrowed again.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const stamp = Date.now();
const PREFIX = `zzFloatScroll-${stamp}`;

const { browser, page, graphql } = await open({ viewport: { width: 1024, height: 720 } });

async function until(predicate, ms) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await predicate().catch(() => false)) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

const createdIssueIds = [];
const createdBoardIds = [];
const cleanupErrors = [];

try {
  // Create 14 issues in OPEN so the board is taller than the 720px viewport.
  for (let i = 1; i <= 14; i += 1) {
    const made = (
      await graphql(
        'mutation ($input: IssueInput!) { createIssue(input: $input) { id number } }',
        { input: { workspaceId: WORKSPACE, title: `${PREFIX} item ${i}`, status: 'OPEN' } },
      )
    ).createIssue;
    createdIssueIds.push(made.id);
  }

  const board = (
    await graphql(
      'mutation ($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
      { w: WORKSPACE, n: PREFIX, q: `title ~ "${PREFIX}"` },
    )
  ).createIssueBoard;
  createdBoardIds.push(board.id);

  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${encodeURIComponent(board.id)}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('[data-testid="board-columns"]', { state: 'visible', timeout: 25_000 });
  await until(async () => (await page.locator('[data-board-column="OPEN"] [data-board-card]').count()) === 14, 10_000);

  // 1. At 1024x720, columns overflow both horizontally and vertically -> sticky bar is visible inside the viewport.
  const stickyAppeared = await until(async () => (await page.locator('[data-testid="board-hscroll"]').count()) === 1, 5_000);
  record(stickyAppeared, 'sticky horizontal scrollbar appears when board overflows horizontally');

  const geometry = await page.evaluate(() => {
    const cols = document.querySelector('[data-testid="board-columns"]');
    const bar = document.querySelector('[data-testid="board-hscroll"]');
    if (!cols || !bar) return null;
    const colsRect = cols.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    return {
      innerHeight: window.innerHeight,
      colsOverflowX: cols.scrollWidth > cols.clientWidth + 1,
      colsBottom: colsRect.bottom,
      barTop: barRect.top,
      barBottom: barRect.bottom,
      barWidth: barRect.width,
      colsWidth: colsRect.width,
    };
  });
  record(
    geometry !== null && geometry.colsOverflowX && geometry.colsBottom > geometry.innerHeight,
    `board overflows both horizontally and below the viewport (colsBottom=${Math.round(geometry?.colsBottom ?? 0)}, vh=${geometry?.innerHeight ?? 0})`,
  );
  record(
    geometry !== null && geometry.barTop >= 0 && geometry.barBottom <= geometry.innerHeight + 1,
    `sticky horizontal scrollbar sits inside the visible viewport at scrollY=0 (barTop=${Math.round(geometry?.barTop ?? -1)}, barBottom=${Math.round(geometry?.barBottom ?? -1)}, vh=${geometry?.innerHeight ?? 0})`,
  );

  // It is the last thing on the page: a card going on under it had its title cut in two (#150).
  const under = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="board-hscroll"]').getBoundingClientRect();
    const seen = new Set();
    for (const column of document.querySelectorAll('[data-board-column]')) {
      const box = column.getBoundingClientRect();
      for (let y = bar.bottom + 1; y < window.innerHeight; y += 4) {
        const at = document.elementFromPoint(box.left + 40, y)?.closest('[data-board-column]');
        if (at) seen.add(at.getAttribute('data-board-column'));
      }
    }
    return { columns: [...seen], room: Math.round(window.innerHeight - bar.bottom) };
  });
  record(under.columns.length === 0, `no column shows below it (${JSON.stringify(under)})`);
  await page.screenshot({ path: shot('board-floating-scrollbar.png') });

  // 2. Scrolling the sticky bar scrolls the board columns in sync.
  await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="board-hscroll"]');
    if (bar) bar.scrollLeft = 220;
  });
  const colsSynced = await until(async () => {
    const left = await page.evaluate(() => document.querySelector('[data-testid="board-columns"]')?.scrollLeft ?? -1);
    return Math.abs(left - 220) <= 2;
  }, 5_000);
  record(colsSynced, 'scrolling the sticky bar scrolls the board columns to match');

  // 3. Scrolling the board columns updates the sticky bar in sync.
  await page.evaluate(() => {
    const cols = document.querySelector('[data-testid="board-columns"]');
    if (cols) cols.scrollLeft = 75;
  });
  const barSynced = await until(async () => {
    const left = await page.evaluate(() => document.querySelector('[data-testid="board-hscroll"]')?.scrollLeft ?? -1);
    return Math.abs(left - 75) <= 2;
  }, 5_000);
  record(barSynced, 'scrolling the board columns updates the sticky bar to match');

  // 4. Widening the viewport so there is no horizontal overflow hides the sticky bar.
  await page.setViewportSize({ width: 2600, height: 720 });
  const hiddenWhenWide = await until(async () => (await page.locator('[data-testid="board-hscroll"]').count()) === 0, 5_000);
  record(hiddenWhenWide, 'sticky horizontal scrollbar hides when board fits without horizontal overflow');

  // 5. Narrowing again brings the sticky bar back.
  await page.setViewportSize({ width: 1024, height: 720 });
  const shownAgain = await until(async () => (await page.locator('[data-testid="board-hscroll"]').count()) === 1, 5_000);
  record(shownAgain, 'sticky horizontal scrollbar reappears when viewport narrows again');
} catch (cause) {
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  for (const bid of createdBoardIds) {
    await graphql('mutation ($id: ID!) { deleteIssueBoard(id: $id) }', { id: bid }).catch((e) =>
      cleanupErrors.push(`deleteIssueBoard(${bid}): ${e?.message ?? e}`),
    );
  }
  for (const id of createdIssueIds) {
    await graphql('mutation ($id: ID!) { deleteIssue(id: $id) }', { id }).catch((e) =>
      cleanupErrors.push(`deleteIssue(${id}): ${e?.message ?? e}`),
    );
  }
  record(cleanupErrors.length === 0, `cleanup succeeded${cleanupErrors.length > 0 ? ` (${cleanupErrors.join('; ')})` : ''}`);
  await finish(browser);
}
