/**
 * An agent asked for work in a channel answers in the thread on the asking message, not in the channel
 * stream (issues #59 and #111): since threads, an @-mention of a top-level message is acknowledged and
 * answered in the thread on it, and the channel itself carries only the asking message.
 *
 * Two agents, each asked with @ by a person (a top-level mention), against a stand-in model that holds its turn
 * open for sixteen seconds (scripts/suite/ack-stub.py):
 *
 * - "Says" calls chat_say first. Within a few seconds - long before the turn ends - a reply that quotes the asking
 *   message is in the thread on it, for the asker AND for a second member on another page; the "is working" row is
 *   still up. Reloading keeps it. When the turn ends its answer lands in the same thread (it quotes the asking
 *   message too), and the row is gone.
 * - "Silent" says nothing: the server's own one-line acknowledgement arrives after group.chat.ack.seconds, once,
 *   in the same thread, and the answer follows there.
 *
 * The reply is measured, not just found: it is a reply of the thread and not a message of the channel, its quote
 * card names the asker and holds the asking message's words, and it is drawn once however many times the page
 * reloads or reconnects.
 *
 *   python3 scripts/suite/ack-stub.py 8234
 *
 * with ORKNUX_ACK_STUB set to its address as the server reaches it, and a server started with
 * ORKNUX_TUNING_GROUP_CHAT_ACK_SECONDS=8: that line is off unless it is asked for (#120). Makes its own channel, agents, model provider
 * and second person, and removes them. Takes about a minute.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_ACK_STUB ?? 'http://localhost:8234';
const PREFIX = 'zzAck';
const MATE = 'zzackmate';
const MATE_NAME = 'Ack Mate';
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;
const stamp = Date.now();
const SAYS = 'On it - doing the rebase myself, in this turn.';
const SERVER_SAYS = 'On it - I am working on this';
const ANSWER = 'Rebased onto the release branch and pushed.';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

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

async function agentOn(provider, modelId, name) {
  const model = (
    await graphql('mutation ($input: CreateModelInput!) { createModel(input: $input) { id } }', {
      input: { providerId: provider.id, name: `${PREFIX}Model${name}${stamp}`, modelId, kind: 'CHAT' },
    })
  ).createModel;
  const agent = (await graphql('mutation ($m: ID!) { createAgentForModel(modelId: $m) { id } }', { m: model.id })).createAgentForModel;
  await graphql('mutation ($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }', {
    id: agent.id,
    input: { name, modelId: model.id },
  });
  return agent;
}

async function until(on, what, ms) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await on.waitForTimeout(200);
  }
  return false;
}

/** The messages as drawn in the channel: text, and the quote each carries, in the order they are on the page. */
const drawn = (on) =>
  on.evaluate(() =>
    [...document.querySelectorAll('[data-testid="group-chat-message"]')].map((one) => {
      const quote = one.querySelector('[data-testid="group-chat-quote"]');
      return {
        text: one.innerText,
        top: Math.round(one.getBoundingClientRect().top),
        quoteName: quote?.querySelector('[data-testid="group-chat-quote-name"]')?.textContent ?? null,
        quoteText: quote?.querySelector('[data-testid="group-chat-quote-text"]')?.textContent ?? null,
      };
    }),
  );

/**
 * The messages as drawn in the open thread panel: text, the quote each carries, and whether the row is the
 * thread's root - the asking message - rather than a reply. The panel is the only place replies are drawn,
 * so what is measured here is what a member of the channel is actually shown.
 */
const threadDrawn = (on) =>
  on.evaluate(() =>
    [...document.querySelectorAll('[data-testid="group-chat-thread-message"]')].map((one) => {
      const quote = one.querySelector('[data-testid="group-chat-quote"]');
      return {
        text: one.innerText,
        root: one.dataset.root === 'true',
        top: Math.round(one.getBoundingClientRect().top),
        quoteName: quote?.querySelector('[data-testid="group-chat-quote-name"]')?.textContent ?? null,
        quoteText: quote?.querySelector('[data-testid="group-chat-quote-text"]')?.textContent ?? null,
      };
    }),
  );

const count = async (on, text) => (await drawn(on)).filter((one) => one.text.includes(text)).length;
const threadCount = async (on, text) => (await threadDrawn(on)).filter((one) => one.text.includes(text)).length;

/**
 * Open the thread on the channel message holding `text` and wait for the panel to show that message as its
 * root. The panel never opens by itself: the message's "N replies" link is there once a reply is, so waiting
 * for it to be clickable is also how the check waits for the reply to have landed.
 */
async function openThreadOf(on, text) {
  const row = on.locator('[data-testid="group-chat-message"]', { hasText: text }).last();
  await row.waitFor({ state: 'visible', timeout: 20_000 });
  const index = await row.getAttribute('data-index');
  if (!index) throw new Error(`the channel message had no data-index: ${text}`);
  const link = on.locator(`[data-testid="group-chat-thread-link"][data-index="${index}"]`);
  await link.waitFor({ state: 'visible', timeout: 30_000 });
  await link.click();
  await on.waitForSelector('[data-testid="group-chat-thread"]', { state: 'visible', timeout: 10_000 });
  const shown = await until(
    on,
    async () => (await threadDrawn(on)).some((one) => one.root && one.text.includes(text)),
    10_000,
  );
  if (!shown) throw new Error(`the thread panel never showed the message it was opened from: ${text}`);
}

await sweep();
let other;
try {
  await person();
  const provider = (
    await graphql('mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, name: `${PREFIX}Provider${stamp}`, endpoint: STUB, secret: 'sk-scratch' },
    })
  ).createModelProvider;
  const says = await agentOn(provider, 'stub-ack-says', `${PREFIX}Says${stamp}`);
  const silent = await agentOn(provider, 'stub-ack-silent', `${PREFIX}Silent${stamp}`);
  const group = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: {
        workspaceId: WORKSPACE,
        title: `${PREFIX} ${stamp}`,
        people: [MATE],
        agents: [
          { agentId: says.id, replies: 'MENTIONED' },
          { agentId: silent.id, replies: 'MENTIONED' },
        ],
      },
    })
  ).createGroupChat;

  other = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
  });
  const signedIn = await other.request.post(`${BASE}/api/session`, { data: { username: MATE, password: MATE_PASSWORD } });
  record(signedIn.ok(), `the second person signs in (${signedIn.status()})`);

  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  const matePage = await other.newPage();
  await matePage.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await matePage.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(800);

  /* ---------------------------------------------------- an agent that acknowledges itself (chat_say) */
  const saysName = `${PREFIX}Says${stamp}`;
  const request = `@${saysName} please rebase the branch ${stamp}`;
  await page.fill('[data-testid="group-chat-input"]', request);
  await page.keyboard.press('Escape');
  await page.click('[data-testid="group-chat-send"]');
  const sentAt = Date.now();

  const working = page.locator('[data-testid="group-chat-working-agent"]');
  record(await until(page, async () => (await working.count()) === 1, 10_000), 'the working row is up while the turn runs');

  await openThreadOf(page, request);
  const acknowledged = await until(page, async () => (await threadCount(page, SAYS)) === 1, 12_000);
  record(acknowledged, `the acknowledgement is in the thread on the asking message within a few seconds (${Date.now() - sentAt} ms), while the turn still runs`);
  record((await working.count()) === 1, 'and the working row is still up: the work is not over');

  const seen = await threadDrawn(page);
  const ack = seen.find((one) => one.text.includes(SAYS));
  record(seen[0]?.root === true && seen.findIndex((one) => one.text.includes(SAYS)) > 0, 'it is a reply of that thread, below the asking message, and not a message of the channel');
  record(ack?.quoteText?.includes(`rebase the branch ${stamp}`) === true && ack?.quoteName !== null, `and its quote card holds the asking message (${ack?.quoteName})`);

  await openThreadOf(matePage, request);
  const mateAck = (await threadDrawn(matePage)).find((one) => one.text.includes(SAYS));
  record(mateAck !== undefined, 'a second member, on another page, sees the acknowledgement in the thread while the work is still running');
  record(mateAck?.quoteText?.includes(`rebase the branch ${stamp}`) === true, 'and its quote card holds the asking message there too');
  await page.screenshot({ path: shot('group-chat-ack-working.png') });

  await matePage.reload({ waitUntil: 'domcontentloaded' });
  await matePage.waitForSelector('[data-testid="group-chat-message"]', { state: 'visible', timeout: 25_000 });
  await openThreadOf(matePage, request);
  record(await until(matePage, async () => (await threadCount(matePage, SAYS)) === 1, 8_000), 'after a reload the acknowledgement is still in the thread - once');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-message"]', { state: 'visible', timeout: 25_000 });
  await openThreadOf(page, request);
  record(await until(page, async () => (await threadCount(page, SAYS)) === 1, 8_000), "and on the asker's page, reloaded in the middle of the work");

  record(await until(page, async () => (await threadCount(page, ANSWER)) === 1, 30_000), 'the answer lands in the same thread when the work is done');
  const done = await threadDrawn(page);
  const finalRow = done.find((one) => one.text.includes(ANSWER));
  record(finalRow?.root === false, 'as a reply of the thread, not a message of the channel');
  record(finalRow?.quoteText?.includes(`rebase the branch ${stamp}`) === true, 'and it quotes the asking message too');
  record(done.findIndex((one) => one.text.includes(ANSWER)) > done.findIndex((one) => one.text.includes(SAYS)), 'after the acknowledgement');
  record(await until(page, async () => (await working.count()) === 0, 8_000), 'the working row clears when the turn ends');
  record(await until(matePage, async () => (await threadCount(matePage, ANSWER)) === 1, 8_000), 'and the second member has the answer in the thread too, once');

  /* ------------------------------------------------------ an agent that says nothing: the server does */
  const silentName = `${PREFIX}Silent${stamp}`;
  const second = `@${silentName} please check the build ${stamp}`;
  await page.fill('[data-testid="group-chat-input"]', second);
  await page.keyboard.press('Escape');
  await page.click('[data-testid="group-chat-send"]');
  const secondAt = Date.now();

  // The first thread is still open; the server's word goes to the second message's thread, so close and open that.
  await page.locator('[data-testid="group-chat-thread-close"]').click();
  await openThreadOf(page, second);
  const serverAck = await until(page, async () => (await threadCount(page, SERVER_SAYS)) === 1, 20_000);
  record(serverAck, `an agent that says nothing is acknowledged by the server in the thread (${Date.now() - secondAt} ms), while it works`);
  record((await working.count()) === 1, 'and the working row is still up');
  const serverRow = (await threadDrawn(page)).find((one) => one.text.includes(SERVER_SAYS));
  record(serverRow?.root === false, 'as a reply of that thread, not a message of the channel');
  record(serverRow?.quoteText?.includes(`check the build ${stamp}`) === true, 'with its quote card holding the message it answers');

  await matePage.locator('[data-testid="group-chat-thread-close"]').click();
  await openThreadOf(matePage, second);
  record(await until(matePage, async () => (await threadCount(matePage, SERVER_SAYS)) === 1, 8_000), 'the second member sees it in the thread too');

  record(await until(page, async () => (await threadCount(page, ANSWER)) === 1, 30_000), 'its answer follows in the thread');
  record(await until(page, async () => (await working.count()) === 0, 8_000), 'and the row clears');
  await page.waitForTimeout(3_000);
  record((await threadDrawn(page)).filter((one) => one.text.includes(SERVER_SAYS)).length === 1, 'the server says it once, not again');
  await page.screenshot({ path: shot('group-chat-ack-done.png') });
} finally {
  await other?.close().catch(() => undefined);
  await sweep().catch(() => undefined);
}
await finish(browser);
