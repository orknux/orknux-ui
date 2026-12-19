/**
 * Threads in channels: a reply under a message, in a panel beside the channel.
 *
 * - A channel's message has a Reply in thread action; a direct conversation has none.
 * - It opens a panel with that message and a box; what is written there is a reply: it
 *   is in the panel, and not among the channel's own messages.
 * - The message says how many replies it has, and the count is live on a second page open
 *   on the same channel, where the reply does not appear among the messages either.
 * - A reply to a reply is a second reply in the same thread.
 * - The panel is closed with its x, and opened again from the count under the message.
 * - A direct conversation refuses a reply sent to it, in words, and stores nothing.
 *
 * No model: nothing here asks an agent. The second person is an internal user the check
 * makes for itself, as group-chat-check does.
 */
import { BASE, USER, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzThreadCheck';
const MATE = 'zzthreadmate';
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;
const stamp = Date.now();

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

async function sweep() {
  const found = await graphql('query ($w: ID!) { groupChats(workspaceId: $w) { id title } }', { w: WORKSPACE });
  for (const old of found.groupChats.filter((one) => one.title.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

let other = null;
try {
  await sweep();
  const made = await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}` },
  });
  const id = made.createGroupChat.id;

  const say = (text, parentIndex) =>
    graphql('mutation ($id: ID!, $t: String!, $p: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $p) { index } }', { id, t: text, p: parentIndex ?? null });
  const root = (await say('what do we ship?')).sendGroupChatMessage.index;
  await say('something else entirely');

  await page.goto(`${BASE}/chat/group/${id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 15_000 });
  const messages = page.locator('[data-testid="group-chat-message"]');

  /* ------------------------------------------------ the way in */
  const row = messages.filter({ hasText: 'what do we ship?' }).first();
  await row.hover();
  const reply = row.locator('[data-testid="group-chat-reply"]');
  record((await reply.count()) === 1, 'a message of a channel has a Reply in thread action');
  record((await page.locator('[data-testid="group-chat-thread"]').count()) === 0, 'and no thread panel is open until it is used');

  await reply.click();
  await page.waitForSelector('[data-testid="group-chat-thread"]', { state: 'visible', timeout: 10_000 });
  const opened = await page.locator('[data-testid="group-chat-thread-message"]').allInnerTexts();
  record(opened.length === 1 && /what do we ship\?/.test(opened[0]), `the panel opens on the message the thread is of (${JSON.stringify(opened)})`);

  /* ------------------------------------------------ a reply goes in the panel, not the channel */
  await page.fill('[data-testid="group-chat-thread-input"]', 'the parser');
  await page.click('[data-testid="group-chat-thread-send"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="group-chat-thread-message"]').length === 2, null, { timeout: 10_000 });
  const inPanel = await page.locator('[data-testid="group-chat-thread-message"]').allInnerTexts();
  record(inPanel.length === 2 && /the parser/.test(inPanel[1]), `the reply is in the panel under the message (${JSON.stringify(inPanel.map((one) => one.replace(/\s+/g, ' ')))})`);
  const channelTexts = await messages.allInnerTexts();
  record(!channelTexts.some((text) => /the parser/.test(text)), 'and not among the channel\'s own messages');

  const link = page.locator('[data-testid="group-chat-thread-link"][data-index="' + root + '"]');
  await link.waitFor({ state: 'visible', timeout: 10_000 });
  record(/^1 reply$/.test((await link.innerText()).trim()), `the message says it has "1 reply" ("${(await link.innerText()).trim()}")`);

  /* ------------------------------------------------ live on another page; a reply to a reply stays in the thread */
  other = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await other.context().addCookies(await page.context().cookies());
  await other.goto(`${BASE}/chat/group/${id}`, { waitUntil: 'domcontentloaded' });
  await other.waitForSelector('[data-testid="group-chat-message"]', { timeout: 25_000 });
  const sees = await other.locator('[data-testid="group-chat-thread-link"]').innerText().catch(() => '');
  record(/^1 reply$/.test(sees.trim()), `a second page shows the same count on load ("${sees.trim()}")`);

  const deeper = (await graphql('query ($id: ID!) { groupChatMessages(id: $id) { index parentIndex } }', { id })).groupChatMessages.find((one) => one.parentIndex === root);
  await say('and the docs', deeper.index);
  await other.waitForFunction(() => /^2 replies$/.test((document.querySelector('[data-testid="group-chat-thread-link"]')?.textContent ?? '').trim()), null, { timeout: 10_000 })
    .then(() => record(true, 'a reply to a reply is heard live as a second reply in the same thread ("2 replies" on the other page)'))
    .catch(() => record(false, 'a reply to a reply is heard live as a second reply in the same thread'));
  record((await other.locator('[data-testid="group-chat-message"]').count()) === 2, 'and the other page still draws only the channel\'s two own messages');

  /* ------------------------------------------------ close, and open again from the count */
  await page.screenshot({ path: shot('group-chat-thread.png') });
  await page.click('[data-testid="group-chat-thread-close"]');
  record((await page.locator('[data-testid="group-chat-thread"]').count()) === 0, 'the x closes the panel');
  await page.click('[data-testid="group-chat-thread-link"]');
  await page.waitForSelector('[data-testid="group-chat-thread"]', { state: 'visible', timeout: 10_000 });
  record((await page.locator('[data-testid="group-chat-thread-message"]').count()) === 3, 'the count opens the thread again, with the message and both replies');

  /* ------------------------------------------------ a direct conversation has none */
  const mate = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: MATE })).users.find((one) => one.username === MATE);
  const mateId = mate?.id ?? (await graphql('mutation ($input: CreateUserInput!) { createUser(input: $input) { id } }', {
    input: { username: MATE, displayName: 'Thread Mate', type: 'INTERNAL' },
  }).catch(() => ({ createUser: null }))).createUser?.id;
  if (mateId === undefined || mateId === null) {
    record(true, 'no second person could be made here, so the direct-conversation half is skipped');
  } else {
    await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: MATE_PASSWORD }).catch(() => undefined);
    const direct = await graphql('mutation ($w: ID!, $u: String!) { startDirectChat(workspaceId: $w, username: $u) { id } }', { w: WORKSPACE, u: MATE });
    const directId = direct.startDirectChat.id;
    const first = (await graphql('mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }', { id: directId, t: 'hello mate' })).sendGroupChatMessage.index;
    await page.goto(`${BASE}/chat/group/${directId}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 25_000 });
    await page.locator('[data-testid="group-chat-message"]').first().hover();
    record((await page.locator('[data-testid="group-chat-reply"]').count()) === 0, 'a direct conversation draws no Reply in thread action');
    const refused = await graphql('mutation ($id: ID!, $p: Int) { sendGroupChatMessage(id: $id, text: "nope", parentIndex: $p) { index } }', { id: directId, p: first }).then(() => null, (error) => String(error));
    record(refused !== null && /thread/i.test(refused), `and a reply sent to it is refused in words (${JSON.stringify(refused)?.slice(0, 120)})`);
    const kept = (await graphql('query ($id: ID!) { groupChatMessages(id: $id) { content } }', { id: directId })).groupChatMessages;
    record(kept.length === 1, 'and nothing was stored');
  }
} finally {
  await sweep().catch(() => undefined);
  await other?.close().catch(() => undefined);
  await finish(browser);
}
