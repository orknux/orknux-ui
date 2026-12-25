/**
 * How many replies in a thread are new, beside "5 replies" under the message that opened it (issue #148).
 *
 * Another person writes the replies. Looking at the channel does not read its threads, opening one does; a reply that
 * comes while the thread is open is read at once, and one that comes while it is closed raises the number without a
 * reload. One's own replies are never new. Reading in one window clears the number in another, and it is still clear
 * after a reload. The number is a pill in the theme's own colour, on the link's line, moving nothing, at a desktop's
 * width and a phone's.
 * Makes its own channel and second person and deletes the channel. No model.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzThreadNew';
const MATE = 'zz-thread-new-mate';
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
  const id = held?.id ?? (await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', { input: { username: MATE, displayName: 'Mate New', roleIds: roles } })).createUser.id;
  await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id, input: { displayName: 'Mate New', roleIds: roles } });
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
  const theirs = async (t, p = null) => {
    const answer = await (await other.request.post(`${BASE}/graphql`, { data: { query: SAY, variables: { id: chatId, t, p } } })).json();
    if (answer.errors) throw new Error(JSON.stringify(answer.errors));
    return answer.data.sendGroupChatMessage.index;
  };

  const asked = await mine('What do we ship on Friday?');
  const told = await theirs('The parser is ready.');
  await theirs('The parser, I think.', asked);
  await mine('And the notes?', asked);
  await theirs('Those too.', asked);
  await mine('Good.', told);

  const link = (on, root) => on.locator(`[data-testid="group-chat-thread-link"][data-index="${root}"]`);
  const fresh = async (on, root) => ((await link(on, root).getByTestId('group-chat-thread-new').count()) === 0 ? 0 : Number(await link(on, root).getByTestId('group-chat-thread-new').innerText()));
  const show = async (on) => {
    await on.goto(`${BASE}/chat/group/${chatId}`, { waitUntil: 'domcontentloaded' });
    await link(on, told).waitFor({ timeout: 25_000 });
  };
  await show(page);
  record(await until(async () => (await fresh(page, asked)) === 2), `the two replies of somebody else are new, one's own is not (${await fresh(page, asked)})`);
  record((await link(page, asked).innerText()).startsWith('3 replies'), `beside how many there are (${JSON.stringify(await link(page, asked).innerText())})`);
  record((await fresh(page, told)) === 0, "a thread of one's own replies alone has no number");
  record((await link(page, asked).getByTestId('group-chat-thread-new').getAttribute('aria-label')) === '2 new replies', 'it says what it counts to a screen reader');

  const drawn = () => link(page, asked).evaluate((at) => {
    const pill = at.querySelector('[data-testid="group-chat-thread-new"]');
    const box = pill?.getBoundingClientRect();
    const line = at.getBoundingClientRect();
    const words = at.firstElementChild.getBoundingClientRect();
    const probe = document.createElement('span');
    probe.style.color = 'var(--color-accent-brand)';
    document.body.append(probe);
    const theme = getComputedStyle(probe).color;
    probe.remove();
    return {
      height: Math.round(line.height * 10) / 10,
      pill: pill === null ? null : {
        themed: getComputedStyle(pill).backgroundColor === theme, tall: box.height, wide: box.width, gap: box.left - words.right,
        off: Math.abs(box.top + box.height / 2 - words.top - words.height / 2), inWindow: box.right <= innerWidth && box.left >= 0,
      },
    };
  });
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(250);
    const { pill } = await drawn();
    record(pill !== null && pill.themed && pill.tall >= 14 && pill.tall <= 18 && pill.wide >= pill.tall - 0.5 && pill.gap >= 4 && pill.gap <= 10 && pill.off <= 1.5 && pill.inWindow, `at ${width}px it is a pill in the theme's colour, level with the words beside it (${JSON.stringify(pill)})`);
    await page.screenshot({ path: shot(`group-chat-thread-new-${width}.png`) });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const withPill = (await drawn()).height;

  // A second window of the same person, on the same channel.
  const second = await page.context().newPage();
  await second.setViewportSize({ width: 1280, height: 800 });
  await show(second);
  record(await until(async () => (await fresh(second, asked)) === 2), 'looking at the channel, here or in another window, does not read its threads');

  await link(page, asked).click();
  await page.getByTestId('group-chat-thread').waitFor({ timeout: 10_000 });
  record(await until(async () => (await fresh(page, asked)) === 0), 'opening the thread clears it');
  record(await until(async () => (await fresh(second, asked)) === 0), 'in the other window too');
  const without = (await drawn()).height;
  record(Math.abs(withPill - without) <= 0.5, `and nothing moves when it goes (${withPill} and ${without} high)`);

  await theirs('One more thing.', asked);
  await page.locator('[data-testid="group-chat-thread-message"]', { hasText: 'One more thing.' }).waitFor({ timeout: 10_000 });
  await page.waitForTimeout(700);
  record((await fresh(page, asked)) === 0 && (await fresh(second, asked)) === 0, 'a reply that comes while the thread is open is read');

  await page.getByTestId('group-chat-thread-close').click();
  await theirs('And the changelog.', asked);
  record(await until(async () => (await fresh(page, asked)) === 1), 'one that comes while it is closed is counted, without a reload');
  await theirs('Done.', told);
  record(await until(async () => (await fresh(page, told)) === 1 && (await fresh(page, asked)) === 1), 'each thread has its own number');

  await show(page);
  record(await until(async () => (await fresh(page, asked)) === 1 && (await fresh(page, told)) === 1), 'a reload keeps what is new');
  await link(page, asked).click();
  await until(async () => (await fresh(page, asked)) === 0);
  await page.waitForTimeout(500);
  await show(page);
  record(await until(async () => (await fresh(page, told)) === 1) && (await fresh(page, asked)) === 0, 'and what was read');
  await second.close();
} finally {
  await other?.close().catch(() => undefined);
  if (chatId !== null) await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: chatId }).catch(() => undefined);
}
await finish(browser);
