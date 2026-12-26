/**
 * Who has seen the replies in a channel's threads (issue #160): on until a member switches it off in the
 * members list: an eye under the newest reply each member has read, moving as they read on, never back.
 *
 * Makes its own channel and second person; the channel is deleted. No model.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzThreadSeen';
const MATE = 'zzthreadseenmate';
const MATE_PASSWORD = 'thread-New-mate-1';
const stamp = Date.now();
const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

async function until(what, ms = 8_000) {
  for (const stop = Date.now() + ms; Date.now() < stop; ) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(80);
  }
  return false;
}
async function person() {
  const roles = (await graphql('{ roles { id builtin } }')).roles.filter((one) => one.builtin).map((one) => one.id);
  const held = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: MATE })).users.find((one) => one.username === MATE);
  const id = held?.id ?? (await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', { input: { username: MATE, displayName: 'Mate Seen', roleIds: roles } })).createUser.id;
  await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id, input: { displayName: 'Mate Seen', roleIds: roles } });
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id, p: MATE_PASSWORD });
}

const SAY = 'mutation ($id: ID!, $t: String!, $p: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $p) { index } }';
let chatId = null;
let other = null;
try {
  await person();
  chatId = (await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', { input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}`, people: [MATE] } })).createGroupChat.id;
  other = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const signedIn = await other.request.post(`${BASE}/api/session`, { data: { username: MATE, password: MATE_PASSWORD } });
  record(signedIn.ok(), `the second person signs in (${signedIn.status()})`);
  const mine = async (t, p = null) => (await graphql(SAY, { id: chatId, t, p })).sendGroupChatMessage.index;

  const asked = await mine('What do we ship on Friday?');
  const first = await mine('The parser, I think.', asked);
  const second = await mine('And the notes.', asked);
  const elsewhere = await mine('Something else.');
  await mine('Under something else.', elsewhere);

  const READ = 'mutation ($id: ID!, $p: Int!, $t: Int!) { markGroupChatThreadRead(id: $id, parentIndex: $p, through: $t) }';
  const theyRead = async (p, t) => {
    const answer = await (await other.request.post(`${BASE}/graphql`, { data: { query: READ, variables: { id: chatId, p, t } } })).json();
    if (answer.errors) throw new Error(JSON.stringify(answer.errors));
  };
  await theyRead(asked, first);

  const panel = page.getByTestId('group-chat-thread');
  /** Under which replies of the open thread an eye is drawn, and whose. */
  const eyes = () => panel.locator('[data-testid="group-chat-thread-message"]').evaluateAll((rows) =>
    rows.flatMap((row) => {
      const eye = row.querySelector('[data-testid="group-chat-seen-eye"]');
      return eye === null ? [] : [{ index: Number(row.dataset.index), label: eye.getAttribute('aria-label') }];
    }));
  const under = async (index) => (await eyes()).some((one) => one.index === index);

  await page.goto(`${BASE}/chat/group/${chatId}`, { waitUntil: 'domcontentloaded' });
  await page.locator(`[data-testid="group-chat-thread-link"][data-index="${asked}"]`).click({ timeout: 25_000 });
  await panel.getByText('And the notes.').waitFor({ timeout: 10_000 });
  record(await until(async () => under(first)), `the reply they had read has an eye (${JSON.stringify(await eyes())})`);
  record(!(await under(second)) && !(await under(asked)), 'the one they had not read has none, nor the message the thread is about');

  await page.getByTestId('group-chat-members-toggle').click();
  const box = page.getByTestId('group-chat-thread-receipts');
  record(await box.isChecked(), 'the setting is among the members, and on');
  await box.click();
  record(await until(async () => (await eyes()).length === 0), 'switched off, nothing is shown under the replies');
  await box.click();
  record(await until(async () => under(first)), 'and on again, it is back with no reload');
  await page.keyboard.press('Escape');

  await theyRead(asked, second);
  record(await until(async () => (await under(second)) && !(await under(first))), `reading on moves it to the newest, as it happens (${JSON.stringify(await eyes())})`);
  await theyRead(asked, first);
  await page.waitForTimeout(400);
  record(await under(second), 'and nothing moves it back');

  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    const eye = panel.getByTestId('group-chat-seen-eye').first();
    await eye.scrollIntoViewIfNeeded();
    await eye.hover();
    await page.getByTestId('group-chat-seen-popover').waitFor({ timeout: 5_000 });
    const at = await panel.evaluate((on) => {
      const mark = on.querySelector('[data-testid="group-chat-seen-eye"]');
      const row = mark.closest('[data-testid="group-chat-thread-message"]');
      const words = [...row.querySelectorAll('p')].at(-1).getBoundingClientRect();
      const list = on.querySelector('[data-testid="group-chat-seen-popover"]').getBoundingClientRect();
      const its = mark.getBoundingClientRect();
      const top = document.elementFromPoint(list.left + list.width / 2, list.top + list.height / 2);
      return {
        below: its.top - words.bottom, left: its.left - words.left,
        inWindow: list.left >= 0 && list.right <= innerWidth && list.bottom <= innerHeight,
        onTop: top !== null && top.closest('[data-testid="group-chat-seen-popover"]') !== null,
      };
    });
    record(at.below >= 0 && at.below <= 24 && Math.abs(at.left) <= 8, `at ${width}px the eye is just under the words (${JSON.stringify(at)})`);
    record(at.inWindow && at.onTop, `at ${width}px the list it opens is whole and nothing covers it`);
    const named = await page.getByTestId('group-chat-seen-reader').allInnerTexts();
    record(named.length === 1 && named[0].includes('Mate Seen'), `it names who read it (${JSON.stringify(named)})`);
    await page.screenshot({ path: shot(`group-chat-thread-seen-${width}.png`) });
    await page.mouse.move(2, 2);
    await page.waitForTimeout(200);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator(`[data-testid="group-chat-thread-link"][data-index="${asked}"]`).click({ timeout: 25_000 });
  record(await until(async () => under(second)), 'a reload keeps it');
  await page.locator(`[data-testid="group-chat-thread-link"][data-index="${elsewhere}"]`).click();
  await panel.getByText('Under something else.').waitFor({ timeout: 10_000 });
  record((await eyes()).length === 0, 'another thread, which they have not opened, has none');
} finally {
  await other?.close().catch(() => undefined);
  if (chatId !== null) await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: chatId }).catch(() => undefined);
}
await finish(browser);
