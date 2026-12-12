/**
 * Explore -> Feeds, end to end, as it is drawn.
 *
 * Adds an RSS source through the + and the dialog (which reads the feed as the
 * address is typed), and then reads what is drawn: one line an entry with its
 * source, its title and its short age, each row about as tall as the picture's;
 * the menu's unread count; an entry opened beside the list with the article
 * the server fetched and reduced to its text, an Open original link to the
 * entry's own page, and one fewer unread in the menu; a summary from a model
 * the server really calls, drawn above the article, folded away by its header
 * (by mouse and keyboard), remembered folded for the next entry and opened
 * whole when it is written again; its length chosen beside who writes it -
 * the gist a line, Detailed the long one, each kept and shown again when its
 * depth is chosen; the list's digest with the same choices, another writer
 * and length giving a shorter one, folded alike; and Refresh finding the entry the publisher
 * added since.
 *
 * Needs the stub, started by hand where both the server and this browser reach
 * it:
 *
 *   python3 scripts/suite/feeds-stub.py 8231
 *
 * and ORKNUX_FEEDS_STUB set to its address (default http://localhost:8231).
 */
import { BASE, WORKSPACE, chooseOption, finish, open, record, selectNode, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_FEEDS_STUB ?? 'http://localhost:8231';
const PREFIX = 'zzFeeds';
const stamp = Date.now();
/** What the stub's article page says, and its model's summary; see feeds-stub.py. */
const ARTICLE_LINE = 'The harbour master said the quay would be open to ferries again from Monday morning.';
const SUMMARY = 'The harbour reopened after six days; ferries sail again from Monday.';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

/* ----------------------------------------------------------- the fixture */

async function sweep() {
  const found = await graphql(
    `query ($w: ID!) { feedSources(workspaceId: $w) { id name url } modelProviders(workspaceId: $w) { id name } }`,
    { w: WORKSPACE },
  );
  for (const old of found.feedSources.filter((one) => (one.url ?? '').startsWith(STUB) || one.name.startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { deleteFeedSource(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  const workflows = await graphql(
    `query ($w: ID!) { workspaceWorkflows(workspaceId: $w, page: 0, size: 200, showHidden: true) { content { id name } } }`,
    { w: WORKSPACE },
  );
  for (const old of workflows.workspaceWorkflows.content.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { removeWorkflow(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.modelProviders.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { removeModelProvider(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  await fetch(`${STUB}/reset`, { method: 'POST' }).catch(() => undefined);
}

await sweep();

const provider = (
  await graphql('mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, name: `${PREFIX}Provider${stamp}`, endpoint: STUB, secret: 'sk-feeds' },
  })
).createModelProvider;
const model = (
  await graphql('mutation ($input: CreateModelInput!) { createModel(input: $input) { id name } }', {
    input: { providerId: provider.id, name: `${PREFIX}Model${stamp}`, modelId: 'stub-feeds', kind: 'CHAT' },
  })
).createModel;
/** A second model, which the stub answers as itself, for the digest's choice of who writes. */
const second = (
  await graphql('mutation ($input: CreateModelInput!) { createModel(input: $input) { id name } }', {
    input: { providerId: provider.id, name: `${PREFIX}Second${stamp}`, modelId: 'stub-feeds-2', kind: 'CHAT' },
  })
).createModel;

/* ------------------------------------------------------------ adding one */

await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="feed-sources"]', { timeout: 25_000 });
record(await page.locator('[data-testid="feed-add-source"]').isVisible(), 'the + to add a source is at the top of the sources menu');

await page.click('[data-testid="feed-add-source"]');
await page.waitForSelector('[data-testid="feed-add-dialog"][open]');
// A site's address: the dialog follows its page to the feed it names.
await page.fill('[data-testid="feed-url"]', `${STUB}/`);
const previewed = await page
  .waitForSelector('[data-testid="feed-preview-title"]', { timeout: 15_000 })
  .then(() => page.textContent('[data-testid="feed-preview-title"]'))
  .catch(() => null);
record(previewed === 'Harbour Gazette', `the dialog reads the feed as its address is typed and shows its title (${previewed})`);
// Both are links: the title to the site, the address to the feed - an address shown and not clickable was a dead end.
const titleHref = await page.locator('[data-testid="feed-preview-title"] a').getAttribute('href').catch(() => null);
const feedHref = await page.locator('[data-testid="feed-preview-url"]').getAttribute('href').catch(() => null);
record(titleHref === `${new URL(STUB).origin}/`, `the preview's title links to the site (${titleHref})`);
record(feedHref !== null && feedHref.startsWith(STUB), `the preview's address is a link to the feed (${feedHref})`);
await page.screenshot({ path: shot('feeds-add.png') });
await page.click('[data-testid="feed-add-submit"]');
await page.waitForSelector('[data-testid="feed-add-dialog"]:not([open])', { state: 'attached', timeout: 15_000 });

const sourceRow = page.locator('[data-testid="feed-source-row"][data-source="Harbour Gazette"]');
await sourceRow.waitFor({ timeout: 15_000 });
const unreadOf = async () => Number((await sourceRow.locator('[data-testid="feed-source-unread"]').textContent().catch(() => '0')) ?? '0');
record((await unreadOf()) === 3, `the menu lists the source, named after its feed, with its three entries unread (${await unreadOf()})`);

/* --------------------------------------------------------------- the list */

await page.click('[data-testid="feed-source-row"][data-source="all"]');
// Choosing All lists afresh: wait for the new list rather than read the one it replaces.
await page.waitForFunction(() => document.querySelector('[data-testid="feed-heading"]')?.textContent === 'All');
await page.waitForTimeout(1_000);
await page.waitForSelector('[data-testid="feed-row"]', { timeout: 15_000 });
const rows = await page.$$eval('[data-testid="feed-row"]', (all) =>
  all.map((row) => ({
    title: row.querySelector('[data-testid="feed-row-title"]')?.textContent ?? '',
    source: row.querySelector('[data-testid="feed-row-source"]')?.textContent ?? '',
    age: row.querySelector('[data-testid="feed-row-age"]')?.textContent ?? '',
    height: row.getBoundingClientRect().height,
    titleWeight: getComputedStyle(row.querySelector('[data-testid="feed-row-title"]')).fontWeight,
  })),
);
const ours = rows.filter((row) => row.source === 'Harbour Gazette');
record(ours.length === 3, `three rows are drawn for the source (${ours.length})`);
record(ours[0]?.title === 'Harbour reopens after storm', `newest first: the first row's title is the newest entry (${ours[0]?.title})`);
record(
  ours.map((row) => row.age).join(' ') === '31min 1h 16h',
  `each row ends in its short age, as the picture does (${ours.map((row) => row.age).join(' ')})`,
);
record(ours.every((row) => row.height >= 20 && row.height <= 34), `rows are tight, one line each (${ours.map((row) => Math.round(row.height)).join(', ')}px)`);
record(Number(ours[0]?.titleWeight) >= 600, `an unread title is bold (${ours[0]?.titleWeight})`);
await page.screenshot({ path: shot('feeds-list.png') });

/* -------------------------------------------------------- reading an entry */

const before = await unreadOf();
const harbour = page.locator('[data-testid="feed-row"]', { hasText: 'Harbour reopens after storm' }).first();
await harbour.locator('[data-testid="feed-row-open"]').click();
await page.waitForSelector('[data-testid="feed-reader"]', { timeout: 10_000 });
const articleText = await page
  .waitForFunction((line) => document.querySelector('[data-testid="feed-article"]')?.textContent?.includes(line), ARTICLE_LINE, { timeout: 20_000 })
  .then(() => true)
  .catch(() => false);
record(articleText, 'the reading pane shows the article, fetched and reduced to its text');
const scripted = await page.$eval('[data-testid="feed-article"]', (one) => one.querySelectorAll('script, nav, footer').length).catch(() => -1);
record(scripted === 0, `none of the page's script, menu or footer is drawn (${scripted})`);
const href = await page.getAttribute('[data-testid="feed-open-original"]', 'href');
record(href === `${STUB}/article/harbour`, `Open original links to the entry's own page (${href})`);
const target = await page.getAttribute('[data-testid="feed-open-original"]', 'target');
record(target === '_blank', 'and opens it in a new tab');
await page.waitForTimeout(500);
record((await unreadOf()) === before - 1, `opening it marks it read: the menu counts one fewer (${before} -> ${await unreadOf()})`);
const readWeight = await harbour.locator('[data-testid="feed-row-title"]').evaluate((one) => getComputedStyle(one).fontWeight);
record(Number(readWeight) < 600, `and its title is no longer bold (${readWeight})`);

// The open entry is marked unlike a row the mouse is over: the accent's wash and a bar down its left edge.
const library = page.locator('[data-testid="feed-row"]', { hasText: 'Library extends its opening hours' }).first();
await library.hover();
const lookOf = (row) => row.evaluate((one) => ({ background: getComputedStyle(one).backgroundColor, bar: getComputedStyle(one).boxShadow }));
const openLook = await lookOf(harbour);
const hoverLook = await lookOf(library);
const openTitle = await harbour.locator('[data-testid="feed-row-title"]').evaluate((one) => getComputedStyle(one).color);
const readTitle = await library.evaluate(() => getComputedStyle(document.body).color);
record(
  openLook.bar.includes('inset') && openLook.background !== hoverLook.background && hoverLook.bar === 'none',
  `the open entry has a bar down its edge and a background unlike a hovered row (${JSON.stringify({ openLook, hoverLook })})`,
);
record(openTitle === readTitle, `and its title stays in full colour though it is read (${openTitle} vs ${readTitle})`);

/* ---------------------------------------------------------------- summary */

await chooseOption(page, '[data-testid="feed-answerer"]', `model:${model.id}`);
await page.click('[data-testid="feed-summarize"]');
const summarized = await page
  .waitForFunction((said) => document.querySelector('[data-testid="feed-summary"]')?.textContent?.includes(said), SUMMARY, { timeout: 30_000 })
  .then(() => true)
  .catch(() => false);
record(summarized, 'Summarize draws the chosen model\'s summary in the pane');
const summaryAbove = await page.evaluate(() => {
  const summary = document.querySelector('[data-testid="feed-summary"]')?.getBoundingClientRect();
  const article = document.querySelector('[data-testid="feed-article"]')?.getBoundingClientRect();
  return summary !== undefined && article !== undefined && summary.bottom <= article.top + 1;
});
record(summaryAbove, 'above the article');
const again = (await page.textContent('[data-testid="feed-summarize"]'))?.trim();
record(again === 'Summarize again', `and the button now offers to ask again (${again})`);
await page.screenshot({ path: shot('feeds-reader.png') });

/* ------------------------------------------------------- folding the summary */

const bodyShown = () => page.locator('[data-testid="feed-summary-body"]').isVisible().catch(() => false);
const toggle = page.locator('[data-testid="feed-summary-toggle"]');
const hasToggle = (await toggle.count()) > 0;
record(hasToggle, 'the summary\'s header is a switch that folds it');
if (hasToggle) {
  record((await toggle.getAttribute('aria-expanded')) === 'true' && (await bodyShown()), 'a summary just written is open');
  await toggle.click();
  const folded = { expanded: await toggle.getAttribute('aria-expanded'), body: await bodyShown(), height: (await page.locator('[data-testid="feed-summary"]').boundingBox())?.height ?? 0 };
  record(folded.expanded === 'false' && !folded.body, `clicking the header hides the summary's body (aria-expanded ${folded.expanded})`);
  record(folded.height > 0 && folded.height < 44, `leaving the header line alone (${Math.round(folded.height)}px)`);
  const trailing = await page.textContent('[data-testid="feed-summary-toggle"]');
  record((trailing ?? '').includes('The harbour reopened'), `with the summary's first words after it (${trailing})`);
  await page.screenshot({ path: shot('feeds-summary-folded.png') });

  // Another entry and back: the fold is remembered, and the kept summary comes back folded.
  await page.locator('[data-testid="feed-row"]', { hasText: 'Library extends its opening hours' }).first().locator('[data-testid="feed-row-open"]').click();
  await page.waitForTimeout(800);
  await harbour.locator('[data-testid="feed-row-open"]').click();
  const kept = await page
    .waitForSelector('[data-testid="feed-summary"]', { timeout: 15_000 })
    .then(() => page.getAttribute('[data-testid="feed-summary"]', 'data-folded'))
    .catch(() => null);
  record(kept === 'true', `opened again, its summary stays folded as it was left (${kept})`);

  // The keyboard opens it as the mouse does.
  await toggle.focus();
  await page.keyboard.press('Enter');
  record((await toggle.getAttribute('aria-expanded')) === 'true' && (await bodyShown()), 'Enter on the header opens it again');
  await page.keyboard.press('Space');
  record((await toggle.getAttribute('aria-expanded')) === 'false', 'and Space folds it');

  // Summarize again: what was just asked for is always shown whole.
  await page.click('[data-testid="feed-summarize"]');
  const reopened = await page
    .waitForFunction(() => document.querySelector('[data-testid="feed-summary-toggle"]')?.getAttribute('aria-expanded') === 'true', undefined, { timeout: 30_000 })
    .then(() => true)
    .catch(() => false);
  record(reopened && (await bodyShown()), 'Summarize again opens the fresh summary, folded or not');
  await page.evaluate(() => window.localStorage.removeItem('orknux.feeds.summaryFolded'));
}

/* ---------------------------------------------------------- summary depth */

const GIST = 'Harbour open again.';
const depthBox = page.locator('[data-testid="feed-summary-depth"]');
const hasDepth = (await depthBox.count()) === 1;
record(hasDepth, 'beside who summarizes, a choice of how long the summary is');
const summaryText = () => page.locator('[data-testid="feed-summary-body"]').textContent().catch(() => null);
if (hasDepth) {
  record((await depthBox.textContent())?.trim() === 'Brief', `it starts on Brief (${(await depthBox.textContent())?.trim()})`);
  await chooseOption(page, '[data-testid="feed-summary-depth"]', 'GIST');
  await page.waitForTimeout(800);
  const offered = (await page.textContent('[data-testid="feed-summarize"]'))?.trim();
  record((await page.locator('[data-testid="feed-summary"]').count()) === 0 && offered === 'Summarize', `the gist has none kept yet, and Summarize offers to write it (${offered})`);
  await page.click('[data-testid="feed-summarize"]');
  const gist = await page
    .waitForFunction((said) => document.querySelector('[data-testid="feed-summary-body"]')?.textContent?.trim() === said, GIST, { timeout: 30_000 })
    .then(() => summaryText())
    .catch(() => summaryText());
  record(gist?.trim() === GIST, `Gist: one line (${gist?.trim()})`);
  await page.screenshot({ path: shot('feeds-summary-gist.png') });

  await chooseOption(page, '[data-testid="feed-summary-depth"]', 'DETAILED');
  await page.waitForTimeout(800);
  if ((await page.locator('[data-testid="feed-summary-body"]').count()) === 0) await page.click('[data-testid="feed-summarize"]');
  const detailed = await page
    .waitForFunction(() => (document.querySelector('[data-testid="feed-summary-body"]')?.textContent ?? '').includes('longest closure'), undefined, { timeout: 30_000 })
    .then(() => summaryText())
    .catch(() => summaryText());
  record((detailed ?? '').includes('longest closure') && (detailed ?? '').length > (gist ?? '').length * 3, `Detailed is the long one, and differs from the gist (${(detailed ?? '').length} characters)`);

  await chooseOption(page, '[data-testid="feed-summary-depth"]', 'GIST');
  const keptGist = await page
    .waitForFunction((said) => document.querySelector('[data-testid="feed-summary-body"]')?.textContent?.trim() === said, GIST, { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  record(keptGist, 'back on Gist, the one kept for it is shown again without asking');
  const remembered = await page.evaluate(() => window.localStorage.getItem('orknux.feeds.summaryDepth'));
  record(remembered === 'GIST', `the choice is remembered in this browser (${remembered})`);
  await chooseOption(page, '[data-testid="feed-summary-depth"]', 'BRIEF');
  await page.evaluate(() => window.localStorage.removeItem('orknux.feeds.summaryDepth'));
}

/* ------------------------------------------------ the list's digest, alike */

await page.click('[data-testid="feed-summarize-list"]');
await page.waitForSelector('[data-testid="feed-digest-summarize"]', { timeout: 10_000 }).catch(() => undefined);
await page.waitForTimeout(1_500);
record(
  (await page.locator('[data-testid="feed-digest-summarize"]').count()) === 1 &&
    (await page.locator('[data-testid="feed-digest-summary"]').count()) === 0 &&
    !(await page.isDisabled('[data-testid="feed-summarize-list"]')),
  'the sparkle opens the digest\'s choices and writes nothing until Summarize is pressed',
);
await page.click('[data-testid="feed-digest-summarize"]');
const briefDigest = await page
  .waitForFunction((said) => (document.querySelector('[data-testid="feed-digest-summary-body"]')?.textContent ?? '').includes(said), SUMMARY, { timeout: 30_000 })
  .then(() => page.textContent('[data-testid="feed-digest-summary-body"]'))
  .catch(() => null);
record(briefDigest !== null, `the sparkle over the list writes a digest, at the length chosen (${briefDigest?.trim().slice(0, 60)})`);
const digestControls = (await page.locator('[data-testid="feed-digest-answerer"]').count()) === 1 && (await page.locator('[data-testid="feed-digest-depth"]').count()) === 1;
record(digestControls, 'the digest has the summary\'s own choices: who writes it, and how long');
if (digestControls) {
  const again = (await page.textContent('[data-testid="feed-digest-summarize"]'))?.trim();
  record(again === 'Summarize again', `and offers to write it again (${again})`);
  await chooseOption(page, '[data-testid="feed-digest-depth"]', 'GIST');
  await chooseOption(page, '[data-testid="feed-digest-answerer"]', `model:${second.id}`);
  await page.waitForTimeout(500);
  record((await page.locator('[data-testid="feed-digest-summary"]').count()) === 0, 'another length and writer have none written yet');
  await page.click('[data-testid="feed-digest-summarize"]');
  const gistDigest = await page
    .waitForFunction(() => (document.querySelector('[data-testid="feed-digest-summary-body"]')?.textContent ?? '').includes('Second model'), undefined, { timeout: 30_000 })
    .then(() => page.textContent('[data-testid="feed-digest-summary-body"]'))
    .catch(() => null);
  record(
    gistDigest?.trim() === 'Second model: Harbour open again.' && gistDigest.length < (briefDigest ?? '').length,
    `the second model's gist of the list, shorter than the brief one (${gistDigest?.trim()})`,
  );
  await page.screenshot({ path: shot('feeds-digest-gist.png') });
  await page.click('[data-testid="feed-digest-summary-toggle"]');
  record(
    (await page.getAttribute('[data-testid="feed-digest-summary-toggle"]', 'aria-expanded')) === 'false' &&
      (await page.locator('[data-testid="feed-digest-summary-body"]').count()) === 0,
    'its header folds it, as an entry\'s summary folds',
  );
  await chooseOption(page, '[data-testid="feed-digest-depth"]', 'BRIEF');
  await chooseOption(page, '[data-testid="feed-digest-answerer"]', `model:${model.id}`);
  const keptDigest = await page
    .waitForFunction((said) => (document.querySelector('[data-testid="feed-digest-summary"]')?.textContent ?? '').includes(said), SUMMARY, { timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  record(keptDigest, 'back on the first, the digest already written is shown without asking');
}
await page.click('[data-testid="feed-digest-close"]').catch(() => undefined);
await page.evaluate(() => window.localStorage.removeItem('orknux.feeds.summaryDepth'));

/* --------------------------------------------------------------- refresh */

await fetch(`${STUB}/bump`, { method: 'POST' });
await page.click('[data-testid="feed-refresh"]');
const refreshed = await page
  .waitForFunction(
    () => [...document.querySelectorAll('[data-testid="feed-row-title"]')].some((one) => one.textContent === 'Council approves the new bridge'),
    undefined,
    { timeout: 20_000 },
  )
  .then(() => true)
  .catch(() => false);
record(refreshed, 'Refresh finds the entry the feed gained since');
const titles = await page.$$eval('[data-testid="feed-row-title"]', (all) => all.map((one) => one.textContent));
record(titles.filter((one) => one === 'Harbour reopens after storm').length === 1, 'and lists nothing twice');
await page.screenshot({ path: shot('feeds-refreshed.png') });

/* ----------------------------------------------------------- mark all read */

await page.click('[data-testid="feed-mark-all-read"]');
await page.waitForTimeout(1_000);
const leftUnread = await sourceRow.locator('[data-testid="feed-source-unread"]').count();
record(leftUnread === 0, 'Mark all as read leaves the source with no unread count');

/* ------------------------------------------------- a workflow from the template */

await page.click('[data-testid="feed-add-source"]');
await page.waitForSelector('[data-testid="feed-add-dialog"][open]');
await page.click('[data-testid="feed-kind-workflow"]');
await page.click('[data-testid="feed-workflow-template"]');
await page.fill('#feed-topic', 'the harbour');
await page.fill('[data-testid="feed-name"]', `${PREFIX} news ${stamp}`);
await page.screenshot({ path: shot('feeds-add-workflow.png') });
await page.click('[data-testid="feed-add-submit"]');
const inEditor = await page
  .waitForURL(/\/workflows\/\d+\/editor/, { timeout: 15_000 })
  .then(() => true)
  .catch(() => false);
record(inEditor, 'the template workflow is made and opened in the editor');
const agentNode = page.locator('.react-flow__node', { hasText: 'Find the news' }).first();
record(await selectNode(page, agentNode, 'the agent node'), 'the template draws the agent node, which can be selected');
const marked = await page
  .locator('[data-workflow-output]')
  .first()
  .getAttribute('aria-checked', { timeout: 10_000 })
  .catch(() => null);
record(marked === 'true', `the agent node's Workflow output switch is on (${marked})`);
await page.screenshot({ path: shot('feeds-template-editor.png') });

await sweep();
await finish(browser);
