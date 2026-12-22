/**
 * Assignees on a board's cards are drawn as who they are: an agent or a model as
 * its own face (the provider's mark), a person as initials on a colour of their
 * own. Every one used to be the same grey initials.
 *
 * And a person is that same colour off the board: in the issue list's assignee
 * column and as an issue's reporter, which stayed grey while the cards were
 * coloured. An issue assigned to the signed-in person is made for it, on a board
 * of its own, and removed at the end.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';
import { aBoard } from './suite/board.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const fixture = await aBoard(graphql, WORKSPACE);
await page.goto(`${BASE}/workspace/${WORKSPACE}/issues`, { waitUntil: 'domcontentloaded' });
await page.getByTestId('issues-nav').waitFor({ timeout: 20_000 });
// The menu is drawn before its boards arrive; read it then and there are none to look at.
await page.locator('[data-issues-nav-board]').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
const boards = await page.locator('[data-issues-nav-board]').evaluateAll((all) => all.map((a) => a.getAttribute('data-issues-nav-board')));
const seen = { agent: 0, person: 0, grey: [] };
for (const id of boards.slice(0, 6)) {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const faces = await page.locator('[data-board-card-assignee] > span:first-child').evaluateAll((all) => all.map((el) => ({
    agent: el.getAttribute('data-agent-avatar'),
    person: el.getAttribute('data-face') === 'person',
    background: getComputedStyle(el).backgroundColor,
    page: getComputedStyle(document.body).backgroundColor,
    text: el.textContent?.trim() ?? '',
  })));
  for (const face of faces) {
    if (face.agent !== null) seen.agent++;
    else if (face.person && face.background !== face.page && face.background !== 'rgba(0, 0, 0, 0)') seen.person++;
    else seen.grey.push(`${face.text} ${face.background}`);
  }
}
await fixture.remove();
console.log('faces:', JSON.stringify(seen).slice(0, 300));
record(seen.agent + seen.person > 0, `cards with assignees found (${seen.agent} agents, ${seen.person} people)`);
record(seen.grey.length === 0, `no assignee is drawn as plain grey initials (${seen.grey.slice(0, 3).join(' | ')})`);

// ---- the same person off the board -------------------------------------------
const marker = `zz-faces-${Date.now()}`;
let made = null;
let board = null;
try {
  const people = (await graphql('query($w: ID!) { issueAssignees(workspaceId: $w, search: "") { kind id name hint } }', { w: WORKSPACE })).issueAssignees;
  const me = people.find((one) => one.kind === 'USER' && one.hint === (process.env.ORKNUX_USER ?? 'alice')) ?? people.find((one) => one.kind === 'USER');
  record(me !== undefined, `a person to assign (${me?.hint})`);
  if (me !== undefined) {
    ({ createIssue: made } = await graphql(
      'mutation($w: ID!, $t: String!, $l: [String!], $id: ID) { createIssue(input: { workspaceId: $w, title: $t, labels: $l, assigneeKind: USER, assigneeId: $id }) { id number } }',
      { w: WORKSPACE, t: `Faces ${marker}`, l: [marker], id: me.id },
    ));
    ({ createIssueBoard: board } = await graphql(
      'mutation($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
      { w: WORKSPACE, n: marker, q: `labels = ${marker}` },
    ));
    const colour = (locator) => locator.evaluate((el) => ({ person: el.getAttribute('data-face') === 'person', background: getComputedStyle(el).backgroundColor }));
    await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${board.id}`, { waitUntil: 'domcontentloaded' });
    const onCard = page.locator(`[data-board-card="${made.number}"] [data-board-card-assignee] > span:first-child`);
    await onCard.waitFor({ timeout: 20_000 });
    const card = await colour(onCard);
    await page.goto(`${BASE}/workspace/${WORKSPACE}/issues?q=${encodeURIComponent(marker)}`, { waitUntil: 'domcontentloaded' });
    const inList = page.locator(`a[href$="/issues/${made.number}"] [data-face="person"]`);
    const listed = await inList.waitFor({ timeout: 20_000 }).then(() => true, () => false);
    const list = listed ? await colour(inList) : null;
    record(list !== null && list.background === card.background, `list: the assignee is the card's colour (${list?.background} on the list, ${card.background} on the card)`);
    await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${made.number}`, { waitUntil: 'domcontentloaded' });
    const reporterFace = page.getByTestId('issue-reporter-face');
    const reported = await reporterFace.waitFor({ timeout: 20_000 }).then(() => true, () => false);
    const reporter = reported ? await colour(reporterFace) : null;
    // The reporter is whoever made it - the signed-in person, the one it is assigned to.
    record(reporter !== null && reporter.person && reporter.background === card.background, `issue: the reporter is the card's colour too (${reporter?.background})`);
  }
} catch (cause) {
  record(false, `the check could not go on: ${cause instanceof Error ? cause.message : cause}`);
} finally {
  if (board !== null) await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id: board.id }).catch(() => undefined);
  if (made !== null) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id: made.id }).catch(() => undefined);
}
await finish(browser);
