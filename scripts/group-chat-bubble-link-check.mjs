/**
 * A long link in one's own message stays inside its bubble (#105).
 *
 * - In a channel, one's own bubble holds a long link that breaks inside it: no word of the
 *   link runs past the bubble's right edge, beside an open thread panel too, where the
 *   channel is narrow.
 * - The hover row under one's own message (Edit, Delete, Reply, Reply in thread) does not
 *   draw over the "N replies" link when the message has replies.
 * - A link in one's own bubble is readable on the bubble's colour: it is not the brand
 *   blue the bubble itself is.
 * - Somebody else's message with the same link wraps inside the channel, and in a thread
 *   panel; a direct conversation's own bubble wraps the same way.
 * - Measured with the thread panel open (the channel at its narrowest) and at a 390 phone,
 *   where the thread covers the channel.
 *
 * No model: nothing here asks an agent. The second person is an internal user the check
 * makes for itself, as group-chat-check does.
 */
import { BASE, USER, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzBubbleLinkCheck';
const MATE = 'zzbubblemate';
// Made for this run and never written down, so the second person cannot be signed in as once the check is over.
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;
const stamp = Date.now();
const LONG_LINK = `http://192.168.0.190:8070/workspace/1/issues/${stamp}and-a-long-tail-that-must-not-run-past-the-bubble-edge-xxxx`;

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

/** Every run's own channels: swept before, and in the finally whatever happened above. */
const made = [];
const cleanupErrors = [];
async function sweep() {
  const found = await graphql('query ($w: ID!) { groupChats(workspaceId: $w) { id title } }', { w: WORKSPACE });
  for (const old of found.groupChats.filter((one) => one.title.startsWith(PREFIX))) {
    made.push(old.id);
  }
}

async function cleanUp() {
  for (const id of made.splice(0)) {
    try {
      await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id });
    } catch (cause) {
      cleanupErrors.push(cause?.message ?? String(cause));
    }
  }
}

/** The second person, made or brought back to the built-in roles, with a password of this run's. */
let mateId;
async function person() {
  const roles = (await graphql('{ roles { id builtin } }')).roles.filter((one) => one.builtin).map((one) => one.id);
  const held = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: MATE })).users.find((one) => one.username === MATE);
  let id = held?.id;
  if (id !== undefined) {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id, input: { displayName: 'Bubble Mate', roleIds: roles } });
  } else {
    id = (await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', { input: { username: MATE, displayName: 'Bubble Mate', roleIds: roles } })).createUser.id;
  }
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id, p: MATE_PASSWORD });
  return id;
}

/** No password anybody knows, no roles: what a run leaves the second person holding. */
async function disarm() {
  if (mateId === undefined) return;
  try {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id: mateId, input: { displayName: 'Bubble Mate', roleIds: [] } });
    await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: `zz-${crypto.randomUUID()}` });
  } catch (cause) {
    cleanupErrors.push(cause?.message ?? String(cause));
  }
}

/**
 * How a bubble holds its link, read off the page.
 *
 * A link that runs past the bubble's right edge shows as the link's right lying beyond the
 * bubble's, or the message row scrolled wider than the log - the cut-off the picture showed.
 * Colour is read as painted, so the answer holds whatever the theme made of it.
 */
function measure() {
  return page.evaluate(() => {
    const bubble = document.querySelector(`[data-testid="group-chat-text"]`);
    const link = bubble?.querySelector('a');
    const row = document.querySelector('[data-testid="group-chat-message"]');
    if (!bubble || !link || !row) return null;
    const b = bubble.getBoundingClientRect();
    const l = link.getBoundingClientRect();
    return {
      linkRightPastBubble: Math.round(l.right - b.right),
      linkInside: l.right <= b.right + 0.5 && l.left >= b.left - 0.5,
      linkPainted: getComputedStyle(link).color,
      bubblePainted: getComputedStyle(bubble).color,
      bubbleBackground: getComputedStyle(bubble).backgroundColor,
      linkUnderlined: getComputedStyle(link).textDecorationLine.includes('underline'),
      rowScroll: row.scrollWidth - row.clientWidth,
    };
  });
}

let other = null;
let mateContext = null;
try {
  await sweep();
  mateId = await person();
  const created = await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}`, people: [MATE] },
  });
  const id = created.createGroupChat.id;
  made.push(id);

  const say = (text, parentIndex) =>
    graphql('mutation ($id: ID!, $t: String!, $p: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $p) { index } }', { id, t: text, p: parentIndex ?? null });
  const mine = (await say(`the plan is here: ${LONG_LINK}`)).sendGroupChatMessage.index;
  const theirs = (await say(`mine says the same: ${LONG_LINK}`)).sendGroupChatMessage.index;

  await page.goto(`${BASE}/chat/group/${id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  await page.waitForSelector(`[data-testid="group-chat-message"][data-index="${theirs}"]`, { timeout: 15_000 });

  /* ----------------------------------- one's own bubble, channel at full width */
  {
    const own = measure();
    record(own !== null, 'one\'s own bubble and its link are both on the page');
    record(own !== null && own.linkInside, `the link sits inside the bubble at full width (link right ${own?.linkRightPastBubble ?? '?'}px past its edge)`);
  }

  /* ----------------------------------- beside an open thread panel, the channel at its narrowest */
  await page.locator(`[data-testid="group-chat-message"][data-index="${mine}"]`).hover();
  await page.locator(`[data-thread-for="${mine}"] [data-testid="group-chat-thread-reply"]`).click();
  await page.waitForSelector('[data-testid="group-chat-thread"]', { state: 'visible', timeout: 10_000 });
  {
    const own = measure();
    record(own !== null && own.linkInside, `with the thread panel open the link still sits inside the bubble (link right ${own?.linkRightPastBubble ?? '?'}px past its edge)`);
    record(own !== null && own.rowScroll <= 0, `the message row does not scroll sideways beside the panel (${own?.rowScroll ?? '?'}px over)`);
    await page.screenshot({ path: shot('group-chat-bubble-link-thread-open.png') });
  }

  /* ----------------------------------- the hover row keeps clear of the "N replies" link */
  await graphql('mutation ($id: ID!, $t: String!, $p: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $p) { index } }', { id, t: 'a reply in the thread', p: mine });
  await page.waitForFunction((at) => /1 reply$/.test((document.querySelector(`[data-testid="group-chat-thread-link"][data-index="${at}"]`)?.textContent ?? '').trim()), mine, { timeout: 10_000 });
  {
    const read = await page.evaluate((at) => {
      const row = document.querySelector(`[data-testid="group-chat-message"][data-index="${at}"]`);
      const link = row?.querySelector('[data-testid="group-chat-thread-link"]')?.getBoundingClientRect();
      const buttons = [...row.querySelectorAll('[data-thread-for] button')].map((one) => one.getBoundingClientRect());
      if (!link || buttons.length === 0) return null;
      const over = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
      return { link, over: buttons.filter((one) => over(one, link)).length, buttons: buttons.length };
    }, mine);
    record(read !== null && read.buttons > 0, `the hover row under one's own message holds its buttons (${read?.buttons ?? 0})`);
    record(read !== null && read.over === 0, `none of them draws over the "1 reply" link (${read?.over ?? '?'} over)`);
  }

  /* ----------------------------------- the link reads on the bubble's colour */
  {
    const own = measure();
    // The bubble's words are drawn in its own colour, so a link painted the same as them is a link the reader cannot find.
    const readable = own !== null && own.linkPainted.toLowerCase() !== own.bubblePainted.toLowerCase();
    record(readable, `a link in one's own bubble is not painted the bubble's own words' colour (${own?.linkPainted} on ${own?.bubblePainted})`);
    record(own !== null && own.linkUnderlined, 'and it keeps its underline, so it still reads as a link');
  }

  /* ----------------------------------- somebody else's message, and the thread panel's own words */
  await graphql('mutation ($id: ID!, $t: String!, $p: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $p) { index } }', { id, t: `in the thread too: ${LONG_LINK}`, p: mine });
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="group-chat-thread-message"]').length === 3, null, { timeout: 10_000 });
  {
    const spilled = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="group-chat-thread-message"]')]
        .filter((one) => one.scrollWidth > one.clientWidth + 1)
        .map((one) => one.getAttribute('data-index')),
    );
    record(spilled.length === 0, `no message in the thread panel runs past its edge (${JSON.stringify(spilled)})`);
    const linkInside = await page.evaluate(() => {
      const words = [...document.querySelectorAll('[data-testid="group-chat-thread-message"] a')];
      const panel = document.querySelector('[data-testid="group-chat-thread"]')?.getBoundingClientRect();
      return words.every((one) => { const r = one.getBoundingClientRect(); return r.right <= panel.right && r.left >= panel.left; });
    });
    record(linkInside, "and the thread's links sit inside the panel");
  }
  await page.screenshot({ path: shot('group-chat-bubble-link-thread-replies.png') });

  /* ----------------------------------- somebody else's bubble-less line wraps in the channel */
  {
    const theirsRow = page.locator(`[data-testid="group-chat-message"][data-index="${theirs}"]`);
    const theirsSpill = await theirsRow.evaluate((one) => one.scrollWidth - one.clientWidth);
    record(theirsSpill <= 0, `somebody else's message with the same link does not run past the channel (${theirsSpill}px over)`);
  }

  /* ----------------------------------- a direct conversation's own bubble, and a phone */
  const direct = await graphql('mutation ($w: ID!, $u: String!) { startDirectChat(workspaceId: $w, username: $u) { id } }', { w: WORKSPACE, u: MATE });
  made.push(direct.startDirectChat.id);
  const directId = direct.startDirectChat.id;
  await graphql('mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }', { id: directId, t: `a direct line: ${LONG_LINK}` });
  await page.goto(`${BASE}/chat/group/${directId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 25_000 });
  {
    const own = measure();
    record(own !== null && own.linkInside, `in a direct conversation the link sits inside the bubble (link right ${own?.linkRightPastBubble ?? '?'}px past its edge)`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  {
    const own = measure();
    record(own !== null && own.linkInside, `on a phone the link sits inside the bubble (link right ${own?.linkRightPastBubble ?? '?'}px past its edge)`);
    await page.screenshot({ path: shot('group-chat-bubble-link-phone.png') });
  }
} catch (cause) {
  // finish() ends the process from the finally below, so a throw would otherwise go unsaid and count as a pass.
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  await cleanUp().catch((cause) => cleanupErrors.push(cause?.message ?? String(cause)));
  await disarm();
  await other?.close().catch(() => undefined);
  await mateContext?.close().catch(() => undefined);
  record(cleanupErrors.length === 0, `cleanup left nothing behind and broke nothing (${cleanupErrors.length} errors)`);
  await finish(browser);
}
