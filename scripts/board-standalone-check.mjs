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

  // ---- + New board from the menu: the way to a board now that projects have no Board tab (alice #974) ----
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues`, { waitUntil: 'domcontentloaded' });
  const add = page.getByTestId('issues-nav-board-new');
  await add.waitFor({ timeout: 15_000 }).catch(() => undefined);
  record((await add.count()) === 1, 'the menu has + New board under Boards');
  await add.click().catch(() => undefined);
  const editorOpen = await page.getByTestId('board-editor').waitFor({ timeout: 15_000 }).then(() => true, () => false);
  record(editorOpen, 'it opens a new board to name');
  if (editorOpen) {
    await page.locator('#board-name').fill(`${marker} from the menu`);
    await page.getByTestId('board-save').click();
    await page.getByTestId('board-columns').waitFor({ timeout: 15_000 }).catch(() => undefined);
    const fresh = (await graphql('query($w: ID!) { issueBoards(workspaceId: $w) { id name } }', { w: WORKSPACE })).issueBoards.find((one) => one.name === `${marker} from the menu`);
    if (fresh !== undefined) made.boards.push(fresh.id);
    record(fresh !== undefined && (await page.locator(`[data-issues-nav-board="${fresh.id}"]`).count()) === 1, 'saved, it is listed under Boards at once');
  }
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  for (const id of made.boards) await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id }).catch(() => undefined);
  for (const id of made.issues) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id }).catch(() => undefined);
  await finish(browser);
}
