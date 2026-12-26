/**
 * Sprints (issue #100): a project's issues listed under the sprint they are in.
 *
 *   list     - active sprints, planned ones, then the Backlog, each holding its own issues; a closed
 *              issue is not listed by default and is counted
 *   make     - New sprint makes one, planned; Start sprint makes it active
 *   drag     - an issue dragged from the Backlog onto a sprint is in it, and back again
 *   fold     - a folded section stays folded after a reload
 *   add      - Add issue under a sprint opens the form on that sprint
 *   settings - New issues go to a sprint, and an issue filed without one lands there
 *   issue    - the issue page's Sprint field moves it, and the history says so
 *   close    - closing asks what happens to the unfinished; moved ones are in the next sprint, and new
 *              issues follow them; closed sprints are a click away and can be reopened
 *   phone    - at 390 px nothing is wider than the page
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const letters = Date.now().toString(36).replace(/[0-9]/g, (d) => 'abcdefghij'[Number(d)]).toUpperCase().slice(-6);
const issues = [];
let projectId;

const file = async (title, more = {}) => {
  const { createIssue } = await graphql('mutation ($i: IssueInput!) { createIssue(input: $i) { id number sprint { name } } }', {
    i: { workspaceId: WORKSPACE, projectId, title, ...more },
  });
  issues.push(createIssue.id);
  return createIssue;
};
const sprintOf = async (number) =>
  (await graphql('query ($w: ID!, $n: Int!) { workspaceIssue(workspaceId: $w, number: $n) { sprint { name } } }', { w: WORKSPACE, n: number })).workspaceIssue.sprint?.name ?? null;
const section = (name) => page.locator(`section[aria-label="${name}"]`);
const has = (name, issue) => section(name).locator(`[data-sprint-issue="${issue.number}"]`);
const shown = (locator) => locator.waitFor({ timeout: 10_000 }).then(() => true, () => false);
const gone = (locator) => locator.waitFor({ state: 'detached', timeout: 10_000 }).then(() => true, () => false);

try {
  projectId = (await graphql('mutation ($w: ID!, $i: IssueProjectInput!) { createIssueProject(workspaceId: $w, input: $i) { id } }', {
    w: WORKSPACE, i: { name: `Sprints ${letters}`, key: `S${letters}` },
  })).createIssueProject.id;
  const one = await file('Loose one');
  const two = await file('Loose two');
  const address = `${BASE}/workspace/${WORKSPACE}/issues/projects/${projectId}`;

  await page.goto(address, { waitUntil: 'domcontentloaded' });
  record((await shown(has('Backlog', one))) && (await shown(has('Backlog', two))), 'list: with no sprint, every issue is in the Backlog');

  // ---- make and start
  await page.getByTestId('sprint-new').click();
  await page.getByTestId('sprint-name').fill('Now');
  await page.getByTestId('sprint-goal').fill('Ship it');
  await page.locator('#sprint-starts').fill('2026-12-22');
  await page.locator('#sprint-ends').fill('2027-01-02');
  await page.screenshot({ path: shot('issue-sprints-new.png') });
  await page.getByTestId('sprint-save').click();
  await shown(section('Now'));
  record((await section('Now').getAttribute('data-sprint-state')) === 'PLANNED', 'make: a new sprint is planned');
  const head = (await section('Now').locator('header').innerText()).replace(/\s+/g, ' ');
  record(/22 Dec – 2 Jan/.test(head) && (await section('Now').innerText()).includes('Ship it'), `make: its dates and goal are shown (${head})`);
  await section('Now').getByTestId('sprint-start').click();
  record(await shown(page.locator('section[aria-label="Now"][data-sprint-state="ACTIVE"]')), 'make: Start sprint makes it active');
  const next = (await graphql('mutation ($p: ID!) { createIssueSprint(projectId: $p, input: { name: "Next" }) { id } }', { p: projectId })).createIssueSprint;

  // ---- drag
  await has('Backlog', one).dragTo(section('Now').locator('header'));
  record((await shown(has('Now', one))) && (await gone(has('Backlog', one))), 'drag: an issue dragged onto a sprint is listed there and no longer in the Backlog');
  record((await sprintOf(one.number)) === 'Now', 'drag: and the server says so');
  await has('Now', one).dragTo(section('Backlog').locator('header'));
  record(await shown(has('Backlog', one)), 'drag: and back into the Backlog');
  await has('Backlog', one).dragTo(section('Now').locator('header'));
  await shown(has('Now', one));

  // ---- order and counts
  const now = (await graphql('query ($p: ID!) { issueSprints(projectId: $p) { id name } }', { p: projectId })).issueSprints.find((s) => s.name === 'Now');
  const done = await file('Finished', { sprintId: now.id, status: 'CLOSED' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await shown(has('Now', one));
  await shown(section('Next'));
  const order = await page.locator('[data-testid="project-sprints"] > section').evaluateAll((all) => all.map((s) => s.getAttribute('aria-label')));
  record(order.join(',') === 'Now,Next,Backlog', `list: active, planned, Backlog (${order.join(',')})`);
  record((await has('Now', done).count()) === 0, 'list: a closed issue is not listed until asked for');
  const count = await section('Now').getByTestId('sprint-count').innerText();
  record(count === '1 of 2 closed', `list: but it is counted (${count})`);
  await page.screenshot({ path: shot('issue-sprints-list.png') });
  await page.locator('button', { hasText: /^All$/ }).click();
  record(await shown(has('Now', done)), 'list: All shows the closed one under its sprint too');
  await page.locator('button', { hasText: /^Not closed$/ }).click();

  // ---- fold
  await section('Next').getByTestId('sprint-fold').click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await shown(section('Next'));
  record((await section('Next').getByTestId('sprint-fold').getAttribute('aria-expanded')) === 'false', 'fold: a folded sprint is still folded after a reload');
  await section('Next').getByTestId('sprint-fold').click();

  // ---- add
  await section('Next').getByTestId('sprint-add-issue').click();
  await page.waitForURL(/issues\/new/, { timeout: 10_000 });
  await shown(page.locator('[data-testid="issue-sprint"]'));
  await page.waitForTimeout(500);
  record((await page.getByTestId('issue-sprint').getAttribute('data-value')) === next.id, 'add: Add issue under a sprint opens the form on it');

  // ---- settings
  await page.goto(`${address}?tab=settings`, { waitUntil: 'domcontentloaded' });
  await shown(page.getByTestId('project-lands-pick'));
  record(await page.getByTestId('project-lands-backlog').isChecked(), 'settings: new issues go to the Backlog until somebody says otherwise');
  await page.getByTestId('project-lands-sprint').check();
  await page.screenshot({ path: shot('issue-sprints-settings.png') });
  await page.getByTestId('project-save').click();
  await shown(page.getByText('Saved.'));
  const landed = await file('Landed');
  record(landed.sprint?.name === 'Now', `settings: an issue filed without a sprint lands where they say (${landed.sprint?.name})`);

  // ---- issue page
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${two.number}`, { waitUntil: 'domcontentloaded' });
  await shown(page.getByTestId('issue-sprint'));
  await page.getByTestId('issue-sprint').click();
  await page.getByRole('option', { name: 'Now', exact: true }).click();
  record(await shown(page.getByText(/moved this from\s+Backlog\s+to\s+Now/).first()), 'issue: the Sprint field moves it, and the timeline says so');
  record((await sprintOf(two.number)) === 'Now', 'issue: and the server has it');
  await page.screenshot({ path: shot('issue-sprints-issue.png') });

  // ---- close
  await page.goto(address, { waitUntil: 'domcontentloaded' });
  await section('Now').getByTestId('sprint-close').click();
  await shown(page.getByTestId('sprint-close-dialog'));
  record(await page.locator('[data-unfinished="MOVE"]').isChecked(), 'close: moving them to the next sprint is offered first');
  await page.screenshot({ path: shot('issue-sprints-close.png') });
  await page.getByTestId('sprint-close-confirm').click();
  record((await shown(has('Next', one))) && (await shown(has('Next', two))) && (await gone(section('Now'))), 'close: the unfinished issues are in the next sprint, and the closed one is away');
  record((await file('Landed later')).sprint?.name === 'Next', 'close: new issues follow the unfinished ones');
  await page.getByTestId('sprints-show-closed').click();
  await shown(section('Now'));
  await section('Now').getByTestId('sprint-start').click();
  record(await shown(page.locator('section[aria-label="Now"][data-sprint-state="ACTIVE"]')), 'close: a closed sprint can be reopened');

  // ---- phone
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const wide = await page.evaluate(() => {
    const most = document.documentElement.clientWidth;
    return [...document.querySelectorAll('[data-testid="project-sprints"] *, [data-testid="sprint-new"], [data-testid="sprint-new"] ~ *')].filter((e) => e.getBoundingClientRect().right > most + 1).length;
  });
  record(wide === 0, `phone: nothing in the sprints or the page's buttons is wider than the page (${wide})`);
  await page.screenshot({ path: shot('issue-sprints-phone.png') });
} catch (cause) {
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  const left = projectId === undefined ? [] : (await graphql('query ($w: ID!, $p: [ID!]) { workspaceIssues(workspaceId: $w, projectIds: $p, size: 100) { content { id } } }', { w: WORKSPACE, p: [projectId] })).workspaceIssues.content;
  for (const one of left) await graphql('mutation ($id: ID!) { deleteIssue(id: $id) }', { id: one.id }).catch((e) => record(false, `cleanup: ${e.message}`));
  if (projectId !== undefined) await graphql('mutation ($id: ID!) { deleteIssueProject(id: $id) }', { id: projectId }).catch((e) => record(false, `cleanup: ${e.message}`));
  await finish(browser);
}
