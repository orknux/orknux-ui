/**
 * Mastodon and Lemmy as feed sources, and Reddit no longer one.
 *
 *   kinds     - Add a source offers Mastodon and Lemmy, and Reddit no more;
 *               every kind's card inside the dialog
 *   mastodon  - a server and a hashtag typed, the server's hashtags offered
 *               as it is typed and one picked with the mouse, what it lists
 *               now drawn under them, and Add sending the server, the
 *               timeline and the hashtag
 *   members   - a timeline the server keeps to signed-in accounts: the
 *               refusal said once, not under the server and again when Add
 *               is refused for the same reason, with the server's own words
 *               in its tooltip
 *   lemmy     - a server chosen, its biggest communities offered on an empty
 *               field and the ones matching what is typed after, one taken
 *               with the keyboard and Escape putting the list away without
 *               closing the dialog; then Top today, previewed, and Add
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
/** Every suggestion question the fields asked: what, on which server, after what. */
const suggested = [];
/** What the server says of a timeline it keeps to signed-in accounts, as a refusal. */
const MEMBERS_ONLY = {
  message: 'closed.social shows this timeline only to accounts signed in to it. A hashtag or an account\'s posts can be read there instead.',
  extensions: { code: 'FediverseMembersOnly', arguments: { server: 'closed.social', detail: 'closed.social answered 422: This method requires an authenticated user' } },
};
const refuse = (route, error) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: null, errors: [error] }) });

/** What a server would suggest, narrowed by what is typed, as the server narrows it. */
function suggestionsFor({ what, prefix }) {
  const typed = String(prefix ?? '').replace(/^[#@!]/, '').toLowerCase();
  const all = what === 'COMMUNITY'
    ? [
        { value: 'technology', title: 'Technology', followers: 91527, uses: null },
        { value: 'linux@lemmy.ml', title: 'Linux', followers: 69493, uses: null },
        { value: 'world', title: 'World News', followers: 50000, uses: null },
      ]
    : what === 'HASHTAG'
    ? [
        { value: 'rust', title: null, followers: null, uses: 270 },
        { value: 'rustlang', title: null, followers: null, uses: 126 },
      ]
    : [];
  return typed === '' ? all : all.filter((one) => one.value.toLowerCase().includes(typed) || (one.title ?? '').toLowerCase().includes(typed));
}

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
    if (query.includes('feedFediverseSuggestions(')) {
      suggested.push(variables);
      return await answer(route, { feedFediverseSuggestions: suggestionsFor(variables) });
    }
    if (query.includes('feedMastodonPreview(')) {
      previews.push({ kind: 'MASTODON', ...variables.mastodon });
      if (variables.mastodon?.timeline === 'LOCAL') return await refuse(route, MEMBERS_ONLY);
      return await answer(route, { feedMastodonPreview: RESULTS('Toot') });
    }
    if (query.includes('feedLemmyPreview(')) {
      previews.push({ kind: 'LEMMY', ...variables.lemmy });
      return await answer(route, { feedLemmyPreview: RESULTS('Post') });
    }
    if (query.includes('addFeedSource(')) {
      const input = variables.input ?? {};
      if (input.mastodon?.timeline === 'LOCAL') return await refuse(route, MEMBERS_ONLY);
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

/** The values a field's suggestion list offers, once it offers any. */
async function offered(dialog, testid) {
  const rows = dialog.locator(`[data-testid="${testid}-suggestion"]`);
  await rows.first().waitFor({ timeout: 5_000 }).catch(() => undefined);
  return rows.evaluateAll((all) => all.map((one) => one.getAttribute('data-value')));
}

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
      const hashtag = dialog.getByTestId('feed-mastodon-target');
      await hashtag.click();
      await hashtag.pressSequentially('#rus', { delay: 40 });
      const tags = await offered(dialog, 'feed-mastodon-target');
      record(tags.join(' | ') === 'rust | rustlang', `mastodon: the server's hashtags are offered as one is typed (${tags.join(' | ')})`);
      const tagAsked = suggested.filter((one) => one.what === 'HASHTAG').at(-1);
      record(tagAsked?.instance === 'mastodon.social' && tagAsked?.prefix === '#rus', `mastodon: they are asked of the server for what is typed (${JSON.stringify(tagAsked)})`);
      // Debounced: three letters typed quickly are not three questions.
      const tagQuestions = suggested.filter((one) => one.what === 'HASHTAG').length;
      record(tagQuestions >= 1 && tagQuestions <= 2, `mastodon: typing is asked about after a pause, not per letter (${tagQuestions} asked)`);
      const uses = (await dialog.locator('[data-testid="feed-mastodon-target-suggestion"]').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
      record(uses.includes('270'), `mastodon: a hashtag says how much it is used (${uses})`);
      await dialog.locator('[data-testid="feed-mastodon-target-suggestion"][data-value="rust"]').click().catch(() => undefined);
      record((await hashtag.inputValue()) === 'rust', `mastodon: picking one with the mouse fills the field (${await hashtag.inputValue()})`);
      record(tags.length > 0 && (await dialog.getByTestId('feed-mastodon-target-suggestions').count()) === 0, 'mastodon: and puts the list away');
      const titles = await previewed('feed-mastodon');
      record(titles.join(' | ') === 'Toot First | Toot Second | Toot Third', `mastodon: what the hashtag lists now is drawn (${titles.join(' | ')})`);
      const asked = previews.filter((one) => one.kind === 'MASTODON').at(-1);
      record(asked?.instance === 'mastodon.social' && asked?.timeline === 'TAG' && asked?.target === 'rust', `mastodon: the preview asks for the server and the hashtag (${JSON.stringify(asked)})`);
      await dialog.getByTestId('feed-add-submit').click();
      await page.waitForFunction(() => document.querySelector('dialog[open][data-testid="feed-add-dialog"]') === null, null, { timeout: 10_000 }).catch(() => undefined);
      const sent = added.find((one) => one.kind === 'MASTODON');
      record(
        sent?.mastodon?.instance === 'mastodon.social' && sent?.mastodon?.timeline === 'TAG' && sent?.mastodon?.target === 'rust',
        `mastodon: Add sends the server, the timeline and the hashtag (${JSON.stringify(sent?.mastodon)})`,
      );
    }

    // ---- members ----
    if ((await dialog.count()) > 0) await dialog.getByTestId('feed-add-close').click();
    await page.getByTestId('feed-add-source').click();
    await dialog.waitFor({ timeout: 10_000 });
    if ((await dialog.getByTestId('feed-kind-mastodon').count()) === 1) {
      await dialog.getByTestId('feed-kind-mastodon').click();
      await dialog.getByTestId('feed-mastodon-instance').fill('closed.social');
      await chooseOption(page, dialog.getByTestId('feed-mastodon-timeline'), 'LOCAL');
      const problem = dialog.getByTestId('feed-mastodon-problem');
      await problem.waitFor({ timeout: 10_000 }).catch(() => undefined);
      await dialog.getByTestId('feed-add-submit').click();
      // Long enough for the refused Add to have drawn whatever it draws.
      await page.waitForTimeout(800);
      const said = await dialog.locator('[role="alert"]').evaluateAll((all) =>
        all.filter((one) => one.getBoundingClientRect().height > 0 && (one.textContent ?? '').includes('shows this timeline only to accounts signed in')).length,
      );
      record(said === 1, `members: a timeline kept to signed-in accounts is said once, not twice (${said} times)`);
      const tooltip = (await problem.getAttribute('title').catch(() => null)) ?? '';
      record(tooltip.includes('answered 422'), `members: the server's own words are in its tooltip, not the sentence (${tooltip})`);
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
      const community = dialog.getByTestId('feed-lemmy-community');
      await community.click();
      const top = await offered(dialog, 'feed-lemmy-community');
      record(top.join(' | ') === 'technology | linux@lemmy.ml | world', `lemmy: an empty field offers the server's biggest communities (${top.join(' | ')})`);
      // Drawn over the dialog, not inside it: the dialog scrolls, and a list hung in it was cut off at its edge -
      // on a window as short as a laptop's.
      await page.setViewportSize({ width: 1280, height: 950 });
      await page.waitForTimeout(400);
      const whole = await page.evaluate(() => {
        const list = document.querySelector('dialog[open] [data-testid="feed-lemmy-community-suggestions"]');
        if (list === null) return null;
        // Whatever box scrolls or hides overflow around it cuts it off where the list is longer than the room left in
        // that box - unless the list is fixed to the window, which no such box clips.
        const fixed = getComputedStyle(list).position === 'fixed';
        const clippers = [];
        for (let up = list.parentElement; up !== null; up = up.parentElement) {
          const style = getComputedStyle(up);
          if (['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowY)) clippers.push(up.tagName.toLowerCase());
        }
        return { fixed, clippers };
      });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.waitForTimeout(300);
      record(whole !== null && (whole.fixed || whole.clippers.length === 0), `lemmy: the list is drawn over the dialog, where its scrolling cannot cut it off (${JSON.stringify(whole)})`);
      await community.pressSequentially('tec', { delay: 40 });
      await page.waitForFunction(() => document.querySelectorAll('dialog[open] [data-testid="feed-lemmy-community-suggestion"]').length === 1, null, { timeout: 5_000 }).catch(() => undefined);
      const matching = await offered(dialog, 'feed-lemmy-community');
      record(matching.join(' | ') === 'technology', `lemmy: typing narrows them to what matches (${matching.join(' | ')})`);
      // A half-typed name is not looked up while it is being picked: it could only say the community does not exist.
      await page.waitForTimeout(1_500);
      record(!previews.some((one) => one.kind === 'LEMMY' && one.community === 'tec'), `lemmy: nothing is previewed while the list is open (${JSON.stringify(previews.filter((one) => one.kind === 'LEMMY'))})`);
      const communityAsked = suggested.filter((one) => one.what === 'COMMUNITY').at(-1);
      record(communityAsked?.instance === 'lemmy.world' && communityAsked?.prefix === 'tec', `lemmy: asked of the server chosen, for what is typed (${JSON.stringify(communityAsked)})`);
      const row = (await dialog.locator('[data-testid="feed-lemmy-community-suggestion"]').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
      record(row.includes('Technology') && /91[,. ]?527/.test(row), `lemmy: a community shows its title and subscribers (${row})`);
      await community.press('Escape');
      record((await dialog.getByTestId('feed-lemmy-community-suggestions').count()) === 0 && (await dialog.count()) === 1, 'lemmy: Escape puts the list away and leaves the dialog open');
      // Where Escape closed the dialog, it is opened again on the same fields so the rest can be checked.
      if ((await dialog.count()) === 0) {
        await page.getByTestId('feed-add-source').click();
        await dialog.waitFor({ timeout: 10_000 });
        await dialog.getByTestId('feed-kind-lemmy').click();
        await dialog.getByTestId('feed-lemmy-instance').fill('lemmy.world');
        await community.fill('tec');
      }
      await community.press('ArrowDown');
      await dialog.getByTestId('feed-lemmy-community-suggestion').first().waitFor({ timeout: 5_000 }).catch(() => undefined);
      await community.press('ArrowDown');
      await community.press('Enter');
      record((await community.inputValue()) === 'technology', `lemmy: a community taken with the keyboard fills the field (${await community.inputValue()})`);
      record((await dialog.count()) === 1, 'lemmy: and Enter on a row does not submit the dialog');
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
