/**
 * The microphone in a message box writes what was said into the box, and sends nothing (#92): in a chat, in a
 * channel and in a channel's thread. It adds to what is there, says why where nothing came of it, closes the
 * microphone when stopped and when the conversation is left, and is not drawn without a transcription model.
 *
 * The microphone is a tone made in the page and the transcription is answered here, so no model is asked and no
 * sound card is needed; the recording, its conversion to WAV and the upload are the page's own.
 * Makes one chat and two channels and deletes them.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const stamp = Date.now();
let hears = true;
let answer = { status: 200, body: { text: 'hello from the microphone' } };
const uploads = [];

await page.addInitScript(() => {
  window.__tracks = [];
  const media = {
    getUserMedia: async () => {
      const context = new AudioContext();
      const tone = context.createOscillator();
      const out = context.createMediaStreamDestination();
      tone.connect(out);
      tone.start();
      window.__tracks.push(...out.stream.getTracks());
      return out.stream;
    },
  };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, get: () => media });
});
await page.route('**/api/workspaces/*/transcription', async (route) => {
  uploads.push((route.request().postDataBuffer() ?? Buffer.alloc(0)).includes('RIFF'));
  await route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify(answer.body) });
});
// The workspace's own answer, with a transcription model said to be set or not.
await page.route('**/graphql', async (route) => {
  if (!(route.request().postData() ?? '').includes('transcriptionModelId')) return route.fallback();
  const got = await route.fetch();
  const said = await got.json();
  if (said.data?.workspace) said.data.workspace.transcriptionModelId = hears ? '1' : null;
  return route.fulfill({ response: got, json: said });
});

const open_ = () => page.evaluate(() => window.__tracks.filter((one) => one.readyState === 'live').length);
const button = (id) => page.getByTestId(id);

/** Presses, speaks for a moment, presses again; the box's words once they are there. */
async function dictate(id, box, wanted) {
  await button(id).click();
  await page.waitForFunction((at) => document.querySelector(`[data-testid="${at}"]`)?.getAttribute('aria-pressed') === 'true', id, { timeout: 5_000 });
  const live = await open_();
  await page.waitForTimeout(500);
  await button(id).click();
  await page.waitForFunction(([at, want]) => document.querySelector(at)?.value === want, [box, wanted], { timeout: 10_000 }).catch(() => undefined);
  return { live, after: await open_(), words: await page.locator(box).inputValue() };
}

let chat = null;
const channels = [];
try {
  chat = (await graphql('mutation ($input: StartChatInput!) { startChat(input: $input) { id } }', { input: { workspaceId: WORKSPACE, title: `zz dictation ${stamp}` } })).startChat.id;
  for (const n of [1, 2]) {
    channels.push((await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', { input: { workspaceId: WORKSPACE, title: `zz-dictation-${stamp}-${n}`, people: [], agents: [] } })).createGroupChat.id);
  }
  const root = (await graphql('mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }', { id: channels[0], text: 'What do we ship?' })).sendGroupChatMessage.index;
  const said = async () => (await graphql('query ($id: ID!) { groupChatMessages(id: $id) { index } }', { id: channels[0] })).groupChatMessages.length;

  /* ------------------------------------------------ a one-to-one chat */
  await page.goto(`${BASE}/chat/${chat}`, { waitUntil: 'domcontentloaded' });
  await button('chat-dictate').waitFor({ timeout: 25_000 });
  const inChat = await dictate('chat-dictate', '#chat-composer', 'hello from the microphone');
  record(inChat.words === 'hello from the microphone', `in a chat, what was said is in the box ("${inChat.words}")`);

  /* ------------------------------------------------ a channel */
  await page.goto(`${BASE}/chat/group/${channels[0]}`, { waitUntil: 'domcontentloaded' });
  await button('group-chat-dictate').waitFor({ timeout: 25_000 });
  const box = '[data-testid="group-chat-input"]';
  const first = await dictate('group-chat-dictate', box, 'hello from the microphone');
  record(first.words === 'hello from the microphone', `in a channel, what was said is in the box ("${first.words}")`);
  record(first.live === 1 && first.after === 0, `the microphone is open while recording and closed after (${first.live}, ${first.after})`);
  record(uploads.length === 2 && uploads.every(Boolean), `the recording goes up as WAV (${JSON.stringify(uploads)})`);
  answer = { status: 200, body: { text: ' and again ' } };
  const second = await dictate('group-chat-dictate', box, 'hello from the microphone and again');
  record(second.words === 'hello from the microphone and again', `speaking again adds to it ("${second.words}")`);
  record((await said()) === 1, 'and nothing was sent');
  record(await page.evaluate((at) => document.activeElement === document.querySelector(at), box), 'the caret is in the box, to mend a word or press Enter');
  const row = await page.evaluate(() => {
    const at = (id) => document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
    const mic = at('group-chat-dictate');
    const send = at('group-chat-send');
    return { beside: Math.round(send.left - mic.right), level: Math.abs(mic.top + mic.height / 2 - send.top - send.height / 2) };
  });
  record(row.beside >= 4 && row.beside <= 20 && row.level <= 2, `the microphone is beside Send, on its line (${JSON.stringify(row)})`);
  await button('group-chat-dictate').click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: shot('message-dictation-channel.png') });
  await button('group-chat-dictate').click();
  await page.waitForFunction((at) => document.querySelector(at).value.endsWith('again and again'), box, { timeout: 10_000 });
  await page.getByTestId('group-chat-send').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="group-chat-message"]').length === 2, null, { timeout: 10_000 });
  record((await said()) === 2, 'pressing Send sends it');

  /* ------------------------------------------------ its thread */
  await page.locator(`[data-testid="group-chat-message"][data-index="${root}"]`).hover();
  await page.locator(`[data-testid="group-chat-message"][data-index="${root}"]`).getByRole('button', { name: 'Reply in thread' }).first().click();
  await button('group-chat-thread-dictate').waitFor({ timeout: 10_000 });
  answer = { status: 200, body: { text: 'the parser' } };
  const inThread = await dictate('group-chat-thread-dictate', '[data-testid="group-chat-thread-input"]', 'the parser');
  record(inThread.words === 'the parser' && (await page.locator(box).inputValue()) === '', `in a thread it is in the thread's box and not the channel's ("${inThread.words}")`);
  for (const [width, height] of [[1280, 800], [1600, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    const inside = await page.evaluate(() => {
      const mic = document.querySelector('[data-testid="group-chat-thread-dictate"]').getBoundingClientRect();
      const send = document.querySelector('[data-testid="group-chat-thread-send"]').getBoundingClientRect();
      const typed = document.querySelector('[data-testid="group-chat-thread-input"]').getBoundingClientRect();
      return { fits: send.right <= window.innerWidth && mic.right <= send.left, typed: Math.round(typed.width) };
    });
    record(inside.fits && inside.typed >= 120, `at ${width}px the thread's box still has room to write beside both buttons (${JSON.stringify(inside)})`);
    await page.screenshot({ path: shot(`message-dictation-thread-${width}.png`) });
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  /* ------------------------------------------------ what can go wrong */
  answer = { status: 502, body: { error: 'The transcription model did not answer' } };
  await dictate('group-chat-dictate', box, 'nothing');
  await page.getByText('The transcription model did not answer').first().waitFor({ timeout: 5_000 }).catch(() => undefined);
  record((await page.getByText('The transcription model did not answer').count()) === 1, 'a transcription that failed says why, once');
  record(await button('group-chat-dictate').isEnabled(), 'and the microphone can be pressed again');

  answer = { status: 200, body: { text: 'meant for the first channel' } };
  await button('group-chat-dictate').click();
  await page.waitForFunction(() => window.__tracks.some((one) => one.readyState === 'live'), null, { timeout: 5_000 });
  await page.evaluate((to) => { window.history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, `/chat/group/${channels[1]}`);
  await page.waitForFunction((title) => document.querySelector('[data-testid="group-chat-title"]')?.textContent?.includes(title), `zz-dictation-${stamp}-2`, { timeout: 10_000 });
  await page.waitForTimeout(1_000);
  record((await open_()) === 0 && (await page.locator(box).inputValue()) === '', 'leaving for another channel closes the microphone, and what was said does not land there');

  hears = false;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector(box, { timeout: 25_000 });
  await page.waitForTimeout(1_000);
  record((await button('group-chat-dictate').count()) === 0, 'without a transcription model there is no microphone');
} catch (stopped) {
  record(false, `the check stopped: ${String(stopped.message ?? stopped).slice(0, 400)}`);
} finally {
  if (chat !== null) await graphql('mutation ($id: ID!) { deleteChat(id: $id) }', { id: chat }).catch(() => undefined);
  for (const id of channels) await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id }).catch(() => undefined);
}
await finish(browser);
