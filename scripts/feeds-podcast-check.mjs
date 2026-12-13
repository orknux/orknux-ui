/**
 * Explore -> Feeds plays podcasts, and tells them apart from news.
 *
 *   marked   - a source that reads as a podcast wears the podcast icon, and a Podcasts entry under All reads only them
 *   row      - an episode's row shows its artwork, how long it is and a play button; a headline's shows none of them
 *   pane     - an episode's pane has its artwork, its season, number and length, and a big Play
 *   plays    - play docks a player at the bottom of the page that sounds, pauses, seeks, skips back 15 s and forward 30 s
 *   speed    - 1.5x plays half as fast again, measured off the time it shows
 *   browse   - opening another entry leaves it playing
 *   resumes  - where it stopped is saved, and after a reload the episode starts there again
 *   finished - played to the end it is saved as finished and its row reads as read
 *   phone    - at 390 px wide the player's controls fit the window and the article stops short of it
 *   video    - a PeerTube video plays in the pane from its own file, its thumbnail giving way to the player, a choice
 *              of size beside it and its Watch link kept
 *   pictures - a picture in the pane opens full size over the page with its alt text, the arrows step to the
 *              pane's other pictures, Escape closes it - and it fits a phone
 *
 * The sources, the entries and the saves are canned (page.route) and the episode's audio is two minutes of
 * silence served at an https address, so the interface's media-src is what decides whether it can play.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });
// A control that is not there fails its step in seconds, rather than holding the whole check until the runner kills it.
page.setDefaultTimeout(8_000);

const SECONDS = 120;
const AUDIO = 'https://cdn.invalid/zz-episode.wav';
const ART = 'https://cdn.invalid/zz-art.png';
const PODCAST = { id: '990001', name: 'Zz Harbour Hours with the Harbourmaster', podcast: true };
const NEWS = { id: '990002', name: 'Zz Gazette', podcast: false };
const TUBE = { id: '990003', name: 'Zz Tube', podcast: false, kind: 'PEERTUBE' };
/** Four seconds of one colour, as WebM: a video a browser will play. */
const VIDEO = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAWlEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggWP7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjIuMy4xMDBXQYxMYXZmNjIuMy4xMDBEiYhAr0AAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WI7Zrnu78d3k2cgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QF9eEA4JCwgUC6gSSagQJVsIRVuYEBElTDZ/tzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYyLjMuMTAwc3PWY8CLY8WI7Zrnu78d3k1nyKFFo4dFTkNPREVSRIeUTGF2YzYyLjExLjEwMCBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjA0LjAwMDAwMDAwMAAfQ7Z1Q+bngQCjvIEAAIAQAwCdASpAACQAAEcIhYWIhYSIAgICdaoCBuY1Z5mPN9IA/u3O3/O1sMQVL//Bnf/Bnf/Bnf+CCKOWgQBkANEBAAEQEAAYABhYL/QACIwAAKOWgQDIANEBAAEQEAAYABhYL/QACIwAAKOWgQEsANEBAAEQEAAYABhYL/QACIwAAKOWgQGQANEBAAEQEAAYABhYL/QACIwAAKOWgQH0ANEBAAEQEAAYABhYL/QACIwAAKOWgQJYANEBAAEQEAAYABhYL/QACIwAAKOVgQK8ALEBAAEQEBRgAGFgv9AAIjAAo5aBAyAA0QEAARAQABgAGFgv9AAIjAAAo5aBA4QA0QEAARAQABgAGFgv9AAIjAAAo5aBA+gA0QEAARAQABgAGFgv9AAIjAAAo5aBBEwA0QEAARAQABgAGFgv9AAIjAAAo5aBBLAA0QEAARAQABgAGFgv9AAIjAAAo5aBBRQA0QEAARAQABgAGFgv9AAIjAAAo5aBBXgA0QEAARAQABgAGFgv9AAIjAAAo5aBBdwA0QEAARAQABgAGFgv9AAIjAAAo5aBBkAA0QEAARAQABgAGFgv9AAIjAAAo5aBBqQA0QEAARAQABgAGFgv9AAIjAAAo5WBBwgAsQEAARAQFGAAYWC/0AAiMACjloEHbADRAQABEBAAGAAYWC/0AAiMAACjloEH0ADRAQABEBAAGAAYWC/0AAiMAACjloEINADRAQABEBAAGAAYWC/0AAiMAACjloEImADRAQABEBAAGAAYWC/0AAiMAACjloEI/ADRAQABEBAAGAAYWC/0AAiMAACjloEJYADRAQABEBAAGAAYWC/0AAiMAACjloEJxADRAQABEBAAGAAYWC/0AAiMAACjloEKKADRAQABEBAAGAAYWC/0AAiMAACjloEKjADRAQABEBAAGAAYWC/0AAiMAACjloEK8ADRAQABEBAAGAAYWC/0AAiMAACjlYELVACxAQABEBAUYABhYL/QACIwAKOWgQu4ANEBAAEQEAAYABhYL/QACIwAAKOWgQwcANEBAAEQEAAYABhYL/QACIwAAKOWgQyAANEBAAEQEAAYABhYL/QACIwAAKOWgQzkANEBAAEQEAAYABhYL/QACIwAAKOWgQ1IANEBAAEQEAAYABhYL/QACIwAAKOWgQ2sANEBAAEQEAAYABhYL/QACIwAAKOWgQ4QANEBAAEQEAAYABhYL/QACIwAAKOWgQ50ANEBAAEQEAAYABhYL/QACIwAAKOWgQ7YANEBAAEQEAAYABhYL/QACIwAAKOWgQ88ANEBAAEQEAAYABhYL/QACIwAABxTu2uRu4+zgQC3iveBAfGCAaPwgQM=', 'base64');
const VIDEO_PAGE = 'https://tube.invalid/w/zzvid0001';
/** What each entry's pane holds: a video's thumbnail linking to its page and a Watch link, an article's two pictures. */
const ARTICLES = {
  '991002': '<p>Zz the council met.</p><p><img src="https://cdn.invalid/zz-council.png" alt="Zz the council chamber"></p><p><a href="https://gazette.invalid/1"><img src="https://cdn.invalid/zz-mayor.png" alt="Zz the mayor speaking"></a></p>',
  '991004': `<p><a href="${VIDEO_PAGE}"><img src="https://cdn.invalid/zz-thumb.png" alt="Zz video"></a></p><p><a href="${VIDEO_PAGE}">▶ Watch on tube.invalid (0:04)</a></p><p>Zz what the video is.</p>`,
};
const at = (minutes) => new Date(Date.UTC(2026, 11, 9, 12, 0) - minutes * 60_000).toISOString();
const ITEMS = [
  {
    id: '991001', sourceId: PODCAST.id, sourceName: PODCAST.name, title: 'Zz Episode 2: Tides', link: 'https://harbour.invalid/2',
    summary: 'Tides and the moon.', author: null, imageUrl: ART, publishedAt: at(0), read: false, bookmarked: false,
    discussionUrl: null, points: null, commentCount: null,
    media: { url: AUDIO, type: 'audio/wav', bytes: 960044, durationSeconds: SECONDS, episode: 2, season: 1, explicit: false },
  },
  {
    id: '991002', sourceId: NEWS.id, sourceName: NEWS.name, title: 'Zz Council meets', link: 'https://gazette.invalid/1',
    summary: 'The council met.', author: null, imageUrl: null, publishedAt: at(5), read: false, bookmarked: false,
    discussionUrl: null, points: null, commentCount: null, media: null,
  },
  {
    id: '991003', sourceId: PODCAST.id, sourceName: PODCAST.name, title: 'Zz Episode 1: Harbours', link: 'https://harbour.invalid/1',
    summary: 'Where ships wait.', author: null, imageUrl: ART, publishedAt: at(60), read: false, bookmarked: false,
    discussionUrl: null, points: null, commentCount: null,
    media: { url: AUDIO, type: 'audio/wav', bytes: 960044, durationSeconds: SECONDS, episode: 1, season: 1, explicit: true },
  },
  {
    id: '991004', sourceId: '990003', sourceName: 'Zz Tube', title: 'Zz A video from the tube', link: 'https://tube.invalid/w/zzvid0001',
    summary: '0:04 · 3 views', author: null, imageUrl: 'https://cdn.invalid/zz-thumb.png', publishedAt: at(90), read: false, bookmarked: false,
    discussionUrl: 'https://tube.invalid/w/zzvid0001', points: null, commentCount: null, media: null,
  },
];
/** Where the person stopped, per item, as the server would keep it. */
const positions = new Map();
const read = new Set();
const saves = [];
const asked = [];

/** Two minutes of silence, as WAV: long enough to seek about in. */
function silence() {
  const rate = 8000;
  const samples = rate * SECONDS;
  const buffer = Buffer.alloc(44 + samples);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + samples, 4); buffer.write('WAVE', 8);
  buffer.write('fmt ', 12); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate, 28); buffer.writeUInt16LE(1, 32); buffer.writeUInt16LE(8, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(samples, 40); buffer.fill(128, 44);
  return buffer;
}
const CLIP = silence();
/** A 400 by 300 picture, for the artwork and the article's pictures: large enough that full size is larger than the pane's. */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAZAAAAEsCAIAAABi1XKVAAAACXBIWXMAAAABAAAAAQBPJcTWAAAD8UlEQVR4nO3UMQ0AIQDAwCd5nYwIQTkW2EiTOwWdOuZeH0DB/zoA4JZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBgWkGFYQIZhARmGBWQYFpBhWECGYQEZhgVkGBaQYVhAhmEBGYYFZBwQcAX0vGBexQAAAABJRU5ErkJggg==', 'base64');

await page.context().route(/^https:\/\/cdn\.invalid\//, async (route) => {
  if (route.request().url().endsWith('.png')) return route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL });
  if (route.request().url().endsWith('.webm')) return route.fulfill({ status: 200, contentType: 'video/webm', body: VIDEO });
  // Ranges, as a media element asks for them, so seeking does not start the file again.
  const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? '');
  if (range === null) return route.fulfill({ status: 200, contentType: 'audio/wav', headers: { 'Accept-Ranges': 'bytes' }, body: CLIP });
  const from = Number(range[1]);
  const to = range[2] === '' ? CLIP.length - 1 : Math.min(Number(range[2]), CLIP.length - 1);
  return route.fulfill({
    status: 206, contentType: 'audio/wav', body: CLIP.subarray(from, to + 1),
    headers: { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${from}-${to}/${CLIP.length}` },
  });
});

const itemNow = (item) => ({ ...item, position: positions.get(item.id) ?? null, read: read.has(item.id) });

await page.route('**/graphql', async (route) => {
  try {
    const body = route.request().postDataJSON() ?? {};
    const query = String(body.query ?? '');
    const answer = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
    if (query.includes('feedSources(')) {
      const real = await route.fetch();
      const json = await real.json();
      const like = json?.data?.feedSources?.[0] ?? {};
      const made = [PODCAST, NEWS, TUBE].map((one) => ({
        ...like, id: one.id, workspaceId: WORKSPACE, kind: one.kind ?? 'RSS', name: one.name, url: `https://${one.id}.invalid/feed`, siteUrl: null,
        workflowId: null, workflowName: null, lastFetchedAt: null, lastError: null, itemCount: 2, unreadCount: 1, updateEvery: 'DEFAULT',
        query: null, news: false, mastodon: null, lemmy: null, pixelfed: null, peertube: null, piefed: null,
        shared: false, owner: 'alice', canEdit: true, listId: null, podcast: one.podcast,
      }));
      if (json?.data) json.data.feedSources = [...made, ...(json.data.feedSources ?? [])];
      return await route.fulfill({ response: real, json });
    }
    if (query.includes('feedItems(')) {
      asked.push(body.variables ?? {});
      const among = body.variables?.sourceIds ?? null;
      const shown = ITEMS.filter((one) => among === null || among.includes(one.sourceId)).map(itemNow);
      return await answer({ feedItems: { items: shown, page: 0, size: shown.length, hasMore: false } });
    }
    if (query.includes('feedVideo(')) {
      const files = String(body.variables?.itemId) === '991004'
        ? [360, 720].reverse().map((height) => ({ url: `https://cdn.invalid/zz-video-${height}.webm`, height, label: `${height}p`, type: 'video/webm' }))
        : [];
      return await answer({ feedVideo: files });
    }
    if (query.includes('feedArticle(') && ARTICLES[String(body.variables?.itemId)] !== undefined) {
      const html = ARTICLES[String(body.variables?.itemId)];
      return await answer({ feedArticle: { html, text: html.replace(/<[^>]+>/g, ' '), fromFeed: true, problem: null } });
    }
    if (query.includes('feedArticle(')) {
      return await answer({ feedArticle: { html: '<p>Zz the show notes.</p>', text: 'Zz the show notes.', fromFeed: true, problem: null } });
    }
    if (query.includes('saveFeedEpisodePosition(')) {
      const { id, seconds, finished } = body.variables ?? {};
      saves.push({ id: String(id), seconds, finished: finished === true });
      if (finished === true) {
        positions.delete(String(id));
        read.add(String(id));
      } else {
        positions.set(String(id), seconds);
      }
      return await answer({ saveFeedEpisodePosition: itemNow(ITEMS.find((one) => one.id === String(id)) ?? ITEMS[0]) });
    }
    if (query.includes('markFeedItemRead(')) {
      const one = ITEMS.find((item) => item.id === String(body.variables?.id)) ?? ITEMS[0];
      return await answer({ markFeedItemRead: itemNow(one) });
    }
    return await route.continue();
  } catch {
    // The page is done with.
  }
});

const dock = page.getByTestId('podcast-dock');
const time = page.getByTestId('podcast-dock-time');
const row = (id) => page.locator(`[data-testid="feed-row"][data-item-id="${id}"]`);

/** Seconds off the dock's time, `1:02 / 2:00` -> 62. */
async function shown() {
  const said = (await time.innerText().catch(() => '')).split('/')[0].trim();
  const parts = said.split(':').map(Number);
  if (parts.some((one) => Number.isNaN(one)) || parts.length < 2) return NaN;
  return parts.reduce((sum, one) => sum * 60 + one, 0);
}

async function openFeeds(query = '') {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds${query}`, { waitUntil: 'domcontentloaded' });
  await row(ITEMS[0].id).waitFor({ timeout: 20_000 });
}

async function state() {
  return dock.getAttribute('data-state').catch(() => null);
}

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    window.localStorage.removeItem('orknux.podcast.now');
    window.localStorage.removeItem('orknux.podcast.rate');
  });
  await openFeeds();

  // ---- marked ----
  const podcastRow = page.locator(`[data-testid="feed-source-row"][data-source="${PODCAST.name}"]`);
  const newsRow = page.locator(`[data-testid="feed-source-row"][data-source="${NEWS.name}"]`);
  record((await podcastRow.locator('[data-testid="feed-source-podcast"]').count()) === 1, 'marked: the podcast source wears the podcast icon');
  record((await newsRow.locator('[data-testid="feed-source-podcast"]').count()) === 0, 'marked: the news source does not');
  const podcasts = page.locator('[data-testid="feed-source-row"][data-source="podcasts"]');
  record((await podcasts.count()) === 1, 'marked: a Podcasts entry in the sidebar');
  if ((await podcasts.count()) === 1) {
    asked.length = 0;
    await podcasts.click().catch(() => undefined);
    await page.waitForTimeout(800);
    const last = asked.at(-1)?.sourceIds ?? null;
    record(Array.isArray(last) && last.includes(PODCAST.id) && !last.includes(NEWS.id), `marked: Podcasts reads only the podcasts (${JSON.stringify(last)})`);
    record((await row(ITEMS[1].id).count()) === 0 && (await row(ITEMS[0].id).count()) === 1, 'marked: and lists only their episodes');
    await openFeeds();
  }

  // ---- row ----
  const episode = row(ITEMS[0].id);
  const headline = row(ITEMS[1].id);
  const art = await episode.getByTestId('feed-row-artwork').boundingBox().catch(() => null);
  record(art !== null && Math.round(art.width) === Math.round(art.height) && art.width >= 24, `row: an episode shows its artwork, square (${art === null ? 'none' : `${art.width}x${art.height}`})`);
  const length = await episode.getByTestId('feed-row-length').innerText().catch(() => '');
  record(length === '2:00', `row: and how long it is (${JSON.stringify(length)})`);
  const play = await episode.getByTestId('feed-row-play').boundingBox().catch(() => null);
  record(play !== null && play.width > 16, 'row: and a play button');
  record(
    (await headline.getByTestId('feed-row-play').count()) === 0 && (await headline.getByTestId('feed-row-length').count()) === 0 && (await headline.getByTestId('feed-row-artwork').count()) === 0,
    'row: a headline has none of them',
  );

  // ---- pane ----
  await episode.getByTestId('feed-row-open').click().catch(() => undefined);
  await page.getByTestId('feed-episode').waitFor({ timeout: 10_000 }).catch(() => undefined);
  const paneArt = await page.getByTestId('feed-episode-artwork').boundingBox().catch(() => null);
  record(paneArt !== null && paneArt.width >= 80, `pane: the episode's artwork, large (${paneArt?.width ?? 'none'})`);
  const facts = await page.getByTestId('feed-episode-facts').innerText().catch(() => '');
  record(facts.includes('1') && facts.includes('2') && facts.includes('2:00'), `pane: its season, number and length (${JSON.stringify(facts)})`);
  const bigPlay = await page.getByTestId('feed-episode-play').boundingBox().catch(() => null);
  record(bigPlay !== null && bigPlay.height >= 28 && bigPlay.width >= 80, `pane: a big Play (${bigPlay === null ? 'none' : `${bigPlay.width}x${bigPlay.height}`})`);

  // ---- plays ----
  await page.getByTestId('feed-episode-play').click().catch(() => undefined);
  await dock.waitFor({ timeout: 10_000 }).catch(() => undefined);
  await page.waitForFunction(() => document.querySelector('[data-testid="podcast-dock"]')?.getAttribute('data-state') === 'playing', null, { timeout: 10_000 }).catch(() => undefined);
  record((await state()) === 'playing', `plays: Play docks a player that plays (${await state()})`);
  const dockBox = await dock.boundingBox().catch(() => null);
  const viewport = page.viewportSize();
  record(dockBox !== null && dockBox.y + dockBox.height <= viewport.height + 1 && dockBox.y > viewport.height / 2, `plays: docked along the bottom of the page (${dockBox === null ? 'none' : `${dockBox.y}+${dockBox.height}`})`);
  record((await page.getByTestId('podcast-dock-title').innerText().catch(() => '')) === ITEMS[0].title, 'plays: with the episode\'s title');
  await page.waitForTimeout(1500);
  const moved = await shown();
  record(moved >= 1, `plays: the time moves (${moved})`);
  // Away from Feeds it stays while it sounds, and is not there when paused: a paused bar over every page was in the way.
  const go = (to) => page.evaluate((path) => { window.history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate')); }, to);
  const feeds = `/workspace/${WORKSPACE}/explore/feeds`;
  await go('/chat');
  await page.waitForTimeout(800);
  record((await dock.count()) === 1, 'away: on another page it stays while it plays');
  await go(feeds);
  await dock.waitFor({ timeout: 10_000 }).catch(() => undefined);
  await page.getByTestId('podcast-dock-play').click().catch(() => undefined);
  await page.waitForTimeout(500);
  await go('/chat');
  await page.waitForTimeout(800);
  record((await dock.count()) === 0, 'away: paused, it is not over the other page');
  await go(feeds);
  await dock.waitFor({ timeout: 10_000 }).catch(() => undefined);
  record((await dock.count()) === 1 && (await state()) === 'paused', 'away: back on Feeds, the paused episode is there to go on with');
  await page.getByTestId('podcast-dock-play').click().catch(() => undefined);
  await page.waitForFunction(() => document.querySelector('[data-testid="podcast-dock"]')?.getAttribute('data-state') === 'playing', null, { timeout: 5_000 }).catch(() => undefined);
  await page.getByTestId('podcast-dock-play').click().catch(() => undefined);
  await page.waitForTimeout(400);
  record((await state()) === 'paused', `plays: pause pauses (${await state()})`);
  await page.getByTestId('podcast-dock-timeline').fill('40').catch(() => undefined);
  await page.waitForTimeout(400);
  record(Math.abs((await shown()) - 40) <= 1, `plays: the timeline seeks (${await shown()})`);
  await page.getByTestId('podcast-dock-back').click().catch(() => undefined);
  await page.waitForTimeout(300);
  record(Math.abs((await shown()) - 25) <= 1, `plays: back goes 15 s back (${await shown()})`);
  await page.getByTestId('podcast-dock-forward').click().catch(() => undefined);
  await page.waitForTimeout(300);
  record(Math.abs((await shown()) - 55) <= 1, `plays: forward goes 30 s on (${await shown()})`);

  // ---- speed ----
  await page.getByTestId('podcast-dock-rate').click().catch(() => undefined);
  await page.getByRole('option', { name: '1.5×' }).click().catch(() => undefined);
  await page.getByTestId('podcast-dock-play').click().catch(() => undefined);
  await page.waitForFunction(() => document.querySelector('[data-testid="podcast-dock"]')?.getAttribute('data-state') === 'playing', null, { timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
  const before = await shown();
  const started = Date.now();
  await page.waitForTimeout(4000);
  const after = await shown();
  const rate = (after - before) / ((Date.now() - started) / 1000);
  record(rate > 1.25 && rate < 1.8, `speed: 1.5x plays faster than real time (${rate.toFixed(2)}x, ${before} -> ${after})`);

  // ---- browse ----
  await headline.getByTestId('feed-row-open').click().catch(() => undefined);
  await page.waitForTimeout(1500);
  record((await state()) === 'playing' && (await page.getByTestId('feed-reader-title').innerText().catch(() => '')) === ITEMS[1].title, `browse: another entry opened, it plays on (${await state()})`);
  record((await episode.getByTestId('feed-row-play').getAttribute('data-state').catch(() => null)) === 'playing', 'browse: and its row says so');
  // With the pane open the list is narrow; the row still ends with its age, then its play button, inside the row.
  const age = await episode.getByTestId('feed-row-age').boundingBox().catch(() => null);
  const button = await episode.getByTestId('feed-row-play').boundingBox().catch(() => null);
  const rowBox = await episode.boundingBox().catch(() => null);
  record(
    age !== null && button !== null && rowBox !== null && age.x + age.width <= button.x + 0.5 && button.x + button.width <= rowBox.x + rowBox.width + 0.5,
    `row: beside the open pane the age stops short of the play button, inside the row (${age ? Math.round(age.x + age.width) : '-'} / ${button ? Math.round(button.x) : '-'} / ${rowBox ? Math.round(rowBox.x + rowBox.width) : '-'})`,
  );
  await shot('feeds-podcast-wide');

  // ---- resumes ----
  await page.getByTestId('podcast-dock-play').click().catch(() => undefined);
  await page.waitForTimeout(800);
  const stoppedAt = await shown();
  const savedAt = positions.get(ITEMS[0].id) ?? null;
  record(savedAt !== null && Math.abs(savedAt - stoppedAt) <= 2, `resumes: pausing saves where it stopped (${savedAt} at ${stoppedAt})`);
  await openFeeds();
  const left = await episode.getByTestId('feed-row-length').innerText().catch(() => '');
  record(/left|zostało/i.test(left), `resumes: after a reload the row says how much is left (${JSON.stringify(left)})`);
  await dock.waitFor({ timeout: 5_000 }).catch(() => undefined);
  record((await state()) === 'paused', `resumes: and the episode is still in the dock, paused (${await state()})`);
  await episode.getByTestId('feed-row-play').click().catch(() => undefined);
  await page.waitForFunction(() => document.querySelector('[data-testid="podcast-dock"]')?.getAttribute('data-state') === 'playing', null, { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(600);
  const resumed = await shown();
  record(resumed >= stoppedAt - 1 && resumed <= stoppedAt + 4, `resumes: play carries on from there (${resumed}, stopped at ${stoppedAt})`);

  // ---- finished ----
  await page.getByTestId('podcast-dock-timeline').fill(String(SECONDS - 2)).catch(() => undefined);
  await page.waitForFunction(() => document.querySelector('[data-testid="podcast-dock"]')?.getAttribute('data-state') === 'paused', null, { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(1000);
  record(saves.some((one) => one.id === ITEMS[0].id && one.finished), `finished: played to the end, it is saved as finished (${JSON.stringify(saves.at(-1))})`);
  record((await episode.getAttribute('data-read').catch(() => null)) === 'true', 'finished: and its row reads as read');

  // ---- video ----
  const tubeRow = row('991004');
  await tubeRow.getByTestId('feed-row-open').click().catch(() => undefined);
  await page.getByTestId('feed-video').waitFor({ timeout: 10_000 }).catch(() => undefined);
  await page.getByTestId('feed-article').waitFor().catch(() => undefined);
  await page.waitForTimeout(500);
  const player = await page.getByTestId('feed-video-element').boundingBox().catch(() => null);
  record(player !== null && player.width >= 300, `video: a player in the pane (${player?.width ?? 'none'} wide)`);
  const thumbShown = await page.locator('[data-testid="feed-article"] img[src*="zz-thumb"]').isVisible().catch(() => false);
  record(!thumbShown, 'video: the article\'s thumbnail gives way to it');
  record(await page.locator('[data-testid="feed-article"] a', { hasText: 'Watch on tube.invalid' }).isVisible().catch(() => false), 'video: the Watch link stays');
  const firstSrc = await page.getByTestId('feed-video-element').getAttribute('src').catch(() => null);
  record(firstSrc?.includes('720') === true, `video: it starts at 720p, not the largest (${firstSrc})`);
  await page.getByTestId('feed-video-play').click().catch(() => undefined);
  await page.waitForTimeout(1500);
  const playing = await page.getByTestId('feed-video-element').evaluate((one) => ({ paused: one.paused, at: one.currentTime, high: one.videoHeight })).catch(() => null);
  record(playing !== null && !playing.paused && playing.at > 0.3 && playing.high > 0, `video: the poster's play button plays it in place (${JSON.stringify(playing)})`);
  record((await state()) !== 'playing', `video: and the podcast in the dock waits (${await state()})`);
  await page.getByTestId('feed-video-quality').click().catch(() => undefined);
  const sizes = await page.getByRole('option').allInnerTexts().catch(() => []);
  record(sizes.includes('360p') && sizes.includes('720p'), `video: a choice of size (${sizes.join(', ')})`);
  await page.getByRole('option', { name: '360p' }).click().catch(() => undefined);
  await page.waitForTimeout(300);
  record((await page.getByTestId('feed-video-element').getAttribute('src').catch(() => ''))?.includes('360') === true, 'video: and choosing one plays that');
  // Full screen is the frame's, so the quality is still there in it: the browser's own full screen left it behind.
  await page.getByTestId('feed-video-full').click().catch(() => undefined);
  await page.waitForTimeout(600);
  const full = await page.evaluate(() => {
    const shown = document.fullscreenElement;
    return {
      full: shown !== null,
      quality: shown?.querySelector('[data-testid="feed-video-quality"]') != null,
      own: document.querySelector('[data-testid="feed-video-element"]')?.getAttribute('controlslist') ?? null,
    };
  });
  record(full.full && full.quality && full.own === 'nofullscreen', `video: full screen keeps the choice of quality in it (${JSON.stringify(full)})`);
  await page.evaluate(() => document.exitFullscreen().catch(() => undefined));
  await page.waitForTimeout(300);
  await page.getByTestId('feed-video-element').evaluate((one) => one.pause()).catch(() => undefined);

  // ---- pictures ----
  const viewer = page.locator('dialog[open]');
  await headline.getByTestId('feed-row-open').click().catch(() => undefined);
  await page.locator('[data-testid="feed-article"] img').first().waitFor({ timeout: 10_000 }).catch(() => undefined);
  await page.locator('[data-testid="feed-article"] img').first().click().catch(() => undefined);
  await viewer.waitFor({ timeout: 5_000 }).catch(() => undefined);
  const big = await viewer.locator('img[alt="Zz the council chamber"]').first().boundingBox().catch(() => null);
  const wide = page.viewportSize();
  record(big !== null && big.width > 200 && big.x >= 0 && big.x + big.width <= wide.width && big.y + big.height <= wide.height, `pictures: a click opens it full size, inside the window (${big === null ? 'none' : `${Math.round(big.width)}x${Math.round(big.height)}`})`);
  record((await viewer.innerText().catch(() => '')).includes('Zz the council chamber'), 'pictures: with its alt text as the caption');
  record((await viewer.locator('[data-picture-counter]').innerText().catch(() => '')) === '1 / 2', 'pictures: saying it is the first of the two');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  record((await viewer.locator('img[alt="Zz the mayor speaking"]').count()) > 0, 'pictures: the right arrow steps to the next, the one inside a link included');
  record(page.url().includes('/explore/feeds'), 'pictures: a picture inside a link opens the picture, not the link');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  record((await viewer.count()) === 0, 'pictures: Escape closes it');

  // ---- phone ----
  await page.setViewportSize({ width: 390, height: 844 });
  await openFeeds();
  await dock.waitFor({ timeout: 5_000 }).catch(() => undefined);
  const phoneDock = await dock.boundingBox().catch(() => null);
  const controls = ['play', 'back', 'forward', 'timeline', 'time', 'rate', 'close'];
  const outside = [];
  for (const part of controls) {
    const box = await page.getByTestId(`podcast-dock-${part}`).boundingBox().catch(() => null);
    if (box === null || box.x < 0 || box.x + box.width > 390 + 0.5 || box.y + box.height > 844 + 0.5) outside.push(part);
  }
  record(phoneDock !== null && phoneDock.width <= 390 + 0.5 && outside.length === 0, `phone: every control of the player fits 390 px (${outside.join(', ') || 'all in'})`);
  const timeline = await page.getByTestId('podcast-dock-timeline').boundingBox().catch(() => null);
  record(timeline !== null && timeline.width >= 120, `phone: with a timeline wide enough to drag (${timeline?.width ?? 'none'})`);
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
  record(scroll <= 390, `phone: nothing runs off the side (${scroll})`);
  await episode.getByTestId('feed-row-open').click().catch(() => undefined);
  await page.getByTestId('feed-reader').waitFor({ timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(400);
  const reader = await page.getByTestId('feed-reader').boundingBox().catch(() => null);
  const dockNow = await dock.boundingBox().catch(() => null);
  record(reader !== null && dockNow !== null && reader.y + reader.height <= dockNow.y + 1, `phone: the article stops short of the player (${reader ? reader.y + reader.height : 'none'} / ${dockNow?.y ?? 'none'})`);
  const tapped = await page.evaluate(() => {
    const button = document.querySelector('[data-testid="podcast-dock-play"]');
    if (button === null) return false;
    const box = button.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('[data-testid="podcast-dock-play"]') !== null;
  });
  record(tapped, 'phone: and its play button is the thing a tap there reaches');
  await shot('feeds-podcast-phone');
  await page.getByTestId('feed-episode-artwork').click().catch(() => undefined);
  await viewer.waitFor({ timeout: 5_000 }).catch(() => undefined);
  const phonePicture = await viewer.locator('img[alt]').first().boundingBox().catch(() => null);
  record(phonePicture !== null && phonePicture.x >= 0 && phonePicture.x + phonePicture.width <= 390.5, `pictures: full size fits a phone too (${phonePicture?.width ?? 'none'})`);
  await page.keyboard.press('Escape');
} catch (cause) {
  record(false, `the check stopped: ${cause instanceof Error ? cause.message.split('\n')[0] : String(cause)}`);
} finally {
  await page.evaluate(() => {
    window.localStorage.removeItem('orknux.podcast.now');
    window.localStorage.removeItem('orknux.podcast.rate');
  }).catch(() => undefined);
  await finish(browser);
}
