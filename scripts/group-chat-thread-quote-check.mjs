/**
 * Quoting a message in a reply inside a thread panel (issue #102).
 *
 * The server has taken both a quote and a thread parent on one message all
 * along: `sendGroupChatMessage(id, text, replyTo, attachmentIds, parentIndex)`.
 * The thread panel's composer offered neither - its send passed `null` for
 * [replyTo] and drew no way to quote. What is checked here:
 *
 * - A message in an open thread - the root and a reply, anybody's - has a Quote
 *   action; a deleted message has none.
 * - Quoting shows the quoted message above the thread's box (the channel
 *   composer's bar, in the panel), and leaves the channel's own quote bar
 *   alone: the two holds are independent.
 * - Escape puts the quote away first, and only then the thread; the cross does
 *   the same without closing anything.
 * - Sent, the reply carries the quote card in the panel - author, time, the
 *   words - and it survives a reload, because the server kept it.
 * - Clicking the card jumps to the quoted message in the panel and flashes it.
 *
 * Makes its own channel with a Date.now()-stamped title and deletes it in
 * `finally`, inside `try` - so even a throw in the setup cleans up. No extra
 * user, no role touched: everything is said by the already-signed-in USER, and
 * quoting one's own message is ordinary (alice, rc.18). No model.
 */
import { BASE, USER, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzThreadQuote';
const stamp = Date.now();

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

async function until(what, ms) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(200);
  }
  return false;
}

/** Says [text] in the channel, or into its [parent]'s thread, as the signed-in person. */
const say = (text, parentIndex = null) =>
  graphql('mutation ($id: ID!, $t: String!, $p: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $p) { index } }', {
    id: chatId,
    t: text,
    p: parentIndex,
  });

let chatId = null;
try {
  chatId = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}`, people: [USER] },
    })
  ).createGroupChat.id;

  const root = (await say('the thread root asks a question')).sendGroupChatMessage.index;
  await say('a filler line between them');
  const quotedReply = (await say('the reply worth quoting', root)).sendGroupChatMessage.index;
  const doomedReply = (await say('the reply to be deleted', root)).sendGroupChatMessage.index;
  // Enough filler replies that the thread overflows the panel, so the jump check can
  // put the quoted reply out of view by scrolling to the end first.
  for (let pad = 0; pad < 18; pad += 1) await say(`filler reply ${pad} to make the panel scroll`, root);

  await page.goto(`${BASE}/chat/group/${chatId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 15_000 });

  /* ------------------------------------------------------- open the thread */
  const rootRow = page.locator('[data-testid="group-chat-message"]').filter({ hasText: 'the thread root asks a question' }).first();
  await rootRow.scrollIntoViewIfNeeded();
  await rootRow.hover();
  await page.locator(`[data-testid="group-chat-thread-link"][data-index="${root}"]`).click();
  await page.waitForSelector('[data-testid="group-chat-thread"]', { state: 'visible', timeout: 10_000 });
  await page.waitForSelector('[data-testid="group-chat-thread-message"]', { timeout: 10_000 });
  const panel = page.locator('[data-testid="group-chat-thread"]');
  record(
    (await panel.locator('[data-testid="group-chat-thread-message"]').count()) === 21,
    'the thread panel holds the root and its replies',
  );

  /* -------------------------------------------------- the Quote action */
  // The panel draws a Quote button on every live message - root and replies, one's own included.
  const quotedRow = panel.locator('[data-testid="group-chat-thread-message"]').filter({ hasText: 'the reply worth quoting' }).first();
  await quotedRow.hover();
  const quoteButton = quotedRow.locator('[data-testid="group-chat-thread-quote"]');
  record(await quoteButton.isVisible(), 'a reply in the panel offers Quote on hover');
  // It stands with the message's other buttons, at its bottom right corner, and not by its time (alice #2058).
  const quoteStands = (row) =>
    row.evaluate((element) => {
      const box = (id) => element.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
      const quote = box('group-chat-thread-quote');
      const other = box('group-chat-thread-delete');
      const whole = element.getBoundingClientRect();
      return {
        level: Math.abs(quote.top - other.top) < 1,
        low: Math.round(whole.bottom - quote.bottom),
        apart: Math.round(other.left - quote.right),
        right: Math.round(whole.right - other.right),
      };
    });
  const beside = (at) => at.level && at.low < 12 && at.apart >= 0 && at.apart < 60 && at.right < 40;
  const onReply = await quoteStands(quotedRow);
  record(beside(onReply), `a reply's Quote is at its bottom right, beside its other buttons (${JSON.stringify(onReply)})`);
  await page.screenshot({ path: shot('group-chat-thread-quote-button.png') });
  const rootInPanel = panel.locator('[data-testid="group-chat-thread-message"][data-root="true"]').first();
  await rootInPanel.hover();
  record(await rootInPanel.locator('[data-testid="group-chat-thread-quote"]').isVisible(), 'the thread root offers it too');
  const onRoot = await quoteStands(rootInPanel);
  record(beside(onRoot), `and the root's is at its bottom right as well (${JSON.stringify(onRoot)})`);

  // Delete the spare reply and the tombstone that replaces it draws no Quote.
  // Pinned by index, not words: the tombstone drops the text, so a text filter would drop the row with it.
  const doomedRow = panel.locator(`[data-testid="group-chat-thread-message"][data-index="${doomedReply}"]`);
  await doomedRow.scrollIntoViewIfNeeded();
  await doomedRow.hover();
  await doomedRow.locator('[data-testid="group-chat-thread-delete"]').click();
  const dialog = page.locator('dialog[open]');
  await dialog.waitFor({ timeout: 5000 }).then(() => true, () => false);
  await dialog.locator('button', { hasText: /^Delete$/ }).click();
  record(
    await until(async () => (await doomedRow.locator('[data-testid="group-chat-deleted"]').count()) === 1, 10_000),
    'the spare reply is deleted and drawn as a tombstone',
  );
  await doomedRow.hover();
  record((await doomedRow.locator('[data-testid="group-chat-thread-quote"]').count()) === 0, 'a deleted message offers no Quote');

  /* ------------------------------------------- quoting shows the preview */
  await quotedRow.hover();
  await quoteButton.click();
  const preview = page.locator('[data-testid="group-chat-thread-replying"]');
  record(await preview.isVisible(), 'Quote puts the quoted message above the thread box');
  const placed = await page.evaluate(() => {
    const quote = document.querySelector('[data-testid="group-chat-thread-replying"]')?.getBoundingClientRect();
    const input = document.querySelector('[data-testid="group-chat-thread-input"]')?.getBoundingClientRect();
    return { quoteBottom: Math.round(quote?.bottom ?? 0), inputTop: Math.round(input?.top ?? 0), focused: document.activeElement?.getAttribute('data-testid') };
  });
  record(placed.quoteBottom <= placed.inputTop, `the quote is above the box, inside the panel (${placed.quoteBottom}px against ${placed.inputTop}px)`);
  record(placed.focused === 'group-chat-thread-input', 'and the caret is in the thread box');
  const shown = await preview.innerText();
  record(shown.includes(USER) || shown.toLowerCase().includes('you'), `it names the author (${JSON.stringify(shown.split('\n')[0])})`);
  record(shown.includes('the reply worth quoting') && /\d{1,2}:\d{2}/.test(shown), 'and shows the time and the words');
  record((await page.locator('[data-testid="group-chat-replying"]').count()) === 0, 'the channel composer has no quote of its own: the two holds are separate');
  await page.screenshot({ path: shot('group-chat-thread-quote-preview.png') });

  /* -------------------------------------------------- Escape, then Cancel */
  await page.keyboard.press('Escape');
  record((await preview.count()) === 0, 'Escape puts the thread quote away first');
  record((await page.locator('[data-testid="group-chat-thread"]').count()) === 1, 'and leaves the thread open');
  await page.keyboard.press('Escape');
  record((await page.locator('[data-testid="group-chat-thread"]').count()) === 0, 'Escape a second time closes the thread');

  // Open it again and quote once more, for the cross.
  await rootRow.hover();
  await page.locator(`[data-testid="group-chat-thread-link"][data-index="${root}"]`).click();
  await page.waitForSelector('[data-testid="group-chat-thread"]', { state: 'visible', timeout: 10_000 });
  const again = panel.locator('[data-testid="group-chat-thread-message"]').filter({ hasText: 'the reply worth quoting' }).first();
  await again.hover();
  await again.locator('[data-testid="group-chat-thread-quote"]').click();
  record((await preview.count()) === 1, 'quoting again shows the preview once more');
  await page.locator('[data-testid="group-chat-thread-replying"] [data-testid="group-chat-reply-cancel"]').click();
  record((await preview.count()) === 0, 'the cross puts the quote away');
  record((await page.locator('[data-testid="group-chat-thread"]').count()) === 1, 'and the thread stays open');

  /* ------------------------------------------------------- send the reply */
  await again.hover();
  await again.locator('[data-testid="group-chat-thread-quote"]').click();
  const answer = `answering with a quote ${stamp}`;
  await page.fill('[data-testid="group-chat-thread-input"]', answer);
  await page.click('[data-testid="group-chat-thread-send"]');
  record(
    await until(async () => (await panel.locator('[data-testid="group-chat-thread-message"]:not([data-root="true"])').count()) === 21, 10_000),
    'the reply lands in the panel as a new row',
  );
  record((await preview.count()) === 0, 'and the preview above the box is gone');
  const cardOf = () =>
    page.evaluate((wanted) => {
      const row = [...document.querySelectorAll('[data-testid="group-chat-thread-message"]')].find((one) => one.innerText.includes(wanted));
      const quote = row?.querySelector('[data-testid="group-chat-quote"]');
      return quote
        ? {
            index: Number(quote.getAttribute('data-quote-index')),
            name: quote.querySelector('[data-testid="group-chat-quote-name"]')?.textContent ?? null,
            said: quote.querySelector('[data-testid="group-chat-quote-text"]')?.textContent ?? null,
          }
        : null;
    }, answer);
  const card = (await until(async () => (await cardOf()) !== null, 10_000)) ? await cardOf() : null;
  record(card !== null, 'the sent reply carries a quote card in the panel');
  record(card?.index === quotedReply, `the card points at the quoted reply (index ${card?.index} against ${quotedReply})`);
  record(card?.said?.includes('the reply worth quoting') === true, `and quotes what it said (${card?.said})`);

  // The channel's own messages draw no new row: the reply is a thread one.
  record(
    (await page.evaluate((wanted) => [...document.querySelectorAll('[data-testid="group-chat-message"]')].some((one) => one.innerText.includes(wanted)), answer)) === false,
    'the quoted reply stays in the panel, out of the channel',
  );

  /* -------------------------------------------------- the server kept it */
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  const rootRowAgain = page.locator('[data-testid="group-chat-message"]').filter({ hasText: 'the thread root asks a question' }).first();
  await rootRowAgain.scrollIntoViewIfNeeded();
  await rootRowAgain.hover();
  await page.locator(`[data-testid="group-chat-thread-link"][data-index="${root}"]`).click();
  await page.waitForSelector('[data-testid="group-chat-thread-message"]', { timeout: 10_000 });
  const keptCard = (await until(async () => (await cardOf()) !== null, 10_000)) ? await cardOf() : null;
  record(keptCard?.index === quotedReply && keptCard?.said?.includes('the reply worth quoting') === true, 'after a reload the card is still drawn, from what the server kept');
  await page.screenshot({ path: shot('group-chat-thread-quote-card.png') });

  /* ------------------------------------------- click the card: jump, flash */
  // Put the quoted reply out of view first, scrolling the panel to its end.
  await page.evaluate(() => {
    const log = document.querySelector('[data-testid="group-chat-thread-messages"]');
    log.scrollTop = log.scrollHeight;
  });
  await page.waitForTimeout(300);
  const quotedBox = () =>
    page.evaluate((at) => {
      const row = document.querySelector(`[data-testid="group-chat-thread-message"][data-index="${at}"]`);
      const log = document.querySelector('[data-testid="group-chat-thread-messages"]')?.getBoundingClientRect();
      if (!row || !log) return null;
      const box = row.getBoundingClientRect();
      return { inView: box.top >= log.top - 1 && box.bottom <= log.bottom + 1, flash: row.getAttribute('data-flash') };
    }, quotedReply);
  record((await quotedBox())?.inView === false, 'before the click the quoted reply is out of view');
  const replyRow = panel.locator('[data-testid="group-chat-thread-message"]').filter({ hasText: answer }).first();
  await replyRow.locator('[data-testid="group-chat-quote-open"]').click();
  const jumped = await until(async () => (await quotedBox())?.inView === true, 5000);
  record(jumped, `clicking the card scrolls the quoted reply into view (${JSON.stringify(await quotedBox())})`);
  record((await quotedBox())?.flash === 'true', 'and flashes it');
  record(await until(async () => (await quotedBox())?.flash === null, 5000), 'the flash lets go again');
  await page.screenshot({ path: shot('group-chat-thread-quote-jump.png') });

  // Deleting a quoted message clears the thread quote bar immediately (#102).
  const quotedThenDeleted = (await say('reply about to be deleted while quoted', root)).sendGroupChatMessage.index;
  const quotedThenDeletedRow = panel.locator(`[data-testid="group-chat-thread-message"][data-index="${quotedThenDeleted}"]`);
  await quotedThenDeletedRow.waitFor({ state: 'visible', timeout: 10_000 });
  await quotedThenDeletedRow.scrollIntoViewIfNeeded();
  await quotedThenDeletedRow.hover();
  await quotedThenDeletedRow.locator('[data-testid="group-chat-thread-quote"]').click();
  record(await until(async () => (await panel.locator('[data-testid="group-chat-thread-replying"]').count()) === 1, 5000), 'quoting a reply before deletion shows the thread quote bar');
  await graphql('mutation ($id: ID!, $idx: Int!) { deleteGroupChatMessage(id: $id, index: $idx) { index } }', { id: chatId, idx: quotedThenDeleted });
  record(await until(async () => (await panel.locator('[data-testid="group-chat-thread-replying"]').count()) === 0, 5000), 'deleting the quoted message clears the thread quote bar');

  // Switching threads in-place through a message jump (jumpTo -> setThread) clears any pending quote (#102).
  const root2 = (await say('second thread root for jump check')).sendGroupChatMessage.index;
  const reply2 = (await say('reply inside second thread', root2)).sendGroupChatMessage.index;
  const crossJumpIndex = (
    await graphql(
      'mutation ($id: ID!, $t: String!, $r: Int, $p: Int) { sendGroupChatMessage(id: $id, text: $t, replyTo: $r, parentIndex: $p) { index } }',
      { id: chatId, t: 'cross-thread quote to trigger in-place jumpTo', r: reply2, p: root },
    )
  ).sendGroupChatMessage.index;
  const crossRow = panel.locator(`[data-testid="group-chat-thread-message"][data-index="${crossJumpIndex}"]`);
  await crossRow.waitFor({ state: 'visible', timeout: 10_000 });
  const stillLiveRow = panel.locator(`[data-testid="group-chat-thread-message"][data-index="${quotedReply}"]`);
  await stillLiveRow.scrollIntoViewIfNeeded();
  await stillLiveRow.hover();
  await stillLiveRow.locator('[data-testid="group-chat-thread-quote"]').click();
  record(await until(async () => (await panel.locator('[data-testid="group-chat-thread-replying"]').count()) === 1, 5000), 'thread quote bar is active before in-place jump to another thread');
  await crossRow.scrollIntoViewIfNeeded();
  await crossRow.locator('[data-testid="group-chat-quote-open"]').click();
  const jumpedToThread2 = await until(
    async () => (await panel.locator(`[data-testid="group-chat-thread-message"][data-index="${reply2}"]`).count()) === 1,
    10_000,
  );
  record(jumpedToThread2, 'in-place message jump switches the panel to the other thread');
  record((await panel.locator('[data-testid="group-chat-thread-replying"]').count()) === 0, 'switching threads through an in-place message jump leaves the new thread composer unquoted');
} catch (cause) {
  // finish() ends the process from the finally below, so a throw would otherwise go unsaid and count as a pass.
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  if (chatId !== null) await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: chatId }).catch(() => undefined);
  await finish(browser);
}
