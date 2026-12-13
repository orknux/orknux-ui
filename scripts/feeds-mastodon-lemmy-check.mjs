/**
 * Mastodon and Lemmy as feed sources, and Reddit no longer one.
 *
 *   kinds     - Add a source offers Mastodon and Lemmy, and Reddit no more;
 *               every kind's card inside the dialog
 *   mastodon  - a server and a hashtag typed, what it lists now drawn under
 *               them, and Add sending the server, the timeline and the hashtag
 *   lemmy     - a server, a community and Top today, previewed, and Add
 *               sending them
 *   items     - a Lemmy source's posts listed with their score and comments,
 *               named after the community rather than the sites they link to
 *   reddit    - a Reddit source an older server left still in the menu, marked
 *               as failing, saying it is no longer read
 *
 * The server's answers are canned: what Mastodon and Lemmy list is their
 * servers' business and the server's own tests pin how it is read - CI cannot
 * reach either. What is asserted is what the page draws and what it sends.
 * Nothing is written.
 */
import { BASE, WORKSPACE, chooseOption, drawn, finish, open, record } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

const MASTODON = { id: '990001', name: '#rust on mastodon.social', kind: 'MASTODON', mastodon: { instance: 'https://mastodon.social', timeline: 'TAG', target: 'rust' }, lemmy: null };
const LEMMY = { id: '990002', name: '!technology@lemmy.world', kind: 'LEMMY', mastodon: null, lemmy: { instance: 'https://lemmy.world', community: 'technology', sort: 'TOP_DAY' } };
const REDDIT = {
  id: '990003', name: 'r/LocalLLaMA', kind: 'REDDIT', mastodon: null, lemmy: null,
  // What an older server left on it: the page's own words have to come from the kind, not from this.
  lastError: 'The feed answered 403 Forbidden.',
};

/** A source as the server answers one, with the fields every kind has. */
function sourceOf(given) {
  return {
    workspaceId: String(WORKSPACE), url: null, siteUrl: null, workflowId: null, workflowName: null, lastFetchedAt: new Date().toISOString(),
    lastError: null, itemCount: 2, unreadCount: 2, updateEvery: 'DEFAULT', defaultUpdateMinutes: 30, query: null, news: false, ...given,
  };
}

/** What the menu lists: the Reddit source from the start, the others once added. */
const listed = [sourceOf(REDDIT)];
const added = [];
const previews = [];

const ITEMS = [
  {
    id: '880001', sourceId: LEMMY.id, sourceName: LEMMY.name, title: 'A new model is out', link: 'https://example.invalid/model',
    summary: 'Somebody released a model.', author: '@someone@lemmy.world', imageUrl: null, publishedAt: new Date(Date.now() - 3_600_000).toISOString(),
    read: false, bookmarked: false, discussionUrl: 'https://lemmy.world/post/1', points: 120, commentCount: 33,
  },
  {
    id: '880002', sourceId: LEMMY.id, sourceName: LEMMY.name, title: 'What I run at home', link: 'https://lemmy.world/post/2',
    summary: 'Two GPUs.', author: '@other@lemmy.ml', imageUrl: null, publishedAt: new Date(Date.now() - 7_200_000).toISOString(),
    read: false, bookmarked: false, discussionUrl: 'https://lemmy.world/post/2', points: 40, commentCount: 12,
  },
];

const RESULTS = (prefix) => ['First', 'Second', 'Third'].map((word, at) => ({ title: `${prefix} ${word}`, url: `https://example.invalid/${prefix}/${at}`, snippet: null, publishedAt: null }));

const answer = (route, data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });

await page.route('**/graphql', async (route) => {
  try {
    const body = route.request().postDataJSON() ?? {};
    const query = String(body.query ?? '');
    const variables = body.variables ?? {};
    if (query.includes('feedSources(')) return await answer(route, { feedSources: listed });
    if (query.includes('feedMastodonPreview(')) {
      previews.push({ kind: 'MASTODON', ...variables.mastodon });
      return await answer(route, { feedMastodonPreview: RESULTS('Toot') });
    }
    if (query.includes('feedLemmyPreview(')) {
      previews.push({ kind: 'LEMMY', ...variables.lemmy });
      return await answer(route, { feedLemmyPreview: RESULTS('Post') });
    }
    if (query.includes('addFeedSource(')) {
      const input = variables.input ?? {};
      added.push(input);
      const made = sourceOf(input.kind === 'LEMMY' ? LEMMY : MASTODON);
      if (!listed.some((one) => one.id === made.id)) listed.push(made);
      return await answer(route, { addFeedSource: made });
    }
    if (query.includes('feedItems(')) {
      const mine = variables.sourceId === LEMMY.id || variables.sourceId == null ? ITEMS : [];
      return await answer(route, { feedItems: { items: mine, page: variables.page ?? 0, size: variables.size ?? 50, hasMore: false } });
    }
    if (query.includes('feedRecommendations(')) return await answer(route, { feedRecommendations: [] });
    return await route.continue();
  } catch {
    // The page is done with.
  }
});

/** Waits for the canned preview's rows under the fields; their titles. */
async function previewed(testid) {
  const rows = page.locator(`dialog[open] [data-testid="${testid}-result"]`);
  await rows.first().waitFor({ timeout: 10_000 }).catch(() => undefined);
  return rows.allInnerTexts();
}

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  if (await drawn(page, 'feeds')) {
    // ---- kinds ----
    await page.getByTestId('feed-add-source').click();
    const dialog = page.locator('dialog[open][data-testid="feed-add-dialog"]');
    await dialog.waitFor({ timeout: 10_000 });
    const kinds = await dialog.locator('[role="radiogroup"] [role="radio"]').evaluateAll((all) => all.map((one) => one.getAttribute('data-testid')));
    record(kinds.includes('feed-kind-mastodon'), `kinds: Mastodon is offered (${kinds.join(', ')})`);
    record(kinds.includes('feed-kind-lemmy'), 'kinds: Lemmy is offered');
    record(!kinds.includes('feed-kind-reddit'), 'kinds: Reddit is not offered any more');
    const inside = await dialog.evaluate((box) => {
      const frame = box.getBoundingClientRect();
      return [...box.querySelectorAll('[role="radio"]')].every((one) => {
        const card = one.getBoundingClientRect();
        return card.width > 0 && card.left >= frame.left - 0.5 && card.right <= frame.right + 0.5;
      });
    });
    record(inside, 'kinds: every kind’s card is inside the dialog');

    // ---- mastodon ----
    const mastodonKind = dialog.getByTestId('feed-kind-mastodon');
    if (record((await mastodonKind.count()) === 1, 'mastodon: the kind can be chosen')) {
      await mastodonKind.click();
      await dialog.getByTestId('feed-mastodon-instance').fill('mastodon.social');
      await dialog.getByTestId('feed-mastodon-target').fill('#rust');
      const titles = await previewed('feed-mastodon');
      record(titles.join(' | ') === 'Toot First | Toot Second | Toot Third', `mastodon: what the hashtag lists now is drawn (${titles.join(' | ')})`);
      const asked = previews.filter((one) => one.kind === 'MASTODON').at(-1);
      record(asked?.instance === 'mastodon.social' && asked?.timeline === 'TAG' && asked?.target === '#rust', `mastodon: the preview asks for the server and the hashtag (${JSON.stringify(asked)})`);
      await dialog.getByTestId('feed-add-submit').click();
      await page.waitForFunction(() => document.querySelector('dialog[open][data-testid="feed-add-dialog"]') === null, null, { timeout: 10_000 }).catch(() => undefined);
      const sent = added.find((one) => one.kind === 'MASTODON');
      record(
        sent?.mastodon?.instance === 'mastodon.social' && sent?.mastodon?.timeline === 'TAG' && sent?.mastodon?.target === '#rust',
        `mastodon: Add sends the server, the timeline and the hashtag (${JSON.stringify(sent?.mastodon)})`,
      );
    }

    // ---- lemmy ----
    // A dialog left open - a kind that was not there to choose - is closed first.
    if ((await dialog.count()) > 0) await dialog.getByTestId('feed-add-close').click();
    await page.getByTestId('feed-add-source').click();
    await dialog.waitFor({ timeout: 10_000 });
    const lemmyKind = dialog.getByTestId('feed-kind-lemmy');
    if (record((await lemmyKind.count()) === 1, 'lemmy: the kind can be chosen')) {
      await lemmyKind.click();
      await dialog.getByTestId('feed-lemmy-instance').fill('lemmy.world');
      await dialog.getByTestId('feed-lemmy-community').fill('technology');
      await chooseOption(page, dialog.getByTestId('feed-lemmy-sort'), 'TOP_DAY');
      const titles = await previewed('feed-lemmy');
      record(titles.join(' | ') === 'Post First | Post Second | Post Third', `lemmy: what the community lists now is drawn (${titles.join(' | ')})`);
      await page.waitForTimeout(1200);
      const asked = previews.filter((one) => one.kind === 'LEMMY').at(-1);
      record(asked?.community === 'technology' && asked?.sort === 'TOP_DAY', `lemmy: the preview asks for the community, top today (${JSON.stringify(asked)})`);
      await dialog.getByTestId('feed-add-submit').click();
      await page.waitForFunction(() => document.querySelector('dialog[open][data-testid="feed-add-dialog"]') === null, null, { timeout: 10_000 }).catch(() => undefined);
      const sent = added.find((one) => one.kind === 'LEMMY');
      record(
        sent?.lemmy?.instance === 'lemmy.world' && sent?.lemmy?.community === 'technology' && sent?.lemmy?.sort === 'TOP_DAY',
        `lemmy: Add sends the server, the community and the order (${JSON.stringify(sent?.lemmy)})`,
      );
    }

    if ((await dialog.count()) > 0) await dialog.getByTestId('feed-add-close').click();

    // ---- items ----
    const row = page.locator(`[data-testid="feed-source-row"][data-source="${LEMMY.name}"]`);
    if (record(await row.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'items: the Lemmy source is in the menu')) {
      await row.click();
      const rows = page.getByTestId('feed-row');
      await rows.first().waitFor({ timeout: 10_000 }).catch(() => undefined);
      const titles = await page.getByTestId('feed-row-title').allInnerTexts();
      record(titles.join(' | ') === 'A new model is out | What I run at home', `items: the posts are listed (${titles.join(' | ')})`);
      const scores = (await page.getByTestId('feed-row-score').allInnerTexts()).map((one) => one.replace(/\s+/g, ' ').trim());
      record(scores[0] === '▲ 120 33' && scores[1] === '▲ 40 12', `items: each with its score and comments (${scores.join(' | ')})`);
      const named = await page.getByTestId('feed-row-source').allInnerTexts();
      record(named.every((one) => one === LEMMY.name), `items: named after the community, not the site linked (${named.join(' | ')})`);
    }

    // ---- reddit ----
    const reddit = page.locator(`[data-testid="feed-source-row"][data-source="${REDDIT.name}"]`);
    if (record((await reddit.count()) === 1, 'reddit: the Reddit source an older server left is still in the menu')) {
      record((await reddit.getByTestId('feed-source-failed').count()) === 1, 'reddit: marked as not read');
      const said = (await reddit.getAttribute('title')) ?? '';
      record(said.includes('Reddit is no longer read') && said.includes('The items this source read stay'), `reddit: it says it is no longer read (${said.split('\n')[0].slice(0, 80)})`);
    }
  }
} finally {
  await page.unroute('**/graphql').catch(() => {});
}

await finish(browser);
