/**
 * Explore -> Feeds: a source that is a web search run on a schedule.
 *
 * The Add dialog's third kind, Web search: a query, what it finds now drawn
 * before anything is kept, and Add making a source named after the query. Its
 * items are the results - opened in the reading pane as an RSS entry is, the
 * page read and reduced to its text, Open original to the result's own page -
 * - each entry naming the site its result is on, in the list (and in All) and
 * the pane's header, the search said after it rather than repeated on every
 * row - and Refresh running the search again adds what is new without repeating
 * what was found before. The Edit dialog shows the query. A workspace with no
 * web search is told so in the dialog, with the way to its settings (answered
 * here by page.route, so the workspace's real settings are left alone).
 *
 * **The server is pointed at the feeds stub as its Tavily**: 8101 runs with
 * ORKNUX_SEARCH_TAVILY_URL=http://192.168.0.190:8231/tavily/search
 * (recreate8101.sh). The stub answers a query holding "zzstub" itself and
 * hands any other on to Tavily, so the workspace's real search keeps working.
 * A workspace with no search key is given a placeholder one for the run and
 * has it taken away after; one with a key keeps it untouched.
 *
 *   python3 scripts/suite/feeds-stub.py 8231
 *
 * with ORKNUX_FEEDS_STUB set to its address (default http://localhost:8231).
 */
import { BASE, WORKSPACE, finish, open, record, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_FEEDS_STUB ?? 'http://localhost:8231';
const QUERY = 'zzstub harbour';
const ARTICLE_LINE = 'The harbour master said the quay would be open to ferries again from Monday morning.';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

async function sweep() {
  const found = await graphql(`query ($w: ID!) { feedSources(workspaceId: $w) { id name } }`, { w: WORKSPACE });
  for (const old of found.feedSources.filter((one) => one.name.startsWith('zzstub'))) {
    await graphql('mutation($id: ID!) { deleteFeedSource(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  await fetch(`${STUB}/reset`, { method: 'POST' }).catch(() => undefined);
}

const search = (await graphql(`query ($w: ID!) { workspaceSearch(workspaceId: $w) { engine keySet apiKeyVariableId } }`, { w: WORKSPACE })).workspaceSearch;
const lent = !search.keySet && search.apiKeyVariableId === null;
if (lent) {
  await graphql('mutation ($w: ID!) { setWorkspaceSearch(workspaceId: $w, engine: "tavily", apiKey: "tvly-stub") { keySet } }', { w: WORKSPACE });
}
await sweep();

await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="feed-sources"]', { timeout: 25_000 });

/* --------------------------------------------- no web search set up, said */

await page.route('**/graphql', async (route) => {
  if ((route.request().postData() ?? '').includes('feedSearchConfigured')) {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { feedSearchConfigured: false } }) });
  } else {
    await route.continue();
  }
});
await page.click('[data-testid="feed-add-source"]');
await page.waitForSelector('[data-testid="feed-add-dialog"][open]');
const kind = (await page.locator('[data-testid="feed-kind-search"]').count()) === 1;
record(kind, 'the Add dialog offers Web search beside RSS feed and Workflow');
if (kind) {
  await page.click('[data-testid="feed-kind-search"]');
  const unset = await page
    .waitForSelector('[data-testid="feed-search-unconfigured"]', { timeout: 10_000 })
    .then((one) => one.textContent())
    .catch(() => null);
  record((unset ?? '').includes('no web search set up'), `a workspace without web search is told so (${unset})`);
  const link = await page.getAttribute('[data-testid="feed-search-settings-link"]', 'href').catch(() => null);
  record(link === `/workspace/${WORKSPACE}/settings#search`, `with the way to its Search settings (${link})`);
  record(await page.isDisabled('[data-testid="feed-add-submit"]'), 'and Add cannot be pressed');
}
await page.keyboard.press('Escape');
await page.waitForSelector('[data-testid="feed-add-dialog"]:not([open])', { state: 'attached' }).catch(() => undefined);
await page.unroute('**/graphql');

/* ----------------------------------------------------------- adding one */

await page.click('[data-testid="feed-add-source"]');
await page.waitForSelector('[data-testid="feed-add-dialog"][open]');
if (kind) {
  await page.click('[data-testid="feed-kind-search"]');
  await page.fill('[data-testid="feed-search-query"]', QUERY);
  const previewed = await page
    .waitForSelector('[data-testid="feed-search-result"]', { timeout: 20_000 })
    .then(() => page.$$eval('[data-testid="feed-search-result"]', (all) => all.map((one) => one.textContent)))
    .catch(() => []);
  record(previewed.length === 3 && previewed[0] === `Harbour 1: ${QUERY}`, `what the query finds now is shown before it is added (${previewed.length})`);
  await page.screenshot({ path: shot('feeds-search-add.png') });
  await page.click('[data-testid="feed-add-submit"]');
  await page.waitForSelector('[data-testid="feed-add-dialog"]:not([open])', { state: 'attached', timeout: 20_000 }).catch(() => undefined);
} else {
  await page.keyboard.press('Escape');
}
const row = page.locator(`[data-testid="feed-source-row"][data-source="${QUERY}"]`);
const kept = await row
  .waitFor({ timeout: 15_000 })
  .then(() => true)
  .catch(() => false);
record(kept, 'Add keeps a source named after its query');

/* ------------------------------------------------------- its items, read */

if (kept) {
  await row.click();
  const items = await page
    .waitForFunction(() => document.querySelectorAll('[data-testid="feed-row"]').length >= 3, undefined, { timeout: 15_000 })
    .then(() => page.$$eval('[data-testid="feed-row-title"]', (all) => all.map((one) => one.textContent)))
    .catch(() => []);
  record(items.length === 3 && items.includes(`Harbour 1: ${QUERY}`), `its items are the results (${items.length})`);
  await page.locator('[data-testid="feed-row"]', { hasText: `Harbour 1: ${QUERY}` }).first().locator('[data-testid="feed-row-open"]').click();
  const read = await page
    .waitForFunction((line) => document.querySelector('[data-testid="feed-article"]')?.textContent?.includes(line), ARTICLE_LINE, { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  record(read, 'opened, the result is read in the pane as an RSS entry is: its page reduced to its text');
  const href = await page.getAttribute('[data-testid="feed-open-original"]', 'href').catch(() => null);
  record(href === `${STUB}/article/search-1`, `Open original goes to the result's own page (${href})`);
  // Where each entry came from is the site it is on, not the query every row would repeat.
  const site = new URL(STUB).hostname;
  const origins = await page.$$eval('[data-testid="feed-row-source"]', (all) => all.map((one) => ({ text: one.textContent, title: one.getAttribute('title') })));
  record(
    origins.length > 0 && origins.every((one) => one.text === site && (one.title ?? '').includes(`via search “${'zzstub harbour'}”`)),
    `each row names the site its result is on, the search in its tooltip (${origins[0]?.text} / ${origins[0]?.title})`,
  );
  const header = {
    site: await page.textContent('[data-testid="feed-reader-site"]').catch(() => null),
    via: await page.textContent('[data-testid="feed-reader-via"]').catch(() => null),
  };
  record(header.site === site && header.via === `via search “${QUERY}”`, `the reading pane says the site, then the search (${header.site} · ${header.via})`);
  await page.screenshot({ path: shot('feeds-search-read.png') });

  await page.click('[data-testid="feed-source-row"][data-source="all"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="feed-heading"]')?.textContent === 'All');
  await page.waitForTimeout(800);
  const inAll = await page.$$eval('[data-testid="feed-row"]', (rows) =>
    rows
      .filter((row) => (row.querySelector('[data-testid="feed-row-title"]')?.textContent ?? '').includes('zzstub'))
      .map((row) => row.querySelector('[data-testid="feed-row-source"]')?.textContent),
  );
  record(inAll.length === 3 && inAll.every((one) => one === new URL(STUB).hostname), `and the same in All (${inAll.join(', ')})`);
  await row.click();
  await page.waitForTimeout(800);

  await fetch(`${STUB}/bump-search`, { method: 'POST' });
  await page.click('[data-testid="feed-refresh"]');
  const fresh = await page
    .waitForFunction(() => [...document.querySelectorAll('[data-testid="feed-row-title"]')].some((one) => one.textContent === 'Fresh find 1'), undefined, { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  record(fresh, 'Refresh runs the search again and adds what it found since');
  const after = await page.$$eval('[data-testid="feed-row-title"]', (all) => all.map((one) => one.textContent));
  record(after.length === 4, `and nothing found before is listed twice (${after.length})`);

  await page.click('[data-testid="feed-edit-source"]');
  await page.waitForSelector('[data-testid="feed-edit-dialog"][open]');
  await page.waitForFunction(() => document.querySelector('[data-testid="feed-edit-dialog"] [data-testid="feed-search-query"]')?.value !== '', undefined, { timeout: 5_000 }).catch(() => undefined);
  const editQuery = await page.inputValue('[data-testid="feed-edit-dialog"] [data-testid="feed-search-query"]').catch(() => null);
  record(editQuery === QUERY, `the Edit dialog shows its query (${editQuery})`);
  const every = await page.locator('[data-testid="feed-edit-every"]').count();
  record(every === 1, 'and how often the server runs it');
  await page.keyboard.press('Escape');
}

await sweep();
if (lent) {
  await graphql('mutation ($w: ID!) { setWorkspaceSearch(workspaceId: $w, apiKey: "") { keySet } }', { w: WORKSPACE }).catch(() => undefined);
}
await finish(browser);
