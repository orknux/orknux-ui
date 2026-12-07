/**
 * The Feeds chapter's pictures (group G): the page reading an article with its
 * summary, the list's digest, and a feed being added.
 *
 * The sources are the stand-in's news site (`../seed/g-feeds.mjs`), whose
 * address is a port on the machine taking the pictures; where it is drawn - the
 * address typed into Add a source - it is shown as a publisher's own.
 */

const OPENED = 'How we cut first-reply times on chat by a third';

/** Replaces each `[real, shown]` in the page's text and fields. Runs in the page, so it carries everything it uses. */
function shownAs(pairs) {
  const swap = (text) => pairs.reduce((said, [real, shown]) => said.split(real).join(shown), text);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (pairs.some(([real]) => node.nodeValue?.includes(real))) node.nodeValue = swap(node.nodeValue);
  }
  for (const field of document.querySelectorAll('input, textarea')) {
    if (pairs.some(([real]) => field.value?.includes(real))) field.value = swap(field.value);
  }
}

export async function shots(ctx) {
  const { ws, gql } = ctx;
  const { feedSources } = await gql(`{ feedSources(workspaceId: "${ws}") { id url } }`).catch(() => ({ feedSources: [] }));
  const site = /^(https?:\/\/[^/]+)\/news\//.exec(feedSources.find((one) => one.url?.includes('/news/'))?.url ?? '')?.[1];
  if (!site) return [];
  const { models } = await gql(`{ models(workspaceId: "${ws}") { id name } }`);
  const writer = models.find((one) => one.name === 'Writer');
  const feeds = `/workspace/${ws}/explore/feeds`;
  const hide = [
    [`${site}/news/extra.xml`, 'https://cxdigest.example/feed.xml'],
    [site, 'https://news.northwind.example'],
  ];

  /** The page with the Writer chosen to summarize, briefly, and nothing dragged. */
  const fresh = async (page) => {
    await page.evaluate((by) => {
      if (by) localStorage.setItem('orknux.feeds.answeredBy', by);
      localStorage.setItem('orknux.feeds.summaryDepth', 'BRIEF');
      localStorage.removeItem('orknux.feeds.summaryFolded');
      localStorage.removeItem('orknux.feeds.sources-width');
      localStorage.removeItem('orknux.feeds.reader-width');
    }, writer ? `model:${writer.id}` : null);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="feed-row"]', { timeout: 20_000 });
  };

  return [
    // The three panes: the sources, the list, and an article open with the summary the seed kept.
    {
      name: 'feeds',
      path: feeds,
      waitFor: '[data-testid="feed-row"]',
      prepare: async (page) => {
        await fresh(page);
        await page.locator('[data-testid="feed-row"]', { hasText: OPENED }).first().click();
        await page.waitForSelector('[data-testid="feed-summary"]', { timeout: 20_000 });
        await page.waitForTimeout(600);
      },
      redact: shownAs,
      redactWith: hide,
    },
    // The sparkle over the list: a digest of everything listed.
    {
      name: 'feeds-digest',
      path: feeds,
      waitFor: '[data-testid="feed-row"]',
      prepare: async (page) => {
        await fresh(page);
        await page.click('[data-testid="feed-summarize-list"]');
        await page.waitForSelector('[data-testid="feed-digest-summarize"]', { timeout: 10_000 });
        await page.click('[data-testid="feed-digest-summarize"]');
        await page.waitForSelector('[data-testid="feed-digest-summary"]', { timeout: 30_000 });
        await page.waitForTimeout(600);
      },
      redact: shownAs,
      redactWith: hide,
    },
    // Add a source, with an address typed and the feed it leads to previewed.
    {
      name: 'feeds-add-source',
      path: feeds,
      waitFor: '[data-testid="feed-row"]',
      prepare: async (page) => {
        await fresh(page);
        await page.click('[data-testid="feed-add-source"]');
        await page.waitForSelector('[data-testid="feed-url"]', { timeout: 10_000 });
        await page.fill('[data-testid="feed-url"]', `${site}/news/extra.xml`);
        await page.waitForSelector('[data-testid="feed-preview-title"]', { timeout: 20_000 });
        await page.waitForTimeout(600);
      },
      redact: shownAs,
      redactWith: hide,
    },
  ];
}
