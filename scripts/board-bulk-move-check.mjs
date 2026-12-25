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
const createdBoardIds = [];
const cleanupErrors = [];

try {
  // Create 4 issues in OPEN so we can test checkbox bulk move, Select all + context menu bulk move,
  // Shift+click range + Escape, bulk drag-and-drop placement, and board-switch race guard.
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
  createdBoardIds.push(board.id);

  const boardB = (
    await graphql(
      'mutation ($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
      { w: WORKSPACE, n: `${PREFIX} B`, q: `title ~ "${PREFIX}-none"` },
    )
  ).createIssueBoard;
  createdBoardIds.push(boardB.id);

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

  // 5. Bulk drag-and-drop between two existing destination cards preserves order and placement across reload.
  // First move two cards back to OPEN so IN_PROGRESS has 2 destination cards [destTop, destBottom]
  // and OPEN has 2 cards [drag1, drag2].
  const inProgNums = await page.locator('[data-board-column="IN_PROGRESS"] [data-board-card]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-board-card')),
  );
  const [destTop, destBottom, drag1, drag2] = inProgNums;
  await page.locator(`[data-board-card-select="${drag1}"]`).click();
  await page.locator(`[data-board-card-select="${drag2}"]`).click();
  await page.locator('[data-testid="board-bulk-target"]').click();
  await page.locator('[role="option"]', { hasText: 'Open' }).click();
  await page.locator('[data-testid="board-bulk-move"]').click();
  await until(async () => (await page.locator('[data-board-column="OPEN"] [data-board-card]').count()) === 2, 10_000);

  const openOrder = await page.locator('[data-board-column="OPEN"] [data-board-card]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-board-card')),
  );
  await page.locator(`[data-board-card-select="${openOrder[0]}"]`).click();
  await page.locator(`[data-board-card-select="${openOrder[1]}"]`).click();

  // Drag openOrder[0] (carrying both selected cards) into the gap between destTop and destBottom in IN_PROGRESS.
  const sourceCard = page.locator(`[data-board-card="${openOrder[0]}"]`);
  const topBox = await page.locator(`[data-board-card="${destTop}"]`).boundingBox();
  const bottomBox = await page.locator(`[data-board-card="${destBottom}"]`).boundingBox();
  const srcBox = await sourceCard.boundingBox();
  const targetX = topBox.x + topBox.width / 2;
  const targetY = (topBox.y + topBox.height + bottomBox.y) / 2;
  await page.mouse.move(srcBox.x + srcBox.width / 2, srcBox.y + srcBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetX, targetY, { steps: 10 });
  await page.mouse.up();

  const expectedOrder = [destTop, openOrder[0], openOrder[1], destBottom];
  const draggedBetween = await until(async () => {
    const nums = await page.locator('[data-board-column="IN_PROGRESS"] [data-board-card]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-board-card')),
    );
    return JSON.stringify(nums) === JSON.stringify(expectedOrder);
  }, 10_000);
  record(draggedBetween, `bulk drag drops 2 selected cards between destination cards in order (${expectedOrder.join(',')})`);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-board-column="IN_PROGRESS"]', { state: 'visible', timeout: 25_000 });
  const persistedOrder = await until(async () => {
    const nums = await page.locator('[data-board-column="IN_PROGRESS"] [data-board-card]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-board-card')),
    );
    return JSON.stringify(nums) === JSON.stringify(expectedOrder);
  }, 10_000);
  record(persistedOrder, 'bulk drag insertion order persists after reload');

  // 5b. Same-column drag with multiple cards selected moves only the dragged card to the exact gap.
  await page.locator(`[data-board-card-select="${destTop}"]`).click();
  await page.locator(`[data-board-card-select="${openOrder[0]}"]`).click();
  const dragCard = page.locator(`[data-board-column="IN_PROGRESS"] [data-board-card="${destTop}"]`);
  const bottomCard = page.locator(`[data-board-column="IN_PROGRESS"] [data-board-card="${destBottom}"]`);
  const dragBox = await dragCard.boundingBox();
  const bottomCardBox = await bottomCard.boundingBox();
  await page.mouse.move(dragBox.x + dragBox.width / 2, dragBox.y + dragBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(bottomCardBox.x + bottomCardBox.width / 2, bottomCardBox.y + bottomCardBox.height - 4, { steps: 10 });
  await page.mouse.up();

  const expectedSameColOrder = [openOrder[0], openOrder[1], destBottom, destTop];
  const sameColMoved = await until(async () => {
    const nums = await page.locator('[data-board-column="IN_PROGRESS"] [data-board-card]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-board-card')),
    );
    return JSON.stringify(nums) === JSON.stringify(expectedSameColOrder);
  }, 10_000);
  record(sameColMoved, `same-column drag with multi-selection places dragged card at bottom (${expectedSameColOrder.join(',')})`);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-board-column="IN_PROGRESS"]', { state: 'visible', timeout: 25_000 });
  const sameColPersisted = await until(async () => {
    const nums = await page.locator('[data-board-column="IN_PROGRESS"] [data-board-card]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-board-card')),
    );
    return JSON.stringify(nums) === JSON.stringify(expectedSameColOrder);
  }, 10_000);
  record(sameColPersisted, 'same-column drag order persists after reload');

  // 5c. Filtered-board bulk drag resolves its insertion anchor from visible unselected cards, not hidden ones.
  const byNumber = new Map(issues.map((one) => [String(one.number), one]));
  await graphql('mutation ($b: ID!, $i: ID!, $s: String) { moveIssueOnBoard(boardId: $b, issueId: $i, status: $s) { board { id } } }', {
    b: board.id, i: byNumber.get(openOrder[0]).id, s: 'OPEN',
  });
  await graphql('mutation ($b: ID!, $i: ID!, $s: String) { moveIssueOnBoard(boardId: $b, issueId: $i, status: $s) { board { id } } }', {
    b: board.id, i: byNumber.get(openOrder[1]).id, s: 'OPEN',
  });
  const hiddenIssue = (
    await graphql(
      'mutation ($input: IssueInput!) { createIssue(input: $input) { id number status } }',
      { input: { workspaceId: WORKSPACE, title: `${PREFIX} HIDDEN`, status: 'IN_PROGRESS' } },
    )
  ).createIssue;
  createdIssueIds.push(hiddenIssue.id);
  await graphql(
    'mutation ($b: ID!, $i: ID!, $before: ID) { moveIssueOnBoard(boardId: $b, issueId: $i, beforeIssueId: $before) { board { id } } }',
    { b: board.id, i: hiddenIssue.id, before: byNumber.get(destBottom).id },
  );

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-board-column="IN_PROGRESS"]', { state: 'visible', timeout: 25_000 });
  await page.locator('[data-testid="board-search"]').fill('item');
  const filteredReady = await until(async () => {
    const inProg = await page.locator('[data-board-column="IN_PROGRESS"] [data-board-card]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-board-card')),
    );
    const openVis = await page.locator('[data-board-column="OPEN"] [data-board-card]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-board-card')),
    );
    return JSON.stringify(inProg) === JSON.stringify([destBottom, destTop]) && openVis.length === 2;
  }, 10_000);
  record(filteredReady, 'board search filter hides non-matching top card in destination column');

  const openFilteredOrder = await page.locator('[data-board-column="OPEN"] [data-board-card]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-board-card')),
  );
  await page.locator(`[data-board-card-select="${openFilteredOrder[0]}"]`).click();
  await page.locator(`[data-board-card-select="${openFilteredOrder[1]}"]`).click();
  const filtTopBox = await page.locator(`[data-board-column="IN_PROGRESS"] [data-board-card="${destBottom}"]`).boundingBox();
  const filtBotBox = await page.locator(`[data-board-column="IN_PROGRESS"] [data-board-card="${destTop}"]`).boundingBox();
  const filtSrcBox = await page.locator(`[data-board-column="OPEN"] [data-board-card="${openFilteredOrder[0]}"]`).boundingBox();
  await page.mouse.move(filtSrcBox.x + filtSrcBox.width / 2, filtSrcBox.y + filtSrcBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(filtTopBox.x + filtTopBox.width / 2, (filtTopBox.y + filtTopBox.height + filtBotBox.y) / 2, { steps: 10 });
  await page.mouse.up();

  await until(async () => (await page.locator('[data-board-column="OPEN"] [data-board-card]').count()) === 0, 10_000);
  await page.locator('[data-testid="board-search"]').fill('');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-board-column="IN_PROGRESS"]', { state: 'visible', timeout: 25_000 });
  const expectedFilteredFull = [String(hiddenIssue.number), destBottom, openFilteredOrder[0], openFilteredOrder[1], destTop];
  const filteredPlacementPersisted = await until(async () => {
    const nums = await page.locator('[data-board-column="IN_PROGRESS"] [data-board-card]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-board-card')),
    );
    return JSON.stringify(nums) === JSON.stringify(expectedFilteredFull);
  }, 10_000);
  record(
    filteredPlacementPersisted,
    `filtered-board bulk drag lands between visible cards after clearing filter and reloading (${expectedFilteredFull.join(',')})`,
  );

  // 6. Switching boards while a bulk move is in flight must never restore the old board.
  let moveCallCount = 0;
  let delayedDoneResolve;
  const delayedDone = new Promise((resolve) => { delayedDoneResolve = resolve; });
  await page.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('moveIssueOnBoard')) {
      moveCallCount += 1;
      if (moveCallCount === 2) {
        await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
        delayedDoneResolve();
        return;
      }
    }
    await route.continue();
  });

  await page.locator(`[data-board-card-select="${destTop}"]`).click();
  await page.locator(`[data-board-card-select="${destBottom}"]`).click();
  await page.locator('[data-testid="board-bulk-target"]').click();
  await page.locator('[role="option"]', { hasText: 'Open' }).click();
  await page.locator('[data-testid="board-bulk-move"]').click();

  // Immediately switch to board B while board A's second moveIssueOnBoard is delayed
  await page.locator(`[data-board-tab="${boardB.id}"]`).click();
  const switchedToB = await until(
    async () => (await page.locator('[data-testid="board-title"]').textContent())?.trim() === `${PREFIX} B`,
    5_000,
  );
  record(switchedToB, 'switched to board B while board A bulk move is in flight');

  await delayedDone;
  await page.waitForTimeout(500);
  const stayedOnB = (await page.locator('[data-testid="board-title"]').textContent())?.trim() === `${PREFIX} B`;
  record(stayedOnB, 'completing board A bulk move does not overwrite board B');
  await page.unroute('**/graphql');

  // 7. Switching boards during a delayed fallback reload after all moves fail must not show board A's error on board B.
  await page.locator(`[data-board-tab="${board.id}"]`).click();
  await until(
    async () => (await page.locator('[data-testid="board-title"]').textContent())?.trim() === `${PREFIX}`,
    5_000,
  );
  let fallbackReloadDoneResolve;
  const fallbackReloadDone = new Promise((resolve) => { fallbackReloadDoneResolve = resolve; });
  let sawFailure = false;
  await page.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('moveIssueOnBoard')) {
      sawFailure = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: null, errors: [{ message: 'Simulated board A bulk move failure' }] }),
      });
      return;
    }
    if (sawFailure && body.includes('issueBoard(') && body.includes(`"id":"${board.id}"`)) {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
      fallbackReloadDoneResolve();
      return;
    }
    await route.continue();
  });

  await page.locator(`[data-board-card-select="${openOrder[0]}"]`).click();
  await page.locator(`[data-board-card-select="${openOrder[1]}"]`).click();
  await page.locator('[data-testid="board-bulk-target"]').click();
  await page.locator('[role="option"]', { hasText: 'Open' }).click();
  await page.locator('[data-testid="board-bulk-move"]').click();

  await until(async () => sawFailure, 5_000);
  await page.locator(`[data-board-tab="${boardB.id}"]`).click();
  const switchedToBAfterFail = await until(
    async () => (await page.locator('[data-testid="board-title"]').textContent())?.trim() === `${PREFIX} B`,
    5_000,
  );
  record(switchedToBAfterFail, 'switched to board B while failed board A fallback reload is in flight');

  await fallbackReloadDone;
  await page.waitForTimeout(500);
  const noLeakedError = (await page.locator('[role="alert"]', { hasText: 'Simulated board A bulk move failure' }).count()) === 0;
  record(noLeakedError, 'failed board A bulk move does not display its error on board B');
  await page.unroute('**/graphql');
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
