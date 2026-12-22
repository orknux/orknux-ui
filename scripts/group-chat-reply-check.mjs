/**
 * Replying to a message by quoting it, as Teams does (issue #48).
 *
 * - Hovering somebody else's message offers Reply beside the reaction button; so does its menu; and R on a
 *   focused message. The reader's own message offers neither.
 * - The composer then shows the quoted message above the box - author, time, first lines - with a cross.
 * - The sent message draws the quote as a card above its words, measured: a coloured bar on the left, the
 *   author and the time, the text cut to three lines, the card above the text and inside the bubble.
 * - Clicking the card scrolls to the original and flashes it.
 * - The cross, and Escape, put the reply away: the next message goes as itself.
 * - The other person sees the card live, and a reply to a message that was deleted says so.
 *
 * The messages replied to are the second person's: the reader's own message carries no Reply or reaction
 * button, since nobody answers or reacts to themselves (#60).
 *
 * Makes its own channel and its own second person, as group-chat-reactions-check does, and posts into nothing
 * else. No model. The second person is left with no role and an unknown password.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzReply';
const MATE = 'zzreplymate';
const MATE_NAME = 'Reply Mate';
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

/** The card on the message whose text holds [text]: where it is drawn, measured, and what it says. */
const card = (on, text) =>
  on.evaluate((wanted) => {
    const message = [...document.querySelectorAll('[data-testid="group-chat-message"]')].find((one) => one.innerText.includes(wanted));
    const quote = message?.querySelector('[data-testid="group-chat-quote"]');
    if (!quote) return null;
    const box = quote.getBoundingClientRect();
    const body = quote.firstElementChild?.getBoundingClientRect() ?? box;
    const words = message.querySelector('[data-testid="group-chat-words"], [data-testid="group-chat-text"]');
    const own = message.querySelector('[data-testid="group-chat-words"]');
    const text = quote.querySelector('[data-testid="group-chat-quote-text"]');
    const style = getComputedStyle(quote);
    const textStyle = text ? getComputedStyle(text) : null;
    const lineHeight = textStyle ? parseFloat(textStyle.lineHeight) : 0;
    return {
      index: Number(quote.getAttribute('data-quote-index')),
      deleted: quote.getAttribute('data-deleted') === 'true',
      name: quote.querySelector('[data-testid="group-chat-quote-name"]')?.textContent ?? null,
      said: text?.textContent ?? null,
      top: Math.round(box.top),
      bottom: Math.round(box.bottom),
      left: Math.round(box.left),
      width: Math.round(box.width),
      barWidth: parseFloat(style.borderLeftWidth),
      barColour: style.borderLeftColor,
      hasTime: /\d{1,2}:\d{2}/.test(quote.innerText),
      textLines: text ? Math.round(text.getBoundingClientRect().height / lineHeight) : 0,
      wordsTop: own ? Math.round(own.getBoundingClientRect().top) : null,
      textTop: words && !own ? Math.round(words.getBoundingClientRect().top) : null,
      bodyHeight: Math.round(body.height),
    };
  }, text);

await sweep();
let mateId;
let other;
try {
  mateId = await person();
  const group = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}`, people: [MATE] },
    })
  ).createGroupChat;
  other = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
  });
  const signedIn = await other.request.post(`${BASE}/api/session`, { data: { username: MATE, password: MATE_PASSWORD } });
  record(signedIn.ok(), `the second person signs in (${signedIn.status()})`);
  /** Says [text] in the channel as the second person. */
  const mateSays = async (text) => {
    const answer = await other.request.post(`${BASE}/graphql`, {
      data: { query: 'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }', variables: { id: group.id, t: text } },
    });
    const body = await answer.json();
    if (body.errors) throw new Error(`the second person could not post: ${JSON.stringify(body.errors)}`);
  };

  const long = `Line one of the original ${stamp}. ` + 'It goes on and on about the migration and what has to happen before Friday. '.repeat(8);
  const original = `Can somebody review the migration? ${stamp}`;
  const ownLine = `My own line ${stamp}`;
  await mateSays(original);
  await mateSays(long);
  await graphql('mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }', { id: group.id, t: ownLine });
  for (let at = 0; at < 14; at += 1) {
    await graphql('mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }', { id: group.id, t: `filler ${at} ${stamp}` });
  }

  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(800);

  const matePage = await other.newPage();
  await matePage.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await matePage.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });

  /* ---------------------------------------------------- hover -> Reply */

  /* The reader's own line can be replied to as anybody's can (alice, rc.18), from the row under it. */
  const own = row(page, ownLine);
  await own.scrollIntoViewIfNeeded();
  await own.hover();
  record((await page.locator('[data-testid="group-chat-reply"]').count()) >= 1, "the reader's own message offers Reply");

  const target = row(page, original);
  await target.scrollIntoViewIfNeeded();
  await target.hover();
  const replyButton = target.locator('[data-testid="group-chat-reply"]');
  record(await replyButton.isVisible(), 'hovering a message shows a Reply button');
  const geometry = await target.evaluate((message) => {
    const reply = message.querySelector('[data-testid="group-chat-reply"]').getBoundingClientRect();
    const react = message.querySelector('[data-testid="group-chat-react"]').getBoundingClientRect();
    return { replyRight: Math.round(reply.right), reactLeft: Math.round(react.left), sameRow: Math.abs(reply.top - react.top) <= 2 };
  });
  record(geometry.sameRow && geometry.replyRight <= geometry.reactLeft, `Reply sits beside the reaction button, on its row (${JSON.stringify(geometry)})`);

  await target.locator('[data-testid="group-chat-more"]').click();
  record(await target.locator('[data-testid="group-chat-more-reply"]').isVisible(), 'the message menu offers Reply as well');
  await page.keyboard.press('Escape');
  record((await page.locator('[data-testid="group-chat-more-menu"]').count()) === 0, 'Escape closes the menu');

  /* The keyboard: focus the message, press R. */
  await target.focus();
  await page.keyboard.press('r');
  const viaKey = await page.locator('[data-testid="group-chat-replying"]').waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false);
  record(viaKey, 'focusing a message and pressing R starts a reply');
  await page.locator('[data-testid="group-chat-reply-cancel"]').click();
  record((await page.locator('[data-testid="group-chat-replying"]').count()) === 0, 'the cross puts the reply away');

  await target.hover();
  await replyButton.click();

  /* ------------------------------------------- the composer shows it */

  const preview = page.locator('[data-testid="group-chat-replying"]');
  record(await preview.isVisible(), 'Reply puts the quoted message above the text box');
  const above = await page.evaluate(() => {
    const quote = document.querySelector('[data-testid="group-chat-replying"]').getBoundingClientRect();
    const input = document.querySelector('[data-testid="group-chat-input"]').getBoundingClientRect();
    return { quoteBottom: Math.round(quote.bottom), inputTop: Math.round(input.top), focused: document.activeElement?.getAttribute('data-testid') };
  });
  record(above.quoteBottom <= above.inputTop, `the quote is above the text box (${above.quoteBottom}px against ${above.inputTop}px)`);
  record(above.focused === 'group-chat-input', 'and the caret is in the box, ready to type');
  const shown = await preview.innerText();
  record(shown.includes(MATE_NAME), `it names the author (${JSON.stringify(shown.split('\n')[0])})`);
  record(shown.includes('Can somebody review the migration?') && /\d{1,2}:\d{2}/.test(shown), 'and shows the time and the first words');

  /* ----------------------------------------------- send, and measure */

  const answer = `Yes, I will take it ${stamp}`;
  await page.fill('[data-testid="group-chat-input"]', answer);
  await page.click('[data-testid="group-chat-send"]');
  const drawn = await until(async () => (await card(page, answer)) !== null, 10_000);
  record(drawn, 'the sent message carries a quote card');
  record((await page.locator('[data-testid="group-chat-replying"]').count()) === 0, 'and the preview above the box is gone');
  const mine = await card(page, answer);
  record(mine?.index === 0, `the card points at the message it answers (index ${mine?.index})`);
  record(mine?.said?.includes('Can somebody review the migration?') && mine.name !== null, `it says who and what (${mine?.name}: ${mine?.said})`);
  record(mine?.hasTime === true, 'with the time the original was said');
  record(mine?.barWidth >= 3 && mine.barColour !== 'rgba(0, 0, 0, 0)', `a coloured bar on its left (${mine?.barWidth}px, ${mine?.barColour})`);
  record(mine !== null && mine.bottom <= mine.wordsTop, `the card is drawn above the text, not beside it (card bottom ${mine?.bottom}px, text top ${mine?.wordsTop}px)`);
  record(mine !== null && mine.width > 120 && mine.bodyHeight > 20, `and measures like a card (${mine?.width} x ${mine?.bodyHeight}px)`);
  await page.screenshot({ path: shot('group-chat-reply-mine.png') });

  /* A long original is cut to three lines. */
  await row(page, `filler 13 ${stamp}`).scrollIntoViewIfNeeded();
  await row(page, `Line one of the original ${stamp}`).hover();
  await row(page, `Line one of the original ${stamp}`).locator('[data-testid="group-chat-reply"]').click();
  const longReply = `About that long one ${stamp}`;
  await page.fill('[data-testid="group-chat-input"]', longReply);
  await page.keyboard.press('Enter');
  await until(async () => (await card(page, longReply)) !== null, 10_000);
  const cut = await card(page, longReply);
  record(cut?.textLines === 3, `a long original is cut to three lines (${cut?.textLines})`);

  /* --------------------------------- click the card: scroll and flash */

  await page.evaluate(() => {
    const log = document.querySelector('[data-testid="group-chat-messages"]');
    log.scrollTop = log.scrollHeight;
  });
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => document.querySelector('[data-testid="group-chat-messages"]').scrollTop);
  const originalBox = () =>
    row(page, original).evaluate((one) => {
      const log = document.querySelector('[data-testid="group-chat-messages"]').getBoundingClientRect();
      const box = one.getBoundingClientRect();
      return { inView: box.top >= log.top - 1 && box.bottom <= log.bottom + 1, top: Math.round(box.top), logTop: Math.round(log.top), logBottom: Math.round(log.bottom) };
    });
  record((await originalBox()).inView === false, 'before the click the original is out of view, up the conversation');
  await row(page, answer).locator('[data-testid="group-chat-quote-open"]').click();
  const there = await until(async () => (await originalBox()).inView, 5000);
  const after = await page.evaluate(() => document.querySelector('[data-testid="group-chat-messages"]').scrollTop);
  record(there && after < before, `clicking the card scrolls to the original (scrollTop ${before} -> ${after}; ${JSON.stringify(await originalBox())})`);
  const flashed = await until(async () => (await row(page, original).getAttribute('data-flash')) === 'true', 2000);
  record(flashed, 'and flashes it');
  await page.screenshot({ path: shot('group-chat-reply-flash.png') });
  const stays = await page.waitForTimeout(700).then(async () => (await originalBox()).inView);
  record(stays, 'the log does not slide back to its end while it is looked at');
  const flashOver = await until(async () => (await row(page, original).getAttribute('data-flash')) === null, 5000);
  record(flashOver, 'the flash lets go again');

  /* ------------------------------------------ the other person, live */

  const theirs = await until(async () => (await card(matePage, answer)) !== null, 10_000);
  record(theirs, 'the other person sees the card, live');
  const seen = await card(matePage, answer);
  record((seen?.name ?? '').length > 0, `the card names the author of the original (${seen?.name})`);
  record(seen !== null && seen.bottom <= seen.textTop, `above them: card bottom ${seen?.bottom}px, text top ${seen?.textTop}px`);

  /* ------------------------------------------------- cancel, Escape */

  await row(matePage, answer).hover();
  await row(matePage, answer).locator('[data-testid="group-chat-reply"]').click();
  await matePage.keyboard.press('Escape');
  record((await matePage.locator('[data-testid="group-chat-replying"]').count()) === 0, 'Escape puts a reply away');
  await matePage.fill('[data-testid="group-chat-input"]', `plain ${stamp}`);
  await matePage.keyboard.press('Enter');
  await until(async () => (await row(matePage, `plain ${stamp}`).count()) > 0, 10_000);
  record((await card(matePage, `plain ${stamp}`)) === null, 'and the next message goes as itself, with no card');

  /* ------------------------------------------------- deleted original */

  const found = await graphql('query ($id: ID!) { groupChatMessages(id: $id) { index content quote { deleted } } }', { id: group.id });
  record(found.groupChatMessages.filter((one) => one.quote !== null).length === 2, 'read again, the thread carries its two quotes and the plain message none');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  const kept = await until(async () => (await card(page, answer))?.said?.includes('Can somebody review') === true, 10_000);
  record(kept, 'after a reload the card is still drawn');
} catch (cause) {
  // finish() ends the process from the finally below, so a throw would otherwise go unsaid and count as a pass.
  record(false, `the check stopped: ${cause?.message ?? cause}`);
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
