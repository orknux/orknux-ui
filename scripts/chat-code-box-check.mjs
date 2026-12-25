/**
 * Code in a message being written is a box, with no backticks to be seen; the message is still sent as Markdown.
 *
 * alice, issue #9: "a code block is a real box in the composer, with no ``` characters visible, and the backticks are
 * added only when the message is sent" - in a chat, in a channel (#1165) and in a channel's thread. Typed: the third
 * backtick opens the box. What is sent is read back from the server for the channel and its thread; a chat's request
 * is read as it leaves and stopped, so no model is asked.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const marker = `zzCodeBox${Date.now()}`;
const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 900 } });
let channel = null;
let shapedChat = null;
let shapedProvider = null;
let shapedModel = null;
let shapedAgent = null;

/** The box, against the message box under it. */
const drawn = (box) => page.evaluate((input) => {
  const code = document.querySelector('[data-testid="code-box"]')?.getBoundingClientRect();
  const field = document.querySelector(input).getBoundingClientRect();
  const form = document.querySelector(input).closest('[data-composer-box]').getBoundingClientRect();
  const words = document.querySelector('[data-testid="code-box-words"]')?.getBoundingClientRect();
  const face = getComputedStyle(document.querySelector('[data-testid="code-box-text"]')).fontFamily;
  return code ? { above: code.bottom <= field.top, oneLine: field.height <= 30, inside: [code, words ?? code, field].every((one) => one.left >= form.left && one.right <= form.right + 1 && one.top >= form.top && one.bottom <= form.bottom), wide: Math.round(code.width), mono: /mono/i.test(face) } : null;
}, box);

/** Types a message with code in it the way a person does, and says what the page showed. */
async function write(where, input) {
  const hint = () => page.locator(input).getAttribute('placeholder');
  record((await hint()) !== '', `${where}: an empty message says what to do ("${await hint()}")`);
  await page.locator(input).click();
  await page.keyboard.type(`look at ${marker}`);
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('```');
  const box = page.getByTestId('code-box');
  record((await box.count()) === 1, `${where}: the third backtick opens a code box`);
  record(!(await page.locator(input).inputValue()).includes('`') && !(await page.getByTestId('code-box-words').inputValue()).includes('`'), `${where}: and no backticks are left to look at`);
  // The message box is empty again, and the message is not: nothing invites somebody to start one (alice #1259).
  record((await hint()) === '', `${where}: and the hint does not come back under it ("${await hint()}")`);
  await page.keyboard.type('kotlin');
  await page.keyboard.press('Enter');
  record((await box.getByTestId('code-box-language').inputValue()) === 'kotlin' && (await box.getByTestId('code-box-text').inputValue()) === '', `${where}: a language typed first, as after a fence, names the code`);
  await page.keyboard.type('fun main() {');
  await page.keyboard.press('Enter');
  await page.keyboard.type('    println("hi")');
  await page.keyboard.press('Enter');
  await page.keyboard.type('}');
  const place = await drawn(input);
  record(place !== null && place.above && place.oneLine && place.inside && place.mono && place.wide > 200, `${where}: it is drawn in the message's own box, words, code and what follows, in the code face (${JSON.stringify(place)})`);
  await page.screenshot({ path: shot(`code-box-${where}.png`) });
  await page.keyboard.press('ArrowDown');
  record(await page.locator(input).evaluate((one) => document.activeElement === one), `${where}: down from its last line is back in the message`);
  await page.keyboard.type('what is wrong?');
  // As Slack has it (alice #1281): what follows starts at the block's own edge and is as wide, its buttons under it.
  const laid = await page.evaluate((field) => {
    const box = (one) => one.getBoundingClientRect();
    const line = document.querySelector(field);
    const form = line.closest('[data-composer-box]');
    const buttons = [...form.querySelectorAll(':scope > button, :scope > div > button')].filter((one) => box(one).width > 0 && one.closest('[data-code-boxes]') === null).map(box);
    const code = box(form.querySelector('[data-testid="code-box"]'));
    const text = form.querySelector('[data-testid="code-box-text"]');
    const send = buttons.reduce((far, one) => (one.right > far.right ? one : far));
    return { left: Math.round(box(line).left - code.left), right: Math.round(box(line).right - code.right), under: buttons.every((one) => one.top >= box(line).bottom), buttons: buttons.length,
      send: Math.round(send.right - code.right), heading: Math.round(box(text).top - code.top), close: getComputedStyle(form.querySelector('[data-testid="code-box-remove"]')).opacity };
  }, input);
  record(laid.left === 0 && Math.abs(laid.right) <= 1, `${where}: the words after the code start and end where it does (${JSON.stringify(laid)})`);
  record(laid.under && laid.buttons >= 2 && Math.abs(laid.send) <= 1, `${where}: the buttons are in a row under them, Send at the right edge`);
  record(laid.heading <= 2 && laid.close === '0', `${where}: the code has no heading over it, and no × until it is pointed at`);
  await box.hover();
  await page.waitForTimeout(200);
  record((await box.getByTestId('code-box-remove').evaluate((one) => getComputedStyle(one).opacity)) === '1', `${where}: pointed at, the × is there`);
  await page.screenshot({ path: shot(`code-box-${where}-after.png`) });
}
const SENT = `look at ${marker}\n\`\`\`kotlin\nfun main() {\n    println("hi")\n}\n\`\`\`\nwhat is wrong?`;

try {
  channel = (await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', { input: { workspaceId: WORKSPACE, title: marker, people: [] } })).createGroupChat.id;
  const held = async () => (await graphql('query ($id: ID!) { groupChatMessages(id: $id) { index content parentIndex } }', { id: channel })).groupChatMessages;
  const until = async (test) => { for (let n = 0; n < 40; n += 1) { if (await test()) return true; await page.waitForTimeout(250); } return false; };

  /* ---- a channel ---- */
  await page.goto(`${BASE}/chat/group/${channel}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="group-chat-input"]').waitFor({ timeout: 25_000 });
  await write('channel', '[data-testid="group-chat-input"]');
  await page.keyboard.press('Enter');
  await until(async () => (await held()).length === 1);
  record((await held())[0]?.content === SENT, `channel: sent as Markdown, fenced and with its language (${JSON.stringify((await held())[0]?.content)})`);
  record(await until(async () => (await page.getByTestId('code-box').count()) === 0), 'channel: and the box is gone from the composer');
  record((await page.locator('[data-testid="group-chat-input"]').getAttribute('placeholder')) !== '', 'channel: where the hint is back');
  record((await page.locator('[data-testid="group-chat-message"] pre').count()) === 1, 'channel: the message shows it as a code block');

  /* ---- its thread ---- */
  await page.locator('[data-testid="group-chat-message"]').first().hover();
  await page.locator('[data-testid="group-chat-thread-reply"]').last().click();
  await page.locator('[data-testid="group-chat-thread-input"]').waitFor({ timeout: 10_000 });
  await write('thread', '[data-testid="group-chat-thread-input"]');
  await page.locator('[data-testid="group-chat-thread-send"]').click();
  await until(async () => (await held()).length === 2);
  record((await held())[1]?.content === SENT && (await held())[1]?.parentIndex === 0, 'thread: sent the same way, in the thread');
  await page.locator('[data-testid="group-chat-thread-close"]').click();

  /* ---- keys ---- */
  const input = page.locator('[data-testid="group-chat-input"]');
  await input.click();
  await page.keyboard.type('```');
  record(await page.locator('[data-testid="group-chat-send"]').isDisabled(), 'keys: an empty box is nothing to send');
  await page.keyboard.press('Backspace');
  record((await page.getByTestId('code-box').count()) === 0 && (await input.evaluate((one) => document.activeElement === one)), 'keys: Backspace in an empty box takes it away');
  await page.keyboard.type('```');
  await page.keyboard.type('ls -la');
  await page.keyboard.press('Enter');
  await page.keyboard.type('```');
  record((await page.getByTestId('code-box-text').inputValue()) === 'ls -la' && (await input.evaluate((one) => document.activeElement === one)), 'keys: closing backticks typed by habit end the box and are not kept in it');
  await page.keyboard.press('Backspace');
  record(await page.getByTestId('code-box-text').evaluate((one) => document.activeElement === one), 'keys: Backspace at the start of the message goes back into it');
  await page.keyboard.press('Control+Enter');
  await until(async () => (await held()).length === 3);
  record((await held())[2]?.content === '```\nls -la\n```', `keys: Ctrl+Enter sends from inside it (${JSON.stringify((await held())[2]?.content)})`);
  await page.waitForTimeout(500);
  await input.click();
  await page.keyboard.type('use `ls` and ``x`` here');
  record((await page.getByTestId('code-box').count()) === 0, 'keys: backticks inside a line open nothing');
  await input.fill('');
  await page.setViewportSize({ width: 390, height: 844 });
  await input.click();
  await page.keyboard.type('```');
  await page.keyboard.type('x'.repeat(120));
  const phone = await page.evaluate(() => {
    const code = document.querySelector('[data-testid="code-box"]').getBoundingClientRect();
    return { left: Math.round(code.left), right: Math.round(code.right), page: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  record(phone.left >= 0 && phone.right <= 390 && phone.page <= 0, `phone: a long line scrolls inside the box, not the page (${JSON.stringify(phone)})`);
  await page.screenshot({ path: shot('code-box-phone.png') });
  await page.setViewportSize({ width: 1280, height: 900 });

  /* ---- a chat ---- */
  // Provision an isolated provider/model/agent/chat so the chat sections are self-contained even on a fresh
  // workspace and so the #110 shaped-message assertions can send real messages over GraphQL without asking a
  // real model (the endpoint refuses every connection, while the person's own words are still stored).
  const long = 'x'.repeat(400);
  const shaped = [
    { name: 'a message that is a fenced block from its first line, no prose before it', needle: 'alpha', text: '```\nalpha\n```' },
    { name: 'two fenced blocks back to back, nothing between them', needle: 'second', text: '```\nfirst\n```\n```\nsecond\n```' },
    { name: 'one long line in a fenced block', needle: 'SELECT', text: `\`\`\`sql\nSELECT ${long}\n\`\`\`` },
  ];
  shapedProvider = (await graphql(
    'mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }',
    { input: { workspaceId: WORKSPACE, name: `${marker} provider`, endpoint: 'http://127.0.0.1:1', type: 'OPENAI', secret: 'unused', checkEnabled: false } },
  )).createModelProvider.id;
  shapedModel = (await graphql(
    'mutation ($input: CreateModelInput!) { createModel(input: $input) { id } }',
    { input: { providerId: shapedProvider, name: `${marker} model`, modelId: 'no-model', kind: 'CHAT' } },
  )).createModel.id;
  shapedAgent = (await graphql(
    'mutation ($m: ID!) { createAgentForModel(modelId: $m) { id } }',
    { m: shapedModel },
  )).createAgentForModel.id;
  shapedChat = (await graphql(
    'mutation ($input: StartChatInput!) { startChat(input: $input) { id } }',
    { input: { workspaceId: WORKSPACE, title: `${marker} shaped`, agentId: shapedAgent } },
  )).startChat.id;
  for (const one of shaped) {
    await graphql('mutation ($id: ID!, $text: String!) { sendChatMessage(id: $id, text: $text) { __typename } }', { id: shapedChat, text: one.text }).catch(() => undefined);
  }

  let asked = null;
  // Held until the message has been looked at. Cut off at once, the page takes back what the server never had, and
  // whether the message was still there to see depended on how fast the machine was.
  let looked = () => undefined;
  const untilLooked = new Promise((resolve) => { looked = resolve; });
  await page.route('**/*', async (route) => {
    const body = route.request().method() === 'POST' ? (route.request().postData() ?? '') : '';
    if (!body.includes('what is wrong?') || body.includes('ompletion')) return route.continue();
    asked = body;
    await untilLooked;
    return route.abort();
  });
  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  await page.locator('#chat-composer').waitFor({ state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(800);
  await page.locator('#chat-composer').fill('');
  await write('chat', '#chat-composer');
  await page.keyboard.press('Enter');
  await until(async () => asked !== null);
  record(asked !== null && asked.includes(JSON.stringify(SENT).slice(1, -1)), `chat: sent as the same Markdown (${(asked ?? 'nothing sent').slice(0, 220)})`);
  record((await page.getByTestId('code-box').count()) === 0, 'chat: and the box is gone from the composer');

  /* What was sent, as the chat shows it: the code as a block, and no backticks nobody typed (alice #1292). */
  const bubble = page.locator('[class*="userBubble"]').filter({ hasText: marker }).last();
  await bubble.waitFor({ timeout: 10_000 }).catch(() => undefined);
  const shown = await bubble.innerText().catch(() => '');
  record((await bubble.locator('pre').count()) === 1 && !shown.includes('`') && shown.includes('println("hi")'), `chat: the sent message shows it as a code block (${JSON.stringify(shown)})`);
  await page.screenshot({ path: shot('code-box-chat-sent.png') });
  looked();

  /* And the ways it can be written: two blocks, words that look like Markdown, a fence never closed, a long line. */
  const written = [`# ${marker} not a heading`, '* nor a list', '```', 'foo', '```', '', 'hi', '```sql', long, '```', '``` never closed'].join('\n');
  const { chatSessions } = await graphql('query ($w: ID!) { chatSessions(workspaceId: $w) { id } }', { w: WORKSPACE });
  const writtenChatId = chatSessions.find((one) => one.id === shapedChat)?.id ?? chatSessions[0].id;
  let given = false;
  await page.unroute('**/*');
  await page.route('**/graphql', async (route) => {
    const answered = await route.fetch();
    const body = await answered.text();
    // The first thing a person said in the chat, put in other words on the way to the page; nothing is written.
    const held = JSON.parse(body);
    const walk = (one) => {
      if (Array.isArray(one)) return one.forEach(walk);
      if (one === null || typeof one !== 'object') return undefined;
      if (typeof one.content === 'string' && /^user$/i.test(String(one.role)) && !given) { one.content = written; given = true; return undefined; }
      return Object.values(one).forEach(walk);
    };
    given = false;
    walk(held.data);
    return route.fulfill({ response: answered, body: JSON.stringify(held) });
  });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${BASE}/chat/${writtenChatId}`, { waitUntil: 'domcontentloaded' });
    await bubble.waitFor({ timeout: 20_000 }).catch(() => undefined);
    const drawnAs = await bubble.evaluate((one) => ({
      blocks: one.querySelectorAll('pre').length, headings: one.querySelectorAll('h1, li').length, text: one.innerText,
      right: Math.round(one.getBoundingClientRect().right), left: Math.round(one.getBoundingClientRect().left), page: document.documentElement.scrollWidth - window.innerWidth,
    })).catch(() => null);
    record(drawnAs !== null && drawnAs.blocks === 2 && drawnAs.headings === 0 && drawnAs.text.includes(`# ${marker} not a heading\n* nor a list`) && drawnAs.text.includes('``` never closed'),
      `chat, ${width}: two blocks, and the words around them as they were typed (${JSON.stringify({ ...drawnAs, text: drawnAs?.text.replace(long, 'xxx') })})`);
    record(drawnAs !== null && drawnAs.left >= 0 && drawnAs.right <= width && drawnAs.page <= 0, `chat, ${width}: a long line scrolls inside its block`);
    await page.screenshot({ path: shot(`code-box-chat-said-${width}.png`) });
  }

  /* And the shapes #110 asks to see as they were really sent and drawn: a message that is a block
   * from its first line, two blocks back to back, and one long line that scrolls inside its block.
   * Each was sent for real over GraphQL into shapedChat above; let go of the route interception first,
   * so what is read back is what the server really held and what anybody sending the message sees.
   */
  await page.unroute('**/graphql');
  const stored = (await graphql('query ($id: ID!) { chatMessages(id: $id) { role content } }', { id: shapedChat })).chatMessages.filter((one) => /^user$/i.test(String(one.role)));
  record(shaped.every((one, at) => stored[at]?.content === one.text), `the three shaped messages are stored as sent (${JSON.stringify(stored.map((one) => one.content))})`);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${BASE}/chat/${shapedChat}`, { waitUntil: 'domcontentloaded' });
    // Each shape's own bubble, found by a word only it holds.
    const own = [];
    for (const one of shaped) {
      const mine = page.locator('[class*="userBubble"]').filter({ hasText: one.needle }).last();
      await mine.waitFor({ timeout: 20_000 }).catch(() => undefined);
      own.push(mine);
    }
    const read = (locator, fn) => locator.evaluate(fn).catch(() => null);
    const first = await read(own[0], (el) => {
      const said = el.querySelector('[data-said-code]');
      return { pre: el.querySelectorAll('pre').length, atTop: said !== null && said.parentElement.firstElementChild === said, text: el.innerText };
    });
    record(first !== null && first.pre === 1 && first.atTop && !first.text.includes('`') && first.text.includes('alpha'),
      `chat, ${width}: ${shaped[0].name} — one block, the first thing in the bubble, and no backticks (${JSON.stringify(first)})`);
    const pair = await read(own[1], (el) => {
      const blocks = [...el.querySelectorAll('[data-said-code]')];
      return { pre: el.querySelectorAll('pre').length, two: blocks.length === 2, beside: blocks.length === 2 && blocks[0].nextElementSibling === blocks[1], text: el.innerText };
    });
    record(pair !== null && pair.pre === 2 && pair.two && pair.beside && pair.text.includes('first') && pair.text.includes('second') && !pair.text.includes('`'),
      `chat, ${width}: ${shaped[1].name} — two blocks, one under the other, no prose and no fences between (${JSON.stringify(pair)})`);
    const line = await read(own[2], (el) => {
      const pre = el.querySelector('pre');
      const box = pre.getBoundingClientRect();
      const bubbleBox = el.getBoundingClientRect();
      return { scroll: pre.scrollWidth, client: pre.clientWidth, over: getComputedStyle(pre).overflowX,
        preLeft: Math.round(box.left), preRight: Math.round(box.right),
        left: Math.round(bubbleBox.left), right: Math.round(bubbleBox.right),
        page: document.documentElement.scrollWidth - window.innerWidth };
    });
    record(line !== null && line.scroll > line.client && ['auto', 'scroll'].includes(line.over) && line.preLeft >= line.left - 1 && line.preRight <= line.right + 1 && line.left >= 0 && line.right <= width && line.page <= 0,
      `chat, ${width}: ${shaped[2].name} — the block scrolls sideways under the bar and nothing runs past the bubble or the page (${JSON.stringify(line)})`);
    await page.screenshot({ path: shot(`code-box-chat-shaped-${width}.png`) });
  }
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  if (channel !== null) await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: channel }).catch(() => undefined);
  if (shapedChat !== null) await graphql('mutation ($id: ID!) { deleteChat(id: $id) }', { id: shapedChat }).catch(() => undefined);
  if (shapedAgent !== null) await graphql('mutation ($id: ID!) { deleteAgent(id: $id) }', { id: shapedAgent }).catch(() => undefined);
  if (shapedModel !== null) await graphql('mutation ($id: ID!) { removeModel(id: $id) }', { id: shapedModel }).catch(() => undefined);
  if (shapedProvider !== null) await graphql('mutation ($id: ID!) { removeModelProvider(id: $id) }', { id: shapedProvider }).catch(() => undefined);
  await finish(browser);
}
