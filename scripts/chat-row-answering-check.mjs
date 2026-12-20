/**
 * A chat being answered says so in the list: a ring round the face on its row,
 * breathing while the turn runs, and gone when it ends.
 *
 * Two doors decide it. A chat somebody is not looking at goes by the server's
 * `chatsAnswering`, read every few seconds; the chat open on screen goes by the
 * turn this page is following, which knows the moment it starts and stops. So
 * both are driven here: the server's list is answered in the browser - one chat
 * working, then none - and the open chat is sent a message whose answer is held
 * open, then let go. The chat answered elsewhere is a row made up in the
 * browser, so the check needs only the one chat the seed builds.
 *
 * And the ring keeps still for anybody who asked for less motion: drawn, but
 * with nothing running on it.
 */
import { BASE, open, record, drawn, finish, chromium } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const { chatSessions } = await graphql(`query ($w: ID!) { chatSessions(workspaceId: $w) { id title } }`, { w: process.env.ORKNUX_WORKSPACE ?? '9' });
const opened = chatSessions[0];
if (opened === undefined) {
  record(false, 'the workspace has a chat to open; the seed builds one');
  await finish(browser);
}
/* The chat being answered elsewhere is one more row in the list, made up in the browser, so one chat is all the check needs. */
const other = { ...opened, id: '987654321', title: 'Answered elsewhere', pinned: false, unreadCount: 0, lastMessageAt: new Date().toISOString() };

/** A route handler that lets a request still in flight when the browser closes go quietly, rather than as an unhandled rejection. */
const quietly = (handler) => async (route) => {
  try {
    await handler(route);
  } catch (cause) {
    if (!/disposed|closed/i.test(String(cause))) throw cause;
  }
};
const line = (role, content) => ({ role, content, actor: null, takes: [], thinking: null, thinkingMillis: null, at: new Date().toISOString(), attachments: [] });
/** What the server is said to be answering, changed as the check goes. */
let answering = [other.id];
let releaseSend = null;

async function answer(target) {
  await target.route('**/graphql', quietly(async (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('query ChatsAnswering(')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { chatsAnswering: answering } }) });
      return;
    }
    if (body.includes('query ChatMessages(')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { chatMessages: [line('user', 'Is the backup done?'), line('assistant', 'It finished at two.')] } }),
      });
      return;
    }
    // Both chats said to be on a model, so the open one's send is a turn this page follows.
    if (body.includes('query ChatSessions(') || body.includes('query ChatSession(')) {
      const response = await route.fetch();
      const json = await response.json();
      if (Array.isArray(json.data?.chatSessions)) {
        for (const one of json.data.chatSessions) if (one.id === opened.id) Object.assign(one, { answeredBy: null });
        const real = json.data.chatSessions.find((one) => one.id === opened.id);
        if (real !== undefined) json.data.chatSessions.unshift({ ...real, ...other, answeredBy: null });
      }
      if (json.data?.chatSession) Object.assign(json.data.chatSession, { answeredBy: null });
      await route.fulfill({ response, json });
      return;
    }
    await route.continue();
  }));
  // Nothing is ever really followed or sent: the open chat is idle until the check sends, and that send is held here.
  await target.route('**/api/chats/*/follow*', (route) =>
    route.fulfill({ status: 200, contentType: 'text/event-stream', body: ['event: idle', 'data: {}', '', ''].join(String.fromCharCode(10)) }),
  );
  await target.route('**/api/chats/*/stream', quietly(async (route) => {
    await new Promise((resolve) => {
      releaseSend = resolve;
    });
    const frames = ['event: chunk', 'data: {"text":"Done."}', '', 'event: done', 'data: {"millis":1}', '', ''].join(String.fromCharCode(10));
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: frames }).catch(() => {});
  }));
}

const ringOn = (target, id) =>
  target.evaluate((id) => {
    const row = document.querySelector(`[data-chat-row="${id}"]`);
    const ring = row?.querySelector('[data-testid="chat-row-answering"]');
    if (!row) return null;
    if (!ring) return { row: true, ring: false, status: row.getAttribute('data-chat-status') };
    const box = ring.getBoundingClientRect();
    const face = row.querySelector('[data-testid="chat-row-faces"]')?.getBoundingClientRect();
    return {
      row: true,
      ring: true,
      status: row.getAttribute('data-chat-status'),
      // The ring sits round the face: its centre on the face's, and a little larger.
      round: face !== undefined && Math.abs(box.x + box.width / 2 - (face.x + face.width / 2)) < 2 && box.width > face.width,
      running: ring.getAnimations({ subtree: true }).filter((one) => one.playState === 'running').length,
    };
  }, id);

await answer(page);
await page.goto(`${BASE}/chat/${opened.id}`, { waitUntil: 'domcontentloaded' });
if (await drawn(page, 'the chat log')) {
  await page.locator(`[data-chat-row="${other.id}"] [data-testid="chat-row-answering"]`).waitFor({ timeout: 8_000 }).catch(() => undefined);
  const working = await ringOn(page, other.id);
  record(working?.ring === true && working.status === 'answering', `a chat the server is answering is drawn working in the list (${JSON.stringify(working)})`);
  record(working?.round === true, 'with the ring round its face');
  record((working?.running ?? 0) > 0, `and the ring moves (${working?.running ?? 0} animations running)`);
  const idle = await ringOn(page, opened.id);
  record(idle?.row === true && idle.ring === false, `a chat nobody is answering has no ring (${JSON.stringify(idle)})`);

  // The turn ends on the server: the mark goes at the next read.
  answering = [];
  await page.locator(`[data-chat-row="${other.id}"] [data-testid="chat-row-answering"]`).waitFor({ state: 'detached', timeout: 8_000 }).catch(() => undefined);
  const after = await ringOn(page, other.id);
  record(after?.ring === false, `and the ring goes when the server stops answering it (${JSON.stringify(after)})`);

  // The open chat: its ring comes with the send, from this page's own turn, and goes with the answer.
  const box = page.locator('#chat-composer');
  await box.click();
  await box.fill('And the one before?');
  await box.press('Enter');
  await page.locator(`[data-chat-row="${opened.id}"] [data-testid="chat-row-answering"]`).waitFor({ timeout: 3_000 }).catch(() => undefined);
  const sent = await ringOn(page, opened.id);
  record(sent?.ring === true, `the open chat is drawn working the moment its turn begins (${JSON.stringify(sent)})`);
  releaseSend?.();
  await page.getByText('Done.').first().waitFor({ timeout: 5_000 }).catch(() => {});
  await page.locator(`[data-chat-row="${opened.id}"] [data-testid="chat-row-answering"]`).waitFor({ state: 'detached', timeout: 3_000 }).catch(() => undefined);
  const done = await ringOn(page, opened.id);
  record(done?.ring === false, `and stops being drawn working when its answer is in (${JSON.stringify(done)})`);
}

// Less motion: the ring is drawn, and nothing on it runs.
const still = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  reducedMotion: 'reduce',
  storageState: await page.context().storageState(),
});
const quiet = await still.newPage();
answering = [other.id];
await answer(quiet);
await quiet.goto(`${BASE}/chat/${opened.id}`, { waitUntil: 'domcontentloaded' });
if (await drawn(quiet, 'the chat log')) {
  await quiet.locator(`[data-chat-row="${other.id}"] [data-testid="chat-row-answering"]`).waitFor({ timeout: 8_000 }).catch(() => undefined);
  const calm = await ringOn(quiet, other.id);
  record(calm?.ring === true && calm.running === 0, `with less motion asked for, the ring is drawn and keeps still (${JSON.stringify(calm)})`);
}
await still.close();

void chromium;
await finish(browser);
