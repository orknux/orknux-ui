/**
 * Read receipts in a channel, Teams-style, and who is reading or waiting to answer.
 *
 * - Under a message, one muted eye says who has read up to it - a button
 *   labelled "Seen by N", with N drawn beside it only when more than one has:
 *   each member once, at the newest message somebody else wrote that they have
 *   read - never under their own message - and the reader themselves too, as
 *   "You", after the others. It used to be a row of faces, and the person asked
 *   for an eye instead; and it used to leave the reader out, so an agent's line,
 *   read by nobody but the person looking, had no eye at all.
 * - Hovering the eye, or focusing it from the keyboard, opens a popover below
 *   it - never over the message it is about (alice #1097) - listing every reader - a face, the name, and the time they read it - one
 *   row each, counted in the DOM and measured on screen. The pointer leaving
 *   closes it, and so does Escape.
 * - It arrives live: somebody else opening the channel puts them under the
 *   newest message on a page already open on it, without a reload, and a newer
 *   message they read moves them there - off the older one.
 * - The eye sits under the message it belongs to, and the header's member
 *   faces are at least 24px - at 26px with 10px initials they read as specks.
 * - With a model to call (ORKNUX_GROUP_STUB, as group-chat-working-check),
 *   two agents named in one message: one "is working…" and the other "is
 *   waiting to answer" beside it, and the agent that took the message in is
 *   among those the eye under it lists, and its count agrees with its list.
 *   Once the first agent has answered, its line has an eye too: "You" are in it
 *   - the page read it as it arrived - and the agent that wrote it is not.
 *
 * Makes its own channel, its own second person and - with the stub - its own
 * agents, and posts into nothing else. The second person is left with no role
 * and an unknown password, as group-chat-check leaves its own.
 */
import { BASE, USER, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzReadReceipts';
const MATE = 'zzreadmate';
const MATE_NAME = 'Read Mate';
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;
const STUB = process.env.ORKNUX_GROUP_STUB ?? null;
const stamp = Date.now();

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

/* ----------------------------------------------------------- the fixture */

async function sweep() {
  const found = await graphql(
    `query ($w: ID!) {
       modelProviders(workspaceId: $w) { id name }
       workspaceAgents(workspaceId: $w, page: 0, size: 200) { content { id name } }
       groupChats(workspaceId: $w) { id title }
     }`,
    { w: WORKSPACE },
  );
  for (const old of found.groupChats.filter((one) => one.title.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.workspaceAgents.content.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteAgent(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.modelProviders.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { removeModelProvider(id: $id) }', { id: old.id }).catch(() => undefined);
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

/**
 * The receipts drawn on [on], as the message each eye sits under (its author and text), who it says has
 * read it (its data-members, which the popover lists when opened) and the count drawn beside it.
 * Read off the DOM: the row that follows a message is the one that belongs to it.
 */
const receipts = (on) =>
  on.evaluate(() =>
    [...document.querySelectorAll('[data-testid="group-chat-seen"]')].map((row) => {
      let message = row.previousElementSibling;
      while (message && message.getAttribute('data-testid') !== 'group-chat-message' && message.getAttribute('data-testid') !== 'group-chat-thread-message') message = message.previousElementSibling;
      const eye = row.querySelector('[data-testid="group-chat-seen-eye"]');
      const box = eye?.getBoundingClientRect();
      const under = message?.getBoundingClientRect();
      return {
        author: message?.getAttribute('data-author') ?? null,
        text: message?.innerText.replace(/\s+/g, ' ').trim() ?? null,
        faces: (eye?.getAttribute('data-members') ?? '').split(' ').filter((one) => one !== ''),
        label: eye?.getAttribute('aria-label') ?? null,
        count: Number(eye?.getAttribute('data-count') ?? 0),
        // The number drawn beside the eye - none for a single reader.
        drawn: eye?.innerText.trim() ?? null,
        // Faces are inside the popover now, never in the row itself while it is closed.
        loose: row.querySelectorAll('[data-testid="group-chat-seen-face"]').length,
        size: box ? { width: Math.round(box.width), height: Math.round(box.height) } : null,
        // How far below the message it starts: tucked under it, not floating halfway down the column.
        gap: box && under ? Math.round(box.top - under.bottom) : null,
      };
    }),
  );

/**
 * The popover of the eye under the message containing [text], opened by hovering it: whether it opened, and
 * each reader row in it - who, the name drawn, whether a face and a time are drawn - with its place on screen.
 */
async function hoverList(on, text) {
  // The eye that belongs to the message: the receipt row after it, before the next message.
  await on.evaluate((said) => {
    document.querySelectorAll('[data-hover-target]').forEach((one) => one.removeAttribute('data-hover-target'));
    for (const row of document.querySelectorAll('[data-testid="group-chat-seen"]')) {
      let message = row.previousElementSibling;
      while (message && message.getAttribute('data-testid') !== 'group-chat-message' && message.getAttribute('data-testid') !== 'group-chat-thread-message') message = message.previousElementSibling;
      if (message?.textContent?.includes(said)) row.querySelector('[data-testid="group-chat-seen-eye"]')?.setAttribute('data-hover-target', '');
    }
  }, text);
  await on.locator('[data-hover-target]').first().hover();
  await on.waitForSelector('[data-testid="group-chat-seen-popover"]', { state: 'visible', timeout: 3_000 }).catch(() => undefined);
  return on.evaluate(() => {
    const popover = document.querySelector('[data-testid="group-chat-seen-popover"]');
    const eye = popover?.parentElement?.querySelector('[data-testid="group-chat-seen-eye"]');
    const box = popover?.getBoundingClientRect();
    const eyeBox = eye?.getBoundingClientRect();
    const log = document.querySelector('[data-testid="group-chat-messages"]')?.getBoundingClientRect();
    return {
      open: popover !== null,
      expanded: eye?.getAttribute('aria-expanded') ?? null,
      below: box && eyeBox ? Math.round(box.top - eyeBox.bottom) : null,
      // Inside the log it scrolls in, not only the window: under the last message it was cut off by the composer.
      inView: box && log ? box.top >= log.top && box.left >= 0 && box.right <= window.innerWidth && box.bottom <= log.bottom + 1 : false,
      // Nothing in it scrolls while a handful read it: the popover's hover bridge once made it scroll by itself.
      scrolls: [popover, popover?.querySelector('[class*="seenList"]')].some(
        (one) => one instanceof HTMLElement && /(auto|scroll)/.test(getComputedStyle(one).overflowY) && one.scrollHeight > one.clientHeight + 1,
      ),
      count: Number(eye?.getAttribute('data-count') ?? 0),
      rows: [...(popover?.querySelectorAll('[data-testid="group-chat-seen-reader"]') ?? [])].map((one) => {
        const r = one.getBoundingClientRect();
        return {
          member: one.getAttribute('data-member'),
          text: one.textContent?.trim() ?? '',
          self: one.getAttribute('data-self') === 'true',
          face: one.querySelector('[data-testid="group-chat-seen-face"]') !== null,
          // An agent's face is its model's provider - the stand-in's, an OpenAI-shaped one - never the bare chip.
          mark: one.querySelector('[data-testid="group-chat-seen-face"] [data-provider-logo]') !== null,
          height: Math.round(r.height),
          width: Math.round(r.width),
        };
      }),
    };
  });
}

const popoverOpen = (on) => on.evaluate(() => document.querySelector('[data-testid="group-chat-seen-popover"]') !== null);

await sweep();
let mateId;
let other;
try {
  mateId = await person();
  const me = USER;
  const group = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}`, people: [MATE] },
    })
  ).createGroupChat;

  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(1000);

  /* ------------------------------------ the header's member faces are readable */

  const headerFaces = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="group-chat-faces"] > span')].map((one) => {
      const r = one.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height), font: parseFloat(getComputedStyle(one).fontSize) };
    }),
  );
  record(
    headerFaces.length >= 2 && headerFaces.every((one) => one.width >= 24 && one.height >= 24 && one.font >= 11),
    `the header's member faces are at least 24px, their initials at least 11px (${JSON.stringify(headerFaces)})`,
  );
  record(
    headerFaces.length >= 2 && headerFaces.slice(1).every((one, index) => one.left - headerFaces[index].right >= 2),
    `and side by side with room between them, not overlapped (${JSON.stringify(headerFaces.map((one) => [one.left, one.right]))})`,
  );

  const send = async (text) => {
    await page.fill('[data-testid="group-chat-input"]', text);
    await page.keyboard.press('Escape');
    await page.click('[data-testid="group-chat-send"]');
  };

  /* ------------------------------------------ somebody else reads it, live */

  await send(`first ${stamp}`);
  await until(async () => (await page.locator('[data-testid="group-chat-message"]').count()) === 1, 10_000);
  record((await receipts(page)).length === 0, 'nobody else has read it yet: no receipt is drawn, and never the writer\'s own face');

  other = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
  });
  const signedIn = await other.request.post(`${BASE}/api/session`, { data: { username: MATE, password: MATE_PASSWORD } });
  record(signedIn.ok(), `the second person signs in (${signedIn.status()})`);
  const matePage = await other.newPage();
  await matePage.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await matePage.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });

  const seenFirst = await until(async () => (await receipts(page)).some((one) => one.faces.includes(MATE)), 10_000);
  const first = await receipts(page);
  record(seenFirst, `an eye saying they read it is drawn on the page already open, without a reload (${JSON.stringify(first)})`);
  const row = first.find((one) => one.faces.includes(MATE));
  record(row?.author === me && row?.text?.includes(`first ${stamp}`) === true, `under the message they read (${JSON.stringify(row)})`);
  record(/^(Seen by 1|Przeczytali: 1)$/.test(row?.label ?? ''), `the eye is a button labelled with how many have seen it ("${row?.label}")`);
  record(row?.count === 1 && row?.drawn === '', `one reader: the eye alone, no number beside it ("${row?.drawn}")`);
  record(row?.loose === 0, `no faces in the row itself any more - they are in the list the eye opens (${row?.loose})`);
  record((row?.size?.height ?? 0) >= 16 && (row?.size?.height ?? 99) <= 24 && (row?.size?.width ?? 99) <= 32, `a compact eye, the height the faces were (${JSON.stringify(row?.size)})`);
  record(row?.gap !== null && row?.gap !== undefined && row.gap >= -2 && row.gap <= 12, `tucked under the message it belongs to (${row?.gap}px below it)`);
  record(!(await popoverOpen(page)), 'the list is closed until it is asked for');

  const hovered = await hoverList(page, `first ${stamp}`);
  record(hovered.open && hovered.expanded === 'true', `hovering the eye opens the list of who has seen it (${JSON.stringify(hovered)})`);
  record(hovered.scrolls === false, 'a list of one reader does not scroll');
  record(
    hovered.rows.length === 1 && hovered.rows[0].member === MATE && hovered.rows[0].text.includes(MATE_NAME) && hovered.rows[0].face,
    `listing every reader once, with a face and the name (${JSON.stringify(hovered.rows)})`,
  );
  record(/\d{1,2}[:.]\d{2}/.test(hovered.rows[0]?.text ?? ''), `and when they read it ("${hovered.rows[0]?.text}")`);
  record(hovered.rows.every((one) => one.height >= 20 && one.width >= 120), `each row drawn at a readable size (${JSON.stringify(hovered.rows.map((one) => [one.width, one.height]))})`);
  record(hovered.below !== null && hovered.below >= 0 && hovered.below <= 12 && hovered.inView, `below the eye, not over the message, and whole (${hovered.below}px below, in view: ${hovered.inView})`);
  await page.screenshot({ path: shot('group-chat-read-receipts.png') });
  await page.mouse.move(5, 5);
  record(await until(async () => !(await popoverOpen(page)), 2_000), 'the pointer leaving closes it');

  // From the keyboard: a key pressed first, so the focus that follows is a keyboard focus (:focus-visible).
  await page.keyboard.press('Shift');
  await page.locator('[data-testid="group-chat-seen-eye"]').first().focus();
  record(await until(async () => await popoverOpen(page), 2_000), 'focusing the eye from the keyboard opens the list too');
  await page.keyboard.press('Escape');
  record(await until(async () => !(await popoverOpen(page)), 2_000), 'and Escape closes it');

  /* ----------------------------------- a newer message moves the face on */

  await send(`second ${stamp}`);
  const moved = await until(async () => {
    const now = await receipts(page);
    return now.length === 1 && now[0].faces.includes(MATE) && now[0].text.includes(`second ${stamp}`);
  }, 10_000);
  record(moved, `once they read the newer message their face moves there, and off the older one (${JSON.stringify(await receipts(page))})`);

  // Their own page draws them too - as "You", under the newest message they read - and never the writer under the writer's own.
  const youShown = await until(async () => (await receipts(matePage)).some((one) => one.faces.includes(MATE) && one.text.includes(`second ${stamp}`)), 10_000);
  const theirs = await receipts(matePage);
  record(youShown, `the reader's own page lists the reader under the newest message they read (${JSON.stringify(theirs)})`);
  record(theirs.every((one) => !one.faces.includes(me)), `and never the writer under the writer's own messages (${JSON.stringify(theirs)})`);
  const yours = await hoverList(matePage, `second ${stamp}`);
  const you = yours.rows.find((one) => one.member === MATE);
  record(
    you?.self === true && /You|Ty/u.test(you.text) && !you.text.includes(MATE_NAME),
    `labelled "You" rather than by their own name (${JSON.stringify(yours.rows)})`,
  );
  record(yours.rows.length > 0 && yours.rows[yours.rows.length - 1].member === MATE, `and listed after everybody else (${JSON.stringify(yours.rows.map((one) => one.member))})`);
  await matePage.mouse.move(5, 5);

  /* --------------------------------- agents: reading, working and waiting */

  /* ------------------------------------ opening the channel lands at the very bottom */

  /*
   * A thread taller than the window, as a channel of long agent answers is: the second person writes
   * several long Markdown lines - headings, lists, code - and one carries a picture that arrives a second
   * and a half after the page has laid the rest out, a tall one with no size given, so the thread grows
   * under the reader after the scroll that opened it. Two short lines never overflowed the pane, which is
   * how this assertion passed while the channel opened above its newest eye.
   */
  const LATE_PICTURE = `${BASE}/zz-late-picture-${stamp}.svg`;
  await page.route(LATE_PICTURE, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="720"><rect width="480" height="720" fill="#345"/></svg>',
    });
  });
  const long = (n, picture) =>
    [
      `## Part ${n} of the answer ${stamp}`,
      '',
      ...Array.from({ length: 6 }, (_, at) => `- point ${at + 1}: ${'a reasonably long sentence that wraps across the column '.repeat(2)}`),
      '',
      '```kotlin',
      ...Array.from({ length: 8 }, (_, at) => `val line${at} = "${'x'.repeat(40)}"`),
      '```',
      '',
      ...(picture ? [`![a picture laid out late](${LATE_PICTURE})`, ''] : []),
      `That is part ${n}. ${'And a closing paragraph that runs on for a while. '.repeat(4)}`,
    ].join('\n');
  for (const n of [1, 2, 3, 4]) {
    const posted = await other.request.post(`${BASE}/graphql`, {
      data: { query: 'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }', variables: { id: group.id, t: long(n, n === 4) } },
    });
    record(posted.ok() && (await posted.json()).errors === undefined, `the second person writes long Markdown part ${n}`);
  }

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-seen-eye"]', { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(4000);
  const tall = await page.evaluate(() => {
    const log = document.querySelector('[data-testid="group-chat-messages"]');
    const picture = [...document.querySelectorAll('[data-testid="group-chat-messages"] img')].find((one) => one.src.includes('zz-late-picture'));
    return { overflow: log ? log.scrollHeight - log.clientHeight : 0, picture: picture ? Math.round(picture.getBoundingClientRect().height) : 0 };
  });
  record(tall.overflow > 900 && tall.picture > 100, `the thread is taller than the pane and the late picture has laid out (${JSON.stringify(tall)})`);
  const landed = await page.evaluate(() => {
    const eyes = [...document.querySelectorAll('[data-testid="group-chat-seen-eye"]')];
    const eye = eyes[eyes.length - 1];
    let pane = eye?.parentElement ?? null;
    while (pane !== null && !/(auto|scroll)/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement;
    if (!eye || !pane) return null;
    return {
      left: Math.round(pane.scrollHeight - pane.scrollTop - pane.clientHeight),
      eyeBottom: Math.round(eye.getBoundingClientRect().bottom),
      paneBottom: Math.round(pane.getBoundingClientRect().bottom),
    };
  });
  record(
    landed !== null && landed.left <= 2 && landed.eyeBottom <= landed.paneBottom,
    `opening the channel scrolls to the very end, the newest eye in view (${JSON.stringify(landed)})`,
  );

  // The newest line's list has nothing below it but the composer: the log scrolls to show it, and it stays open.
  await page.locator('[data-testid="group-chat-seen-eye"]').last().hover();
  await page.waitForTimeout(600);
  const last = await page.evaluate(() => {
    const popover = document.querySelector('[data-testid="group-chat-seen-popover"]')?.getBoundingClientRect();
    const eye = document.querySelector('[data-testid="group-chat-seen-eye"][aria-expanded="true"]')?.getBoundingClientRect();
    const log = document.querySelector('[data-testid="group-chat-messages"]').getBoundingClientRect();
    return popover && eye ? { below: Math.round(popover.top - eye.bottom), spare: Math.round(log.bottom - popover.bottom) } : null;
  });
  record(last !== null && last.below >= 0 && last.spare >= -1, `under the newest message too, its list opens below and is not cut off (${JSON.stringify(last)})`);
  await page.screenshot({ path: shot('group-chat-read-receipts-last.png') });
  await page.mouse.move(5, 5);

  if (STUB === null) {
    console.log('SKIP: agents reading, working and waiting - set ORKNUX_GROUP_STUB to scripts/suite/group-stub.py as the server reaches it');
  } else {
    const provider = (
      await graphql('mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }', {
        input: { workspaceId: WORKSPACE, name: `${PREFIX}Provider${stamp}`, endpoint: STUB, secret: 'sk-scratch' },
      })
    ).createModelProvider;
    const model = (
      await graphql('mutation ($input: CreateModelInput!) { createModel(input: $input) { id } }', {
        input: { providerId: provider.id, name: `${PREFIX}Model${stamp}`, modelId: 'stub-group', kind: 'CHAT' },
      })
    ).createModel;
    const agents = [];
    for (const which of ['One', 'Two']) {
      const made = (await graphql('mutation ($m: ID!) { createAgentForModel(modelId: $m) { id } }', { m: model.id })).createAgentForModel;
      const name = `${PREFIX}${which}${stamp}`;
      await graphql('mutation ($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }', { id: made.id, input: { name, modelId: model.id } });
      await graphql('mutation ($id: ID!, $a: ID!) { addGroupChatAgent(id: $id, agentId: $a, replies: MENTIONED) { id } }', { id: group.id, a: made.id });
      agents.push({ id: made.id, name });
    }
    await page.waitForTimeout(1000);
    await send(`@${agents[0].name} and @${agents[1].name}, both of you ${stamp}`);

    const bar = page.locator('[data-testid="group-chat-working"]');
    const both = await until(async () => {
      const working = await page.locator('[data-testid="group-chat-working-agent"]').allInnerTexts();
      const waiting = await page.locator('[data-testid="group-chat-waiting-agent"]').allInnerTexts();
      return working.length === 1 && working[0].includes(agents[0].name) && waiting.length === 1 && waiting[0].includes(agents[1].name);
    }, 20_000);
    record(both, `two agents named at once: one is working and the other waits to answer beside it ("${(await bar.innerText().catch(() => '')).replace(/\s+/g, ' ')}")`);
    const agentRead = await until(
      async () => (await receipts(page)).some((one) => one.faces.includes(`agent:${agents[0].id}`) && one.text.includes(`both of you ${stamp}`)),
      10_000,
    );
    record(agentRead, `the agent working took the message in: the eye under it says so (${JSON.stringify(await receipts(page))})`);
    const agentRow = (await receipts(page)).find((one) => one.text.includes(`both of you ${stamp}`));
    const agentList = await hoverList(page, `both of you ${stamp}`);
    record(
      agentList.open && agentList.rows.length === agentRow?.count && agentList.rows.some((one) => one.member === `agent:${agents[0].id}` && one.face && one.mark),
      `its list names every reader the eye counts, the agent among them (${agentRow?.count} counted, ${JSON.stringify(agentList.rows)})`,
    );
    record(
      (agentRow?.count ?? 0) > 1 ? agentRow?.drawn === String(agentRow?.count) : agentRow?.drawn === '',
      `the number beside the eye is drawn only for more than one reader (${agentRow?.count} readers, "${agentRow?.drawn}" drawn)`,
    );
    await page.screenshot({ path: shot('group-chat-read-receipts-agents.png') });

    /* ------------------------------------------- an agent's line has an eye too */

    // The second is let go, and the first finishes its turn - the stub thinks for half a minute - and answers in the thread.
    await graphql('mutation ($id: ID!, $a: ID!) { stopGroupChatAgent(id: $id, agentId: $a) }', { id: group.id, a: agents[1].id }).catch(() => undefined);
    const openAgentThread = async () => {
      const idx = await page.evaluate((needle) => {
        const msg = [...document.querySelectorAll('[data-testid="group-chat-message"]')].find((el) => el.innerText.includes(needle));
        return msg?.getAttribute('data-index') ?? null;
      }, `both of you ${stamp}`);
      if (idx === null) return false;
      const link = page.locator(`[data-testid="group-chat-thread-link"][data-index="${idx}"]`);
      if ((await link.count()) === 0) return false;
      if ((await page.locator('[data-testid="group-chat-thread"]').count()) === 0) {
        await link.click().catch(() => undefined);
      }
      return true;
    };
    const answered = await until(async () => {
      await openAgentThread();
      return (await page.locator(`[data-testid="group-chat-thread-message"][data-author="agent:${agents[0].id}"]`).count()) > 0 ||
        (await page.locator('[data-testid="group-chat-thread-message"]').allInnerTexts()).some((one) => one.includes('Looked it up')) ||
        (await page.locator(`[data-testid="group-chat-message"][data-author="agent:${agents[0].id}"]`).count()) > 0 ||
        (await page.locator('[data-testid="group-chat-message"]').allInnerTexts()).some((one) => one.includes('Looked it up'));
    }, 90_000);
    record(answered, 'the first agent answers in the thread');
    const agentEye = await until(async () => (await receipts(page)).some((one) => one.text.includes('Looked it up') && one.faces.includes(me)), 10_000);
    const onAgent = (await receipts(page)).find((one) => one.text.includes('Looked it up'));
    record(agentEye, `the agent's line has an eye, and the reader looking at it is in it (${JSON.stringify(await receipts(page))})`);
    record(onAgent !== undefined && !onAgent.faces.includes(`agent:${agents[0].id}`), `the agent that wrote it is not counted as having seen its own line (${JSON.stringify(onAgent)})`);
    const agentLineList = await hoverList(page, 'Looked it up');
    const meRow = agentLineList.rows.find((one) => one.member === me);
    record(
      agentLineList.open && meRow?.self === true && /You|Ty/u.test(meRow.text),
      `its list says "You" (${JSON.stringify(agentLineList.rows)})`,
    );
    await page.mouse.move(5, 5);
    await page.locator('[data-testid="group-chat-thread-close"]').click().catch(() => undefined);
    // The agent took the person's message in before it wrote: it stays under that one, not gone with its own answer.
    record(
      (await receipts(page)).some((one) => one.text.includes(`both of you ${stamp}`) && one.faces.includes(`agent:${agents[0].id}`)),
      `and the agent is still among those who read the message it answered (${JSON.stringify(await receipts(page))})`,
    );
    await page.screenshot({ path: shot('group-chat-read-receipts-agent-line.png') });
    for (const one of agents) {
      await graphql('mutation ($id: ID!, $a: ID!) { stopGroupChatAgent(id: $id, agentId: $a) }', { id: group.id, a: one.id }).catch(() => undefined);
    }
  }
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
