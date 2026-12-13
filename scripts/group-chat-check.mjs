/**
 * Group chats: the section above Recent, a group chat started from it, @ names
 * offered as they are typed, and two people seeing each other's lines live.
 *
 * - The Chat sidebar draws a "Group chats" section, above Recent, listing as
 *   many as the person chose in Preferences and the rest behind Show all.
 * - The + beside it starts one with another person in it, and opens it.
 * - Typing @ and a few letters offers the members; Enter puts the whole name in.
 * - What one person sends is drawn on the other's page without a reload, marked
 *   where it names them, and the answer comes back the same way.
 *
 * No model: nothing here asks an agent. The second person is an internal user
 * the check makes for itself, so it needs nothing of the installation but an
 * administrator to sign in as.
 */
import { BASE, USER, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzGroupCheck';
const MATE = 'zzgroupmate';
// Made for this run and never written down, so the second person cannot be signed in as once the check is over.
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;
const stamp = Date.now();

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

/* ----------------------------------------------------------- the fixture */

async function sweep() {
  const found = await graphql('query ($w: ID!) { groupChats(workspaceId: $w) { id title } }', { w: WORKSPACE });
  for (const old of found.groupChats.filter((one) => one.title.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

/** The second person: an internal user holding the built-in administrator role, so it can open any workspace. */
let mateId;
async function mate() {
  const held = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: MATE })).users.find((one) => one.username === MATE);
  let id = held?.id;
  const roles = (await graphql('{ roles { id builtin } }')).roles;
  if (id !== undefined) {
    // Left with no role by the run before.
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', {
      id,
      input: { displayName: 'Group Mate', roleIds: roles.filter((one) => one.builtin).map((one) => one.id) },
    });
  } else {
    id = (
      await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', {
        input: { username: MATE, displayName: 'Group Mate', roleIds: roles.filter((one) => one.builtin).map((one) => one.id) },
      })
    ).createUser.id;
  }
  mateId = id;
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id, p: MATE_PASSWORD });
}

/** There is no deleting a user, so the second person is left holding no role and a password nobody knows. */
async function disarm() {
  if (mateId === undefined) return;
  await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', {
    id: mateId,
    input: { displayName: 'Group Mate', roleIds: [] },
  }).catch(() => undefined);
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: `zz-${crypto.randomUUID()}` }).catch(
    () => undefined,
  );
}

await sweep();
const before =
  (await graphql('query ($s: String) { users(search: $s) { username groupChatsShown } }', { s: USER })).users.find((one) => one.username === USER)
    ?.groupChatsShown ?? 5;
let other;
try {
await mate();
await graphql('mutation { setGroupChatsShown(count: 2) { groupChatsShown } }');
for (const at of [1, 2, 3]) {
  await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} listed ${at} ${stamp}` },
  });
}

/* -------------------------------------------------------- the section */

await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="group-chat-list"]', { timeout: 25_000 });
await page.waitForTimeout(800);

const layout = await page.evaluate(() => {
  const headers = [...document.querySelectorAll('button')].filter((one) => ['Group chats', 'Direct messages'].includes((one.textContent ?? '').trim()));
  const top = (name) => headers.find((one) => one.textContent.trim() === name)?.getBoundingClientRect().top ?? null;
  return { groups: top('Group chats'), recent: top('Direct messages') };
});
record(layout.groups !== null, 'the Chat sidebar draws a Group chats section');
record(layout.recent === null || layout.groups < layout.recent, `and it is above Recent (${layout.groups} < ${layout.recent})`);

const listed = await page.locator('[data-testid="group-chat-row"]').count();
const mine = await page.locator('[data-testid="group-chat-row"]', { hasText: PREFIX }).count();
record(listed === 2 && mine === 2, `it lists as many as Preferences says, two, of the three there are (drew ${listed})`);
const showAll = page.locator('[data-testid="group-chats-show-all"]');
record((await showAll.count()) === 1, 'and offers Show all for the rest');
await showAll.click();
record((await page.locator('[data-testid="group-chat-row"]', { hasText: PREFIX }).count()) === 3, 'which draws all three');

/* ------------------------------------------------ starting one with + */

await page.click('[data-testid="new-group-chat-button"]');
await page.waitForSelector('[data-testid="new-group-chat-title"]', { state: 'visible', timeout: 10_000 });
const title = `${PREFIX} talk ${stamp}`;
await page.fill('[data-testid="new-group-chat-title"]', title);
await page.waitForSelector(`[data-testid="new-group-chat-person"][data-username="${MATE}"]`, { timeout: 10_000 });
await page.check(`[data-testid="new-group-chat-person"][data-username="${MATE}"]`);
await page.click('[data-testid="new-group-chat-create"]');
await page.waitForURL(/\/chat\/group\/\d+/, { timeout: 15_000 });
const groupId = /\/chat\/group\/(\d+)/.exec(page.url())[1];
await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 15_000 });
record((await page.locator('[data-testid="group-chat-title"]').textContent())?.trim() === title, 'the + starts a group chat and opens it');

// Drawn as a one-to-one chat is: a title bar ruled off the conversation, and the same composer box.
const drawnAs = await page.evaluate(() => {
  const bar = document.querySelector('[data-testid="group-chat-title"]')?.closest('header');
  const box = document.querySelector('[data-testid="group-chat-input"]')?.parentElement;
  const send = document.querySelector('[data-testid="group-chat-send"]');
  const css = (el) => (el ? getComputedStyle(el) : null);
  return {
    barRule: css(bar)?.borderBottomStyle ?? null,
    barFill: css(bar)?.backgroundColor ?? null,
    pageFill: css(document.querySelector('[data-testid="group-chat"]'))?.backgroundColor ?? null,
    sendInsideBox: box !== null && send !== null && box.contains(send),
    boxClass: box?.className ?? '',
  };
});
record(drawnAs.barRule === 'solid' && drawnAs.barFill !== drawnAs.pageFill, `the name and Members sit in a title bar, not among the messages (${JSON.stringify(drawnAs)})`);
record(drawnAs.sendInsideBox && /composerBox/.test(drawnAs.boxClass), `the composer is the one-to-one chat's box, Send inside it (${drawnAs.boxClass})`);
const flush = await page.evaluate(() => {
  const bar = document.querySelector('[data-testid="group-chat-title"]')?.closest('header')?.getBoundingClientRect();
  const frame = document.querySelector('[data-testid="group-chat"]')?.parentElement?.getBoundingClientRect();
  return bar && frame ? { gapAbove: Math.round(bar.top - frame.top), left: Math.round(bar.left - frame.left), right: Math.round(frame.right - bar.right) } : null;
});
record(flush !== null && flush.gapAbove <= 1 && flush.left <= 1 && flush.right <= 1, `the title bar meets the top bar and the frame's sides, with no margin round it (${JSON.stringify(flush)})`);
await page.click('[data-testid="group-chat-members-toggle"]');
await page.waitForSelector('[data-testid="group-chat-members"]', { timeout: 5_000 }).catch(() => undefined);
const sizes = await page.evaluate(() => {
  const panel = document.querySelector('[data-testid="group-chat-members"]');
  const px = (el) => (el ? parseFloat(getComputedStyle(el).fontSize) : null);
  const pick = panel?.querySelector('button[aria-haspopup], [role="combobox"]');
  const button = [...(panel?.querySelectorAll('button') ?? [])].find((one) => (one.textContent ?? '').trim() === 'Add');
  return { pick: px(pick), button: px(button) };
});
record(sizes.pick !== null && sizes.button !== null && sizes.pick <= sizes.button + 1, `the Members panel's pickers are the size of its buttons (${JSON.stringify(sizes)})`);
await page.click('[data-testid="group-chat-members-toggle"]');
record(
  (await page.locator(`[data-testid="group-chat-row"][data-group-id="${groupId}"]`).count()) === 1,
  'and it is listed in the section',
);

/* --------------------------------------------- the other person, live */

other = await browser.newContext({
  viewport: { width: 1280, height: 860 },
  storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
});
const signedIn = await other.request.post(`${BASE}/api/session`, { data: { username: MATE, password: MATE_PASSWORD } });
record(signedIn.ok(), `the second person signs in (${signedIn.status()})`);
const matePage = await other.newPage();
await matePage.goto(`${BASE}/chat/group/${groupId}`, { waitUntil: 'domcontentloaded' });
await matePage.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
// Following has begun once the page has drawn; a moment for the stream to open.
await matePage.waitForTimeout(1500);

await page.click('[data-testid="group-chat-input"]');
await page.keyboard.type('Hello @zzgroup');
await page.waitForSelector('[data-testid="group-chat-mentions"]', { state: 'visible', timeout: 5_000 }).catch(() => undefined);
const offered = await page.locator('[data-testid="group-chat-mentions"]').innerText().catch(() => '');
record(offered.includes(`@${MATE}`), `typing @ offers the members by name (offered "${offered.replace(/\s+/g, ' ')}")`);
await page.keyboard.press('Enter');
const typed = await page.inputValue('[data-testid="group-chat-input"]');
record(typed === `Hello @${MATE} `, `Enter puts the whole name in (now "${typed}")`);
await page.keyboard.type('are you there?');
await page.keyboard.press('Enter');

const heard = await matePage
  .waitForSelector(`[data-testid="group-chat-message"][data-for-me="true"]:has-text("Hello @${MATE} are you there?")`, { timeout: 10_000 })
  .then(() => true)
  .catch(() => false);
record(heard, "the other person's page draws the line without a reload, marked as naming them");

await matePage.fill('[data-testid="group-chat-input"]', 'Here, and reading.');
await matePage.keyboard.press('Enter');
const answered = await page
  .waitForSelector(`[data-testid="group-chat-message"][data-author="${MATE}"]:has-text("Here, and reading.")`, { timeout: 10_000 })
  .then(() => true)
  .catch(() => false);
record(answered, 'and the answer comes back to the first page the same way');
await page.screenshot({ path: shot('group-chat.png') });

} finally {
  /* ------------------------------------------------------------ tidy up */
  // Put back whatever happened above, a throw included: the next run reads this as how it was.
  await graphql('mutation ($c: Int!) { setGroupChatsShown(count: $c) { groupChatsShown } }', { c: before }).catch(() => undefined);
  await sweep().catch(() => undefined);
  await disarm();
  await other?.close().catch(() => undefined);
  await finish(browser);
}
