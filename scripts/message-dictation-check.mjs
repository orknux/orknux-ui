/**
 * The microphone in a message box writes what is said into the box while it is being said, and sends nothing (#92):
 * in a chat, in a channel and in a channel's thread. The words grow and are put right as more is heard; sentences with
 * a pause between them go up in one recording, as a model tells the language from that alone; what the person changes
 * by hand stays and what they say next goes after it, and what was typed before is kept. Send works with the microphone open and closes it, with nothing written afterwards; leaving the
 * conversation closes it too. A failure is said once, and without a transcription model there is no microphone.
 *
 * The voice is a tone made in the page, switched on and off as somebody speaks and pauses, one pitch to a sentence.
 * The transcription is answered here, from the recording itself: which sentence by its pitch, and as many of its
 * words as there was time to say. So no model is asked and no sound card is needed, and the recording, its phrases,
 * its conversion to WAV and the upload are the page's own.
 * Makes one chat and two channels and deletes them.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const stamp = Date.now();
let hears = true;
let failing = false;
let transcriptionGate = null;
const uploads = [];
/** Four words a second; a sentence is as long as its words. The first word is misheard until the second is there. */
const SENTENCES = { 300: 'we ship the parser on Friday if the tests pass', 600: 'and then the notes', 1200: 'thank you all' };

await page.addInitScript(() => {
  window.__tracks = [];
  window.__say = () => undefined;
  const media = {
    getUserMedia: async () => {
      const context = new AudioContext();
      const tone = context.createOscillator();
      const loud = context.createGain();
      loud.gain.value = 0;
      const out = context.createMediaStreamDestination();
      tone.connect(loud).connect(out);
      tone.start();
      window.__say = (pitch) => {
        if (pitch > 0) tone.frequency.value = pitch;
        loud.gain.value = pitch > 0 ? 0.4 : 0;
      };
      window.__tracks.push(...out.stream.getTracks());
      return out.stream;
    },
  };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, get: () => media });
});

/** What a model would hear in this WAV: the sentences its pitches name, each as far as it had been said. */
function heard(body) {
  const at = body.indexOf('RIFF');
  if (at < 0) return null;
  const end = Math.min(body.readUInt32LE(at + 40), body.length - at - 45);
  /** Samples of voice to a sentence, in the order they were said; a pitch is read off a twentieth of a second. */
  const said = new Map();
  for (let from = 0; from < end; from += 1600) {
    let voiced = 0;
    let crossings = 0;
    let last = 0;
    for (let i = from; i < Math.min(end, from + 1600); i += 2) {
      const sample = body.readInt16LE(at + 44 + i);
      if (Math.abs(sample) > 1500) {
        voiced += 1;
        if (last !== 0 && Math.sign(sample) !== last) crossings += 1;
        last = Math.sign(sample);
      }
    }
    // A sine spends most of its time over the line, so the pitch reads a little high; the three are far apart.
    const read = voiced < 400 ? 0 : crossings / 2 / (voiced / 16000);
    const pitch = Object.keys(SENTENCES).map(Number).find((one) => read > one * 0.7 && read < one * 1.4);
    if (pitch !== undefined) said.set(pitch, (said.get(pitch) ?? 0) + voiced);
  }
  if (said.size === 0) return '[BLANK_AUDIO]';
  return [...said].map(([pitch, voiced]) => sentence(pitch, voiced)).join(' ');
}
function sentence(pitch, voiced) {
  const words = SENTENCES[pitch].split(' ');
  const said = words.slice(0, Math.max(1, Math.min(words.length, Math.round((voiced / 16000) * 4))));
  return said.length === 1 ? `${said[0]}r` : said.join(' ').replace(' the ', '\n the ');
}
await page.route('**/api/workspaces/*/transcription', async (route) => {
  if (transcriptionGate !== null) await transcriptionGate;
  const text = heard(route.request().postDataBuffer() ?? Buffer.alloc(0));
  uploads.push(text);
  if (failing) return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'The transcription model did not answer' }) });
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text }) });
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
const say = (pitch) => page.evaluate((one) => window.__say(one), pitch);
const words = (box) => page.locator(box).inputValue();
const until = async (what, wait = 8_000) => {
  for (const end = Date.now() + wait; Date.now() < end; ) {
    if (await what()) return true;
    await page.waitForTimeout(40);
  }
  return false;
};
async function listen(id) {
  await button(id).click();
  await page.waitForFunction((at) => document.querySelector(`[data-testid="${at}"]`)?.getAttribute('aria-pressed') === 'true', id, { timeout: 5_000 });
}

let chat = null;
const channels = [];
try {
  chat = (await graphql('mutation ($input: StartChatInput!) { startChat(input: $input) { id } }', { input: { workspaceId: WORKSPACE, title: `zz dictation ${stamp}` } })).startChat.id;
  for (const n of [1, 2]) {
    channels.push((await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', { input: { workspaceId: WORKSPACE, title: `zz-dictation-${stamp}-${n}`, people: [], agents: [] } })).createGroupChat.id);
  }
  const root = (await graphql('mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }', { id: channels[0], text: 'What do we ship?' })).sendGroupChatMessage.index;
  const said = async () => (await graphql('query ($id: ID!) { groupChatMessages(id: $id) { index content } }', { id: channels[0] })).groupChatMessages;

  /* ------------------------------------------------ a one-to-one chat */
  await page.goto(`${BASE}/chat/${chat}`, { waitUntil: 'domcontentloaded' });
  await button('chat-dictate').waitFor({ timeout: 25_000 });
  await listen('chat-dictate');
  await say(300);
  const chatLive = await until(async () => (await words('#chat-composer')).startsWith('we ship'));
  record(chatLive && (await button('chat-dictate').getAttribute('aria-pressed')) === 'true', `in a chat the words are in the box while they are being said ("${await words('#chat-composer')}")`);
  await page.waitForTimeout(2_400);
  await say(0);
  await button('chat-dictate').click();
  record(await until(async () => (await words('#chat-composer')) === SENTENCES[300]), `and after the second press the sentence is whole ("${await words('#chat-composer')}")`);

  /* Ordinary chat composer (#146): dictation itself pushes a non-overflowing draft past max-height and scrolls to bottom. */
  await page.fill('#chat-composer', Array.from({ length: 60 }, (_, i) => `Probe ${i + 1}`).join('\n'));
  const maxChatLines = await page.evaluate(() => {
    const el = document.querySelector('#chat-composer');
    const lh = el ? parseFloat(getComputedStyle(el).lineHeight) || 20 : 20;
    return el ? Math.max(2, Math.floor(el.clientHeight / lh)) : 15;
  });
  const nearEdge = [
    ...Array.from({ length: maxChatLines - 1 }, (_, i) => `Chat line ${i + 1}: filling to the height edge`),
    `Chat line ${maxChatLines}: ${'word '.repeat(15).trim()}`,
  ].join('\n');
  await page.fill('#chat-composer', nearEdge);
  const beforeChatOverflow = await page.evaluate(() => {
    const el = document.querySelector('#chat-composer');
    return el ? { scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight } : null;
  });
  await listen('chat-dictate');
  await say(300);
  const chatOverflowed = await until(async () => (await words('#chat-composer')).includes('tests pass'));
  await page.waitForTimeout(150);
  const chatScroll = await page.evaluate(() => {
    const el = document.querySelector('#chat-composer');
    return el ? { scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight } : null;
  });
  record(
    chatOverflowed &&
      beforeChatOverflow !== null &&
      beforeChatOverflow.scrollHeight === beforeChatOverflow.clientHeight &&
      beforeChatOverflow.scrollTop === 0 &&
      chatScroll !== null &&
      chatScroll.scrollHeight > chatScroll.clientHeight &&
      chatScroll.scrollTop > 0 &&
      chatScroll.scrollHeight - chatScroll.clientHeight - chatScroll.scrollTop <= 4,
    `in a chat composer, dictation crossing into overflow auto-scrolls to bottom (before=${JSON.stringify(beforeChatOverflow)}, after=${JSON.stringify(chatScroll)})`,
  );
  await say(0);
  await button('chat-dictate').click();
  await until(async () => (await button('chat-dictate').isEnabled()));

  /* ------------------------------------------------ a channel */
  await page.goto(`${BASE}/chat/group/${channels[0]}`, { waitUntil: 'domcontentloaded' });
  await button('group-chat-dictate').waitFor({ timeout: 25_000 });
  const box = '[data-testid="group-chat-input"]';
  await page.fill(box, 'Plan:');
  await listen('group-chat-dictate');
  await page.waitForTimeout(700);
  record((await words(box)) === 'Plan:' , 'an open microphone nobody speaks into writes nothing');
  const grew = new Set();
  const watching = setInterval(() => void words(box).then((one) => grew.add(one)).catch(() => undefined), 60);
  await say(300);
  const first = await until(async () => (await words(box)) === `Plan: ${SENTENCES[300]}`);
  record(first, `the sentence grows after what was typed ("${await words(box)}")`);
  const steps = [...grew].filter((one) => one !== 'Plan:');
  steps.push(await words(box));
  record(new Set(steps).size >= 3 && steps.every((one) => one.startsWith('Plan: we')), `word by word, each in place of the one before (${JSON.stringify(steps)})`);
  await page.screenshot({ path: shot('message-dictation-channel.png') });
  await say(0);
  await page.waitForTimeout(1_300);
  record((await open_()) === 1 && (await words(box)) === `Plan: ${SENTENCES[300]}`, 'a pause leaves the microphone open and the words as they are');
  const asked = uploads.length;
  await page.waitForTimeout(1_500);
  record(uploads.length === asked, `and nobody is asked about a silence (${uploads.length - asked})`);
  await say(600);
  const both = await until(async () => (await words(box)) === `Plan: ${SENTENCES[300]} ${SENTENCES[600]}`);
  clearInterval(watching);
  record(both, `the next sentence goes on after it ("${await words(box)}")`);
  record(uploads.some((one) => one?.replace(/\s+/g, ' ') === `${SENTENCES[300]} ${SENTENCES[600]}`), `both in one recording, so one language is heard in them (${JSON.stringify(uploads.at(-1))})`);
  // Put right by hand while the recording it was heard in is still open.
  await say(0);
  await page.waitForTimeout(600);
  await page.fill(box, `Plan: ${SENTENCES[300]} and the NOTES`);
  await page.waitForTimeout(1_800);
  record((await words(box)) === `Plan: ${SENTENCES[300]} and the NOTES`, `what the person put right stays (${JSON.stringify(await words(box))})`);
  record((await said()).length === 1, 'and nothing was sent');
  const row = await page.evaluate(() => {
    const at = (id) => document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
    const mic = at('group-chat-dictate');
    const send = at('group-chat-send');
    return { beside: Math.round(send.left - mic.right), level: Math.abs(mic.top + mic.height / 2 - send.top - send.height / 2) };
  });
  record(row.beside >= 4 && row.beside <= 20 && row.level <= 2, `the microphone is beside Send, on its line (${JSON.stringify(row)})`);

  // Sent with the microphone open and somebody still speaking.
  await say(1200);
  await until(async () => (await words(box)).includes('thank'));
  const sending = await words(box);
  record(sending.startsWith(`Plan: ${SENTENCES[300]} and the NOTES thank`), `what is said after that goes after it ("${sending}")`);
  await button('group-chat-send').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="group-chat-message"]').length === 2, null, { timeout: 10_000 });
  await page.waitForTimeout(1_800);
  const sent = await said();
  record(sent.length === 2 && sent[1].content === sending, `Send sends what is in the box ("${sent[1]?.content}")`);
  record((await open_()) === 0 && (await words(box)) === '', `and closes the microphone, with nothing written afterwards ("${await words(box)}")`);
  record(uploads.length > 3 && uploads.every((one) => one !== null), `every recording goes up as WAV (${uploads.length})`);

  /* ------------------------------------------------ long message auto-scroll (#146) */
  const tall = Array.from({ length: 24 }, (_, i) => `Line ${i + 1}: long dictated paragraph`).join('\n');
  const scrollOf = (sel) =>
    page.evaluate((s) => {
      const el = document.querySelector(s);
      return el ? { scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight } : null;
    }, sel);
  await page.fill(box, tall);
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el) el.scrollTop = el.scrollHeight;
  }, box);
  await listen('group-chat-dictate');
  await say(300);
  const grewTall = await until(async () => (await words(box)).includes('we ship'));
  await page.waitForTimeout(150);
  const afterFollow = await scrollOf(box);
  record(
    grewTall &&
      afterFollow !== null &&
      afterFollow.scrollHeight > afterFollow.clientHeight &&
      afterFollow.scrollTop > 0 &&
      afterFollow.scrollHeight - afterFollow.clientHeight - afterFollow.scrollTop <= 4,
    `in an overflowing channel box, live dictation scrolls to keep new words visible (${JSON.stringify(afterFollow)})`,
  );
  // Scrolling up manually while dictating preserves the user's scroll position.
  await say(0);
  await page.waitForTimeout(1_300);
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el) el.scrollTop = 0;
  }, box);
  await say(600);
  const grewWhileUp = await until(async () => (await words(box)).includes('and then'));
  await page.waitForTimeout(150);
  const afterUp = await scrollOf(box);
  record(
    grewWhileUp && afterUp !== null && afterUp.scrollTop === 0,
    `when scrolled up to read earlier text, live dictation preserves scrollTop (${JSON.stringify(afterUp)})`,
  );
  // Scrolling up between a transcript update and its queued animation frame cancels the follow (#146).
  await say(0);
  await page.waitForTimeout(1_300);
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    window.__interruptedFrame = false;
    const origRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      if (!window.__interruptedFrame && el.value.includes('thank')) {
        window.__interruptedFrame = true;
        window.requestAnimationFrame = origRaf;
        return origRaf((ts) => {
          el.scrollTop = 0;
          el.dispatchEvent(new Event('scroll'));
          cb(ts);
        });
      }
      return origRaf(cb);
    };
  }, box);
  await say(1200);
  const grewMidFrame = await until(async () => (await words(box)).includes('thank'));
  await page.waitForTimeout(150);
  const afterMidFrame = await scrollOf(box);
  record(
    grewMidFrame && afterMidFrame !== null && afterMidFrame.scrollTop === 0,
    `scrolling up between transcript update and animation frame cancels queued auto-scroll (${JSON.stringify(afterMidFrame)})`,
  );
  // Scrolled up after Stop, before the last words: giving the box the focus back does not scroll it to the caret.
  const scrolledAfterStop = async () => {
    await say(0);
    await page.waitForTimeout(1_300);
    let release = null;
    transcriptionGate = new Promise((resolve) => {
      release = resolve;
    });
    await say(300);
    await page.waitForTimeout(700);
    await button('group-chat-dictate').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="group-chat-dictate"]')?.getAttribute('aria-pressed') === 'false', null, { timeout: 5_000 });
    await page.evaluate((s) => {
      const el = document.querySelector(s);
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollTop = 0;
      el.dispatchEvent(new Event('scroll'));
    }, box);
    await page.waitForTimeout(100);
    transcriptionGate = null;
    release();
    const over = await until(async () => await button('group-chat-dictate').isEnabled());
    await page.waitForTimeout(150);
    const after = await scrollOf(box);
    record(
      over && after !== null && after.scrollTop === 0 && after.scrollHeight > after.clientHeight,
      `scrolled up after Stop, the box stays there when the last words land and it gets the focus back (${JSON.stringify(after)})`,
    );
    // Open again, at the end of the box, for what follows.
    await say(0);
    await button('group-chat-dictate').click();
    await until(async () => (await button('group-chat-dictate').getAttribute('aria-pressed')) === 'true');
    await page.evaluate((s) => {
      const el = document.querySelector(s);
      el.scrollTop = el.scrollHeight;
    }, box);
  };
  await scrolledAfterStop();
  // Interrupting the final transcript's queued frame AFTER pressing Stop also cancels auto-scroll (#146).
  await say(0);
  await page.waitForTimeout(1_300);
  let releaseFinal = null;
  transcriptionGate = new Promise((resolve) => {
    releaseFinal = resolve;
  });
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    el.scrollTop = el.scrollHeight;
    el.dispatchEvent(new Event('scroll'));
    const beforeStop = el.value;
    window.__interruptedStopFrame = false;
    const origRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      const mic = document.querySelector('[data-testid="group-chat-dictate"]');
      if (!window.__interruptedStopFrame && mic?.getAttribute('aria-pressed') === 'false' && el.value !== beforeStop) {
        window.__interruptedStopFrame = true;
        window.requestAnimationFrame = origRaf;
        return origRaf((ts) => {
          el.scrollTop = 0;
          el.dispatchEvent(new Event('scroll'));
          cb(ts);
        });
      }
      return origRaf(cb);
    };
  }, box);
  await say(300);
  await page.waitForTimeout(700);
  await button('group-chat-dictate').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="group-chat-dictate"]')?.getAttribute('aria-pressed') === 'false', null, { timeout: 5_000 });
  transcriptionGate = null;
  releaseFinal();
  await until(async () => (await button('group-chat-dictate').isEnabled()));
  await page.waitForTimeout(150);
  const afterStopMidFrame = await scrollOf(box);
  const stopInterrupted = await page.evaluate(() => Boolean(window.__interruptedStopFrame));
  record(
    stopInterrupted && afterStopMidFrame !== null && afterStopMidFrame.scrollTop === 0,
    `scrolling up before the final transcript frame after Stop cancels queued auto-scroll (interrupted=${stopInterrupted}, ${JSON.stringify(afterStopMidFrame)})`,
  );
  await say(0);
  await page.fill(box, '');

  /* ------------------------------------------------ its thread */
  await page.locator(`[data-testid="group-chat-message"][data-index="${root}"]`).hover();
  await page.locator(`[data-testid="group-chat-message"][data-index="${root}"]`).getByRole('button', { name: 'Reply in thread' }).first().click();
  await button('group-chat-thread-dictate').waitFor({ timeout: 10_000 });
  const inThread = '[data-testid="group-chat-thread-input"]';
  await listen('group-chat-thread-dictate');
  await say(600);
  record(await until(async () => (await words(inThread)).startsWith('and then')), `in a thread the words are in the thread's box while they are being said ("${await words(inThread)}")`);
  await page.waitForTimeout(700);
  await button('group-chat-thread-dictate').click();
  await until(async () => (await words(inThread)) === SENTENCES[600] && (await button('group-chat-thread-dictate').isEnabled()));
  record((await words(inThread)) === SENTENCES[600] && (await words(box)) === '', `whole after the second press, and not in the channel's ("${await words(inThread)}")`);
  record(await until(() => page.evaluate((at) => document.activeElement === document.querySelector(at), inThread), 2_000), 'the caret is in the box, to mend a word or press Enter');

  /* Overflowing thread composer also auto-scrolls during live dictation (#146). */
  await page.fill(inThread, tall);
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el) el.scrollTop = el.scrollHeight;
  }, inThread);
  await listen('group-chat-thread-dictate');
  await say(1200);
  const threadGrewTall = await until(async () => (await words(inThread)).includes('thank'));
  await page.waitForTimeout(150);
  const threadScroll = await scrollOf(inThread);
  record(
    threadGrewTall &&
      threadScroll !== null &&
      threadScroll.scrollHeight > threadScroll.clientHeight &&
      threadScroll.scrollTop > 0 &&
      threadScroll.scrollHeight - threadScroll.clientHeight - threadScroll.scrollTop <= 4,
    `in an overflowing thread box, live dictation scrolls to keep new words visible (${JSON.stringify(threadScroll)})`,
  );
  await say(0);
  await button('group-chat-thread-dictate').click();
  await until(async () => (await button('group-chat-thread-dictate').isEnabled()));
  await page.fill(inThread, '');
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
  failing = true;
  await listen('group-chat-dictate');
  await say(300);
  await page.waitForTimeout(1_500);
  record((await page.getByText('The transcription model did not answer').count()) === 0 && (await open_()) === 1, 'one answer missing while somebody speaks is not worth a word: it is asked again');
  await button('group-chat-dictate').click();
  await page.getByText('The transcription model did not answer').first().waitFor({ timeout: 5_000 }).catch(() => undefined);
  record((await page.getByText('The transcription model did not answer').count()) === 1, 'a transcription that failed says why, once');
  record((await button('group-chat-dictate').isEnabled()) && (await open_()) === 0, 'the microphone is closed, and can be pressed again');
  failing = false;

  await listen('group-chat-dictate');
  await say(300);
  await until(async () => (await words(box)).startsWith('we ship'));
  await page.evaluate((to) => { window.history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, `/chat/group/${channels[1]}`);
  await page.waitForFunction((title) => document.querySelector('[data-testid="group-chat-title"]')?.textContent?.includes(title), `zz-dictation-${stamp}-2`, { timeout: 10_000 });
  await page.waitForTimeout(1_500);
  record((await open_()) === 0 && (await words(box)) === '', 'leaving for another channel closes the microphone, and what was said does not land there');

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
