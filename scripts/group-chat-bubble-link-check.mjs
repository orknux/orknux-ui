/**
 * A long link in one's own message stays inside its bubble (#105).
 *
 * - In a channel, one's own bubble holds a long link that breaks inside it: no word of the
 *   link runs past the bubble's right edge, beside an open thread panel too, where the
 *   channel is narrow.
 * - The hover row under one's own message (Edit, Delete, Reply, Reply in thread) does not
 *   draw over the "N replies" link when the message has replies.
 * - A link in one's own bubble is readable on the bubble's colour: measured as WCAG
 *   contrast against what the bubble is really painted with - its colour with every
 *   semi-transparent gradient stop composited over it, not the stops taken as opaque -
 *   and still underlined, so it reads as a link whatever the theme made of either. Both
 *   authors' bubbles are measured.
 * - Both people send from their own signed-in accounts, and both authors' bubbles are
 *   measured in the channel and in a direct conversation, at a desktop width and at a
 *   390 phone; the thread panel is exercised at both widths too, and the hover row is
 *   read against the "N replies" link where the view really draws it - a sibling of the
 *   message row, not a word inside it.
 *
 * No model: nothing here asks an agent. Nothing of the shared fixture is touched: the run
 * makes its own workspace (plus a USER-scoped role for it, granted to the account the
 * harness signs in as and to the one person the run creates), and the finally disarms the
 * person it made and takes the workspace, its conversations and the role away. Orknux has
 * no deleteUser mutation (UserAPI.kt has no such route, and deleteWorkspace does not touch
 * installation-wide users), so the person the run made is left holding no role and a
 * password nobody stored - the same disarm group-chat-check.mjs does.
 */
import { BASE, USER, open, record, finish, shot } from "./suite/harness.mjs";

if (process.env.CI !== "true" && process.env.ORKNUX_DISPOSABLE_DB !== "1") {
  console.error(
    "Refusing to run against a persistent installation: this check creates a disposable user account (and Orknux has no deleteUser mutation). Re-run with ORKNUX_DISPOSABLE_DB=1 (or CI=true) against a disposable database.",
  );
  process.exit(1);
}

// Nothing of the shared fixture is touched: this run makes its own workspace, its own
// role for it, and one person of its own - the harness's own account is the other author.
const stamp = Date.now();
const WS_NAME = `zzBubbleLink ws ${stamp}`;
const WS_DESC = `made by scripts/group-chat-bubble-link-check.mjs at ${new Date(stamp).toISOString()}`;
const ROLE_NAME = `zzBubbleLink role ${stamp}`;
const MATE = `zzbubblemate${stamp}`;
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;
const MATE_NAME = "Bubble Mate";
const CHANNEL = `zzBubbleLinkCheck ${stamp}`;
const LONG_LINK = `http://192.168.0.190:8070/workspace/1/issues/${stamp}and-a-long-tail-that-must-not-run-past-the-bubble-edge-xxxx`;

// The run's own signed-in session, from the harness: this account is author 1, and its
// GraphQL call builds the fixture with. Nothing here signs in a second time as somebody
// the run did not make.
const { browser, context, page, graphql } = await open();

/**
 * How a bubble holds its link, read off the page.
 *
 * A link that runs past the bubble's right edge shows as the link's right lying beyond the
 * bubble's, or the message row scrolled wider than the log - the cut-off the picture showed.
 * Colour is read as painted, so the answer holds whatever the theme made of it.
 */
async function measure(page, index) {
  return page.evaluate((at) => {
    const row = document.querySelector(
      `[data-testid="group-chat-message"][data-index="${at}"]`,
    );
    const bubble = row?.querySelector('[data-testid="group-chat-text"]');
    const link = bubble?.querySelector("a");
    if (!row || !bubble || !link) return null;
    const b = bubble.getBoundingClientRect();
    const l = link.getBoundingClientRect();
    return {
      linkRightPastBubble: Math.round(l.right - b.right),
      linkInside: l.right <= b.right + 0.5 && l.left >= b.left - 0.5,
      linkPainted: getComputedStyle(link).color,
      linkUnderlined:
        getComputedStyle(link).textDecorationLine.includes("underline"),
      bubblePainted: getComputedStyle(bubble).color,
      rowScroll: row.scrollWidth - row.clientWidth,
    };
  }, index);
}

/** WCAG 2.x contrast ratio between two colours, as the interface's own checks read one. */
function contrastRatio(foreground, background) {
  const channel = (part) => {
    const over = part / 255;
    return over <= 0.03928 ? over / 12.92 : ((over + 0.055) / 1.055) ** 2.4;
  };
  const relative = (rgb) =>
    0.2126 * channel(rgb[0]) +
    0.7152 * channel(rgb[1]) +
    0.0722 * channel(rgb[2]);
  return (
    (Math.max(relative(foreground), relative(background)) + 0.05) /
    (Math.min(relative(foreground), relative(background)) + 0.05)
  );
}

/** An rgb()/rgba() string as four numbers with its alpha, or null when it says no colour. */
function asRgba(painted) {
  const held = painted.match(/rgba?\(([^)]+)\)/);
  if (held === null) return null;
  const [r, g, b, a] = held[1].split(/[\s,/]+/).map(Number);
  if ([r, g, b].some((one) => Number.isNaN(one))) return null;
  return [r, g, b, a === undefined || Number.isNaN(a) ? 1 : a];
}

/**
 * The colour under a bubble's words: its colour and every gradient stop painted over it,
 * layered the way CSS lays them - the first of the image over the colour, the first of two
 * images over the second - and every semi-transparent layer composited over what is under
 * it (out = fg * a + bg * (1 - a)) rather than taken as opaque.
 *
 * The bubbles here are painted as a colour with a 30%-alpha gradient over it, so reading
 * the stops as opaque got the background wrong by exactly that overlay; compositing gives
 * the colour the words are really on.
 */
function compositedBackground(computed) {
  const layers = [];
  const images = [];
  let depth = 0;
  let held = "";
  for (const ch of computed.backgroundImage) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      images.push(held);
      held = "";
    } else {
      held += ch;
    }
  }
  if (held.trim() !== "") images.push(held);
  for (const image of images.reverse()) {
    const stop = asRgba(image);
    if (stop !== null) layers.push(stop);
  }
  const base = asRgba(computed.backgroundColor) ?? [255, 255, 255, 1];
  let over = base;
  for (const [r, g, b, a] of layers) {
    over = [
      Math.round(r * a + over[0] * (1 - a)),
      Math.round(g * a + over[1] * (1 - a)),
      Math.round(b * a + over[2] * (1 - a)),
      1,
    ];
  }
  return over;
}

/** What the bubble's words sit on, read off the page and composited here. */
async function painted(page, index) {
  return page.evaluate((at) => {
    const row = document.querySelector(
      `[data-testid="group-chat-message"][data-index="${at}"]`,
    );
    const bubble = row?.querySelector('[data-testid="group-chat-text"]');
    const link = bubble?.querySelector("a");
    if (bubble === null || link === null) return null;
    const styles = getComputedStyle(bubble);
    return {
      foreground: getComputedStyle(link).color,
      background: {
        backgroundColor: styles.backgroundColor,
        backgroundImage: styles.backgroundImage,
      },
    };
  }, index);
}

/* ------------------------------------------------- the run's own workspace, role, accounts */

const made = {
  roleId: null,
  wsId: null,
  channelId: null,
  directId: null,
  mateId: null,
  userId: null,
  userRolesBefore: null,
};
const cleanupErrors = [];

/** The second person, signed in to the run's workspace on a context of their own. */
async function signInAs(username) {
  const held = await context.browser().newContext({
    viewport: { width: 1440, height: 900 },
    storageState: {
      cookies: [],
      origins: [
        {
          origin: new URL(BASE).origin,
          localStorage: [{ name: "orknux.lastWorkspace", value: made.wsId }],
        },
      ],
    },
  });
  const there = await held.request.post(`${BASE}/api/session`, {
    data: { username, password: MATE_PASSWORD },
  });
  if (!there.ok())
    throw new Error(`${username} could not sign in (${there.status()})`);
  const graphql = async (query, variables = {}) => {
    const answer = await held.request.post(`${BASE}/graphql`, {
      data: { query, variables },
    });
    const body = await answer.json();
    if (body.errors !== undefined) throw new Error(JSON.stringify(body.errors));
    return body.data;
  };
  return { context: held, page: await held.newPage(), graphql };
}

/**
 * What the finally takes away, only of this run's: the person the run made is disarmed
 * first (stripped of its role, its password rotated to a fresh random value nobody
 * stored), then the conversations made in the run's workspace, then the workspace -
 * which does NOT take the person with it, because deleteWorkspace deletes no
 * installation-wide user (UserAPI.kt:68-83) and there is no deleteUser mutation to ask
 * for one - and finally the role. A role already gone with its workspace is not a
 * cleanup failure; anything else is collected and recorded.
 */
async function cleanUp() {
  if (made.mateId !== null) {
    await graphql(
      "mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }",
      { id: made.mateId, input: { displayName: MATE_NAME, roleIds: [] } },
    ).catch((cause) => cleanupErrors.push(cause?.message ?? String(cause)));
    await graphql(
      "mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }",
      { id: made.mateId, p: `zz-${crypto.randomUUID()}` },
    ).catch((cause) => cleanupErrors.push(cause?.message ?? String(cause)));
  }
  if (made.channelId !== null) {
    try {
      await graphql("mutation ($id: ID!) { deleteGroupChat(id: $id) }", {
        id: made.channelId,
      });
    } catch (cause) {
      cleanupErrors.push(cause?.message ?? String(cause));
    }
  }
  if (made.wsId !== null) {
    try {
      await graphql("mutation ($id: ID!) { deleteWorkspace(id: $id) }", {
        id: made.wsId,
      });
    } catch (cause) {
      cleanupErrors.push(cause?.message ?? String(cause));
    }
  }
  // The harness account held the run's role only for the run: restore its roles BEFORE deleting the role.
  if (made.userRolesBefore !== null) {
    await graphql(
      "mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }",
      { id: made.userId, input: { roleIds: made.userRolesBefore } },
    ).catch((cause) => cleanupErrors.push(cause?.message ?? String(cause)));
  }
  if (made.roleId !== null) {
    try {
      await graphql("mutation ($id: ID!) { deleteRole(id: $id) }", {
        id: made.roleId,
      });
    } catch (cause) {
      const why = cause?.message ?? String(cause);
      if (!/not found|no such|does not exist/i.test(why))
        cleanupErrors.push(why);
    }
  }
}

const run = async () => {
  // Every step of the run - the fixture's setup included - sits inside this try, so a
  // setup that fails halfway still lands in the finally and everything made so far is
  // taken away, with the failure recorded rather than lost.
  let b = null;
  try {
    const role = (
      await graphql(
        "mutation ($input: RoleInput!) { createRole(input: $input) { id } }",
        {
          input: { name: ROLE_NAME, scopes: ["USER"] },
        },
      )
    ).createRole;
    made.roleId = role.id;
    const createdWs = (
      await graphql(
        "mutation ($input: CreateWorkspaceInput!) { createWorkspace(input: $input) { id } }",
        {
          input: { name: WS_NAME, description: WS_DESC },
        },
      )
    ).createWorkspace;
    made.wsId = createdWs.id;
    await graphql(
      "mutation ($id: ID!, $input: UpdateWorkspaceInput!) { updateWorkspace(id: $id, input: $input) { id } }",
      {
        id: createdWs.id,
        input: { name: WS_NAME, description: WS_DESC, roleIds: [role.id] },
      },
    );
    // Author 1 is the account the harness signed in as. It holds the run's role only to
    // see the run's workspace, and the finally gives it its own roles back; the user query
    // is the read that found what those were before anything was changed.
    const me = (
      await graphql(
        "query ($s: String) { users(search: $s) { id username roles { id } } }",
        { s: USER },
      )
    ).users.find((one) => one.username === USER);
    if (me === undefined)
      throw new Error(`the signed-in account ${USER} was not found`);
    made.userId = me.id;
    made.userRolesBefore = me.roles.map((one) => one.id);
    await graphql(
      "mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }",
      { id: me.id, input: { roleIds: [...made.userRolesBefore, role.id] } },
    );
    // The one person the run makes. Its id is recorded the moment createUser answers, so
    // the finally can disarm it even where the password never got set.
    const mateUser = (
      await graphql(
        "mutation ($input: UserInput!) { createUser(input: $input) { id } }",
        {
          input: {
            username: MATE,
            displayName: MATE_NAME,
            roleIds: [role.id],
          },
        },
      )
    ).createUser;
    made.mateId = mateUser.id;
    await graphql(
      "mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }",
      {
        id: mateUser.id,
        p: MATE_PASSWORD,
      },
    );

    b = await signInAs(MATE);
    const channel = (
      await graphql(
        "mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }",
        {
          input: { workspaceId: made.wsId, title: CHANNEL, people: [MATE] },
        },
      )
    ).createGroupChat;
    made.channelId = channel.id;

    const say = (client, id, text, parentIndex) =>
      client(
        "mutation ($id: ID!, $t: String!, $p: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $p) { index } }",
        {
          id,
          t: text,
          p: parentIndex ?? null,
        },
      );

    const mine = (
      await say(graphql, made.channelId, `the plan is here: ${LONG_LINK}`)
    ).sendGroupChatMessage.index;
    const theirs = (
      await say(b.graphql, made.channelId, `mine says the same: ${LONG_LINK}`)
    ).sendGroupChatMessage.index;

    await page.goto(`${BASE}/workspace/${made.wsId}/issues`, {
      waitUntil: "networkidle",
    });
    await page.goto(`${BASE}/chat/group/${made.channelId}`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForSelector('[data-testid="group-chat-input"]', {
      state: "visible",
      timeout: 25_000,
    });
    await page.waitForSelector(
      `[data-testid="group-chat-message"][data-index="${theirs}"]`,
      { timeout: 15_000 },
    );

    /* ------------------------------- one's own bubble and somebody else's, channel at full width */
    {
      const own = await measure(page, mine);
      record(
        own !== null,
        "one's own bubble and its link are both on the page",
      );
      record(
        own !== null && own.linkInside,
        `alice's link sits inside her bubble at full width (link right ${own?.linkRightPastBubble ?? "?"}px past its edge)`,
      );
      const other = await measure(page, theirs);
      record(
        other !== null && other.linkInside,
        `the second account's message, read as alice sees it, holds its link inside too (link right ${other?.linkRightPastBubble ?? "?"}px past its edge)`,
      );
      record(
        other !== null && other.rowScroll <= 0,
        `somebody else's message does not run past the channel (${other?.rowScroll ?? "?"}px over)`,
      );
      await page.screenshot({
        path: shot("group-chat-bubble-link-channel.png"),
      });
    }

    /* ------------------------------- beside an open thread panel, the channel at its narrowest */
    await page
      .locator(`[data-testid="group-chat-message"][data-index="${mine}"]`)
      .hover();
    // No replies yet, so the reply-in-thread button is drawn and is the way in.
    await page
      .locator(
        `[data-thread-for="${mine}"] [data-testid="group-chat-thread-reply"]`,
      )
      .click();
    await page.waitForSelector('[data-testid="group-chat-thread"]', {
      state: "visible",
      timeout: 10_000,
    });
    {
      const own = await measure(page, mine);
      record(
        own !== null && own.linkInside,
        `with the thread panel open the link still sits inside the bubble (link right ${own?.linkRightPastBubble ?? "?"}px past its edge)`,
      );
      record(
        own !== null && own.rowScroll <= 0,
        `the message row does not scroll sideways beside the panel (${own?.rowScroll ?? "?"}px over)`,
      );
      await page.screenshot({
        path: shot("group-chat-bubble-link-thread-open.png"),
      });
    }

    /* ------------------------------- the hover row keeps clear of the "N replies" link */
    await say(graphql, made.channelId, "a reply in the thread", mine);
    await page.waitForFunction(
      (at) =>
        /1 reply$/.test(
          (
            document.querySelector(
              `[data-testid="group-chat-thread-link"][data-index="${at}"]`,
            )?.textContent ?? ""
          ).trim(),
        ),
      mine,
      { timeout: 10_000 },
    );
    {
      const read = await page.evaluate((at) => {
        // The "N replies" link is drawn as a sibling of the message row, not inside it
        // (GroupChatView draws it after the row's own div), so it is picked by its
        // message index, the way the wait above already does.
        const row = document.querySelector(
          `[data-testid="group-chat-message"][data-index="${at}"]`,
        );
        const link = document
          .querySelector(
            `[data-testid="group-chat-thread-link"][data-index="${at}"]`,
          )
          ?.getBoundingClientRect();
        const buttons = [
          ...document.querySelectorAll(`[data-thread-for="${at}"] button`),
        ].map((one) => one.getBoundingClientRect());
        if (!link || buttons.length === 0) return null;
        const over = (x, y) =>
          x.left < y.right - 1 &&
          x.right > y.left + 1 &&
          x.top < y.bottom - 1 &&
          x.bottom > y.top + 1;
        return {
          link,
          over: buttons.filter((one) => over(one, link)).length,
          buttons: buttons.length,
        };
      }, mine);
      record(
        read !== null && read.buttons > 0,
        `the hover row under one's own message holds its buttons (${read?.buttons ?? 0})`,
      );
      record(
        read !== null && read.over === 0,
        `none of them draws over the "1 reply" link (${read?.over ?? "?"} over)`,
      );
    }

    /* ------------------------------- the link reads on the bubble's own colours, both authors */
    {
      for (const [who, index] of [
        ["alice", mine],
        ["mate", theirs],
      ]) {
        const styles = await painted(page, index);
        const over = compositedBackground(styles.background);
        const foreground = asRgba(styles.foreground).slice(0, 3);
        const ratio = contrastRatio(foreground, over);
        record(
          ratio >= 4.5,
          `a link on ${who}'s bubble reads at ${ratio.toFixed(2)}:1 against what the bubble is painted with, composited over its alpha (4.5:1 asked; ${styles.foreground} on ${over.join(",")})`,
        );
        const own = await measure(page, index);
        record(
          own !== null && own.linkUnderlined,
          `${who}'s link keeps its underline, so it still reads as a link`,
        );
      }
    }

    /* ------------------------------- the thread panel's own words */
    await say(
      b.graphql,
      made.channelId,
      `in the thread too: ${LONG_LINK}`,
      mine,
    );
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-testid="group-chat-thread-message"]')
          .length === 3,
      null,
      { timeout: 10_000 },
    );
    {
      const spilled = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            '[data-testid="group-chat-thread-message"]',
          ),
        ]
          .filter((one) => one.scrollWidth > one.clientWidth + 1)
          .map((one) => one.getAttribute("data-index")),
      );
      record(
        spilled.length === 0,
        `no message in the thread panel runs past its edge (${JSON.stringify(spilled)})`,
      );
      const linkInside = await page.evaluate(() => {
        const words = [
          ...document.querySelectorAll(
            '[data-testid="group-chat-thread-message"] a',
          ),
        ];
        const panel = document
          .querySelector('[data-testid="group-chat-thread"]')
          ?.getBoundingClientRect();
        return words.every((one) => {
          const r = one.getBoundingClientRect();
          return r.right <= panel.right && r.left >= panel.left;
        });
      });
      record(linkInside, "and the thread's links sit inside the panel");
    }
    await page.screenshot({
      path: shot("group-chat-bubble-link-thread-replies.png"),
    });

    /* ------------------------------- a direct conversation: both authors, desktop then phone */
    const direct = await graphql(
      "mutation ($w: ID!, $u: String!) { startDirectChat(workspaceId: $w, username: $u) { id } }",
      { w: made.wsId, u: MATE },
    );
    made.directId = direct.startDirectChat.id;
    const mineDirect = (
      await say(graphql, made.directId, `a direct line: ${LONG_LINK}`)
    ).sendGroupChatMessage.index;
    const theirsDirect = (
      await say(
        b.graphql,
        made.directId,
        `a direct line from the other side: ${LONG_LINK}`,
      )
    ).sendGroupChatMessage.index;
    await page.goto(`${BASE}/chat/group/${made.directId}`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForSelector(
      `[data-testid="group-chat-message"][data-index="${theirsDirect}"]`,
      { timeout: 25_000 },
    );
    {
      const own = await measure(page, mineDirect);
      record(
        own !== null && own.linkInside,
        `in a direct conversation alice's link sits inside the bubble (link right ${own?.linkRightPastBubble ?? "?"}px past its edge)`,
      );
      const other = await measure(page, theirsDirect);
      record(
        other !== null && other.linkInside,
        `and so does the second account's, on the same screen (link right ${other?.linkRightPastBubble ?? "?"}px past its edge)`,
      );
      await page.screenshot({
        path: shot("group-chat-bubble-link-direct.png"),
      });
    }

    // On a phone: the direct conversation first, then the channel with its thread panel open.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    {
      const own = await measure(page, mineDirect);
      record(
        own !== null && own.linkInside,
        `on a phone the direct conversation's alice link sits inside the bubble (link right ${own?.linkRightPastBubble ?? "?"}px past its edge)`,
      );
      const other = await measure(page, theirsDirect);
      record(
        other !== null && other.linkInside,
        `on a phone the second account's direct link sits inside the bubble too (link right ${other?.linkRightPastBubble ?? "?"}px past its edge)`,
      );
      await page.screenshot({
        path: shot("group-chat-bubble-link-phone-direct.png"),
      });
    }

    await page.goto(`${BASE}/workspace/${made.wsId}/issues`, {
      waitUntil: "networkidle",
    });
    await page.goto(`${BASE}/chat/group/${made.channelId}`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForSelector(
      `[data-testid="group-chat-message"][data-index="${theirs}"]`,
      { timeout: 25_000 },
    );
    await page
      .locator(`[data-testid="group-chat-message"][data-index="${mine}"]`)
      .hover();
    // The message has replies by now, and GroupChatView draws the reply-in-thread
    // button only where a thread does not exist yet - the link is the way in.
    await page
      .locator(`[data-testid="group-chat-thread-link"][data-index="${mine}"]`)
      .click();
    await page.waitForSelector('[data-testid="group-chat-thread"]', {
      state: "visible",
      timeout: 10_000,
    });
    {
      const own = await measure(page, mine);
      record(
        own !== null && own.linkInside,
        `on a phone, beside the open thread panel, the link sits inside the bubble (link right ${own?.linkRightPastBubble ?? "?"}px past its edge)`,
      );
      const spilled = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            '[data-testid="group-chat-thread-message"]',
          ),
        ]
          .filter((one) => one.scrollWidth > one.clientWidth + 1)
          .map((one) => one.getAttribute("data-index")),
      );
      record(
        spilled.length === 0,
        `on a phone no message in the thread panel runs past its edge (${JSON.stringify(spilled)})`,
      );
      await page.screenshot({
        path: shot("group-chat-bubble-link-phone-channel-thread.png"),
      });
    }
  } catch (cause) {
    // finish() ends the process from the finally below, so a throw would otherwise go unsaid and count as a pass.
    const dbg = await page.evaluate(() => ({ url: location.href, body: (document.body.innerText ?? '').slice(0, 200) })).catch(() => ({}));
    record(false, `check failed (${JSON.stringify(dbg)}): ${cause?.message ?? cause}`);
  } finally {
    await cleanUp();
    await b?.context.close().catch(() => undefined);
    record(
      cleanupErrors.length === 0,
      `cleanup disarmed the temporary account, restored harness roles, and deleted the run's workspace, channel and role (${cleanupErrors.length} errors${cleanupErrors.length > 0 ? `: ${cleanupErrors.join("; ")}` : ""}; direct chat cascades with workspace, user row removed on disposable DB teardown)`,
    );
  }
};

try {
  await run().catch((cause) => {
    // A failure in the setup itself (role, workspace, accounts, sign-in) lands here: say it,
    // so the check fails for its reason rather than with "asserted nothing".
    record(
      false,
      `check failed before its assertions: ${cause?.message ?? cause}`,
    );
  });
} finally {
  await context.close().catch(() => undefined);
  await finish(browser);
}
