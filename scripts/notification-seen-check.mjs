/**
 * Notifications seen & focused channel suppression (#85, #128):
 * - A mention in channel A and a mention in channel B create 2 unread bell notifications.
 * - Opening channel A clears channel A's bell notification while keeping channel B's unread.
 * - While channel A is open and focused, a new mention in channel A clears immediately (bell stays at 1).
 * - Opening an issue with an unread comment clears that issue's bell notification.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const stamp = Date.now();
const mateUser = `zznotif${stamp.toString().slice(-6)}`;
const matePass = 'verify-password-123';
let mateId = null;
let ch1Id = null;
let ch2Id = null;
let issue1 = null;
let mateContext = null;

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
  await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: ch1Id, t: 'hey @alice check channel A' },
  );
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

  // Open channel A -> clears channel A's notification, leaves channel B's unread
  await page.goto(`${BASE}/chat/group/${ch1Id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 20_000 });
  const afterOpenA = await waitForCount(1);
  record(afterOpenA === 1, `opening channel A clears its notification while keeping channel B unread (got ${afterOpenA})`);

  // While channel A is open and focused, mate sends another mention in channel A -> auto-cleared immediately (#85)
  await page.bringToFront();
  await page.locator('[data-testid="group-chat-input"]').click();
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
  record(afterFocusedMsg === 1, `new mention in open, focused channel A does not accumulate in the bell (got ${afterFocusedMsg})`);

  // Issue notification cleared when opening the issue (#128)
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

  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/${issue1.number}`, { waitUntil: 'domcontentloaded' });
  const afterOpenIssue = await waitForCount(1, 20_000);
  record(afterOpenIssue === 1, `opening the issue clears its bell notification while keeping channel B unread (got ${afterOpenIssue})`);
} catch (cause) {
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  if (mateContext !== null) await mateContext.close().catch(() => undefined);
  if (ch1Id !== null) await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: ch1Id }).catch(() => undefined);
  if (ch2Id !== null) await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: ch2Id }).catch(() => undefined);
  if (issue1 !== null) await graphql('mutation ($id: ID!) { deleteIssue(id: $id) }', { id: issue1.id }).catch(() => undefined);
  if (mateId !== null) {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id: mateId, input: { displayName: 'Removed', roleIds: [] } }).catch(() => undefined);
  }
  await finish(browser);
}
