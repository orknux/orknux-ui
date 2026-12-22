/**
 * Notifications seen & focused channel suppression (#85, #128):
 * - Two mentions in two channels create 2 unread bell notifications.
 * - Opening channel A clears only visible channel A notifications while keeping channel B unread.
 * - While channel A is open and focused at bottom, a new visible mention clears immediately (bell stays at 1).
 * - Same-channel off-screen regression (#128) + Desktop toast delivery (#85):
 *   scrolling up in channel A with a real wheel gesture keeps a new mention at the bottom unread;
 *   Client 1 (focused on channel A) receives 0 desktop toasts (inFront() suppresses it),
 *   while Client 2 (on another page) receives 1 desktop toast via window.orknuxDesktop.notify().
 *   Scrolling back to the bottom clears the off-screen bell notification.
 * - Unopened thread regression (#128): a mention in a thread stays unread while the thread is closed,
 *   and clears once the thread is opened.
 * - Background/unfocused page (#128): opening an issue while unfocused keeps its notification unread
 *   until the page gains focus.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const installDesktopBridge = async (targetPage) => {
  await targetPage.addInitScript(() => {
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
  });
};

const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 720 } });
await installDesktopBridge(page);
const stamp = Date.now();
const mateUser = `zznotif${stamp.toString().slice(-6)}`;
const matePass = 'verify-password-123';
let mateId = null;
let ch1Id = null;
let ch2Id = null;
let issue1 = null;
let mateContext = null;
let secondClientPage = null;

try {
  // Ensure clean starting bell
  await graphql('mutation { readMyNotifications }').catch(() => undefined);

  // Create a second user (Bob) in the workspace so Bob can mention Alice
  const wsRoles = (await graphql('query { roles { id name } }')).roles ?? [];
  const adminRole = wsRoles.find((r) => /admin/i.test(r.name)) ?? wsRoles[0];
  mateId = (await graphql(
    'mutation ($input: UserInput!) { createUser(input: $input) { id } }',
    { input: { username: mateUser, displayName: 'Notif Mate', roleIds: adminRole ? [adminRole.id] : [] } },
  )).createUser.id;
  await graphql(
    'mutation ($id: ID!, $password: String!) { setUserPassword(id: $id, password: $password) { id } }',
    { id: mateId, password: matePass },
  );

  // Sign in mate in a separate context to send messages as mate
  mateContext = await browser.newContext();
  const matePage = await mateContext.newPage();
  const loginRes = await matePage.request.post(`${BASE}/api/session`, {
    data: { username: mateUser, password: matePass },
  });
  record(loginRes.ok(), `second user signs in (${loginRes.status()})`);

  const mateGql = async (query, variables = {}) => {
    const res = await matePage.request.post(`${BASE}/graphql`, { data: { query, variables } });
    const body = await res.json();
    if (body.errors) throw new Error(JSON.stringify(body.errors));
    return body.data;
  };

  ch1Id = (await graphql(
    'mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }',
    { input: { workspaceId: WORKSPACE, title: `NotifA ${stamp}`, people: [mateUser], agents: [] } },
  )).createGroupChat.id;

  ch2Id = (await graphql(
    'mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }',
    { input: { workspaceId: WORKSPACE, title: `NotifB ${stamp}`, people: [mateUser], agents: [] } },
  )).createGroupChat.id;

  // Mate mentions alice in both channels
  const m0 = (await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: ch1Id, t: 'hey @alice check channel A' },
  )).sendGroupChatMessage;
  await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: ch2Id, t: 'hey @alice check channel B' },
  );

  const countNow = async () => (await graphql('query { myNotificationCount }')).myNotificationCount;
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

  // Open channel A -> clears channel A's visible notification, leaves channel B's unread
  await page.goto(`${BASE}/chat/group/${ch1Id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 20_000 });
  await page.bringToFront();
  await page.locator('[data-testid="group-chat-input"]').click();
  const afterOpenA = await waitForCount(1);
  record(afterOpenA === 1, `opening channel A clears its visible notification while keeping channel B unread (got ${afterOpenA})`);

  // Second client tab for Alice (on another page, not viewing channel A) to observe desktop toast delivery (#85)
  secondClientPage = await page.context().newPage();
  await installDesktopBridge(secondClientPage);
  await secondClientPage.goto(`${BASE}/workspace/${WORKSPACE}/issues`, { waitUntil: 'domcontentloaded' });
  await secondClientPage.waitForTimeout(1_000);
  await page.bringToFront();
  await page.locator('[data-testid="group-chat-input"]').click();

  // While Client 1 is focused at the bottom of channel A, mate mentions alice -> visible immediately, bell stays at 1
  await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: ch1Id, t: 'second ping @alice while looking at A' },
  );
  await page.waitForFunction(
    () => (document.body.innerText ?? '').includes('second ping @alice while looking at A'),
    null,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(400);
  const afterFocusedMsg = await countNow();
  record(afterFocusedMsg === 1, `new visible mention in focused channel A does not accumulate in bell (got ${afterFocusedMsg})`);

  // Same-channel off-screen regression (#128) + Desktop toast suppression vs second-client delivery (#85):
  // Fill channel A so it scrolls, scroll to top with a real wheel gesture (unpinning useFollowingLog), send mention at bottom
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

  // Reset recorded toasts on both tabs before sending the off-screen mention
  await page.evaluate(() => { window.__toasts.length = 0; });
  await secondClientPage.evaluate(() => { window.__toasts.length = 0; });

  await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: ch1Id, t: 'off-screen ping @alice at bottom' },
  );
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="group-chat-message"]').length >= 21,
    null,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(500);
  const whileScrolledUp = await countNow();
  record(whileScrolledUp === 2, `off-screen mention in same channel stays unread while scrolled to top (got ${whileScrolledUp})`);

  // Wait past one desktopNews 15s poll cycle while Client 1 has channel A focused:
  // #85 requires ONE focused client to suppress desktop toasts on BOTH Client 1 AND Client 2.
  await page.waitForTimeout(16_500);
  const client1Toasts = await page.evaluate(() => window.__toasts.length);
  const client2ToastsFocused = await secondClientPage.evaluate(() => window.__toasts.length);
  record(client1Toasts === 0, `focused channel A suppresses desktop toast on Client 1 (got ${client1Toasts})`);
  record(client2ToastsFocused === 0, `focused channel A on Client 1 also suppresses desktop toast on Client 2 (got ${client2ToastsFocused})`);

  // Scroll to bottom -> off-screen mention enters viewport and clears
  await page.mouse.wheel(0, 8000);
  const afterScrollDown = await waitForCount(1);
  record(afterScrollDown === 1, `scrolling off-screen mention into view clears its bell notification (got ${afterScrollDown})`);

  // Unopened thread mention regression (#128): mention in thread of m0 stays unread while thread is closed
  await mateGql(
    'mutation ($id: ID!, $t: String!, $parentIndex: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $parentIndex) { index } }',
    { id: ch1Id, t: 'thread ping @alice inside m0', parentIndex: m0.index },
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
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  await secondClientPage.evaluate(() => { window.__toasts.length = 0; });
  await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: ch1Id, t: 'unfocused ping @alice after leaving A' },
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

  // Clear the channel A unfocused mention so remaining issue check starts cleanly at 1 (channel B only)
  await graphql('mutation ($w: ID!, $g: ID!, $u: Int) { readMyNotificationsFor(workspaceId: $w, groupChatId: $g, upToIndex: $u) }', {
    w: WORKSPACE,
    g: ch1Id,
    u: 999999,
  });

  // Background/unfocused issue page (#128): opening while unfocused preserves unread until focused
  issue1 = (await graphql(
    'mutation ($w: ID!, $t: String!) { createIssue(input: { workspaceId: $w, title: $t }) { id number } }',
    { w: WORKSPACE, t: `Notif Issue ${stamp}` },
  )).createIssue;
  await mateGql(
    'mutation ($id: ID!, $c: String!) { commentOnIssue(id: $id, content: $c) { id } }',
    { id: issue1.id, c: 'mate commented on issue' },
  );
  const withIssueNotif = await countNow();
  record(withIssueNotif === 2, `comment on issue adds a bell notification (got ${withIssueNotif})`);

  // Simulate background tab on load by overriding document.hasFocus -> false
  const bgPage = await page.context().newPage();
  await bgPage.addInitScript(() => {
    let focused = false;
    window.__setTestFocus = (v) => { focused = v; };
    document.hasFocus = () => focused;
  });
  await bgPage.goto(`${BASE}/workspace/${WORKSPACE}/issues/${issue1.number}`, { waitUntil: 'domcontentloaded' });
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
  await bgPage.close();
} catch (cause) {
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  if (secondClientPage !== null) await secondClientPage.close().catch(() => undefined);
  if (mateContext !== null) await mateContext.close().catch(() => undefined);
  if (ch1Id !== null) await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: ch1Id }).catch(() => undefined);
  if (ch2Id !== null) await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: ch2Id }).catch(() => undefined);
  if (issue1 !== null) await graphql('mutation ($id: ID!) { deleteIssue(id: $id) }', { id: issue1.id }).catch(() => undefined);
  if (mateId !== null) {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id: mateId, input: { displayName: 'Removed', roleIds: [] } }).catch(() => undefined);
  }
  await finish(browser);
}
