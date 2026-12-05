/**
 * Explore -> Feeds catching up by itself, and a source's own update interval.
 *
 * The server reads a feed again (here through refreshFeedSource from outside
 * the page, standing for its clock, which is off on a test box), and the open
 * page shows the new entry without a reload and without Refresh - at the top,
 * with the entry being read and its pane left as they were. Scrolled down a
 * long list, the row being read stays where it is and the new one waits behind
 * a "1 new entry" pill that takes the list back to the top. The picker beside
 * Refresh set to Off shows nothing new until Refresh; Refresh's tooltip says
 * which. The Edit dialog's "Server reads the feed" is kept and read back, and
 * says when the source was last read.
 *
 * The page's interval is minutes; this check shortens it with the
 * `orknux.feeds.pageUpdateSeconds` localStorage override (FeedsPage.tsx), set
 * before the page loads and removed at the end.
 *
 * Needs the feeds stub, as feeds-check does:
 *
 *   python3 scripts/suite/feeds-stub.py 8231
 *
 * with ORKNUX_FEEDS_STUB set to its address (default http://localhost:8231).
 */
import { BASE, WORKSPACE, chooseOption, finish, open, record, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_FEEDS_STUB ?? 'http://localhost:8231';
const SECONDS = 2;

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 700 } });

async function sweep() {
  const found = await graphql(`query ($w: ID!) { feedSources(workspaceId: $w) { id url } }`, { w: WORKSPACE });
  for (const old of found.feedSources.filter((one) => (one.url ?? '').startsWith(STUB))) {
    await graphql('mutation($id: ID!) { deleteFeedSource(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  await fetch(`${STUB}/reset`, { method: 'POST' }).catch(() => undefined);
}

/** The server reading a source again, as its clock would. */
async function serverReads(id) {
  await graphql('mutation($id: ID!) { refreshFeedSource(id: $id) { id } }', { id });
}

const rowTitles = () => page.$$eval('[data-testid="feed-row-title"]', (all) => all.map((one) => one.textContent));
const appears = (title, timeout) =>
  page
    .waitForFunction((wanted) => [...document.querySelectorAll('[data-testid="feed-row-title"]')].some((one) => one.textContent === wanted), title, { timeout })
    .then(() => true)
    .catch(() => false);

await sweep();
const add = (url) =>
  graphql('mutation($input: AddFeedSourceInput!) { addFeedSource(input: $input) { id name } }', { input: { workspaceId: WORKSPACE, kind: 'RSS', url } }).then(
    (answer) => answer.addFeedSource,
  );
const gazette = await add(`${STUB}/feed.xml`);
const archive = await add(`${STUB}/long.xml`);

await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
await page.evaluate((seconds) => {
  window.localStorage.setItem('orknux.feeds.pageUpdateSeconds', String(seconds));
  window.localStorage.removeItem('orknux.feeds.pageUpdateMinutes');
}, SECONDS);
await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds?source=${gazette.id}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="feed-row"]', { timeout: 25_000 });

/* ------------------------------------------- a new entry, while one is read */

const picker = await page.locator('[data-testid="feed-page-every"]').count();
record(picker === 1, 'beside Refresh, a choice of how often the page shows new entries');
const tooltip = await page.getAttribute('[data-testid="feed-refresh"]', 'title');
record((tooltip ?? '').includes('this page updates every 5 min'), `Refresh's tooltip says how often the page updates, five minutes unless chosen (${tooltip})`);

const harbour = page.locator('[data-testid="feed-row"]', { hasText: 'Harbour reopens after storm' }).first();
await harbour.locator('[data-testid="feed-row-open"]').click();
await page.waitForSelector('[data-testid="feed-reader"]', { timeout: 10_000 });
const readingBefore = await page.textContent('[data-testid="feed-reader-title"]').catch(() => null);

await fetch(`${STUB}/bump`, { method: 'POST' });
await serverReads(gazette.id);
const arrived = await appears('Council approves the new bridge', SECONDS * 1000 * 6);
record(arrived, 'an entry the server read since appears on the open page, without a reload or Refresh');
const titles = await rowTitles();
record(titles[0] === 'Council approves the new bridge', `at the top of the list (${titles[0]})`);
const stillOpen = await harbour.evaluate((row) => row.className.includes('rowOpen'));
const readingAfter = await page.textContent('[data-testid="feed-reader-title"]').catch(() => null);
record(stillOpen && readingAfter === readingBefore && readingBefore !== null, `the entry being read stays open in its pane (${readingAfter})`);
await page.screenshot({ path: shot('feeds-auto-update.png') });

/* ------------------------------------------------ scrolled down a long list */

await page.click(`[data-testid="feed-source-row"][data-source="${archive.name}"]`);
await page.waitForFunction(() => document.querySelectorAll('[data-testid="feed-row"]').length >= 40, undefined, { timeout: 15_000 });
await page.$eval('[data-testid="feed-list"]', (box) => {
  box.scrollTop = 400;
});
await page.waitForTimeout(300);
const watched = await page.$eval('[data-testid="feed-list"]', (box) => {
  const view = box.getBoundingClientRect().top;
  const row = [...box.querySelectorAll('[data-testid="feed-row"]')].find((one) => one.getBoundingClientRect().bottom > view + 40);
  return { id: row.dataset.itemId, top: row.getBoundingClientRect().top };
});
await fetch(`${STUB}/bump-long`, { method: 'POST' });
await serverReads(archive.id);
const pill = await page
  .waitForSelector('[data-testid="feed-fresh-pill"]', { timeout: SECONDS * 1000 * 6 })
  .then((one) => one.textContent())
  .catch(() => null);
record(pill === '1 new entry', `scrolled down, the new entry waits behind a pill (${pill})`);
const held = await page.$eval(
  '[data-testid="feed-list"]',
  (box, id) => box.querySelector(`[data-testid="feed-row"][data-item-id="${id}"]`)?.getBoundingClientRect().top ?? null,
  watched.id,
);
record(held !== null && Math.abs(held - watched.top) <= 2, `and the row being looked at did not move (${Math.round(watched.top)} -> ${held === null ? 'gone' : Math.round(held)})`);
await page.screenshot({ path: shot('feeds-auto-update-pill.png') });
if (pill !== null) {
  await page.click('[data-testid="feed-fresh-pill"]');
  await page.waitForTimeout(800);
  const top = await page.$eval('[data-testid="feed-list"]', (box) => box.scrollTop);
  const first = (await rowTitles())[0];
  record(top < 5 && first === 'Late news 1', `the pill takes the list to the top, where the new entry is (${Math.round(top)}px, ${first})`);
  record((await page.locator('[data-testid="feed-fresh-pill"]').count()) === 0, 'and goes');
}

/* ------------------------------------------------------------------ Off */

const offered = picker === 1;
if (offered) {
  await chooseOption(page, '[data-testid="feed-page-every"]', '0');
  const offTip = await page.getAttribute('[data-testid="feed-refresh"]', 'title');
  record((offTip ?? '').includes('only on Refresh'), `Off: Refresh's tooltip says the page updates only on Refresh (${offTip})`);
  const kept = await page.evaluate(() => window.localStorage.getItem('orknux.feeds.pageUpdateMinutes'));
  record(kept === '0', `the choice is remembered in this browser (${kept})`);
}
await fetch(`${STUB}/bump-long`, { method: 'POST' });
await serverReads(archive.id);
const sneaked = await appears('Late news 2', SECONDS * 1000 * 4);
record(offered && !sneaked, 'with Off, an entry the server read does not appear by itself');
await page.click('[data-testid="feed-refresh"]');
record(await appears('Late news 2', 15_000), 'and Refresh shows it');

/* ---------------------------------------- the source's own interval, in Edit */

const edit = await page.locator('[data-testid="feed-edit-source"]').count();
if (edit === 1) {
  await page.click('[data-testid="feed-edit-source"]');
  await page.waitForSelector('[data-testid="feed-edit-dialog"][open]');
}
const every = await page.locator('[data-testid="feed-edit-every"]').count();
record(every === 1, 'the Edit dialog of an RSS source chooses how often the server reads it');
if (every === 1) {
  const updated = await page.textContent('[data-testid="feed-edit-updated"]');
  record(/^Updated (just now|\d+ min ago)$/.test(updated ?? ''), `and says when it last did (${updated})`);
  await chooseOption(page, '[data-testid="feed-edit-every"]', 'HOUR');
  await page.screenshot({ path: shot('feeds-edit-every.png') });
  await page.click('[data-testid="feed-edit-save"]');
  await page.waitForSelector('[data-testid="feed-edit-dialog"]:not([open])', { state: 'attached', timeout: 10_000 }).catch(() => undefined);
  const kept = await graphql(`query ($w: ID!) { feedSources(workspaceId: $w) { id updateEvery } }`, { w: WORKSPACE });
  const now = kept.feedSources.find((one) => one.id === archive.id)?.updateEvery;
  record(now === 'HOUR', `saved, the source is read every hour (${now})`);
}
if (edit === 1) await page.keyboard.press('Escape');

await page.evaluate(() => {
  window.localStorage.removeItem('orknux.feeds.pageUpdateSeconds');
  window.localStorage.removeItem('orknux.feeds.pageUpdateMinutes');
});
await sweep();
await finish(browser);
