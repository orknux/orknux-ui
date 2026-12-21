/**
 * A board exports as itself and imports back (#75): the board's Export menu offers "Board definition (.json)",
 * and "Import board" beside + New board makes a board from that file with the same query, in the project open.
 *
 * alice asked for the board itself, not its data: "How you can restore board afterwards via import if you don't
 * have this data?" A board and an issue are made for the check and removed at the end, with the imported copy.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const marker = `zz-roundtrip-${Date.now()}`;
const { browser, context, page, graphql } = await open({ viewport: { width: 1600, height: 1000 }, context: { acceptDownloads: true } });
const made = { boards: [], issues: [] };

try {
  const projects = (await graphql('query($w: ID!) { issueProjects(workspaceId: $w) { id key } }', { w: WORKSPACE })).issueProjects;
  const project = projects[0];
  const issue = (await graphql('mutation($w: ID!, $t: String!, $l: [String!]) { createIssue(input: { workspaceId: $w, title: $t, labels: $l }) { id number } }', { w: WORKSPACE, t: `Roundtrip ${marker}`, l: [marker] })).createIssue;
  made.issues.push(issue.id);
  const board = (await graphql(
    'mutation($w: ID!, $n: String!, $q: String!, $p: ID) { createIssueBoard(workspaceId: $w, name: $n, query: $q, projectId: $p) { id } }',
    { w: WORKSPACE, n: marker, q: `labels = ${marker}`, p: project.id },
  )).createIssueBoard;
  made.boards.push(board.id);

  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/projects/${project.id}?tab=board&board=${board.id}`, { waitUntil: 'domcontentloaded' });
  await page.locator(`[data-board-card="${issue.number}"]`).waitFor({ timeout: 25_000 });

  // ---- export -------------------------------------------------------------
  await page.getByRole('button', { name: /^Export/ }).first().click();
  const option = page.getByText('Board definition (.json)');
  record((await option.count()) >= 1, 'the Export menu offers the board definition as JSON');
  const download = page.waitForEvent('download', { timeout: 15_000 }).catch(() => null);
  await option.first().click().catch(() => undefined);
  const got = await download;
  const file = path.join(os.tmpdir(), `${marker}.json`);
  if (got !== null) await got.saveAs(file);
  const text = got !== null && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  let definition = null;
  try { definition = JSON.parse(text); } catch { definition = null; }
  record(definition !== null && JSON.stringify(definition).includes(`labels = ${marker}`) && JSON.stringify(definition).includes(marker), `it downloads a JSON file with the board's name and query (${text.slice(0, 160)})`);

  // ---- import -------------------------------------------------------------
  if (definition !== null) {
    await page.getByTestId('board-import-input').setInputFiles(file);
    await page.waitForTimeout(2500);
    const boards = (await graphql('query($w: ID!) { issueBoards(workspaceId: $w) { id name query projectId } }', { w: WORKSPACE })).issueBoards;
    const copies = boards.filter((one) => one.id !== board.id && one.name.startsWith(marker));
    copies.forEach((one) => made.boards.push(one.id));
    const copy = copies[0];
    record(copy !== undefined && copy.query === `labels = ${marker}` && String(copy.projectId) === String(project.id), `Import board makes the board again, its query and project kept (${JSON.stringify(copy)})`);
    record(copy !== undefined && new URL(page.url()).searchParams.get('board') === String(copy.id), `and opens it (${page.url().split('?')[1]})`);
    record(copy !== undefined && (await page.locator(`[data-board-card="${issue.number}"]`).count()) === 1, 'with the same issue on it');
    await page.screenshot({ path: shot('board-json-roundtrip.png') });
  }
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  for (const id of made.boards) await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id }).catch(() => undefined);
  for (const id of made.issues) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id }).catch(() => undefined);
  await finish(browser);
}
