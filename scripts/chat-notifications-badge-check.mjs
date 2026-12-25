/**
 * Chat/Channels Notifications tab unread badge + configurable unread badge preferences (#96):
 * - Requires ORKNUX_DISPOSABLE_DB=1 (creates isolated non-admin viewer & mate accounts in a disposable workspace;
 *   finally disarms both accounts and deletes the channel, workspace, and role; user rows removed on DB teardown).
 * - With default preferences (Mentions & replies = ON, All channel messages = OFF, Issues & tasks = ON):
 *   1. A plain message (no mention) in a channel does NOT increment the Notifications tab badge or bell.
 *   2. A mention in the channel increments BOTH the Notifications tab badge (`1`) and the top-bar bell (`1`).
 *   3. Turning ON "All channel messages" in Preferences -> Notifications -> Count in unread badge makes BOTH
 *      badges count each distinct unread message once (`2`, without double-counting the mention).
 *   4. Turning OFF "Mentions & replies" and "All channel messages" clears the Notifications tab badge (`0`).
 *   5. Marking all notifications read clears the Notifications tab badge when "All channel messages" is OFF.
 */
import crypto from 'node:crypto';
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

if (process.env.ORKNUX_DISPOSABLE_DB !== '1') {
  console.error(
    'Refusing to run against a persistent installation: this check creates disposable user accounts (and Orknux has no deleteUser mutation). Re-run with ORKNUX_DISPOSABLE_DB=1 against a disposable database.',
  );
  process.exit(1);
}

const stamp = String(Date.now());
const viewerUser = `zz-badge-viewer-${stamp.slice(-6)}`;
const mateUser = `zz-badge-mate-${stamp.slice(-6)}`;
const viewerPass = `zz-${crypto.randomUUID()}`;
const matePass = `zz-${crypto.randomUUID()}`;

const { browser, graphql: adminGql } = await open();

let tempRoleId = null;
let testWorkspaceId = null;
let viewerId = null;
let mateId = null;
let channelId = null;
let issueId = null;
let viewerContext = null;
let mateContext = null;
let page = null;

async function until(predicate, ms) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await predicate().catch(() => false)) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

try {
  tempRoleId = (await adminGql(
    'mutation ($input: RoleInput!) { createRole(input: $input) { id } }',
    { input: { name: `zz-badge-role-${stamp.slice(-6)}`, scopes: ['USER'] } },
  )).createRole.id;
  const wsName = `zzBadgeWs ${stamp.slice(-6)}`;
  const wsDesc = 'Disposable badge preference test workspace';
  testWorkspaceId = (await adminGql(
    'mutation ($input: CreateWorkspaceInput!) { createWorkspace(input: $input) { id } }',
    { input: { name: wsName, description: wsDesc } },
  )).createWorkspace.id;
  await adminGql(
    'mutation ($id: ID!, $input: UpdateWorkspaceInput!) { updateWorkspace(id: $id, input: $input) { id } }',
    { id: testWorkspaceId, input: { name: wsName, description: wsDesc, roleIds: [tempRoleId] } },
  );

  viewerId = (await adminGql(
    'mutation ($input: UserInput!) { createUser(input: $input) { id } }',
    { input: { username: viewerUser, displayName: 'Badge Viewer', roleIds: [tempRoleId] } },
  )).createUser.id;
  await adminGql(
    'mutation ($id: ID!, $password: String!) { setUserPassword(id: $id, password: $password) { id } }',
    { id: viewerId, password: viewerPass },
  );

  mateId = (await adminGql(
    'mutation ($input: UserInput!) { createUser(input: $input) { id } }',
    { input: { username: mateUser, displayName: 'Badge Mate', roleIds: [tempRoleId] } },
  )).createUser.id;
  await adminGql(
    'mutation ($id: ID!, $password: String!) { setUserPassword(id: $id, password: $password) { id } }',
    { id: mateId, password: matePass },
  );

  viewerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  page = await viewerContext.newPage();
  const viewerLogin = await page.request.post(`${BASE}/api/session`, {
    data: { username: viewerUser, password: viewerPass },
  });
  record(viewerLogin.ok(), `viewer signs in (${viewerLogin.status()})`);

  mateContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const matePage = await mateContext.newPage();
  const mateLogin = await matePage.request.post(`${BASE}/api/session`, {
    data: { username: mateUser, password: matePass },
  });
  record(mateLogin.ok(), `mate signs in (${mateLogin.status()})`);

  const gqlFor = (ctx) => async (query, variables = {}) => {
    const res = await ctx.request.post(`${BASE}/graphql`, { data: { query, variables } });
    const body = await res.json();
    if (body.errors?.length) throw new Error(JSON.stringify(body.errors));
    return body.data;
  };
  const viewerGql = gqlFor(viewerContext);
  const mateGql = gqlFor(mateContext);

  channelId = (await viewerGql(
    'mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }',
    { input: { workspaceId: testWorkspaceId, title: `zzBadgeRoom ${stamp.slice(-6)}`, people: [mateUser] } },
  )).createGroupChat.id;

  // Mate sends one plain message (no mention) -> default badge count stays 0
  await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: channelId, t: 'plain message without mention' },
  );

  await page.goto(`${BASE}/workspace/${testWorkspaceId}/issues`, { waitUntil: 'networkidle' });
  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="chat-sidebar-tab-notifications"]', { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(600);
  const noBadgeForPlain = (await page.locator('[data-testid="chat-sidebar-notifications-count"]').count()) === 0;
  record(noBadgeForPlain, 'default settings: plain channel message without mention does not show Notifications tab badge');

  // Mate mentions viewer -> Notifications tab badge and top-bar bell both show 1
  await mateGql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: channelId, t: `hey @${viewerUser} please check this` },
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="chat-sidebar-tab-notifications"]', { state: 'visible', timeout: 25_000 });
  const tabShows1 = await until(
    async () => (await page.locator('[data-testid="chat-sidebar-notifications-count"]').textContent())?.trim() === '1',
    10_000,
  );
  const bellShows1 = await until(
    async () => (await page.locator('[data-testid="notification-bell-count"]').textContent())?.trim() === '1',
    10_000,
  );
  record(tabShows1, 'Notifications tab badge shows 1 unread mention');
  record(bellShows1, 'top-bar notification bell shows 1 unread mention');

  // Enable "All channel messages" in Preferences -> both badges count each unread message once (2, NOT 3)
  await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="notification-badge-prefs"]', { state: 'visible', timeout: 20_000 });
  await page.locator('[data-testid="badge-pref-any-message"]').click();
  await page.getByTestId('save-bar').getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(500);

  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="chat-sidebar-tab-notifications"]', { state: 'visible', timeout: 25_000 });
  const tabShows2 = await until(
    async () => (await page.locator('[data-testid="chat-sidebar-notifications-count"]').textContent())?.trim() === '2',
    10_000,
  );
  const bellShows2 = await until(
    async () => (await page.locator('[data-testid="notification-bell-count"]').textContent())?.trim() === '2',
    10_000,
  );
  record(tabShows2, 'with All channel messages enabled, Notifications tab badge counts each unread message once (2)');
  record(bellShows2, 'with All channel messages enabled, top-bar bell counts each unread message once (2)');

  // Mark the channel read while its mention notification remains unread:
  // with Mentions & replies OFF and All channel messages ON -> BOTH badges must show 0;
  // re-enabling Mentions & replies -> BOTH badges must show 1 (#96).
  await viewerGql('mutation ($id: ID!) { markGroupChatRead(id: $id) { id } }', { id: channelId });
  await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="notification-badge-prefs"]', { state: 'visible', timeout: 20_000 });
  await page.locator('[data-testid="badge-pref-mentions"]').click();
  await page.getByTestId('save-bar').getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(500);

  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="chat-sidebar-tab-notifications"]', { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(500);
  const messagesOnlyZero =
    (await page.locator('[data-testid="chat-sidebar-notifications-count"]').count()) === 0 &&
    (await page.locator('[data-testid="notification-bell-count"]').count()) === 0;
  record(messagesOnlyZero, 'with read channel message + unread mention: All channel messages alone shows 0 when Mentions & replies is disabled');

  await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="notification-badge-prefs"]', { state: 'visible', timeout: 20_000 });
  await page.locator('[data-testid="badge-pref-mentions"]').click();
  await page.getByTestId('save-bar').getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(500);

  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="chat-sidebar-tab-notifications"]', { state: 'visible', timeout: 25_000 });
  const unionShows1 = await until(
    async () =>
      (await page.locator('[data-testid="chat-sidebar-notifications-count"]').textContent())?.trim() === '1' &&
      (await page.locator('[data-testid="notification-bell-count"]').textContent())?.trim() === '1',
    10_000,
  );
  record(unionShows1, 'with read channel message + unread mention: re-enabling Mentions & replies shows 1 in both badges');

  // Disable Mentions & replies and All channel messages (leaving Issues & tasks ON) -> both badges clear when no issues are unread
  await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="notification-badge-prefs"]', { state: 'visible', timeout: 20_000 });
  await page.locator('[data-testid="badge-pref-mentions"]').click();
  await page.locator('[data-testid="badge-pref-any-message"]').click();
  await page.getByTestId('save-bar').getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(500);

  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="chat-sidebar-tab-notifications"]', { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(500);
  const tabCleared = (await page.locator('[data-testid="chat-sidebar-notifications-count"]').count()) === 0;
  const bellCleared = (await page.locator('[data-testid="notification-bell-count"]').count()) === 0;
  record(tabCleared, 'disabling mentions and channel messages hides the Notifications tab badge');
  record(bellCleared, 'disabling mentions and channel messages hides the top-bar bell badge when no issue/task notifications exist');

  // Isolated unread issue comment: with Issues & tasks ON, BOTH badges show 1; disabling Issues & tasks hides BOTH
  const issue = (await viewerGql(
    'mutation ($w: ID!, $t: String!) { createIssue(input: { workspaceId: $w, title: $t }) { id number } }',
    { w: testWorkspaceId, t: `zzBadgeIssue ${stamp.slice(-6)}` },
  )).createIssue;
  issueId = issue.id;
  await mateGql(
    'mutation ($id: ID!, $c: String!) { commentOnIssue(id: $id, content: $c) { id } }',
    { id: issueId, c: 'unread issue comment for badge consistency' },
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="chat-sidebar-tab-notifications"]', { state: 'visible', timeout: 25_000 });
  const tabIssue1 = await until(
    async () => (await page.locator('[data-testid="chat-sidebar-notifications-count"]').textContent())?.trim() === '1',
    10_000,
  );
  const bellIssue1 = await until(
    async () => (await page.locator('[data-testid="notification-bell-count"]').textContent())?.trim() === '1',
    10_000,
  );
  record(tabIssue1 && bellIssue1, 'unread issue notification counts consistently as 1 in both Notifications tab badge and top-bar bell');

  await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="notification-badge-prefs"]', { state: 'visible', timeout: 20_000 });
  await page.locator('[data-testid="badge-pref-issues-tasks"]').click();
  await page.getByTestId('save-bar').getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(500);

  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="chat-sidebar-tab-notifications"]', { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(500);
  const bothClearedForIssue =
    (await page.locator('[data-testid="chat-sidebar-notifications-count"]').count()) === 0 &&
    (await page.locator('[data-testid="notification-bell-count"]').count()) === 0;
  record(bothClearedForIssue, 'disabling Issues & tasks hides both the Notifications tab badge and the top-bar bell');

  // Re-enable Issues & tasks and simulate the 50-item feed cap (myNotifications returns only read items while
  // myNotificationCounts.total > 0) -> opening the bell still calls readMyNotifications and clears BOTH badges (#96).
  await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="notification-badge-prefs"]', { state: 'visible', timeout: 20_000 });
  await page.locator('[data-testid="badge-pref-issues-tasks"]').click();
  await page.getByTestId('save-bar').getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(500);

  await page.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('myNotifications(')) {
      const answered = await route.fetch();
      const parsed = JSON.parse(await answered.text());
      for (const list of ['latest', 'unread']) {
        if (Array.isArray(parsed?.data?.[list])) parsed.data[list] = parsed.data[list].map((item) => ({ ...item, unread: false }));
      }
      return route.fulfill({ response: answered, body: JSON.stringify(parsed) }).catch(() => undefined);
    }
    return route.continue().catch(() => undefined);
  });

  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="notification-bell-count"]', { state: 'visible', timeout: 15_000 });
  await page.locator('button[aria-label^="Notifications"]').click();
  const clearedBeyondCap = await until(
    async () =>
      (await page.locator('[data-testid="notification-bell-count"]').count()) === 0 &&
      (await page.locator('[data-testid="chat-sidebar-notifications-count"]').count()) === 0,
    10_000,
  );
  record(clearedBeyondCap, 'opening the bell clears older unread notifications even when the list holds only read items');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
} catch (cause) {
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  const cleanupErrors = [];
  if (channelId !== null && viewerContext !== null) {
    await viewerContext.request.post(`${BASE}/graphql`, {
      data: { query: 'mutation ($id: ID!) { deleteGroupChat(id: $id) }', variables: { id: channelId } },
    }).then(async (r) => {
      const b = await r.json();
      if (b.errors?.length) cleanupErrors.push(JSON.stringify(b.errors));
    }).catch((e) => cleanupErrors.push(String(e)));
  }
  if (issueId !== null) {
    await adminGql('mutation ($id: ID!) { deleteIssue(id: $id) }', { id: issueId }).catch((e) => cleanupErrors.push(String(e)));
  }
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
    `temporary accounts disarmed and channel/workspace/role deleted (${cleanupErrors.join('; ') || 'clean'}; user rows removed on disposable DB teardown)`,
  );
  await finish(browser);
}
