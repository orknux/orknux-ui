/**
 * A board picked from the Issues menu opens as the board alone (alice #913): no project heading and no
 * Issues / Board / Automation / Settings tabs over it - those are the project's, opened from the project. And a
 * board imported on the page is listed under Boards in the menu at once, without a reload (alice #917).
 *
 * A board and an issue are made for the check and removed at the end, with the imported copy.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const marker = `zz-standalone-${Date.now()}`;
const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const made = { boards: [], issues: [] };

try {
  const project = (await graphql('query($w: ID!) { issueProjects(workspaceId: $w) { id } }', { w: WORKSPACE })).issueProjects[0];
  const issue = (await graphql('mutation($w: ID!, $t: String!, $l: [String!]) { createIssue(input: { workspaceId: $w, title: $t, labels: $l }) { id number } }', { w: WORKSPACE, t: `Standalone ${marker}`, l: [marker] })).createIssue;
  made.issues.push(issue.id);
  const board = (await graphql(
    'mutation($w: ID!, $n: String!, $q: String!, $p: ID) { createIssueBoard(workspaceId: $w, name: $n, query: $q, projectId: $p) { id } }',
    { w: WORKSPACE, n: marker, q: `labels = ${marker}`, p: project.id },
  )).createIssueBoard;
  made.boards.push(board.id);

  // ---- from the menu ------------------------------------------------------
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues`, { waitUntil: 'domcontentloaded' });
  const link = page.locator(`[data-issues-nav-board="${board.id}"]`);
  await link.waitFor({ timeout: 20_000 });
  await link.click();
  await page.locator(`[data-board-card="${issue.number}"]`).waitFor({ timeout: 20_000 }).catch(() => undefined);
  const url = new URL(page.url());
  record(url.pathname.endsWith('/issues/boards') && url.searchParams.get('board') === board.id, `the menu opens the board at its own address (${url.pathname}${url.search})`);
  const tabs = await page.getByRole('tab').allInnerTexts().catch(() => []);
  const projectTabs = tabs.filter((one) => /^(Issues|Automation|Settings)$/.test(one.trim()));
  record(projectTabs.length === 0, `with no project tabs over it (${JSON.stringify(tabs)})`);
  const columns = await page.getByTestId('board-columns').boundingBox();
  record((await page.locator(`[data-board-card="${issue.number}"]`).isVisible()) && columns !== null && columns.width > 300, `and the board itself, drawn at its width with its card on it (${Math.round(columns?.width ?? 0)}px wide)`);
  record((await link.getAttribute('aria-current')) === 'page', 'the menu marks the board as open');
  await page.screenshot({ path: shot('board-standalone.png') });

  // ---- an import is listed at once ----------------------------------------
  const definition = (await graphql('query($id: ID!) { issueBoardDefinition(id: $id) }', { id: board.id })).issueBoardDefinition;
  const file = path.join(os.tmpdir(), `${marker}.json`);
  fs.writeFileSync(file, definition);
  const before = await page.locator('[data-issues-nav-board]').count();
  await page.getByTestId('board-import-input').setInputFiles(file);
  await page.waitForFunction((n) => document.querySelectorAll('[data-issues-nav-board]').length > n, before, { timeout: 10_000 }).catch(() => undefined);
  const boards = (await graphql('query($w: ID!) { issueBoards(workspaceId: $w) { id name } }', { w: WORKSPACE })).issueBoards;
  const copy = boards.find((one) => one.id !== board.id && one.name.startsWith(marker));
  if (copy !== undefined) made.boards.push(copy.id);
  record(copy !== undefined && (await page.locator(`[data-issues-nav-board="${copy.id}"]`).count()) === 1, `the imported board is listed under Boards without a reload (${before} -> ${await page.locator('[data-issues-nav-board]').count()})`);
  const after = new URL(page.url());
  record(copy !== undefined && after.pathname.endsWith('/issues/boards') && after.searchParams.get('board') === copy.id, `and opens on its own (${after.pathname}${after.search})`);

  // ---- + New board from the menu: a window over the page, the board still there behind it (alice #974, #1283) ----
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${board.id}`, { waitUntil: 'domcontentloaded' });
  const card = page.locator(`[data-board-card="${issue.number}"]`);
  await card.waitFor({ timeout: 20_000 });
  const add = page.getByTestId('issues-nav-board-new');
  const windowed = page.locator('dialog[open][data-testid="board-editor"]');
  record((await add.count()) === 1, 'the menu has + New board under Boards');
  await add.click();
  record(await windowed.waitFor({ timeout: 15_000 }).then(() => true, () => false), 'it opens a window to make one in');
  record(await card.isVisible() && new URL(page.url()).searchParams.get('board') === board.id, 'and the board that was open stays open behind it');
  // What the query completes with is drawn over the window, not under it.
  await windowed.locator('.view-lines').first().click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('sta');
  const offered = page.locator('.suggest-widget.visible .monaco-list-row').first();
  await offered.waitFor({ timeout: 8_000 }).catch(() => undefined);
  const over = await offered.evaluate((row) => { const box = row.getBoundingClientRect(); return row.contains(document.elementFromPoint(box.left + 20, box.top + box.height / 2)); }).catch(() => false);
  record(over, 'the query suggests as it is typed, over the window');
  await page.screenshot({ path: shot('board-new-window.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  record((await windowed.count()) === 1, 'Escape puts the suggestions away and leaves the window');
  await windowed.getByRole('button', { name: 'Cancel' }).click();
  record((await windowed.count()) === 0 && await card.isVisible(), 'Cancel is back on the board');
  for (const [from, press] of [['the menu', add], ['the board page', page.getByTestId('board-new')]]) {
    const name = `${marker} from ${from}`;
    await press.click();
    await windowed.waitFor({ timeout: 15_000 });
    record(await page.getByTestId('board-save').isDisabled(), `from ${from}: a board needs a name`);
    await page.locator('#board-name').fill(name);
    await page.locator('#board-name').press('Enter');
    await windowed.waitFor({ state: 'detached', timeout: 15_000 }).catch(() => undefined);
    const fresh = (await graphql('query($w: ID!) { issueBoards(workspaceId: $w) { id name } }', { w: WORKSPACE })).issueBoards.find((one) => one.name === name);
    if (fresh !== undefined) made.boards.push(fresh.id);
    await page.locator(`[data-issues-nav-board="${fresh?.id}"][aria-current="page"]`).waitFor({ timeout: 15_000 }).catch(() => undefined);
    record(fresh !== undefined && new URL(page.url()).searchParams.get('board') === fresh.id && (await page.locator(`[data-issues-nav-board="${fresh.id}"]`).count()) === 1
      && await page.locator(`[data-board-tab="${fresh.id}"][aria-selected="true"]`).waitFor({ timeout: 10_000 }).then(() => true, () => false), `from ${from}: saved, it is listed under Boards at once and open`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('board-new').click();
  await windowed.waitFor({ timeout: 15_000 });
  const place = await windowed.boundingBox();
  record(place !== null && place.x >= 0 && place.x + place.width <= 390, `and it fits a phone (${JSON.stringify(place)})`);
  await page.screenshot({ path: shot('board-new-window-phone.png') });
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  for (const id of made.boards) await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id }).catch(() => undefined);
  for (const id of made.issues) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id }).catch(() => undefined);
  await finish(browser);
}
