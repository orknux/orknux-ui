/**
 * Adding a member to a channel through @ keeps the caret where the mention went in (issue #119).
 *
 * Typing @ mid-sentence and choosing somebody who is not in the channel yet goes by the invite's
 * confirm dialog - a native modal one. While it is up the composer is inert, so the caret placement
 * the mention asked for was refused and thrown away, and the browser's own focus restoration after
 * the dialog closed put the caret at the start of the box: what was typed after the name went in
 * before it. The fix holds the placement for the run after the dialog closes.
 *
 * Asserted here:
 * - typing @ with a fresh person's name offers them with the invite tag, and choosing it opens the
 *   "Add to channel" dialog without writing the name into the box first;
 * - confirming adds the member and puts the name in the box where the token was typed, and the caret
 *   sits right after the inserted mention - what is typed next continues after it, not before it;
 * - cancelling puts nothing in the box and leaves what is typed after landing where it was;
 * - an ordinary member (already in) still places the caret directly, with no dialog.
 *
 * Makes its own channel and its own second person, as group-chat-group-mention-check does. No model:
 * nobody answers. The person is left in the workspace with no roles and an unknown password, so they
 * can sign in to nothing.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzMentionCaret';
const MATE = 'zzmentioncaretmate';
const MATE_NAME = 'Mention Caret Mate';
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;
const stamp = Date.now();

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

async function sweep() {
  const found = await graphql('query ($w: ID!) { groupChats(workspaceId: $w) { id title } }', { w: WORKSPACE });
  for (const old of found.groupChats.filter((one) => one.title.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

async function person() {
  const roles = (await graphql('{ roles { id builtin } }')).roles.filter((one) => one.builtin).map((one) => one.id);
  const held = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: MATE })).users.find((one) => one.username === MATE);
  let id = held?.id;
  if (id !== undefined) {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id, input: { displayName: MATE_NAME, roleIds: roles } });
  } else {
    id = (await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', { input: { username: MATE, displayName: MATE_NAME, roleIds: roles } })).createUser.id;
  }
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id, p: MATE_PASSWORD });
  return id;
}

async function until(what, ms) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

const INPUT = '[data-testid="group-chat-input"]';

/**
 * What the composer holds and where its caret is, read in the browser: the value, the selection,
 * and whether the box has the focus.
 */
const read = () =>
  page.evaluate((selector) => {
    const box = document.querySelector(selector);
    return box === null ? null : { value: box.value, caret: box.selectionStart, focused: document.activeElement === box };
  }, INPUT);

/**
 * Reads the group's members, so the assertions know the mention the member
 * was given - the page puts the name in as @mention, not as @display name.
 */
async function readMention() {
  const group = await graphql('query ($id: ID!) { groupChat(id: $id) { members { kind username name mention } } }', { id: GROUP_ID });
  return group.groupChat.members.find((one) => one.kind === 'PERSON' && one.username === MATE)?.mention ?? MATE;
}

let GROUP_ID;

/** Types ` @` and takes the mate from the menu, ending at the invite dialog (or, taken, back in the box). */
async function inviteThroughMenu(word, prefix) {
  const before = await read();
  await page.keyboard.type(` ${word} @`);
  await page.waitForSelector('[data-testid="group-chat-mentions"]', { state: 'visible', timeout: 5_000 });
  await page.keyboard.type(prefix);
  const offered = await until(
    async () =>
      (await page.locator('[data-testid="group-chat-mention"][data-invite="true"]', { hasText: `@${MATE}` }).count()) === 1,
    8_000,
  );
  record(offered, `@ offers the person who is not in the channel yet, tagged invite (${word} @${prefix}...)`);
  await page.keyboard.press('Enter');
  const dialogOpen = await until(async () => (await page.locator('dialog[open]').count()) === 1, 5_000);
  record(dialogOpen, 'choosing them asks before adding, in the invite dialog');
  record((await read())?.value === before?.value, `and nothing has been put in the box yet ("${(await read())?.value}")`);
  return before;
}

await sweep();
let mateId;
try {
  mateId = await person();
  const group = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}` },
    })
  ).createGroupChat;
  GROUP_ID = group.id;

  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(INPUT, { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(1200);

  /* ------------------------------- cancelled: nothing put in, caret unmoved */

  // Cancel must not put anything in the box, and what is typed after still lands where the caret was.
  // Asked for first: confirming would make the mate a member, and there would be nobody left to invite.
  await page.keyboard.type(' and');
  const cancelBefore = await read();
  const cancelled = await inviteThroughMenu('again', MATE);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await until(async () => (await page.locator('dialog[open]').count()) === 0, 5_000);
  record((await read())?.value === cancelBefore?.value, `cancelling leaves the box as it was ("${(await read())?.value}")`);
  await page.keyboard.type('!');
  record((await read())?.value === `${cancelled?.value}!`, `and typing goes where the caret was left ("${(await read())?.value}")`);
  await page.keyboard.press('Backspace');

  /* ------------------------------------- asked again, and this time added */

  await page.click(INPUT);
  await page.keyboard.press('End');
  await inviteThroughMenu('then', MATE);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const mention = await until(
    async () => {
      const taken = await readMention();
      return (await read())?.value?.includes(`@${taken} `) === true ? taken : null;
    },
    10_000,
  );
  record(mention !== null, `confirming adds the member and writes the mention in ("${(await read())?.value}")`);

  const placed = await read();
  const afterName = (placed?.value.indexOf(`@${mention} `) ?? -1) + mention.length + 2;
  record(placed?.focused === true, 'the composer has the focus back after the dialog closed');
  record(placed?.caret === afterName, `the caret sits right after the inserted mention (${placed?.caret}, not 0)`);

  await page.keyboard.type('?');
  const typed = await read();
  record(typed?.value.endsWith(`@${mention} ?`) === true, `what is typed next continues after the name ("${typed?.value}")`);

  /* ----------------------------------------- a member takes no dialog */

  // The mate is in the channel now, so @ names them directly: no dialog, caret after the name at once.
  await page.keyboard.type(' ping @');
  await page.waitForSelector('[data-testid="group-chat-mentions"]', { state: 'visible', timeout: 5_000 });
  await page.keyboard.type(MATE.slice(0, 6));
  await until(
    async () => (await page.locator('[data-testid="group-chat-mention"]', { hasText: `@${MATE_NAME}` }).count()) === 1,
    8_000,
  );
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const direct = await read();
  record(direct?.value.includes(`@${mention} `) === true, `a member is named without a dialog ("${direct?.value}")`);
  record((await page.locator('dialog[open]').count()) === 0, 'and no dialog was opened for one');
  const directAt = direct?.value.indexOf(`@${mention} `) ?? -1;
  record(
    directAt >= 0 && direct?.caret === directAt + mention.length + 2,
    `and the caret sits after them there too (${direct?.caret})`,
  );

  await page.screenshot({ path: shot('group-chat-mention-caret-placed.png') });
} finally {
  await sweep().catch(() => undefined);
  if (typeof mateId !== 'undefined') {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', {
      id: mateId,
      input: { displayName: MATE_NAME, roleIds: [] },
    }).catch(() => undefined);
    await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: `zz-${crypto.randomUUID()}` }).catch(
      () => undefined,
    );
  }
  await finish(browser);
}
