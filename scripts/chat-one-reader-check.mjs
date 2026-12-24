/**
 * One running turn is drawn by one reader, so nothing in it stands there twice.
 *
 * A send that finds a turn running joins it: its stream is that turn from its
 * first frame. The page may be reading the same turn already, and then both
 * drew - a message the agent read, and every call after it, twice, until a
 * reload. The history held each once. Two ways into it:
 *
 *   voice    the page follows an answer being written (a chat opened, or come
 *            back to, mid-turn), voice mode is opened over it, and something is
 *            said. The panel sends it as a turn of its own, which joins.
 *   race     a turn the server started - a reminder, a watcher - begins just as
 *            something is sent: the send joins it and the page's wait for such
 *            turns picks it up too.
 *
 * The turn is this check's own: one list of frames, replayed from the first to
 * whoever asks, then live to all of them, as the server does it - and a reader
 * that is let go of stops hearing, as a closed request does. The chat, the voice
 * models and every GraphQL call are real.
 */
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BASE, WORKSPACE, open, record, drawn, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzOneReader';
const SAID = 'I mean the Orknux channel.';

/** A microphone nobody speaks at: what is said here is typed into the panel's turn, which takes the same road. */
function quietMicrophone(path) {
  const rate = 48_000;
  const body = Buffer.alloc(rate * 2 * 60);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + body.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(body.length, 40);
  writeFileSync(path, Buffer.concat([header, body]));
  return path;
}

const { browser, context, page, graphql } = await open({
  launch: {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${quietMicrophone(join(tmpdir(), 'orknux-one-reader.wav'))}`,
      '--autoplay-policy=no-user-gesture-required',
    ],
  },
  context: { permissions: ['microphone'] },
  viewport: { width: 1440, height: 1000 },
});

await context.addInitScript(() => {
  const real = window.fetch.bind(window);
  const encode = new TextEncoder();
  const racing = window.sessionStorage.getItem('one-reader-race') !== null;
  const text = (event, data) => encode.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const held = [['turn', { id: 'turn-1' }]];
  const readers = new Set();
  const state = { sent: [], reading: () => readers.size, wake: null, join: null };
  window.__one = state;
  state.post = (event, data) => {
    held.push([event, data]);
    readers.forEach((one) => one.enqueue(text(event, data)));
  };
  state.end = () => {
    state.post('chunk', { text: 'Posted.' });
    state.post('done', { millis: 1000 });
    readers.forEach((one) => one.close());
    readers.clear();
  };
  /** The turn from its first frame and then live; let go of with the request. */
  const reading = (signal, first) => {
    let mine;
    const body = new ReadableStream({
      start(controller) {
        mine = controller;
        if (first !== undefined) controller.enqueue(text('following', first));
        held.forEach(([event, data]) => controller.enqueue(text(event, data)));
        readers.add(controller);
      },
      cancel() {
        readers.delete(mine);
      },
    });
    signal?.addEventListener('abort', () => {
      if (readers.delete(mine)) mine.error(new DOMException('Stopped', 'AbortError'));
    });
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };
  const whenAborted = (signal) =>
    new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError'))));

  if (!racing) {
    held.push(['call', { at: 0, tool: 'reader_before', arguments: '{}' }], ['called', { at: 0, result: 'before', failed: false }]);
  }
  let waited = 0;
  window.fetch = async (input, init) => {
    const address = typeof input === 'string' ? input : input.url;
    const signal = init?.signal;
    if (/\/api\/chats\/[^/]+\/follow/.test(address)) {
      if (address.includes('wait=true')) {
        waited += 1;
        if (!racing || waited > 1) return whenAborted(signal);
        await Promise.race([new Promise((ready) => (state.wake = ready)), whenAborted(signal)]);
        return reading(signal, { turn: 'turn-1', woken: 1 });
      }
      if (racing) return new Response(text('idle', {}), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      return reading(signal, { turn: 'turn-1' });
    }
    if (/\/api\/chats\/[^/]+\/stream/.test(address)) {
      state.sent.push(JSON.parse(String(init?.body ?? '{}')).text ?? '');
      // Racing, the turn is woken while the send is on its way: the wait hears of it first, and the send then joins.
      if (racing) await new Promise((ready) => (state.join = ready));
      return reading(signal);
    }
    if (/\/api\/workspaces\/[^/]+\/speech/.test(address)) return new Response(new Uint8Array(), { status: 503 });
    return real(input, init);
  };
});

/* ----------------------------------------------------------- the fixture */

let ears = null;
let mouth = null;
let chat = null;
const { workspace: was } = await graphql(`query($id: ID!) { workspace(id: $id) { transcriptionModelId speechModelId } }`, { id: WORKSPACE });
const hearWith = (m) => graphql(`mutation($w: ID!, $m: ID) { setWorkspaceTranscriptionModel(workspaceId: $w, modelId: $m) { id } }`, { w: WORKSPACE, m });
const speakWith = (m) => graphql(`mutation($w: ID!, $m: ID) { setWorkspaceSpeechModel(workspaceId: $w, modelId: $m) { id } }`, { w: WORKSPACE, m });
async function sweep() {
  await hearWith(was.transcriptionModelId).catch(() => undefined);
  await speakWith(was.speechModelId).catch(() => undefined);
  for (const id of [ears, mouth]) {
    if (id !== null) await graphql(`mutation($id: ID!) { removeModel(id: $id) }`, { id }).catch(() => undefined);
  }
  if (chat !== null) await graphql(`mutation($id: ID!) { deleteChat(id: $id) }`, { id: chat }).catch(() => undefined);
}

const { modelProviders } = await graphql(`query($w: ID!) { modelProviders(workspaceId: $w) { id } }`, { w: WORKSPACE });
if (modelProviders.length === 0) {
  record(false, 'this workspace has no model provider, so voice mode cannot be offered at all');
  await finish(browser);
}
const make = async (kind) =>
  (await graphql(`mutation($input: CreateModelInput!) { createModel(input: $input) { id } }`, {
    input: { providerId: modelProviders[0].id, name: `${PREFIX} ${kind} ${Date.now()}`, modelId: `${PREFIX}-${kind.toLowerCase()}`, kind },
  })).createModel.id;
ears = await make('TRANSCRIPTION');
mouth = await make('SPEECH');
await hearWith(ears);
await speakWith(mouth);
chat = (await graphql(`mutation($input: StartChatInput!) { startChat(input: $input) { id } }`, {
  input: { workspaceId: WORKSPACE, title: `${PREFIX} ${Date.now()}` },
})).startChat.id;

/** How often each thing of the turn is on the screen. */
const count = () =>
  page.evaluate((said) => {
    const calls = [...document.querySelectorAll('[data-testid="call-line"]')].map((one) => one.textContent ?? '');
    return {
      before: calls.filter((one) => one.includes('reader_before')).length,
      after: calls.filter((one) => one.includes('reader_after')).length,
      person: [...document.querySelectorAll('[data-person-in-turn]')].filter((one) => (one.textContent ?? '').includes(said)).length,
      // Every place in the conversation it is written out; the voice panel says what it was told as well, and may.
      everywhere: [...document.querySelectorAll('main *, body *')].filter(
        (one, at, all) => all.indexOf(one) === at && one.children.length === 0 && (one.textContent ?? '').trim() === said &&
          one.closest('aside') === null && one.tagName !== 'TEXTAREA',
      ).length,
      answers: document.body.innerText.split('Posted.').length - 1,
      reading: window.__one.reading(),
      sent: window.__one.sent,
    };
  }, SAID);

/** The agent reads what was said, and makes a call: what stood there twice. */
async function goOn() {
  await page.evaluate((said) => {
    window.__one.post('personRead', { text: said });
    window.__one.post('call', { at: 1, tool: 'reader_after', arguments: '{}' });
    window.__one.post('called', { at: 1, result: 'after', failed: false });
  }, SAID);
  await page.getByText('reader_after').first().waitFor({ timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(400);
}

try {
  /* ---- voice mode, opened over an answer being followed ---- */

  await page.goto(`${BASE}/chat/${chat}`, { waitUntil: 'domcontentloaded' });
  await drawn(page, 'the chat');
  await page.getByText('reader_before').first().waitFor({ timeout: 20_000 }).catch(() => {});
  const opened = await count();
  record(opened.before === 1 && opened.reading === 1, `a chat opened mid-turn draws the turn once (${JSON.stringify(opened)})`);

  await page.click('button[aria-label="Enter voice mode"]');
  await page.waitForSelector('aside[aria-label="Voice mode"]', { timeout: 15_000 });
  await page.fill('#chat-composer', SAID);
  await page.locator('form:has(#chat-composer)').evaluate((form) => form.requestSubmit());
  await page.waitForFunction(() => window.__one.sent.length === 1, null, { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(400);
  const joined = await count();
  record(joined.sent.length === 1, `what is said over it goes out once (${JSON.stringify(joined.sent)})`);
  record(joined.reading === 1, `and one reader is left on the turn (${joined.reading})`);
  record(joined.before === 1, `the turn so far is drawn once (${joined.before})`);

  await goOn();
  const read = await count();
  await page.screenshot({ path: shot('chat-one-reader.png') });
  record(read.person === 1 && read.everywhere === 1, `the message the agent read is there once (${read.person} in the turn, ${read.everywhere} on the page)`);
  record(read.after === 1, `and so is the call it made next (${read.after})`);

  /* ---- a turn the server starts as something is sent ---- */

  await page.evaluate(() => window.sessionStorage.setItem('one-reader-race', '1'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#chat-composer').waitFor({ timeout: 20_000 });
  await page.waitForFunction(() => window.__one.wake !== null, null, { timeout: 15_000 });
  await page.fill('#chat-composer', SAID);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__one.join !== null, null, { timeout: 10_000 });
  await page.evaluate(() => window.__one.wake());
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__one.join());
  await page.waitForTimeout(400);
  await goOn();
  const raced = await count();
  record(raced.reading === 1, `racing a turn the server started, one reader is left on it (${raced.reading})`);
  record(raced.person === 1 && raced.everywhere === 1, `the message is there once (${raced.person} in the turn, ${raced.everywhere} on the page)`);
  record(raced.after === 1, `and the call once (${raced.after})`);
} finally {
  await sweep();
}

await finish(browser);
