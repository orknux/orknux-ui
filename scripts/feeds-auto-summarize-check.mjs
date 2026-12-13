/**
 * Explore -> Feeds can summarize each article as it opens - off until chosen.
 *
 *   default  - the switch, "Auto summarize" among the list's tools, is off, and opening an entry writes no summary
 *   on       - switched on, opening an entry asks for a summary by itself and shows it,
 *              with lines shimmering where the summary will be while it is written
 *   kept     - an entry with a summary kept already is not summarized again
 *   held     - the choice is remembered after a reload
 *
 * The entries, the article and the model are canned (page.route): which model
 * writes a summary is the server's business, and what is asserted is when the
 * page asks for one.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });
const WRITTEN = 'Zz canned summary of the article.';
const KEPT = 'Zz summary kept from before.';
let asked = 0;
let keptFor = null;
const ITEMS = Array.from({ length: 4 }, (_, at) => ({
  id: String(920000 + at), sourceId: '1', sourceName: 'Canned', title: `Zz summarized entry ${at + 1}`,
  link: `https://canned.invalid/${at + 1}`, summary: null, author: null, imageUrl: null,
  publishedAt: new Date(Date.UTC(2026, 11, 9, 12, 0) - at * 60_000).toISOString(),
  read: false, bookmarked: false, discussionUrl: null, points: null, commentCount: null,
}));

await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON?.() ?? {};
  const query = String(body.query ?? '');
  const answer = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  if (query.includes('feedItems(')) return answer({ feedItems: { items: ITEMS, page: 0, size: ITEMS.length, hasMore: false } });
  if (query.includes('feedArticle(')) return answer({ feedArticle: { html: '<p>Zz an article.</p>', text: 'Zz an article.', fromFeed: false, problem: null } });
  if (query.includes('markFeedItemRead(')) {
    const one = ITEMS.find((item) => item.id === String(body.variables?.id)) ?? ITEMS[0];
    return answer({ markFeedItemRead: { ...one, read: true } });
  }
  if (query.includes('summarizeFeedItem(')) {
    asked += 1;
    await new Promise((done) => setTimeout(done, 1500));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { summarizeFeedItem: WRITTEN } }) });
  }
  if (query.includes('feedSummary(')) {
    const kept = keptFor !== null && body.variables?.itemId === keptFor ? KEPT : null;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { feedSummary: kept } }) });
  }
  return route.continue();
});

const rows = page.locator('[data-testid="feed-row-open"]');
const toggle = page.locator('[data-testid="feed-auto-summarize"]');
const summary = page.locator('[data-testid="feed-summary"]');

async function openRow(n) {
  await rows.nth(n).click();
  await page.locator('[data-testid="feed-answerer"]').waitFor({ timeout: 10_000 });
}

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    window.localStorage.removeItem('orknux.feeds.autoSummarize');
    // Someone to summarize with, so only the switch decides; what they write is canned.
    window.localStorage.setItem('orknux.feeds.answeredBy', 'model:1');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await rows.first().waitFor({ timeout: 20_000 });
  const count = await rows.count();
  record(count >= 3, `there are entries to open (${count})`);

  record(await toggle.isVisible() && !(await toggle.isChecked()), 'default: the switch is shown, and off');
  const box = await page.locator('label:has([data-testid="feed-auto-summarize"])').boundingBox();
  const refresh = await page.locator('[data-testid="feed-refresh"]').boundingBox();
  const named = (await page.locator('label:has([data-testid="feed-auto-summarize"])').innerText()).trim();
  record(
    box !== null && refresh !== null && Math.abs(box.y + box.height / 2 - (refresh.y + refresh.height / 2)) < 4 && box.x < refresh.x,
    `the switch sits among the list's tools, in their row (${JSON.stringify({ box, refresh })})`,
  );
  record(/^(Auto summarize|Streszczaj automatycznie)$/.test(named), `and is called Auto summarize (${named})`);

  await openRow(1);
  await page.waitForTimeout(1500);
  record(asked === 0 && (await summary.count()) === 0, `off: opening an entry writes nothing (asked ${asked})`);

  await toggle.check();
  await openRow(2);
  const pending = await page.locator('[data-testid="feed-summary-pending"]').waitFor({ timeout: 5_000 }).then(() => true, () => false);
  record(pending && (await summary.count()) === 0, 'on: while it is written, lines shimmer where the summary will be');
  const shown = await summary.waitFor({ timeout: 10_000 }).then(() => true, () => false);
  record(shown && asked === 1 && (await summary.innerText()).includes(WRITTEN), `on: the entry is summarized as it opens (asked ${asked})`);

  keptFor = await page.locator('[data-testid="feed-row"]').nth(0).getAttribute('data-item-id');
  await openRow(0);
  await page.getByText(KEPT).waitFor({ timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(1000);
  record(asked === 1 && (await page.getByText(KEPT).count()) > 0, `kept: a summary already kept is shown, not written again (asked ${asked})`);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await toggle.waitFor({ timeout: 20_000 });
  record(await toggle.isChecked(), 'held: the choice is remembered after a reload');
} finally {
  await page.evaluate(() => {
    window.localStorage.removeItem('orknux.feeds.autoSummarize');
    window.localStorage.removeItem('orknux.feeds.answeredBy');
  }).catch(() => undefined);
  await finish(browser);
}
