/**
 * Add a source keeps its buttons in view however many feeds it recommends.
 *
 *   list    - the recommendations scroll in a box of their own
 *   more    - More in Discover is in view below them, without scrolling the dialog
 *   add     - Cancel and Add are in view at the bottom, with a feed's preview
 *             drawn above; they used to be under the list, off the screen
 *
 * Twelve recommendations and the preview are canned; nothing is written.
 */
import { BASE, WORKSPACE, drawn, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 800 } });
const CANNED = Array.from({ length: 12 }, (_, at) => ({
  title: `Zz Feed ${at + 1}`, url: `https://feed${at + 1}.invalid/rss`, description: null, language: 'en', category: 'News', because: ['Gazette', 'Harbour'],
}));

await page.route('**/graphql', async (route) => {
  try {
    const body = route.request().postDataJSON() ?? {};
    const query = String(body.query ?? '');
    if (query.includes('feedRecommendations(')) {
      return await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { feedRecommendations: CANNED } }) });
    }
    if (query.includes('feedPreview(')) {
      const url = body.variables?.url ?? '';
      return await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { feedPreview: { url, title: 'Zz Quay Times', siteUrl: 'https://quay.invalid/', titles: ['First', 'Second', 'Third', 'Fourth', 'Fifth'] } } }),
      });
    }
    return await route.continue();
  } catch {
    // The page is done with.
  }
});

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  if (await drawn(page, 'feeds')) {
    await page.getByTestId('feed-add-source').click();
    const list = page.locator('dialog[open] [data-testid="feed-recommended-list"]');
    const section = page.locator('dialog[open] [data-testid="feed-recommended"]');
    const shown = record(await section.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'the recommendations are listed');
    if (shown) {
      await page.getByTestId('feed-url').fill('https://quay.invalid/');
      await page.waitForTimeout(1500);
      const scrolls = (await list.count()) > 0
        && await list.evaluate((box) => box.scrollHeight > box.clientHeight + 4 && getComputedStyle(box).overflowY === 'auto');
      record(scrolls, 'list: twelve recommendations scroll in a box of their own');
      const inView = async (testId) => page.getByTestId(testId).evaluate((one) => {
        const frame = one.closest('dialog').getBoundingClientRect();
        const box = one.getBoundingClientRect();
        return box.height > 0 && box.top >= frame.top - 0.5 && box.bottom <= frame.bottom + 0.5 && box.bottom <= window.innerHeight + 0.5;
      });
      record(await inView('feed-add-submit'), 'add: the Add button is in view without scrolling the dialog');
      record(await inView('feed-add-close'), 'add: so is Cancel');
      await page.locator('dialog[open]').evaluate((one) => { one.scrollTop = one.scrollHeight; });
      record(await inView('feed-recommended-more'), 'more: More in Discover is reachable, under the list');
      record(await inView('feed-add-submit'), 'add: and Add is still in view at the bottom');
    }
  }
} finally {
  await finish(browser);
}
