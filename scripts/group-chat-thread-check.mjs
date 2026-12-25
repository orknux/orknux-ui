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
 * - Measured at 1280 (menu open), 1600 and a 390 phone: the panel lies inside the window, beside the
 *   channel's messages and not over them where there is room, over the whole channel on a phone; nothing in
 *   it runs past its edge, and its Close and Send are inside it.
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

/** The second person, made or brought back to the built-in roles with a password of this run's. */
async function person() {
  const roles = (await graphql('{ roles { id builtin } }')).roles.filter((one) => one.builtin).map((one) => one.id);
  const held = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: MATE })).users.find((one) => one.username === MATE);
  let id = held?.id;
  if (id !== undefined) {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id, input: { displayName: 'Thread Mate', roleIds: roles } });
  } else {
    id = (await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', { input: { username: MATE, displayName: 'Thread Mate', roleIds: roles } })).createUser.id;
  }
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id, p: MATE_PASSWORD });
  return id;
}

let other = null;
let mateId;
try {
  await sweep();
  mateId = await person();
  const made = await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}`, people: [MATE] },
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
  // One's own message carries it below the message, at its right edge (alice #873), not inside the message's row.
  const reply = page.locator(`[data-thread-for="${root}"] [data-testid="group-chat-thread-reply"]`);
  record((await reply.count()) === 1, 'a message of a channel - one\'s own included - has a Reply in thread action');
  const ownPlacement = await row.evaluate((el, at) => {
    const btn = document.querySelector(`[data-thread-for="${at}"] [data-testid="group-chat-thread-reply"]`)?.getBoundingClientRect();
    const bubble = el.querySelector('[data-testid="group-chat-text"]')?.getBoundingClientRect();
    if (!btn || !bubble) return null;
    const overlaps = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
    const seen = [...document.querySelectorAll('[data-testid="group-chat-seen"]')].map((one) => one.getBoundingClientRect());
    return {
      belowBubble: btn.top >= bubble.bottom - 1,
      atRight: btn.left > bubble.left + bubble.width / 2,
      overlapsBubble: overlaps(btn, bubble),
      overlapsSeen: seen.some((one) => overlaps(btn, one)),
    };
  }, root);
  record(ownPlacement !== null && ownPlacement.belowBubble && ownPlacement.atRight && !ownPlacement.overlapsBubble && !ownPlacement.overlapsSeen, `own Reply in thread sits below the bubble at its right edge, over neither the bubble nor the read receipts (${JSON.stringify(ownPlacement)})`);
  record((await page.locator('[data-testid="group-chat-thread"]').count()) === 0, 'and no thread panel is open until it is used');

  await reply.click();
  await page.waitForSelector('[data-testid="group-chat-thread"]', { state: 'visible', timeout: 10_000 });
  const opened = await page.locator('[data-testid="group-chat-thread-message"]').allInnerTexts();
  record(opened.length === 1 && /what do we ship\?/.test(opened[0]), `the panel opens on the message the thread is of (${JSON.stringify(opened)})`);

  /* ------------------------------------------------ typing & deleting in a long thread reply (#113, #114) */
  {
    const box = page.locator('[data-testid="group-chat-thread-input"]');
    const seed = 'word '.repeat(70).trim();
    await box.fill(seed);
    await box.focus();
    const t0 = Date.now();
    await page.keyboard.type(' trailing text for perf check', { delay: 0 });
    for (let i = 0; i < 29; i++) await page.keyboard.press('Backspace');
    const elapsed = Date.now() - t0;
    const after = await box.inputValue();
    record(after === seed && elapsed < 3000, `typing and deleting in a long thread reply stays accurate and responsive (${elapsed}ms)`);
    await box.fill('');
  }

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
  // A second page of the same session: what is heard live is what another tab, or another person, sees.
  other = await page.context().newPage();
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

  /* ------------------------------------------------ room under a reply's reactions */
  // A reaction on the reply: its chips keep a little room under them, inside the reply's own box (alice, rc.18).
  await graphql('mutation ($g: ID!, $i: Int!) { reactToGroupChatMessage(groupChatId: $g, messageIndex: $i, emoji: "👍", on: true) { emoji } }', { g: id, i: deeper.index });
  await page.waitForFunction((at) => document.querySelector(`[data-testid="group-chat-thread-message"][data-index="${at}"] [data-testid="group-chat-reaction"]`) !== null, deeper.index, { timeout: 10_000 }).catch(() => undefined);
  const room = await page.evaluate((at) => {
    const reply = document.querySelector(`[data-testid="group-chat-thread-message"][data-index="${at}"]`);
    const chip = reply?.querySelector('[data-testid="group-chat-reaction"]');
    return reply && chip ? Math.round(reply.getBoundingClientRect().bottom - chip.getBoundingClientRect().bottom) : null;
  }, deeper.index);
  record(room !== null && room >= 6, `a reply's reaction chips keep room under them (${room}px)`);

  /* ------------------------------------------------ close, and open again from the count */
  await page.screenshot({ path: shot('group-chat-thread.png') });
  await page.click('[data-testid="group-chat-thread-close"]');
  record((await page.locator('[data-testid="group-chat-thread"]').count()) === 0, 'the x closes the panel');
  await page.click('[data-testid="group-chat-thread-link"]');
  await page.waitForSelector('[data-testid="group-chat-thread"]', { state: 'visible', timeout: 10_000 });
  record((await page.locator('[data-testid="group-chat-thread-message"]').count()) === 3, 'the count opens the thread again, with the message and both replies');

  /* ------------------------------------------------ somebody else replies; their message in the channel has the action too */
  const mate = await browser.newContext({ baseURL: BASE });
  const mateIn = await mate.request.post(`${BASE}/api/session`, { data: { username: MATE, password: MATE_PASSWORD } });
  record(mateIn.ok(), `the second person signs in (${mateIn.status()})`);
  const mateSays = async (text, parentIndex) => (await (await mate.request.post(`${BASE}/graphql`, {
    data: { query: 'mutation ($id: ID!, $t: String!, $p: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $p) { index parentIndex } }', variables: { id, t: text, p: parentIndex ?? null } },
  })).json()).data?.sendGroupChatMessage;
  const fromMate = await mateSays('I can take the docs', root);
  record(fromMate?.parentIndex === root, 'the second person\'s reply goes in the same thread');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="group-chat-thread-message"]').length === 4, null, { timeout: 10_000 });
  // A reaction on it, somebody else's: in line with the words, not indented a second time (alice #1149).
  await graphql('mutation ($g: ID!, $i: Int!) { reactToGroupChatMessage(groupChatId: $g, messageIndex: $i, emoji: "👍", on: true) { emoji } }', { g: id, i: fromMate.index });
  await page.waitForFunction((at) => document.querySelector(`[data-testid="group-chat-thread-message"][data-index="${at}"] [data-testid="group-chat-reaction"]`) !== null, fromMate.index, { timeout: 10_000 }).catch(() => undefined);
  const lined = await page.evaluate((at) => {
    const reply = document.querySelector(`[data-testid="group-chat-thread-message"][data-index="${at}"]`);
    const chip = reply?.querySelector('[data-testid="group-chat-reaction"]')?.getBoundingClientRect();
    const words = reply?.querySelector('p')?.getBoundingClientRect();
    return chip && words ? { offset: Math.round(chip.left - words.left), below: Math.round(chip.top - words.bottom) } : null;
  }, fromMate.index);
  record(lined !== null && Math.abs(lined.offset) <= 1 && lined.below >= 6, `a reaction given to somebody's reply starts under its first word, with room above it (${JSON.stringify(lined)})`);
  await page.screenshot({ path: shot('group-chat-thread-reaction.png') });
  const theirs = await mateSays('a message of mine in the channel');
  await page.waitForSelector(`[data-testid="group-chat-message"][data-index="${theirs.index}"]`, { timeout: 10_000 });
  const theirRow = page.locator(`[data-testid="group-chat-message"][data-index="${theirs.index}"]`);
  await theirRow.hover();
  record((await theirRow.locator('[data-testid="group-chat-thread-reply"]').count()) === 1 && (await theirRow.locator('[data-testid="group-chat-reply"]').count()) === 1,
    'somebody else\'s message has Reply in thread beside Reply, which quotes');

  /* ------------------------------------------------ where the panel lies, at three widths */
  await say('a long reply that has to wrap inside the panel rather than run past it: ' + 'word '.repeat(40) + 'https://example.invalid/' + 'x'.repeat(120), root);
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="group-chat-thread-message"]').length === 5, null, { timeout: 10_000 });
  const lastWord = await mateSays('last word', root);
  await mate.close();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="group-chat-thread-message"]').length === 6, null, { timeout: 10_000 });
  for (const [width, height] of [[1280, 800], [1600, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    await page.screenshot({ path: shot(`group-chat-thread-${width}.png`) });
    const m = await page.evaluate(() => {
      const box = (el) => (el === null ? null : el.getBoundingClientRect().toJSON());
      const panel = document.querySelector('[data-testid="group-chat-thread"]');
      const spilled = [...document.querySelectorAll('[data-testid="group-chat-thread-message"]')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.getAttribute('data-index'));
      // Consecutive replies without reactions: vertical gap from one reply's last text line to the next reply's author line (#121).
      const replies = [...document.querySelectorAll('[data-testid="group-chat-thread-message"]:not([data-root="true"])')];
      const gaps = [];
      for (let i = 0; i < replies.length - 1; i++) {
        if (replies[i].querySelector('[data-testid="group-chat-reaction"]')) continue;
        const text = replies[i].querySelector('p:last-of-type')?.getBoundingClientRect();
        const nextByline = replies[i + 1].firstElementChild?.getBoundingClientRect();
        if (text && nextByline) gaps.push(Math.round(nextByline.top - text.bottom));
      }
      return {
        vw: document.documentElement.clientWidth,
        vh: window.innerHeight,
        pageScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        panel: box(panel),
        log: box(document.querySelector('[data-testid="group-chat-messages"]')),
        close: box(document.querySelector('[data-testid="group-chat-thread-close"]')),
        send: box(document.querySelector('[data-testid="group-chat-thread-send"]')),
        input: box(document.querySelector('[data-testid="group-chat-thread-input"]')),
        spilled,
        gaps,
      };
    });
    const inside = (inner, outer) => inner !== null && outer !== null && inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5 && inner.top >= outer.top - 0.5 && inner.bottom <= outer.bottom + 0.5;
    const at = `at ${width}`;
    record(m.panel !== null && m.panel.left >= -0.5 && m.panel.right <= m.vw + 0.5 && m.panel.bottom <= m.vh + 0.5, `${at} the panel lies inside the window (${JSON.stringify(m.panel)}, ${m.vw}x${m.vh})`);
    record(m.pageScroll <= 0, `${at} the page does not scroll sideways (${m.pageScroll}px over)`);
    if (width > 900) {
      record(m.log !== null && m.log.right <= m.panel.left + 0.5, `${at} the panel is beside the channel's messages, not over them (log right ${m.log?.right}, panel left ${m.panel.left})`);
      record(Math.abs(m.panel.width - 380) <= 1, `${at} the panel is 380px wide (${m.panel.width})`);
      record(m.log !== null && m.log.width >= 400, `${at} the channel keeps room to be read (${m.log?.width}px)`);
    } else {
      record(m.panel.width >= m.vw - 1, `${at} the panel covers the channel's whole width (${m.panel.width} of ${m.vw})`);
    }
    record(inside(m.close, m.panel) && inside(m.send, m.panel) && inside(m.input, m.panel), `${at} Close, the box and Send are inside the panel`);
    record(m.input !== null && m.send !== null && m.input.right <= m.send.left + 0.5, `${at} the box ends before Send begins`);
    record(m.spilled.length === 0, `${at} no message in the panel runs past its edge (${JSON.stringify(m.spilled)})`);
    record(m.gaps.length >= 2 && m.gaps.every((g) => g >= 8 && g <= 24), `${at} consecutive thread replies sit densely without ~50px gaps (${JSON.stringify(m.gaps)})`);

    // The reactions to choose from, under the thread's last message: all of them inside the list, not cut off by its edges (alice #1138).
    const last = page.locator(`[data-testid="group-chat-thread-message"][data-index="${lastWord.index}"]`);
    const picked = () => page.evaluate(() => {
      const list = document.querySelector('[data-testid="group-chat-thread-messages"]').getBoundingClientRect();
      const all = [...document.querySelectorAll('[data-testid="group-chat-thread-messages"] [data-testid="group-chat-reaction-option"]')].map((one) => one.getBoundingClientRect());
      return { all: all.length, cut: all.filter((one) => one.left < list.left || one.right > list.right || one.top < list.top || one.bottom > list.bottom + 0.5).length };
    });
    // Its buttons are at its bottom right corner, under the words, or beside the chips where it has some - not at its top (alice #1794).
    const corner = async (index) => {
      const row = page.locator(`[data-testid="group-chat-thread-message"][data-index="${index}"]`);
      await row.scrollIntoViewIfNeeded();
      await row.locator('p').last().hover();
      await page.waitForTimeout(200);
      return row.evaluate((el) => {
        const list = el.parentElement.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        const button = el.querySelector('[data-testid="group-chat-thread-react"]');
        const at = button.parentElement.getBoundingClientRect();
        // Every button of the bar is the one under the pointer at its own middle: none lies under another or another message.
        const reached = [...button.parentElement.querySelectorAll(':scope > button')].every((one) => {
          const own = one.getBoundingClientRect();
          return document.elementFromPoint(own.left + own.width / 2, own.top + own.height / 2)?.closest('button') === one;
        });
        const words = [...el.querySelectorAll('p')].at(-1).getBoundingClientRect();
        const chips = [...el.querySelectorAll('[data-testid="group-chat-reaction"]')].map((one) => one.getBoundingClientRect());
        const chip = chips.at(-1) ?? null;
        return {
          seen: getComputedStyle(button).opacity === '1' && reached,
          right: Math.round(box.right - at.right), under: Math.round(at.top - words.bottom), below: Math.round(at.top - box.bottom),
          level: chip === null ? null : Math.round(at.top - chip.top), clear: chip === null || chip.right <= at.left, inside: at.bottom <= list.bottom + 0.5,
        };
      });
    };
    for (const [what, index] of [['the last message', lastWord.index], ['one with a reaction', fromMate.index]]) {
      const c = await corner(index);
      record(c.seen && c.right <= 1 && c.under >= -1 && c.below >= -34 && c.below <= 8 && c.clear && c.inside && (c.level === null || Math.abs(c.level) <= 2),
        `${at} ${what} in a thread has its buttons at its bottom right corner (${JSON.stringify(c)})`);
    }
    await page.screenshot({ path: shot(`group-chat-thread-corner-${width}.png`) });
    await last.scrollIntoViewIfNeeded();
    await last.hover();
    await last.locator('[data-testid="group-chat-thread-react"]').click();
    const quick = await picked();
    record(quick.all >= 8 && quick.cut === 0, `${at} the reactions offered in the thread are all inside it (${JSON.stringify(quick)})`);
    await page.screenshot({ path: shot(`group-chat-thread-picker-${width}.png`) });
    await page.locator('[data-testid="group-chat-thread-messages"] [data-testid="group-chat-reaction-more"]').click();
    const more = await picked();
    record(more.all > quick.all && more.cut === 0, `${at} and the longer list of them too (${JSON.stringify(more)})`);
    await last.locator('[data-testid="group-chat-thread-react"]').click();
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  /* ------------------------------------------------ a link to a reply - what the bell carries - opens its thread at it */
  await page.goto(`${BASE}/chat/group/${id}?message=${fromMate.index}`, { waitUntil: 'domcontentloaded' });
  const linked = await page.waitForSelector(`[data-testid="group-chat-thread"] [data-testid="group-chat-thread-message"][data-index="${fromMate.index}"]`, { timeout: 15_000 })
    .then(() => true, () => false);
  record(linked, 'a link to a reply - as the bell gives - opens the thread it is in, at that reply');

  /* ------------------------------------------------ closing and reopening a thread preserves unsent draft + code blocks (#113, #114) */
  {
    const tInput = page.locator('[data-testid="group-chat-thread-input"]');
    await tInput.click();
    await tInput.fill('');
    await page.keyboard.type('```ts');
    await page.keyboard.press('Enter');
    const codeField = page.locator('[data-testid="group-chat-thread"] [data-testid="code-box-text"]').first();
    const openedBox = await codeField.waitFor({ timeout: 5_000 }).then(() => true, () => false);
    record(openedBox, 'typing a code fence in the thread composer opens a code block');
    if (openedBox) {
      await codeField.fill('const kept = 42;');
      await tInput.click();
      await tInput.fill('still drafting after close');
      await page.locator('[data-testid="group-chat-thread-close"]').click();
      await page.locator('[data-testid="group-chat-thread"]').waitFor({ state: 'detached', timeout: 5_000 });
      // Reopen the thread via its reply link
      await page.locator('[data-testid="group-chat-thread-link"]').first().click();
      await page.locator('[data-testid="group-chat-thread"]').waitFor({ timeout: 5_000 });
      const keptDraft = await page.locator('[data-testid="group-chat-thread-input"]').inputValue();
      const keptCode = await page.locator('[data-testid="group-chat-thread"] [data-testid="code-box-text"]').first().inputValue().catch(() => '');
      record(
        keptDraft === 'still drafting after close' && keptCode === 'const kept = 42;',
        `closing and reopening the thread preserves unsent draft and code blocks (draft=${JSON.stringify(keptDraft)}, code=${JSON.stringify(keptCode)})`,
      );

      // Delayed in-flight send: closing and reopening while pending must block duplicate submit and clear draft on completion.
      let delayedSends = 0;
      const delayRoute = async (route) => {
        const post = route.request().postData() ?? '';
        if (post.includes('sendGroupChatMessage')) {
          delayedSends += 1;
          await new Promise((r) => setTimeout(r, 700));
        }
        await route.continue();
      };
      await page.route('**/graphql', delayRoute);
      const countBefore = await page.locator('[data-testid="group-chat-thread-message"]').count();
      await page.locator('[data-testid="group-chat-thread-send"]').click();
      await page.waitForTimeout(100);
      await page.locator('[data-testid="group-chat-thread-close"]').click();
      await page.locator('[data-testid="group-chat-thread"]').waitFor({ state: 'detached', timeout: 5_000 });
      await page.locator('[data-testid="group-chat-thread-link"]').first().click();
      await page.locator('[data-testid="group-chat-thread"]').waitFor({ timeout: 5_000 });
      const sendDisabledWhileInFlight = await page.locator('[data-testid="group-chat-thread-send"]').isDisabled();
      record(sendDisabledWhileInFlight, 'reopening a thread while a reply is in flight keeps Send disabled to block duplicate submission');
      await page.waitForFunction(
        (want) => document.querySelectorAll('[data-testid="group-chat-thread-message"]').length === want,
        countBefore + 1,
        { timeout: 10_000 },
      );
      await page.unroute('**/graphql', delayRoute);
      await page.waitForTimeout(150);
      const afterSendDraft = await page.locator('[data-testid="group-chat-thread-input"]').inputValue();
      const afterSendBoxes = await page.locator('[data-testid="group-chat-thread"] [data-testid="code-box-text"]').count();
      await page.locator('[data-testid="group-chat-thread-close"]').click();
      await page.locator('[data-testid="group-chat-thread"]').waitFor({ state: 'detached', timeout: 5_000 });
      await page.locator('[data-testid="group-chat-thread-link"]').first().click();
      await page.locator('[data-testid="group-chat-thread"]').waitFor({ timeout: 5_000 });
      const reopenDraft = await page.locator('[data-testid="group-chat-thread-input"]').inputValue();
      const reopenBoxes = await page.locator('[data-testid="group-chat-thread"] [data-testid="code-box-text"]').count();
      record(
        delayedSends === 1 && afterSendDraft === '' && afterSendBoxes === 0 && reopenDraft === '' && reopenBoxes === 0,
        `in-flight send delivers once and clears cached draft + code blocks (sends=${delayedSends}, draft=${JSON.stringify(afterSendDraft)}/${JSON.stringify(reopenDraft)}, boxes=${afterSendBoxes}/${reopenBoxes})`,
      );
    }
  }

  /* ------------------------------------------------ a direct conversation has none */
  {
    const direct = await graphql('mutation ($w: ID!, $u: String!) { startDirectChat(workspaceId: $w, username: $u) { id } }', { w: WORKSPACE, u: MATE });
    const directId = direct.startDirectChat.id;
    const first = (await graphql('mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }', { id: directId, t: 'hello mate' })).sendGroupChatMessage.index;
    await page.goto(`${BASE}/chat/group/${directId}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 25_000 });
    await page.locator('[data-testid="group-chat-message"]').first().hover();
    record((await page.locator('[data-testid="group-chat-thread-reply"]').count()) === 0, 'a direct conversation draws no Reply in thread action');
    const refused = await graphql('mutation ($id: ID!, $p: Int) { sendGroupChatMessage(id: $id, text: "nope", parentIndex: $p) { index } }', { id: directId, p: first }).then(() => null, (error) => String(error));
    record(refused !== null && /thread/i.test(refused), `and a reply sent to it is refused in words (${JSON.stringify(refused)?.slice(0, 120)})`);
    const kept = (await graphql('query ($id: ID!) { groupChatMessages(id: $id) { content } }', { id: directId })).groupChatMessages;
    // The conversation outlives a run - a direct one is reopened, not made again - so it ends where the message before the refusal is.
    record(kept.length === first + 1, `and nothing was stored (${kept.length} messages, the last at ${first})`);
  }
} catch (cause) {
  // finish() ends the process from the finally below, so a throw would otherwise go unsaid and count as a pass.
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  await sweep().catch(() => undefined);
  await other?.close().catch(() => undefined);
  // The second person keeps no roles and no password anybody knows once the check is done.
  if (mateId !== undefined) {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id: mateId, input: { displayName: 'Thread Mate', roleIds: [] } }).catch(() => undefined);
    await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: `zz-${crypto.randomUUID()}` }).catch(() => undefined);
  }
  await finish(browser);
}
