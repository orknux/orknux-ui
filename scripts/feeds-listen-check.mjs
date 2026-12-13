/**
 * Explore -> Feeds reads aloud, with the workspace's speech model.
 *
 *   none     - without a speech model there is nothing to listen with, and no button says otherwise
 *   article  - Listen reads the article's own words
 *   bulletin - Bulletin asks for the article retold as a radio news item (depth BULLETIN) and reads that
 *   summary  - the speaker in the Summary's header reads the summary, and only the summary
 *   player   - what Listen reads is in a player: pause, a timeline to drag, back and forward
 *   stop     - pressed again, it stops
 *   left     - a bulletin still being written when the page is left is never read
 *
 * The entries, the article, the speech model, the summary and the bulletin are canned (page.route), and the
 * clip handed back is a short silence: what is asserted is what is sent to be read.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });
const KEPT = 'Zz kept summary, to be heard alone.';
const BULLETIN = 'Zz good evening. The harbour reopened today after the storm.';
let speechModel = false;
const WORDS = 'Zz the article in its own words. The ferry runs again from Monday.';
const ITEMS = Array.from({ length: 3 }, (_, at) => ({
  id: String(910000 + at), sourceId: '1', sourceName: 'Canned', title: `Zz listened entry ${at + 1}`,
  link: `https://canned.invalid/${at + 1}`, summary: null, author: null, imageUrl: null,
  publishedAt: new Date(Date.UTC(2026, 11, 9, 12, 0) - at * 60_000).toISOString(),
  read: false, bookmarked: false, discussionUrl: null, points: null, commentCount: null,
}));
const spoken = [];
const bulletinsAsked = [];
let bulletinTakes = 0;

/** Three seconds of silence, as WAV: something a browser will play, long enough to be stopped. */
function silence() {
  const rate = 8000;
  const samples = rate * 3;
  const buffer = Buffer.alloc(44 + samples);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + samples, 4); buffer.write('WAVE', 8);
  buffer.write('fmt ', 12); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate, 28); buffer.writeUInt16LE(1, 32); buffer.writeUInt16LE(8, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(samples, 40); buffer.fill(128, 44);
  return buffer;
}

await page.route(/\/api\/workspaces\/[^/]+\/speech$/, async (route) => {
  spoken.push(JSON.parse(route.request().postData() ?? '{}').text ?? '');
  // A moment in the air, so the button can be seen reading.
  await new Promise((done) => setTimeout(done, 600));
  return route.fulfill({ status: 200, contentType: 'audio/wav', body: silence() });
});

await page.route('**/graphql', async (route) => {
  try {
    const body = route.request().postDataJSON() ?? {};
    const query = String(body.query ?? '');
    const answer = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
    if (query.includes('feedItems(')) return await answer({ feedItems: { items: ITEMS, page: 0, size: ITEMS.length, hasMore: false } });
    if (query.includes('feedArticle(')) return await answer({ feedArticle: { html: `<p>${WORDS}</p>`, text: WORDS, fromFeed: false, problem: null } });
    if (query.includes('markFeedItemRead(')) {
      const one = ITEMS.find((item) => item.id === String(body.variables?.id)) ?? ITEMS[0];
      return await answer({ markFeedItemRead: { ...one, read: true } });
    }
    if (query.includes('summarizeFeedItem(') && body.variables?.depth === 'BULLETIN') {
      bulletinsAsked.push(body.variables);
      if (bulletinTakes > 0) await new Promise((done) => setTimeout(done, bulletinTakes));
      return await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { summarizeFeedItem: BULLETIN } }) });
    }
    if (query.includes('feedSummary(')) {
      return await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { feedSummary: KEPT } }) });
    }
    if (query.includes('speechModelId')) {
      const answer = await route.fetch();
      const json = await answer.json();
      if (json?.data?.workspace) json.data.workspace.speechModelId = speechModel ? '99' : null;
      return await route.fulfill({ response: answer, json });
    }
    return await route.continue();
  } catch {
    // The page is done with.
  }
});

const rows = page.locator('[data-testid="feed-row-open"]');
const listenButton = page.getByTestId('feed-listen');
const bulletinButton = page.getByTestId('feed-listen-bulletin');
const summarySpeaker = page.getByTestId('feed-summary-listen');

async function openFeeds() {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  await rows.first().waitFor({ timeout: 20_000 });
}

try {
  await openFeeds();
  await rows.nth(0).click();
  await page.getByTestId('feed-answerer').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(1500);
  record((await listenButton.count()) === 0 && (await bulletinButton.count()) === 0, 'none: without a speech model, no Listen and no Bulletin');
  record((await summarySpeaker.count()) === 0, 'none: and no speaker on the summary');

  speechModel = true;
  // Someone to write the bulletin, as a person's last choice is remembered; what it writes is canned.
  await page.evaluate(() => window.localStorage.setItem('orknux.feeds.answeredBy', 'model:1'));
  await openFeeds();
  await rows.nth(1).click();
  await page.getByTestId('feed-answerer').waitFor({ timeout: 10_000 });
  await page.getByTestId('feed-article').waitFor({ timeout: 15_000 }).catch(() => undefined);

  record(await listenButton.isVisible().catch(() => false), 'article: Listen is offered with a speech model');
  await listenButton.click();
  await page.waitForFunction(() => document.querySelector('[data-testid="feed-listen"]')?.getAttribute('data-state') !== 'idle', null, { timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  const firstSaid = (spoken[0] ?? '').replace(/\s+/g, ' ').trim();
  record(spoken.length > 0 && WORDS.startsWith(firstSaid.slice(0, 30)) && firstSaid !== '', `article: what is read is the article's own words (${JSON.stringify(firstSaid.slice(0, 60))})`);
  const player = page.getByTestId('feed-player');
  const parts = ['play', 'back', 'forward', 'timeline', 'close'];
  const there = [];
  for (const part of parts) there.push((await page.getByTestId(`feed-player-${part}`).count()) === 1);
  record((await player.count()) === 1 && there.every(Boolean), `player: it is read in a player with play, back, forward, a timeline and close (${there})`);
  await page.getByTestId('feed-player-play').click();
  await page.waitForTimeout(300);
  record((await player.getAttribute('data-state')) === 'paused', `player: pause pauses (${await player.getAttribute('data-state')})`);
  await page.getByTestId('feed-player-timeline').fill('2');
  await page.waitForTimeout(300);
  const dragged = await page.getByTestId('feed-player-time').innerText();
  record(dragged.startsWith('0:02'), `player: the timeline moves it to where it is dragged (${dragged})`);
  await page.getByTestId('feed-player-back').click();
  await page.waitForTimeout(300);
  const wound = await page.getByTestId('feed-player-time').innerText();
  record(wound.startsWith('0:00'), `player: back winds it back (${wound})`);
  await page.getByTestId('feed-player-play').click();
  await page.waitForTimeout(300);
  record((await player.getAttribute('data-state')) === 'playing', `player: play goes on (${await player.getAttribute('data-state')})`);
  await listenButton.click();
  await page.waitForTimeout(300);
  record((await listenButton.getAttribute('data-state')) === 'idle' && (await player.count()) === 0, 'stop: pressed again, it stops, and the player goes');

  spoken.length = 0;
  await bulletinButton.click();
  await page.waitForFunction(() => document.querySelector('[data-testid="feed-listen-bulletin"]')?.getAttribute('data-state') === 'playing', null, { timeout: 8_000 }).catch(() => undefined);
  const said = await page.getByTestId('feed-summary-error').innerText().catch(() => '');
  record(bulletinsAsked.length === 1, `bulletin: the article retold as a bulletin is asked for (${bulletinsAsked.length}${said ? `; said: ${said}` : ''})`);
  record(spoken.join(' ').includes('The harbour reopened today'), `bulletin: and that is what is read (${JSON.stringify(spoken[0] ?? '')})`);
  await bulletinButton.click();
  await page.waitForTimeout(300);

  spoken.length = 0;
  await summarySpeaker.waitFor({ timeout: 10_000 }).catch(() => undefined);
  record(await summarySpeaker.isVisible().catch(() => false), 'summary: a speaker in the Summary header');
  await summarySpeaker.click();
  await page.waitForFunction(() => document.querySelector('[data-testid="feed-summary-listen"]')?.getAttribute('data-state') !== 'idle', null, { timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  record(spoken.length === 1 && spoken[0].includes('kept summary, to be heard alone'), `summary: it reads the summary only (${JSON.stringify(spoken)})`);
  await summarySpeaker.click();
  await page.waitForTimeout(300);

  // Bulletin pressed, then the page left in the app (not reloaded) while it is still being written.
  spoken.length = 0;
  bulletinTakes = 2_000;
  await bulletinButton.click();
  await page.waitForFunction(() => document.querySelector('[data-testid="feed-listen-bulletin"]')?.getAttribute('data-state') === 'preparing', null, { timeout: 5_000 }).catch(() => undefined);
  await page.evaluate(() => {
    window.history.pushState({}, '', '/chat');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await page.waitForFunction(() => document.querySelector('[data-testid="feed-listen-bulletin"]') === null, null, { timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(3_500);
  record(spoken.length === 0, `left: a bulletin written after the page was left is not read (${JSON.stringify(spoken)})`);
} catch (cause) {
  record(false, `the check stopped: ${cause instanceof Error ? cause.message.split('\n')[0] : String(cause)}`);
} finally {
  await page.evaluate(() => window.localStorage.removeItem('orknux.feeds.answeredBy')).catch(() => undefined);
  await finish(browser);
}
