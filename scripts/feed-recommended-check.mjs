/**
 * Feeds to follow next, read off the sources already followed.
 *
 *   rail      - not under the sources: they are in Add a source, where
 *               somebody has come to add one
 *   dialog    - Add a source lists them under the address, each saying which
 *               source led there; one already followed is never shown
 *   link      - each title links its website, in a new tab, and names it
 *               beside the title, so two feeds of one name can be told apart
 *   discover  - More in Discover opens the dialog on "Recommended for you",
 *               the same feeds with the same reasons
 *
 * The recommendations are canned: which feeds they are is the server's rule,
 * pinned by its own tests, and depends on orknux.ai's directory, which CI
 * cannot reach - so the directory is canned too. What is asserted is what the page draws from them.
 */
import { BASE, WORKSPACE, drawn, open, record, finish, chosenOption } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const held = (await graphql(`query($w: ID!) { feedSources(workspaceId: $w) { name url } }`, { w: WORKSPACE })).feedSources;
const followed = held.find((one) => one.url !== null);

const CANNED = [
  { title: 'Zz Quay Times', url: 'https://quay.invalid/rss', description: 'More local news', language: 'en', category: 'News', because: ['Gazette'] },
  { title: 'Zz Pier Post', url: 'https://pier.invalid/feed', description: null, language: 'en', category: 'News', because: ['Gazette', 'Harbour', 'Docks'] },
  // Followed already: never drawn.
  ...(followed ? [{ title: 'Zz Followed', url: followed.url, description: null, language: null, category: 'News', because: ['Gazette'] }] : []),
];

await page.route('**/graphql', async (route) => {
  try {
    const query = String(route.request().postDataJSON()?.query ?? '');
    // The directory too, so Discover opens without orknux.ai.
    if (query.includes('feedCatalog(')) {
      return await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { feedCatalog: { version: 1, updatedAt: '2026-12-01', attribution: 'Canned', license: 'CC0-1.0', groups: [{ key: 'topics', name: 'Topics', categories: [{ key: 'news', name: 'News', feeds: CANNED.map(({ title, url, description, language }) => ({ title, url, description, language })) }] }] } } }),
      });
    }
    // What a picked feed reads as, so its preview is drawn without fetching it.
    if (query.includes('feedPreview(')) {
      const url = route.request().postDataJSON()?.variables?.url ?? '';
      return await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { feedPreview: { url, title: 'Zz Quay Times', siteUrl: 'https://quay.invalid/', titles: ['First', 'Second'] } } }),
      });
    }
    if (!query.includes('feedRecommendations(')) return await route.continue();
    return await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { feedRecommendations: CANNED } }) });
  } catch {
    // The page is done with.
  }
});

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  if (await drawn(page, 'feeds')) {
    await page.waitForTimeout(1500);
    record((await page.locator('aside [data-testid="feed-recommended"]').count()) === 0, 'rail: nothing recommended under the sources');
    await page.getByTestId('feed-add-source').click();
    const section = page.locator('dialog[open] [data-testid="feed-recommended"]');
    const shown = record(await section.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'dialog: Add a source lists the recommendations');
    if (shown) {
      const rows = section.getByTestId('feed-recommended-row');
      const urls = await rows.evaluateAll((all) => all.map((one) => one.getAttribute('data-url')));
      record(urls.join(' ') === 'https://quay.invalid/rss https://pier.invalid/feed', `dialog: the two not followed, in order (${urls.join(', ')})`);
      const why = await section.getByTestId('feed-recommended-why').allInnerTexts();
      record(why[0] === 'Because you read Gazette', `dialog: one source says its name (${why[0]})`);
      record(why[1] === 'Because you read Gazette, Harbour and 1 more', `dialog: three say two and how many more (${why[1]})`);
      const inside = await section.evaluate((box) => {
        const frame = box.closest('dialog').getBoundingClientRect();
        return [...box.querySelectorAll('[data-testid="feed-recommended-row"]')].every((row) => row.getBoundingClientRect().right <= frame.right + 0.5);
      });
      record(inside, 'dialog: every row fits inside the dialog');
      const links = await section.getByTestId('feed-recommended-link').evaluateAll((all) =>
        all.map((one) => `${one.getAttribute('href')} ${one.getAttribute('target')} ${one.textContent}`),
      );
      record(
        links.join(' | ') === 'https://quay.invalid/ _blank Zz Quay Times | https://pier.invalid/ _blank Zz Pier Post',
        `link: each title opens its website in a new tab (${links.join(' | ')})`,
      );
      const titles = await rows.locator('[class*="recommendedTitle"]').allInnerTexts();
      record(titles[0]?.includes('quay.invalid') === true, `link: the site is named beside the title (${titles[0]})`);

      await section.getByTestId('feed-recommended-more').click();
      const list = page.getByTestId('feed-discover-list');
      const opened = record(await list.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'discover: More in Discover opens Discover');
      if (opened) {
        await page.waitForTimeout(500);
        const picked = await chosenOption(page, '[data-testid="feed-discover-category"]').catch(() => null);
        record(picked === '@recommended', `discover: on Recommended for you (${picked})`);
        const listed = await list.getByTestId('feed-discover-row').evaluateAll((all) => all.map((one) => one.getAttribute('data-url')));
        record(listed[0] === 'https://quay.invalid/rss' && listed.includes('https://pier.invalid/feed'), `discover: the recommendations are the rows (${listed.join(', ')})`);
        const reasons = await list.getByTestId('feed-discover-why').allInnerTexts();
        record(reasons[0] === 'Because you read Gazette', `discover: each says why (${reasons[0]})`);

        // A feed picked shows its preview, and the address in it is a link to the feed, the title one to the site.
        await list.getByTestId('feed-discover-pick').first().click();
        const address = page.getByTestId('feed-preview-url');
        const previewed = await address.waitFor({ timeout: 10_000 }).then(() => true, () => false);
        record(previewed && (await address.getAttribute('href')) === 'https://quay.invalid/rss', `preview: the feed's address is a link to it (${previewed ? await address.getAttribute('href') : 'no preview'})`);
        const site = previewed ? await page.locator('[data-testid="feed-preview-title"] a').getAttribute('href').catch(() => null) : null;
        record(site === 'https://quay.invalid/', `preview: the title is a link to the site (${site})`);
      }
    }
  }
} finally {
  await page.unroute('**/graphql').catch(() => {});
}

await finish(browser);
