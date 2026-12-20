/**
 * What a chat has spent, in the corner under the log, is read again whenever a
 * turn ends on the page - however it ended.
 *
 * The number comes off the chat's row in the list, and the list was read again
 * only where a turn ended the ordinary way: a send that heard its `done`, a
 * followed turn that heard its `done`. A turn that ended any other way - the
 * stream let go of because the window was out of sight (the desktop app behind
 * other windows), a followed answer whose stream closed without its last frame
 * - read the messages back and left the list as it was. On a chat that had
 * never been answered before, which is every chat just switched off My Claude
 * Code, the corner then said nothing until a reload or the list's next
 * once-a-minute read.
 *
 * Both ways are driven here, with the model answered in the browser and the
 * server's totals said to move once the turn is over:
 *
 * - the page comes back to a chat whose answer is being written, and the stream
 *   it follows closes without `done`;
 * - a message is sent, the page goes out of sight long enough to let the turn
 *   go (the installation's let-go time is said to be one second), and comes
 *   back. In a browser the list's own read on `visibilitychange` covers this
 *   one as well, so it passed before the fix too; it is here because it is the
 *   way the desktop app reported it, and the fix must not undo it.
 */
import { BASE, WORKSPACE, open, record, drawn, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const { chatSessions } = await graphql(`query ($w: ID!) { chatSessions(workspaceId: $w) { id } }`, { w: WORKSPACE });
const chat = chatSessions[0];
if (chat === undefined) {
  record(false, 'the workspace has a chat to open; the seed builds one');
  await finish(browser);
}

/** A route handler that lets a request still in flight when the browser closes go quietly, rather than as an unhandled rejection. */
const quietly = (handler) => async (route) => {
  try {
    await handler(route);
  } catch (cause) {
    if (!/disposed|closed/i.test(String(cause))) throw cause;
  }
};
const N = String.fromCharCode(10);
const line = (role, content) => ({ role, content, actor: null, takes: [], thinking: null, thinkingMillis: null, at: new Date().toISOString(), attachments: [] });
/** What the server has counted for the chat: nothing until a turn is over. */
let spent = { spentInputTokens: 0, spentOutputTokens: 0, spentCachedInputTokens: 0, spentPictures: 0 };
/** The first follow is a turn being written; any later one finds none. */
let follows = 0;
/** How many times the list has been answered, so the followed turn ends only after the page has read it once. */
let listsRead = 0;

await page.route('**/graphql', quietly(async (route) => {
  const body = route.request().postData() ?? '';
  if (body.includes('query InstallationSettings')) {
    const response = await route.fetch();
    const json = await response.json();
    if (json.data?.installationSettings) json.data.installationSettings.liveLetGoSeconds = 1;
    await route.fulfill({ response, json });
    return;
  }
  if (body.includes('query ChatMessages(')) {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { chatMessages: [line('user', 'Summarise the incident.'), line('assistant', 'The disk filled up at three.')] } }),
    });
    return;
  }
  if (body.includes('query ChatSessions(') || body.includes('query ChatSession(')) {
    const response = await route.fetch();
    const json = await response.json();
    // On a model, never on My Claude Code, with whatever the server is said to have counted so far.
    for (const one of json.data?.chatSessions ?? []) if (one.id === chat.id) Object.assign(one, { answeredBy: null }, spent);
    if (Array.isArray(json.data?.chatSessions)) listsRead += 1;
    if (json.data?.chatSession?.id === chat.id) Object.assign(json.data.chatSession, { answeredBy: null }, spent);
    await route.fulfill({ response, json });
    return;
  }
  await route.continue();
}));
await page.route('**/api/chats/*/follow*', quietly(async (route) => {
  const url = route.request().url();
  // A wait for a turn the server starts by itself: none comes.
  if (url.includes('wait=true')) return;
  follows += 1;
  if (follows === 1) {
    // A turn being written when the page arrives, whose stream closes before its `done`: the turn is over on the server.
    while (listsRead === 0) await new Promise((done) => setTimeout(done, 100));
    await new Promise((done) => setTimeout(done, 500));
    spent = { ...spent, spentInputTokens: 1200, spentOutputTokens: 34 };
    const frames = ['event: following', 'data: {}', '', 'event: chunk', 'data: {"text":"The disk"}', '', ''].join(N);
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: frames });
    return;
  }
  await route.fulfill({ status: 200, contentType: 'text/event-stream', body: ['event: idle', 'data: {}', '', ''].join(N) });
}));
// A send whose answer never comes while the page watches: it is let go of when the page goes out of sight.
await page.route('**/api/chats/*/stream', () => undefined);

const corner = () => page.locator('[data-testid="chat-spent"]').textContent({ timeout: 500 }).catch(() => null);
async function cornerWithin(ms) {
  const until = Date.now() + ms;
  for (;;) {
    const said = await corner();
    if ((said !== null && said.trim() !== '') || Date.now() > until) return said;
    await page.waitForTimeout(250);
  }
}

await page.goto(`${BASE}/chat/${chat.id}`, { waitUntil: 'domcontentloaded' });
if (await drawn(page, 'the chat log')) {
  // 1. The followed answer whose stream closed early.
  const followed = await cornerWithin(5_000);
  record(
    followed !== null && followed.includes('1,234'),
    `a followed turn whose stream closed without its last frame leaves the chat's total in the corner (${JSON.stringify(followed)})`,
  );

  // 2. Sent, then out of sight past the let-go time, then back.
  spent = { ...spent, spentInputTokens: 1200, spentOutputTokens: 34 };
  const before = spent.spentInputTokens + spent.spentOutputTokens;
  const box = page.locator('#chat-composer');
  await box.click();
  await box.fill('And what filled it?');
  await box.press('Enter');
  await page.waitForTimeout(500);
  // The turn ends on the server while nobody is looking.
  spent = { ...spent, spentInputTokens: 2400, spentOutputTokens: 80 };
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(2_000);
  // Back.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const after = await (async () => {
    const until = Date.now() + 5_000;
    for (;;) {
      const said = await corner();
      if ((said ?? '').includes('2,480') || Date.now() > until) return said;
      await page.waitForTimeout(250);
    }
  })();
  record(
    after !== null && after.includes('2,480'),
    `a turn let go of while the window was out of sight still moves the corner to the chat's new total (was ${before}, says ${JSON.stringify(after)})`,
  );
}

await finish(browser);
