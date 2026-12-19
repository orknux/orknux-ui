/**
 * The person can write while the agent is working, and the agent reads it.
 *
 * The composer used to turn into "Waiting…" for the whole of a turn, so a
 * correction had to wait for an answer built on the mistake, or Stop threw the
 * turn away. Now Send stays live in a chat with an agent: what is written goes
 * to the running turn, which reads it at its next round, and it is drawn at once
 * among what the turn is doing, where it was said.
 *
 * The stream is stubbed, and the chat list is passed through with an agent put
 * on every chat, so this needs a chat page and nothing else.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, context, page } = await open({ viewport: { width: 1440, height: 1000 } });

const SAID = 'Use the blue one, please.';

await context.addInitScript(() => {
  const real = window.fetch.bind(window);
  const encode = new TextEncoder();
  const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  window.__midturn = { posted: [], release: null };
  window.fetch = async (input, init) => {
    const address = typeof input === 'string' ? input : input.url;
    const body = typeof init?.body === 'string' ? init.body : '';
    if (address.includes('/graphql') && body.includes('postChatMessageDuringTurn')) {
      window.__midturn.posted.push(JSON.parse(body).variables?.text ?? null);
      return new Response(JSON.stringify({ data: { postChatMessageDuringTurn: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (address.includes('/graphql') && (body.includes('chatSessions(') || body.includes('chatSession('))) {
      const answered = await real(input, init);
      const json = await answered.json();
      const stamp = (one) => (one && typeof one === 'object' && 'agentId' in one ? { ...one, agentId: '1', agentName: 'Reviewer' } : one);
      if (Array.isArray(json?.data?.chatSessions)) json.data.chatSessions = json.data.chatSessions.map(stamp);
      if (json?.data?.chatSession) json.data.chatSession = stamp(json.data.chatSession);
      return new Response(JSON.stringify(json), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    /*
     * Coming back to a running turn: the thread already holds the message the
     * agent read, and the replay says where in the turn it read it.
     */
    const reattach = window.sessionStorage.getItem('midturn-reattach');
    if (reattach !== null && address.includes('/graphql') && body.includes('chatMessages(')) {
      const answered = await real(input, init);
      const json = await answered.json();
      const line = (content) => ({ role: 'user', content, actor: null, takes: [], thinking: null, thinkingMillis: null, at: new Date().toISOString(), attachments: [] });
      if (Array.isArray(json?.data?.chatMessages)) json.data.chatMessages = [...json.data.chatMessages, line('Which colour, again?'), line(reattach)];
      return new Response(JSON.stringify(json), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (/\/api\/chats\/[^/]+\/follow/.test(address)) {
      if (reattach === null) {
        return new Response(frame('idle', {}), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }
      const replay = [
        frame('following', {}),
        frame('call', { at: 0, tool: 'midturn_before', arguments: '{}' }),
        frame('called', { at: 0, result: 'before', failed: false }),
        frame('personRead', { text: reattach }),
        frame('call', { at: 1, tool: 'midturn_after', arguments: '{}' }),
        frame('called', { at: 1, result: 'after', failed: false }),
      ].join('');
      // Left open: the turn is still running.
      return new Response(new ReadableStream({ start(controller) { controller.enqueue(encode.encode(replay)); } }), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }
    if (/\/api\/chats\/[^/]+\/stream/.test(address)) {
      return new Response(
        new ReadableStream({
          start(controller) {
            const send = (event, data) => controller.enqueue(encode.encode(frame(event, data)));
            window.setTimeout(() => send('call', { at: 0, tool: 'midturn_first', arguments: '{}' }), 100);
            window.setTimeout(() => send('called', { at: 0, result: 'first', failed: false }), 200);
            window.__midturn.read = (text) => send('personRead', { text });
            window.__midturn.call = (tool) => {
              send('call', { at: 5, tool, arguments: '{}' });
              send('called', { at: 5, result: tool, failed: false });
            };
            window.__midturn.release = () => {
              send('call', { at: 1, tool: 'midturn_second', arguments: '{}' });
              send('called', { at: 1, result: 'second', failed: false });
              send('chunk', { text: 'Blue it is.' });
              send('done', { millis: 1000 });
              controller.close();
            };
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      );
    }
    return real(input, init);
  };
});

await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
const composer = page.locator('#chat-composer');
await composer.waitFor({ state: 'visible', timeout: 20_000 });
await page.waitForTimeout(700);
await composer.click();
await page.keyboard.type('Which colour?');
await page.keyboard.press('Enter');
await page.getByText('midturn_first').first().waitFor({ timeout: 10_000 }).catch(() => {});

/* Mid-turn: Send is live, and what is written goes to the turn. */
const send = page.locator('form:has(#chat-composer) button[type="submit"]');
await composer.click();
await page.keyboard.type(SAID);
// The answer being written has no Copy under it yet - it showed under "Writing…" with nothing to copy.
{
  const lastAnswerCopies = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[class*="assistantRow"]')];
    const last = rows[rows.length - 1];
    return last === undefined ? -1 : last.querySelectorAll('[class*="rowActions"] button').length;
  });
  record(lastAnswerCopies === 0, `the answer being written has no Copy yet (${lastAnswerCopies} buttons)`);
}
record(!(await send.isDisabled()), `Send stays live while the agent works (it says "${(await send.textContent())?.trim()}")`);
await page.keyboard.press('Enter');
await page.waitForTimeout(400);

const posted = await page.evaluate(() => window.__midturn.posted);
record(posted.length === 1 && posted[0] === SAID, `what was written is posted to the running turn (${JSON.stringify(posted)})`);
record((await composer.inputValue().catch(() => '')) === '', 'and the composer is cleared');

const drawn = await page.locator('[data-person-in-turn]').filter({ hasText: SAID }).count();
record(drawn === 1, `it is drawn at once in the turn (${drawn})`);
const order = await page.evaluate((said) => {
  const all = [...document.querySelectorAll('[data-person-in-turn], [data-testid="call-line"]')];
  return all
    .filter((one) => (one.textContent ?? '').includes(said) || /midturn_first|midturn_second/.test(one.textContent ?? ''))
    .map((one) => (one.hasAttribute('data-person-in-turn') ? 'person' : /midturn_first/.test(one.textContent ?? '') ? 'first' : 'second'));
}, SAID);
record(order.join(',') === 'first,person', `after the call it came after (${order.join(',')})`);

/* Queued until the agent's next step takes it in, then Read: "Sent" for minutes read as ignored. */
const note = () => page.locator('[data-person-in-turn] [data-person-read]').first();
record((await note().getAttribute('data-person-read')) === 'false', `it says it is queued (${(await note().innerText().catch(() => '')).trim()})`);
/* A call made before the agent read it: the message belongs after that call, where it was read. */
await page.evaluate(() => window.__midturn.call?.('midturn_between'));
await page.waitForTimeout(200);
await page.evaluate((said) => window.__midturn.read?.(said), SAID);
await page.waitForTimeout(300);
record((await note().getAttribute('data-person-read')) === 'true', `and read once the agent has it (${(await note().innerText().catch(() => '')).trim()})`);
// And it can be copied like any message of the person's: once read it had no Copy at all.
{
  const inTurn = page.locator('[data-person-in-turn]').filter({ hasText: SAID }).first();
  await inTurn.hover();
  // Past its fade-in: the row's actions come up over 120ms.
  await page.waitForTimeout(300);
  const button = inTurn.locator('[data-person-in-turn-actions] button[aria-label="Copy this message"]');
  const shown = (await button.count()) === 1 && (await button.evaluate((one) => getComputedStyle(one.parentElement).opacity)) === '1';
  record(shown, 'a read message sent during the turn has Copy on hover');
}
const readOrder = await page.evaluate((said) => {
  const all = [...document.querySelectorAll('[data-person-in-turn], [data-testid="call-line"]')];
  return all
    .filter((one) => (one.textContent ?? '').includes(said) || /midturn_first|midturn_between/.test(one.textContent ?? ''))
    .map((one) => (one.hasAttribute('data-person-in-turn') ? 'person' : /midturn_first/.test(one.textContent ?? '') ? 'first' : 'between'));
}, SAID);
record(readOrder.join(',') === 'first,between,person', `once read, it is drawn where the agent read it, after the call made in between (${readOrder.join(',')})`);

await page.evaluate(() => window.__midturn.release?.());
/*
 * Taken the moment it is drawn. The stream is this file's and the server stored
 * none of it, so the thread read back as the turn ends rightly holds no such
 * answer, and a look any later finds it gone.
 */
const finished = await page.getByText('Blue it is.').first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
record(finished, 'and the turn still finishes');
// A call that has returned shows its status beside its time, both at the row's end - not halfway along the row.
// Polled: the answer can be drawn a moment before the calls are redrawn as returned.
let statusGaps = [];
for (let look = 0; look < 30 && statusGaps.length === 0; look += 1) {
  statusGaps = await page.locator('[data-testid="call-line"]').evaluateAll((lines) => lines.map((line) => {
    const when = line.querySelector('[data-call-when]');
    const state = when?.previousElementSibling;
    if (!when || !state || !state.hasAttribute('data-running')) return null;
    return Math.round(when.getBoundingClientRect().left - state.getBoundingClientRect().right);
  }).filter((gap) => gap !== null));
  if (statusGaps.length === 0) await page.waitForTimeout(100);
}
record(statusGaps.length > 0 && statusGaps.every((gap) => gap >= 0 && gap <= 24), `a returned call's status sits beside its time (${JSON.stringify(statusGaps)}px apart)`);

/*
 * Coming back to a running turn. The thread holds the read message already, and
 * it was drawn as a bubble above the whole turn; it belongs in the turn, between
 * the call before its reading and the one after.
 */
const AGAIN = 'Actually make it green.';
await page.evaluate((said) => window.sessionStorage.setItem('midturn-reattach', said), AGAIN);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.getByText('midturn_after').first().waitFor({ timeout: 15_000 }).catch(() => {});
await page.waitForTimeout(600);
const placed = await page.evaluate((said) => {
  const holding = [...document.querySelectorAll('*')].filter((one) => one.childElementCount === 0 && (one.textContent ?? '').trim() === said);
  const order = [...document.querySelectorAll('[data-person-in-turn], [data-testid="call-line"]')]
    .filter((one) => (one.textContent ?? '').includes(said) || /midturn_before|midturn_after/.test(one.textContent ?? ''))
    .map((one) => (one.hasAttribute('data-person-in-turn') ? 'person' : /midturn_before/.test(one.textContent ?? '') ? 'before' : 'after'));
  return { drawn: holding.length, inTurn: holding.filter((one) => one.closest('[data-person-in-turn]') !== null).length, order };
}, AGAIN);
record(placed.drawn === 1 && placed.inTurn === 1, `back on a running turn, the read message is drawn once, in the turn (${JSON.stringify(placed)})`);
record(placed.order.join(',') === 'before,person,after', `between the call before its reading and the one after (${placed.order.join(',')})`);
await page.evaluate(() => window.sessionStorage.removeItem('midturn-reattach'));

await finish(browser);
