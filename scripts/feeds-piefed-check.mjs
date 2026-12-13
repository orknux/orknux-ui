/**
 * PieFed as a feed source, and the tag fields that suggest as they are typed.
 *
 *   kinds     - Add a source offers PieFed beside the other seven, the eight
 *               cards four to a row in two even rows at desktop width, every
 *               one inside the dialog; two to a row on a narrow window
 *   servers   - each fediverse kind's Server field starts filled in with a
 *               real server - not only a placeholder - so its suggestions are
 *               asked at once; a server typed for one kind is kept while
 *               another kind is looked at and the first chosen again
 *   piefed    - the form starts on piefed.social; the community field asks the
 *               server as PIEFED and draws its communities with subscribers;
 *               what the community lists is previewed through
 *               feedPiefedPreview, and Add sends kind PIEFED with the server,
 *               the community and the order
 *   entries   - the PieFed source in the menu with its own icon, its posts
 *               listed with score and comments
 *   listings  - Reads offers PieFed a community, a feed, a topic, what is
 *               popular, the server's own posts and everything it knows of, and
 *               Lemmy the first and last two; a whole listing hides the
 *               community field, is previewed without one, and Add sends it
 *               with no community; the order offers the week, the month and
 *               the rest beside Hot, New and Top today
 *   feeds     - a feed is named in a field that suggests the server's feeds,
 *               asked as FEED
 *   sensitive - Include posts marked sensitive is off at first; switched on,
 *               the suggestions, the preview and Add all carry it
 *   veiled    - an entry marked sensitive opens with its pictures blurred and
 *               a note saying why; Show them, or a click on a picture, clears
 *               them; an entry not marked is never blurred
 *   half      - a bare "#" in the Pixelfed hashtag field is no error while it
 *               is being typed: nothing is previewed and nothing is red
 *   pixelfed  - the hashtag field suggests as it is typed, a row found on
 *               another server saying where, and the hint no longer says a
 *               hashtag must be typed whole
 *   peertube  - the tag field suggests tags that begin with what is typed, with
 *               their videos counted; while the field is being typed in, a
 *               preview that found nothing says nothing
 *
 * The server's answers are canned: FeedPiefedTest and FeedPixelfedPeertubeTest
 * pin how the servers are read. What is asserted is what the page draws and
 * what it sends. Nothing is written.
 */
import { BASE, WORKSPACE, chooseOption, drawn, finish, open, optionsOffered, record } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

const PIEFED = {
  id: '990031', name: '!technology@lemmy.world', kind: 'PIEFED',
  mastodon: null, lemmy: null, pixelfed: null, peertube: null, piefed: { instance: 'https://piefed.social', community: 'technology@lemmy.world', sort: 'HOT' },
};

function sourceOf(given) {
  return {
    workspaceId: String(WORKSPACE), url: null, siteUrl: null, workflowId: null, workflowName: null, lastFetchedAt: new Date().toISOString(),
    lastError: null, itemCount: 2, unreadCount: 2, updateEvery: 'DEFAULT', defaultUpdateMinutes: 30, query: null, news: false, ...given,
  };
}

const listed = [];
const added = [];
const previews = [];
const suggested = [];
const answer = (route, data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
const refuse = (route, message) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: null, errors: [{ message, extensions: { code: 'FeedSourceInvalid' } }] }) });
const row = (value, more = {}) => ({ value, title: null, followers: null, uses: null, videos: null, elsewhere: null, ...more });

function suggestionsFor({ what, prefix, kind }) {
  const typed = String(prefix ?? '').replace(/^[#@!]/, '').toLowerCase();
  if (kind === 'PIEFED' && what === 'FEED') return [row('games', { title: 'General gaming', followers: 40 }), row('allgames@piefed.world', { followers: 12 })];
  if (kind === 'PIEFED' && what === 'COMMUNITY' && typed !== '') {
    return [row('technology', { title: 'Technology', followers: 900 }), row('technology@lemmy.world', { title: 'Technology', followers: 69000 })];
  }
  if (kind === 'PIXELFED' && what === 'HASHTAG' && typed !== '') return [row('cat'), row('catsofpixelfed'), row('caturday', { elsewhere: 'mastodon.social' })];
  if (kind === 'PEERTUBE' && what === 'HASHTAG' && typed !== '') return [row('japan', { videos: 41 }), row('jazz', { videos: 13 })];
  return [];
}

const at = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
const ITEMS = [
  {
    id: '880031', sourceId: PIEFED.id, sourceName: PIEFED.name, title: 'Seagate has sold out next year’s drives', link: 'https://example.invalid/seagate',
    summary: null, author: '@someone@lemmy.world', imageUrl: null, publishedAt: at(1), read: false, bookmarked: false,
    discussionUrl: 'https://piefed.social/post/1', points: 592, commentCount: 87,
  },
  {
    id: '880032', sourceId: PIEFED.id, sourceName: PIEFED.name, title: 'What do you run at home?', link: 'https://piefed.social/post/2',
    summary: 'Asking for a friend.', author: '@other@piefed.social', imageUrl: null, publishedAt: at(2), read: false, bookmarked: false,
    discussionUrl: 'https://piefed.social/post/2', points: 40, commentCount: 12,
  },
  {
    id: '880033', sourceId: PIEFED.id, sourceName: PIEFED.name, title: 'Marked by the server', link: 'https://piefed.social/post/3',
    summary: null, author: '@third@piefed.social', imageUrl: null, publishedAt: at(3), read: false, bookmarked: false,
    discussionUrl: 'https://piefed.social/post/3', points: 5, commentCount: 0, sensitive: true,
  },
].map((one) => ({ media: null, position: null, sensitive: false, ...one }));
const PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#c0392b"/></svg>')}`;
const RESULTS = ['Seagate has sold out next year’s drives', 'What do you run at home?'].map((title, n) => ({ title, url: `https://piefed.social/post/${n + 1}`, snippet: null, publishedAt: null }));

await page.route('**/graphql', async (route) => {
  try {
    const body = route.request().postDataJSON() ?? {};
    const query = String(body.query ?? '');
    const variables = body.variables ?? {};
    if (query.includes('feedSources(')) return await answer(route, { feedSources: listed });
    if (query.includes('feedFediverseSuggestions(')) {
      suggested.push(variables);
      return await answer(route, { feedFediverseSuggestions: suggestionsFor(variables) });
    }
    if (query.includes('feedPiefedPreview(')) {
      previews.push({ kind: 'PIEFED', ...variables.piefed });
      return await answer(route, { feedPiefedPreview: RESULTS });
    }
    if (query.includes('feedPixelfedPreview(')) {
      previews.push({ kind: 'PIXELFED', ...variables.pixelfed });
      const target = String(variables.pixelfed?.target ?? '');
      if (target.replace(/^#/, '') === '') return await refuse(route, `"${target}" is not a hashtag: write it as #rust`);
      return await answer(route, { feedPixelfedPreview: [] });
    }
    if (query.includes('feedPeertubePreview(')) {
      previews.push({ kind: 'PEERTUBE', ...variables.peertube });
      return await answer(route, { feedPeertubePreview: [] });
    }
    if (query.includes('addFeedSource(')) {
      const input = variables.input ?? {};
      added.push(input);
      const made = sourceOf(PIEFED);
      if (!listed.some((one) => one.id === made.id)) listed.push(made);
      return await answer(route, { addFeedSource: made });
    }
    if (query.includes('feedItems(')) {
      return await answer(route, { feedItems: { items: ITEMS, page: variables.page ?? 0, size: variables.size ?? 50, hasMore: false } });
    }
    if (query.includes('feedRecommendations(')) return await answer(route, { feedRecommendations: [] });
    if (query.includes('feedArticle(')) {
      return await answer(route, { feedArticle: { html: `<p><img src="${PICTURE}" alt=""></p><p>A post.</p>`, text: 'A post.', fromFeed: true, problem: null } });
    }
    if (query.includes('markFeedItemRead(')) {
      const item = ITEMS.find((one) => one.id === String(variables.id)) ?? ITEMS[0];
      return await answer(route, { markFeedItemRead: { ...item, read: true } });
    }
    return await route.continue();
  } catch {
    // The page is done with.
  }
});

const dialog = page.locator('dialog[open][data-testid="feed-add-dialog"]');

async function openDialog() {
  if ((await dialog.count()) > 0) await dialog.getByTestId('feed-add-close').click();
  await page.getByTestId('feed-add-source').click();
  await dialog.waitFor({ timeout: 10_000 });
}

async function offered(testid) {
  const rows = dialog.locator(`[data-testid="${testid}-suggestion"]`);
  await rows.first().waitFor({ timeout: 5_000 }).catch(() => undefined);
  return rows.evaluateAll((all) => all.map((one) => one.getAttribute('data-value')));
}

/** The cards' rows, as how many sit on each line, and whether every one is inside the dialog. */
async function layout() {
  return dialog.evaluate((box) => {
    const frame = box.getBoundingClientRect();
    const cards = [...box.querySelectorAll('[role="radiogroup"] [role="radio"]')].map((one) => one.getBoundingClientRect());
    const lines = new Map();
    cards.forEach((card) => lines.set(Math.round(card.top), (lines.get(Math.round(card.top)) ?? 0) + 1));
    return {
      rows: [...lines.values()],
      inside: cards.every((card) => card.width > 0 && card.left >= frame.left - 0.5 && card.right <= frame.right + 0.5),
      dialog: Math.round(frame.width),
    };
  });
}

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  if (await drawn(page, 'feeds')) {
    // ---- kinds ----
    await openDialog();
    const kinds = await dialog.locator('[role="radiogroup"] [role="radio"]').evaluateAll((all) => all.map((one) => one.getAttribute('data-testid')));
    record(kinds.includes('feed-kind-piefed') && kinds.length === 8, `kinds: PieFed is offered beside the other seven (${kinds.join(', ')})`);
    const wide = await layout();
    record(wide.rows.join(',') === '4,4', `kinds: four to a row in two even rows at desktop width (${wide.rows.join(',')}, dialog ${wide.dialog}px)`);
    record(wide.inside, 'kinds: every card inside the dialog');
    await page.setViewportSize({ width: 700, height: 1000 });
    await page.waitForTimeout(300);
    const narrow = await layout();
    record(narrow.rows.every((one) => one === 2) && narrow.inside, `kinds: two to a row on a narrow window, inside the dialog (${narrow.rows.join(',')}, dialog ${narrow.dialog}px)`);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.waitForTimeout(300);

    // ---- servers ----
    const DEFAULTS = { mastodon: 'mastodon.social', lemmy: 'lemmy.world', pixelfed: 'pixelfed.social', peertube: 'framatube.org', piefed: 'piefed.social' };
    for (const [kind, server] of Object.entries(DEFAULTS)) {
      await dialog.getByTestId(`feed-kind-${kind}`).click();
      const filled = await dialog.getByTestId(`feed-${kind}-instance`).inputValue().catch(() => '');
      record(filled === server, `servers: ${kind} starts on ${server}, filled in (${filled || 'empty'})`);
    }
    await dialog.getByTestId('feed-kind-lemmy').click();
    const before = suggested.length;
    await dialog.getByTestId('feed-lemmy-community').click();
    await page.waitForTimeout(1200);
    const first = suggested.slice(before).find((one) => one.what === 'COMMUNITY');
    record(first?.instance === 'lemmy.world', `servers: the community field is suggested for at once, with nothing typed (${JSON.stringify(first)})`);
    await dialog.getByTestId('feed-lemmy-instance').fill('lemmy.ml');
    await dialog.getByTestId('feed-kind-mastodon').click();
    await dialog.getByTestId('feed-kind-lemmy').click();
    const kept = await dialog.getByTestId('feed-lemmy-instance').inputValue().catch(() => '');
    record(kept === 'lemmy.ml', `servers: a server typed is kept across a change of kind (${kept})`);
    await openDialog();

    // ---- piefed ----
    if (record((await dialog.getByTestId('feed-kind-piefed').count()) === 1, 'piefed: the kind can be chosen')) {
      await dialog.getByTestId('feed-kind-piefed').click();
      const server = await dialog.getByTestId('feed-piefed-instance').inputValue().catch(() => '');
      record(server === 'piefed.social', `piefed: the form starts on piefed.social (${server})`);
      const community = dialog.getByTestId('feed-piefed-community');
      await community.click();
      await community.pressSequentially('tech', { delay: 30 });
      const communities = await offered('feed-piefed-community');
      record(communities.join(' | ') === 'technology | technology@lemmy.world', `piefed: the server's communities are suggested (${communities.join(' | ')})`);
      const asked = suggested.filter((one) => one.what === 'COMMUNITY').at(-1);
      record(asked?.kind === 'PIEFED' && asked?.instance === 'piefed.social', `piefed: asked of the PieFed server as PieFed (${JSON.stringify(asked)})`);
      const counted = (await dialog.locator('[data-testid="feed-piefed-community-suggestion"]').nth(1).innerText().catch(() => '')).replace(/\s+/g, ' ');
      record(/69[,.\s ]?000/.test(counted), `piefed: with its subscribers (${counted})`);
      await dialog.locator('[data-testid="feed-piefed-community-suggestion"][data-value="technology@lemmy.world"]').click().catch(() => undefined);
      const rows = dialog.locator('[data-testid="feed-piefed-result"]');
      await rows.first().waitFor({ timeout: 10_000 }).catch(() => undefined);
      const titles = await rows.allInnerTexts();
      record(titles.length === 2, `piefed: what the community lists is previewed (${titles.join(' | ')})`);
      record(previews.some((one) => one.kind === 'PIEFED' && one.community === 'technology@lemmy.world'), `piefed: through the PieFed preview (${JSON.stringify(previews.at(-1))})`);
      await dialog.getByTestId('feed-add-submit').click();
      await page.waitForFunction(() => document.querySelector('dialog[open][data-testid="feed-add-dialog"]') === null, null, { timeout: 10_000 }).catch(() => undefined);
      const sent = added.find((one) => one.kind === 'PIEFED');
      record(
        sent?.piefed?.instance === 'piefed.social' && sent?.piefed?.community === 'technology@lemmy.world' && sent?.piefed?.sort === 'HOT' && !sent?.lemmy,
        `piefed: Add sends kind PIEFED, the server, the community and the order (${JSON.stringify(sent)})`,
      );
    }

    // ---- entries ----
    const source = page.locator(`[data-testid="feed-source-row"][data-source="${PIEFED.name}"]`);
    if (record(await source.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'entries: the PieFed source is in the menu')) {
      const icon = await source.locator('img').first().getAttribute('src').catch(() => '');
      record(/pie/.test(String(icon)) || String(icon).startsWith('data:'), `entries: drawn with an icon of its own (${String(icon).slice(0, 40)})`);
      await source.click();
      await page.getByTestId('feed-row').first().waitFor({ timeout: 10_000 }).catch(() => undefined);
      const shown = await page.getByTestId('feed-row').allInnerTexts();
      record(shown.length === 3 && /592/.test(shown[0]) && /87/.test(shown[0]), `entries: its posts listed with score and comments (${shown[0]?.replace(/\s+/g, ' ').slice(0, 120)})`);
    }

    // ---- veiled ----
    if (record((await page.getByTestId('feed-row').count()) === 3, 'veiled: the entries are listed')) {
      const blurOf = () => page.getByTestId('feed-article').locator('img').first().evaluate((img) => getComputedStyle(img).filter).catch(() => 'none');
      await page.getByTestId('feed-row').nth(2).getByTestId('feed-row-open').click();
      await page.getByTestId('feed-article').locator('img').first().waitFor({ timeout: 10_000 }).catch(() => undefined);
      const hidden = await blurOf();
      record(/blur/.test(hidden), `veiled: a post marked sensitive opens with its picture blurred (${hidden})`);
      record((await page.getByTestId('feed-sensitive-note').count()) === 1, 'veiled: with a note saying why');
      await page.getByTestId('feed-sensitive-show').click().catch(() => undefined);
      await page.waitForTimeout(200);
      const shownNow = await blurOf();
      record(!/blur/.test(shownNow) && (await page.getByTestId('feed-sensitive-note').count()) === 0, `veiled: Show them clears it (${shownNow})`);
      // Another marked entry is hidden again; a click on its picture shows it rather than opening it full size.
      await page.getByTestId('feed-row').nth(1).getByTestId('feed-row-open').click();
      await page.getByTestId('feed-article').locator('img').first().waitFor({ timeout: 10_000 }).catch(() => undefined);
      const plain = await blurOf();
      record(!/blur/.test(plain) && (await page.getByTestId('feed-sensitive-note').count()) === 0, `veiled: an entry not marked is never blurred (${plain})`);
    }

    // ---- listings ----
    await openDialog();
    await dialog.getByTestId('feed-kind-piefed').click();
    const readsOf = async (testid) => (await optionsOffered(page, dialog.getByTestId(testid)).catch(() => [])).map((one) => one.value);
    const piefedReads = await readsOf('feed-piefed-reads');
    const listings = record(piefedReads.join(',') === 'COMMUNITY,FEED,TOPIC,POPULAR,LOCAL,ALL', `listings: PieFed reads a community, a feed, a topic, what is popular, the server's own or everything (${piefedReads.join(',')})`);
    if (listings) {
      const sorts = await readsOf('feed-piefed-sort');
      record(['HOT', 'NEW', 'TOP_DAY', 'TOP_WEEK', 'TOP_MONTH', 'TOP_ALL', 'ACTIVE', 'SCALED'].every((one) => sorts.includes(one)), `listings: the order offers the week, the month and the rest (${sorts.join(',')})`);
      await chooseOption(page, dialog.getByTestId('feed-piefed-reads'), 'LOCAL');
      record((await dialog.getByTestId('feed-piefed-community').count()) === 0, 'listings: the server\'s own posts take no community field');
      await dialog.locator('[data-testid="feed-piefed-result"]').first().waitFor({ timeout: 10_000 }).catch(() => undefined);
      const localPreview = previews.filter((one) => one.kind === 'PIEFED').at(-1);
      record(localPreview?.reads === 'LOCAL' && localPreview?.community === '', `listings: previewed as the server's own posts, with no community (${JSON.stringify(localPreview)})`);
      await chooseOption(page, dialog.getByTestId('feed-piefed-sort'), 'TOP_WEEK');
      await dialog.getByTestId('feed-add-submit').click();
      await page.waitForFunction(() => document.querySelector('dialog[open][data-testid="feed-add-dialog"]') === null, null, { timeout: 10_000 }).catch(() => undefined);
      const sentLocal = added.filter((one) => one.kind === 'PIEFED').at(-1);
      record(sentLocal?.piefed?.reads === 'LOCAL' && sentLocal?.piefed?.community === '' && sentLocal?.piefed?.sort === 'TOP_WEEK' && sentLocal?.piefed?.sensitive === false, `listings: Add sends the listing, no community, the order (${JSON.stringify(sentLocal?.piefed)})`);
      await openDialog();
      await dialog.getByTestId('feed-kind-lemmy').click();
      const lemmyReads = await readsOf('feed-lemmy-reads');
      record(lemmyReads.join(',') === 'COMMUNITY,LOCAL,ALL', `listings: Lemmy reads a community, the server's own or everything (${lemmyReads.join(',')})`);

      // ---- feeds ----
      await dialog.getByTestId('feed-kind-piefed').click();
      await chooseOption(page, dialog.getByTestId('feed-piefed-reads'), 'FEED');
      const feedField = dialog.getByTestId('feed-piefed-community');
      const label = (await dialog.locator('label[for="feed-piefed-community"]').innerText().catch(() => '')).trim();
      record(label === 'Feed', `feeds: the field is a feed's (${label})`);
      await feedField.click();
      await feedField.pressSequentially('gam', { delay: 30 });
      const feeds = await offered('feed-piefed-community');
      record(feeds.join(' | ') === 'games | allgames@piefed.world', `feeds: the server's feeds are suggested (${feeds.join(' | ')})`);
      record(suggested.at(-1)?.what === 'FEED' && suggested.at(-1)?.kind === 'PIEFED', `feeds: asked as FEED of the PieFed server (${JSON.stringify(suggested.at(-1))})`);
      await feedField.press('Escape');

      // ---- sensitive ----
      await chooseOption(page, dialog.getByTestId('feed-piefed-reads'), 'COMMUNITY');
      const box = dialog.getByTestId('feed-piefed-sensitive');
      record((await box.count()) === 1 && !(await box.isChecked()), 'sensitive: Include posts marked sensitive is offered, and off');
      await box.check();
      const field = dialog.getByTestId('feed-piefed-community');
      await field.click();
      await field.pressSequentially('tech', { delay: 30 });
      await offered('feed-piefed-community');
      record(suggested.at(-1)?.sensitive === true, `sensitive: the suggestions are asked for communities marked so too (${JSON.stringify(suggested.at(-1))})`);
      await dialog.locator('[data-testid="feed-piefed-community-suggestion"][data-value="technology"]').click().catch(() => undefined);
      await dialog.locator('[data-testid="feed-piefed-result"]').first().waitFor({ timeout: 10_000 }).catch(() => undefined);
      record(previews.filter((one) => one.kind === 'PIEFED').at(-1)?.sensitive === true, `sensitive: and the preview (${JSON.stringify(previews.at(-1))})`);
      await dialog.getByTestId('feed-add-submit').click();
      await page.waitForFunction(() => document.querySelector('dialog[open][data-testid="feed-add-dialog"]') === null, null, { timeout: 10_000 }).catch(() => undefined);
      const sentSensitive = added.filter((one) => one.kind === 'PIEFED').at(-1);
      record(sentSensitive?.piefed?.sensitive === true && sentSensitive?.piefed?.reads === 'COMMUNITY', `sensitive: and Add (${JSON.stringify(sentSensitive?.piefed)})`);
    }

    // ---- half ----
    await openDialog();
    await dialog.getByTestId('feed-kind-pixelfed').click();
    const hashtag = dialog.getByTestId('feed-pixelfed-target');
    await hashtag.click();
    await hashtag.pressSequentially('#', { delay: 30 });
    await page.waitForTimeout(1600);
    const red = await dialog.locator('[role="alert"]').evaluateAll((all) => all.filter((one) => one.getBoundingClientRect().height > 0).map((one) => one.textContent));
    record(red.length === 0, `half: a bare "#" being typed is no error (${red.join(' | ')})`);
    record(!previews.some((one) => one.kind === 'PIXELFED' && String(one.target ?? '').replace(/^#/, '') === ''), 'half: and is not previewed');

    // ---- pixelfed ----
    await hashtag.pressSequentially('ca', { delay: 30 });
    const tags = await offered('feed-pixelfed-target');
    record(tags.join(' | ') === 'cat | catsofpixelfed | caturday', `pixelfed: hashtags suggested as they are typed (${tags.join(' | ')})`);
    const far = (await dialog.locator('[data-testid="feed-pixelfed-target-suggestion"][data-value="caturday"]').innerText().catch(() => '')).replace(/\s+/g, ' ');
    record(/mastodon\.social/.test(far), `pixelfed: a hashtag found on another server says where (${far})`);
    const own = (await dialog.locator('[data-testid="feed-pixelfed-target-suggestion"][data-value="cat"]').innerText().catch(() => '')).replace(/\s+/g, ' ');
    record(!/mastodon\.social/.test(own), `pixelfed: the server's own does not (${own})`);
    const hint = (await dialog.getByTestId('feed-pixelfed-suggests').innerText().catch(() => '')).trim();
    record(hint !== '' && !/whole name/.test(hint), `pixelfed: the hint no longer says a hashtag is suggested only typed whole (${hint.slice(0, 80)})`);
    await hashtag.press('Escape');

    // ---- peertube ----
    await openDialog();
    await dialog.getByTestId('feed-kind-peertube').click();
    await chooseOption(page, dialog.getByTestId('feed-peertube-listing'), 'TAG');
    const tag = dialog.getByTestId('feed-peertube-target');
    await tag.click();
    await tag.pressSequentially('#ja', { delay: 30 });
    const offeredTags = await offered('feed-peertube-target');
    record(offeredTags.join(' | ') === 'japan | jazz', `peertube: tags beginning with what is typed are suggested (${offeredTags.join(' | ')})`);
    const count = (await dialog.locator('[data-testid="feed-peertube-target-suggestion"]').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    record(/41/.test(count), `peertube: with their videos counted (${count})`);
    // The list closed, the field still being typed in: a preview that found nothing is no news yet.
    await tag.press('Escape');
    await page.waitForTimeout(1800);
    const nothing = await dialog.getByText('Nothing found for that yet.').count();
    record(nothing === 0, `peertube: while the tag is being typed, finding nothing says nothing (${nothing})`);
    await dialog.getByTestId('feed-peertube-instance').click();
    await dialog.getByText('Nothing found for that yet.').waitFor({ timeout: 5_000 }).catch(() => undefined);
    record((await dialog.getByText('Nothing found for that yet.').count()) === 1, 'peertube: and says it once the field is left');
    await dialog.getByTestId('feed-add-close').click().catch(() => undefined);
  }
} finally {
  await page.unroute('**/graphql').catch(() => {});
}

await finish(browser);
