/**
 * Back to the top of the feed list, and of a long article.
 *
 *   list    - out of sight at the top; scrolled well down, a round button sits
 *             at the list's bottom right, inside what is shown; clicked, the
 *             list is back at its top and the button gone again
 *   reader  - the same in the open article's pane
 *
 * The entries and the article are canned, so it needs no news site: what is
 * asserted is where the button is drawn and what a click does.
 */
import { BASE, WORKSPACE, drawn, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 700 } });

const ITEMS = Array.from({ length: 80 }, (_, at) => ({
  id: String(900000 + at),
  sourceId: '1',
  sourceName: 'Canned',
  title: `Zz canned entry ${at + 1}`,
  link: `https://canned.invalid/${at + 1}`,
  summary: null,
  author: null,
  imageUrl: null,
  publishedAt: new Date(Date.UTC(2026, 11, 9, 12, 0) - at * 60_000).toISOString(),
  read: false,
  bookmarked: false,
  discussionUrl: null,
  points: null,
  commentCount: null,
}));
const ARTICLE = Array.from({ length: 120 }, (_, at) => `<p>Paragraph ${at + 1} of a long canned article, long enough to be scrolled a good way down.</p>`).join('');

await page.route('**/graphql', async (route) => {
  try {
    const body = route.request().postDataJSON() ?? {};
    const query = String(body.query ?? '');
    const answer = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
    if (query.includes('feedItems(')) return await answer({ feedItems: { items: ITEMS, page: 0, size: ITEMS.length, hasMore: false } });
    if (query.includes('feedArticle(')) return await answer({ feedArticle: { html: ARTICLE, text: null, fromFeed: false, problem: null } });
    if (query.includes('markFeedItemRead(')) {
      const one = ITEMS.find((item) => item.id === String(body.variables?.id)) ?? ITEMS[0];
      return await answer({ markFeedItemRead: { ...one, read: true } });
    }
    return await route.continue();
  } catch {
    // The page is done with.
  }
});

/** Where the pane's button is, against the pane, and whether it is shown and can be clicked. */
async function placed(pane, button) {
  return page.evaluate(([paneId, buttonId]) => {
    const box = document.querySelector(`[data-testid="${paneId}"]`);
    const it = document.querySelector(`[data-testid="${buttonId}"]`);
    if (box === null || it === null) return null;
    const outer = box.getBoundingClientRect();
    const own = it.getBoundingClientRect();
    return {
      scrollTop: box.scrollTop,
      shown: it.dataset.shown === 'true',
      opacity: Number(getComputedStyle(it).opacity),
      clickable: getComputedStyle(it).pointerEvents !== 'none',
      inside: own.top >= outer.top && own.bottom <= outer.bottom + 0.5 && own.right <= outer.right + 0.5,
      nearBottomRight: outer.bottom - own.bottom < 60 && outer.right - own.right < 80,
    };
  }, [pane, button]);
}

async function goesUp(pane, button, name) {
  const before = await placed(pane, button);
  record(before !== null && !before.shown && before.opacity === 0 && !before.clickable, `${name}: no button at the top (${JSON.stringify(before)})`);
  await page.evaluate((paneId) => document.querySelector(`[data-testid="${paneId}"]`).scrollTo({ top: 1500 }), pane);
  await page.waitForTimeout(400);
  const down = await placed(pane, button);
  record(down !== null && down.scrollTop > 1000, `${name}: scrolled down (${down?.scrollTop})`);
  record(down?.shown && down.opacity > 0.5 && down.clickable, `${name}: the button shows once scrolled down (${JSON.stringify(down)})`);
  record(down?.inside && down.nearBottomRight, `${name}: drawn inside the pane, at its bottom right (${JSON.stringify(down)})`);
  if (!down?.shown) return;
  await page.getByTestId(button).click();
  await page.waitForFunction((paneId) => document.querySelector(`[data-testid="${paneId}"]`).scrollTop === 0, pane, { timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(300);
  const after = await placed(pane, button);
  record(after?.scrollTop === 0, `${name}: a click takes it back to the top (${after?.scrollTop})`);
  record(after !== null && !after.shown, `${name}: and the button goes (${JSON.stringify(after)})`);
}

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  if (await drawn(page, 'feeds')) {
    const rows = page.getByTestId('feed-row');
    const listed = record(await rows.first().waitFor({ timeout: 10_000 }).then(() => true, () => false), 'list: the canned entries are drawn');
    if (listed) {
      await goesUp('feed-list', 'feed-list-top', 'list');
      await rows.first().click();
      const article = page.getByTestId('feed-article');
      const read = record(await article.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'reader: the canned article opens');
      if (read) await goesUp('feed-reader', 'feed-reader-top', 'reader');
    }
  }
} finally {
  await page.unroute('**/graphql').catch(() => {});
}

await finish(browser);
