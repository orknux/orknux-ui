/**
 * Explore -> Feeds' Add a source dialog, past the address box: an address typed
 * without its scheme, an address that cannot be read, Discover, an OPML file
 * imported and the sources exported - read off what is drawn.
 *
 * - An address typed as people type them, `host/`, with no `http://`: the
 *   dialog reads it, shows the feed, and Add keeps it. It used to be a url
 *   input, which the browser refused to submit with nothing drawn, so Add
 *   looked as if it did nothing.
 * - A source edited: its address changed - typed without its scheme, read as
 *   it is typed - and its name; its items then come from the new address, and
 *   what it held stays. An address that is no feed is refused in the dialog.
 * - An address that is no feed: Add says why, in the dialog, beside its
 *   buttons, where it can be seen.
 * - Discover without its directory: the server refusing feedCatalog (answered
 *   here by page.route) is said in the dialog, with what still works and Try
 *   again; Address still reads a feed; and once the directory answers, Try
 *   again draws the list.
 * - Discover: the directory orknux.ai serves - here the feeds stub's small one,
 *   see below - all of it listed; a country picked; a search over titles,
 *   descriptions and addresses; a row chosen and read below the list as a
 *   pasted address is; Add on the row, which then says Added, and the source in
 *   the menu.
 * - Import OPML: a file picked, its feeds listed with a box each - the new ones
 *   ticked, the one already a source marked Added, the one listed twice
 *   marked - and the button counting what will be added; imported, the new
 *   sources are in the menu.
 * - Export OPML: a file downloaded holding the RSS sources.
 *
 * Needs the feeds stub, as feeds-check does, where both the server and this
 * browser reach it:
 *
 *   python3 scripts/suite/feeds-stub.py 8231
 *
 * with ORKNUX_FEEDS_STUB set to its address (default http://localhost:8231).
 *
 * **The server is pointed at the stub as its orknux.ai**: 8101 runs with
 * ORKNUX_MARKETPLACE_URL=http://192.168.0.190:8231/graphql (recreate8101.sh).
 * The stub answers feedCatalog with a directory of seven feeds and hands every
 * other question on to orknux.ai, so the marketplace keeps working. The server
 * keeps the directory for feed.catalog.hours, so a server pointed elsewhere
 * since its last start is still answering the directory it last asked for.
 *
 * Adding from Discover reads a real feed - xkcd's - so the server needs the
 * internet for that one step, as it does for any feed a person adds from it.
 */
import { readFile } from 'node:fs/promises';

import { BASE, WORKSPACE, chooseOption, finish, open, record, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_FEEDS_STUB ?? 'http://localhost:8231';
const XKCD = 'https://xkcd.com/rss.xml';
const OPML_HOST = 'opml-check.invalid';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

async function sweep() {
  const found = await graphql(`query ($w: ID!) { feedSources(workspaceId: $w) { id url } }`, { w: WORKSPACE });
  for (const old of found.feedSources.filter((one) => (one.url ?? '').startsWith(STUB) || (one.url ?? '').includes(OPML_HOST) || (one.url ?? '').includes('xkcd.com'))) {
    await graphql('mutation($id: ID!) { deleteFeedSource(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  await fetch(`${STUB}/reset`, { method: 'POST' }).catch(() => undefined);
}

async function openDialog() {
  await page.click('[data-testid="feed-add-source"]');
  await page.waitForSelector('[data-testid="feed-add-dialog"][open]');
}

async function closeDialog() {
  // Escape is the dialog's own cancel, and the one way out that every build of it has.
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="feed-add-dialog"]:not([open])', { state: 'attached', timeout: 10_000 });
}

const sourceRow = (name) => page.locator(`[data-testid="feed-source-row"][data-source="${name}"]`);

await sweep();
await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="feed-sources"]', { timeout: 25_000 });

/* -------------------------------------------- an address without its scheme */

await openDialog();
const bare = STUB.replace(/^https?:\/\//, '');
await page.fill('[data-testid="feed-url"]', `${bare}/`);
const bareTitle = await page
  .waitForSelector('[data-testid="feed-preview-title"]', { timeout: 20_000 })
  .then(() => page.textContent('[data-testid="feed-preview-title"]'))
  .catch(() => null);
record(bareTitle === 'Harbour Gazette', `an address typed without http:// is read as it is typed, and its feed shown (${bareTitle})`);
await page.click('[data-testid="feed-add-submit"]');
const bareKept = await page
  .waitForSelector('[data-testid="feed-add-dialog"]:not([open])', { state: 'attached', timeout: 20_000 })
  .then(() => sourceRow('Harbour Gazette').waitFor({ timeout: 10_000 }))
  .then(() => true)
  .catch(() => false);
record(bareKept, 'and Add keeps it: the dialog closes and the menu lists the source');
if (!bareKept) await closeDialog().catch(() => undefined);

/* ---------------------------------------------- editing a source's address */

if (bareKept) {
  await sourceRow('Harbour Gazette').click();
  const editButton = await page
    .waitForSelector('[data-testid="feed-edit-source"]', { timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  record(editButton, 'a source has Edit, beside Remove');
  if (editButton) {
    await page.click('[data-testid="feed-edit-source"]');
    await page.waitForSelector('[data-testid="feed-edit-dialog"][open]');
    // The dialog opens and then fills its fields in the next render: wait for the address rather than read the empty box.
    await page.waitForFunction(() => document.querySelector('[data-testid="feed-edit-url"]')?.value !== '', undefined, { timeout: 5_000 }).catch(() => undefined);
    const shownUrl = await page.inputValue('[data-testid="feed-edit-url"]');
    record(shownUrl === `${STUB}/feed.xml`, `its dialog shows the address it reads (${shownUrl})`);
    // Moved, and typed without its scheme: read as typed, as Add reads one.
    await page.fill('[data-testid="feed-edit-url"]', `${bare}/moved.xml`);
    const movedTitle = await page
      .waitForSelector('[data-testid="feed-edit-dialog"] [data-testid="feed-preview-title"]', { timeout: 20_000 })
      .then(() => page.textContent('[data-testid="feed-edit-dialog"] [data-testid="feed-preview-title"]'))
      .catch(() => null);
    record(movedTitle === 'Harbour Gazette, moved', `the new address is read as it is typed (${movedTitle})`);
    await page.fill('[data-testid="feed-edit-name"]', 'Harbour news');
    await page.click('[data-testid="feed-edit-save"]');
    await page.waitForSelector('[data-testid="feed-edit-dialog"]:not([open])', { state: 'attached', timeout: 20_000 }).catch(() => undefined);
    const renamed = await sourceRow('Harbour news')
      .waitFor({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    record(renamed, 'saved, the source is renamed in the menu');
    const fromNew = await page
      .waitForFunction(() => [...document.querySelectorAll('[data-testid="feed-row-title"]')].some((one) => one.textContent === 'Ferry timetable changes'), undefined, { timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    record(fromNew, 'and its items come from the new address');
    const titles = await page.$$eval('[data-testid="feed-row-title"]', (all) => all.map((one) => one.textContent));
    record(titles.includes('Library extends its opening hours') && titles.filter((one) => one === 'Harbour reopens after storm').length === 1, `the items it held stay, none twice (${titles.length})`);
    const kept = await graphql(`query ($w: ID!) { feedSources(workspaceId: $w) { name url } }`, { w: WORKSPACE });
    const now = kept.feedSources.find((one) => one.name === 'Harbour news');
    record(now?.url === `${STUB}/moved.xml`, `the address kept is the full one (${now?.url})`);
    await page.screenshot({ path: shot('feeds-edited.png') });

    // An address that is no feed: refused in the dialog, in words.
    await page.click('[data-testid="feed-edit-source"]');
    await page.waitForSelector('[data-testid="feed-edit-dialog"][open]');
    await page.fill('[data-testid="feed-edit-url"]', `${STUB}/article/harbour`);
    await page.waitForTimeout(800);
    await page.click('[data-testid="feed-edit-save"]');
    const refusedEdit = await page
      .waitForSelector('[data-testid="feed-edit-error"]', { timeout: 20_000 })
      .then(() => page.textContent('[data-testid="feed-edit-error"]'))
      .catch(() => null);
    record((refusedEdit ?? '').includes('names no feed'), `an address that is no feed is refused in the dialog (${refusedEdit})`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="feed-edit-dialog"]:not([open])', { state: 'attached', timeout: 10_000 }).catch(() => undefined);
  }
}

/* ------------------------------------------ an address that cannot be read */

await openDialog();
await page.fill('[data-testid="feed-url"]', `${STUB}/article/harbour`);
await page.waitForTimeout(800);
await page.click('[data-testid="feed-add-submit"]');
const refusal = await page
  .waitForSelector('[data-testid="feed-add-error"]', { timeout: 20_000 })
  .then(() =>
    page.evaluate(() => {
      const error = document.querySelector('[data-testid="feed-add-error"]');
      const dialog = document.querySelector('[data-testid="feed-add-dialog"]');
      const submit = document.querySelector('[data-testid="feed-add-submit"]');
      if (error === null || dialog === null || submit === null) return null;
      const box = error.getBoundingClientRect();
      const frame = dialog.getBoundingClientRect();
      const button = submit.getBoundingClientRect();
      const style = getComputedStyle(error);
      return {
        text: error.textContent ?? '',
        seen: box.height > 0 && box.width > 0 && style.visibility === 'visible' && Number(style.opacity) > 0.5,
        inside: box.top >= frame.top && box.bottom <= frame.bottom && box.top >= 0 && box.bottom <= window.innerHeight,
        near: button.top - box.bottom < 80,
      };
    }),
  )
  .catch(() => null);
record(refusal !== null && refusal.text.includes('names no feed'), `Add on an address that is no feed says why (${refusal?.text})`);
record(refusal?.seen === true && refusal?.inside === true, 'the reason is drawn inside the dialog, on screen');
record(refusal?.near === true, 'just above the buttons that were pressed');
await closeDialog();

/* --------------------------------------------- Discover without its directory */

const UNAVAILABLE = "The feed directory on orknux.ai can't be reached right now";
await page.route('**/graphql', async (route) => {
  if ((route.request().postData() ?? '').includes('feedCatalog')) {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: null, errors: [{ message: UNAVAILABLE, extensions: { code: 'FeedCatalogUnavailable', classification: 'INTERNAL_ERROR' } }] }),
    });
  } else {
    await route.continue();
  }
});
await openDialog();
const hasDiscover = (await page.locator('[data-testid="feed-way-discover"]').count()) === 1;
if (hasDiscover) {
  await page.click('[data-testid="feed-way-discover"]');
  const said = await page
    .waitForSelector('[data-testid="feed-discover-error"]', { timeout: 10_000 })
    .then((one) => one.textContent())
    .catch(() => null);
  record(said === UNAVAILABLE, `without its directory, Discover says so (${said})`);
  const way = await page.textContent('[data-testid="feed-discover-unavailable"]').catch(() => '');
  record((way ?? '').includes('You can still add a feed by its address or import OPML.'), 'and says what still adds a feed');
  record((await page.locator('[data-testid="feed-discover-retry"]').count()) === 1, 'with Try again');
  await page.screenshot({ path: shot('feeds-discover-unavailable.png') });

  await page.click('[data-testid="feed-way-address"]');
  await page.fill('[data-testid="feed-url"]', `${bare}/feed.xml`);
  const stillReads = await page
    .waitForSelector('[data-testid="feed-preview-title"]', { timeout: 20_000 })
    .then(() => page.textContent('[data-testid="feed-preview-title"]'))
    .catch(() => null);
  record(stillReads === 'Harbour Gazette', `Address still reads a feed meanwhile (${stillReads})`);

  await page.click('[data-testid="feed-way-discover"]');
  await page.waitForSelector('[data-testid="feed-discover-retry"]', { timeout: 10_000 }).catch(() => undefined);
  await page.unroute('**/graphql');
  await page.click('[data-testid="feed-discover-retry"]').catch(() => undefined);
  const listed = await page
    .waitForSelector('[data-testid="feed-discover-row"]', { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  record(listed, 'once the directory answers, Try again draws the list');
} else {
  record(false, 'without its directory, Discover says so (no Discover)');
  await page.unroute('**/graphql');
}
await closeDialog();

/* ---------------------------------------------------------------- Discover */

await openDialog();
const discoverTab = await page
  .waitForSelector('[data-testid="feed-way-discover"]', { timeout: 5_000 })
  .then(() => true)
  .catch(() => false);
record(discoverTab, 'the dialog offers Discover beside the address');
if (discoverTab) {
  await page.click('[data-testid="feed-way-discover"]');
  await page.waitForSelector('[data-testid="feed-discover-row"]', { timeout: 20_000 });
  const every = await page.locator('[data-testid="feed-discover-row"]').count();
  record(every === 7, `Discover lists the whole directory orknux.ai serves - the stub's seven feeds (${every})`);
  const sizes = await page.evaluate(() => {
    const picker = document.querySelector('[data-testid="feed-discover-category"]');
    const search = document.querySelector('[data-testid="feed-discover-search"]')?.parentElement;
    if (picker === null || search === null || search === undefined) return null;
    return {
      picker: picker.getBoundingClientRect().height,
      search: search.getBoundingClientRect().height,
      pickerFont: parseFloat(getComputedStyle(picker).fontSize),
      searchFont: parseFloat(getComputedStyle(search.querySelector('input')).fontSize),
    };
  });
  record(
    sizes !== null && Math.abs(sizes.picker - sizes.search) <= 1 && Math.abs(sizes.pickerFont - sizes.searchFont) <= 1,
    `the topic picker and the search box are one height and one size (${sizes?.picker}px / ${sizes?.search}px, ${sizes?.pickerFont}px / ${sizes?.searchFont}px type)`,
  );
  const width = await page.$eval('[data-testid="feed-add-dialog"]', (one) => one.getBoundingClientRect().width);
  record(width >= 540, `and the dialog widens for it (${Math.round(width)}px)`);
  const attribution = await page.textContent('[data-testid="feed-discover-attribution"]');
  record((attribution ?? '').includes('feeds-stub.py') && (attribution ?? '').includes('(CC0-1.0)'), `the list says where it comes from, and its licence (${attribution})`);

  await chooseOption(page, '[data-testid="feed-discover-category"]', 'countries/poland');
  await page.waitForTimeout(300);
  const polish = await page.$$eval('[data-testid="feed-discover-row"]', (rows) => rows.map((row) => row.getAttribute('data-url') ?? ''));
  record(polish.length === 3 && polish.some((url) => url.includes('newsweek.pl')), `a country narrows it to that country's feeds (${polish.length})`);
  await chooseOption(page, '[data-testid="feed-discover-category"]', '');

  await page.fill('[data-testid="feed-discover-search"]', 'xkcd');
  await page.waitForTimeout(300);
  const found = await page.$$eval('[data-testid="feed-discover-row"]', (rows) => rows.map((row) => row.getAttribute('data-url')));
  record(found.length === 1 && found[0] === XKCD, `searching finds the feed by its title (${found.join(', ')})`);
  await page.fill('[data-testid="feed-discover-search"]', 'webcomic of romance');
  await page.waitForTimeout(300);
  const byWords = await page.$$eval('[data-testid="feed-discover-row"]', (rows) => rows.map((row) => row.getAttribute('data-url')));
  record(byWords.includes(XKCD), `and by the words of its description (${byWords.length} rows)`);
  await page.fill('[data-testid="feed-discover-search"]', 'xkcd.com/rss');

  const row = page.locator(`[data-testid="feed-discover-row"][data-url="${XKCD}"]`);
  await row.locator('[data-testid="feed-discover-pick"]').click();
  const peeked = await page
    .waitForSelector('[data-testid="feed-preview-title"]', { timeout: 25_000 })
    .then(() => page.textContent('[data-testid="feed-preview-title"]'))
    .catch(() => null);
  record(peeked === 'xkcd.com', `choosing a row reads its feed below the list, as a pasted address is read (${peeked})`);
  await page.screenshot({ path: shot('feeds-discover-chosen.png') });
  await row.locator('[data-testid="feed-discover-add"]').click();
  const addedHere = await row
    .locator('[data-testid="feed-discover-added"]')
    .waitFor({ timeout: 25_000 })
    .then(() => true)
    .catch(() => false);
  const said = await row.locator('[data-testid="feed-discover-refused"]').textContent().catch(() => null);
  record(addedHere, `Add on the row keeps the feed, and the row then says Added${said === null ? '' : ` (${said})`}`);
  const kept = await sourceRow('xkcd.com')
    .waitFor({ timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  record(kept, 'and the menu behind the dialog lists it, while the dialog stays open for the next');

  await page.fill('[data-testid="feed-discover-search"]', '');
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot('feeds-discover.png') });
  await closeDialog();
} else {
  await closeDialog();
}

/* ------------------------------------------------------------- Import OPML */

const OPML = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0"><head><title>From another reader</title></head><body>
  <outline text="Local">
    <outline text="Harbour Gazette" type="rss" xmlUrl="${STUB}/moved.xml"/>
    <outline text="Town hall">
      <outline text="Council minutes" type="rss" xmlUrl="https://${OPML_HOST}/council.xml"/>
    </outline>
    <outline text="Ferry times" type="rss" xmlUrl="https://${OPML_HOST}/ferries.xml"/>
    <outline text="Ferry times again" type="rss" xmlUrl="https://${OPML_HOST}/ferries.xml"/>
  </outline>
</body></opml>`;

await openDialog();
const opmlTab = await page
  .waitForSelector('[data-testid="feed-way-opml"]', { timeout: 5_000 })
  .then(() => true)
  .catch(() => false);
record(opmlTab, 'the dialog offers Import OPML beside Discover');
if (opmlTab) {
  await page.click('[data-testid="feed-way-opml"]');
  await page.setInputFiles('[data-testid="feed-opml-file"]', { name: 'subscriptions.opml', mimeType: 'text/x-opml', buffer: Buffer.from(OPML) });
  await page.waitForSelector('[data-testid="feed-opml-row"]', { timeout: 15_000 });
  const listed = await page.$$eval('[data-testid="feed-opml-row"]', (rows) =>
    rows.map((row) => ({
      url: row.getAttribute('data-url'),
      ticked: row.querySelector('[data-testid="feed-opml-tick"]').checked,
      disabled: row.querySelector('[data-testid="feed-opml-tick"]').disabled,
      problem: row.querySelector('[data-testid="feed-opml-problem"]')?.textContent ?? null,
    })),
  );
  record(listed.length === 4, `the file's four feeds are listed, nested folders and all (${listed.length})`);
  record(
    listed.filter((one) => one.ticked).map((one) => one.url).join(' ') === `https://${OPML_HOST}/council.xml https://${OPML_HOST}/ferries.xml`,
    `the two new ones start ticked (${listed.filter((one) => one.ticked).length})`,
  );
  record(listed[0]?.problem === 'Added' && listed[0]?.disabled === true, `the feed already a source is marked Added, and cannot be ticked (${listed[0]?.problem})`);
  record(listed[3]?.problem === 'Listed twice', `the one listed twice says so (${listed[3]?.problem})`);
  const button = (await page.textContent('[data-testid="feed-add-submit"]'))?.trim();
  record(button === 'Import 2 feeds', `the button counts what will be added (${button})`);
  await page.screenshot({ path: shot('feeds-opml.png') });
  await page.click('[data-testid="feed-add-submit"]');
  await page.waitForSelector('[data-testid="feed-add-dialog"]:not([open])', { state: 'attached', timeout: 15_000 }).catch(() => undefined);
  const imported = await Promise.all(
    ['Council minutes', 'Ferry times'].map((name) =>
      sourceRow(name)
        .waitFor({ timeout: 10_000 })
        .then(() => true)
        .catch(() => false),
    ),
  );
  record(imported.every(Boolean), 'imported, both new sources are in the menu');
  await page.screenshot({ path: shot('feeds-opml-imported.png') });
} else {
  await closeDialog();
}

/* -------------------------------------------------------------- Export OPML */

const exportButton = await page
  .waitForSelector('[data-testid="feed-export-opml"]', { timeout: 3_000 })
  .then(() => true)
  .catch(() => false);
record(exportButton, 'the sources menu offers Export OPML');
if (exportButton) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), page.click('[data-testid="feed-export-opml"]')]);
  const text = await readFile(await download.path(), 'utf8');
  record(download.suggestedFilename() === 'feeds.opml', `it downloads feeds.opml (${download.suggestedFilename()})`);
  record(text.includes('<opml version="2.0">') && text.includes(`xmlUrl="${STUB}/moved.xml"`) && text.includes('Council minutes'), 'holding the RSS sources');
}

await sweep();
await finish(browser);
