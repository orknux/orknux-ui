/**
 * A turn waiting out a provider's rate limit says so, and one that failed on
 * it says so under the question - after a reload too.
 *
 * A rate limited turn was waited out in silence - fifteen seconds, then thirty,
 * up to two minutes, five times - and the chat showed nothing but the question
 * for those six minutes. When the last attempt failed it said so in a banner
 * that went with the next thing done, and a page opened later showed the
 * question with nothing under it at all, which reads as a chat still thinking.
 *
 * The stream is stubbed - no provider can be made to rate limit on cue - and
 * so are the chat's messages and its failure, which the stubbed stream never
 * reached the server to leave. Makes one chat of its own and deletes it.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, context, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const PREFIX = 'zz rate limit';
const QUESTION = 'Analyse the last ten sessions';
const WHY = 'Requests to the ChatCompletions_Create Operation have exceeded token rate limit of your current tier.';

const sweep = async () => {
  const { chatSessions } = await graphql(`query($w: ID!) { chatSessions(workspaceId: $w) { id title } }`, { w: WORKSPACE })
    .catch(() => ({ chatSessions: [] }));
  for (const old of chatSessions.filter((one) => (one.title ?? '').startsWith(PREFIX))) {
    await graphql(`mutation($id: ID!) { deleteChat(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
};

await context.addInitScript((why) => {
  const real = window.fetch.bind(window);
  const encode = new TextEncoder();
  const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  window.__limit = { step: null };
  window.fetch = async (input, init) => {
    const address = typeof input === 'string' ? input : input.url;
    if (/\/api\/chats\/[^/]+\/stream/.test(address)) {
      return new Response(
        new ReadableStream({
          start(controller) {
            const send = (event, data) => controller.enqueue(encode.encode(frame(event, data)));
            send('waiting', { why, seconds: 30, attempt: 2, of: 5 });
            window.__limit.step = (which) => {
              if (which === 'fail') {
                send('error', { reason: `Agent could not answer: ${why}` });
                controller.close();
              }
            };
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      );
    }
    if (/\/api\/chats\/[^/]+\/follow/.test(address)) {
      return new Response(encode.encode(frame('idle', {})), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return real(input, init);
  };
}, WHY);

try {
  const started = await graphql(`mutation($input: StartChatInput!) { startChat(input: $input) { id } }`, {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${Date.now()}` },
  });
  const id = started.startChat.id;
  let failed = false;
  await page.route('**/graphql', async (route) => {
    const query = route.request().postDataJSON()?.query ?? '';
    if (failed && query.includes('chatMessages')) {
      const at = new Date(Date.now() - 60_000).toISOString();
      return route.fulfill({
        json: { data: { chatMessages: [{ role: 'user', content: QUESTION, actor: null, takes: [], thinking: null, thinkingMillis: null, at, attachments: [], link: null, result: null }] } },
      });
    }
    if (query.includes('chatFailure')) {
      return route.fulfill({ json: { data: { chatFailure: failed ? { reason: `Agent could not answer: ${WHY}`, at: new Date().toISOString() } : null } } });
    }
    return route.continue();
  });

  await page.goto(`${BASE}/chat/${id}`, { waitUntil: 'domcontentloaded' });
  const composer = page.locator('#chat-composer');
  await composer.waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForTimeout(700);
  await composer.click();
  await page.keyboard.type(QUESTION);
  await page.keyboard.press('Enter');

  const waiting = page.locator('[data-chat-waiting]');
  await waiting.first().waitFor({ timeout: 10_000 }).catch(() => {});
  const said = ((await waiting.first().innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  record(/rate limiting this model\. Asking again in (29|30) s \(attempt 2 of 5\)/.test(said), `while the turn waits out a rate limit, the chat says so (${said || 'nothing'})`);
  record(said.includes(WHY), 'with the provider\'s own words');
  await page.waitForTimeout(2200);
  const later = ((await waiting.first().innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ');
  const counted = /Asking again in (\d+) s/.exec(later)?.[1];
  record(counted !== undefined && Number(counted) <= 28, `and counts down to the next attempt (${counted ?? 'no count'} s)`);

  failed = true;
  await page.evaluate(() => window.__limit.step?.('fail'));
  const line = page.locator('[data-chat-failure]');
  await line.first().waitFor({ timeout: 10_000 }).catch(() => {});
  const failure = ((await line.first().innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ');
  record(failure.includes('No answer: the turn failed.') && failure.includes(WHY), `once it fails, the question says why it has no answer (${failure || 'nothing'})`);
  record((await waiting.count()) === 0, 'and the waiting line is gone');
  const banners = await page.locator('[role="alert"]').allInnerTexts();
  record(banners.filter((one) => one.includes(WHY)).length === 1, `said once, not again in a banner (${banners.length} alerts)`);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await line.first().waitFor({ timeout: 15_000 }).catch(() => {});
  const after = ((await line.first().innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ');
  record(after.includes(WHY), `and a page opened later says it too (${after || 'nothing'})`);
} finally {
  await sweep();
}

await finish(browser);
