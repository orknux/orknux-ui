/**
 * "+ New" opens a chat with the message box focused, and so does opening one.
 *
 * A chat the page started by itself was focused; one started by the button
 * was not, so the first thing after pressing New was a click into the box.
 * Pressed from an open chat - the usual case - and from the list with none
 * open, the new chat's composer has the focus without a click.
 *
 * The chats it makes are real and deleted at the end.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const started = [];
await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON() ?? {};
  if (!(body.query ?? '').includes('startChat(')) return route.continue();
  const answered = await route.fetch();
  const json = await answered.json();
  const id = json?.data?.startChat?.id;
  if (id) started.push(id);
  return route.fulfill({ response: answered, json });
});

async function pressNew(from) {
  const before = started.length;
  const button = page.locator('button', { hasText: /^\+ New$/ }).first();
  await button.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(500);
  // Away from the box first, so focus can only come from the new chat.
  await button.focus();
  await button.click();
  for (let at = 0; at < 30 && started.length === before; at += 1) await page.waitForTimeout(100);
  await page.waitForURL((url) => started.length > before && url.pathname.endsWith(`/chat/${started.at(-1)}`), { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  const focus = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    id: document.activeElement?.id,
    composer: document.getElementById('chat-composer') ? (document.getElementById('chat-composer').disabled ? 'disabled' : 'there') : 'none',
    path: location.pathname,
    error: document.querySelector('[role=alert]')?.textContent ?? null,
  }));
  focus.started = started.length - before;
  record(started.length === before + 1 && focus.tag === 'TEXTAREA' && focus.id === 'chat-composer',
    `"+ New" from ${from} leaves the focus in the message box (${JSON.stringify(focus)})`);
}

try {
  // The page knows its workspace once the chat list has arrived; New before that is refused in words.
  const listed = page.waitForResponse((answer) => (answer.request().postData() ?? '').includes('chatSessions('), { timeout: 30_000 }).catch(() => undefined);
  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  await listed;
  await pressNew('the chat page');
  await pressNew('an open chat');

  // A chat arrived at by its address, not started here: its box has the focus too.
  if (started.length > 0) {
    await page.goto(`${BASE}/chat/${started[0]}`, { waitUntil: 'domcontentloaded' });
    await page.locator('#chat-composer').waitFor({ timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(1200);
    const opened = await page.evaluate(() => document.activeElement?.id ?? null);
    record(opened === 'chat-composer', `opening a chat by its address leaves the focus in the message box (${opened})`);
  }
} finally {
  for (const id of started) {
    await graphql(`mutation($id: ID!) { deleteChat(id: $id) }`, { id }).catch(() => undefined);
  }
}

await finish(browser);
