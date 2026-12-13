/**
 * Explore -> Feeds narrows its list to one type: All · News · Audio · Video · Images.
 *
 *   chips    - the five chips are drawn under the search, All pressed until another is chosen
 *   icons    - every row wears its type's icon in a column of one width, right before the source, titled with the type
 *   video    - choosing Video asks feedItems for type VIDEO, draws only the video, presses Video and puts ?type=video
 *              in the address
 *   mark     - Mark all as read asks for the type being looked at
 *   reload   - the choice survives a reload, and a link with ?type=image opens on Images
 *   remember - opened with no type in the address, the last choice comes back and is put there
 *   phone    - at 390 px wide the chips fit or scroll inside the list, and nothing runs off the side
 *
 * The sources and entries are canned (page.route), filtered by the type each request asks for as the
 * server would; nothing is written.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });
page.setDefaultTimeout(8_000);

const SOURCE = { id: '995001', name: 'Zz Everything' };
const at = (minutes) => new Date(Date.UTC(2026, 11, 9, 12, 0) - minutes * 60_000).toISOString();
const base = {
  sourceId: SOURCE.id, sourceName: SOURCE.name, link: null, summary: null, author: null, imageUrl: null, read: false, bookmarked: false,
  discussionUrl: null, points: null, commentCount: null, media: null, position: null, sensitive: false,
};
const ITEMS = [
  { ...base, id: '996001', title: 'Zz Council meets', publishedAt: at(0), type: 'NEWS', imageUrl: 'https://cdn.invalid/zz-thumb.png', bookmarked: true },
  { ...base, id: '996002', title: 'Zz Episode 7', publishedAt: at(5), type: 'AUDIO', media: { url: 'https://cdn.invalid/ep.mp3', type: 'audio/mpeg', bytes: null, durationSeconds: 60, episode: null, season: null, explicit: null } },
  { ...base, id: '996003', title: 'Zz The storm, filmed', publishedAt: at(10), type: 'VIDEO', bookmarked: true },
  { ...base, id: '996004', title: 'Zz Barrel, part 1', publishedAt: at(15), type: 'IMAGE' },
];
/** Enough news to fill the list past the window, as a real one is: what squeezed the chips to nothing once. */
const FILLER = Array.from({ length: 60 }, (_, index) => ({ ...base, id: String(997000 + index), title: `Zz Filler ${index}`, publishedAt: at(20 + index), type: 'NEWS' }));
const ALL = [...ITEMS, ...FILLER];
const asked = [];
const marked = [];

await page.route('**/graphql', async (route) => {
  try {
    const body = route.request().postDataJSON() ?? {};
    const query = String(body.query ?? '');
    const answer = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
    if (query.includes('feedSources(')) {
      const real = await route.fetch();
      const json = await real.json();
      const like = json?.data?.feedSources?.[0] ?? {};
      const made = {
        ...like, id: SOURCE.id, workspaceId: WORKSPACE, kind: 'RSS', name: SOURCE.name, url: 'https://zz.invalid/feed', siteUrl: null,
        workflowId: null, workflowName: null, lastFetchedAt: null, lastError: null, itemCount: 4, unreadCount: 4, updateEvery: 'DEFAULT',
        query: null, news: false, mastodon: null, lemmy: null, pixelfed: null, peertube: null, piefed: null,
        shared: false, owner: 'alice', canEdit: true, listId: null, podcast: false, blocked: null,
      };
      if (json?.data) json.data.feedSources = [made, ...(json.data.feedSources ?? [])];
      return await route.fulfill({ response: real, json });
    }
    if (query.includes('feedItems(')) {
      const variables = body.variables ?? {};
      asked.push(variables);
      // As the server answers: a query that does not pass the type on is a list of every type.
      const type = query.includes('$type') ? (variables.type ?? null) : null;
      const pinnedOnly = /bookmarked:\s*true/.test(query);
      const shown = ALL.filter((one) => (type === null || one.type === type) && (!pinnedOnly || one.bookmarked));
      return await answer({ feedItems: { items: shown, page: 0, size: shown.length, hasMore: false } });
    }
    if (query.includes('markFeedRead(')) {
      marked.push(query.includes('$type') ? (body.variables?.type ?? null) : 'none asked');
      return await answer({ markFeedRead: 0 });
    }
    return await route.continue();
  } catch {
    // The page is done with.
  }
});
await page.context().route(/^https:\/\/cdn\.invalid\//, (route) => route.fulfill({ status: 404, body: '' }));

const rows = page.locator('[data-testid="feed-row"]');
const chip = (name) => page.getByTestId(`feed-type-${name}`);
const pressed = async (name) => (await chip(name).getAttribute('aria-pressed').catch(() => null)) === 'true';
const titles = async () => page.locator('[data-testid="feed-row-title"]').allInnerTexts();

async function openFeeds(query = '') {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds?source=${SOURCE.id}${query}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="feed-row"]').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(600);
}

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => window.localStorage.removeItem('orknux.feeds.type'));
  await openFeeds();

  // ---- chips ----
  const names = ['all', 'news', 'audio', 'video', 'image'];
  const drawn = [];
  for (const name of names) {
    const box = await chip(name).boundingBox().catch(() => null);
    // A chip as tall as its text, not one a full list squeezed to a sliver.
    if (box !== null && box.width > 0 && box.height >= 16) drawn.push(name);
  }
  record(drawn.length === names.length, `chips: All, News, Audio, Video and Images are drawn (${drawn.join(', ') || 'none'})`);
  const search = await page.getByTestId('feed-search').boundingBox().catch(() => null);
  const filter = await page.getByTestId('feed-type-filter').boundingBox().catch(() => null);
  // The strip's own height: a full list once squeezed it to nothing, with every chip still measuring as tall as its text inside.
  record(filter !== null && filter.height >= 16, `chips: the strip they sit in is as tall as a chip (${filter?.height ?? 'none'})`);
  record(search !== null && filter !== null && filter.y >= search.y + search.height - 1, `chips: under the search (${filter?.y ?? 'none'} below ${search ? search.y + search.height : 'none'})`);
  // Room between the search box and the chips: they used to sit against it.
  const gap = await page.evaluate(() => {
    const box = document.querySelector('[data-testid="feed-search"]')?.parentElement?.getBoundingClientRect();
    const strip = document.querySelector('[data-testid="feed-type-filter"]')?.getBoundingClientRect();
    return box && strip ? Math.round(strip.top - box.bottom) : null;
  });
  record(gap !== null && gap >= 8, `chips: with room between them and the search box (${gap}px)`);
  record(await pressed('all'), 'chips: All is pressed until another is chosen');

  // ---- icons ----
  const icons = await rows.evaluateAll((all) => all.map((row) => {
    const icon = row.querySelector('[data-testid="feed-row-type"]');
    const source = row.querySelector('[data-testid="feed-row-source"]');
    const box = icon?.getBoundingClientRect();
    return {
      id: row.dataset.itemId,
      type: icon?.getAttribute('data-type') ?? null,
      title: icon?.getAttribute('title') ?? null,
      drawn: box !== undefined && box.width > 0 && box.height > 0 && icon.querySelector('img') !== null,
      width: box?.width ?? 0,
      left: box?.left ?? 0,
      before: box !== undefined && source !== null && box.right <= source.getBoundingClientRect().left + 0.5,
      sourceLeft: source?.getBoundingClientRect().left ?? 0,
    };
  }));
  const wrong = ITEMS.filter((item) => {
    const icon = icons.find((one) => one.id === item.id);
    return icon === undefined || icon.type !== item.type || !icon.drawn || !icon.before;
  });
  record(icons.length === ALL.length && wrong.length === 0, `icons: each row wears its own type's icon right before its source (${wrong.map((one) => one.title).join(', ') || 'all right'})`);
  const tooltips = Object.fromEntries(icons.map((one) => [one.type, one.title]));
  record(tooltips.NEWS === 'News' && tooltips.AUDIO === 'Audio' && tooltips.VIDEO === 'Video' && tooltips.IMAGE === 'Images', `icons: titled with the type (${JSON.stringify(tooltips)})`);
  const widths = new Set(icons.map((one) => Math.round(one.width)));
  const lefts = new Set(icons.map((one) => Math.round(one.sourceLeft)));
  record(widths.size === 1 && !widths.has(0) && lefts.size === 1, `icons: one column width, so every source starts at one x (widths ${[...widths].join('/')}, sources at ${[...lefts].join('/')})`);
  const chipIcons = await page.evaluate(() => Object.fromEntries(['news', 'audio', 'video', 'image'].map((name) => [name.toUpperCase(), document.querySelector(`[data-testid="feed-type-${name}"] img`)?.getAttribute('src') ?? null])));
  const rowIcons = await rows.evaluateAll((all) => Object.fromEntries(all.map((row) => {
    const icon = row.querySelector('[data-testid="feed-row-type"]');
    return [icon?.getAttribute('data-type'), icon?.querySelector('img')?.getAttribute('src') ?? null];
  })));
  record(ITEMS.every((item) => rowIcons[item.type] !== null && rowIcons[item.type] === chipIcons[item.type]), 'icons: the same icon as the type\'s chip');

  // ---- video ----
  asked.length = 0;
  await chip('video').click();
  await page.waitForTimeout(800);
  record(asked.some((one) => one.type === 'VIDEO'), `video: feedItems is asked for type VIDEO (${JSON.stringify(asked.map((one) => one.type ?? null))})`);
  const videoTitles = await titles();
  record(videoTitles.length === 1 && videoTitles[0] === 'Zz The storm, filmed', `video: only the video is drawn (${videoTitles.join(', ')})`);
  record(await pressed('video') && !(await pressed('all')), 'video: Video is pressed, All is not');
  record(new URL(page.url()).searchParams.get('type') === 'video', `video: the address says ?type=video (${page.url()})`);

  // ---- mark ----
  await page.getByTestId('feed-mark-all-read').click();
  await page.waitForTimeout(500);
  record(marked.at(-1) === 'VIDEO', `mark: Mark all as read asks for VIDEO only (${String(marked.at(-1))})`);

  // ---- reload ----
  await page.reload({ waitUntil: 'domcontentloaded' });
  await rows.first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(600);
  const reloaded = await titles();
  record(await pressed('video') && reloaded.length === 1 && reloaded[0] === 'Zz The storm, filmed', `reload: still Video after a reload (${reloaded.join(', ')})`);
  await openFeeds('&type=image');
  const linked = await titles();
  record(await pressed('image') && linked.length === 1 && linked[0] === 'Zz Barrel, part 1', `reload: a link with ?type=image opens on Images (${linked.join(', ')})`);

  // ---- remember ----
  await chip('audio').click();
  await page.waitForTimeout(600);
  await openFeeds();
  const remembered = await titles();
  record(await pressed('audio') && remembered.length === 1 && remembered[0] === 'Zz Episode 7', `remember: opened with no type, Audio comes back (${remembered.join(', ')})`);
  record(new URL(page.url()).searchParams.get('type') === 'audio', `remember: and is put in the address (${page.url()})`);
  await chip('all').click();
  await page.waitForTimeout(600);
  record((await titles()).length === ALL.length, 'remember: All lists every type again');
  await shot('feeds-type-filter');

  // ---- pinned ----
  const pinChip = page.getByTestId('feed-filter-pinned');
  await pinChip.click().catch(() => undefined);
  await page.waitForTimeout(700);
  const pinnedAll = await titles();
  record(await pinChip.getAttribute('aria-pressed').catch(() => null) === 'true' && pinnedAll.join('|') === 'Zz Council meets|Zz The storm, filmed', `pinned: only the pinned entries (${pinnedAll.join(', ')})`);
  record(new URL(page.url()).searchParams.get('pinned') === '1', `pinned: the address says ?pinned=1 (${page.url()})`);
  await chip('video').click();
  await page.waitForTimeout(700);
  const pinnedVideo = await titles();
  record(pinnedVideo.join('|') === 'Zz The storm, filmed' && await pinChip.getAttribute('aria-pressed') === 'true' && await pressed('video'), `pinned: with Video, the pinned video only - both stay on (${pinnedVideo.join(', ')})`);
  await chip('audio').click();
  await page.waitForTimeout(700);
  const empty = await page.getByTestId('feed-empty').innerText().catch(() => '');
  record((await titles()).length === 0 && /pinned/i.test(empty), `pinned: with Audio, nothing, and it says nothing is pinned (${empty})`);
  record(await page.getByTestId('feed-mark-all-read').isDisabled(), 'pinned: Mark all as read is off, since it would mark more than is shown');
  await pinChip.click();
  await chip('all').click();
  await page.waitForTimeout(700);
  record((await titles()).length === ALL.length && new URL(page.url()).searchParams.get('pinned') === null, 'pinned: off again, every entry');

  // ---- phone ----
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
  record(scroll <= 390, `phone: nothing runs off the side (${scroll})`);
  const strip = await page.getByTestId('feed-type-filter').boundingBox().catch(() => null);
  record(strip !== null && strip.x >= 0 && strip.x + strip.width <= 390.5, `phone: the chips stay inside the window (${strip ? `${strip.x}-${strip.x + strip.width}` : 'none'})`);
  await chip('image').scrollIntoViewIfNeeded().catch(() => undefined);
  const last = await chip('image').boundingBox().catch(() => null);
  record(last !== null && last.x >= 0 && last.x + last.width <= 390.5, `phone: Images can be reached (${last ? `${last.x}-${last.x + last.width}` : 'none'})`);
  const phoneIcons = await rows.evaluateAll((all) => all.map((row) => {
    const box = row.querySelector('[data-testid="feed-row-type"]')?.getBoundingClientRect();
    return box !== undefined && box.width > 0 && box.left >= 0 && box.right <= 390.5;
  }));
  record(phoneIcons.length === ALL.length && phoneIcons.every(Boolean), `phone: every row's type icon is drawn inside the window (${phoneIcons.filter(Boolean).length}/${phoneIcons.length})`);
  await shot('feeds-type-filter-phone');
} catch (cause) {
  record(false, `the check stopped: ${cause instanceof Error ? cause.message.split('\n')[0] : String(cause)}`);
} finally {
  await page.evaluate(() => window.localStorage.removeItem('orknux.feeds.type')).catch(() => undefined);
  await finish(browser);
}
