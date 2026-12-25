/**
 * @all and @online in a channel (issue #46).
 *
 * - Typing @ offers @all and @online first, each with a line saying who it reaches - "everybody here (1)",
 *   "online now (1)" - and whether the agents answer in this channel.
 * - Choosing one writes it into the box; sent, it is drawn as a mention, in the mention colour, in the author's
 *   own bubble and in the other person's page, and says under the message who it reached.
 * - For the other member it is a mention for them: the "for me" highlight on the line, and a bell notification.
 *   The author is told of nothing.
 * - The channel's setting - "@all and @online also ask the agents here to answer", off by default - is on the
 *   members panel, is changed there, and the completion's line follows it.
 *
 * Makes its own channel and its own second person, as group-chat-reply-check does. No model: nobody answers.
 * The second person is left with no role and an unknown password.
 */
import { BASE, USER, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzGroupMention';
const MATE = 'zzgroupmentionmate';
const MATE_NAME = 'Group Mention Mate';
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
    await page.waitForTimeout(200);
  }
  return false;
}

const row = (on, text) => on.locator('[data-testid="group-chat-message"]', { hasText: text }).first();

await sweep();
let mateId;
let other;
try {
  mateId = await person();
  const group = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id groupMentionsAskAgents } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}`, people: [MATE] },
    })
  ).createGroupChat;
  record(group.groupMentionsAskAgents === false, 'a new channel has the setting off');

  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });

  other = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
  });
  const signedIn = await other.request.post(`${BASE}/api/session`, { data: { username: MATE, password: MATE_PASSWORD } });
  record(signedIn.ok(), `the second person signs in (${signedIn.status()})`);
  const matePage = await other.newPage();
  await matePage.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await matePage.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  // The page says it is there, and the stream is open: online now, which is what @online counts.
  await matePage.waitForTimeout(2500);
  const mateGraphql = async (query, variables = {}) => {
    const answer = await other.request.post(`${BASE}/graphql`, { data: { query, variables } });
    const body = await answer.json();
    if (body.errors) throw new Error(JSON.stringify(body.errors));
    return body.data;
  };
  const bellBefore = (await mateGraphql('{ myNotificationCount }')).myNotificationCount;
  const mineBefore = (await graphql('{ myNotificationCount }')).myNotificationCount;

  /* ------------------------------------------------ @ offers both */

  await page.click('[data-testid="group-chat-input"]');
  await page.keyboard.type('Heads up @');
  await page.waitForSelector('[data-testid="group-chat-mentions"]', { state: 'visible', timeout: 5_000 }).catch(() => undefined);
  /* The counts are read again as the menu opens, because who is online changes while a page sits there. */
  const readOptions = () =>
    page.locator('[data-testid="group-chat-mention"]').evaluateAll((all) =>
      all.map((one) => ({ group: one.getAttribute('data-group'), text: one.innerText.replace(/\s+/g, ' ').trim() })),
    );
  await until(async () => /online now \(1\)/.test((await readOptions())[1]?.text ?? ''), 8_000);
  const options = await readOptions();
  record(options[0]?.group === 'all' && options[1]?.group === 'online', `typing @ offers @all and @online first (${JSON.stringify(options.map((one) => one.text))})`);
  record(/@all\s*everybody here \(1\)/.test(options[0]?.text ?? ''), `@all says who it reaches ("${options[0]?.text}")`);
  record(/@online\s*online now \(1\)/.test(options[1]?.text ?? ''), `@online says who it reaches, the other person being here ("${options[1]?.text}")`);
  record(/agents do not answer/.test(options[0]?.text ?? ''), 'and says the agents do not answer in this channel, which is the default');
  record(options.some((one) => one.group === null && one.text.includes(`@${MATE}`)), 'the members are still offered after them');
  await page.screenshot({ path: shot('group-chat-group-mention-menu.png') });

  await page.keyboard.type('al');
  const narrowed = await page.locator('[data-testid="group-chat-mention"]').evaluateAll((all) => all.map((one) => one.getAttribute('data-group')));
  record(narrowed[0] === 'all' && !narrowed.includes('online'), `typing on narrows them (${JSON.stringify(narrowed)})`);
  await page.keyboard.press('Enter');
  const typed = await page.inputValue('[data-testid="group-chat-input"]');
  record(typed === 'Heads up @all ', `Enter writes the whole word in (now "${typed}")`);
  const tinted = await page.evaluate(() => [...document.querySelectorAll('[data-composer-mention]')].map((one) => one.textContent));
  record(tinted.join('|') === '@all', `and the box tints it as a mention (${JSON.stringify(tinted)})`);

  const words = `the build is red ${stamp}`;
  await page.keyboard.type(words);
  await page.keyboard.press('Enter');
  const said = `Heads up @all ${words}`;
  record(await until(async () => (await row(page, said).count()) > 0, 10_000), 'it is sent');

  /* ------------------------------------------------ drawn as a mention */

  const draw = (on) =>
    row(on, said).evaluate((message) => {
      const span = message.querySelector('[data-mention="all"]');
      if (!span) return null;
      const style = getComputedStyle(span);
      const plain = document.createElement('span');
      return {
        text: span.textContent,
        colour: style.color,
        background: style.backgroundColor,
        weight: style.fontWeight,
        mine: span.getAttribute('data-mine'),
        forMe: message.getAttribute('data-for-me'),
        reached: message.parentElement?.querySelector('[data-testid="group-chat-reached"]')?.textContent ?? message.nextElementSibling?.textContent ?? null,
        around: getComputedStyle(message).backgroundColor,
      };
    });
  const mine = await draw(page);
  record(mine?.text === '@all' && Number(mine.weight) >= 600 && mine.background !== 'rgba(0, 0, 0, 0)', `in the author's bubble @all is drawn as a mention (${JSON.stringify(mine)})`);
  record(mine?.forMe === null, 'and the author is not told it is "for me"');
  const reachedLine = await page.locator('[data-testid="group-chat-reached"]').first().innerText().catch(() => '');
  record(reachedLine.includes('@all') && reachedLine.includes(MATE_NAME), `under it, who it reached ("${reachedLine}")`);

  const theirs = await until(async () => (await row(matePage, said).count()) > 0, 10_000);
  record(theirs, 'the other person sees it, live');
  const seen = await draw(matePage);
  record(seen?.text === '@all' && seen.background !== 'rgba(0, 0, 0, 0)', `drawn as a mention for them too (${JSON.stringify(seen)})`);
  record(seen?.forMe === 'true', 'and highlighted "for me", as a mention of their own name is');
  const plain = await matePage.evaluate(() => {
    const one = document.querySelector('[data-testid="group-chat-message"][data-for-me="true"]');
    const other = [...document.querySelectorAll('[data-testid="group-chat-message"]')].find((entry) => entry.getAttribute('data-for-me') === null);
    return { highlighted: one ? getComputedStyle(one).borderTopColor : null, other: other ? getComputedStyle(other).borderTopColor : null };
  });
  record(plain.highlighted !== null, `the line carries the highlight (${JSON.stringify(plain)})`);
  await matePage.screenshot({ path: shot('group-chat-group-mention-for-me.png') });

  // Seen where it was said, it is not news any more (#85); one that comes while they are elsewhere is.
  const bell = () => mateGraphql('{ myNotifications(limit: 10) { kind says unread link } myNotificationCount }');
  record(await until(async () => (await bell()).myNotificationCount === bellBefore, 8_000), 'having read it in the channel, they have nothing waiting on their bell');
  const channelAddress = matePage.url();
  await matePage.goto('about:blank');
  const later = `still red ${stamp}`;
  await graphql('mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }', { id: group.id, text: `@all ${later}` });
  const about = (all) => all.myNotifications.find((one) => (one.says ?? '').includes(later));
  await until(async () => about(await bell()) !== undefined, 8_000);
  const found = await bell();
  const note = about(found);
  record(note !== undefined && note.unread === true && /@all/.test(note.says), `it is on their bell as unread (${JSON.stringify(note)})`);
  record(found.myNotificationCount === bellBefore + 1, `and counted (${bellBefore} -> ${found.myNotificationCount})`);
  record((await graphql('{ myNotificationCount }')).myNotificationCount === mineBefore, 'the author is told of nothing');
  await matePage.goto(channelAddress, { waitUntil: 'domcontentloaded' });
  await until(async () => (await row(matePage, later).count()) > 0, 10_000);

  /* ------------------------------------------------ the channel's setting */

  await page.click('[data-testid="group-chat-members-toggle"]');
  const box = page.locator('[data-testid="group-chat-mentions-ask-agents"]');
  await box.waitFor({ state: 'visible', timeout: 5_000 });
  record((await box.isChecked()) === false, 'the members panel has the setting, off');
  const label = await page.locator('[data-testid="group-chat-members"]').innerText();
  record(label.includes('@all and @online also ask the agents here to answer'), 'worded as the issue words it');
  await box.click();
  const on = await until(async () => (await graphql('query ($id: ID!) { groupChat(id: $id) { groupMentionsAskAgents } }', { id: group.id })).groupChat.groupMentionsAskAgents === true, 5_000);
  record(on, 'ticking it turns it on for the channel');
  // Whether a reply wakes an agent, beside it: on until somebody turns it off (alice #1062).
  const wake = page.locator('[data-testid="group-chat-replies-wake-agents"]');
  record(await wake.isChecked(), "replying to an agent's message asks it to answer: the setting is there, on");
  await page.screenshot({ path: shot('group-chat-settings.png') });
  await wake.click();
  const off = await until(async () => (await graphql('query ($id: ID!) { groupChat(id: $id) { repliesWakeAgents } }', { id: group.id })).groupChat.repliesWakeAgents === false, 5_000);
  // The box is drawn from the server's answer, which reaches the page a moment after the server has it.
  const drawnOff = await until(async () => !(await wake.isChecked()), 5_000);
  record(off && drawnOff, `and unticking it turns it off for the channel (the server: ${off ? 'off' : 'on'}, the box: ${drawnOff ? 'off' : 'on'})`);
  await page.click('[data-testid="group-chat-members-toggle"]');
  await page.click('[data-testid="group-chat-input"]');
  await page.keyboard.type(' @on');
  await page.waitForSelector('[data-testid="group-chat-mention"][data-group="online"]', { timeout: 5_000 });
  const hint = await page.locator('[data-testid="group-chat-mention"][data-group="online"]').innerText();
  record(/agents answer/.test(hint) && !/do not/.test(hint), `and the completion says the agents answer now ("${hint.replace(/\s+/g, ' ')}")`);
  await page.keyboard.press('Escape');

  // @online reaches the person whose channel is open, as @all did.
  await page.fill('[data-testid="group-chat-input"]', '');
  const online = `@online anybody about? ${stamp}`;
  await page.fill('[data-testid="group-chat-input"]', online);
  await page.keyboard.press('Enter');
  record(await until(async () => (await row(matePage, online).count()) > 0, 10_000), 'the other person, here, is reached by @online');
  const reachedOnline = await graphql('query ($id: ID!) { groupChatMessages(id: $id) { content groupMention reached { username } } }', { id: group.id });
  const last = reachedOnline.groupChatMessages.find((one) => one.content === online);
  record(last?.groupMention === 'ONLINE' && last.reached.some((one) => one.username === MATE), `and the server kept who (${JSON.stringify(last)})`);

  await box.waitFor({ state: 'detached', timeout: 100 }).catch(() => undefined);
} finally {
  await sweep().catch(() => undefined);
  if (mateId !== undefined) {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id: mateId, input: { displayName: MATE_NAME, roleIds: [] } }).catch(
      () => undefined,
    );
    await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: `zz-${crypto.randomUUID()}` }).catch(() => undefined);
  }
  await other?.close().catch(() => undefined);
  await finish(browser);
}
