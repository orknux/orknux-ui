/**
 * Share in a board's issue preview (#104): an issue opened beside the board has
 * Share -> Copy link, which copies the issue's full page URL and not the board's.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);

const stamp = Date.now();
const marker = `zz-share-${stamp}`;
let issue = null;
let boardId = null;

try {
  issue = (await graphql(
    'mutation ($w: ID!, $t: String!, $l: [String!]) { createIssue(input: { workspaceId: $w, title: $t, labels: $l }) { id number } }',
    { w: WORKSPACE, t: `Share Issue ${stamp}`, l: [marker] },
  )).createIssue;

  boardId = (await graphql(
    'mutation ($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
    { w: WORKSPACE, n: `Share Board ${stamp}`, q: `labels = ${marker}` },
  )).createIssueBoard.id;

  // Board issue preview (#104)
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${boardId}`, { waitUntil: 'domcontentloaded' });
  const card = page.locator(`[data-board-card="${issue.number}"]`);
  const cardLoaded = await card.waitFor({ timeout: 20_000 }).then(() => true, () => false);
  record(cardLoaded, 'board preview: board card is visible');
  if (cardLoaded) {
    await card.click();
    const panel = page.getByTestId('board-issue-panel');
    const panelOpen = await panel.waitFor({ timeout: 10_000 }).then(() => true, () => false);
    record(panelOpen, 'board preview: clicking card opens issue preview panel');
    if (panelOpen) {
      const issueShare = panel.locator('[data-issue-share]');
      const hasShare = await issueShare.waitFor({ timeout: 10_000 }).then(() => true, () => false);
      record(hasShare, 'board preview: Share button is visible inside issue preview');
      if (hasShare) {
        await issueShare.click();
        const copyBtn = panel.locator('[data-issue-copy-link]');
        const menuShown = await copyBtn.waitFor({ timeout: 5_000 }).then(() => true, () => false);
        record(menuShown, 'board preview: clicking Share opens Copy link menu');
        if (menuShown) {
          await page.screenshot({ path: shot('share-board-issue.png') });
          await copyBtn.click();
          await page.waitForTimeout(300);
          const notice = (await panel.locator('[data-issue-share-notice]').innerText().catch(() => '')).trim();
          const copied = await page.evaluate(() => navigator.clipboard.readText().catch(() => '')).catch(() => '');
          const expectedSuffix = `/workspace/${WORKSPACE}/issues/${issue.number}`;
          const ok = /Link copied|Skopiowano link/.test(notice)
            ? copied.startsWith('http') && copied.endsWith(expectedSuffix)
            : notice.startsWith('http') && notice.endsWith(expectedSuffix);
          record(ok, `board preview: Copy link copies full issue URL (${copied || notice}, notice="${notice}")`);
        }
      }
    }
  }
} finally {
  if (boardId !== null) await graphql('mutation ($id: ID!) { deleteIssueBoard(id: $id) }', { id: boardId }).catch(() => undefined);
  if (issue !== null) await graphql('mutation ($id: ID!) { deleteIssue(id: $id) }', { id: issue.id }).catch(() => undefined);
}

await finish(browser);
