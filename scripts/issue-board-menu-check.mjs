/**
 * Boards: right-clicking a card opens a menu at the pointer that moves the issue
 * to another column.
 *
 *   menu    - right-click a card: Move to lists each other column of the board,
 *             in board order, and not the card's own column
 *   move    - Move to a column moves the issue at once, and it is still there
 *             after a reload
 *   keys    - the context-menu key opens it on a focused card, its arrow keys
 *             move through it, and Escape closes it
 *   browser - the browser's own context menu is not offered over a card, and
 *             is elsewhere on the board
 *
 * An issue and a board are made for the check and removed at the end.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const marker = `zz-cardmenu-${Date.now()}`;
const { createIssue } = await graphql(
  'mutation($w: ID!, $t: String!, $l: [String!]) { createIssue(input: { workspaceId: $w, title: $t, labels: $l }) { id number status } }',
  { w: WORKSPACE, t: `Card menu ${marker}`, l: [marker] },
);
const { createIssueBoard } = await graphql(
  'mutation($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
  { w: WORKSPACE, n: marker, q: `labels = ${marker}` },
);
const statusOf = async () => (await graphql('query($w: ID!, $n: Int!) { workspaceIssue(workspaceId: $w, number: $n) { status } }', { w: WORKSPACE, n: createIssue.number })).workspaceIssue.status;
const cardIn = (status) => page.locator(`[data-board-column="${status}"] [data-board-card="${createIssue.number}"]`);

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${createIssueBoard.id}`, { waitUntil: 'domcontentloaded' });
  const drawn = await page.getByTestId('board-columns').waitFor({ timeout: 20_000 }).then(() => true, () => false);
  record(drawn, 'menu: the board is drawn as columns');
  if (drawn) {
    const keys = await page.locator('[data-board-column]').evaluateAll((all) => all.map((one) => one.getAttribute('data-board-column')));
    const own = createIssue.status;
    record((await cardIn(own).count()) === 1, `menu: the issue is a card in its column (${own})`);

    // Right-click the card: a menu opens, listing the other columns and not its own.
    await cardIn(own).click({ button: 'right' });
    const menu = page.getByTestId('card-menu');
    const opened = await menu.waitFor({ timeout: 5000 }).then(() => true, () => false);
    record(opened, 'menu: right-clicking a card opens a menu');
    if (opened) {
      const offered = await menu.locator('[data-card-menu-move]').evaluateAll((all) => all.map((one) => one.getAttribute('data-card-menu-move')));
      const expected = keys.filter((one) => one !== own);
      record(JSON.stringify(offered) === JSON.stringify(expected), `menu: Move to lists the other columns in board order (${offered.join(', ')})`);
      record(!offered.includes(own), 'menu: the card\'s own column is left out');
      record((await menu.locator('[data-card-menu-open]').count()) === 1, 'menu: Open is in it');
    }

    // Move to the first other column: the card is there at once, and after a reload.
    const target = keys.find((one) => one !== own);
    if (opened && target !== undefined) {
      await menu.locator(`[data-card-menu-move="${target}"]`).click();
      const moved = await cardIn(target).waitFor({ timeout: 1000 }).then(() => true, () => false);
      record(moved, `move: the card is in ${target} at once`);
      record((await page.getByTestId('card-menu').count()) === 0, 'move: the menu closes when a column is chosen');
      await page.waitForTimeout(1500);
      record((await statusOf()) === target, `move: the issue is in ${target} (${await statusOf()})`);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByTestId('board-columns').waitFor({ timeout: 20_000 });
      record((await cardIn(target).count()) === 1, 'move: and the card is still in that column after a reload');
    }

    // The context-menu key on a focused card opens the same menu, and Escape closes it.
    const here = await statusOf();
    await cardIn(here).focus();
    await page.keyboard.press('ContextMenu');
    const byKey = await page.getByTestId('card-menu').waitFor({ timeout: 5000 }).then(() => true, () => false);
    record(byKey, 'keys: the context-menu key opens the menu on a focused card');
    if (byKey) {
      const first = await page.evaluate(() => document.activeElement?.getAttribute('data-card-menu-move') ?? document.activeElement?.getAttribute('data-card-menu-open') ?? '');
      const second = await page.keyboard.press('ArrowDown').then(() => page.evaluate(() => document.activeElement?.getAttribute('data-card-menu-move') ?? document.activeElement?.getAttribute('data-card-menu-open') ?? ''));
      record(first !== '' && second !== '' && first !== second, `keys: arrow keys move through it (${first} then ${second})`);
      await page.keyboard.press('Escape');
      record((await page.getByTestId('card-menu').count()) === 0, 'keys: Escape closes it');
    }

    // The browser's own context menu is not offered over a card, and is elsewhere on the board.
    const overCard = await cardIn(await statusOf()).evaluate((el) => !el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })));
    record(overCard, 'browser: the browser\'s context menu is not shown over a card');
    const elsewhere = await page.getByTestId('board-title').evaluate((el) => !el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })));
    record(!elsewhere, 'browser: it is shown elsewhere on the board');
  }
} finally {
  await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id: createIssueBoard.id }).catch(() => undefined);
  await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id: createIssue.id }).catch(() => undefined);
}

await finish(browser);
