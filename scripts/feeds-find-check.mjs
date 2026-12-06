/**
 * Explore -> Feeds: the list's own search.
 *
 * Typed above the list, it keeps the entries holding every word, in any case,
 * as the server finds them (the server's half, paging included, is
 * FeedItemSearchTest): a word only in an entry's summary finds it, and the
 * chosen source bounds it. Nothing matching says so in
 * words; Escape empties it and the whole list is back.
 *
 * Needs the feeds stub, as feeds-check does:
 *
 *   python3 scripts/suite/feeds-stub.py 8231
 *
 * with ORKNUX_FEEDS_STUB set to its address (default http://localhost:8231).
 */
import { BASE, WORKSPACE, finish, open, record, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_FEEDS_STUB ?? 'http://localhost:8231';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 800 } });

async function sweep() {
  const found = await graphql(`query ($w: ID!) { feedSources(workspaceId: $w) { id url } }`, { w: WORKSPACE });
  for (const old of found.feedSources.filter((one) => (one.url ?? '').startsWith(STUB))) {
    await graphql('mutation($id: ID!) { deleteFeedSource(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

const add = (url) =>
  graphql('mutation($input: AddFeedSourceInput!) { addFeedSource(input: $input) { id name } }', { input: { workspaceId: WORKSPACE, kind: 'RSS', url } }).then(
    (answer) => answer.addFeedSource,
  );

const rowTitles = () => page.$$eval('[data-testid="feed-row-title"]', (all) => all.map((one) => one.textContent));
/** The list once it has settled on exactly what `wanted` says, or what it shows after waiting. */
async function listShows(wanted, timeout = 10_000) {
  await page
    .waitForFunction(
      (titles) => {
        const shown = [...document.querySelectorAll('[data-testid="feed-row-title"]')].map((one) => one.textContent);
        return shown.length === titles.length && titles.every((one, at) => shown[at] === one);
      },
      wanted,
      { timeout },
    )
    .catch(() => undefined);
  return rowTitles();
}

await sweep();
try {
  const gazette = await add(`${STUB}/feed.xml`);
  await add(`${STUB}/long.xml`);

  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="feed-row"]', { timeout: 25_000 });
  const search = page.locator('[data-testid="feed-search"]');
  record((await search.count()) === 1, 'a search box above the list');

  // Forty archive entries hold "archive" and "entry"; one holds "37" as well.
  await search.fill('ARCHIVE entry 37');
  let shown = await listShows(['Archive entry 37']);
  record(JSON.stringify(shown) === JSON.stringify(['Archive entry 37']), `every word, in any case, and only the entry holding all of them (${JSON.stringify(shown)})`);
  await page.screenshot({ path: shot('feeds-find.png') });

  // "fountain" is only in the market entry's description.
  await search.fill('fountain');
  shown = await listShows(['Saturday market moves to the square']);
  record(JSON.stringify(shown) === JSON.stringify(['Saturday market moves to the square']), `a word in an entry's summary finds it (${JSON.stringify(shown)})`);

  // Within one source: the archive's entries are not the gazette's.
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds?source=${gazette.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="feed-row"]', { timeout: 25_000 });
  const before = await rowTitles();
  await search.fill('archive');
  await page.waitForSelector('[data-testid="feed-empty"]', { timeout: 10_000 }).catch(() => undefined);
  const said = (await page.textContent('[data-testid="feed-empty"]').catch(() => null)) ?? '';
  record((await rowTitles()).length === 0 && said.includes('archive'), `the chosen source bounds it, and nothing found is said in words (${JSON.stringify(said)})`);

  await search.press('Escape');
  shown = await listShows(before);
  record((await search.inputValue()) === '' && JSON.stringify(shown) === JSON.stringify(before), `Escape empties it and the whole list is back (${shown.length} of ${before.length})`);
} finally {
  await sweep();
}

await finish(browser);
