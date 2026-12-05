/**
 * Explore -> Feeds: a source on Reddit, read through Reddit's OAuth API with the
 * workspace's Reddit app.
 *
 * - The workspace settings page has a Reddit section, beside Search, holding the
 *   app's client id and its secret.
 * - Without an app the Add dialog says so, with the way to those settings and
 *   how to make one (answered here by page.route, so the workspace's real
 *   settings are left alone).
 * - A subreddit typed as r/name is previewed before it is kept, and Add keeps a
 *   source named after it. Its rows name the subreddit and carry each post's
 *   score and comments; a post marked NSFW is left out.
 * - A link post opens on the article it links to, and Open original goes to its
 *   Reddit thread; a self post opens on its own text.
 * - Refresh adds what was posted since, and lists nothing twice.
 *
 * **The server is pointed at the feeds stub as Reddit**: 8101 runs with
 * ORKNUX_REDDIT_TOKEN_URL=http://192.168.0.190:8231/reddit/api/v1/access_token
 * and ORKNUX_REDDIT_API_URL=http://192.168.0.190:8231/reddit-api
 * (recreate8101.sh). A workspace with no Reddit app is lent a placeholder one
 * for the run and has it taken away after; one with an app keeps it untouched.
 *
 *   python3 scripts/suite/feeds-stub.py 8231
 *
 * with ORKNUX_FEEDS_STUB set to its address (default http://localhost:8231).
 */
import { BASE, WORKSPACE, chooseOption, finish, open, record, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_FEEDS_STUB ?? 'http://localhost:8231';
const SUB = 'r/zzstub';
const ARTICLE_LINE = 'The harbour master said the quay would be open to ferries again from Monday morning.';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

async function sweep() {
  const found = await graphql(`query ($w: ID!) { feedSources(workspaceId: $w) { id name } }`, { w: WORKSPACE });
  for (const old of found.feedSources.filter((one) => one.name.startsWith(SUB))) {
    await graphql('mutation($id: ID!) { deleteFeedSource(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  await fetch(`${STUB}/reset`, { method: 'POST' }).catch(() => undefined);
}

const app = await graphql(`query ($w: ID!) { workspaceReddit(workspaceId: $w) { ready clientId } }`, { w: WORKSPACE })
  .then((answer) => answer.workspaceReddit)
  .catch(() => null);
const lent = app !== null && !app.ready;
if (lent) {
  await graphql('mutation ($w: ID!) { setWorkspaceReddit(workspaceId: $w, clientId: "stub-app", clientSecret: "stub-secret") { ready } }', { w: WORKSPACE });
}
await sweep();

/* ------------------------------------------------- the settings section */

await page.goto(`${BASE}/workspace/${WORKSPACE}/settings#reddit`, { waitUntil: 'domcontentloaded' });
const section = await page
  .waitForSelector('[data-testid="reddit-settings"]', { timeout: 20_000 })
  .then(() => true)
  .catch(() => false);
record(section, 'the workspace settings have a Reddit section');
if (section) {
  const shown = await page.inputValue('[data-testid="reddit-client-id"]');
  record(shown !== '', `holding the app's client id (${shown})`);
  await page.locator('[data-testid="reddit-settings"]').screenshot({ path: shot('feeds-reddit-settings.png') });
}

/* ------------------------------------------------- no app, said */

await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="feed-sources"]', { timeout: 25_000 });
await page.route('**/graphql', async (route) => {
  if ((route.request().postData() ?? '').includes('workspaceReddit')) {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          workspaceReddit: {
            clientId: null, secretSet: false, clientSecretVariableId: null, clientSecretVariableName: null,
            clientSecretVariableCatalog: null, clientSecretVariableMissing: false, ready: false,
          },
        },
      }),
    });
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
  record((unset ?? '').includes('no Reddit app') && (unset ?? '').includes('reddit.com/prefs/apps'), 'without an app it says so, and how to make one');
  const link = await page.getAttribute('[data-testid="feed-reddit-settings-link"]', 'href').catch(() => null);
  record(link === `/workspace/${WORKSPACE}/settings#reddit`, `with the way to the Reddit settings (${link})`);
}
await page.keyboard.press('Escape');
await page.waitForSelector('[data-testid="feed-add-dialog"]:not([open])', { state: 'attached' }).catch(() => undefined);
await page.unroute('**/graphql');

/* ------------------------------------------------- a subreddit, added */

await page.click('[data-testid="feed-add-source"]');
await page.waitForSelector('[data-testid="feed-add-dialog"][open]');
if (kind) {
  await page.click('[data-testid="feed-kind-reddit"]');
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
if (lent) {
  await graphql('mutation ($w: ID!) { setWorkspaceReddit(workspaceId: $w, clientId: "", clientSecret: "") { ready } }', { w: WORKSPACE }).catch(() => undefined);
}
await finish(browser);
