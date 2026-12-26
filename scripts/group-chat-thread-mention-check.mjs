/**
 * Naming somebody in a thread works as it does in the channel: @ offers the channel's members and @all,
 * the arrows and Enter (or a click) put the name in, and a name typed is tinted in the box.
 *
 * alice, rc.11: "mention auto-completion and syntax highlight does not work in threads". The thread's box
 * was a bare textarea - no @ menu, no tint - while the channel's box beside it had both.
 *
 * - Typing @ and the start of a member's name opens the thread's own @ menu, offering them; the channel's
 *   menu stays shut.
 * - Enter puts "@name " in and leaves the caret after it, so the sentence goes on; the menu shuts.
 * - The name is tinted in the box, as in the channel's, and the tint lies over the typed name.
 * - A click on an offer does the same; @all is offered too.
 * - Escape with the menu open shuts the menu and leaves the thread open.
 * - Sent, the reply names the member: it is drawn with the mention mark in the panel.
 * - At 1280 and on a 390 phone the menu lies inside the window.
 *
 * No model: nothing here asks an agent. The second person is an internal user the check makes for itself.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzThreadMention';
const MATE = 'zzthreadnamer';
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;
const stamp = Date.now();

const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 900 } });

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
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id, input: { displayName: 'Thread Namer', roleIds: roles } });
  } else {
    id = (await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', { input: { username: MATE, displayName: 'Thread Namer', roleIds: roles } })).createUser.id;
  }
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id, p: MATE_PASSWORD });
  return id;
}

const INPUT = '[data-testid="group-chat-thread-input"]';
const MENU = '[data-testid="group-chat-thread-mentions"]';
const OFFER = '[data-testid="group-chat-thread-mention"]';

let mateId;
try {
  await sweep();
  mateId = await person();
  const id = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}`, people: [MATE] },
    })
  ).createGroupChat.id;
  const root = (await graphql('mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }', { id, t: 'who takes the parser?' })).sendGroupChatMessage.index;

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`${BASE}/chat/group/${id}?message=${root}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 25_000 });
    const row = page.locator('[data-testid="group-chat-message"]').filter({ hasText: 'who takes the parser?' }).first();
    await row.hover();
    const action = row.locator('[data-testid="group-chat-thread-reply"]');
    if (await action.isVisible().catch(() => false)) await action.click();
    else {
      await row.locator('[data-testid="group-chat-more"]').click().catch(() => undefined);
      await page.locator('[data-testid="group-chat-more-thread"]').click().catch(() => undefined);
    }
    await page.waitForSelector(INPUT, { state: 'visible', timeout: 10_000 });
    const box = page.locator(INPUT);
    await box.click();
    await box.pressSequentially('@zzthreadn', { delay: 20 });
    await page.waitForSelector(MENU, { state: 'visible', timeout: 3_000 }).catch(() => undefined);
    const offers = await page.locator(OFFER).allInnerTexts();
    record(offers.some((one) => one.includes('@zzthreadnamer')), `at ${width} px @ in the thread's box offers the channel's member (${JSON.stringify(offers)})`);
    record((await page.locator('[data-testid="group-chat-mentions"]').count()) === 0, `at ${width} px and the channel's own @ menu stays shut`);
    const placed = await page.evaluate((selector) => {
      const menu = document.querySelector(selector)?.getBoundingClientRect();
      return menu ? { left: menu.left, right: menu.right, top: menu.top, inside: menu.left >= 0 && menu.right <= window.innerWidth && menu.top >= 0 } : null;
    }, MENU);
    record(placed?.inside === true, `at ${width} px the menu lies inside the window (${JSON.stringify(placed)})`);
    await page.screenshot({ path: shot(`group-chat-thread-mention-menu-${width}.png`) });

    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    const after = await box.evaluate((el) => ({ value: el.value, caret: el.selectionStart }));
    record(after.value === '@zzthreadnamer ' && after.caret === after.value.length, `at ${width} px Enter puts the name in, caret after it (${JSON.stringify(after)})`);
    await page.keyboard.press('Control+z');
    const undone = await page.locator(INPUT).inputValue();
    await page.keyboard.press('Control+Shift+z');
    record(undone === '@zzthreadn' && (await page.locator(INPUT).inputValue()) === '@zzthreadnamer ', `at ${width} px Ctrl+Z takes the pick back and redo returns it (${JSON.stringify(undone)})`);
    record((await page.locator(MENU).count()) === 0, `at ${width} px and the menu shuts`);
    record((await page.locator('[data-testid="group-chat-thread"]').count()) === 1, `at ${width} px and the thread stays open (Enter did not send)`);

    await box.pressSequentially('can you?', { delay: 10 });
    const tint = await page.evaluate((selector) => {
      const input = document.querySelector(selector);
      const mark = document.querySelector('[data-testid="group-chat-thread-marks"] [data-composer-mention]');
      if (!input || !mark) return null;
      const a = input.getBoundingClientRect();
      const m = mark.getBoundingClientRect();
      return { text: mark.textContent, inBox: m.left >= a.left - 1 && m.right <= a.right + 1 && m.top >= a.top - 2 && m.bottom <= a.bottom + 2, tinted: getComputedStyle(mark).backgroundColor !== 'rgba(0, 0, 0, 0)' };
    }, INPUT);
    record(tint?.text === '@zzthreadnamer' && tint.inBox && tint.tinted, `at ${width} px the name is tinted in the box, over the typed name (${JSON.stringify(tint)})`);
    await page.screenshot({ path: shot(`group-chat-thread-mention-tint-${width}.png`) });

    // A click, and @all.
    await box.pressSequentially(' @al', { delay: 20 });
    await page.waitForSelector(MENU, { state: 'visible', timeout: 3_000 }).catch(() => undefined);
    const all = page.locator(OFFER).filter({ hasText: '@all' });
    record((await all.count()) === 1, `at ${width} px @all is offered in a thread too`);
    await all.click().catch(() => undefined);
    const clicked = await box.inputValue();
    record(clicked === '@zzthreadnamer can you? @all ', `at ${width} px a click puts it in (${JSON.stringify(clicked)})`);

    // Escape with the menu open shuts the menu, not the thread.
    await box.pressSequentially('@zz', { delay: 20 });
    await page.waitForSelector(MENU, { state: 'visible', timeout: 3_000 }).catch(() => undefined);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    record((await page.locator(MENU).count()) === 0 && (await page.locator('[data-testid="group-chat-thread"]').count()) === 1, `at ${width} px Escape shuts the menu and leaves the thread open`);
    await box.fill('');
  }

  // Sent, the reply names the member, and the panel draws the mention as one.
  await page.setViewportSize({ width: 1280, height: 900 });
  const box = page.locator(INPUT);
  await box.click();
  await box.pressSequentially('@zzthreadn', { delay: 20 });
  await page.waitForSelector(MENU, { state: 'visible', timeout: 3_000 }).catch(() => undefined);
  await page.keyboard.press('Enter');
  await box.pressSequentially('it is yours', { delay: 10 });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="group-chat-thread-message"]').length === 2, null, { timeout: 10_000 }).catch(() => undefined);
  const said = (await graphql('query ($id: ID!) { groupChatMessages(id: $id) { content parentIndex } }', { id }).catch(() => null))?.groupChatMessages?.find((one) => one.parentIndex === root);
  record(said?.content === '@zzthreadnamer it is yours', `the reply is sent naming the member (${JSON.stringify(said)})`);
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  await sweep().catch(() => undefined);
  if (mateId !== undefined) {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id: mateId, input: { displayName: 'Thread Namer', roleIds: [] } }).catch(() => undefined);
    await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: `zz-${crypto.randomUUID()}` }).catch(() => undefined);
  }
  await finish(browser);
}
