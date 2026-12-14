/**
 * Pixelfed and PeerTube as feed sources.
 *
 *   kinds     - Add a source offers Pixelfed and PeerTube, each card inside
 *               the dialog
 *   pixelfed  - the form starts on pixelfed.social, offers a hashtag or an
 *               account and says plainly why not the timelines; a hashtag
 *               typed is suggested by the Pixelfed server (asked as PIXELFED),
 *               what it lists drawn under it, and Add sending the server, TAG
 *               and the hashtag
 *   members   - a server that keeps its hashtags to signed-in accounts: said
 *               once, with an account suggested instead
 *   peertube  - the form starts on framatube.org with the server's own
 *               videos; a channel chosen, the server's channels suggested
 *               (asked as PEERTUBE), a tag offered with its videos counted, and
 *               Add sending the server, CHANNEL and the channel
 *   photos    - a Pixelfed source's entries each drawn with their photo beside
 *               the title; opened, every photo of the post in the pane with its
 *               description as alt text, at full brightness in the light theme
 *               too (the theme's rule darkening icons used to reach them)
 *   videos    - a PeerTube source's entries drawn with their thumbnails, the
 *               pane showing the thumbnail and a Watch link to the video's page
 *               and no frame
 *
 * The server's answers are canned: what the servers list is theirs, and the
 * server's own tests (FeedPixelfedPeertubeTest) pin how it is read - CI cannot
 * reach them. What is asserted is what the page draws and what it sends.
 * Nothing is written.
 */
import { BASE, WORKSPACE, chooseOption, drawn, finish, open, record, selectControl } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

const PIXELFED = {
  id: '990011', name: '#photography on pixelfed.social', kind: 'PIXELFED',
  mastodon: null, lemmy: null, peertube: null, pixelfed: { instance: 'https://pixelfed.social', timeline: 'TAG', target: 'photography' },
};
const PEERTUBE = {
  id: '990012', name: 'framasoft_videos@framatube.org', kind: 'PEERTUBE',
  mastodon: null, lemmy: null, pixelfed: null, peertube: { instance: 'https://framatube.org', listing: 'CHANNEL', target: 'framasoft_videos' },
};

/** A source as the server answers one, with the fields every kind has. */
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
const MEMBERS_ONLY = {
  message: 'pxlmo.com shows its hashtags only to accounts signed in to it. An account\'s posts can be read there instead.',
  extensions: { code: 'FediverseHashtagMembersOnly', arguments: { server: 'pxlmo.com', detail: 'pxlmo.com answered 403' } },
};
const refuse = (route, error) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: null, errors: [error] }) });
const answer = (route, data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });

/** A grey square as a data address, so the pictures load without the network. */
const PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#9a9a9a"/></svg>')}`;

function suggestionsFor({ what, prefix, kind }) {
  const typed = String(prefix ?? '').replace(/^[#@!]/, '').toLowerCase();
  if (kind === 'PIXELFED' && what === 'HASHTAG' && typed !== '') return [{ value: 'photography', title: null, followers: null, uses: null, videos: null }];
  if (kind === 'PEERTUBE' && what === 'CHANNEL' && typed !== '') {
    return [
      { value: 'framasoft_videos', title: 'Les vidéos de Framasoft', followers: 401, uses: null, videos: null },
      { value: 'framatuto', title: 'Tutoriels', followers: 80, uses: null, videos: null },
    ];
  }
  if (kind === 'PEERTUBE' && what === 'HASHTAG' && typed !== '') return [{ value: 'linux', title: null, followers: null, uses: null, videos: 606 }];
  return [];
}

const at = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
const ITEMS = {
  [PIXELFED.id]: [
    {
      id: '880011', sourceId: PIXELFED.id, sourceName: PIXELFED.name, title: 'Morning at the lake', link: 'https://pixelfed.social/p/alice/1',
      summary: 'Morning at the lake', author: 'Alice @alice', imageUrl: PICTURE, publishedAt: at(1), read: false, bookmarked: false,
      discussionUrl: 'https://pixelfed.social/p/alice/1', points: 12, commentCount: 4,
    },
    {
      id: '880012', sourceId: PIXELFED.id, sourceName: PIXELFED.name, title: 'CW: sensitive media', link: 'https://pixelfed.social/p/bob/2',
      summary: null, author: 'Bob @bob', imageUrl: null, publishedAt: at(2), read: false, bookmarked: false,
      discussionUrl: 'https://pixelfed.social/p/bob/2', points: 3, commentCount: 0,
    },
  ],
  [PEERTUBE.id]: [
    {
      id: '880021', sourceId: PEERTUBE.id, sourceName: PEERTUBE.name, title: 'Framaspace, three years on', link: 'https://framatube.org/videos/watch/abc',
      summary: '12:34 · 151 views · A talk.', author: 'Framasoft @framasoft_videos@framatube.org', imageUrl: PICTURE, publishedAt: at(3), read: false, bookmarked: false,
      discussionUrl: 'https://framatube.org/videos/watch/abc', points: 9, commentCount: 2,
    },
  ],
};
const ARTICLES = {
  880011: `<p><a href="https://pixelfed.social/storage/lake.jpg"><img src="${PICTURE}" alt="Mist over still water"></a></p><p><a href="https://pixelfed.social/storage/heron.jpg"><img src="${PICTURE}" alt="A heron"></a></p><p>Morning at the lake</p>`,
  880021: `<p><a href="https://framatube.org/videos/watch/abc"><img src="${PICTURE}" alt="Framaspace, three years on"></a></p><p><a href="https://framatube.org/videos/watch/abc">▶ Watch on framatube.org (12:34)</a></p><p>A talk.</p>`,
};

const RESULTS = (prefix) => ['First', 'Second'].map((word, n) => ({ title: `${prefix} ${word}`, url: `https://example.invalid/${prefix}/${n}`, snippet: null, publishedAt: null }));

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
    if (query.includes('feedPixelfedPreview(')) {
      previews.push({ kind: 'PIXELFED', ...variables.pixelfed });
      if (String(variables.pixelfed?.instance ?? '').includes('pxlmo')) return await refuse(route, MEMBERS_ONLY);
      return await answer(route, { feedPixelfedPreview: RESULTS('Photo') });
    }
    if (query.includes('feedPeertubePreview(')) {
      previews.push({ kind: 'PEERTUBE', ...variables.peertube });
      return await answer(route, { feedPeertubePreview: RESULTS('Video') });
    }
    if (query.includes('addFeedSource(')) {
      const input = variables.input ?? {};
      if (String(input.pixelfed?.instance ?? '').includes('pxlmo')) return await refuse(route, MEMBERS_ONLY);
      added.push(input);
      const made = sourceOf(input.kind === 'PEERTUBE' ? PEERTUBE : PIXELFED);
      if (!listed.some((one) => one.id === made.id)) listed.push(made);
      return await answer(route, { addFeedSource: made });
    }
    if (query.includes('feedItems(')) {
      const mine = variables.sourceId == null ? [...ITEMS[PIXELFED.id], ...ITEMS[PEERTUBE.id]] : ITEMS[variables.sourceId] ?? [];
      return await answer(route, { feedItems: { items: mine, page: variables.page ?? 0, size: variables.size ?? 50, hasMore: false } });
    }
    if (query.includes('feedArticle(')) {
      const html = ARTICLES[variables.itemId] ?? '';
      return await answer(route, { feedArticle: { html, text: html.replace(/<[^>]+>/g, ' '), fromFeed: true, problem: null } });
    }
    if (query.includes('feedRecommendations(')) return await answer(route, { feedRecommendations: [] });
    if (query.includes('markFeedItem') || query.includes('FeedItemRead')) return await route.continue();
    return await route.continue();
  } catch {
    // The page is done with.
  }
});

async function offered(dialog, testid) {
  const rows = dialog.locator(`[data-testid="${testid}-suggestion"]`);
  await rows.first().waitFor({ timeout: 5_000 }).catch(() => undefined);
  return rows.evaluateAll((all) => all.map((one) => one.getAttribute('data-value')));
}

async function previewed(testid) {
  const rows = page.locator(`dialog[open] [data-testid="${testid}-result"]`);
  await rows.first().waitFor({ timeout: 10_000 }).catch(() => undefined);
  return rows.allInnerTexts();
}

const dialog = page.locator('dialog[open][data-testid="feed-add-dialog"]');

async function openDialog() {
  if ((await dialog.count()) > 0) await dialog.getByTestId('feed-add-close').click();
  await page.getByTestId('feed-add-source').click();
  await dialog.waitFor({ timeout: 10_000 });
}

async function closed() {
  await page.waitForFunction(() => document.querySelector('dialog[open][data-testid="feed-add-dialog"]') === null, null, { timeout: 10_000 }).catch(() => undefined);
}

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  if (await drawn(page, 'feeds')) {
    // ---- kinds ----
    await openDialog();
    const kinds = await dialog.locator('[role="radiogroup"] [role="radio"]').evaluateAll((all) => all.map((one) => one.getAttribute('data-testid')));
    record(kinds.includes('feed-kind-pixelfed'), `kinds: Pixelfed is offered (${kinds.join(', ')})`);
    record(kinds.includes('feed-kind-peertube'), 'kinds: PeerTube is offered');
    const inside = await dialog.evaluate((box) => {
      const frame = box.getBoundingClientRect();
      return [...box.querySelectorAll('[role="radio"]')].every((one) => {
        const card = one.getBoundingClientRect();
        return card.width > 0 && card.left >= frame.left - 0.5 && card.right <= frame.right + 0.5;
      });
    });
    record(inside, 'kinds: every kind’s card is inside the dialog');

    // ---- pixelfed ----
    if (record((await dialog.getByTestId('feed-kind-pixelfed').count()) === 1, 'pixelfed: the kind can be chosen')) {
      await dialog.getByTestId('feed-kind-pixelfed').click();
      const server = await dialog.getByTestId('feed-pixelfed-instance').inputValue();
      record(server === 'pixelfed.social', `pixelfed: the form starts on a server that answers (${server})`);
      const control = await selectControl(page, dialog.getByTestId('feed-pixelfed-timeline'));
      await control.click();
      const menu = page.locator(`[id="${await control.getAttribute('aria-controls')}"]`);
      await menu.waitFor({ timeout: 5_000 }).catch(() => undefined);
      const choices = await menu.locator('[role="option"]').evaluateAll((all) => all.map((one) => one.getAttribute('data-value')));
      await control.click();
      await menu.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined);
      record(choices.join(',') === 'TAG,ACCOUNT', `pixelfed: it offers a hashtag or an account, not the timelines (${choices.join(',')})`);
      const said = (await dialog.getByTestId('feed-pixelfed-signed-in').innerText().catch(() => '')).trim();
      record(said.includes('signed in'), `pixelfed: and says why (${said.slice(0, 70)})`);
      const tag = dialog.getByTestId('feed-pixelfed-target');
      await tag.click();
      await tag.pressSequentially('#photography', { delay: 30 });
      const tags = await offered(dialog, 'feed-pixelfed-target');
      record(tags.join(' | ') === 'photography', `pixelfed: the hashtag is suggested (${tags.join(' | ')})`);
      const tagAsked = suggested.filter((one) => one.what === 'HASHTAG').at(-1);
      record(tagAsked?.kind === 'PIXELFED' && tagAsked?.instance === 'pixelfed.social', `pixelfed: asked of the Pixelfed server as Pixelfed (${JSON.stringify(tagAsked)})`);
      await tag.press('Escape');
      const titles = await previewed('feed-pixelfed');
      record(titles.join(' | ') === 'Photo First | Photo Second', `pixelfed: what the hashtag lists now is drawn (${titles.join(' | ')})`);
      await dialog.getByTestId('feed-add-submit').click();
      await closed();
      const sent = added.find((one) => one.kind === 'PIXELFED');
      record(
        sent?.pixelfed?.instance === 'pixelfed.social' && sent?.pixelfed?.timeline === 'TAG' && sent?.pixelfed?.target === '#photography',
        `pixelfed: Add sends the server, the hashtag timeline and the hashtag (${JSON.stringify(sent?.pixelfed)})`,
      );
    }

    // ---- members ----
    await openDialog();
    if ((await dialog.getByTestId('feed-kind-pixelfed').count()) === 1) {
      await dialog.getByTestId('feed-kind-pixelfed').click();
      await dialog.getByTestId('feed-pixelfed-instance').fill('pxlmo.com');
      await dialog.getByTestId('feed-pixelfed-target').fill('cats');
      await dialog.getByTestId('feed-pixelfed-problem').waitFor({ timeout: 10_000 }).catch(() => undefined);
      await dialog.getByTestId('feed-add-submit').click();
      await page.waitForTimeout(800);
      const said = await dialog.locator('[role="alert"]').evaluateAll((all) =>
        all.filter((one) => one.getBoundingClientRect().height > 0 && (one.textContent ?? '').includes('shows its hashtags only to accounts signed in')).length,
      );
      record(said === 1, `members: a server keeping its hashtags to its members is said once (${said} times)`);
    }

    // ---- peertube ----
    await openDialog();
    if (record((await dialog.getByTestId('feed-kind-peertube').count()) === 1, 'peertube: the kind can be chosen')) {
      await dialog.getByTestId('feed-kind-peertube').click();
      const server = await dialog.getByTestId('feed-peertube-instance').inputValue();
      record(server === 'framatube.org', `peertube: the form starts on a server that answers (${server})`);
      const own = await previewed('feed-peertube');
      record(own.join(' | ') === 'Video First | Video Second', `peertube: the server's own videos are previewed at once (${own.join(' | ')})`);
      await chooseOption(page, dialog.getByTestId('feed-peertube-listing'), 'TAG');
      const tag = dialog.getByTestId('feed-peertube-target');
      await tag.click();
      await tag.pressSequentially('linux', { delay: 30 });
      await offered(dialog, 'feed-peertube-target');
      const counted = (await dialog.locator('[data-testid="feed-peertube-target-suggestion"]').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
      record(/606/.test(counted), `peertube: a tag says how many videos carry it (${counted})`);
      await tag.press('Escape');
      await chooseOption(page, dialog.getByTestId('feed-peertube-listing'), 'CHANNEL');
      const channel = dialog.getByTestId('feed-peertube-target');
      await channel.click();
      await channel.pressSequentially('frama', { delay: 30 });
      const channels = await offered(dialog, 'feed-peertube-target');
      record(channels.join(' | ') === 'framasoft_videos | framatuto', `peertube: the server's channels are suggested (${channels.join(' | ')})`);
      const asked = suggested.filter((one) => one.what === 'CHANNEL').at(-1);
      record(asked?.kind === 'PEERTUBE' && asked?.instance === 'framatube.org', `peertube: asked of the PeerTube server as PeerTube (${JSON.stringify(asked)})`);
      await dialog.locator('[data-testid="feed-peertube-target-suggestion"][data-value="framasoft_videos"]').click().catch(() => undefined);
      await page.waitForTimeout(1200);
      await dialog.getByTestId('feed-add-submit').click();
      await closed();
      const sent = added.find((one) => one.kind === 'PEERTUBE');
      record(
        sent?.peertube?.instance === 'framatube.org' && sent?.peertube?.listing === 'CHANNEL' && sent?.peertube?.target === 'framasoft_videos',
        `peertube: Add sends the server, the channel listing and the channel (${JSON.stringify(sent?.peertube)})`,
      );
    }
    if ((await dialog.count()) > 0) await dialog.getByTestId('feed-add-close').click();

    /**
     * The list is the source's once its heading names it and its rows have stopped changing: the rows of the
     * source shown before linger for a moment, and counting then counted both.
     */
    async function settled(name) {
      await page.waitForFunction((want) => document.querySelector('[data-testid="feed-heading"]')?.textContent?.trim() === want, name, { timeout: 10_000 }).catch(() => undefined);
      // The heading changes before the rows do: wait until the rows drawn are the chosen source's, not the last one's.
      const own = Object.values(ITEMS).flat().filter((one) => one.sourceName === name).map((one) => one.title);
      await page.waitForFunction((titles) => {
        const drawn = [...document.querySelectorAll('[data-testid="feed-row-title"]')].map((one) => one.textContent?.trim() ?? '');
        return drawn.length > 0 && drawn.every((one) => titles.some((title) => one.startsWith(title)));
      }, own, { timeout: 10_000 }).catch(() => undefined);
      let before = -1;
      for (let at = 0; at < 20; at += 1) {
        const now = await page.getByTestId('feed-row').count();
        if (now > 0 && now === before) break;
        before = now;
        await page.waitForTimeout(250);
      }
    }

    // ---- photos ----
    const pixelRow = page.locator(`[data-testid="feed-source-row"][data-source="${PIXELFED.name}"]`);
    if (record(await pixelRow.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'photos: the Pixelfed source is in the menu')) {
      await pixelRow.click();
      await settled(PIXELFED.name);
      const pictures = await page.getByTestId('feed-row-picture').evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().width)));
      record(pictures.length === 1 && pictures[0] > 0, `photos: the entry with a photo is drawn with it, the one behind a warning without (${pictures.join(', ')})`);
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      await page.getByTestId('feed-row-open').first().click();
      const article = page.getByTestId('feed-article');
      await article.locator('img').first().waitFor({ timeout: 10_000 }).catch(() => undefined);
      const shown = await article.locator('img').evaluateAll((all) =>
        all.map((one) => ({ alt: one.getAttribute('alt'), width: Math.round(one.getBoundingClientRect().width), filter: getComputedStyle(one).filter })),
      );
      record(shown.length === 2 && shown.every((one) => one.width > 100), `photos: every photo of the post is in the pane (${JSON.stringify(shown.map((one) => one.width))})`);
      record(shown.map((one) => one.alt).join(' | ') === 'Mist over still water | A heron', `photos: each with its description as alt text (${shown.map((one) => one.alt).join(' | ')})`);
      record(shown.length > 0 && shown.every((one) => one.filter === 'none'), `photos: at full brightness in the light theme (${shown.map((one) => one.filter).join(', ')})`);
      await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
    }

    // ---- videos ----
    const videoRow = page.locator(`[data-testid="feed-source-row"][data-source="${PEERTUBE.name}"]`);
    if (record(await videoRow.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'videos: the PeerTube source is in the menu')) {
      await videoRow.click();
      await settled(PEERTUBE.name);
      // Drawn a moment after its row: waited for, rather than counted the instant the row appears.
      await page.getByTestId('feed-row-picture').first().waitFor({ timeout: 5_000 }).catch(() => undefined);
      const pictures = await page.getByTestId('feed-row-picture').count();
      record(pictures === 1, `videos: the video is drawn with its thumbnail (${pictures} drawn, ${await page.getByTestId('feed-row').count()} rows)`);
      await page.getByTestId('feed-row-open').first().click();
      const article = page.getByTestId('feed-article');
      await article.locator('img').first().waitFor({ timeout: 10_000 }).catch(() => undefined);
      const watch = await article.locator('a', { hasText: 'Watch on framatube.org' }).getAttribute('href').catch(() => null);
      record(watch === 'https://framatube.org/videos/watch/abc', `videos: the pane links to the video's page to watch it (${watch})`);
      record((await article.locator('iframe').count()) === 0, 'videos: and frames nothing');
      // With an article open the list is narrow: the heading's pencil and bin were drawn over Auto summarize.
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.waitForTimeout(400);
      const crowded = await page.evaluate(() => {
        const box = (el) => el?.getBoundingClientRect() ?? null;
        const mine = ['feed-heading', 'feed-edit-source', 'feed-remove-source'].map((id) => box(document.querySelector(`[data-testid="${id}"]`)));
        const tools = [...document.querySelectorAll('[data-testid="feed-auto-summarize"], [data-testid="feed-mark-all-read"], [data-testid="feed-summarize-list"], [data-testid="feed-refresh"]')]
          .map((el) => box(el.closest('label') ?? el));
        const meet = (a, b) => a !== null && b !== null && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        // And no gap after the name: a floor on the heading's width left one after a short name.
        const words = document.querySelector('[data-testid="feed-heading"]');
        const range = document.createRange();
        if (words !== null) range.selectNodeContents(words);
        const text = words === null ? null : range.getBoundingClientRect();
        // Whatever comes after the name - the pencil for its owner, the list for others - starts right after it.
        const next = words?.nextElementSibling?.getBoundingClientRect() ?? null;
        const gap = text === null || next === null ? null : Math.round(next.left - text.right);
        return { overlaps: mine.some((a) => tools.some((b) => meet(a, b))), heading: Math.round(mine[0]?.width ?? 0), gap };
      });
      await page.setViewportSize({ width: 1440, height: 1000 });
      record(!crowded.overlaps && crowded.heading >= 60 && crowded.gap !== null && crowded.gap <= 16, `videos: with the article open, the heading and its icons keep clear of the list's tools (${JSON.stringify(crowded)})`);
    }
  }
} finally {
  await page.unroute('**/graphql').catch(() => {});
}

await finish(browser);
