/**
 * Reactions in a channel, and the @-names in its messages set apart.
 *
 * - A message hovered shows a small reaction button; it opens a short row of
 *   emoji with "more" behind it, and choosing one puts a chip under the
 *   message - "👍 1" - marked as the reader's own.
 * - The chip arrives live on the other person's page, without a reload;
 *   their click on it makes it "👍 2" on both pages, and its title names who.
 * - Clicking one's own chip again takes the reaction back.
 * - "more" opens the fuller grid, and an emoji from it is a chip of its own.
 * - The chips sit under the message they belong to.
 * - `@Name` of a member is drawn as a mention chip in a sent message, the
 *   reader's own name more strongly (data-mine), on both pages - and `@Name`
 *   inside inline code stays code, with no chip in it.
 * - The sender's own bubble is Markdown as everybody else's line is: a fenced
 *   block is a code box with Copy on both pages, with no backticks left.
 * - At 390 px the picker stays on the screen: hung from a narrow message's
 *   right edge it ran off the left (x=-47), taking 👍 and ❤️ with it.
 *
 * Makes its own channel and its own second person, and posts into nothing
 * else. No model: nothing here asks an agent. The second person is left with
 * no role and an unknown password, as group-chat-check leaves its own.
 */
import { BASE, USER, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzReactions';
const MATE = 'zzreactmate';
const MATE_NAME = 'React Mate';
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

/** The second person: an internal user holding the built-in roles, so it can open the workspace. */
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

/** The chips drawn on [on] under the message whose text holds [text]: emoji, count, own, title, and where. */
const chips = (on, text) =>
  on.evaluate((wanted) => {
    const message = [...document.querySelectorAll('[data-testid="group-chat-message"]')].find((one) => one.innerText.includes(wanted));
    if (!message) return null;
    let row = message.nextElementSibling;
    while (row && row.getAttribute('data-testid') !== 'group-chat-reactions' && row.getAttribute('data-testid') !== 'group-chat-message') row = row.nextElementSibling;
    if (!row || row.getAttribute('data-testid') !== 'group-chat-reactions') return [];
    const under = message.getBoundingClientRect();
    // The bubble - or, on somebody else's line, the words - the chips answer.
    const bubble = message.querySelector('[data-testid="group-chat-text"]')?.getBoundingClientRect() ?? under;
    return [...row.querySelectorAll('[data-testid="group-chat-reaction"]')].map((chip) => {
      const box = chip.getBoundingClientRect();
      const [glyph, number] = [...chip.children].map((one) => one.getBoundingClientRect());
      return {
        emoji: chip.getAttribute('data-emoji'),
        count: Number(chip.getAttribute('data-count')),
        mine: chip.getAttribute('data-mine') === 'true',
        title: chip.getAttribute('title'),
        gap: Math.round(box.top - under.bottom),
        left: Math.round(box.left),
        right: Math.round(box.right),
        bubbleLeft: Math.round(bubble.left),
        bubbleRight: Math.round(bubble.right),
        bubbleGap: Math.round(box.top - bubble.bottom),
        inset: { start: Math.round((glyph?.left ?? 0) - box.left), end: Math.round(box.right - (number?.right ?? 0)) },
      };
    });
  }, text);

/** The mention chips inside the message whose text holds [text], and whether any sits inside code. */
const mentions = (on, text) =>
  on.evaluate((wanted) => {
    const message = [...document.querySelectorAll('[data-testid="group-chat-message"]')].find((one) => one.innerText.includes(wanted));
    if (!message) return null;
    const marked = [...message.querySelectorAll('[data-mention]')];
    return {
      names: marked.map((one) => one.getAttribute('data-mention')),
      mine: marked.filter((one) => one.getAttribute('data-mine') === 'true').map((one) => one.getAttribute('data-mention')),
      inCode: [...message.querySelectorAll('code [data-mention]')].length,
      codes: [...message.querySelectorAll('code')].map((one) => one.textContent),
      // Set apart: a background the words around it do not have.
      background: marked[0] ? getComputedStyle(marked[0]).backgroundColor : null,
    };
  }, text);

/** Opens the picker on the message whose text holds [text], on [on]. */
async function openPicker(on, text) {
  const message = on.locator('[data-testid="group-chat-message"]', { hasText: text }).first();
  await message.hover();
  // The button never lies over the message's time: on the reader's own message it sat in the corner, on it.
  const clash = await message.evaluate((row) => {
    const button = row.querySelector('[data-testid="group-chat-react"]')?.getBoundingClientRect();
    const time = row.querySelector('[class*="sentAt"]')?.getBoundingClientRect();
    if (!button || !time || time.width === 0) return false;
    return !(button.right <= time.left || time.right <= button.left || button.bottom <= time.top || time.bottom <= button.top);
  });
  record(!clash, 'the reaction button does not cover the message time');
  // On somebody else's message it sits right beside the bubble - it was anchored to the row's right
  // edge, across the whole channel from the message it reacts to.
  const beside = await message.evaluate((row) => {
    const mine = row.className.includes('userRow');
    const held = row.querySelector('[data-testid="group-chat-react"]');
    // Nobody reacts to their own message, so it has no reaction button at all (#60).
    if (mine) return { ok: held === null, gap: held === null ? 'none, as it should be' : 'present', mine };
    // The whole row - the reaction button and More beside it - is what hangs at the message's right edge.
    const button = held?.closest('[data-reaction-picker]')?.getBoundingClientRect() ?? held?.getBoundingClientRect();
    const words = row.querySelector('[data-testid="group-chat-text"]') ?? row.querySelector('[class*="assistantBody"]');
    const bubble = words?.getBoundingClientRect();
    if (!button || !bubble) return { ok: false, gap: null, mine };

    // Somebody else's: under the text, its right edge at the message's (#60).
    const body = row.querySelector('[class*="assistantBody"]')?.getBoundingClientRect() ?? bubble;
    const below = button.top - bubble.bottom;
    const right = Math.abs(button.right - body.right);
    return { ok: below >= -2 && below <= 40 && right <= 12, gap: `${Math.round(below)}px below, ${Math.round(right)}px off the right edge`, mine };
  });
  record(beside.ok, `${beside.mine ? 'the own message has no reaction button' : "the reaction button sits under the other person's message, at its right"} (${beside.gap})`);
  await message.locator('[data-testid="group-chat-react"]').click();
  return on.locator('[data-testid="group-chat-reaction-picker"]').waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false);
}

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

  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(800);

  const send = async (on, text) => {
    await on.fill('[data-testid="group-chat-input"]', text);
    await on.keyboard.press('Escape');
    await on.click('[data-testid="group-chat-send"]');
  };

  other = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
  });
  const signedIn = await other.request.post(`${BASE}/api/session`, { data: { username: MATE, password: MATE_PASSWORD } });
  record(signedIn.ok(), `the second person signs in (${signedIn.status()})`);
  const matePage = await other.newPage();
  await matePage.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await matePage.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  await matePage.waitForTimeout(800);

  /* ------------------------------------------------------------ mentions */

  const hello = `hello @${MATE} and \`@${MATE}\` in code ${stamp}`;
  await send(page, hello);
  await until(async () => (await mentions(page, `in code ${stamp}`)) !== null, 10_000);
  const mineSide = await mentions(page, `in code ${stamp}`);
  record(
    JSON.stringify(mineSide?.names) === JSON.stringify([MATE]) && mineSide.mine.length === 0,
    `in the sender's own bubble, @${MATE} is a mention chip - once, not inside the backticks - and not marked as the reader's (${JSON.stringify(mineSide)})`,
  );
  record(mineSide?.background !== null && mineSide?.background !== 'rgba(0, 0, 0, 0)', `the chip is set apart by a background of its own (${mineSide?.background})`);

  await until(async () => (await mentions(matePage, `in code ${stamp}`)) !== null, 10_000);
  const theirSide = await mentions(matePage, `in code ${stamp}`);
  record(
    JSON.stringify(theirSide?.mine) === JSON.stringify([MATE]) && theirSide.inCode === 0 && theirSide.codes.some((one) => one === `@${MATE}`),
    `on the named person's page the same mention is marked as theirs, and the one in inline code stays code with no chip in it (${JSON.stringify(theirSide)})`,
  );

  const back = `thanks @${USER} ${stamp}`;
  await send(matePage, back);
  await until(async () => (await mentions(page, back)) !== null, 10_000);
  const named = await mentions(page, back);
  record(
    JSON.stringify(named?.mine) === JSON.stringify([USER]),
    `a message naming the reader, drawn as Markdown on their page, marks their name as theirs (${JSON.stringify(named)})`,
  );

  // On a line that names the reader the row is drawn in amber; the actions hang below it, never inside it (#60).
  const amberRow = page.locator('[data-testid="group-chat-message"][data-for-me="true"]').filter({ hasText: back }).last();
  await amberRow.hover();
  const underAmber = await amberRow.evaluate((row) => {
    const actions = row.querySelector('[data-reaction-picker]')?.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    return actions ? { below: Math.round(actions.top - box.bottom), right: Math.round(box.right - actions.right) } : null;
  });
  record(underAmber !== null && underAmber.below >= 0 && underAmber.below <= 12, `on a line naming the reader the actions sit below its amber row, not on it (${JSON.stringify(underAmber)})`);

  /* --------------------------------------------- the sender's own Markdown */

  const fenced = `Look at this ${stamp}:\n\n\`\`\`kotlin\nval x = 1\n\`\`\``;
  await page.fill('[data-testid="group-chat-input"]', fenced);
  await page.keyboard.press('Escape');
  await page.click('[data-testid="group-chat-send"]');
  /** The code boxes in the message saying [text], and whether its words still show the fences. */
  const fences = (on, text) =>
    on.evaluate((wanted) => {
      const message = [...document.querySelectorAll('[data-testid="group-chat-message"]')].find((one) => one.innerText.includes(wanted));
      if (!message) return null;
      const box = message.querySelector('[data-testid="code-block"]');
      const words = message.querySelector('[data-testid="group-chat-text"]');
      const bubble = words?.getBoundingClientRect();
      const drawn = box?.getBoundingClientRect();
      return {
        boxes: message.querySelectorAll('[data-testid="code-block"]').length,
        copy: box ? box.querySelectorAll('button').length : 0,
        backticks: (words?.innerText ?? '').includes('```'),
        code: box?.querySelector('code')?.textContent?.trim() ?? null,
        inside: bubble && drawn ? drawn.left >= bubble.left - 1 && drawn.right <= bubble.right + 1 : false,
      };
    }, text);
  await until(async () => (await fences(page, `Look at this ${stamp}`))?.boxes === 1, 10_000);
  const ownFence = await fences(page, `Look at this ${stamp}`);
  record(
    ownFence?.boxes === 1 && ownFence.copy >= 1 && !ownFence.backticks && ownFence.code === 'val x = 1' && ownFence.inside,
    `in the sender's own bubble a fenced block is a code box with Copy, inside the bubble, no backticks shown (${JSON.stringify(ownFence)})`,
  );
  await until(async () => (await fences(matePage, `Look at this ${stamp}`))?.boxes === 1, 10_000);
  const theirFence = await fences(matePage, `Look at this ${stamp}`);
  record(theirFence?.boxes === 1 && !theirFence.backticks, `and the same on the other person's page (${JSON.stringify(theirFence)})`);
  await page.screenshot({ path: shot('group-chat-own-markdown.png') });

  /* ----------------------------------------------------------- reactions */

  record(await openPicker(page, back), 'hovering a message shows the reaction button, and it opens the picker');
  const quick = await page.locator('[data-testid="group-chat-reaction-picker"] [data-testid="group-chat-reaction-option"]').evaluateAll((all) => all.map((one) => one.getAttribute('data-emoji')));
  record(quick.length === 8 && quick.includes('👍') && quick.includes('🙏'), `the picker offers a short row first (${quick.join(' ')})`);
  await page.locator('[data-testid="group-chat-reaction-picker"] [data-emoji="👍"]').click();

  const one = await until(async () => JSON.stringify((await chips(page, back))?.map((c) => [c.emoji, c.count, c.mine])) === JSON.stringify([['👍', 1, true]]), 5000);
  record(one, `choosing 👍 draws a chip "👍 1" under the message, marked as the reader's own (${JSON.stringify(await chips(page, back))})`);
  record((await page.locator('[data-testid="group-chat-reaction-picker"]').count()) === 0, 'and the picker closes');
  const placed = (await chips(page, back))?.[0];
  record(placed !== undefined && placed.gap >= -12 && placed.gap <= 16, `the chip sits under the message it belongs to (${placed?.gap}px below it)`);

  const live = await until(
    async () => JSON.stringify((await chips(matePage, back))?.map((c) => [c.emoji, c.count, c.mine])) === JSON.stringify([['👍', 1, false]]),
    10_000,
  );
  record(live, `the other person sees it live, not as their own (${JSON.stringify(await chips(matePage, back))})`);

  await matePage.locator('[data-testid="group-chat-reaction"][data-emoji="👍"]').first().click();
  const two = await until(async () => (await chips(page, back))?.[0]?.count === 2, 10_000);
  const both = (await chips(page, back))?.[0];
  record(two, `their click on the chip adds theirs: "👍 2" on the first page, live (${JSON.stringify(both)})`);
  record(/React Mate/.test(both?.title ?? ''), `and the chip's title names who reacted ("${both?.title}")`);
  await page.screenshot({ path: shot('group-chat-reactions.png') });

  await page.locator('[data-testid="group-chat-reaction"][data-emoji="👍"]').first().click();
  const off = await until(async () => {
    const now = (await chips(page, back))?.[0];
    return now?.count === 1 && now.mine === false;
  }, 5000);
  record(off, `clicking one's own chip again takes it back: "👍 1", not the reader's (${JSON.stringify(await chips(page, back))})`);
  const offThere = await until(async () => {
    const now = (await chips(matePage, back))?.[0];
    return now?.count === 1 && now.mine === true;
  }, 10_000);
  record(offThere, `and the other page follows (${JSON.stringify(await chips(matePage, back))})`);

  /* ---------------------------------------------------------------- more */

  // Nobody reacts to their own message (#60): the reader's own line has no button to hover to.
  const ownRow = page.locator('[data-testid="group-chat-message"]').filter({ hasText: `in code ${stamp}` }).last();
  await ownRow.hover();
  record((await ownRow.locator('[data-testid="group-chat-react"]').count()) === 0, "one's own message offers no reaction button");
  // So the fuller grid is opened by the other member, on the reader's message.
  await openPicker(matePage, `in code ${stamp}`);
  await matePage.locator('[data-testid="group-chat-reaction-more"]').click();
  const grid = await matePage.locator('[data-testid="group-chat-reaction-grid"] [data-testid="group-chat-reaction-option"]').count();
  record(grid >= 40, `"more" opens the fuller grid (${grid} emoji)`);
  await matePage.locator('[data-testid="group-chat-reaction-grid"] [data-emoji="🚀"]').click();
  const rocket = await until(async () => (await chips(page, `in code ${stamp}`))?.some((c) => c.emoji === '🚀' && c.count === 1), 5000);
  record(rocket, `an emoji from the grid is a chip of its own (${JSON.stringify(await chips(page, `in code ${stamp}`))})`);

  /*
   * The chips line up with the words they answer: under one's own bubble, drawn on the right, flush with
   * its right edge - they used to stop 40px short of it, kept clear of a face that is on the bubble's left -
   * and under somebody else's line flush with its left edge; tucked a few pixels below either, and the chip
   * as roomy on the emoji's side as on the count's.
   */
  const ownChip = (await chips(page, `in code ${stamp}`))?.[0];
  record(
    ownChip !== undefined && Math.abs(ownChip.right - ownChip.bubbleRight) <= 2,
    `under one's own bubble the chip's right edge is the bubble's (${ownChip?.right} against ${ownChip?.bubbleRight})`,
  );
  record(ownChip !== undefined && ownChip.bubbleGap >= 2 && ownChip.bubbleGap <= 8, `a few pixels below the bubble (${ownChip?.bubbleGap}px)`);
  record(
    ownChip !== undefined && Math.abs(ownChip.inset.start - ownChip.inset.end) <= 2 && ownChip.inset.start >= 4,
    `the chip's padding is even around the emoji and the count (${JSON.stringify(ownChip?.inset)})`,
  );
  const theirChip = (await chips(page, back))?.[0];
  record(
    theirChip !== undefined && Math.abs(theirChip.left - theirChip.bubbleLeft) <= 2,
    `under somebody else's line the chip starts where the words do (${theirChip?.left} against ${theirChip?.bubbleLeft})`,
  );
  record(theirChip !== undefined && theirChip.bubbleGap >= 2 && theirChip.bubbleGap <= 8, `a few pixels below them (${theirChip?.bubbleGap}px)`);
  // On a phone the log's rows are closer together, and the chips must still clear the message (Codex, at 390 px).
  const wide = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  const phoneOwn = (await chips(page, `in code ${stamp}`))?.[0];
  const phoneTheirs = (await chips(page, back))?.[0];
  record(
    phoneOwn !== undefined && phoneTheirs !== undefined && phoneOwn.bubbleGap >= 2 && phoneOwn.bubbleGap <= 8 && phoneTheirs.bubbleGap >= 2 && phoneTheirs.bubbleGap <= 8,
    `at phone width the chips are still a few pixels under their messages, never on them (${phoneOwn?.bubbleGap}px, ${phoneTheirs?.bubbleGap}px)`,
  );
  // The picker on somebody else's short line, hung from its right edge, stays on the screen.
  await page.locator('[data-testid="group-chat-message"]', { hasText: back }).first().scrollIntoViewIfNeeded();
  await openPicker(page, back);
  const phonePicker = await page.evaluate(() => {
    const picker = document.querySelector('[data-testid="group-chat-reaction-picker"]');
    if (!picker) return null;
    const box = picker.getBoundingClientRect();
    const options = [...picker.querySelectorAll('[data-testid="group-chat-reaction-option"]')].map((one) => one.getBoundingClientRect());
    return {
      left: Math.round(box.left),
      right: Math.round(box.right),
      width: window.innerWidth,
      optionsOn: options.filter((one) => one.left >= 0 && one.right <= window.innerWidth).length,
      options: options.length,
    };
  });
  record(
    phonePicker !== null && phonePicker.left >= 0 && phonePicker.right <= phonePicker.width && phonePicker.optionsOn === phonePicker.options,
    `at 390 px the reaction picker is on the screen, every emoji with it (${JSON.stringify(phonePicker)})`,
  );
  await page.screenshot({ path: shot('group-chat-reactions-picker-390.png') });
  await page.keyboard.press('Escape');
  // And the channel's header still says which channel it is: its faces squeezed the title to one letter there.
  const phoneTitle = Math.round((await page.getByTestId('group-chat-title').boundingBox())?.width ?? 0);
  record(phoneTitle >= Math.min(100, Math.round((await page.getByTestId('group-chat-title').evaluate((h) => h.scrollWidth)))), `at phone width the channel's name has room (${phoneTitle}px)`);
  if (wide) await page.setViewportSize(wide);
  await page.waitForTimeout(400);
  await page.screenshot({ path: shot('group-chat-reactions-aligned.png') });

  // And after a reload, the thread brings its reactions with it.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  const kept = await until(async () => (await chips(page, back))?.[0]?.count === 1 && (await chips(page, `in code ${stamp}`))?.[0]?.emoji === '🚀', 10_000);
  record(kept, `read again, the thread carries its reactions (${JSON.stringify(await chips(page, back))}, ${JSON.stringify(await chips(page, `in code ${stamp}`))})`);
} catch (cause) {
  // finish() ends the process from the finally below, so a throw would otherwise go unsaid and count as a pass.
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  /* ------------------------------------------------------------ tidy up */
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
