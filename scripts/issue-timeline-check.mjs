/**
 * The Issue tab draws what changed among the comments, in time order (alice #893): a status moved and a label
 * added appear as lines between the comments they happened between, who did it and from what to what - on the
 * issue's own page and in the board's issue panel. The History tab keeps the full record as before.
 *
 * One issue is made for the check, changed and commented on over GraphQL, and removed at the end.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const marker = `zz-timeline-${Date.now()}`;
const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
let issue = null;
let board = null;

const order = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="issue-timeline-event"], article[id^="comment-"]')].map((one) =>
      one.matches('[data-testid="issue-timeline-event"]') ? `event:${one.getAttribute('data-kind')}:${one.textContent.replace(/\s+/g, ' ').trim()}` : `comment:${one.textContent.replace(/\s+/g, ' ').trim()}`,
    ),
  );

try {
  ({ createIssue: issue } = await graphql(
    'mutation($w: ID!, $t: String!, $l: [String!]) { createIssue(input: { workspaceId: $w, title: $t, labels: $l }) { id number status } }',
    { w: WORKSPACE, t: `Timeline ${marker}`, l: [marker] },
  ));
  const statuses = (await graphql('query($w: ID!) { issueStatuses(workspaceId: $w) { key label } }', { w: WORKSPACE })).issueStatuses;
  const next = statuses.find((one) => one.key !== issue.status) ?? statuses[0];
  const pause = () => new Promise((resolve) => setTimeout(resolve, 1100));
  await graphql('mutation($id: ID!, $c: String!) { commentOnIssue(id: $id, content: $c) { id } }', { id: issue.id, c: `first word ${marker}` });
  await pause();
  await graphql('mutation($id: ID!, $i: IssueInput!) { updateIssue(id: $id, input: $i) { id } }', { id: issue.id, i: { workspaceId: WORKSPACE, title: `Timeline ${marker}`, status: next.key, labels: [marker] } });
  await pause();
  await graphql('mutation($id: ID!, $i: IssueInput!) { updateIssue(id: $id, input: $i) { id } }', { id: issue.id, i: { workspaceId: WORKSPACE, title: `Timeline ${marker}`, status: next.key, labels: [marker, `${marker}-added`] } });
  await pause();
  await graphql('mutation($id: ID!, $c: String!) { commentOnIssue(id: $id, content: $c) { id } }', { id: issue.id, c: `last word ${marker}` });

  // ---- the issue's own page ---------------------------------------------
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${issue.number}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="issue-timeline-event"]').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  const seen = await order();
  await page.screenshot({ path: shot('issue-timeline-page.png'), fullPage: true });
  const at = (test) => seen.findIndex(test);
  const first = at((one) => one.startsWith('comment:') && one.includes('first word'));
  const status = at((one) => one.startsWith('event:STATUS:') && one.includes(next.label));
  const label = at((one) => one.startsWith('event:LABEL:') && one.includes(`${marker}-added`));
  const last = at((one) => one.startsWith('comment:') && one.includes('last word'));
  record(status >= 0 && label >= 0, `the Issue tab draws the status change and the label added (${JSON.stringify(seen.filter((one) => one.startsWith('event:')))})`);
  record(first >= 0 && last >= 0 && first < status && status < label && label < last, `between the comments they happened between, in time order (${first}, ${status}, ${label}, ${last})`);
  record(seen[status]?.includes(next.label) && /changed the status from/.test(seen[status] ?? ''), `the line says who changed what, from what to what (${seen[status]})`);
  await page.getByRole('tab', { name: 'History' }).click();
  await page.waitForTimeout(800);
  record((await page.locator('[class*="historyRow"]').count()) >= 3, 'the History tab still keeps the full record');

  // ---- the board's issue panel --------------------------------------------
  ({ createIssueBoard: board } = await graphql(
    'mutation($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
    { w: WORKSPACE, n: marker, q: `labels = ${marker}` },
  ));
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${board.id}&issue=${issue.number}`, { waitUntil: 'domcontentloaded' });
  const panel = page.getByTestId('board-issue-panel');
  await panel.locator('[data-testid="issue-timeline-event"]').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  const inPanel = await panel.locator('[data-testid="issue-timeline-event"]').count();
  await page.screenshot({ path: shot('issue-timeline-panel.png') });
  record(inPanel >= 2, `the board's issue panel draws them too (${inPanel})`);
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  if (board !== null) await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id: board.id }).catch(() => undefined);
  if (issue !== null) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id: issue.id }).catch(() => undefined);
  await finish(browser);
}
