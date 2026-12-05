/**
 * In the desktop app, what the bell rings for while the window is in the
 * background becomes one system notification: the interface hands the app's
 * bridge `notify({ id, title, body, url })`, once per item, and not at all for
 * the page in front of somebody or with Desktop notifications switched off on
 * Preferences.
 *
 * The app is stood in for by its bridge, a recorder whose every other method
 * does nothing, as device-indicators-check does; whether the window is focused
 * is `document.hasFocus`, answered by the check. What rings the bell is real: a
 * second person - made for the run, and kept, since users cannot be removed -
 * opens an issue assigned to whoever the check signs in as, and comments on it.
 */
import { BASE, WORKSPACE, USER, open, record, finish, shot } from './suite/harness.mjs';

const FRIEND = 'notifyfriend';
const FRIEND_PASSWORD = 'Notify-friend-1-password';
const STAMP = Date.now().toString(36);

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

/* ------------------------------------------------------------------ people */

const { users } = await graphql(`query { users { id username roles { id } } }`);
const me = users.find((one) => one.username === USER);
if (me === undefined) throw new Error(`no user ${USER}`);
let friend = users.find((one) => one.username === FRIEND) ?? null;
if (friend === null) {
  friend = (
    await graphql(`mutation($input: UserInput!) { createUser(input: $input) { id username } }`, {
      input: { username: FRIEND, roleIds: me.roles.map((role) => role.id) },
    })
  ).createUser;
}
await graphql(`mutation($id: ID!, $password: String!) { setUserPassword(id: $id, password: $password) { id } }`, {
  id: friend.id,
  password: FRIEND_PASSWORD,
});

// The friend's own session, through the API alone.
const theirs = await browser.newContext();
const signedIn = await theirs.request.post(`${BASE}/api/session`, { data: { username: FRIEND, password: FRIEND_PASSWORD } });
if (!signedIn.ok()) throw new Error(`could not sign in as ${FRIEND}: ${signedIn.status()}`);
async function asFriend(query, variables) {
  const answer = await theirs.request.post(`${BASE}/graphql`, { data: { query, variables } });
  const body = await answer.json();
  if (body.errors !== undefined) throw new Error(JSON.stringify(body.errors));
  return body.data;
}

/* ---------------------------------------------------------------- the app */

await page.addInitScript(() => {
  window.__notices = [];
  window.__focused = false;
  window.orknuxDesktop = new Proxy(
    {},
    {
      get: (_, name) => {
        if (name === 'then') return undefined;
        if (name === 'notify') return (notice) => window.__notices.push(JSON.parse(JSON.stringify(notice)));
        return () => undefined;
      },
    },
  );
  document.hasFocus = () => window.__focused === true;
});

const notices = () => page.evaluate(() => window.__notices);
/** Asks the page to look now - leaving the window is one of the moments it looks - rather than wait out its beat. */
const look = () => page.evaluate(() => window.dispatchEvent(new Event('blur')));
/** Somewhere to be, its first look taken: what was there before is where things stand, not news. */
async function settle(path) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[aria-label^="Notifications"]', { timeout: 20_000 });
  await page.waitForTimeout(3_000);
}
async function waitFor(predicate, within = 20_000) {
  const until = Date.now() + within;
  while (Date.now() < until) {
    await look();
    await page.waitForTimeout(1_000);
    const held = await notices();
    if (predicate(held)) return held;
  }
  return notices();
}
/** How many of a kind the bell holds for this issue: a silence counts only where this went up, or it is an empty bell's. */
async function rung(issueNumber, kind) {
  const { myNotifications } = await graphql(`query { myNotifications(limit: 50) { kind issueNumber workspaceId } }`);
  return myNotifications.filter((item) => item.issueNumber === issueNumber && item.kind === kind && item.workspaceId === WORKSPACE).length;
}

/* ------------------------------------------ the window in the background */

await settle(`/workspace/${WORKSPACE}/issues`);
const title = `Notify check ${STAMP}`;
const { createIssue } = await asFriend(
  `mutation($input: IssueInput!) { createIssue(input: $input) { id number } }`,
  { input: { workspaceId: WORKSPACE, title, assigneeKind: 'USER', assigneeId: me.id } },
);
const issueUrl = `/workspace/${WORKSPACE}/issues/${createIssue.number}`;
const heard = await waitFor((held) => held.length > 0);
// Looked at again, twice: what was said is never said again.
await look();
await page.waitForTimeout(2_000);
await look();
await page.waitForTimeout(2_000);
const afterwards = await notices();
await page.screenshot({ path: shot('desktop-notifications-background.png') });
record(
  heard.length === 1 && afterwards.length === 1,
  heard.length === 1 && afterwards.length === 1
    ? 'an issue assigned while the window was in the background was said once'
    : `expected one notification, heard ${JSON.stringify(afterwards)}`,
);
const one = afterwards[0];
record(
  one !== undefined && one.url === issueUrl && one.title.includes(title) && one.body.includes(FRIEND),
  one !== undefined && one.url === issueUrl && one.title.includes(title)
    ? `it names the issue and who did it, and opens ${issueUrl}`
    : `it said ${JSON.stringify(one)}, not ${issueUrl} with "${title}" by ${FRIEND}`,
);

/* ---------------------------------------- the window focused, on the page */

await settle(issueUrl);
await page.evaluate(() => {
  window.__focused = true;
});
const commentsBefore = await rung(createIssue.number, 'COMMENT');
await asFriend(`mutation($id: ID!, $content: String!) { commentOnIssue(id: $id, content: $content) { id } }`, {
  id: createIssue.id,
  content: `A comment while you look, ${STAMP}`,
});
const whileLooking = await waitFor((held) => held.length > 0, 8_000);
const commentRung = (await rung(createIssue.number, 'COMMENT')) > commentsBefore;
record(
  commentRung && whileLooking.length === 0,
  !commentRung
    ? 'the comment never reached the bell, so the silence says nothing'
    : whileLooking.length === 0
      ? 'nothing is said about the page in front of somebody, in a focused window'
      : `the page in front of them was announced: ${JSON.stringify(whileLooking)}`,
);

/* -------------------------------------------- switched off on Preferences */

await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
const setting = page.getByTestId('desktop-notifications');
const drawn = await setting.waitFor({ timeout: 20_000 }).then(() => true, () => false);
record(drawn, drawn ? 'Preferences offers Desktop notifications in the desktop app' : 'Preferences draws no Desktop notifications switch');
if (drawn) {
  await setting.getByRole('radio', { name: 'Off' }).click();
  await page.locator('[class*="_pageSave_"]').click();
  await page.waitForTimeout(600);
}
await page.screenshot({ path: shot('desktop-notifications-preference.png') });

await settle(`/workspace/${WORKSPACE}/issues`);
await page.evaluate(() => {
  window.__focused = false;
});
const offBefore = await rung(createIssue.number, 'COMMENT');
await asFriend(`mutation($id: ID!, $content: String!) { commentOnIssue(id: $id, content: $content) { id } }`, {
  id: createIssue.id,
  content: `A comment while switched off, ${STAMP}`,
});
const whileOff = await waitFor((held) => held.length > 0, 8_000);
const offRung = (await rung(createIssue.number, 'COMMENT')) > offBefore;
record(
  offRung && whileOff.length === 0,
  !offRung
    ? 'the second comment never reached the bell, so the silence says nothing'
    : whileOff.length === 0
      ? 'nothing is said with the switch off'
      : `switched off and still said ${JSON.stringify(whileOff)}`,
);

// And off in a plain browser it is not there at all.
const plain = await open({ viewport: { width: 1440, height: 900 } });
await plain.page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
await plain.page.waitForSelector('#notifications', { timeout: 20_000 }).catch(() => {});
const inBrowser = await plain.page.getByTestId('desktop-notifications').count();
record(inBrowser === 0, inBrowser === 0 ? 'a browser is offered no Desktop notifications switch' : 'a browser draws the desktop switch');
await plain.browser.close();

// Put back, so the next run finds the switch as a person would.
if (drawn) {
  await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  await setting.waitFor({ timeout: 20_000 });
  await setting.getByRole('radio', { name: 'On' }).click();
  await page.locator('[class*="_pageSave_"]').click();
  await page.waitForTimeout(600);
}

await theirs.close();
await finish(browser);
