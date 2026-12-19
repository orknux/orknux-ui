/**
 * A chat with My Claude Code, while a turn waits on it.
 *
 * What the person writes then goes to their Claude Code at once - it queues
 * what it is sent and reads it in order - and is drawn in the turn, "sent" and
 * then "delivered", with no second turn opened. A send refused because Claude
 * Code is not connected is not drawn as said, and its words come back to the
 * composer. The turn says when Claude Code has not picked the message up and
 * which tool it is running, from the plugin's hooks. A second reply that lands
 * as the turn ends is in the thread, and the page reads it back without a
 * reload. A turn Claude Code finished without replying says so.
 *
 * Everything Claude Code would do is stubbed in the page: the chat list says the
 * open chat is answered by My Claude Code and that it is connected, the stream
 * is this file's, and the mid-turn post never leaves the browser. Nothing here
 * reaches anybody's real Claude Code.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, context, page } = await open({ viewport: { width: 1440, height: 1000 } });

const ASKED = 'List the files in the project.';
const ALSO = 'And count them, please.';
const REFUSED = 'Are you still there?';
const FIRST = 'There are three files.';
const LATE = 'And a second reply, written as the turn ended.';
const NOT_CONNECTED = "Your Claude Code isn't connected, so this was not sent.";
const FINISHED = 'Claude Code finished without sending a reply. If it writes one later, it will appear here.';

await context.addInitScript(
  ({ NOT_CONNECTED }) => {
    const real = window.fetch.bind(window);
    const encode = new TextEncoder();
    const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    window.__cc = { posted: [], refuse: false, thread: null, send: null, close: null, streams: 0 };
    window.fetch = async (input, init) => {
      const address = typeof input === 'string' ? input : input.url;
      const body = typeof init?.body === 'string' ? init.body : '';
      if (address.includes('/graphql') && body.includes('postChatMessageDuringTurn')) {
        window.__cc.posted.push(JSON.parse(body).variables?.text ?? null);
        if (window.__cc.refuse) {
          return json({ data: null, errors: [{ message: NOT_CONNECTED, extensions: { code: 'ChatClaudeCodeNotConnected', classification: 'BAD_REQUEST' } }] });
        }
        return json({ data: { postChatMessageDuringTurn: true } });
      }
      // Connected, and taking files: the page offers the composer rather than the setup steps.
      if (address.includes('/graphql') && body.includes('claudeCodeChat {')) {
        return json({ data: { claudeCodeChat: { available: true, reason: null, connected: true, files: true } } });
      }
      if (address.includes('/graphql') && (body.includes('chatSessions(') || body.includes('chatSession('))) {
        const answered = await real(input, init);
        const held = await answered.json();
        const stamp = (one) => (one && typeof one === 'object' && 'agentId' in one ? { ...one, agentId: null, agentName: null, answeredBy: 'CLAUDE_CODE' } : one);
        if (Array.isArray(held?.data?.chatSessions)) held.data.chatSessions = held.data.chatSessions.map(stamp);
        if (held?.data?.chatSession) held.data.chatSession = stamp(held.data.chatSession);
        return json(held);
      }
      // The thread as the server holds it once the turn is over: what this file says was written there.
      if (window.__cc.thread !== null && address.includes('/graphql') && body.includes('chatMessages(')) {
        const answered = await real(input, init);
        const held = await answered.json();
        const line = (role, content) => ({ role, content, actor: null, takes: [], thinking: null, thinkingMillis: null, at: new Date().toISOString(), attachments: [], link: null, result: null });
        if (Array.isArray(held?.data?.chatMessages)) held.data.chatMessages = [...held.data.chatMessages, ...window.__cc.thread.map(([role, content]) => line(role, content))];
        return json(held);
      }
      if (/\/api\/chats\/[^/]+\/follow/.test(address)) {
        return new Response(frame('idle', {}), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }
      if (/\/api\/chats\/[^/]+\/interrupt/.test(address)) return new Response(null, { status: 204 });
      if (/\/api\/chats\/[^/]+\/stream/.test(address)) {
        window.__cc.streams += 1;
        return new Response(
          new ReadableStream({
            start(controller) {
              window.__cc.send = (event, data) => controller.enqueue(encode.encode(frame(event, data)));
              window.__cc.close = () => controller.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      return real(input, init);
    };
  },
  { NOT_CONNECTED },
);

const say = (event, data) => page.evaluate(([event, data]) => window.__cc.send?.(event, data), [event, data]);
const shown = (selector) => page.locator(selector).count();

await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
const composer = page.locator('#chat-composer');
await composer.waitFor({ state: 'visible', timeout: 20_000 });
await page.waitForTimeout(700);
// Whatever the chat already holds stays the server's; what this file adds is said after it.
await composer.click();
await page.keyboard.type(ASKED);
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__cc.send !== null, null, { timeout: 10_000 }).catch(() => {});

/* Not picked up yet: said under the turn, and gone once it is. */
await say('claudeCodeUnread', { unread: true });
await page.locator('[data-claude-unread]').waitFor({ timeout: 5_000 }).catch(() => {});
record((await shown('[data-claude-unread]')) === 1, 'a message Claude Code has not picked up is said to be waiting for it');
await say('claudeCodeUnread', { unread: false });
await page.waitForTimeout(300);
record((await shown('[data-claude-unread]')) === 0, 'and the notice goes once Claude Code has it');

/* A tool it is running, from its hooks. */
await say('call', { at: 0, tool: 'Bash', arguments: 'ls -la' });
await page.locator('[data-claude-activity]').waitFor({ timeout: 5_000 }).catch(() => {});
const activity = (await page.locator('[data-claude-activity]').innerText().catch(() => '')).trim();
record(activity.includes('Claude Code is running Bash'), `the tool Claude Code is running is drawn under the turn ("${activity}")`);

/* Written mid-turn: Send is live, the message goes to Claude Code at once, and is drawn in the turn. */
const send = page.locator('form:has(#chat-composer) button[type="submit"]');
await composer.click();
await page.keyboard.type(ALSO);
record(!(await send.isDisabled()), `Send stays live while Claude Code works (it says "${(await send.textContent())?.trim()}")`);
await page.keyboard.press('Enter');
await page.waitForTimeout(400);
const posted = await page.evaluate(() => window.__cc.posted);
record(posted.length === 1 && posted[0] === ALSO, `what was written goes to Claude Code during the turn (${JSON.stringify(posted)})`);
record((await page.evaluate(() => window.__cc.streams)) === 1, 'and no second turn is opened');
record((await composer.inputValue().catch(() => '')) === '', 'and the composer is cleared');
const inTurn = page.locator('[data-person-in-turn]').filter({ hasText: ALSO });
record((await inTurn.count()) === 1, 'it is drawn at once in the turn');
const note = inTurn.locator('[data-person-read]');
record(
  (await note.getAttribute('data-person-read').catch(() => null)) === 'false' && (await note.innerText().catch(() => '')).includes('Sent to Claude Code'),
  `it says it was sent to Claude Code (${(await note.innerText().catch(() => '')).trim()})`,
);
record((await inTurn.locator('[data-send-now]').count()) === 0, 'with no Send now: Claude Code has it already, and nothing can take it back');
await say('personRead', { text: ALSO });
await page.waitForTimeout(300);
record(
  (await note.getAttribute('data-person-read').catch(() => null)) === 'true' && (await note.innerText().catch(() => '')).includes('Delivered to Claude Code'),
  `and delivered once the plugin took it (${(await note.innerText().catch(() => '')).trim()})`,
);

/* Refused - not connected: not drawn as said, and the words come back to be sent again. */
await page.evaluate(() => {
  window.__cc.refuse = true;
});
await composer.click();
await page.keyboard.type(REFUSED);
await page.keyboard.press('Enter');
await page.getByText(NOT_CONNECTED).first().waitFor({ timeout: 5_000 }).catch(() => {});
record((await page.getByText(NOT_CONNECTED).count()) > 0, 'a send refused because Claude Code is not connected says so');
record((await composer.inputValue().catch(() => '')) === REFUSED, `and what was typed is back in the composer (${JSON.stringify(await composer.inputValue().catch(() => ''))})`);
record((await page.locator('[data-person-in-turn]').filter({ hasText: REFUSED }).count()) === 0, 'and it is not drawn in the turn as said');
await page.evaluate(() => {
  window.__cc.refuse = false;
});
await composer.fill('');

/* The tool ends: nothing is running now. */
await say('called', { at: 0, result: '', failed: false, link: null });
await page.waitForTimeout(300);
record((await shown('[data-claude-activity]')) === 0, 'once the tool has ended, nothing is said to be running');

/* The first reply ends the turn; the second, written as it ended, is read back without a reload. */
await page.evaluate(
  ([asked, also, first, late]) => {
    window.__cc.thread = [['user', asked], ['user', also], ['assistant', first], ['assistant', late]];
  },
  [ASKED, ALSO, FIRST, LATE],
);
await say('chunk', { text: FIRST });
await say('answered', {});
await say('done', { millis: 1200 });
await page.evaluate(() => window.__cc.close?.());
await page.getByText(FIRST).first().waitFor({ timeout: 10_000 }).catch(() => {});
record((await page.getByText(FIRST).count()) > 0, 'the first reply ends the turn');
await page.getByText(LATE).first().waitFor({ timeout: 10_000 }).catch(() => {});
record((await page.getByText(LATE).count()) === 1, 'and a second reply that landed as the turn ended appears without a reload');
record((await page.locator('[data-person-in-turn]').filter({ hasText: ALSO }).count()) === 0 && (await page.getByText(ALSO).count()) === 1, 'and the message written mid-turn is drawn once, where the thread holds it');
record((await shown('[data-claude-unread], [data-claude-activity]')) === 0, 'and nothing says Claude Code is busy any more');

/*
 * A turn Claude Code finished without replying says so, rather than waiting out the clock - and the reply it
 * writes after all, landing as that turn is put away, is read back too: nothing was written into this turn, so
 * it is the turn ending alone that reads the thread.
 */
const TIDY = 'Tidy up the imports.';
const AFTER_ALL = 'Done after all: the imports are sorted.';
await page.evaluate(
  ([asked, also, first, late, tidy, finished, afterAll]) => {
    window.__cc.thread = [['user', asked], ['user', also], ['assistant', first], ['assistant', late], ['user', tidy], ['assistant', finished], ['assistant', afterAll]];
    window.__cc.send = null;
  },
  [ASKED, ALSO, FIRST, LATE, TIDY, FINISHED, AFTER_ALL],
);
await composer.click();
await page.keyboard.type(TIDY);
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__cc.send !== null, null, { timeout: 10_000 }).catch(() => {});
await say('chunk', { text: FINISHED });
await say('answered', {});
await say('done', { millis: 800 });
await page.evaluate(() => window.__cc.close?.());
await page.getByText(FINISHED).first().waitFor({ timeout: 10_000 }).catch(() => {});
record((await page.getByText(FINISHED).count()) === 1, 'a turn Claude Code finished without replying says so');
await page.getByText(AFTER_ALL).first().waitFor({ timeout: 10_000 }).catch(() => {});
record((await page.getByText(AFTER_ALL).count()) === 1, 'and the reply it wrote after all, as the turn ended, appears without a reload');

await finish(browser);
