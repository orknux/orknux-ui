/**
 * Projects: what a workspace's issues and boards belong to.
 *
 *   menu     - the tracker's menu starts with All issues, then PROJECTS with a
 *              flat list (key and name) and + New project; there is no BOARDS
 *   create   - + New project opens a form; a project is made with a name and a
 *              key, and opens on its page with the tabs Issues, Board,
 *              Automation and Settings
 *   filing   - an issue is filed in the project chosen, and the key is drawn
 *              beside its number (ORK #n)
 *   filter   - All issues filters by project; a project's Issues tab holds only
 *              its own issues
 *   move     - the issue page changes the project and the number stays
 *   board    - a board belongs to its project and shows only its issues; the
 *              old board address goes on to the board in its project
 *   settings - a project is renamed and archived there; one that holds issues
 *              cannot be deleted
 *   find     - Quick actions finds a project by its name and its key
 *
 * Projects, issues and a board are made for the check and removed at the end
 * (a project that still holds an issue is archived: it cannot be deleted).
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const marker = `Zz${Date.now().toString(36).replace(/[0-9]/g, (d) => 'abcdefghij'[Number(d)]).toUpperCase().slice(-5)}`;
const KEY_ONE = `Q${marker.slice(2, 5)}`;
const KEY_TWO = `Q${marker.slice(5, 8).padEnd(3, 'X')}`;
const made = { projects: [], issues: [], boards: [] };
const base = `${BASE}/workspace/${WORKSPACE}/issues`;

const PROJECT = 'id key name archived issues boards';
async function project(input) {
  const { createIssueProject } = await graphql(
    `mutation($w: ID!, $i: IssueProjectInput!) { createIssueProject(workspaceId: $w, input: $i) { ${PROJECT} } }`,
    { w: WORKSPACE, i: input },
  );
  made.projects.push(createIssueProject.id);
  return createIssueProject;
}
async function issue(title, projectId) {
  const { createIssue } = await graphql(
    'mutation($w: ID!, $t: String!, $p: ID) { createIssue(input: { workspaceId: $w, title: $t, projectId: $p }) { id number project { id key } } }',
    { w: WORKSPACE, t: title, p: projectId ?? null },
  );
  made.issues.push(createIssue.id);
  return createIssue;
}

try {
  const other = await project({ name: `${marker} two`, key: KEY_TWO });

  // ---- menu -------------------------------------------------------------
  // A board of the second project, so the menu has one to list under Projects.
  const menuBoard = (await graphql(
    'mutation($w: ID!, $n: String!, $q: String!, $p: ID) { createIssueBoard(workspaceId: $w, name: $n, query: $q, projectId: $p) { id } }',
    { w: WORKSPACE, n: `${marker} listed board`, q: '', p: other.id },
  )).createIssueBoard;
  made.boards.push(menuBoard.id);
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const nav = page.getByTestId('issues-nav');
  await nav.waitFor({ timeout: 20_000 });
  await nav.locator(`[data-issues-nav-project="${other.id}"]`).waitFor({ timeout: 10_000 });
  const first = (await nav.locator('a').first().innerText()).trim();
  record(first === 'All issues', `menu: the first item is All issues (${JSON.stringify(first)})`);
  const navText = await nav.innerText();
  // Boards are listed too, below the projects (alice #666: "I wanted boards to be listed below projects").
  const projectsAt = navText.search(/PROJECTS/i);
  const boardsAt = navText.search(/BOARDS/i);
  // The board made above is there, so the section is required, not merely allowed.
  record(projectsAt >= 0 && boardsAt > projectsAt, `menu: a PROJECTS heading, and the BOARDS section below it (${projectsAt}, ${boardsAt})`);
  const row = nav.locator(`[data-issues-nav-project="${other.id}"]`);
  const rowText = (await row.innerText()).replace(/\s+/g, ' ').trim();
  record(rowText.includes(KEY_TWO) && rowText.includes(`${marker} two`), `menu: a project is listed by key and name (${rowText})`);
  record((await nav.getByTestId('project-new').innerText()).includes('New project'), 'menu: + New project ends the list');
  // #512 / #71: they are links in the menu, not filled buttons - drawn on nothing, as alice asked.
  for (const which of ['project-new', 'issues-nav-board-new']) {
    const paint = await nav.getByTestId(which).evaluate((one) => {
      const drawn = getComputedStyle(one);
      return { colour: drawn.backgroundColor, image: drawn.backgroundImage };
    });
    record(/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(paint.colour) && paint.image === 'none', `menu: ${which} stays unpainted (${JSON.stringify(paint)})`);
  }
  record((await nav.locator('[data-testid="board-new"]').count()) === 0, 'menu: no + New board in the menu');

  // ---- create -----------------------------------------------------------
  await nav.getByTestId('project-new').click();
  await page.getByTestId('project-form').waitFor({ timeout: 10_000 });
  await page.getByTestId('project-name').fill(`${marker} one`);
  await page.getByTestId('project-key').fill(KEY_ONE.toLowerCase());
  record((await page.getByTestId('project-key').inputValue()) === KEY_ONE, 'create: the key is typed as capital letters');
  await page.getByTestId('project-save').click();
  await page.getByTestId('project-page').waitFor({ timeout: 15_000 });
  const one = (await graphql('query($w: ID!) { issueProjects(workspaceId: $w) { id key name } }', { w: WORKSPACE })).issueProjects.find((p) => p.key === KEY_ONE);
  if (one !== undefined) made.projects.push(one.id);
  record(one !== undefined && page.url().includes(`/issues/projects/${one.id}`), 'create: the form made the project and opened its page');
  record((await page.getByTestId('project-title').innerText()).includes(KEY_ONE), 'create: the page says the key and name');
  const tabs = await page.locator('[data-project-tab]').evaluateAll((all) => all.map((one) => one.getAttribute('data-project-tab')));
  // Boards are opened from the menu, as boards (alice #974): a project's tabs are its own.
  record(tabs.join(',') === 'issues,automation,settings', `create: the tabs are Issues, Automation, Settings (${tabs.join(',')})`);
  await nav.locator(`[data-issues-nav-project="${one.id}"]`).waitFor({ timeout: 10_000 }).catch(() => undefined);
  record((await nav.locator(`[data-issues-nav-project="${one.id}"][aria-current="page"]`).count()) === 1, 'create: the new project is listed in the menu and marked');

  // ---- filing, the key beside the number ---------------------------------
  await page.getByTestId('issue-new').click().catch(() => undefined);
  const onNew = await page.waitForURL(/issues\/new/, { timeout: 5_000 }).then(() => true, () => false);
  if (!onNew) {
    await page.locator('[data-project-tab="issues"]').click();
    await page.getByTestId('issue-new').click();
    await page.waitForURL(/issues\/new/, { timeout: 10_000 });
  }
  const select = page.getByTestId('issue-project');
  await select.waitFor({ timeout: 10_000 });
  record((await select.getAttribute('data-value')) === one.id, 'filing: New issue from a project opens on that project');
  await select.click();
  await page.getByRole('option', { name: new RegExp(KEY_TWO) }).click();
  await page.getByLabel('Title').fill(`In two ${marker}`);
  await page.getByRole('button', { name: /^(Create|File|Save)/ }).first().click();
  await page.waitForURL(/issues\/\d+$/, { timeout: 15_000 });
  const filed = (await graphql(
    'query($w: ID!, $q: String!) { workspaceIssues(workspaceId: $w, search: $q, size: 5) { content { id number project { key } } } }',
    { w: WORKSPACE, q: `In two ${marker}` },
  )).workspaceIssues.content[0];
  if (filed !== undefined) made.issues.push(filed.id);
  record(filed?.project?.key === KEY_TWO, `filing: the issue was filed in the project chosen (${filed?.project?.key})`);
  const numberText = (await page.getByTestId('issue-number').innerText()).replace(/\s+/g, ' ').trim();
  record(numberText === `${KEY_TWO} #${filed?.number}`, `filing: the key is drawn beside the number (${numberText})`);

  // ---- filter -----------------------------------------------------------
  const inOne = await issue(`In one ${marker}`, one.id);
  await page.goto(`${base}?status=all&q=${marker}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-issue-project-key]').first().waitFor({ timeout: 15_000 });
  const shown = await page.locator('[data-issue-project-key]').allInnerTexts();
  record(shown.includes(KEY_ONE) && shown.includes(KEY_TWO), `filter: All issues spans the projects, each row with its key (${shown.join(',')})`);
  await page.getByTestId('issue-project-filter').click();
  await page.getByRole('option', { name: new RegExp(KEY_ONE) }).click();
  await page.waitForTimeout(1200);
  const narrowed = await page.locator('[data-issue-project-key]').allInnerTexts();
  record(narrowed.length === 1 && narrowed[0] === KEY_ONE && page.url().includes('project='), `filter: choosing a project narrows the list (${narrowed.join(',')})`);
  await page.goto(`${base}/projects/${one.id}?status=all`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-issue-project-key]').first().waitFor({ timeout: 15_000 });
  const tab = await page.locator('[data-issue-project-key]').allInnerTexts();
  record(tab.length >= 1 && tab.every((k) => k === KEY_ONE), `filter: a project's Issues tab holds only its issues (${tab.join(',')})`);
  record((await page.locator(`text=In two ${marker}`).count()) === 0, "filter: the other project's issue is not there");

  // ---- move: the number stays -------------------------------------------
  await page.goto(`${base}/${inOne.number}`, { waitUntil: 'domcontentloaded' });
  const picker = page.getByTestId('issue-project');
  await picker.waitFor({ timeout: 15_000 });
  await picker.click();
  await page.getByRole('option', { name: new RegExp(KEY_TWO) }).click();
  await page.waitForTimeout(1500);
  const moved = (await graphql('query($w: ID!, $n: Int!) { workspaceIssue(workspaceId: $w, number: $n) { number project { key } } }', { w: WORKSPACE, n: inOne.number })).workspaceIssue;
  record(moved.project.key === KEY_TWO && moved.number === inOne.number, `move: the issue page changes the project and the number stays (${moved.project.key} #${moved.number})`);
  const movedText = (await page.getByTestId('issue-number').innerText()).replace(/\s+/g, ' ').trim();
  record(movedText === `${KEY_TWO} #${inOne.number}`, `move: and the page says so (${movedText})`);

  // ---- board ------------------------------------------------------------
  const onlyOne = await issue(`Board card ${marker}`, one.id);
  const { createIssueBoard } = await graphql(
    'mutation($w: ID!, $n: String!, $q: String!, $p: ID) { createIssueBoard(workspaceId: $w, name: $n, query: $q, projectId: $p) { id projectId } }',
    { w: WORKSPACE, n: `${marker} board`, q: '', p: one.id },
  );
  made.boards.push(createIssueBoard.id);
  await page.goto(`${base}/boards?board=${createIssueBoard.id}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('board-columns').waitFor({ timeout: 20_000 });
  // The board's own address draws the board alone (alice #913), and it is still the board of its project.
  record(page.url().includes('/issues/boards?board=') && (await page.getByTestId('project-header').count()) === 0, `board: its address draws the board alone (${page.url().replace(BASE, '')})`);
  const cards = await page.locator('[data-board-card]').evaluateAll((all) => all.map((c) => c.getAttribute('data-board-card')));
  record(cards.includes(String(onlyOne.number)) && !cards.includes(String(filed?.number)) && !cards.includes(String(inOne.number)), `board: it shows its project's issues only (${cards.join(',')})`);
  const listed = await page.locator('[data-board-tab]').evaluateAll((all) => all.map((t) => t.getAttribute('data-board-tab')));
  record(listed.includes(createIssueBoard.id), "board: the board's row lists its project's boards");
  await page.getByTestId('board-new').click();
  await page.getByTestId('board-editor').waitFor({ timeout: 10_000 });
  record((await page.getByTestId('board-editor').innerText()).includes('Project') === false, 'board: made from inside a project it asks for nothing extra');
  await page.locator('#board-name').fill(`${marker} second board`);
  await page.getByTestId('board-save').click();
  await page.getByTestId('board-columns').waitFor({ timeout: 15_000 });
  const second = (await graphql('query($w: ID!, $p: ID) { issueBoards(workspaceId: $w, projectId: $p) { id name projectId } }', { w: WORKSPACE, p: one.id })).issueBoards.find((b) => b.name === `${marker} second board`);
  if (second !== undefined) made.boards.push(second.id);
  record(second !== undefined && second.projectId === one.id, "board: + New board beside a project's board makes the board in that project");
  const shownThere = await page.locator('[data-board-card]').evaluateAll((all) => all.map((c) => c.getAttribute('data-board-card')));
  record(shownThere.includes(String(onlyOne.number)) && !shownThere.includes(String(filed?.number)) && !shownThere.includes(String(inOne.number)), `board: and shows that project's issues (${shownThere.join(',')})`);

  // ---- settings ---------------------------------------------------------
  await page.goto(`${base}/projects/${one.id}?tab=settings`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('project-form').waitFor({ timeout: 15_000 });
  record((await page.getByTestId('project-delete').count()) === 0, 'settings: a project that holds issues is not offered for deletion');
  await page.getByTestId('project-name').fill(`${marker} renamed`);
  await page.getByTestId('project-save').click();
  let renamed = null;
  for (let waited = 0; waited < 10_000; waited += 500) {
    await page.waitForTimeout(500);
    renamed = (await graphql('query($id: ID!) { issueProject(id: $id) { name key } }', { id: one.id })).issueProject;
    if (renamed.name === `${marker} renamed`) break;
  }
  record(renamed.name === `${marker} renamed` && renamed.key === KEY_ONE, `settings: renamed, and the key is as it was (${renamed.name} / ${renamed.key})`);
  await nav.locator(`[data-issues-nav-project="${one.id}"]`).filter({ hasText: `${marker} renamed` }).waitFor({ timeout: 10_000 }).then(
    () => record(true, 'settings: the menu shows the new name'),
    () => record(false, 'settings: the menu shows the new name'),
  );
  await page.getByTestId('project-archive').click();
  await page.waitForTimeout(1200);
  const archived = (await graphql('query($id: ID!) { issueProject(id: $id) { archived } }', { id: one.id })).issueProject;
  record(archived.archived === true, 'settings: archived');
  record((await nav.locator(`[data-issues-nav-project="${one.id}"]`).count()) === 0, 'settings: an archived project leaves the menu');
  await page.getByTestId('project-archive').click();
  await page.waitForTimeout(1000);

  // ---- find -------------------------------------------------------------
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('issues-nav').waitFor({ timeout: 15_000 });
  await page.keyboard.press('Control+q');
  const box = page.getByLabel('Quick actions', { exact: true });
  await box.waitFor({ timeout: 10_000 });
  await box.fill(KEY_TWO);
  await page.waitForTimeout(1200);
  const offered = (await page.locator('[role="listbox"]').last().innerText().catch(() => '')) || '';
  record(offered.includes(`${marker} two`) && /Project/.test(offered), `find: Ctrl+Q finds the project by its key (${JSON.stringify(offered.slice(0, 80))})`);
} finally {
  for (const id of made.boards) await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id }).catch(() => undefined);
  for (const id of made.issues) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id }).catch(() => undefined);
  for (const id of made.projects) {
    const gone = await graphql('mutation($id: ID!) { deleteIssueProject(id: $id) }', { id }).catch(() => null);
    if (gone === null) await graphql('mutation($id: ID!) { archiveIssueProject(id: $id, archived: true) { id } }', { id }).catch(() => undefined);
  }
}

await finish(browser);
