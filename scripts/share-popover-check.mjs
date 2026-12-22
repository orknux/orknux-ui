/**
 * Share popover (#98, #104):
 * - Documents, wireframes, and sheets each expose a Share popover in their
 *   header toolbar with "Copy link" that copies the full absolute URL and
 *   shows "Link copied".
 * - Issues opened inside a board preview drawer also expose Share -> Copy link,
 *   and copy the issue's full page URL (not the board URL).
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);

const stamp = Date.now();
const marker = `zz-share-${stamp}`;
let docId = null;
let wireframeId = null;
let sheetId = null;
let issue = null;
let boardId = null;

async function checkDesignShare(label, url, prefix, expectedSuffix, screenshotName = null) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const trigger = page.getByTestId(`${prefix}-share`);
  const loaded = await trigger.waitFor({ timeout: 20_000 }).then(() => true, () => false);
  record(loaded, `${label}: Share button is rendered`);
  if (!loaded) return;

  // Wait for resource load so button is enabled
  const enabled = await page.waitForFunction(
    (id) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      return el instanceof HTMLButtonElement && !el.disabled;
    },
    `${prefix}-share`,
    { timeout: 15_000 },
  ).then(() => true, () => false);
  record(enabled, `${label}: Share button is enabled after load`);
  if (!enabled) return;

  await trigger.click();
  const menu = page.getByTestId(`${prefix}-share-menu`);
  const menuVisible = await menu.waitFor({ timeout: 5_000 }).then(() => true, () => false);
  record(menuVisible, `${label}: clicking Share opens the popover menu`);
  if (!menuVisible) return;

  if (screenshotName !== null) {
    await page.screenshot({ path: shot(screenshotName) });
  }

  // Escape closes the popover
  await page.keyboard.press('Escape');
  const closedByEsc = await menu.waitFor({ state: 'detached', timeout: 3_000 }).then(() => true, () => false);
  record(closedByEsc, `${label}: Escape closes the Share popover`);

  // Reopen and copy link
  await trigger.click();
  await menu.waitFor({ timeout: 5_000 });
  await page.getByTestId(`${prefix}-copy-link`).click();
  await page.waitForTimeout(300);

  const notice = (await page.getByTestId(`${prefix}-share-notice`).innerText().catch(() => '')).trim();
  const copied = await page.evaluate(() => navigator.clipboard.readText().catch(() => '')).catch(() => '');
  const ok = /Link copied|Skopiowano link/.test(notice)
    ? copied.startsWith('http') && copied.endsWith(expectedSuffix)
    : notice.startsWith('http') && notice.endsWith(expectedSuffix);
  record(ok, `${label}: Copy link copies full URL (${copied || notice}, notice="${notice}")`);
}

try {
  docId = (await graphql(
    'mutation ($w: ID!, $n: String!) { createDocument(workspaceId: $w, name: $n) { id } }',
    { w: WORKSPACE, n: `Share Doc ${stamp}` },
  )).createDocument.id;

  wireframeId = (await graphql(
    'mutation ($w: ID!, $n: String!) { createWireframe(workspaceId: $w, name: $n) { id } }',
    { w: WORKSPACE, n: `Share Frame ${stamp}` },
  )).createWireframe.id;

  sheetId = (await graphql(
    'mutation ($w: ID!, $n: String!) { createSheet(workspaceId: $w, name: $n) { id } }',
    { w: WORKSPACE, n: `Share Sheet ${stamp}` },
  )).createSheet.id;

  issue = (await graphql(
    'mutation ($w: ID!, $t: String!, $l: [String!]) { createIssue(input: { workspaceId: $w, title: $t, labels: $l }) { id number } }',
    { w: WORKSPACE, t: `Share Issue ${stamp}`, l: [marker] },
  )).createIssue;

  boardId = (await graphql(
    'mutation ($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
    { w: WORKSPACE, n: `Share Board ${stamp}`, q: `labels = ${marker}` },
  )).createIssueBoard.id;

  await checkDesignShare(
    'document',
    `${BASE}/workspace/${WORKSPACE}/design/documents/${docId}`,
    'document',
    `/workspace/${WORKSPACE}/design/documents/${docId}`,
    'share-document.png',
  );

  await checkDesignShare(
    'wireframe',
    `${BASE}/workspace/${WORKSPACE}/design/wireframes/${wireframeId}`,
    'wireframe',
    `/workspace/${WORKSPACE}/design/wireframes/${wireframeId}`,
  );

  await checkDesignShare(
    'sheet',
    `${BASE}/workspace/${WORKSPACE}/design/sheets/${sheetId}`,
    'sheet',
    `/workspace/${WORKSPACE}/design/sheets/${sheetId}`,
  );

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
  if (sheetId !== null) await graphql('mutation ($id: ID!) { deleteSheet(id: $id) }', { id: sheetId }).catch(() => undefined);
  if (wireframeId !== null) await graphql('mutation ($id: ID!) { deleteWireframe(id: $id) }', { id: wireframeId }).catch(() => undefined);
  if (docId !== null) await graphql('mutation ($id: ID!) { deleteDocument(id: $id) }', { id: docId }).catch(() => undefined);
}

await finish(browser);
