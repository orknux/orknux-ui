/**
 * Channels (group chats): the section above Chats, a channel started from it, @ names
 * offered as they are typed, and two people seeing each other's lines live.
 *
 * - The Chat sidebar draws a "Channels" section, above Chats, listing as
 *   many as the person chose in Preferences and the rest behind Show all.
 * - The + beside it starts one with another person in it, and opens it.
 * - Typing @ and a few letters offers the members; Enter puts the whole name in.
 * - What one person sends is drawn on the other's page without a reload, marked
 *   where it names them, and the answer comes back the same way.
 * - While the reader is in another channel, a message in this one raises its
 *   unread badge in the sidebar within seconds, without a reload.
 * - The group chat sits where a direct message does: the same title bar
 *   position, message column and composer box, measured against one at two
 *   window sizes.
 * - @ also offers people of the workspace who are not in it yet, marked as an
 *   invitation and as a Person; choosing one adds them, then names them.
 * - The Members panel adds through one search field whose rows say Person or
 *   Agent, and its member rows say the same.
 * - The sidebar leaves room between Channels and Chats.
 * - What happens in a channel is said in it, quietly between the messages: a
 *   new one opens on "… started the channel" rather than a blank, the people it
 *   was started with are "… added …", and somebody added later is drawn as it
 *   happens on every page open on it. The header counts in proper plurals -
 *   "1 person", "2 people".
 *
 * No model: nothing here asks an agent. The second person is an internal user
 * the check makes for itself, so it needs nothing of the installation but an
 * administrator to sign in as.
 */
import { BASE, USER, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzGroupCheck';
const MATE = 'zzgroupmate';
/** Somebody of the workspace who is not in the group chat: what @ and the Members panel invite. */
const GUEST = 'zzgroupguest';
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
let guestId;
async function mate() {
  mateId = await person(MATE, 'Group Mate');
  guestId = await person(GUEST, 'Group Guest');
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: MATE_PASSWORD });
}

/** An internal user by [username], made or given back the built-in roles a run before took away. */
async function person(username, displayName) {
  const held = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: username })).users.find((one) => one.username === username);
  let id = held?.id;
  const roles = (await graphql('{ roles { id builtin } }')).roles;
  if (id !== undefined) {
    // Left with no role by the run before.
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', {
      id,
      input: { displayName, roleIds: roles.filter((one) => one.builtin).map((one) => one.id) },
    });
  } else {
    id = (
      await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', {
        input: { username, displayName, roleIds: roles.filter((one) => one.builtin).map((one) => one.id) },
      })
    ).createUser.id;
  }
  return id;
}

/** There is no deleting a user, so the people made here are left holding no role and a password nobody knows. */
async function disarm() {
  for (const [id, displayName] of [[mateId, 'Group Mate'], [guestId, 'Group Guest']]) {
    if (id === undefined) continue;
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', {
      id,
      input: { displayName, roleIds: [] },
    }).catch(() => undefined);
    await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id, p: `zz-${crypto.randomUUID()}` }).catch(
      () => undefined,
    );
  }
}

await sweep();
const before =
  (await graphql('query ($s: String) { users(search: $s) { username groupChatsShown } }', { s: USER })).users.find((one) => one.username === USER)
    ?.groupChatsShown ?? 5;
let other;
try {
await mate();
await graphql('mutation { setGroupChatsShown(count: 2) { groupChatsShown } }');
const listedIds = [];
for (const at of [1, 2, 3]) {
  const made = await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} listed ${at} ${stamp}` },
  });
  listedIds.push(made.createGroupChat.id);
}

/** The line under a channel's name that counts who is in it. */
const subtitleOf = (on) => on.locator('header [class*="subtitle"]').first().innerText().catch(() => '');
/** The notices drawn in the conversation, as their text. */
const noticesOn = (on) => on.locator('[data-testid="group-chat-notice"]').allInnerTexts().catch(() => []);

/* ------------------------------------- a fresh channel is not blank */

await page.goto(`${BASE}/chat/group/${listedIds[0]}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
await page.waitForTimeout(800);
const alone = await subtitleOf(page);
record(/^1 person, 0 agents$/.test(alone.trim()), `a channel of one says "1 person, 0 agents" ("${alone.trim()}")`);
const fresh = await noticesOn(page);
record(fresh.length === 1 && /started the channel/.test(fresh[0]), `a new channel opens on the line saying who started it (${JSON.stringify(fresh)})`);
const blank = await page.locator('[data-testid="group-chat-messages"]').innerText().catch(() => '');
record(!/Nothing has been said yet/.test(blank), `and not on "Nothing has been said yet" (${JSON.stringify(blank.replace(/\s+/g, ' ').slice(0, 160))})`);
const quiet = await page.evaluate(() => {
  const line = document.querySelector('[data-testid="group-chat-notice"]');
  if (!line) return null;
  const css = getComputedStyle(line);
  const log = line.closest('[data-testid="group-chat-messages"]').getBoundingClientRect();
  const box = line.getBoundingClientRect();
  const pad = parseFloat(getComputedStyle(line.closest('[data-testid="group-chat-messages"]')).paddingLeft) || 0;
  const hint = line.parentElement.querySelector('p:not([data-testid="group-chat-notice"])');
  return {
    align: css.textAlign,
    size: parseFloat(css.fontSize),
    // From where the conversation's content starts: a notice sits on the left, as the messages do, not centred.
    left: Math.abs(box.left - (log.left + pad)),
    hintLeft: hint ? Math.abs(hint.getBoundingClientRect().left - (log.left + pad)) : 0,
    // Set apart from a message: an outline, a fill of its own and the info mark.
    border: parseFloat(css.borderTopWidth) || 0,
    filled: css.backgroundColor !== 'rgba(0, 0, 0, 0)' && css.backgroundColor !== 'transparent',
    mark: line.querySelector('[data-notice-mark]') !== null,
  };
});
record(quiet !== null && quiet.size <= 13 && quiet.left <= 2 && quiet.hintLeft <= 2 && quiet.align !== 'center',
  `drawn quietly: small and on the left where the messages start (${JSON.stringify(quiet)})`);
record(quiet !== null && quiet.border >= 1 && quiet.filled && quiet.mark,
  `and set apart from a message - outlined, filled, with the info mark (${JSON.stringify(quiet)})`);

/* -------------------------------------------------------- the section */

await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="group-chat-list"]', { timeout: 25_000 });
await page.waitForTimeout(800);

const layout = await page.evaluate(() => {
  // The section headings, not the Chats tab above them (alice #985).
  const headers = [...document.querySelectorAll('button:not([role="tab"])')].filter((one) => ['Channels', 'Chats'].includes((one.textContent ?? '').trim()));
  const top = (name) => headers.find((one) => one.textContent.trim() === name)?.getBoundingClientRect().top ?? null;
  return { groups: top('Channels'), recent: top('Chats') };
});
record(layout.groups !== null, 'the Chat sidebar draws a Channels section');
record(layout.recent === null || layout.groups < layout.recent, `and it is above Chats (${layout.groups} < ${layout.recent})`);
// Room between the end of one section and the next one's header, so the two lists do not read as one.
const between = await page.evaluate(() => {
  const list = document.querySelector('[data-testid="group-chat-list"]');
  const dm = [...document.querySelectorAll('button:not([role="tab"])')].find((one) => (one.textContent ?? '').trim() === 'Chats')?.parentElement;
  return list && dm ? Math.round(dm.getBoundingClientRect().top - list.getBoundingClientRect().bottom) : null;
});
record(between !== null && between >= 20, `there is room between Channels and the Chats header (${between}px, at least 20: the 12 of any two rows was what read as one list)`);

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
await page.waitForSelector('[data-testid="group-chat-notice"]', { timeout: 10_000 }).catch(() => undefined);
const started = await noticesOn(page);
record(
  started.length === 2 && /started the channel/.test(started[0]) && /added Group Mate/.test(started[1]),
  `it opens saying it was started, and who it was started with (${JSON.stringify(started)})`,
);
const two = await subtitleOf(page);
record(/^2 people, 0 agents$/.test(two.trim()), `a channel of two says "2 people, 0 agents" ("${two.trim()}")`);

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

/*
 * Laid out as a direct message is, measured against one at the same window size: the title bar, the column the
 * lines are drawn in, and the composer's box - where it starts, how wide it is, and how far it sits from the bottom.
 */
const geometry = () =>
  page.evaluate(() => {
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), width: Math.round(r.width), top: Math.round(r.top), fromBottom: Math.round(window.innerHeight - r.bottom) };
    };
    const group = document.querySelector('[data-testid="group-chat"]') !== null;
    const input = document.querySelector(group ? '[data-testid="group-chat-input"]' : 'form textarea');
    const composer = input?.closest('[class*="composerBox"]') ?? null;
    return {
      bar: box(group ? document.querySelector('[data-testid="group-chat-title"]')?.closest('header') : document.querySelector('[class*="_titleBar_"]')),
      column: box(group ? document.querySelector('[data-testid="group-chat-messages"]') : document.querySelector('[class*="_log_"]')),
      composer: box(composer),
      form: box(composer?.closest('form')),
    };
  });
const near = (a, b) => a !== null && b !== null && Object.keys(a).every((key) => Math.abs(a[key] - b[key]) <= 2);
const dmChat = (await graphql('query ($w: ID!) { chatSessions(workspaceId: $w) { id } }', { w: WORKSPACE })).chatSessions[0];
record(dmChat !== undefined, 'the workspace has a direct message to measure the group chat against');
for (const [width, height] of [[2000, 1000], [1440, 900]]) {
  if (dmChat === undefined) break;
  await page.setViewportSize({ width, height });
  await page.goto(`${BASE}/chat/${dmChat.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('form textarea', { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(800);
  const dm = await geometry();
  await page.screenshot({ path: shot(`group-chat-dm-${width}.png`) });
  await page.goto(`${BASE}/chat/group/${groupId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(800);
  const grp = await geometry();
  await page.screenshot({ path: shot(`group-chat-group-${width}.png`) });
  record(near(grp.composer, dm.composer) && near(grp.form, dm.form), `at ${width}x${height} the composer's box sits exactly where a direct message's does (group ${JSON.stringify(grp.composer)}, dm ${JSON.stringify(dm.composer)})`);
  record(near({ left: grp.column?.left, width: grp.column?.width }, { left: dm.column?.left, width: dm.column?.width }), `and the lines are drawn in the same column (group ${JSON.stringify(grp.column)}, dm ${JSON.stringify(dm.column)})`);
  record(near({ left: grp.bar?.left, width: grp.bar?.width, top: grp.bar?.top }, { left: dm.bar?.left, width: dm.bar?.width, top: dm.bar?.top }), `under a title bar where a direct message has its own (group ${JSON.stringify(grp.bar)}, dm ${JSON.stringify(dm.bar)})`);
}
await page.setViewportSize({ width: 1440, height: 900 });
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
// Somebody who is not in it yet is offered too, said to be an invitation and a person; choosing them adds them.
await page.keyboard.type('and @zzgroupgu');
await page.waitForSelector('[data-testid="group-chat-mentions"]', { state: 'visible', timeout: 5_000 }).catch(() => undefined);
const invite = page.locator(`[data-testid="group-chat-mention"][data-invite="true"]`, { hasText: GUEST });
const inviteText = (await invite.innerText().catch(() => '')).replace(/\s+/g, ' ');
record(/invite/i.test(inviteText) && /Person/.test(inviteText), `@ offers somebody not in it yet, marked as an invitation and a Person ("${inviteText}")`);
await page.keyboard.press('Enter');
// Adding somebody lets them read the whole channel, so it is asked first.
const asking = page.locator('dialog[open]').filter({ hasText: /Add to channel|Dodaj do kanału/ });
const asked = await asking.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false);
const beforeYes = (await graphql('query ($id: ID!) { groupChat(id: $id) { members { username } } }', { id: groupId })).groupChat?.members ?? [];
record(asked && !beforeYes.some((one) => one.username === GUEST), `choosing them asks first, and adds nobody until answered (asked ${asked})`);
await asking.getByRole('button', { name: /^(Add|Dodaj)$/ }).click().catch(() => undefined);
const invited = await page
  .waitForFunction((guest) => document.querySelector('[data-testid="group-chat-input"]')?.value.endsWith(`@${guest} `), GUEST, { timeout: 10_000 })
  .then(() => true)
  .catch(() => false);
const membersNow = (await graphql('query ($id: ID!) { groupChat(id: $id) { members { username } } }', { id: groupId })).groupChat?.members ?? [];
record(invited && membersNow.some((one) => one.username === GUEST), `choosing them adds them to the group chat and names them (now "${await page.inputValue('[data-testid="group-chat-input"]')}")`);
// Said in the conversation, on the page that did it and live on the other person's, with no reload.
const addedLine = '[data-testid="group-chat-notice"]:has-text("added Group Guest")';
const addedHere = await page.waitForSelector(addedLine, { timeout: 10_000 }).then(() => true, () => false);
const addedThere = await matePage.waitForSelector(addedLine, { timeout: 10_000 }).then(() => true, () => false);
record(addedHere && addedThere, `adding somebody draws "… added Group Guest" on both people's pages as it happens (here ${addedHere}, there ${addedThere})`);
const three = await subtitleOf(matePage);
record(/^3 people, 0 agents$/.test(three.trim()), `and the other page's header counts them ("${three.trim()}")`);
await page.fill('[data-testid="group-chat-input"]', `Hello @${MATE} `);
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

/* ------------------------------------------------ the Members panel */

await page.click('[data-testid="group-chat-members-toggle"]');
await page.waitForSelector('[data-testid="group-chat-members"]', { timeout: 5_000 }).catch(() => undefined);
const guestRow = page.locator('[data-testid="group-chat-member"]', { hasText: 'Group Guest' });
record(/Person/.test((await guestRow.innerText().catch(() => '')) ?? ''), 'a member row says it is a Person');
await guestRow.getByRole('button', { name: 'Remove' }).click().catch(() => undefined);
await page.waitForFunction(() => ![...document.querySelectorAll('[data-testid="group-chat-member"]')].some((one) => one.textContent?.includes('Group Guest')), null, { timeout: 10_000 }).catch(() => undefined);
const search = page.locator('[data-testid="group-chat-add-search"]');
record((await search.count()) === 1 && (await page.locator('[data-testid="group-chat-members"] [role="combobox"], [data-testid="group-chat-members"] button[aria-haspopup]').count()) === 0, 'the panel adds through one search field, not pickers');
await search.click().catch(() => undefined);
await page.waitForTimeout(500);
const agentOffered = await page.locator('[data-testid="group-chat-candidate"][data-kind="AGENT"]').first().innerText().catch(() => null);
const agentsThere = (await graphql('query ($w: ID!) { groupChatCandidates(workspaceId: $w) { agents { usable } } }', { w: WORKSPACE })).groupChatCandidates.agents.some((one) => one.usable);
record(!agentsThere || /Agent/.test(agentOffered ?? ''), `an agent it offers says it is an Agent (${agentsThere ? JSON.stringify(agentOffered) : 'none in the workspace'})`);
await search.fill('zzgroupgu').catch(() => undefined);
const guestOffered = page.locator('[data-testid="group-chat-candidate"][data-kind="PERSON"]', { hasText: GUEST });
const guestText = (await guestOffered.innerText().catch(() => '')).replace(/\s+/g, ' ');
const offeredRows = await page.locator('[data-testid="group-chat-candidate"]').count();
record(/Person/.test(guestText) && offeredRows === 1, `typing filters the workspace's people to the one meant, said to be a Person ("${guestText}", ${offeredRows} row(s))`);
await guestOffered.click().catch(() => undefined);
const added = await guestRow.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true).catch(() => false);
record(added, 'clicking the row adds them');

// Arrow keys, filter reset, Enter and empty-filter Enter (#425).
await guestRow.getByRole('button', { name: 'Remove' }).click().catch(() => undefined);
await page.waitForFunction(() => ![...document.querySelectorAll('[data-testid="group-chat-member"]')].some((one) => one.textContent?.includes('Group Guest')), null, { timeout: 10_000 }).catch(() => undefined);
await search.fill('').catch(() => undefined);
await search.click().catch(() => undefined);
await page.waitForSelector('[data-testid="group-chat-candidate"]', { timeout: 5_000 }).catch(() => undefined);
const totalCandidates = await page.locator('[data-testid="group-chat-candidate"]').count();
record((await search.getAttribute('aria-controls')) === 'group-chat-candidates', 'aria-controls references the candidate listbox');
await search.press('ArrowDown');
if (totalCandidates >= 2) {
  const secondActive = await page.locator('[data-testid="group-chat-candidate"]').nth(1).getAttribute('data-active');
  const secondDesc = await search.getAttribute('aria-activedescendant');
  record(secondActive === 'true' && secondDesc === 'group-chat-candidate-1', `ArrowDown moves highlight and aria-activedescendant to option 1 (${secondDesc})`);
  await search.press('ArrowUp');
  const firstActive = await page.locator('[data-testid="group-chat-candidate"]').nth(0).getAttribute('data-active');
  const firstDesc = await search.getAttribute('aria-activedescendant');
  record(firstActive === 'true' && firstDesc === 'group-chat-candidate-0', `ArrowUp moves highlight and aria-activedescendant back to option 0 (${firstDesc})`);
  await search.press('ArrowDown');
}
await search.fill('no-such-member-xyz-425');
await page.waitForTimeout(150);
const emptyDesc = await search.getAttribute('aria-activedescendant');
record(emptyDesc === null, `filtering to zero matches clears aria-activedescendant (${emptyDesc})`);
const memberCountBeforeEmptyEnter = await page.locator('[data-testid="group-chat-member"]').count();
await search.press('Enter');
await page.waitForTimeout(300);
const memberCountAfterEmptyEnter = await page.locator('[data-testid="group-chat-member"]').count();
record(memberCountAfterEmptyEnter === memberCountBeforeEmptyEnter, 'Enter with no matching candidate adds nobody');
await search.fill('zzgroupgu');
await page.waitForTimeout(150);
const filteredActive = await page.locator('[data-testid="group-chat-candidate"]').first().getAttribute('data-active');
const filteredDesc = await search.getAttribute('aria-activedescendant');
record(filteredActive === 'true' && filteredDesc === 'group-chat-candidate-0', `filtering resets highlight and aria-activedescendant to option 0 (${filteredDesc})`);
await search.press('Enter');
const addedByEnter = await guestRow.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true).catch(() => false);
record(addedByEnter, 'Enter adds the currently highlighted match');
await page.screenshot({ path: shot('group-chat-members.png') });
await page.click('[data-testid="group-chat-members-toggle"]');

/* ------------------------------------- unread, while reading elsewhere */

// Only the open channel is followed live; another's count used to reach the sidebar on the minute's poll, ~57 s late.
await page.goto(`${BASE}/chat/group/${listedIds[0]}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
await page.waitForTimeout(1500);
const unreadRow = page.locator(`[data-testid="group-chat-row"][data-group-id="${groupId}"]`);
record((await unreadRow.locator('[data-testid="group-chat-unread"]').count()) === 0, 'the channel just read has no unread badge');
const postedAt = Date.now();
await matePage.fill('[data-testid="group-chat-input"]', `While you were away ${stamp}`);
await matePage.keyboard.press('Enter');
const badged = await unreadRow.locator('[data-testid="group-chat-unread"]').waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
const after = Date.now() - postedAt;
const badge = badged ? (await unreadRow.locator('[data-testid="group-chat-unread"]').innerText()).trim() : null;
record(badged && after <= 8_000 && badge === '1', `another member's message raises the sidebar's unread badge within seconds, with no reload (${badge ?? 'none'} after ${after} ms)`);
await page.screenshot({ path: shot('group-chat-unread-live.png') });

} finally {
  /* ------------------------------------------------------------ tidy up */
  // Put back whatever happened above, a throw included: the next run reads this as how it was.
  await graphql('mutation ($c: Int!) { setGroupChatsShown(count: $c) { groupChatsShown } }', { c: before }).catch(() => undefined);
  await sweep().catch(() => undefined);
  await disarm();
  await other?.close().catch(() => undefined);
  await finish(browser);
}
