/**
 * Boards: a card opens its issue beside the board, not instead of it.
 *
 *   open    - a click on a card opens a panel on the right with the issue's title and
 *             its comments, the address says `?issue=`, the card is marked, and the
 *             board is still on screen beside it, not under it
 *   switch  - another card switches the panel to that issue
 *   status  - the status changed in the panel moves the card to its new column at once
 *   edit    - a label and a type changed in the panel are on the card, and held by the server
 *   drag    - a card dragged to another column while its panel is open changes the
 *             status the panel shows
 *   escape  - Escape closes it, and takes `?issue=` off the address
 *   close   - so does the close control
 *   history - Back closes it and Forward opens it again; a reload with `?issue=`
 *             reopens it, so does a shared link
 *   page    - "Open full page" is the issue's own address
 *   tab     - Ctrl-click and middle-click still open the issue page in a new tab, and
 *             leave the board alone
 *   width   - the panel's edge can be dragged, and it keeps the board beside it
 *   dark    - the panel is drawn on the dark theme's own colours
 *   phone   - at a phone's width the panel takes the whole width over the board
 *   header  - beside the panel the board's controls are two rows at most, the
 *             search under the title's left edge
 *   long    - a long title wraps in the panel's header rather than being cut, a long
 *             label is one line, and no button of the description's toolbar breaks
 *   type    - the type is said once, by its select, not again by a badge under it
 *   sticky  - scrolled to the end of a tall board, the panel and its Close details
 *             are where they were, and it reaches down to the strip at the bottom
 *   tall    - at a phone's width the board's surface holds a tall column (#67)
 *
 * Three issues and a board are made for the check and removed at the end.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, context, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const marker = `zz-panel-${Date.now()}`;
const made = [];
let board = null;

/** A comment, an issue, a board: what the check stands on. */
const file = async (title, labels) => {
  const { createIssue } = await graphql(
    'mutation($w: ID!, $t: String!, $l: [String!]) { createIssue(input: { workspaceId: $w, title: $t, labels: $l }) { id number status } }',
    { w: WORKSPACE, t: title, l: labels },
  );
  made.push(createIssue.id);
  return createIssue;
};

try {
  const first = await file(`Panel first ${marker}`, [marker]);
  const second = await file(`Panel second ${marker}`, [marker]);
  const longLabel = `zz-a-label-long-enough-to-wrap-${marker}`;
  const long = await file(`Panel long ${marker} - a title that runs on well past the width of the panel it is drawn in, as reports do`, [marker, longLabel]);
  const said = `A comment on the first one ${marker}`;
  await graphql('mutation($id: ID!, $c: String!) { commentOnIssue(id: $id, content: $c) { id } }', { id: first.id, c: said });
  ({ createIssueBoard: board } = await graphql(
    'mutation($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
    { w: WORKSPACE, n: marker, q: `labels = ${marker}` },
  ));
  const statuses = (await graphql('query($w: ID!) { issueStatuses(workspaceId: $w) { key label } }', { w: WORKSPACE })).issueStatuses;
  const types = (await graphql('query($w: ID!) { workspaceIssueTypes(workspaceId: $w) { id name } }', { w: WORKSPACE }).catch(() => ({ workspaceIssueTypes: [] }))).workspaceIssueTypes;
  const statusOf = async (number) => (await graphql('query($w: ID!, $n: Int!) { workspaceIssue(workspaceId: $w, number: $n) { status } }', { w: WORKSPACE, n: number })).workspaceIssue.status;
  const issueOf = async (number) => (await graphql('query($w: ID!, $n: Int!) { workspaceIssue(workspaceId: $w, number: $n) { labels type { name } } }', { w: WORKSPACE, n: number })).workspaceIssue;

  const boardUrl = `${BASE}/workspace/${WORKSPACE}/issues/boards?board=${board.id}`;
  const card = (number) => page.locator(`[data-board-card="${number}"]`);
  const panel = page.getByTestId('board-issue-panel');
  const nextOf = (key) => statuses[(statuses.findIndex((one) => one.key === key) + 1) % statuses.length];
  const wait = (locator, ms = 8000) => locator.waitFor({ timeout: ms }).then(() => true, () => false);
  const gone = (locator, ms = 5000) => locator.waitFor({ state: 'detached', timeout: ms }).then(() => true, () => false);
  const issueParam = () => new URL(page.url()).searchParams.get('issue');

  await page.goto(boardUrl, { waitUntil: 'domcontentloaded' });
  record(await wait(page.getByTestId('board-columns'), 20_000) && (await card(first.number).count()) === 1, 'open: the board is drawn with its cards');
  record((await panel.count()) === 0 && issueParam() === null, 'open: and no panel until a card is clicked');

  // ---- open -----------------------------------------------------------------
  await card(first.number).click();
  const opened = await wait(panel);
  record(opened, 'open: a click on a card opens the issue panel');
  if (!opened) throw new Error('no panel, so nothing below can be looked at');
  record(issueParam() === String(first.number), `open: the address says which issue (${page.url().split('?')[1]})`);
  record(new URL(page.url()).searchParams.get('board') === board.id, 'open: and still which board');
  // A board lives in its project since #36: /issues/boards forwards to the project's Board tab.
  const onBoard = new URL(page.url());
  record(
    onBoard.pathname.endsWith('/issues/boards') || (/\/issues\/projects\/[^/]+$/.test(onBoard.pathname) && onBoard.searchParams.get('tab') === 'board'),
    `open: the page is still the board, not the issue (${onBoard.pathname}${onBoard.search})`,
  );
  const titleField = panel.getByRole('textbox', { name: 'Title' });
  await titleField.waitFor({ timeout: 10_000 });
  record((await titleField.inputValue()) === `Panel first ${marker}`, 'open: the panel shows the issue\'s title');
  record(await wait(panel.getByText(said), 10_000), 'open: and its comments');
  record((await panel.getByRole('textbox', { name: 'Add a comment' }).count()) === 1, 'open: and the comment box');
  record((await panel.getByText('Description').count()) > 0 && (await panel.getByText('Links').count()) > 0, 'open: and the description and links the issue page has');
  record((await card(first.number).getAttribute('data-board-card-open')) !== null && (await card(second.number).getAttribute('data-board-card-open')) === null, 'open: the open issue\'s card is marked, and only it');

  const columnsBox = await page.getByTestId('board-columns').boundingBox();
  const panelBox = await panel.boundingBox();
  record(columnsBox !== null && panelBox !== null && columnsBox.width > 300 && columnsBox.x + columnsBox.width <= panelBox.x + 1, `open: the board is still on screen beside the panel, narrower (board ${Math.round(columnsBox?.width ?? 0)}px ends at ${Math.round((columnsBox?.x ?? 0) + (columnsBox?.width ?? 0))}, panel begins at ${Math.round(panelBox?.x ?? 0)})`);
  record(panelBox !== null && panelBox.x + panelBox.width <= 1601 && panelBox.width >= 360, `open: and the panel is on the right (${Math.round(panelBox?.width ?? 0)}px wide)`);

  // ---- header ---------------------------------------------------------------
  // Three rows of controls at 1280, the first indented by what a right-aligned row left over.
  const header = await page.evaluate(() => {
    const box = (one) => one.getBoundingClientRect();
    const title = box(document.querySelector('[data-testid="board-title"]'));
    const actions = document.querySelector('[data-testid="board-search"]').closest('header > div:last-child');
    const controls = [...actions.querySelectorAll('input, button, [data-testid="board-count"]')].filter((one) => box(one).height > 0);
    const rows = [...new Set(controls.map((one) => Math.round(box(one).top + box(one).height / 2)))]
      .sort((a, b) => a - b)
      .reduce((all, middle) => (all.length > 0 && middle - all[all.length - 1] < 12 ? all : [...all, middle]), []);
    return { rows: rows.length, titleLeft: Math.round(title.left), searchLeft: Math.round(box(document.querySelector('[data-testid="board-search"]')).left) };
  });
  record(header.rows <= 2, `header: beside the panel the board's controls are two rows at most (${header.rows})`);
  record(Math.abs(header.searchLeft - header.titleLeft) <= 1, `header: and the search starts under the title (${header.searchLeft} against ${header.titleLeft})`);

  // ---- dark -----------------------------------------------------------------
  const paint = await panel.evaluate((one) => {
    const parse = (value) => (value.match(/[\d.]+/g) ?? []).map(Number);
    const bg = parse(getComputedStyle(one).backgroundColor);
    const fg = parse(getComputedStyle(one.querySelector('[aria-label="Title"]')).color);
    return { bg, fg };
  });
  record(paint.bg.length >= 3 && paint.bg[0] + paint.bg[1] + paint.bg[2] < 200 && paint.fg[0] + paint.fg[1] + paint.fg[2] > 500, `dark: the panel is drawn on the dark theme (background rgb(${paint.bg.slice(0, 3)}), text rgb(${paint.fg.slice(0, 3)}))`);

  // ---- page -----------------------------------------------------------------
  const fullPage = panel.getByRole('link', { name: 'Open full page' });
  record((await fullPage.getAttribute('href')) === `/workspace/${WORKSPACE}/issues/${first.number}`, `page: "Open full page" is the issue's own address (${await fullPage.getAttribute('href')})`);

  // ---- status ---------------------------------------------------------------
  const target = nextOf(first.status);
  await panel.getByTestId('issue-status').click();
  await page.locator(`[data-board-column="${target.key}"] [data-board-card="${first.number}"]`).waitFor({ timeout: 8000 }).catch(() => undefined);
  record((await page.locator(`[data-board-column="${target.key}"] [data-board-card="${first.number}"]`).count()) === 1, `status: changed in the panel, the card moves to ${target.key} at once`);
  record((await statusOf(first.number)) === target.key, 'status: and the server holds it');
  record((await panel.getByTestId('issue-status').innerText()) === target.label, `status: and the panel says ${target.label}`);

  // ---- edit -----------------------------------------------------------------
  const extra = `zz-extra-${Date.now() % 100000}`;
  const labelBox = panel.getByRole('textbox', { name: 'Add a label' });
  await labelBox.fill(extra);
  await labelBox.press('Enter');
  const labelled = await wait(card(first.number).getByText(extra), 8000);
  record(labelled, 'edit: a label added in the panel is on the card at once');
  record((await issueOf(first.number)).labels.includes(extra), 'edit: and the server holds it');
  if (types.length > 0) {
    const type = types[0];
    await panel.getByLabel('Issue type').click();
    await page.getByRole('option', { name: type.name, exact: true }).click();
    record(await wait(card(first.number).locator('span', { hasText: new RegExp(`^${type.name}$`) }).first(), 8000), `edit: a type chosen in the panel (${type.name}) is on the card`);
    record((await issueOf(first.number)).type?.name === type.name, 'edit: and the server holds it');
    // Said once: the select wears the type's colours, where a badge under it used to say the word again.
    const typed = await panel.locator('[data-issue-type]').evaluateAll((all) => all.map((one) => ({ tag: one.tagName, said: one.getAttribute('data-issue-type'), background: getComputedStyle(one).backgroundColor })));
    record(typed.length === 1 && typed[0].tag === 'BUTTON' && typed[0].said === type.name, `type: the panel says the type once, by its select (${JSON.stringify(typed)})`);
  }

  // ---- long -----------------------------------------------------------------
  await card(long.number).click();
  await page.waitForFunction((number) => new URL(location.href).searchParams.get('issue') === String(number), long.number, { timeout: 8000 }).catch(() => undefined);
  await page.waitForFunction((title) => document.querySelector('[data-testid="board-issue-panel"] [aria-label="Title"]')?.value === title, `Panel long ${marker} - a title that runs on well past the width of the panel it is drawn in, as reports do`, { timeout: 8000 }).catch(() => undefined);
  await panel.getByRole('toolbar', { name: 'Formatting' }).first().waitFor({ timeout: 8000 }).catch(() => undefined);
  const drawnLong = await panel.evaluate((one, label) => {
    const lines = (node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size;
    };
    const titleBox = one.querySelector('[aria-label="Title"]');
    const lineHeight = parseFloat(getComputedStyle(titleBox).lineHeight);
    const chip = [...one.querySelectorAll('button')].find((button) => button.textContent?.includes(label));
    const holder = chip?.parentElement?.getBoundingClientRect();
    const toolbar = one.querySelector('[role="toolbar"]');
    const marks = [...(toolbar?.querySelectorAll('button') ?? [])];
    const hint = [...(toolbar?.children ?? [])].find((child) => child.tagName === 'SPAN');
    return {
      // Wrapped, and whole: more than one line, and nothing scrolled out of sight.
      titleLines: Math.round((titleBox.clientHeight - parseFloat(getComputedStyle(titleBox).paddingTop) - parseFloat(getComputedStyle(titleBox).paddingBottom)) / lineHeight),
      titleHidden: titleBox.scrollHeight - titleBox.clientHeight,
      chipLines: chip ? lines(chip) : null,
      chipInside: chip && holder ? chip.getBoundingClientRect().right <= holder.right + 1 : false,
      chipTitle: chip?.getAttribute('title') ?? '',
      markLines: marks.map((mark) => lines(mark)),
      hintLines: hint ? lines(hint) : null,
    };
  }, longLabel);
  record(drawnLong.titleLines >= 2 && drawnLong.titleHidden <= 1, `long: a long title wraps in the panel's header, nothing cut (${JSON.stringify(drawnLong)})`);
  record(drawnLong.chipLines === 1 && drawnLong.chipInside && drawnLong.chipTitle.includes(longLabel), 'long: a long label is one line inside the panel, and its title says it whole');
  record(drawnLong.markLines.length > 0 && drawnLong.markLines.every((count) => count === 1) && drawnLong.hintLines === 1, `long: no toolbar button breaks, nor the hint (${drawnLong.markLines.join(',')} / ${drawnLong.hintLines})`);
  // Back to the first, and the long one goes: what follows counts two cards on the board.
  await card(first.number).click();
  await page.waitForFunction((number) => new URL(location.href).searchParams.get('issue') === String(number), first.number, { timeout: 8000 }).catch(() => undefined);
  await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id: long.id }).catch(() => undefined);

  // ---- switch ---------------------------------------------------------------
  await card(second.number).click();
  await page.waitForFunction((title) => document.querySelector('[data-testid="board-issue-panel"] [aria-label="Title"]')?.value === title, `Panel second ${marker}`, { timeout: 8000 }).catch(() => undefined);
  record((await titleField.inputValue().catch(() => '')) === `Panel second ${marker}`, 'switch: another card switches the panel to that issue');
  record(issueParam() === String(second.number), `switch: and the address (${page.url().split('?')[1]})`);
  record((await card(second.number).getAttribute('data-board-card-open')) !== null && (await card(first.number).getAttribute('data-board-card-open')) === null, 'switch: and the mark');
  record((await panel.getByText(said).count()) === 0, 'switch: the first issue\'s comment is not left in it');

  // ---- drag -----------------------------------------------------------------
  const secondStatus = await statusOf(second.number);
  // The column beside it: with a panel open the board shows two columns, and a drag needs both ends on screen.
  const dragTo = statuses[statuses.findIndex((one) => one.key === secondStatus) + 1] ?? statuses[statuses.findIndex((one) => one.key === secondStatus) - 1];
  const dropAt = await page.locator(`[data-board-column="${dragTo.key}"]`).boundingBox().catch(() => null);
  await page.screenshot({ path: shot('board-issue-panel-before-drag.png') });
  console.log('drag target', JSON.stringify(dropAt), 'window', JSON.stringify(page.viewportSize()));
  await card(second.number).dragTo(page.locator(`[data-board-column="${dragTo.key}"]`));
  await page.waitForFunction((label) => document.querySelector('[data-testid="board-issue-panel"] [data-testid="issue-status"]')?.textContent === label, dragTo.label, { timeout: 8000 }).catch(() => undefined);
  const saysAfterDrag = await panel.getByTestId('issue-status').innerText().catch(() => null);
  // The panel answers at once; the server is asked again for a few seconds, as the move is saved behind it.
  let heldAfterDrag = null;
  for (let tries = 0; tries < 10; tries += 1) {
    heldAfterDrag = await statusOf(second.number).catch(() => null);
    if (heldAfterDrag === dragTo.key) break;
    await page.waitForTimeout(500);
  }
  record(saysAfterDrag === dragTo.label && heldAfterDrag === dragTo.key, `drag: a card moved to ${dragTo.key} while its panel is open, the panel says ${dragTo.label} (it says ${JSON.stringify(saysAfterDrag)}; the server holds ${heldAfterDrag})`);
  record((await panel.count()) === 1 && issueParam() === String(second.number), 'drag: and the panel stays open');

  // ---- the board beside the panel --------------------------------------------
  // Enough more in one column to run it past the window, so the board's height is tested on a tall column (#67).
  // Filed here, after the drag, which needs both its ends on screen; a reload with ?issue= keeps the panel open.
  const fillers = [];
  for (let n = 0; n < 14; n += 1) fillers.push((await file(`Panel filler ${n} ${marker}`, [marker])).id);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await panel.waitFor({ timeout: 20_000 });
  await page.waitForFunction((want) => document.querySelectorAll('[data-board-card]').length >= want, 16, { timeout: 20_000 }).catch(() => undefined);
  // With the panel open the board is narrow: its title keeps a width of its own, and its surface holds
  // every column, however tall (#67) - it was the window's height while a tall column drew on past it.
  const beside = await page.evaluate(() => {
    const title = document.querySelector('[data-testid="board-title"]')?.getBoundingClientRect();
    const surface = document.querySelector('[data-testid="boards"]')?.getBoundingClientRect();
    const columns = [...document.querySelectorAll('[data-board-column]')].map((one) => one.getBoundingClientRect());
    const lowest = columns.length ? Math.max(...columns.map((one) => one.bottom)) : null;
    const tallest = columns.length ? Math.max(...columns.map((one) => one.height)) : 0;
    return {
      titleWidth: Math.round(title?.width ?? 0),
      surfaceBottom: Math.round(surface?.bottom ?? 0),
      lowestColumn: lowest === null ? null : Math.round(lowest),
      columns: columns.length,
      tallest: Math.round(tallest),
      window: window.innerHeight,
    };
  });
  record(beside.titleWidth >= 80, `beside the panel the board's title keeps its width (${beside.titleWidth}px)`);
  // Measured, not vacuous: there are columns, one of them runs past the window, and the surface reaches its end.
  record(beside.columns > 0 && beside.tallest > beside.window, `a column runs taller than the window (${JSON.stringify(beside)})`);
  record(beside.lowestColumn !== null && beside.surfaceBottom >= beside.lowestColumn, `and the board's surface holds its tallest column (${JSON.stringify(beside)})`);

  // ---- sticky ---------------------------------------------------------------
  // The page scrolled to the end of the tall board: the panel stayed, header and Close details included.
  const where = () => page.evaluate(() => {
    const panelBox = document.querySelector('[data-testid="board-issue-panel"]').getBoundingClientRect();
    const close = document.querySelector('[data-testid="board-issue-close"]').getBoundingClientRect();
    const main = document.querySelector('main');
    const mainBox = main.getBoundingClientRect();
    const projectCard = document.querySelector('[data-testid="project-page"]')?.getBoundingClientRect() ?? null;
    return {
      scrollTop: Math.round(main.scrollTop),
      top: Math.round(panelBox.top),
      bottom: Math.round(panelBox.bottom),
      closeTop: Math.round(close.top),
      mainTop: Math.round(mainBox.top),
      mainBottom: Math.round(mainBox.bottom),
      cardBottom: projectCard === null ? null : Math.round(projectCard.bottom),
    };
  });
  const atTop = await where();
  record(atTop.bottom <= atTop.mainBottom && atTop.mainBottom - atTop.bottom <= 24, `sticky: at top of the page the panel fits inside the viewport (${JSON.stringify(atTop)})`);
  await page.evaluate(() => { const main = document.querySelector('main'); main.scrollTop = 320; });
  await page.waitForTimeout(200);
  const mid = await where();
  await page.evaluate(() => { const main = document.querySelector('main'); main.scrollTop = main.scrollHeight; });
  await page.waitForTimeout(300);
  const atEnd = await where();
  record(atEnd.scrollTop > mid.scrollTop + 50 && Math.abs(atEnd.top - mid.top) <= 1 && Math.abs(atEnd.closeTop - mid.closeTop) <= 1 && atEnd.closeTop >= atEnd.mainTop, `sticky: scrolled to the end, the panel and Close details stay locked at top (${JSON.stringify(mid)} -> ${JSON.stringify(atEnd)})`);
  record(atEnd.bottom <= atEnd.mainBottom && (atEnd.cardBottom === null || atEnd.bottom <= atEnd.cardBottom + 1), `sticky: and the panel stays inside the project card and viewport (${JSON.stringify(atEnd)})`);

  // ---- tall -----------------------------------------------------------------
  // A phone's width with the panel shut: the board is stacked under its menu, and stopped at the window (#67).
  const withPanel = page.url();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(boardUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction((want) => document.querySelectorAll('[data-board-card]').length >= want, 16, { timeout: 20_000 }).catch(() => undefined);
  const phone = await page.evaluate(() => {
    const surface = document.querySelector('[data-testid="boards"]').getBoundingClientRect();
    const columns = [...document.querySelectorAll('[data-board-column]')].map((one) => one.getBoundingClientRect());
    return { surfaceBottom: Math.round(surface.bottom), lowestColumn: Math.round(Math.max(...columns.map((one) => one.bottom))), tallest: Math.round(Math.max(...columns.map((one) => one.height))), window: innerHeight };
  });
  record(phone.tallest > phone.window && phone.surfaceBottom >= phone.lowestColumn, `tall: at a phone's width the board's surface holds its tallest column (${JSON.stringify(phone)})`);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(withPanel, { waitUntil: 'domcontentloaded' });
  // The board as it was for what follows: the fillers go, and the page is read again with the panel open.
  for (const id of fillers) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id }).catch(() => undefined);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await panel.waitFor({ timeout: 20_000 });
  await page.waitForFunction((want) => document.querySelectorAll('[data-board-card]').length <= want, 2, { timeout: 20_000 }).catch(() => undefined);

  // ---- escape ---------------------------------------------------------------
  await page.getByTestId('board-title').click();
  await page.keyboard.press('Escape');
  record(await gone(panel), 'escape: Escape closes the panel');
  record(issueParam() === null && new URL(page.url()).searchParams.get('board') === board.id, 'escape: and takes ?issue= off the address, keeping the board');
  record((await page.getByTestId('board-columns').count()) === 1 && (await card(first.number).getAttribute('data-board-card-open')) === null, 'escape: the board is whole, with no card marked');

  // ---- close ----------------------------------------------------------------
  await card(first.number).click();
  await wait(panel);
  const closeDetails = panel.getByTestId('board-issue-close');
  const closeIcon = () => closeDetails.evaluate((button) => {
    const bounds = button.getBoundingClientRect();
    const header = button.closest('header').getBoundingClientRect();
    return button.getAttribute('aria-label') === 'Close details' && button.querySelector('svg') !== null
      && bounds.width > 0 && bounds.height > 0
      && bounds.top - header.top <= 24
      && header.right - bounds.right <= 24;
  });
  const beforeClose = await statusOf(first.number);
  record(await closeIcon(), 'close: an X icon sits in the top-right corner of the header labelled Close details');
  await closeDetails.click();
  record(await gone(panel) && issueParam() === null, 'close: the close control closes it too');
  record((await statusOf(first.number)) === beforeClose, 'close: dismissing details leaves the status alone');

  // ---- history --------------------------------------------------------------
  await card(first.number).click();
  await wait(panel);
  await page.goBack();
  record(await gone(panel) && issueParam() === null, 'history: Back closes the panel');
  await page.goForward();
  record((await wait(panel)) && issueParam() === String(first.number), 'history: and Forward opens it again');

  // ---- reload ---------------------------------------------------------------
  await page.reload({ waitUntil: 'domcontentloaded' });
  const back = await wait(page.getByTestId('board-issue-panel'), 20_000);
  record(back, 'reload: a reload with ?issue= reopens the panel');
  const reloadedTitle = page.getByTestId('board-issue-panel').getByRole('textbox', { name: 'Title' });
  record(await wait(reloadedTitle, 10_000) && (await reloadedTitle.inputValue()) === `Panel first ${marker}`, 'reload: on the issue the address names');
  record(await wait(page.getByTestId('board-columns')), 'reload: with the board beside it');

  // ---- width ----------------------------------------------------------------
  const handle = page.getByRole('separator', { name: 'Resize the issue panel' });
  const before = await panel.boundingBox();
  const grip = await handle.boundingBox();
  if (grip !== null && before !== null) {
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 200);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2 - 140, grip.y + 200, { steps: 6 });
    await page.mouse.up();
    const after = await panel.boundingBox();
    record(after !== null && after.width >= before.width + 100, `width: dragging its edge widens the panel (${Math.round(before.width)} -> ${Math.round(after?.width ?? 0)}px)`);
    const columnsAfter = await page.getByTestId('board-columns').boundingBox();
    record(columnsAfter !== null && after !== null && columnsAfter.x + columnsAfter.width <= after.x + 1 && columnsAfter.width > 200, 'width: and the board gives way, still on screen');
  } else {
    record(false, 'width: the panel has an edge to drag');
  }

  // ---- tab ------------------------------------------------------------------
  await closeDetails.click();
  await gone(panel);
  const openedTab = context.waitForEvent('page', { timeout: 8000 }).catch(() => null);
  await card(first.number).click({ modifiers: ['Control'] });
  const tab = await openedTab;
  // A new tab starts at about:blank and navigates after; read its address once it has one of its own.
  await tab?.waitForURL((url) => url.pathname.includes('/issues/'), { timeout: 15_000 }).catch(() => undefined);
  record(tab !== null && new URL(tab.url()).pathname === `/workspace/${WORKSPACE}/issues/${first.number}`, `tab: Ctrl-click opens the issue page in a new tab (${tab === null ? 'nothing opened' : new URL(tab.url()).pathname})`);
  record((await panel.count()) === 0 && issueParam() === null, 'tab: and the board did not open a panel');
  await tab?.close();
  const middleTab = context.waitForEvent('page', { timeout: 8000 }).catch(() => null);
  await card(second.number).click({ button: 'middle' });
  const middle = await middleTab;
  record(middle !== null && new URL(middle.url()).pathname === `/workspace/${WORKSPACE}/issues/${second.number}`, `tab: so does a middle click (${middle === null ? 'nothing opened' : new URL(middle.url()).pathname})`);
  record((await panel.count()) === 0, 'tab: and the board did not open a panel for it either');
  await middle?.close();

  // ---- phone ----------------------------------------------------------------
  await page.setViewportSize({ width: 480, height: 900 });
  await page.goto(`${boardUrl}&issue=${first.number}`, { waitUntil: 'domcontentloaded' });
  const narrow = await wait(page.getByTestId('board-issue-panel'), 20_000);
  const narrowBox = narrow ? await page.getByTestId('board-issue-panel').boundingBox() : null;
  record(narrowBox !== null && Math.abs(narrowBox.width - 480) <= 1 && Math.abs(narrowBox.x) <= 1, `phone: the panel takes the whole width (${Math.round(narrowBox?.width ?? 0)} of 480px)`);
  if (narrow) {
    record(await closeIcon(), 'phone: the Close details X icon sits inside the panel header');
    await page.keyboard.press('Escape');
    record(await gone(page.getByTestId('board-issue-panel')), 'phone: and closes, leaving the board');
  }

  // A phone's own width, where the description's toolbar broke `{ }` over two lines and the hint word by word.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${boardUrl}&issue=${first.number}`, { waitUntil: 'domcontentloaded' });
  const toolbar = page.getByTestId('board-issue-panel').getByRole('toolbar', { name: 'Formatting' }).first();
  if (await wait(toolbar, 20_000)) {
    const drawnBar = await toolbar.evaluate((bar) => {
      const lines = (node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size;
      };
      const hint = [...bar.children].find((child) => child.tagName === 'SPAN');
      return { marks: [...bar.querySelectorAll('button')].map((mark) => lines(mark)), hint: hint ? lines(hint) : null };
    });
    record(drawnBar.marks.length > 0 && drawnBar.marks.every((count) => count === 1) && drawnBar.hint === 1, `phone: no toolbar button breaks at 390px, nor the hint (${drawnBar.marks.join(',')} / ${drawnBar.hint})`);
  } else {
    record(false, 'phone: the description\'s toolbar is drawn in the panel at 390px');
  }
} catch (cause) {
  record(false, `the check could not go on: ${cause instanceof Error ? cause.message : cause}`);
} finally {
  if (board !== null) await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id: board.id }).catch(() => undefined);
  for (const id of made) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id }).catch(() => undefined);
}

await finish(browser);
