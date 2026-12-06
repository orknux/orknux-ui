/**
 * Quick Chat over an article open in Explore -> Feeds is about that article.
 *
 * The panel told the server only the page's label and path, which are the same
 * whichever article is in the reading pane, so "what does this article say"
 * was answered about the workspace's feed sources. The page now says what it
 * has open, the panel sends it with the question, and the server reads the
 * article's text into what the model is told.
 *
 * Asserted, end to end against a real server and the feeds stub as its model:
 *  - the question goes up with the open item - its id and title;
 *  - the model is handed the article's text, which the stub answers only when
 *    it is in the prompt (see QUICK_SAW in feeds-stub.py);
 *  - and, the pane closed, the next question carries no article.
 *
 * Needs the feeds stub, as feeds-check does:
 *
 *   python3 scripts/suite/feeds-stub.py 8231
 *
 * with ORKNUX_FEEDS_STUB set to its address (default http://localhost:8231).
 * It sets the workspace's quick chat model and puts it back, and clears alice's
 * quick chat conversation in the workspace.
 */
import { BASE, WORKSPACE, finish, open, record, shot } from './suite/harness.mjs';

const STUB = process.env.ORKNUX_FEEDS_STUB ?? 'http://localhost:8231';
const PREFIX = 'zzFeedsQuick';
const stamp = Date.now();
/** What the stub's model says when the article reached it, and when it did not; see feeds-stub.py. */
const SAW = 'Quick: the article says ferries sail again from Monday morning.';
const BLIND = 'Quick: I cannot tell which article you mean.';
const SET = 'mutation($w: ID!, $id: ID) { setWorkspaceQuickChatModel(workspaceId: $w, modelId: $id) { id } }';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

async function sweep() {
  const found = await graphql(
    `query ($w: ID!) { feedSources(workspaceId: $w) { id url } modelProviders(workspaceId: $w) { id name } }`,
    { w: WORKSPACE },
  );
  for (const old of found.feedSources.filter((one) => (one.url ?? '').startsWith(STUB))) {
    await graphql('mutation($id: ID!) { deleteFeedSource(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.modelProviders.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { removeModelProvider(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  await fetch(`${STUB}/reset`, { method: 'POST' }).catch(() => undefined);
}

await sweep();
const had = (await graphql('query($w: ID!) { workspace(id: $w) { quickChatModelId } }', { w: WORKSPACE })).workspace.quickChatModelId;

/** What the panel sent with each question. */
const sent = [];

try {
  const provider = (
    await graphql('mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, name: `${PREFIX}Provider${stamp}`, endpoint: STUB, secret: 'sk-feeds' },
    })
  ).createModelProvider;
  const model = (
    await graphql('mutation ($input: CreateModelInput!) { createModel(input: $input) { id } }', {
      input: { providerId: provider.id, name: `${PREFIX}Model${stamp}`, modelId: 'stub-feeds', kind: 'CHAT' },
    })
  ).createModel;
  await graphql(SET, { w: WORKSPACE, id: model.id });
  const source = (
    await graphql('mutation($input: AddFeedSourceInput!) { addFeedSource(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, kind: 'RSS', url: `${STUB}/feed.xml` },
    })
  ).addFeedSource;

  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/quick-chat/asks')) {
      sent.push(JSON.parse(request.postData() ?? '{}'));
    }
  });

  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds?source=${source.id}`, { waitUntil: 'domcontentloaded' });
  // A conversation left from an earlier run is not this one's.
  await page.evaluate((w) => fetch(`/api/workspaces/${w}/quick-chat/thread`, { method: 'DELETE', credentials: 'include' }), WORKSPACE);
  await page.waitForSelector('[data-testid="feed-row"]', { timeout: 25_000 });

  const harbour = page.locator('[data-testid="feed-row"]', { hasText: 'Harbour reopens after storm' }).first();
  await harbour.locator('[data-testid="feed-row-open"]').click();
  await page.waitForSelector('[data-testid="feed-article"]', { timeout: 15_000 });
  const reading = await page.textContent('[data-testid="feed-reader-title"]').catch(() => null);
  record(reading === 'Harbour reopens after storm', `the article is open in the reading pane (${reading})`);

  await page.getByRole('button', { name: 'Ask AI' }).last().click();
  const panel = page.getByTestId('quick-chat-panel');
  await panel.waitFor({ timeout: 5_000 });
  const ask = async (question) => {
    const box = panel.getByRole('textbox', { name: 'Ask about this page' });
    await box.fill(question);
    await box.press('Enter');
  };

  await ask('What does this article say about ferries?');
  const answered = await panel
    .getByText(SAW)
    .or(panel.getByText(BLIND))
    .first()
    .waitFor({ timeout: 30_000 })
    .then(() => true)
    .catch(() => false);
  const first = sent[0]?.page?.subject;
  record(
    first?.kind === 'feedItem' && first?.title === 'Harbour reopens after storm' && typeof first?.id === 'string' && first.id !== '',
    `the question goes up with the open article (${JSON.stringify(first ?? null)})`,
  );
  const drawn = (await panel.textContent()) ?? '';
  record(answered && drawn.includes(SAW), `and the model was handed its text, so the answer is about it (${drawn.includes(BLIND) ? BLIND : answered ? 'answered' : 'no answer'})`);
  await page.screenshot({ path: shot('feeds-quick-chat.png') });

  // The pane closed, the next question is about no article.
  await page.keyboard.press('Escape');
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds?source=${source.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="feed-row"]', { timeout: 25_000 });
  record(await page.locator('[data-testid="feed-article"]').count() === 0, 'after a reload no article is open');
  await page.getByRole('button', { name: 'Ask AI' }).last().click();
  await panel.waitFor({ timeout: 5_000 });
  await ask('And now?');
  await panel.getByText(BLIND).first().waitFor({ timeout: 30_000 }).catch(() => undefined);
  record(sent.length >= 2 && sent[sent.length - 1]?.page?.subject === undefined, `with nothing open the question carries no article (${sent.length} sent)`);
} finally {
  await graphql(SET, { w: WORKSPACE, id: had }).catch(() => undefined);
  await page.evaluate((w) => fetch(`/api/workspaces/${w}/quick-chat/thread`, { method: 'DELETE', credentials: 'include' }), WORKSPACE).catch(() => undefined);
  await sweep();
}
await finish(browser);
