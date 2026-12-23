/**
 * A long link in one's own message stays inside its bubble (#105).
 *
 * - In a channel, one's own bubble holds a long link that breaks inside it: no word of the
 *   link runs past the bubble's right edge, beside an open thread panel too, where the
 *   channel is narrow.
 * - The hover row under one's own message (Edit, Delete, Reply, Reply in thread) does not
 *   draw over the "N replies" link when the message has replies.
 * - A link in one's own bubble is readable on the bubble's colour: measured as WCAG
 *   contrast against the background the bubble is actually painted with, and still
 *   underlined, so it reads as a link whatever the theme made of either.
 * - Somebody else's message with the same link, sent from their own signed-in account,
 *   wraps inside the channel and in a thread panel; a direct conversation's own bubble
 *   wraps the same way.
 * - Measured with the thread panel open (the channel at its narrowest) and at a 390 phone,
 *   in the channel, in the thread panel and in a direct conversation.
 *
 * No model: nothing here asks an agent. The second person is an internal user this run
 * makes for itself, holding a role of this run's that opens the fixture workspace - no
 * administrative scope - and everything the run made is taken away in the finally.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

// Made for this run and never written down, so nobody can be signed in as once it is over.
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;
const stamp = Date.now();
const MATE = `zzbubblemate${stamp}`;
const ROLE = `zzBubbleLink role ${stamp}`;
const CHANNEL = `zzBubbleLinkCheck ${stamp}`;
const LONG_LINK = `http://192.168.0.190:8070/workspace/1/issues/${stamp}and-a-long-tail-that-must-not-run-past-the-bubble-edge-xxxx`;

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

/** Only what this run made: it deletes these, and nothing that was there before it. */
const made = { channelId: null, directId: null, roleId: null, mateId: null, workspaceRoleIds: null };
const cleanupErrors = [];

async function cleanUp() {
  for (const id of [made.channelId, made.directId]) {
    if (id === null) continue;
    try {
      await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id });
    } catch (cause) {
      cleanupErrors.push(cause?.message ?? String(cause));
    }
  }
  if (made.mateId !== null) {
    try {
      // No password anybody knows, no roles: what the run leaves the second person holding.
      // Done before the role is deleted, so the user is not left holding one that is going away.
      await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: { displayName: "Bubble Mate", roleIds: [] }) { id } }', {
        id: made.mateId,
      });
      await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', {
        id: made.mateId,
        p: `zz-${crypto.randomUUID()}`,
      });
    } catch (cause) {
      cleanupErrors.push(cause?.message ?? String(cause));
    }
  }
  try {
    // The workspace's own list of roles is put back before the run's role is deleted, so it is not left open to nobody.
    if (made.workspaceRoleIds !== null) {
      await graphql('mutation ($id: ID!, $r: [ID!]) { updateWorkspace(id: $id, input: { roleIds: $r }) { id } }', {
        id: WORKSPACE,
        r: made.workspaceRoleIds,
      });
    }
  } catch (cause) {
    cleanupErrors.push(cause?.message ?? String(cause));
  }
  if (made.roleId !== null) {
    try {
      await graphql('mutation ($id: ID!) { deleteRole(id: $id) }', { id: made.roleId });
    } catch (cause) {
      cleanupErrors.push(cause?.message ?? String(cause));
    }
  }
}

/**
 * The second person, made new for this run: a unique account, holding the role this run
 * made - which opens the fixture workspace and carries no administrative scope. Assigned
 * at once, before any password is set, so an account that half-made has none to sign in with.
 */
async function makeMate() {
  // The workspace's roles as they were, so the run's role joins them rather than replacing them.
  const workspaceRoleIds = (await graphql('query ($id: ID!) { workspace(id: $id) { roles { id } } }', { id: WORKSPACE })).workspace.roles.map((one) => one.id);
  const made_role = (
    await graphql('mutation ($n: String!) { createRole(input: { name: $n, scopes: [USER] }) { id name } }', { n: ROLE })
  ).createRole;
  made.roleId = made_role.id;
  await graphql('mutation ($id: ID!, $r: [ID!]) { updateWorkspace(id: $id, input: { roleIds: $r }) { id } }', {
    id: WORKSPACE,
    r: [...workspaceRoleIds, made_role.id],
  });
  made.workspaceRoleIds = workspaceRoleIds; // the list as it was, put back before the role is deleted, above
  const user = (
    await graphql('mutation ($u: String!) { createUser(input: { username: $u, displayName: "Bubble Mate", roleIds: [$r] }) { id } }', {
      u: MATE,
      r: made_role.id,
    })
  ).createUser;
  made.mateId = user.id;
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', {
    id: user.id,
    p: MATE_PASSWORD,
  });
  return user.id;
}

/** The second person's own signed-in page, for sending from their account rather than alice's. */
let mateContext = null;
let mateGraphql = null;
async function signInMate() {
  mateContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
  });
  const signedIn = await mateContext.request.post(`${BASE}/api/session`, { data: { username: MATE, password: MATE_PASSWORD } });
  if (!signedIn.ok()) throw new Error(`the second person could not sign in (${signedIn.status()})`);
  mateGraphql = async (query, variables = {}) => {
    const answer = await mateContext.request.post(`${BASE}/graphql`, { data: { query, variables } });
    const body = await answer.json();
    if (body.errors !== undefined) throw new Error(JSON.stringify(body.errors));
    return body.data;
  };
  return mateContext.newPage();
}

/**
 * How a bubble holds its link, read off the page.
 *
 * A link that runs past the bubble's right edge shows as the link's right lying beyond the
 * bubble's, or the message row scrolled wider than the log - the cut-off the picture showed.
 * Colour is read as painted, so the answer holds whatever the theme made of it; the bubble's
 * own background is read the same way, so the contrast is against what is really behind the
 * words rather than against an assumption about the theme.
 */
async function measure() {
  return page.evaluate(() => {
    const bubble = document.querySelector('[data-testid="group-chat-text"]');
    const link = bubble?.querySelector('a');
    const row = document.querySelector('[data-testid="group-chat-message"]');
    if (!bubble || !link || !row) return null;
    const b = bubble.getBoundingClientRect();
    const l = link.getBoundingClientRect();
    return {
      linkRightPastBubble: Math.round(l.right - b.right),
      linkInside: l.right <= b.right + 0.5 && l.left >= b.left - 0.5,
      linkPainted: getComputedStyle(link).color,
      linkUnderlined: getComputedStyle(link).textDecorationLine.includes('underline'),
      bubblePainted: getComputedStyle(bubble).color,
      rowScroll: row.scrollWidth - row.clientWidth,
    };
  });
}

/** WCAG 2.x contrast ratio between two colours, as the interface's own checks read one. */
function contrastRatio(foreground, background) {
  const channel = (part) => {
    const over = part / 255;
    return over <= 0.03928 ? over / 12.92 : ((over + 0.055) / 1.055) ** 2.4;
  };
  const relative = (rgb) => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  return (Math.max(relative(foreground), relative(background)) + 0.05) / (Math.min(relative(foreground), relative(background)) + 0.05);
}

/** An rgb()/rgba() string as three numbers, what is behind nothing for a transparent one. */
function asRgb(painted) {
  const held = painted.match(/rgba?\(([^)]+)\)/);
  if (held === null) return null;
  const [r, g, b, a] = held[1].split(/[\s,/]+/).map(Number);
  return a !== undefined && a === 0 ? null : [r, g, b];
}

/** The gradient a bubble paints over its colour, as what is under its words. */
function bubbleBackground(computed) {
  const layers = [];
  const flat = asRgb(computed.backgroundColor);
  if (flat !== null) layers.push(flat);
  const stops = [...computed.backgroundImage.matchAll(/rgba?\(([^)]+)\)/g)];
  for (const stop of stops) {
    const rgb = asRgb(stop[0]);
    if (rgb !== null) layers.push(rgb);
  }
  return layers;
}

let matePage = null;
let threadOpened = false;
try {
  await makeMate();
  matePage = await signInMate();

  const channel = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: CHANNEL, people: [MATE] },
    })
  ).createGroupChat;
  made.channelId = channel.id;

  const say = (client, text, parentIndex) =>
    client('mutation ($id: ID!, $t: String!, $p: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $p) { index } }', {
      id: made.channelId,
      t: text,
      p: parentIndex ?? null,
    });

  const mine = (await say(graphql, `the plan is here: ${LONG_LINK}`)).sendGroupChatMessage.index;
  const theirs = (await say(mateGraphql, `mine says the same: ${LONG_LINK}`)).sendGroupChatMessage.index;

  await page.goto(`${BASE}/chat/group/${made.channelId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  await page.waitForSelector(`[data-testid="group-chat-message"][data-index="${theirs}"]`, { timeout: 15_000 });

  /* ----------------------------------- one's own bubble, channel at full width */
  {
    const own = await measure();
    record(own !== null, "one's own bubble and its link are both on the page");
    record(own !== null && own.linkInside, `the link sits inside the bubble at full width (link right ${own?.linkRightPastBubble ?? '?'}px past its edge)`);
    const theirsRow = page.locator(`[data-testid="group-chat-message"][data-index="${theirs}"]`);
    const theirsSpill = await theirsRow.evaluate((one) => one.scrollWidth - one.clientWidth);
    record(theirsSpill <= 0, `somebody else's message, sent from their own account, does not run past the channel (${theirsSpill}px over)`);
  }

  /* ----------------------------------- beside an open thread panel, the channel at its narrowest */
  await page.locator(`[data-testid="group-chat-message"][data-index="${mine}"]`).hover();
  await page.locator(`[data-thread-for="${mine}"] [data-testid="group-chat-thread-reply"]`).click();
  await page.waitForSelector('[data-testid="group-chat-thread"]', { state: 'visible', timeout: 10_000 });
  threadOpened = true;
  {
    const own = await measure();
    record(own !== null && own.linkInside, `with the thread panel open the link still sits inside the bubble (link right ${own?.linkRightPastBubble ?? '?'}px past its edge)`);
    record(own !== null && own.rowScroll <= 0, `the message row does not scroll sideways beside the panel (${own?.rowScroll ?? '?'}px over)`);
    await page.screenshot({ path: shot('group-chat-bubble-link-thread-open.png') });
  }

  /* ----------------------------------- the hover row keeps clear of the "N replies" link */
  await say(graphql, 'a reply in the thread', mine);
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

  /* ----------------------------------- the link reads on the bubble's own colours */
  {
    const own = await measure();
    const painted = await page.evaluate(() => {
      const bubble = document.querySelector('[data-testid="group-chat-text"]');
      if (bubble === null) return null;
      const styles = getComputedStyle(bubble);
      const link = bubble.querySelector('a');
      return {
        foreground: getComputedStyle(link).color,
        background: { backgroundColor: styles.backgroundColor, backgroundImage: styles.backgroundImage },
      };
    });
    const over = bubbleBackground(painted.background);
    const foreground = asRgb(painted.foreground);
    record(over.length > 0 && foreground !== null, `the bubble's painted layers and the link's colour are both readable off the page (${JSON.stringify(over)}, ${painted.foreground})`);
    const ratio = over.length > 0 && foreground !== null ? Math.min(...over.map((one) => contrastRatio(foreground, one))) : 0;
    // 3:1 is what WCAG asks of large text; a link is a link, so it is held to what words need.
    record(ratio >= 4.5, `a link on the bubble reads at ${ratio.toFixed(2)}:1 against what the bubble is painted with (4.5:1 asked)`);
    record(own !== null && own.linkUnderlined, 'and it keeps its underline, so it still reads as a link');
  }

  /* ----------------------------------- somebody else's message and the thread panel's own words */
  await say(mateGraphql, `in the thread too: ${LONG_LINK}`, mine);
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

  /* ----------------------------------- a direct conversation's own bubble, and a phone, everywhere */
  const direct = await graphql('mutation ($w: ID!, $u: String!) { startDirectChat(workspaceId: $w, username: $u) { id } }', { w: WORKSPACE, u: MATE });
  made.directId = direct.startDirectChat.id;
  await graphql('mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }', { id: made.directId, t: `a direct line: ${LONG_LINK}` });
  await page.goto(`${BASE}/chat/group/${made.directId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 25_000 });
  {
    const own = await measure();
    record(own !== null && own.linkInside, `in a direct conversation the link sits inside the bubble (link right ${own?.linkRightPastBubble ?? '?'}px past its edge)`);
  }

  // On a phone the thread covers the channel whole; the link must hold inside it there too.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  {
    const own = await measure();
    record(own !== null && own.linkInside, `on a phone the direct conversation's link sits inside the bubble (link right ${own?.linkRightPastBubble ?? '?'}px past its edge)`);
    await page.screenshot({ path: shot('group-chat-bubble-link-phone-direct.png') });
  }

  // And the channel, with its thread panel open, at the same phone width.
  await page.goto(`${BASE}/chat/group/${made.channelId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(`[data-testid="group-chat-message"][data-index="${theirs}"]`, { timeout: 25_000 });
  await page.locator(`[data-testid="group-chat-message"][data-index="${mine}"]`).hover();
  await page.locator(`[data-thread-for="${mine}"] [data-testid="group-chat-thread-reply"]`).click();
  await page.waitForSelector('[data-testid="group-chat-thread"]', { state: 'visible', timeout: 10_000 });
  {
    const own = await measure();
    record(own !== null && own.linkInside, `on a phone, beside the open thread panel, the link sits inside the bubble (link right ${own?.linkRightPastBubble ?? '?'}px past its edge)`);
    const spilled = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="group-chat-thread-message"]')]
        .filter((one) => one.scrollWidth > one.clientWidth + 1)
        .map((one) => one.getAttribute('data-index')),
    );
    record(spilled.length === 0, `on a phone no message in the thread panel runs past its edge (${JSON.stringify(spilled)})`);
    await page.screenshot({ path: shot('group-chat-bubble-link-phone-channel-thread.png') });
  }
} catch (cause) {
  // finish() ends the process from the finally below, so a throw would otherwise go unsaid and count as a pass.
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  await cleanUp().catch((cause) => cleanupErrors.push(cause?.message ?? String(cause)));
  await mateContext?.close().catch(() => undefined);
  record(cleanupErrors.length === 0, `cleanup left nothing behind and broke nothing (${cleanupErrors.length} errors)`);
  await finish(browser);
}
