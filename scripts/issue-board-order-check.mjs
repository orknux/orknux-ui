/**
 * Boards: where a dragged card will land, and the order a board keeps.
 *
 *   line      - dragging a card over a column draws a line in the gap between
 *               the two cards it will go between, following the pointer, and at
 *               the column's end below the last one
 *   drop      - the drop puts the card exactly there, and it is there after a
 *               reload (the order is the board's, saved on the server)
 *   within    - reordering inside a column changes only its place, not its status
 *   across    - dropping in another column changes the status and the place
 *   keyboard  - with a card focused, Alt+Up and Alt+Down move it within its
 *               column, say so to a screen reader, and keep the focus on it
 *   column    - dragging a column header draws a vertical line in the gap
 *               between the columns it will go into, or at either end, and the
 *               drop puts the column exactly there
 *
 * Issues and a board are made for the check and removed at the end; the
 * columns are put back in the order they were found in.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 2000, height: 1000 } });
const marker = `zz-order-${Date.now()}`;

const statusList = (await graphql('query($w: ID!) { issueStatuses(workspaceId: $w) { id key label } }', { w: WORKSPACE })).issueStatuses;
const originalOrder = statusList.map((one) => one.id);
const keys = statusList.map((one) => one.key);
const [first, second] = keys;

const made = {};
for (const [title, status] of [['A', first], ['B', first], ['C', first], ['D', first], ['X', second], ['Y', second]]) {
  const { createIssue } = await graphql(
    'mutation($w: ID!, $t: String!, $l: [String!], $s: String) { createIssue(input: { workspaceId: $w, title: $t, labels: $l, status: $s }) { id number status } }',
    { w: WORKSPACE, t: `${title} ${marker}`, l: [marker], s: status },
  );
  made[title] = createIssue;
}
const { createIssueBoard } = await graphql(
  'mutation($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
  { w: WORKSPACE, n: marker, q: `labels = ${marker} ORDER BY number ASC` },
);
const letterOf = (number) => Object.keys(made).find((one) => made[one].number === Number(number));

/** The board as the server holds it: the titles' first letters of a column, in order. */
const held = async (status) => {
  const { issueBoard } = await graphql('query($id: ID!) { issueBoard(id: $id) { columns { status issues { title } } } }', { id: createIssueBoard.id });
  return issueBoard.columns.find((one) => one.status === status)?.issues.map((one) => one.title[0]).join('') ?? '';
};
/** The board as drawn: the same, read off the page. */
const drawn = (status) => page.locator(`[data-board-column="${status}"] [data-board-card]`)
  .evaluateAll((all) => all.map((one) => one.getAttribute('data-board-card')))
  .then((numbers) => numbers.map(letterOf).join(''));
const reload = async () => {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByTestId('board-columns').waitFor({ timeout: 20_000 });
  await page.locator(`[data-board-column="${first}"] [data-board-card]`).first().waitFor({ timeout: 10_000 });
};

/** What the board last said to a screen reader; empty where it says nothing. */
const announced = async () => ((await page.getByTestId('board-announce').count()) === 0 ? '' : page.getByTestId('board-announce').innerText());

const card = (letter) => page.locator(`[data-board-card="${made[letter].number}"]`);
const lineBox = async () => ((await page.locator('[data-drop-line]').count()) === 0 ? null : page.locator('[data-drop-line]').first().boundingBox());

/**
 * Moves the pointer during a drag and waits until the page has been told where it
 * is. A drag in a headless browser reports its position to the page a move late
 * and only now and then, so the pointer is nudged by a pixel and back and
 * the page is given time to hear the last of it.
 */
async function point(x, y) {
  await page.mouse.move(x, y, { steps: 8 });
  for (let n = 0; n < 3; n += 1) {
    await page.waitForTimeout(80);
    await page.mouse.move(x + (n % 2 === 0 ? 1 : 0), y, { steps: 1 });
  }
  await page.waitForTimeout(120);
}

/** Takes a card up and holds it over a point of its own, so the drag has begun. */
async function lift(letter) {
  const box = await card(letter).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 6, box.y + box.height / 2 + 6, { steps: 4 });
}
/** Moves the held card to a place in a card: `upper` is its top quarter, otherwise its bottom quarter. */
async function over(letter, upper) {
  const box = await card(letter).boundingBox();
  await point(box.x + box.width / 2, box.y + (upper ? box.height * 0.25 : box.height * 0.75));
}
/** Whether the line sits in the gap between two cards (by letter; null is no card), within a couple of pixels. */
async function lineIsBetween(above, below) {
  const line = await lineBox();
  if (line === null) return false;
  const middle = line.y + line.height / 2;
  const top = above === null ? null : (await card(above).boundingBox()).y + (await card(above).boundingBox()).height;
  const bottom = below === null ? null : (await card(below).boundingBox()).y;
  if (top !== null && bottom !== null) return Math.abs(middle - (top + bottom) / 2) <= 2;
  if (bottom !== null) return middle < bottom && bottom - middle < 12;
  return middle > top && middle - top < 12;
}

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${createIssueBoard.id}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('board-columns').waitFor({ timeout: 20_000 });
  await page.locator(`[data-board-column="${first}"] [data-board-card]`).first().waitFor({ timeout: 10_000 });
  record((await drawn(first)) === 'ABCD' && (await drawn(second)) === 'XY', `draw: an unordered board is in its query's order (${await drawn(first)} / ${await drawn(second)})`);
  record((await page.locator('[data-drop-line]').count()) === 0, 'line: none is drawn while nothing is dragged');

  // --- A short column takes a card at any height: well below its last card, beside a taller column's cards (#151).
  const tall = await page.getByTestId('board-columns').boundingBox();
  const short = await page.locator(`[data-board-column="${second}"]`).boundingBox();
  record(Math.abs(short.y + short.height - (tall.y + tall.height)) <= 20, `short: the column reaches the bottom of the board (${Math.round(short.y + short.height)} of ${Math.round(tall.y + tall.height)})`);
  await lift('A');
  await point(short.x + short.width / 2, tall.y + tall.height - 24);
  record(await lineIsBetween('Y', null), 'short: held far below its last card, the line is under that card');
  await page.mouse.up();
  await page.waitForTimeout(800);
  record((await held(second)) === 'XYA' && (await held(first)) === 'BCD', `short: dropped there it is the last of the column (${await held(second)} / ${await held(first)})`);
  await lift('A');
  await over('B', true);
  await page.mouse.up();
  await page.waitForTimeout(800);
  record((await held(first)) === 'ABCD' && (await held(second)) === 'XY', `short: and back (${await held(first)} / ${await held(second)})`);

  // --- One card open and one selected do not look alike (#152).
  await card('A').click({ modifiers: ['Shift'] });
  await card('B').click();
  await page.waitForTimeout(500);
  await page.mouse.move(2, 2);
  await page.waitForTimeout(300);
  const look = (letter) => card(letter).evaluate((one) => { const style = getComputedStyle(one); return { border: style.borderTopColor, background: style.backgroundColor, selected: one.hasAttribute('data-board-card-selected'), open: one.hasAttribute('data-board-card-open') }; });
  const [chosen, opened] = [await look('A'), await look('B')];
  record(chosen.selected && !chosen.open && opened.open && !opened.selected, 'states: one card is selected and the other is open');
  record(chosen.border !== opened.border && chosen.background !== opened.background, `states: and they are drawn apart (${JSON.stringify([chosen, opened])})`);
  await page.screenshot({ path: shot('issue-board-states.png') });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // --- The line follows the pointer within a column.
  await lift('D');
  await over('B', true);
  record(await lineIsBetween('A', 'B'), 'line: over the top of B, between A and B');
  const lineWidth = (await lineBox())?.width ?? 0;
  const cardWidth = (await card('B').boundingBox()).width;
  record(Math.abs(lineWidth - cardWidth) <= 2, `line: as wide as the cards (${lineWidth}px of ${cardWidth}px)`);
  const colour = (await page.locator('[data-drop-line]').count()) === 0 ? 'no line' : await page.locator('[data-drop-line]').first().evaluate((one) => getComputedStyle(one).backgroundColor);
  const accent = await page.evaluate(() => {
    const probe = document.createElement('i');
    probe.style.background = 'var(--color-accent-brand)';
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  });
  record(colour === accent, `line: in the accent colour (${colour})`);
  await over('B', false);
  record(await lineIsBetween('B', 'C'), 'line: moved with the pointer, now between B and C');
  await over('C', false);
  record(await lineIsBetween('C', null), 'line: below the last other card it is at the column\'s end');
  await over('B', true);
  record(await lineIsBetween('A', 'B'), 'line: and back between A and B');
  await page.mouse.up();
  await page.waitForTimeout(1200);
  record((await page.locator('[data-drop-line]').count()) === 0, 'line: gone once dropped');
  record((await drawn(first)) === 'ADBC', `drop: D is where the line was (${await drawn(first)})`);
  record((await held(first)) === 'ADBC', `drop: and the server holds it (${await held(first)})`);
  await reload();
  record((await drawn(first)) === 'ADBC', `drop: and after a reload it is still there (${await drawn(first)})`);
  record((await graphql('query($w: ID!, $n: Int!) { workspaceIssue(workspaceId: $w, number: $n) { status } }', { w: WORKSPACE, n: made.D.number })).workspaceIssue.status === first, 'within: reordering in a column leaves its status alone');

  // --- Dropped at the end of its own column.
  await lift('A');
  await over('C', false);
  record(await lineIsBetween('C', null), 'line: at the end of the column when below the last card');
  await page.mouse.up();
  await page.waitForTimeout(1200);
  await reload();
  record((await drawn(first)) === 'DBCA', `drop: at the end, kept after a reload (${await drawn(first)})`);

  // --- Into another column, between two cards there.
  await lift('D');
  await over('Y', true);
  const crossLine = await page.locator(`[data-board-column="${second}"] [data-drop-line]`).count();
  record(crossLine === 1 && (await page.locator(`[data-board-column="${first}"] [data-drop-line]`).count()) === 0, 'line: over another column it is drawn in that column only');
  record(await lineIsBetween('X', 'Y'), 'line: between X and Y');
  await page.mouse.up();
  await page.waitForTimeout(1200);
  record((await drawn(second)) === 'XDY' && (await drawn(first)) === 'BCA', `across: D is between X and Y (${await drawn(second)}), out of the first column (${await drawn(first)})`);
  await reload();
  record((await drawn(second)) === 'XDY', `across: kept after a reload (${await drawn(second)})`);
  record((await graphql('query($w: ID!, $n: Int!) { workspaceIssue(workspaceId: $w, number: $n) { status } }', { w: WORKSPACE, n: made.D.number })).workspaceIssue.status === second, 'across: and its status is the column\'s');

  // --- The keyboard.
  await card('C').focus();
  await page.keyboard.press('Alt+ArrowUp');
  await page.waitForTimeout(1200);
  record((await drawn(first)) === 'CBA' && (await held(first)) === 'CBA', `keyboard: Alt+Up moved C up one (${await drawn(first)})`);
  const said = await announced();
  record(/#\d+ moved to position 1 of 3/.test(said), `keyboard: and it was announced (${JSON.stringify(said)})`);
  record((await page.evaluate(() => document.activeElement?.getAttribute('data-board-card'))) === String(made.C.number), 'keyboard: the focus stayed on the card');
  await page.keyboard.press('Alt+ArrowDown');
  await page.waitForTimeout(1200);
  await page.keyboard.press('Alt+ArrowDown');
  await page.waitForTimeout(1200);
  record((await held(first)) === 'BAC', `keyboard: Alt+Down twice put it last (${await held(first)})`);
  await page.keyboard.press('Alt+ArrowDown');
  await page.waitForTimeout(500);
  record(/already last/.test(await announced()) && (await held(first)) === 'BAC', 'keyboard: past the end it says so and changes nothing');
  await reload();
  record((await drawn(first)) === 'BAC', `keyboard: the order is kept after a reload (${await drawn(first)})`);

  // --- Moving a column.
  const heads = () => page.locator('[data-column-head]').evaluateAll((all) => all.map((one) => one.getAttribute('data-column-head')));
  const before = await heads();
  if (before.length >= 3) {
    const columnLine = async () => ((await page.locator('[data-column-drop-line]').count()) === 0 ? null : page.locator('[data-column-drop-line]').boundingBox());
    const columnBox = async (key) => page.locator(`[data-board-column="${key}"]`).boundingBox();
    /** Takes a column's header up; the pointer is then moved by `hold`. */
    const liftColumn = async (key) => {
      const box = await page.locator(`[data-column-head="${key}"] > span`).first().boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 8, box.y + box.height / 2 + 8, { steps: 4 });
    };
    const holdAt = async (key, right) => {
      const box = await columnBox(key);
      await point(box.x + (right ? box.width * 0.75 : box.width * 0.25), box.y + 120);
    };
    const [one, two, three] = before;

    await liftColumn(one);
    await holdAt(two, true);
    let line = await columnLine();
    let a = await columnBox(two);
    let b = await columnBox(three);
    record(line !== null && Math.abs(line.x + line.width / 2 - (a.x + a.width + b.x) / 2) <= 2, `column: over the right half of the second, a line between the second and third (${line?.x})`);
    record(line !== null && line.height > 100, `column: and it is a vertical one (${line?.width} x ${line?.height})`);
    await holdAt(three, false);
    line = await columnLine();
    record(line !== null && Math.abs(line.x + line.width / 2 - (a.x + a.width + b.x) / 2) <= 2, 'column: over the left half of the third it is the same gap');
    await page.mouse.up();
    await page.waitForTimeout(1500);
    const afterOne = await heads();
    record(afterOne.join() === [two, one, three, ...before.slice(3)].join(), `column: dropped where the line was (${afterOne.join(', ')})`);
    record((await page.locator('[data-column-drop-line]').count()) === 0, 'column: the line is gone once dropped');
    await reload();
    record((await heads()).join() === afterOne.join(), 'column: and the order is kept after a reload');

    // The two ends.
    const now = await heads();
    await liftColumn(now[now.length - 1]);
    await holdAt(now[0], false);
    line = await columnLine();
    const firstBox = await columnBox(now[0]);
    record(line !== null && line.x < firstBox.x && firstBox.x - (line.x + line.width / 2) < 14, 'column: over the left half of the first, the line is before it');
    await page.mouse.up();
    await page.waitForTimeout(1500);
    const atFront = await heads();
    record(atFront[0] === now[now.length - 1], `column: dropped at the front (${atFront.join(', ')})`);

    await liftColumn(atFront[0]);
    await holdAt(atFront[atFront.length - 1], true);
    line = await columnLine();
    const lastBox = await columnBox(atFront[atFront.length - 1]);
    record(line !== null && line.x > lastBox.x + lastBox.width - 2 && line.x - (lastBox.x + lastBox.width) < 14, 'column: over the right half of the last, the line is after it');
    await page.mouse.up();
    await page.waitForTimeout(1500);
    const atBack = await heads();
    record(atBack[atBack.length - 1] === atFront[0], `column: dropped at the back (${atBack.join(', ')})`);
  } else {
    record(false, `column: the workspace has too few columns to try (${before.length})`);
  }
} finally {
  await graphql('mutation($w: ID!, $ids: [ID!]!) { reorderIssueStatuses(workspaceId: $w, ids: $ids) { id } }', { w: WORKSPACE, ids: originalOrder }).catch(() => undefined);
  await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id: createIssueBoard.id }).catch(() => undefined);
  for (const one of Object.values(made)) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id: one.id }).catch(() => undefined);
}

await finish(browser);
