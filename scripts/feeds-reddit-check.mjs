/**
 * Explore -> Feeds: a source on Reddit, read through Reddit's OAuth API with one
 * of the workspace's Reddit connections.
 *
 * - A Reddit app is a connection: Integrations' Add Connection offers Reddit as
 *   a kind, asking for a client id and a secret and for no address, auth type
 *   or headers; its Test gets a token from Reddit, and it is added.
 * - The workspace settings page has no Reddit section any more.
 * - Without a Reddit connection the Add dialog says so, with the way to
 *   Integrations and how to make an app (answered here by page.route, so the
 *   workspace's real connections are left alone).
 * - The Reddit kind's picker lists the workspace's Reddit connections, the
 *   first preselected; the one this run added is chosen.
 * - A subreddit typed as r/name is previewed before it is kept, and Add keeps a
 *   source named after it, reading with the connection chosen. Its rows name
 *   the subreddit and carry each post's score and comments; a post marked NSFW
 *   is left out.
 * - A link post opens on the article it links to, and Open original goes to its
 *   Reddit thread; a self post opens on its own text.
 * - Refresh adds what was posted since, and lists nothing twice.
 *
 * **The server is pointed at the feeds stub as Reddit**: 8101 runs with
 * ORKNUX_REDDIT_TOKEN_URL=http://192.168.0.190:8231/reddit/api/v1/access_token
 * and ORKNUX_REDDIT_API_URL=http://192.168.0.190:8231/reddit-api
 * (recreate8101.sh). The connection this run adds is removed after it, with any
 * a previous run left behind; the workspace's own are left untouched.
 *
 *   python3 scripts/suite/feeds-stub.py 8231
 *
 * with ORKNUX_FEEDS_STUB set to its address (default http://localhost:8231).
 */
import { BASE, WORKSPACE, chooseOption, chosenOption, finish, open, optionsOffered, record, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_FEEDS_STUB ?? 'http://localhost:8231';
const SUB = 'r/zzstub';
const PREFIX = 'zzRedditCheck';
const ARTICLE_LINE = 'The harbour master said the quay would be open to ferries again from Monday morning.';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const listed = async () =>
  (await graphql(`query ($w: ID!) { workspaceConnections(workspaceId: $w) { id name type } }`, { w: WORKSPACE })).workspaceConnections;

async function sweep() {
  const found = await graphql(`query ($w: ID!) { feedSources(workspaceId: $w) { id name } }`, { w: WORKSPACE });
  for (const old of found.feedSources.filter((one) => one.name.startsWith(SUB))) {
    await graphql('mutation($id: ID!) { deleteFeedSource(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of (await listed()).filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { disconnectWorkspaceConnection(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  await fetch(`${STUB}/reset`, { method: 'POST' }).catch(() => undefined);
}
await sweep();

/* ------------------------------------------------- the connection, added */

const name = `${PREFIX} ${Date.now()}`;
await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
await page.locator('button', { hasText: /^\+ Add Connection$/ }).click();
await page.waitForSelector('#workspace-connection-name', { timeout: 20_000 });
const adding = page.locator('dialog[open]');
const kinds = await optionsOffered(page, adding.locator('#workspace-connection-type'));
const offered = JSON.stringify(kinds).includes('Reddit');
record(offered, `Add Connection offers Reddit as a kind (${JSON.stringify(kinds)})`);
if (offered) {
  await adding.locator('#workspace-connection-name').fill(name);
  await chooseOption(page, adding.locator('#workspace-connection-type'), 'REDDIT');
  await page.waitForTimeout(300);
  record((await adding.locator('#workspace-connection-client-id').count()) === 1, 'it asks for the app\'s client id');
  record((await adding.locator('#workspace-connection-reddit-secret').count()) === 1, 'and its secret');
  record(
    (await adding.locator('#workspace-connection-url').count()) === 0 && (await adding.locator('#workspace-connection-auth').count()) === 0,
    'and for no address and no auth type: there is one Reddit, asked with a token the app gets',
  );
  await adding.locator('#workspace-connection-client-id').fill('stub-app');
  await adding.locator('#workspace-connection-reddit-secret').fill('stub-secret');
  await adding.getByRole('button', { name: 'Test Connection' }).click();
  const answer = adding.getByTestId('connection-draft-check');
  await answer.waitFor({ timeout: 30_000 }).catch(() => undefined);
  const answered = (await answer.count()) > 0 ? await answer.innerText() : '(no answer)';
  record(/^Connected: Reddit gave the app stub-app a token/.test(answered), `Test asks Reddit for a token: "${answered}"`);
  await adding.screenshot({ path: shot('feeds-reddit-connection.png') });
  await adding.getByRole('button', { name: 'Add Connection' }).click();
  await page.waitForTimeout(1500);
}
const made = (await listed()).find((one) => one.name === name);
record(made !== undefined && made.type === 'REDDIT', 'the Reddit connection is added');

/* ------------------------------------------------- no settings section */

await page.goto(`${BASE}/workspace/${WORKSPACE}/settings`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-research-settings]', { timeout: 25_000 }).catch(() => undefined);
record((await page.locator('[data-testid="reddit-settings"]').count()) === 0, 'the workspace settings have no Reddit section any more');

/* ------------------------------------------------- no connection, said */

await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="feed-sources"]', { timeout: 25_000 });
await page.route('**/graphql', async (route) => {
  if ((route.request().postData() ?? '').includes('workspaceConnections')) {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { workspaceConnections: [] } }) });
  } else {
    await route.continue();
  }
});
await page.click('[data-testid="feed-add-source"]');
await page.waitForSelector('[data-testid="feed-add-dialog"][open]');
const kind = (await page.locator('[data-testid="feed-kind-reddit"]').count()) === 1;
record(kind, 'the Add dialog offers Reddit as a kind of source');
if (kind) {
  await page.click('[data-testid="feed-kind-reddit"]');
  const unset = await page
    .waitForSelector('[data-testid="feed-reddit-unconfigured"]', { timeout: 10_000 })
    .then((one) => one.textContent())
    .catch(() => null);
  record((unset ?? '').includes('no Reddit connection') && (unset ?? '').includes('reddit.com/prefs/apps'), 'without a Reddit connection it says so, and how to make an app');
  const link = await page.getAttribute('[data-testid="feed-reddit-integrations-link"]', 'href').catch(() => null);
  record(link === `/workspace/${WORKSPACE}/integrations`, `with the way to Integrations (${link})`);
}
await page.keyboard.press('Escape');
await page.waitForSelector('[data-testid="feed-add-dialog"]:not([open])', { state: 'attached' }).catch(() => undefined);
await page.unroute('**/graphql');

/* ------------------------------------------------- a subreddit, added */

await page.click('[data-testid="feed-add-source"]');
await page.waitForSelector('[data-testid="feed-add-dialog"][open]');
if (kind) {
  await page.click('[data-testid="feed-kind-reddit"]');
  const picker = page.locator('[data-testid="feed-reddit-connection"]');
  await picker.waitFor({ timeout: 10_000 }).catch(() => undefined);
  const choices = await optionsOffered(page, picker).catch(() => []);
  const reddits = (await listed()).filter((one) => one.type === 'REDDIT');
  record(
    choices.length === reddits.length && choices.some((one) => one.label === name),
    `the picker lists the workspace's Reddit connections (${JSON.stringify(choices)})`,
  );
  // The server lists them by name, and the dialog in the order it was given.
  const first = reddits[0];
  const preselected = await chosenOption(page, picker).catch(() => null);
  record(first !== undefined && preselected === first.id, `the first is preselected (${preselected}, ${first?.name})`);
  if (made !== undefined) await chooseOption(page, picker, made.id);
  await page.fill('[data-testid="feed-reddit-target"]', SUB);
  await chooseOption(page, '[data-testid="feed-reddit-sort"]', 'NEW');
  const previewed = await page
    .waitForSelector('[data-testid="feed-reddit-result"]', { timeout: 20_000 })
    .then(() => page.$$eval('[data-testid="feed-reddit-result"]', (all) => all.map((one) => one.textContent)))
    .catch(() => []);
  record(previewed.length === 2 && previewed[0] === 'Harbour model released', `what the subreddit lists now is shown first, NSFW left out (${previewed.join(' | ')})`);
  await page.screenshot({ path: shot('feeds-reddit-add.png') });
  await page.click('[data-testid="feed-add-submit"]');
  await page.waitForSelector('[data-testid="feed-add-dialog"]:not([open])', { state: 'attached', timeout: 20_000 }).catch(() => undefined);
} else {
  await page.keyboard.press('Escape');
}
const sourceRow = page.locator(`[data-testid="feed-source-row"][data-source="${SUB}"]`);
const kept = await sourceRow
  .waitFor({ timeout: 15_000 })
  .then(() => true)
  .catch(() => false);
record(kept, `Add keeps a source named ${SUB}`);
if (kept && made !== undefined) {
  const held = (await graphql(`query ($w: ID!) { feedSources(workspaceId: $w) { name reddit { connectionId } } }`, { w: WORKSPACE })).feedSources.find(
    (one) => one.name === SUB,
  );
  record(held?.reddit?.connectionId === made.id, `reading with the connection chosen (${held?.reddit?.connectionId})`);
}

if (kept) {
  await sourceRow.click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="feed-row"]').length >= 2, undefined, { timeout: 15_000 }).catch(() => undefined);
  const rows = await page.$$eval('[data-testid="feed-row"]', (all) =>
    all.map((row) => ({
      title: row.querySelector('[data-testid="feed-row-title"]')?.textContent,
      source: row.querySelector('[data-testid="feed-row-source"]')?.textContent,
      score: row.querySelector('[data-testid="feed-row-score"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    })),
  );
  record(rows.length === 2 && rows.every((one) => one.source === SUB), `its rows name the subreddit, NSFW left out (${rows.length}, ${rows[0]?.source})`);
  const linkRow = rows.find((one) => one.title === 'Harbour model released');
  record(linkRow?.score === '▲ 120 33', `and carry each post's score and comments (${linkRow?.score})`);

  await page.locator('[data-testid="feed-row"]', { hasText: 'Harbour model released' }).first().locator('[data-testid="feed-row-open"]').click();
  const article = await page
    .waitForFunction((line) => document.querySelector('[data-testid="feed-article"]')?.textContent?.includes(line), ARTICLE_LINE, { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  record(article, 'a link post opens on the article it links to');
  const original = await page.getAttribute('[data-testid="feed-open-original"]', 'href').catch(() => null);
  record(original === 'https://www.reddit.com/r/zzstub/comments/aaa/harbour_model_released/', `and Open original goes to its Reddit thread (${original})`);
  await page.screenshot({ path: shot('feeds-reddit-read.png') });

  await page.locator('[data-testid="feed-row"]', { hasText: 'What I run at the harbour' }).first().locator('[data-testid="feed-row-open"]').click();
  const selfText = await page
    .waitForFunction(() => document.querySelector('[data-testid="feed-article"] strong')?.textContent === 'two GPUs', undefined, { timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  record(selfText, 'a self post opens on its own text');

  await fetch(`${STUB}/bump-reddit`, { method: 'POST' });
  await page.click('[data-testid="feed-refresh"]');
  const fresh = await page
    .waitForFunction(() => [...document.querySelectorAll('[data-testid="feed-row-title"]')].some((one) => one.textContent === 'Fresh post 1'), undefined, { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  record(fresh, 'Refresh adds what was posted since');
  record((await page.locator('[data-testid="feed-row"]').count()) === 3, 'and lists nothing twice');
}

await sweep();
await finish(browser);
