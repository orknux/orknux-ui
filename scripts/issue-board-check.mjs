/**
 * Boards: a JQL-style query drawn as a column per status, and a card dragged
 * to another column moving its issue.
 *
 *   draw  - the board's columns are the workspace's statuses, and the issue
 *           its query finds is a card in its status's column
 *   assignee - an assigned card shows its assignee badge clearly with name and kind
 *   query - the editor says how many issues a query finds, and what is wrong
 *           with one that names a status the workspace has not got
 *   move  - a card dragged to another column is that issue in that status
 *   add   - + Add issue on a column files a new issue in that status, moves an
 *           existing issue into it, and says when an added issue does not match
 *           the board's query
 *   menu  - the issue list and every board are a menu on the left, the list
 *           first, with New board in it rather than over the board
 *   page  - the board says its name with a way back to the issues, in the
 *           page's own sizes, and its query is not on it until Board settings
 *   still - moving between the list and a board through the menu, the menu
 *           stays exactly where it is, every frame: no entrance slide, and
 *           New board not pushed down by boards read after the page opened
 *   column- a column can be added, renamed, moved and removed from the board,
 *           each being the workspace's status of that name
 *   editor- the query is coloured as it is typed, and completed: after
 *           `status = ` the workspace's statuses are offered
 *
 * An issue and a board are made for the check and removed at the end.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const marker = `zz-board-${Date.now()}`;
const { issueAssignees = [] } = await graphql(
  'query($w: ID!) { issueAssignees(workspaceId: $w) { kind id name } }',
  { w: WORKSPACE },
).catch(() => ({ issueAssignees: [] }));
const assignee = issueAssignees[0] ?? null;
const { createIssue } = await graphql(
  'mutation($w: ID!, $t: String!, $l: [String!], $ak: AssigneeKind, $ai: ID) { createIssue(input: { workspaceId: $w, title: $t, labels: $l, assigneeKind: $ak, assigneeId: $ai }) { id number status } }',
  { w: WORKSPACE, t: `Board card ${marker}`, l: [marker], ak: assignee?.kind ?? null, ai: assignee?.id ?? null },
);
const { createIssueBoard } = await graphql(
  'mutation($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
  { w: WORKSPACE, n: marker, q: `labels = ${marker}` },
);
const statusOf = async (number = createIssue.number) => (await graphql('query($w: ID!, $n: Int!) { workspaceIssue(workspaceId: $w, number: $n) { status } }', { w: WORKSPACE, n: number })).workspaceIssue.status;
const createdExtra = [];

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${createIssueBoard.id}`, { waitUntil: 'domcontentloaded' });
  const columns = page.getByTestId('board-columns');
  const drawn = await columns.waitFor({ timeout: 20_000 }).then(() => true, () => false);
  record(drawn, 'draw: the board is drawn as columns');
  if (drawn) {
    const statuses = await page.locator('[data-board-column]').evaluateAll((all) => all.map((one) => one.getAttribute('data-board-column')));
    record(statuses.length >= 2 && statuses.includes(createIssue.status), `draw: a column per status (${statuses.join(', ')})`);
    // The row of columns fills the board's panel, so its sideways scrollbar is at the panel's bottom.
    const placed = await columns.evaluate((row) => {
      const panel = row.parentElement;
      const a = row.getBoundingClientRect();
      const b = panel.getBoundingClientRect();
      return { rowBottom: Math.round(a.bottom), panelBottom: Math.round(b.bottom - parseFloat(getComputedStyle(panel).paddingBottom)), panelTall: Math.round(b.height) };
    });
    record(Math.abs(placed.rowBottom - placed.panelBottom) <= 4, `draw: the columns' row reaches the panel's bottom, where its scrollbar is (${JSON.stringify(placed)})`);
    const card = page.locator(`[data-board-column="${createIssue.status}"] [data-board-card="${createIssue.number}"]`);
    record((await card.count()) === 1, `draw: the issue is a card in its status's column (${createIssue.status})`);
    if (assignee !== null) {
      const badge = card.locator('[data-board-card-assignee]');
      const shown = (await badge.count()) === 1 ? await badge.innerText() : '';
      const tip = (await badge.count()) === 1 ? (await badge.getAttribute('title') ?? '') : '';
      const colour = (await badge.count()) === 1 ? await badge.evaluate((el) => getComputedStyle(el).color) : '';
      record(
        shown.includes(assignee.name) && tip.includes(assignee.name) && colour !== 'rgb(113, 113, 122)',
        `assignee: the card shows ${assignee.name} clearly (${JSON.stringify(shown)}, title=${JSON.stringify(tip)}, color=${colour})`,
      );
    }

    const target = statuses.find((one) => one !== createIssue.status);
    await card.dragTo(page.locator(`[data-board-column="${target}"]`));
    await page.waitForTimeout(1500);
    record((await statusOf()) === target, `move: dragged to ${target}, the issue is in ${await statusOf()}`);
    const movedCard = page.locator(`[data-board-column="${target}"] [data-board-card="${createIssue.number}"]`);
    record((await movedCard.count()) === 1, 'move: and the card is in that column');
    if (assignee !== null) {
      record(
        (await movedCard.locator('[data-board-card-assignee]').innerText().catch(() => '')).includes(assignee.name),
        `assignee: still shown after moving to ${target}`,
      );
    }

    // The menu on the left: the list first, then this board, marked, and New board there.
    const nav = page.getByTestId('issues-nav');
    const items = await nav.locator('a, button').evaluateAll((all) => all.map((one) => one.textContent?.trim() ?? ''));
    record(items[0] === 'All issues' && items.includes(marker) && items.at(-1)?.includes('New board'), `menu: All issues first, the board, then New board (${items.slice(0, 3).join(' | ')} … ${items.at(-1)})`);
    record((await nav.locator(`[data-issues-nav-board="${createIssueBoard.id}"][aria-current="page"]`).count()) === 1, 'menu: the open board is marked');
    record((await page.getByTestId('boards').getByTestId('board-new').count()) === 0, 'menu: no New board over the board itself');

    // The page: its name, a way back, nothing oversized, and no query on show.
    record((await page.getByTestId('board-title').innerText()) === marker, 'page: the title is the board\'s name');
    record((await page.getByRole('link', { name: 'Back to Issues' }).count()) === 1, 'page: a back arrow to the issues');
    const titleSize = await page.getByTestId('board-title').evaluate((one) => parseFloat(getComputedStyle(one).fontSize));
    record(titleSize <= 16, `page: the title is no bigger than the page's headings (${titleSize}px)`);
    const shownQuery = await page.getByTestId('boards').evaluate((one, wanted) => one.innerText.includes(wanted), `labels = ${marker}`);
    record(!shownQuery, 'page: the query is not shown on the board');

    await page.getByTestId('board-settings').click();
    const editor = page.getByTestId('board-query');
    await editor.waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="board-query"] .view-line') !== null, null, { timeout: 15_000 });
    const said = page.getByTestId('board-query-check');
    await page.waitForTimeout(900);
    record(/Finds 1 issue/.test(await said.innerText()), `query: it says how many it finds (${await said.innerText()})`);

    // Coloured: the field and the value it is compared with are drawn in different colours.
    const colours = await editor.locator('.view-line span span').evaluateAll((all) => all.map((one) => [one.textContent, getComputedStyle(one).color]));
    const field = colours.find(([text]) => text?.trim() === 'labels')?.[1];
    const value = colours.find(([text]) => text?.includes(marker))?.[1];
    record(field !== undefined && value !== undefined && field !== value, `editor: the field is coloured apart from its value (${field} against ${value})`);

    // Completed: after "status = " the workspace's statuses are offered.
    await editor.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('status = ');
    const widget = page.locator('.suggest-widget .monaco-list-row');
    const offered = await widget.first().waitFor({ timeout: 5000 }).then(() => true, () => false);
    const labels = offered ? await widget.evaluateAll((all) => all.map((one) => one.getAttribute('aria-label') ?? one.textContent ?? '')) : [];
    const statusLabels = (await graphql('query($w: ID!) { issueStatuses(workspaceId: $w) { label } }', { w: WORKSPACE }).catch(() => ({ issueStatuses: [] }))).issueStatuses.map((one) => one.label);
    record(offered && statusLabels.some((one) => labels.some((row) => row.includes(one))), `editor: statuses are offered after "status =" (${labels.slice(0, 4).join(', ')})`);
    await page.keyboard.press('Escape');

    await page.keyboard.press('Control+A');
    await page.keyboard.type('status = Nowhere');
    await page.waitForTimeout(1200);
    record(/no status "Nowhere"/.test(await said.innerText()) && /character 10/.test(await said.innerText()), `query: and what is wrong, where (${await said.innerText()})`);
    record((await editor.locator('.squiggly-error').count()) > 0, 'editor: and the wrong word is marked in the text');

    // Columns: add one, rename it, move it left, remove it - each the workspace's status.
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Cancel' }).click().catch(() => undefined);
    const colName = `Zz col ${Date.now() % 100000}`;
    await page.getByTestId('column-add').click();
    await page.getByTestId('column-add-name').fill(colName);
    await page.getByTestId('column-add-name').press('Enter');
    const statusKeys = async () => (await graphql('query($w: ID!) { issueStatuses(workspaceId: $w) { key label } }', { w: WORKSPACE })).issueStatuses;
    await page.waitForTimeout(1200);
    let held = (await statusKeys()).find((one) => one.label === colName);
    const heads = async () => page.locator('[data-column-head]').evaluateAll((all) => all.map((one) => one.getAttribute('data-column-head')));
    record(held !== undefined && (await heads()).at(-1) === held.key, `column: a column added is a status, drawn last (${held?.key})`);
    if (held !== undefined) {
      await page.locator(`[data-column-head="${held.key}"] span[title]`).dblclick();
      await page.getByTestId('column-rename').fill(`${colName} renamed`);
      await page.getByTestId('column-rename').press('Enter');
      await page.waitForTimeout(1200);
      const renamed = (await statusKeys()).find((one) => one.key === held.key)?.label;
      const drawnName = await page.locator(`[data-column-head="${held.key}"]`).innerText();
      record(renamed === `${colName} renamed` && drawnName.includes('renamed'), `column: renamed by double-click (${renamed})`);

      // The menu closes on a press elsewhere, as a menu does.
      await page.locator(`[data-column-menu="${held.key}"]`).click();
      const menuOpen = await page.getByRole('menu').count();
      await page.getByTestId('board-title').click();
      record(menuOpen === 1 && (await page.getByRole('menu').count()) === 0, 'column: its menu closes on a click elsewhere');

      const before = await heads();
      await page.locator(`[data-column-menu="${held.key}"]`).click();
      await page.getByRole('menuitem', { name: 'Move left' }).click();
      await page.waitForTimeout(1200);
      const after = await heads();
      record(after.indexOf(held.key) === before.indexOf(held.key) - 1, `column: moved one to the left (${before.indexOf(held.key)} -> ${after.indexOf(held.key)})`);

      page.once('dialog', (dialog) => void dialog.accept());
      await page.locator(`[data-column-menu="${held.key}"]`).click();
      await page.getByTestId('column-remove').click();
      await page.waitForTimeout(1200);
      held = (await statusKeys()).find((one) => one.key === held.key);
      record(held === undefined && !(await heads()).includes(colName), 'column: removed, the status is gone');
    }

    // Add issue: create a new issue in a column (filtered board warns it does not match query).
    const addTarget = statuses.find((one) => one !== target);
    const addedTitle = `Added in col ${marker}`;
    await page.locator(`[data-column-add-issue="${addTarget}"]`).click();
    await page.getByTestId('column-add-issue-title').fill(addedTitle);
    await page.getByTestId('column-add-issue-submit').click();
    const notice = page.getByTestId('board-notice');
    const warned = await notice.waitFor({ timeout: 10_000 }).then(() => true, () => false);
    const addedRow = (await graphql(
      'query($w: ID!, $q: String!) { workspaceIssues(workspaceId: $w, search: $q, size: 5) { content { id number status } } }',
      { w: WORKSPACE, q: addedTitle },
    )).workspaceIssues.content[0] ?? null;
    if (addedRow !== null) createdExtra.push(addedRow.id);
    record(addedRow !== null && addedRow.status === addTarget, `add: new issue filed in ${addTarget} (${addedRow?.status})`);
    record(warned && addedRow !== null && (await notice.innerText()).includes(`#${addedRow.number}`), 'add: filtered board warns when new issue does not match its query');

    // Add issue (Existing): pick an existing issue by #number and move it into another column.
    if (addedRow !== null) {
      const moveTarget = statuses.find((one) => one !== addTarget);
      await page.locator(`[data-column-add-issue="${moveTarget}"]`).click();
      await page.getByTestId('column-add-issue-mode-existing').click();
      await page.getByTestId('column-add-issue-search').fill(`#${addedRow.number}`);
      const pick = page.locator(`[data-column-add-issue-pick="${addedRow.number}"]`);
      const foundExisting = await pick.waitFor({ timeout: 10_000 }).then(() => true, () => false);
      if (foundExisting) {
        await pick.click();
        await page.waitForTimeout(1200);
      }
      record(foundExisting && (await statusOf(addedRow.number)) === moveTarget, `add: existing issue moved into ${moveTarget} (${await statusOf(addedRow.number)})`);
    }

    // The issue list has the same menu.
    await page.goto(`${BASE}/workspace/${WORKSPACE}/issues`, { waitUntil: 'domcontentloaded' });
    const listNav = page.getByTestId('issues-nav');
    const onList = await listNav.waitFor({ timeout: 15_000 }).then(() => true, () => false);
    // Back to the board through the menu, watching the menu every animation frame.
    if (onList) {
      // The list itself arrived by a fresh load, which does slide in; let that settle first.
      await listNav.locator(`[data-issues-nav-board="${createIssueBoard.id}"]`).waitFor({ timeout: 10_000 });
      await page.waitForTimeout(800);
      await page.evaluate(() => {
        const seen = [];
        window.__navSeen = seen;
        const look = () => {
          const first = document.querySelector('[data-testid="issues-nav-issues"]')?.getBoundingClientRect();
          const add = document.querySelector('[data-testid="board-new"]')?.getBoundingClientRect();
          seen.push(first && add ? `${Math.round(first.x)},${Math.round(first.y)},${Math.round(add.y)}` : 'gone');
          if (seen.length < 60) requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      await listNav.locator(`[data-issues-nav-board="${createIssueBoard.id}"]`).click();
      await page.waitForTimeout(1500);
      const seen = await page.evaluate(() => window.__navSeen);
      const places = [...new Set(seen)];
      record(places.length === 1 && places[0] !== 'gone', `still: the menu stays put while the board opens (${places.slice(0, 4).join(' · ')})`);
      await page.getByTestId('issues-nav-issues').click();
      await page.waitForTimeout(500);
    }
    if (onList) await listNav.locator(`[data-issues-nav-board="${createIssueBoard.id}"]`).waitFor({ timeout: 10_000 }).catch(() => undefined);
    const marked = onList ? await listNav.locator('[aria-current="page"]').allInnerTexts() : [];
    if (!onList || marked[0] !== 'All issues') console.log('menu on the list:', onList, marked);
    record(onList && marked[0] === 'All issues' && (await listNav.locator(`[data-issues-nav-board="${createIssueBoard.id}"]`).count()) === 1, 'menu: the issue list has it too, All issues marked and the board below');
    // All issues first, then a line, then the boards.
    const order = onList ? await listNav.evaluate((nav) => [...nav.children].map((el) => el.getAttribute('data-testid') ?? el.tagName.toLowerCase())) : [];
    record(order[0] === 'issues-nav-issues' && order[1] === 'issues-nav-divider', `menu: All issues first, a line under it, then Boards (${order.slice(0, 3).join(', ')})`);
  }
} finally {
  // A column the check added and did not get to remove.
  const left = (await graphql('query($w: ID!) { issueStatuses(workspaceId: $w) { id label } }', { w: WORKSPACE }).catch(() => ({ issueStatuses: [] }))).issueStatuses.filter((one) => one.label.startsWith('Zz col '));
  for (const one of left) await graphql('mutation($id: ID!) { removeIssueStatus(id: $id) }', { id: one.id }).catch(() => undefined);
  await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id: createIssueBoard.id }).catch(() => undefined);
  for (const id of createdExtra) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id }).catch(() => undefined);
  await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id: createIssue.id }).catch(() => undefined);
}

await finish(browser);
