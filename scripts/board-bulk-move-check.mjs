/**
 * Multi-select issues on a board to move them in bulk (issue #134).
 *
 * Asserted here:
 * - selecting two cards via their checkboxes shows the bulk action bar with "2 selected" and does
 *   not open the side issue panel;
 * - choosing a target column in the bulk bar and clicking Move moves only the selected cards to
 *   that column and clears the selection;
 * - "Select all" in a column menu selects all visible cards in that column;
 * - right-clicking a selected card offers "Move N selected to" and moves all selected cards;
 * - Shift+clicking a range selects the cards between them, and Escape clears the selection.
 *
 * Uses unique timestamped board and issue names and cleans up only what this run created.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const stamp = Date.now();
const PREFIX = `zzBulkMove ${stamp}`;

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

async function until(what, ms = 10_000) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

const createdIssueIds = [];
let createdBoardId = null;
const cleanupErrors = [];

try {
  // Create 4 issues in OPEN so we can test checkbox bulk move, Select all + context menu bulk move,
  // and Shift+click range + Escape.
  const issues = [];
  for (let i = 1; i <= 4; i += 1) {
    const made = (
      await graphql(
        'mutation ($input: IssueInput!) { createIssue(input: $input) { id number status } }',
        { input: { workspaceId: WORKSPACE, title: `${PREFIX} item ${i}`, status: 'OPEN' } },
      )
    ).createIssue;
    createdIssueIds.push(made.id);
    issues.push(made);
  }

  const board = (
    await graphql(
      'mutation ($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
      { w: WORKSPACE, n: PREFIX, q: `title ~ "${PREFIX}"` },
    )
  ).createIssueBoard;
  createdBoardId = board.id;

  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${encodeURIComponent(board.id)}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('[data-board-column="OPEN"]', { state: 'visible', timeout: 25_000 });

  const allVisible = await until(
    async () => (await page.locator('[data-board-column="OPEN"] [data-board-card]').count()) === 4,
    10_000,
  );
  record(allVisible, 'all 4 test issues appear in the Open column');

  // 1. Select first two cards via checkboxes -> bulk bar appears, panel does NOT open.
  await page.locator(`[data-board-card-select="${issues[0].number}"]`).click();
  await page.locator(`[data-board-card-select="${issues[1].number}"]`).click();

  const barShown = await until(
    async () => (await page.locator('[data-testid="board-bulk-count"]').textContent())?.includes('2 selected'),
    5_000,
  );
  record(barShown, 'selecting two cards shows the bulk bar with "2 selected"');
  record((await page.locator('[data-testid="board-issue-panel"]').count()) === 0, 'checkbox selection does not open the issue panel');

  // 2. Move those 2 cards to IN_PROGRESS via the bulk bar.
  await page.locator('[data-testid="board-bulk-target"]').click();
  await page.locator('[role="option"]', { hasText: 'In progress' }).click();
  await page.locator('[data-testid="board-bulk-move"]').click();

  const movedTwo = await until(async () => {
    const openCount = await page.locator('[data-board-column="OPEN"] [data-board-card]').count();
    const inProgCount = await page.locator('[data-board-column="IN_PROGRESS"] [data-board-card]').count();
    return openCount === 2 && inProgCount === 2;
  }, 10_000);
  record(movedTwo, 'bulk bar Move moves only the 2 selected issues to In progress');

  const clearedAfterMove = await until(
    async () => (await page.locator('[data-testid="board-bulk-bar"]').count()) === 0,
    5_000,
  );
  record(clearedAfterMove, 'selection clears after bulk move completes');

  // 3. Use column menu "Select all" on OPEN, then bulk-move via right-click context menu.
  await page.locator('[data-column-menu="OPEN"]').click();
  await page.locator('[data-column-menu-select-all="OPEN"]').click();
  const selectedAllOpen = await until(
    async () => (await page.locator('[data-testid="board-bulk-count"]').textContent())?.includes('2 selected'),
    5_000,
  );
  record(selectedAllOpen, 'column menu "Select all" selects the 2 remaining cards in Open');

  await page.locator(`[data-board-card="${issues[2].number}"]`).click({ button: 'right' });
  const menuText = await page.locator('[data-testid="card-menu"]').textContent();
  record(menuText?.includes('Move 2 selected to') === true, 'context menu on a selected card offers "Move 2 selected to"');
  await page.locator('[data-card-menu-move="IN_PROGRESS"]').click();

  const movedAllFour = await until(async () => {
    const openCount = await page.locator('[data-board-column="OPEN"] [data-board-card]').count();
    const inProgCount = await page.locator('[data-board-column="IN_PROGRESS"] [data-board-card]').count();
    return openCount === 0 && inProgCount === 4;
  }, 10_000);
  record(movedAllFour, 'context menu bulk move moves all remaining selected issues to In progress');

  // 4. Shift+click range selection across the 4 cards in IN_PROGRESS, then Escape clears selection.
  const cardsInProg = page.locator('[data-board-column="IN_PROGRESS"] [data-board-card]');
  const firstNum = await cardsInProg.nth(0).getAttribute('data-board-card');
  const lastNum = await cardsInProg.nth(3).getAttribute('data-board-card');
  await page.locator(`[data-board-card-select="${firstNum}"]`).click();
  await page.locator(`[data-board-card="${lastNum}"]`).click({ modifiers: ['Shift'] });
  const rangeSelected = await until(
    async () => (await page.locator('[data-testid="board-bulk-count"]').textContent())?.includes('4 selected'),
    5_000,
  );
  record(rangeSelected, 'Shift+click selects the full range of 4 cards in the column');

  await page.keyboard.press('Escape');
  const clearedByEscape = await until(
    async () => (await page.locator('[data-testid="board-bulk-bar"]').count()) === 0,
    5_000,
  );
  record(clearedByEscape, 'Escape clears the multi-selection');
} catch (cause) {
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  if (createdBoardId !== null) {
    await graphql('mutation ($id: ID!) { deleteIssueBoard(id: $id) }', { id: createdBoardId }).catch((e) =>
      cleanupErrors.push(`deleteIssueBoard: ${e?.message ?? e}`),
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
