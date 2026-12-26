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
 * - cancelling keeps the typed @name in the box as it was typed, and what is typed after lands where
 *   the caret was;
 * - an ordinary member (already in) still places the caret directly, with no dialog.
 *
 * Makes its own channel and its own second person, named for this run's stamp so they can collide
 * with nothing - not with another run's, not with anybody's real ones. No model: nobody answers.
 * finally deletes this run's channel by its own id; the person is left in the workspace with no
 * roles and an unknown password, so they can sign in to nothing.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const stamp = Date.now();
const TITLE = `zzMentionCaret ${stamp}`;
const MATE = `zzmentioncaretmate${stamp}`;
// Short: the person stays on the users page, where language-check measures that no name is cut off.
const MATE_NAME = `Caret Mate ${String(stamp).slice(-4)}`;
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

/** Deletes the one channel this run made, by its own id - never anything else. */
async function sweep(groupId, cleanupErrors) {
  if (groupId) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: groupId }).catch((error) =>
      cleanupErrors.push(`deleteGroupChat: ${error?.message ?? error}`),
    );
  }
}

/** A role that opens the workspace but does not administer it: no admin role is ever granted. */
async function workspaceUserRole(workspaceId) {
  const workspace = await graphql(
    'query ($id: ID!) { workspace(id: $id) { roles { id name } adminRoles { id } } }',
    { id: workspaceId },
  );
  const admin = new Set(workspace.workspace.adminRoles.map((one) => one.id));
  const role = workspace.workspace.roles.find((one) => !admin.has(one.id));
  if (!role) throw new Error(`workspace ${workspaceId} has no non-admin role to grant`);
  return role.id;
}

async function person(workspaceId) {
  /* A fresh person per run: the username carries the stamp, so no existing account is ever
   * found, reused, or rewritten - the role and password set here are this run's own. The id
   * is assigned to the outer mateId the moment createUser answers, BEFORE the password is
   * set, so even a failure in setUserPassword still cleans the account up. */
  const roleIds = [await workspaceUserRole(workspaceId)];
  const created = (
    await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', {
      input: { username: MATE, displayName: MATE_NAME, roleIds },
    })
  ).createUser;
  mateId = created.id;
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: created.id, p: MATE_PASSWORD });
  return created.id;
}

/**
 * Waits until what() answers true, then says so - true/false only. Anything a probe
 * wants to keep it captures itself, in a variable of its own outside the callback.
 */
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
 * Answers null while the member is not in the group, so a wait on it cannot
 * pass before the membership is real.
 */
async function readMention() {
  const group = await graphql('query ($id: ID!) { groupChat(id: $id) { members { kind username name mention } } }', { id: GROUP_ID });
  return group.groupChat.members.find((one) => one.kind === 'PERSON' && one.username === MATE)?.mention ?? null;
}

let GROUP_ID;

/** Types ` @` and takes the mate from the menu, ending at the invite dialog (or, taken, back in the box). */
async function inviteThroughMenu(word, prefix) {
  await page.keyboard.type(` ${word} @`);
  await page.waitForSelector('[data-testid="group-chat-mentions"]', { state: 'visible', timeout: 5_000 });
  await page.keyboard.type(prefix);
  const offered = await until(
    async () =>
      (await page.locator('[data-testid="group-chat-mention"][data-invite="true"]', { hasText: `@${MATE}` }).count()) === 1,
    8_000,
  );
  record(offered, `@ offers the person who is not in the channel yet, tagged invite (${word} @${prefix}...)`);
  /* The draft as the dialog takes it: the typed @name is in the box, and cancel keeps it there. */
  const before = await read();
  await page.keyboard.press('Enter');
  const dialogOpen = await until(async () => (await page.locator('dialog[open]').count()) === 1, 5_000);
  record(dialogOpen, 'choosing them asks before adding, in the invite dialog');
  record((await read())?.value === before?.value, `and choosing them does not change the box ("${(await read())?.value}")`);
  return before;
}

let mateId;
const cleanupErrors = [];
try {
  await person(WORKSPACE); /* person() itself takes mateId, the moment createUser answers */
  const group = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: TITLE },
    })
  ).createGroupChat;
  GROUP_ID = group.id;

  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(INPUT, { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(1200);

  /* ------------------------- cancelled: the typed @name stays, caret unmoved */

  // Cancel keeps the typed @name in the box (it is not erased), and what is typed after still lands
  // where the caret was. Asked for first: confirming would make the mate a member, and there would
  // be nobody left to invite.
  await page.keyboard.type(' and');
  const cancelled = await inviteThroughMenu('again', MATE);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await until(async () => {
    if ((await page.locator('dialog[open]').count()) !== 0) return false;
    const now = await read();
    return now?.focused === true && now?.caret === cancelled?.caret;
  }, 5_000);
  record((await read())?.value === cancelled?.value, `cancelling keeps the typed @name in the box ("${(await read())?.value}")`);
  await page.keyboard.type('!');
  record((await read())?.value === `${cancelled?.value}!`, `and typing goes where the caret was left ("${(await read())?.value}")`);
  await page.keyboard.press('Backspace');

  /* ------------------------------------- asked again, and this time added */

  await page.click(INPUT);
  await page.keyboard.press('End');
  await inviteThroughMenu('then', MATE);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  let mention = null;
  // until() answers only true/false, so the callback captures the mention itself. It waits for the
  // membership to be confirmed (readMention asks the group) and for the newly inserted mention to
  // stand at the end of the draft - not anywhere in it, since the token the cancel left earlier
  // already contains the name.
  const added = await until(
    async () => {
      const taken = await readMention();
      const value = (await read())?.value ?? '';
      if (!taken || value.endsWith(`@${taken} `) !== true) return false;
      mention = taken;
      return true;
    },
    10_000,
  );
  record(added === true && mention !== null, `confirming adds the member and writes the mention in ("${(await read())?.value}")`);

  await until(async () => (await page.locator('dialog[open]').count()) === 0, 5_000);
  await page.waitForTimeout(100);
  const placed = await read();
  // last, not first: the cancel section above left the typed name in the box, so the mention text
  // occurs earlier too, and the caret belongs after the one just inserted.
  const at = mention === null ? -1 : (placed?.value.lastIndexOf(`@${mention} `) ?? -1);
  const afterName = at < 0 ? -1 : at + mention.length + 2;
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
    async () => (await page.locator('[data-testid="group-chat-mention"]', { hasText: `@${mention ?? MATE}` }).count()) === 1,
    8_000,
  );
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const direct = await read();
  record(direct?.value.includes(`@${mention} `) === true, `a member is named without a dialog ("${direct?.value}")`);
  record((await page.locator('dialog[open]').count()) === 0, 'and no dialog was opened for one');
  // last, not first: the mention added through the dialog above is still in the box, so it occurs
  // twice, and the caret belongs after the one just typed.
  const directAt = direct?.value.lastIndexOf(`@${mention} `) ?? -1;
  record(
    directAt >= 0 && direct?.caret === directAt + mention.length + 2,
    `and the caret sits after them there too (${direct?.caret})`,
  );

  await page.screenshot({ path: shot('group-chat-mention-caret-placed.png') });
} catch (cause) {
  /* Any unexpected exception must be a recorded failure, not a swallowed one: finish()
   * exits 0 when every recorded assertion passed, so an exception that never reached
   * record() would otherwise let finally() clean up and finish() exit 0 - a false pass. */
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  await sweep(GROUP_ID, cleanupErrors);
  if (typeof mateId !== 'undefined') {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', {
      id: mateId,
      input: { displayName: MATE_NAME, roleIds: [] },
    }).catch((error) => cleanupErrors.push(`updateUser: ${error?.message ?? error}`));
    await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: `zz-${crypto.randomUUID()}` }).catch(
      (error) => cleanupErrors.push(`setUserPassword: ${error?.message ?? error}`),
    );
  }
  record(cleanupErrors.length === 0, cleanupErrors.length === 0 ? 'cleanup (channel and person) succeeded' : `cleanup failed: ${cleanupErrors.join('; ')}`);
  await finish(browser);
}
