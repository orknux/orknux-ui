/**
 * Notifications seen & focused channel suppression (#85, #128):
 * - Uses isolated non-admin test accounts with generated passwords so existing user state is untouched.
 * - Two mentions in two channels create 2 unread bell notifications.
 * - Opening channel A clears only visible channel A notifications while keeping channel B unread.
 * - While channel A is open and focused at bottom, a new visible mention clears immediately (bell stays at 1).
 * - Multi-client per-client focus (#85) + Same-channel off-screen regression (#128):
 *   Client 1 and Client 2 both focus channel A, then Client 2 leaves to /issues while Client 1 stays focused
 *   and scrolled up -> before the next heartbeat, a new off-screen mention stays unread in the bell AND
 *   produces 0 desktop toasts on BOTH Client 1 AND Client 2.
 *   Scrolling back to the bottom clears the off-screen bell notification.
 * - Unopened thread regression (#128): a mention in a thread stays unread while the thread is closed,
 *   and clears once the thread is opened.
 * - Once Client 1 also leaves channel A (neither client viewing A), a new mention delivers a desktop toast.
 * - Background/unfocused issue page (#128): opening an issue while unfocused keeps its notification unread
 *   until focused, and a second comment arriving while already viewing the issue clears when displayed.
 * - Requires a disposable database (ORKNUX_DISPOSABLE_DB=1): Orknux has no deleteUser mutation,
 *   so finally strips roles and rotates passwords on the temporary accounts while deleting the workspace,
 *   channels, issue, and role; user rows are removed on disposable DB teardown.
 */
import crypto from 'node:crypto';
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

if (process.env.ORKNUX_DISPOSABLE_DB !== '1') {
  console.error(
    'Refusing to run against a persistent installation: this check creates disposable user accounts (and Orknux has no deleteUser mutation). Re-run with ORKNUX_DISPOSABLE_DB=1 against a disposable database.',
  );
  process.exit(1);
}

const installDesktopBridge = async (targetPage, workspaceId) => {
  await targetPage.addInitScript((wsId) => {
    window.localStorage.setItem('orknux.lastWorkspace', String(wsId));
    const toasts = [];
    window.__toasts = toasts;
    window.orknuxDesktop = {
      tabShortcuts() {},
      windowShortcuts() {},
      recordingKeys() {},
      connectedServer() { return window.location.origin; },
      appVersion() { return '1.8.0'; },
      notify(notice) {
        toasts.push(notice);
      },
    };
  }, workspaceId);
};

const { browser, graphql: adminGql } = await open({ viewport: { width: 1280, height: 720 } });
const stamp = `${Date.now()}${crypto.randomBytes(2).toString('hex')}`;
const viewerUser = `zzview${stamp.slice(-8)}`;
const mateUser = `zzmate${stamp.slice(-8)}`;
const viewerPass = `V!${crypto.randomBytes(12).toString('hex')}`;
const matePass = `M!${crypto.randomBytes(12).toString('hex')}`;
let tempRoleId = null;
let testWorkspaceId = null;
let origWorkspaceSnapshot = null;
let viewerId = null;
let mateId = null;
let ch1Id = null;
let ch2Id = null;
let issue1 = null;
let viewerContext = null;
let secondClientContext = null;
let mateContext = null;
let page = null;
let secondClientPage = null;

try {
  // Snapshot the pre-existing WORKSPACE so we can prove this check never modifies it
  origWorkspaceSnapshot = (await adminGql(
    'query ($id: ID!) { workspace(id: $id) { id name description roles { id } } }',
    { id: WORKSPACE },
  )).workspace;

  // Create a disposable non-admin role and disposable workspace so WORKSPACE is never touched
  tempRoleId = (await adminGql(
    'mutation ($input: RoleInput!) { createRole(input: $input) { id } }',
    { input: { name: `zz-notif-role-${stamp.slice(-6)}`, scopes: ['USER'] } },
  )).createRole.id;
  const testWsName = `zzNotifWs ${stamp.slice(-6)}`;
  const testWsDesc = 'Disposable notification test workspace';
  testWorkspaceId = (await adminGql(
    'mutation ($input: CreateWorkspaceInput!) { createWorkspace(input: $input) { id } }',
    { input: { name: testWsName, description: testWsDesc } },
  )).createWorkspace.id;
  await adminGql(
    'mutation ($id: ID!, $input: UpdateWorkspaceInput!) { updateWorkspace(id: $id, input: $input) { id } }',
    { id: testWorkspaceId, input: { name: testWsName, description: testWsDesc, roleIds: [tempRoleId] } },
  );

  viewerId = (await adminGql(
    'mutation ($input: UserInput!) { createUser(input: $input) { id } }',
    { input: { username: viewerUser, displayName: 'Notif Viewer', roleIds: [tempRoleId] } },
  )).createUser.id;
  await adminGql(
    'mutation ($id: ID!, $password: String!) { setUserPassword(id: $id, password: $password) { id } }',
    { id: viewerId, password: viewerPass },
  );

  mateId = (await adminGql(
    'mutation ($input: UserInput!) { createUser(input: $input) { id } }',
    { input: { username: mateUser, displayName: 'Notif Mate', roleIds: [tempRoleId] } },
  )).createUser.id;
  await adminGql(
    'mutation ($id: ID!, $password: String!) { setUserPassword(id: $id, password: $password) { id } }',
    { id: mateId, password: matePass },
  );

  // Sign in isolated viewer in its own context (never touching admin's notifications)
  viewerContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  page = await viewerContext.newPage();
  await installDesktopBridge(page, testWorkspaceId);
  const viewerLogin = await page.request.post(`${BASE}/api/session`, {
    data: { username: viewerUser, password: viewerPass },
  });
  record(viewerLogin.ok(), `isolated non-admin viewer signs in (${viewerLogin.status()})`);

  const viewerGql = async (query, variables = {}) => {
    const res = await page.request.post(`${BASE}/graphql`, { data: { query, variables } });
    const body = await res.json();
    if (body.errors) throw new Error(JSON.stringify(body.errors));
    return body.data;
  };

  // Sign in isolated mate in a separate context
  mateContext = await browser.newContext();
  const matePage = await mateContext.newPage();
  const mateLogin = await matePage.request.post(`${BASE}/api/session`, {
    data: { username: mateUser, password: matePass },
  });
  record(mateLogin.ok(), `isolated non-admin mate signs in (${mateLogin.status()})`);

  const mateGql = async (query, variables = {}) => {
    const res = await matePage.request.post(`${BASE}/graphql`, { data: { query, variables } });
    const body = await res.json();
    if (body.errors) throw new Error(JSON.stringify(body.errors));
    return body.data;
  };

  ch1Id = (await viewerGql(
    'mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }',
    { input: { workspaceId: testWorkspaceId, title: `NotifA ${stamp}`, people: [mateUser], agents: [] } },
  )).createGroupChat.id;

  ch2Id = (await viewerGql(
    'mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }',
    { input: { workspaceId: testWorkspaceId, title: `NotifB ${stamp}`, people: [mateUser], agents: [] } },
  )).createGroupChat.id;

  // Mate mentions viewer in both channels
  const m0 = (await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: ch1Id, t: `hey @${viewerUser} check channel A` },
  )).sendGroupChatMessage;
  await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: ch2Id, t: `hey @${viewerUser} check channel B` },
  );

  const countNow = async () => (await viewerGql('query { myNotificationCount }')).myNotificationCount;
  const waitForCount = async (expected, timeoutMs = 10_000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if ((await countNow()) === expected) return expected;
      await page.waitForTimeout(150);
    }
    return countNow();
  };

  const beforeOpen = await countNow();
  record(beforeOpen === 2, `two mentions in two channels create 2 unread bell notifications (got ${beforeOpen})`);

  // Open channel A on Client 1 -> clears channel A's visible notification, leaves channel B's unread
  await page.goto(`${BASE}/workspace/${testWorkspaceId}/issues`, { waitUntil: 'domcontentloaded' });
  await page.goto(`${BASE}/chat/group/${ch1Id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 20_000 });
  await page.bringToFront();
  await page.locator('[data-testid="group-chat-input"]').click();
  const afterOpenA = await waitForCount(1);
  record(afterOpenA === 1, `opening channel A clears its visible notification while keeping channel B unread (got ${afterOpenA})`);

  // Open channel A on a separate Client 2 context (independent localStorage/session, real second client),
  // then have Client 2 leave to /issues while Client 1 stays focused:
  // Client 2's blur/unmount must NOT cancel Client 1's active focus (#85).
  secondClientContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  secondClientPage = await secondClientContext.newPage();
  await installDesktopBridge(secondClientPage, testWorkspaceId);
  const secondLogin = await secondClientPage.request.post(`${BASE}/api/session`, {
    data: { username: viewerUser, password: viewerPass },
  });
  record(secondLogin.ok(), `second client for viewer signs in (${secondLogin.status()})`);
  await secondClientPage.goto(`${BASE}/workspace/${testWorkspaceId}/issues`, { waitUntil: 'domcontentloaded' });
  await secondClientPage.goto(`${BASE}/chat/group/${ch1Id}`, { waitUntil: 'domcontentloaded' });
  await secondClientPage.waitForSelector('[data-testid="group-chat-message"]', { timeout: 20_000 });
  await secondClientPage.bringToFront();
  await secondClientPage.waitForTimeout(300);
  await secondClientPage.goto(`${BASE}/workspace/${testWorkspaceId}/issues`, { waitUntil: 'domcontentloaded' });
  await secondClientPage.waitForTimeout(600);

  await page.bringToFront();
  await page.locator('[data-testid="group-chat-input"]').waitFor({ state: 'visible', timeout: 10_000 });
  await page.locator('[data-testid="group-chat-input"]').click();

  // While Client 1 is focused at the bottom of channel A, mate mentions viewer -> visible immediately, bell stays at 1
  await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: ch1Id, t: `second ping @${viewerUser} while looking at A` },
  );
  await page.waitForFunction(
    () => (document.body.innerText ?? '').includes('second ping'),
    null,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(400);
  const afterFocusedMsg = await countNow();
  record(afterFocusedMsg === 1, `new visible mention in focused channel A does not accumulate in bell (got ${afterFocusedMsg})`);

  // Same-channel off-screen regression (#128) + Multi-client focus suppression (#85):
  for (let i = 0; i < 18; i += 1) {
    await mateGql(
      'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
      { id: ch1Id, t: `filler message ${i}\nline 2\nline 3` },
    );
  }
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="group-chat-message"]').length >= 20,
    null,
    { timeout: 10_000 },
  );
  const scrollerBox = await page.locator('[data-testid="group-chat-messages"]').boundingBox();
  await page.mouse.move(scrollerBox.x + scrollerBox.width / 2, scrollerBox.y + scrollerBox.height / 2);
  await page.mouse.wheel(0, -6000);
  await page.waitForTimeout(300);

  await page.evaluate(() => { window.__toasts.length = 0; });
  await secondClientPage.evaluate(() => { window.__toasts.length = 0; });

  await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: ch1Id, t: `off-screen ping @${viewerUser} at bottom` },
  );
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="group-chat-message"]').length >= 21,
    null,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(500);
  const whileScrolledUp = await countNow();
  record(whileScrolledUp === 2, `off-screen mention in same channel stays unread while scrolled to top (got ${whileScrolledUp})`);

  // Wait past one desktopNews 15s poll cycle while Client 1 remains focused on channel A (even after Client 2 left):
  // BOTH Client 1 AND Client 2 must receive 0 desktop toasts.
  await page.waitForTimeout(16_500);
  const client1Toasts = await page.evaluate(() => window.__toasts.length);
  const client2ToastsFocused = await secondClientPage.evaluate(() => window.__toasts.length);
  record(client1Toasts === 0, `focused channel A suppresses desktop toast on Client 1 (got ${client1Toasts})`);
  record(client2ToastsFocused === 0, `focused channel A on Client 1 suppresses desktop toast on Client 2 even after Client 2 left (got ${client2ToastsFocused})`);

  // Scroll to bottom -> off-screen mention enters viewport and clears
  await page.mouse.wheel(0, 8000);
  const afterScrollDown = await waitForCount(1);
  record(afterScrollDown === 1, `scrolling off-screen mention into view clears its bell notification (got ${afterScrollDown})`);

  // Unopened thread mention regression (#128): mention in thread of m0 stays unread while thread is closed
  await mateGql(
    'mutation ($id: ID!, $t: String!, $parentIndex: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $parentIndex) { index } }',
    { id: ch1Id, t: `thread ping @${viewerUser} inside m0`, parentIndex: m0.index },
  );
  const whileThreadClosed = await waitForCount(2);
  await page.waitForTimeout(500);
  const stillClosed = await countNow();
  record(whileThreadClosed === 2 && stillClosed === 2, `mention in unopened thread stays unread while viewing channel (got ${stillClosed})`);

  // Open the thread -> thread message enters thread viewport and clears
  await page.mouse.wheel(0, -8000);
  await page.waitForTimeout(200);
  await page.locator(`[data-testid="group-chat-thread-link"][data-index="${m0.index}"]`).click();
  await page.waitForSelector('[data-testid="group-chat-thread-message"]', { timeout: 10_000 });
  const afterOpenThread = await waitForCount(1);
  record(afterOpenThread === 1, `opening the thread clears the thread mention notification (got ${afterOpenThread})`);

  // Now Client 1 leaves channel A so NEITHER client is viewing channel A -> a new mention delivers a desktop toast (#85)
  await page.goto(`${BASE}/workspace/${testWorkspaceId}/issues`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  await secondClientPage.evaluate(() => { window.__toasts.length = 0; });
  await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: ch1Id, t: `unfocused ping @${viewerUser} after leaving A` },
  );
  await secondClientPage.waitForFunction(
    () => (window.__toasts?.length ?? 0) >= 1,
    null,
    { timeout: 20_000 },
  ).catch(() => undefined);
  const client2ToastsUnfocused = await secondClientPage.evaluate(() => window.__toasts.length);
  record(client2ToastsUnfocused >= 1, `once neither client is viewing channel A, desktop toast is delivered (got ${client2ToastsUnfocused})`);
  await secondClientPage.close();
  secondClientPage = null;

  // Clear the channel A unfocused mention for viewer so remaining issue check starts at 1 (channel B only)
  await viewerGql('mutation ($w: ID!, $g: ID!, $u: Int) { readMyNotificationsFor(workspaceId: $w, groupChatId: $g, upToIndex: $u) }', {
    w: testWorkspaceId,
    g: ch1Id,
    u: 999999,
  });

  // Background/unfocused issue page (#128) + second comment clearing live without synthetic focus
  issue1 = (await viewerGql(
    'mutation ($w: ID!, $t: String!) { createIssue(input: { workspaceId: $w, title: $t }) { id number } }',
    { w: testWorkspaceId, t: `Notif Issue ${stamp}` },
  )).createIssue;
  await mateGql(
    'mutation ($id: ID!, $c: String!) { commentOnIssue(id: $id, content: $c) { id } }',
    { id: issue1.id, c: 'mate commented on issue' },
  );
  const withIssueNotif = await countNow();
  record(withIssueNotif === 2, `comment on issue adds a bell notification (got ${withIssueNotif})`);

  // Open issue in simulated background tab (hasFocus -> false) -> stays unread until focused
  const bgPage = await viewerContext.newPage();
  await bgPage.addInitScript(() => {
    let focused = false;
    window.__setTestFocus = (v) => { focused = v; };
    document.hasFocus = () => focused;
  });
  await bgPage.goto(`${BASE}/workspace/${testWorkspaceId}/issues/${issue1.number}`, { waitUntil: 'domcontentloaded' });
  await bgPage.waitForSelector('[data-testid="issue-claim-button"]', { timeout: 20_000 });
  await bgPage.waitForTimeout(600);
  const whileBg = await countNow();
  record(whileBg === 2, `opening issue in unfocused background tab preserves unread notification (got ${whileBg})`);

  // Focus the tab -> notification clears
  await bgPage.evaluate(() => {
    window.__setTestFocus(true);
    window.dispatchEvent(new Event('focus'));
  });
  const afterFocusIssue = await waitForCount(1);
  record(afterFocusIssue === 1, `focusing the issue tab clears its bell notification while keeping channel B unread (got ${afterFocusIssue})`);

  // Second comment arrives while the issue tab stays focused -> appears live in DOM and auto-clears with NO synthetic focus event (#128)
  await mateGql(
    'mutation ($id: ID!, $c: String!) { commentOnIssue(id: $id, content: $c) { id } }',
    { id: issue1.id, c: 'second comment while open' },
  );
  const withSecondComment = await countNow();
  record(withSecondComment === 2, `second comment on issue adds a new unread notification (got ${withSecondComment})`);
  await bgPage.getByText('second comment while open').waitFor({ state: 'visible', timeout: 12_000 });
  const afterSecondClear = await waitForCount(1, 10_000);
  record(afterSecondClear === 1, `second comment renders live on the focused issue and auto-clears without a focus event (got ${afterSecondClear})`);

  // Refocusing after a background comment must NOT clear the notification until the delayed refresh renders the comment (#128)
  await bgPage.evaluate(() => { window.__setTestFocus(false); });
  const afterThird = (await mateGql(
    'mutation ($id: ID!, $c: String!) { commentOnIssue(id: $id, content: $c) { id comments { id content } } }',
    { id: issue1.id, c: 'third comment while backgrounded' },
  )).commentOnIssue;
  const thirdCommentId = afterThird.comments.find((c) => c.content === 'third comment while backgrounded')?.id;
  const withThirdComment = await countNow();
  record(withThirdComment === 2, `comment posted while issue tab is backgrounded adds an unread notification (got ${withThirdComment})`);

  let releaseRefresh;
  const refreshBlocked = new Promise((resolve) => { releaseRefresh = resolve; });
  let refreshIntercepted = false;
  await bgPage.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (!refreshIntercepted && body.includes('workspaceIssue(workspaceId:')) {
      refreshIntercepted = true;
      await refreshBlocked;
    }
    await route.continue();
  });

  await bgPage.evaluate(() => {
    window.__setTestFocus(true);
    window.dispatchEvent(new Event('focus'));
  });
  await bgPage.waitForTimeout(700);
  const whileRefreshDelayed = await countNow();
  record(
    refreshIntercepted && whileRefreshDelayed === 2,
    `refocusing while issue refresh is delayed keeps the unseen comment notification unread (intercepted=${refreshIntercepted}, got ${whileRefreshDelayed})`,
  );

  releaseRefresh();
  await bgPage.getByText('third comment while backgrounded').waitFor({ state: 'visible', timeout: 12_000 });
  const afterThirdRendered = await waitForCount(1, 10_000);
  record(afterThirdRendered === 1, `once delayed refresh renders the comment, its notification clears (got ${afterThirdRendered})`);
  await bgPage.unroute('**/graphql');

  // Replacing a comment while backgrounded (same comment count, new comment ID) must render and clear on refocus (#128)
  await bgPage.evaluate(() => { window.__setTestFocus(false); });
  await mateGql('mutation ($id: ID!) { removeIssueComment(id: $id) { id } }', { id: thirdCommentId });
  await mateGql(
    'mutation ($id: ID!, $c: String!) { commentOnIssue(id: $id, content: $c) { id } }',
    { id: issue1.id, c: 'replacement comment with same count' },
  );
  const withReplacement = await countNow();
  record(withReplacement === 2, `replacing a comment while backgrounded adds an unread notification (got ${withReplacement})`);
  await bgPage.evaluate(() => {
    window.__setTestFocus(true);
    window.dispatchEvent(new Event('focus'));
  });
  await bgPage.getByText('replacement comment with same count').waitFor({ state: 'visible', timeout: 12_000 });
  const afterReplacementClear = await waitForCount(1, 10_000);
  record(afterReplacementClear === 1, `refocusing renders the replacement comment and clears its notification (got ${afterReplacementClear})`);
  await bgPage.close();

  // Verify the original WORKSPACE was never modified
  const wsAfter = (await adminGql(
    'query ($id: ID!) { workspace(id: $id) { id name description roles { id } } }',
    { id: WORKSPACE },
  )).workspace;
  const untouched =
    wsAfter.name === origWorkspaceSnapshot.name &&
    (wsAfter.description ?? null) === (origWorkspaceSnapshot.description ?? null) &&
    JSON.stringify((wsAfter.roles ?? []).map((r) => r.id)) === JSON.stringify((origWorkspaceSnapshot.roles ?? []).map((r) => r.id));
  record(untouched, 'original WORKSPACE metadata and roles remained untouched');
} catch (cause) {
  const dbgUrl = page ? page.url() : 'none';
  const dbgBody = page ? await page.evaluate(() => (document.body.innerText ?? '').slice(0, 200)).catch(() => '') : '';
  record(false, `check failed (url=${dbgUrl}, body=${JSON.stringify(dbgBody)}): ${cause?.message ?? cause}`);
} finally {
  const cleanupErrors = [];
  if (ch1Id !== null && page !== null) {
    await page.request.post(`${BASE}/graphql`, { data: { query: 'mutation ($id: ID!) { deleteGroupChat(id: $id) }', variables: { id: ch1Id } } })
      .then(async (r) => { const b = await r.json(); if (b.errors) cleanupErrors.push(JSON.stringify(b.errors)); })
      .catch((e) => cleanupErrors.push(String(e)));
  }
  if (ch2Id !== null && page !== null) {
    await page.request.post(`${BASE}/graphql`, { data: { query: 'mutation ($id: ID!) { deleteGroupChat(id: $id) }', variables: { id: ch2Id } } })
      .then(async (r) => { const b = await r.json(); if (b.errors) cleanupErrors.push(JSON.stringify(b.errors)); })
      .catch((e) => cleanupErrors.push(String(e)));
  }
  if (issue1 !== null) await adminGql('mutation ($id: ID!) { deleteIssue(id: $id) }', { id: issue1.id }).catch((e) => cleanupErrors.push(String(e)));
  if (secondClientPage !== null) await secondClientPage.close().catch((e) => cleanupErrors.push(String(e)));
  if (secondClientContext !== null) await secondClientContext.close().catch((e) => cleanupErrors.push(String(e)));
  if (viewerContext !== null) await viewerContext.close().catch((e) => cleanupErrors.push(String(e)));
  if (mateContext !== null) await mateContext.close().catch((e) => cleanupErrors.push(String(e)));
  for (const uid of [viewerId, mateId]) {
    if (uid !== null) {
      await adminGql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', {
        id: uid,
        input: { displayName: 'Removed', roleIds: [] },
      }).catch((e) => cleanupErrors.push(String(e)));
      await adminGql('mutation ($id: ID!, $password: String!) { setUserPassword(id: $id, password: $password) { id } }', {
        id: uid,
        password: `zz-${crypto.randomUUID()}`,
      }).catch((e) => cleanupErrors.push(String(e)));
    }
  }
  if (testWorkspaceId !== null) {
    await adminGql('mutation ($id: ID!) { deleteWorkspace(id: $id) }', { id: testWorkspaceId }).catch((e) => cleanupErrors.push(String(e)));
  }
  if (tempRoleId !== null) {
    await adminGql('mutation ($id: ID!) { deleteRole(id: $id) }', { id: tempRoleId }).catch((e) => cleanupErrors.push(String(e)));
  }
  record(
    cleanupErrors.length === 0,
    `temporary accounts disarmed and workspace/channels/issue/role deleted (${cleanupErrors.join('; ') || 'clean'}; user rows removed on disposable DB teardown)`,
  );
  await finish(browser);
}
