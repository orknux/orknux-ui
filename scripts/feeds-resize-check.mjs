/**
 * Explore -> Feeds: the sources rail and the article are dragged to a width.
 *
 * Each has a handle on its inner edge - the rail's right, the article's left -
 * and dragging it makes that pane wider by what the pointer moved, the list
 * between them giving way. The width is kept: after a reload the rail is still
 * as it was left, and the article opens at its dragged width. A double-click
 * puts the rail back. Neither can be dragged over the list.
 *
 * Needs the feeds stub, as feeds-check does:
 *
 *   python3 scripts/suite/feeds-stub.py 8231
 *
 * with ORKNUX_FEEDS_STUB set to its address (default http://localhost:8231).
 */
import { BASE, WORKSPACE, finish, open, record, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_FEEDS_STUB ?? 'http://localhost:8231';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 900 } });

async function sweep() {
  const found = await graphql(`query ($w: ID!) { feedSources(workspaceId: $w) { id url } }`, { w: WORKSPACE });
  for (const old of found.feedSources.filter((one) => (one.url ?? '').startsWith(STUB))) {
    await graphql('mutation($id: ID!) { deleteFeedSource(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

const widthOf = (selector) => page.locator(selector).evaluate((one) => one.getBoundingClientRect().width).catch(() => -1);
const near = (a, b) => Math.abs(a - b) <= 3;

/** Holds the handle that sizes `controls` at its middle and moves the pointer by `dx`. */
async function drag(controls, dx) {
  const handle = page.locator(`[role="separator"][aria-controls="${controls}"]`);
  const box = await handle.boundingBox();
  if (box === null) return false;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, { steps: 4 });
  await page.mouse.move(x + dx, y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  return true;
}

async function openArticle() {
  await page.locator('[data-testid="feed-row"]').first().click();
  await page.waitForSelector('[data-testid="feed-reader"]', { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(300);
}

await sweep();
try {
  await graphql('mutation($input: AddFeedSourceInput!) { addFeedSource(input: $input) { id } }', { input: { workspaceId: WORKSPACE, kind: 'RSS', url: `${STUB}/feed.xml` } });
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="feed-row"]', { timeout: 25_000 });
  await page.evaluate(() => {
    localStorage.removeItem('orknux.feeds.sources-width');
    localStorage.removeItem('orknux.feeds.reader-width');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="feed-row"]', { timeout: 25_000 });

  // The rail, by its right edge.
  const railBefore = await widthOf('[data-testid="feed-sources"]');
  const listBefore = await widthOf('[data-testid="feed-list"]');
  record(await drag('feed-sources', 120), 'the sources rail has a handle on its right edge');
  const railAfter = await widthOf('[data-testid="feed-sources"]');
  const listAfter = await widthOf('[data-testid="feed-list"]');
  record(near(railAfter - railBefore, 120), `dragging it 120px right widens the rail by as much (${railBefore} -> ${railAfter})`);
  record(near(listBefore - listAfter, 120), `and the list gives way (${listBefore} -> ${listAfter})`);

  // The article, by its left edge: pulled left, it widens.
  await openArticle();
  const readerBefore = await widthOf('[data-testid="feed-reader"]');
  record(await drag('feed-reader', -80), 'the article has a handle on its left edge');
  const readerAfter = await widthOf('[data-testid="feed-reader"]');
  record(near(readerAfter - readerBefore, 80), `dragging it 80px left widens the article by as much (${readerBefore} -> ${readerAfter})`);
  await page.screenshot({ path: shot('feeds-resize.png') });

  // Kept: after a reload both are as they were left.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="feed-row"]', { timeout: 25_000 });
  await page.waitForTimeout(300);
  record(near(await widthOf('[data-testid="feed-sources"]'), railAfter), 'after a reload the rail keeps its width');
  await openArticle();
  record(near(await widthOf('[data-testid="feed-reader"]'), readerAfter), 'and the article opens at its dragged width');

  // Not over the list: a drag far past the room stops where the list keeps its floor.
  await drag('feed-reader', -2000);
  const listLeft = await widthOf('[data-testid="feed-list"]');
  record(listLeft >= 300, `the article cannot be dragged over the list (the list keeps ${listLeft}px)`);

  // A double-click puts the rail back.
  await page.locator('[role="separator"][aria-controls="feed-sources"]').dblclick();
  await page.waitForTimeout(200);
  record(near(await widthOf('[data-testid="feed-sources"]'), railBefore), 'a double-click puts the rail back');
} finally {
  await page.evaluate(() => {
    localStorage.removeItem('orknux.feeds.sources-width');
    localStorage.removeItem('orknux.feeds.reader-width');
  }).catch(() => undefined);
  await sweep();
}

await finish(browser);
