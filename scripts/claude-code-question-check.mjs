/**
 * A question My Claude Code puts to the person with the plugin's `ask` tool.
 *
 * It is drawn as the card an agent's ask_person question is - the same
 * component, a button per option with its line, a box for the person's own
 * words, Dismiss - not as "a) b) c)" in a reply. It arrives mid-turn as a
 * `requested` frame (with the chat's new session in a `session` frame before
 * it) and shows without a reload; the turn then ends with nothing said. A
 * click sends that option once, and the card is drawn answered with no buttons
 * left, so it cannot be answered twice. A question whose answer is refused
 * because Claude Code is not connected stays open and says so.
 *
 * A card drawn on its own is My Claude Code's line - its avatar and name above
 * it - since no reply came before it. Answered, it stays drawn, answered: the
 * turn it was asked in ended saying nothing, and the card used to be placed
 * inside that empty turn, which draws nothing, so a click made it vanish. And
 * the answer is a turn: the server wakes one that waits for Claude Code's
 * reply, which the page follows - "Waiting for My Claude Code…", then the
 * reply. A reply and a second question that arrive with no turn waiting are
 * drawn as they come, the page's next wait starting after the woken turn it
 * followed (`after`), and all of it is there after a reload.
 *
 * Everything is stubbed in the page: the chat list says the open chat is
 * answered by My Claude Code and connected, the stream is this file's, and the
 * questions and the answer never leave the browser. Nothing here reaches
 * anybody's real Claude Code.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, context, page } = await open({ viewport: { width: 1440, height: 1000 } });

const ASKED = 'Set up the service.';
const QUESTION = 'Which database should the service use?';
const NOT_CONNECTED = "Your Claude Code isn't connected, so this was not sent.";
const SESSION = '987654321';

await context.addInitScript(
  ({ QUESTION, NOT_CONNECTED, SESSION }) => {
    const real = window.fetch.bind(window);
    const encode = new TextEncoder();
    const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const kept = JSON.parse(sessionStorage.getItem('cq') ?? 'null');
    const card = (id, chosen = null, outcome = null, createdAt = new Date().toISOString(), question = QUESTION) => ({
      id,
      kind: 'claude.question',
      askedBy: 'Claude Code',
      question,
      options: [
        { id: '1', label: 'Postgres', style: null, description: 'What production runs' },
        { id: '2', label: 'SQLite', style: null, description: 'One file, nothing to run' },
      ],
      items: [],
      chosen,
      chosenBy: chosen === null ? null : 'alice',
      chosenAt: chosen === null ? null : new Date().toISOString(),
      outcome,
      createdAt,
      multiple: false,
      allowsText: true,
      text: null,
      dismissible: true,
      connectionOffer: null,
    });
    window.__cq = { requests: kept?.requests ?? [], thread: kept?.thread ?? [], answers: [], refuse: false, send: null, close: null, asked: [], card, follows: [] };
    window.fetch = async (input, init) => {
      const address = typeof input === 'string' ? input : input.url;
      const body = typeof init?.body === 'string' ? init.body : '';
      if (address.includes('/graphql') && body.includes('claudeCodeChat {')) {
        return json({ data: { claudeCodeChat: { available: true, reason: null, connected: true, files: true } } });
      }
      if (address.includes('/graphql') && body.includes('sessionRequests(')) {
        window.__cq.asked.push(JSON.parse(body).variables?.sessionId ?? null);
        return json({ data: { sessionRequests: window.__cq.requests } });
      }
      if (address.includes('/graphql') && body.includes('mutation AnswerRequest')) {
        const variables = JSON.parse(body).variables ?? {};
        window.__cq.answers.push(variables);
        if (window.__cq.refuse) {
          return json({ data: null, errors: [{ message: NOT_CONNECTED, extensions: { code: 'ChatClaudeCodeNotConnected', classification: 'BAD_REQUEST' } }] });
        }
        // Answered, it is still the question asked when it was: the time it was asked does not move.
        const before = window.__cq.requests.find((one) => one.id === variables.id);
        const answered = card(variables.id, variables.option, variables.option === '2' ? 'SQLite' : 'Postgres', before?.createdAt);
        window.__cq.requests = window.__cq.requests.map((one) => (one.id === variables.id ? answered : one));
        return json({ data: { answerRequest: answered } });
      }
      if (address.includes('/graphql') && (body.includes('chatSessions(') || body.includes('chatSession('))) {
        const answered = await real(input, init);
        const held = await answered.json();
        // No session yet: My Claude Code's first question is what opens one, and the page learns it from the stream.
        const stamp = (one) => (one && typeof one === 'object' && 'agentId' in one ? { ...one, agentId: null, agentName: null, answeredBy: 'CLAUDE_CODE', llmSessionId: window.__cq.requests.length > 0 ? SESSION : null } : one);
        if (Array.isArray(held?.data?.chatSessions)) held.data.chatSessions = held.data.chatSessions.map(stamp);
        if (held?.data?.chatSession) held.data.chatSession = stamp(held.data.chatSession);
        return json(held);
      }
      // The thread as the server holds it: what a read-back and a reload draw.
      if (address.includes('/graphql') && body.includes('chatMessages(')) {
        return json({ data: { chatMessages: window.__cq.thread } });
      }
      // A page waiting for a turn the server starts by itself is held here, for the check to wake.
      if (/\/api\/chats\/[^/]+\/follow/.test(address) && address.includes('wait=true')) {
        const held = { url: address, send: null, close: null };
        window.__cq.follows.push(held);
        return new Response(
          new ReadableStream({
            start(controller) {
              held.send = (event, data) => controller.enqueue(encode.encode(frame(event, data)));
              held.close = () => controller.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      if (/\/api\/chats\/[^/]+\/follow/.test(address)) {
        return new Response(frame('idle', {}), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }
      if (/\/api\/chats\/[^/]+\/interrupt/.test(address)) return new Response(null, { status: 204 });
      if (/\/api\/chats\/[^/]+\/stream/.test(address)) {
        return new Response(
          new ReadableStream({
            start(controller) {
              window.__cq.send = (event, data) => controller.enqueue(encode.encode(frame(event, data)));
              window.__cq.close = () => controller.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      return real(input, init);
    };
  },
  { QUESTION, NOT_CONNECTED, SESSION },
);

const say = (event, data) => page.evaluate(([event, data]) => window.__cq.send?.(event, data), [event, data]);

await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
const composer = page.locator('#chat-composer');
await composer.waitFor({ state: 'visible', timeout: 20_000 });
await page.waitForTimeout(700);
await composer.click();
await page.keyboard.type(ASKED);
await page.evaluate(() => {
  window.__cq.askedAt = new Date().toISOString();
});
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__cq.send !== null, null, { timeout: 10_000 }).catch(() => {});

/* Claude Code asks: the plugin posted it, the server says so in the turn. Drawn at once, no reload. */
await page.evaluate(() => {
  window.__cq.requests = [window.__cq.card('501')];
});
await say('session', { id: SESSION });
await say('requested', {});
const question = page.locator('[data-interaction="501"]');
await question.waitFor({ timeout: 5_000 }).catch(() => {});
record((await question.count()) === 1, 'a question from My Claude Code is drawn in the chat as it is asked, without a reload');
record((await page.evaluate(() => window.__cq.asked)).includes(SESSION), "read from the chat's new session, which the stream named");
record((await question.getAttribute('data-interaction-kind').catch(() => null)) === 'claude.question', 'as the question card an agent asks with');
record((await question.getAttribute('data-interaction-open').catch(() => null)) === 'true', 'open, waiting for the person');
record((await question.locator('[data-interaction-option]').count()) === 2, 'a button per option');
record((await question.innerText().catch(() => '')).includes('One file, nothing to run'), "each with its line on what it means");
record((await question.locator('[data-interaction-text]').count()) === 1, 'and a box for the person\'s own words');
record((await question.locator('[data-interaction-dismiss]').count()) === 1, 'and Dismiss');
// Dismiss is not drawn as an answer: no box, the muted colour, and set apart at the row's end.
const apart = await question.evaluate((card) => {
  const dismiss = card.querySelector('[data-interaction-dismiss]');
  const option = card.querySelector('[data-interaction-option]');
  if (!dismiss || !option) return null;
  const d = getComputedStyle(dismiss);
  const o = getComputedStyle(option);
  return {
    borderless: d.borderTopStyle === 'none' || parseFloat(d.borderTopWidth) === 0,
    plain: d.backgroundColor === 'rgba(0, 0, 0, 0)' || d.backgroundColor === 'transparent',
    differs: d.color !== o.color,
  };
});
record(apart !== null && apart.borderless && apart.plain && apart.differs, `and Dismiss is told from the answers - no box, another colour (${JSON.stringify(apart)})`);

/* The turn ends on the card, with nothing said. */
await say('chunk', { text: '' });
await say('answered', {});
await say('done', { millis: 900 });
await page.evaluate(() => window.__cq.close?.());
await page.waitForTimeout(600);
record((await page.locator('[data-interaction="501"][data-interaction-open="true"]').count()) === 1, 'the card stays, open, once the turn has ended on it');

/* Nothing of My Claude Code's comes before the card: it is drawn as its line, avatar and name above it. */
const header = page.locator('[data-request-line="501"] [data-request-header]');
record((await header.innerText().catch(() => '')) === 'My Claude Code', 'a card drawn on its own carries My Claude Code\'s name');
record((await page.locator('[data-request-line="501"] [data-agent-avatar="claude"]').count()) === 1, "and Claude's avatar");
const headerBox = await header.boundingBox().catch(() => null);
const questionBox = await question.boundingBox().catch(() => null);
record(headerBox !== null && questionBox !== null && headerBox.y + headerBox.height <= questionBox.y + 1, 'above the card');
record((await page.locator('[data-turn-header]').count()) === 1, 'and once: the empty turn the card ended draws no header of its own');

/* Refused - Claude Code is not connected: the card stays open and says why. */
await page.evaluate(() => {
  window.__cq.refuse = true;
});
await question.locator('[data-interaction-option="2"]').click();
await question.locator('[role="alert"]').waitFor({ timeout: 5_000 }).catch(() => {});
record((await question.locator('[role="alert"]').count()) === 1, 'an answer Claude Code is not connected to take is refused in words on the card');
record((await question.getAttribute('data-interaction-open').catch(() => null)) === 'true', 'and the question stays open to answer again');
await page.evaluate(() => {
  window.__cq.refuse = false;
});

/* Answered: once, and then drawn answered, with nothing left to press. */
await question.locator('[data-interaction-option="2"]').click();
await page.locator('[data-interaction="501"][data-interaction-open="false"]').waitFor({ timeout: 5_000 }).catch(() => {});
const answers = await page.evaluate(() => window.__cq.answers);
record(answers.length === 2 && answers[1].id === '501' && answers[1].option === '2', `the click sends that option (${JSON.stringify(answers)})`);
const answered = page.locator('[data-interaction="501"]');
record((await answered.count()) === 1, 'the card answered is still drawn - it does not vanish into the turn that ended on it');
record((await answered.getAttribute('data-interaction-open').catch(() => null)) === 'false', 'and the card is drawn answered');
record((await answered.locator('[data-interaction-outcome]').innerText().catch(() => '')).includes('SQLite'), 'saying what was chosen');
record((await answered.locator('button').count()) === 0, 'with no button left, so it cannot be answered twice');
record(
  (await page.locator('[data-request-line="501"] [data-request-header]').innerText().catch(() => '')) === 'My Claude Code',
  'and still under My Claude Code\'s name',
);

/* The answer went to Claude Code as a turn the server woke: the page follows it and waits for the reply. */
const waking = async (index) => {
  await page.waitForFunction((at) => window.__cq.follows[at]?.send != null, index, { timeout: 10_000 }).catch(() => {});
  return {
    say: (event, data) => page.evaluate(([at, event, data]) => window.__cq.follows[at].send(event, data), [index, event, data]),
    close: () => page.evaluate((at) => window.__cq.follows[at].close(), index),
    url: () => page.evaluate((at) => window.__cq.follows[at]?.url ?? '', index),
  };
};
const followed = (await page.evaluate(() => window.__cq.follows.length)) - 1;
const answerTurn = await waking(Math.max(followed, 0));
await answerTurn.say('following', { woken: 7 });
const waiting = page.locator('[data-waiting]');
await waiting.waitFor({ timeout: 5_000 }).catch(() => {});
record((await waiting.innerText().catch(() => '')).includes('Waiting for My Claude Code'), 'after the answer, the chat waits for My Claude Code as after a message sent');
const cardBox = await answered.boundingBox().catch(() => null);
const waitingBox = await waiting.boundingBox().catch(() => null);
record(cardBox !== null && waitingBox !== null && cardBox.y + cardBox.height <= waitingBox.y + 1, 'the answered card stays drawn above the turn waiting for the reply');

const REPLY = 'Right, SQLite. Question two is on its way.';
const said = new Date().toISOString();
await page.evaluate(([ASKED, REPLY, said]) => {
  window.__cq.thread = [
    { role: 'user', content: ASKED, actor: null, takes: [], thinking: null, thinkingMillis: null, at: window.__cq.askedAt, attachments: [], link: null, result: null },
    { role: 'assistant', content: REPLY, actor: null, takes: [], thinking: null, thinkingMillis: null, at: said, attachments: [], link: null, result: null },
  ];
}, [ASKED, REPLY, said]);
await answerTurn.say('chunk', { text: REPLY });
await answerTurn.say('answered', {});
await answerTurn.say('done', { millis: 1200 });
await answerTurn.close();
const reply = page.getByText(REPLY);
await reply.first().waitFor({ timeout: 5_000 }).catch(() => {});
record((await reply.count()) === 1, "Claude Code's reply to the answer lands in the thread, once");
record((await waiting.count()) === 0, 'and the waiting line goes');
record((await page.locator('[data-interaction="501"]').count()) === 1, 'the answered card still drawn with it');

/* A reply and then a second question, each arriving with no turn waiting: drawn as they come. */
const nextWait = await waking(Math.max(followed, 0) + 1);
record((await nextWait.url()).includes('after=7'), `the next wait starts after the woken turn just followed (${await nextWait.url()})`);
const LATER = 'Take your time with it.';
await page.evaluate((LATER) => {
  window.__cq.thread = [
    ...window.__cq.thread,
    { role: 'assistant', content: LATER, actor: null, takes: [], thinking: null, thinkingMillis: null, at: new Date().toISOString(), attachments: [], link: null, result: null },
  ];
}, LATER);
await nextWait.say('following', { woken: 8 });
await nextWait.say('chunk', { text: LATER });
await nextWait.say('answered', {});
await nextWait.close();
await page.getByText(LATER).first().waitFor({ timeout: 5_000 }).catch(() => {});
record((await page.getByText(LATER).count()) === 1, 'a reply arriving with no turn waiting is drawn without a reload, once');

const thirdWait = await waking(Math.max(followed, 0) + 2);
record((await thirdWait.url()).includes('after=8'), 'and the wait after it starts after that one');
await page.waitForTimeout(50);
await page.evaluate(() => {
  window.__cq.requests = [...window.__cq.requests, window.__cq.card('502', null, null, new Date().toISOString(), 'Question two: which cache?')];
});
await thirdWait.say('following', { woken: 9 });
await thirdWait.say('session', { id: SESSION });
await thirdWait.say('requested', {});
await thirdWait.say('answered', {});
await thirdWait.close();
const second = page.locator('[data-interaction="502"][data-interaction-open="true"]');
await second.waitFor({ timeout: 5_000 }).catch(() => {});
record((await second.count()) === 1, 'a second question asked with no turn waiting is drawn without a reload');
record((await page.locator('[data-request-line="502"] [data-request-header]').count()) === 0, "with no second header under My Claude Code's own reply");
record((await page.locator('[data-interaction="501"]').count()) === 1 && (await page.getByText(REPLY).count()) === 1, 'the first question and its reply still drawn');

/* And all of it is there after a reload. */
await page.evaluate(() => sessionStorage.setItem('cq', JSON.stringify({ requests: window.__cq.requests, thread: window.__cq.thread })));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.locator('[data-interaction="502"]').waitFor({ timeout: 15_000 }).catch(() => {});
record((await page.getByText(REPLY).count()) === 1 && (await page.getByText(LATER).count()) === 1, 'after a reload: both replies');
record((await page.locator('[data-interaction="501"][data-interaction-open="false"]').count()) === 1, 'the first question, answered');
record((await page.locator('[data-interaction="502"][data-interaction-open="true"]').count()) === 1, 'and the second, open');
await page.evaluate(() => sessionStorage.removeItem('cq'));

await finish(browser);
