/**
 * Admin -> Settings -> Feed sources, as drawn and as obeyed.
 *
 * An administrator chooses the block list, adds a rule naming a domain with a
 * note, and saves with the page's one Save; the section then has to say how
 * many existing sources the rule stops, and the tester has to answer an
 * address under that domain with the rule marked. A source the workspace
 * already had there - kept from an OPML file, so nothing has to be reachable -
 * has to be marked in the Feeds sidebar and say why above its entries.
 * Adding an RSS address and a Mastodon server under the domain through the
 * Add a source dialog has to be refused in the dialog, with the note. Under
 * the allow list, an address the rule does not name is refused. Somebody who
 * is not an administrator neither sees the section nor can read the policy.
 *
 * Every host is under `.invalid`, which never resolves: a refusal here is the
 * policy's, never a server's. Installation-wide, so it is put back however
 * the run ends, and the person it makes is left holding no role and a
 * password nobody knows.
 */
import { BASE, WORKSPACE, open, record, drawn, shot, finish, chooseOption } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 1000 } });

const DOMAIN = 'policy-check.invalid';
const NOTE = 'Policy check: not news';
const KEPT = 'Policy check kept feed';
const STRANGER = 'zzfeedpolicy';
const STRANGER_PASSWORD = 'Feed-policy-check-1';

async function putBack() {
  await graphql('mutation { saveFeedPolicy(input: { mode: OFF, rules: [] }) { mode } }').catch(() => undefined);
}

async function sweep() {
  const held = await graphql('query ($w: ID!) { feedSources(workspaceId: $w) { id name } }', { w: WORKSPACE }).catch(() => ({ feedSources: [] }));
  for (const one of held.feedSources.filter((source) => source.name === KEPT)) {
    await graphql('mutation ($id: ID!) { deleteFeedSource(id: $id) }', { id: one.id }).catch(() => undefined);
  }
}

let strangerId;

/** Somebody signed in who is no administrator: an internal user holding no role. */
async function stranger() {
  const held = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: STRANGER })).users.find((one) => one.username === STRANGER);
  strangerId =
    held?.id ??
    (await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', { input: { username: STRANGER, displayName: 'Feed Policy Stranger', roleIds: [] } }))
      .createUser.id;
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: strangerId, p: STRANGER_PASSWORD });
}

async function disarm() {
  if (strangerId === undefined) return;
  await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', {
    id: strangerId,
    input: { displayName: 'Feed Policy Stranger', roleIds: [] },
  }).catch(() => undefined);
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: strangerId, p: `zz-${crypto.randomUUID()}` }).catch(
    () => undefined,
  );
}

/** Asks the tester and waits for its answer to be drawn. */
async function ask(address) {
  await page.locator('#feed-policy-test-address').fill(address);
  await page.locator('#feed-policy-test').click();
  const outcome = page.locator('[data-feed-policy-test-outcome]');
  await outcome.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined);
  return {
    outcome: (await outcome.getAttribute('data-feed-policy-test-outcome').catch(() => null)) ?? null,
    text: (await outcome.textContent().catch(() => '')) ?? '',
  };
}

async function saveThePage() {
  await page.getByRole('button', { name: 'Save the settings on this page' }).click();
  // Saved once the mode on screen is the server's.
  await page.waitForTimeout(1500);
}

let other;
let sectionThere = false;
await putBack();
await sweep();

try {
  // A source the workspace has already, at an address under the domain: kept from OPML, which reads nothing first.
  const opml = `<opml version="2.0"><body><outline type="rss" text="${KEPT}" xmlUrl="https://news.${DOMAIN}/feed.xml"/></body></opml>`;
  const imported = await graphql('mutation ($w: ID!, $o: String!) { importFeedOpml(workspaceId: $w, opml: $o) { added { id } } }', { w: WORKSPACE, o: opml });
  record(imported.importFeedOpml.added.length === 1, 'fixture: a source under the domain is kept from OPML');

  await page.goto(`${BASE}/admin/settings#feed-sources`, { waitUntil: 'domcontentloaded' });
  if (await drawn(page, 'the settings page')) {
    const heading = page.locator('h2#feed-sources');
    const there = await heading.waitFor({ state: 'visible', timeout: 20_000 }).then(() => true).catch(() => false);
    record(there, 'the Feed sources section has a heading');
    sectionThere = there;

    if (there) {
      record(await page.locator('[data-feed-policy-mode="OFF"]').isChecked(), 'an installation nobody touched reads any source');

      await page.locator('[data-feed-policy-mode="BLOCK"]').check();
      await page.locator('#feed-policy-add-rule').click();
      const row = page.locator('[data-feed-rule="1"]');
      await row.locator('[data-feed-rule-value]').fill(DOMAIN);
      await row.locator('[data-feed-rule-note]').fill(NOTE);
      const drawnRow = await row.boundingBox().catch(() => null);
      record(drawnRow !== null && drawnRow.height > 0 && drawnRow.width > 0, 'the rule is drawn as a row');

      // Before saving, the count is of the rules as they are on the page.
      const impact = page.locator('[data-feed-policy-impact]');
      await page.waitForFunction(() => Number(document.querySelector('[data-feed-policy-impact]')?.getAttribute('data-feed-policy-impact') ?? '0') > 0, null, { timeout: 10_000 }).catch(() => undefined);
      const before = (await impact.textContent().catch(() => '')) ?? '';
      record(/As on this page, this blocks 1 existing sources in 1 workspaces\./.test(before), `before saving, it says what it would stop: "${before.slice(0, 120)}"`);

      await saveThePage();
      const held = (await graphql('{ feedPolicy { mode rules { match value kind note } impact { sources workspaces } } }')).feedPolicy;
      record(
        held.mode === 'BLOCK' && held.rules.length === 1 && held.rules[0].value === DOMAIN && held.rules[0].note === NOTE && held.rules[0].match === 'HOST',
        `the server holds the rule as it was drawn: ${JSON.stringify(held.rules)}`,
      );
      const after = (await impact.textContent().catch(() => '')) ?? '';
      record(/^This blocks 1 existing sources in 1 workspaces\./.test(after), `saved, it says what it stops: "${after.slice(0, 120)}"`);
      await page.locator('[data-feed-policy-impact] summary').click().catch(() => undefined);
      const listed = await page.locator('[data-feed-policy-affected]').allTextContents();
      record(listed.length === 1 && listed[0].includes(`news.${DOMAIN}`), `and which: ${JSON.stringify(listed)}`);

      const blocked = await ask(`https://www.${DOMAIN}/rss`);
      record(blocked.outcome === 'BLOCKED' && blocked.text.includes('Blocked by rule 1.') && blocked.text.includes(NOTE), `the tester refuses a subdomain, naming rule 1: "${blocked.text}"`);
      record((await page.locator('[data-feed-rule="1"][data-feed-rule-decides]').count()) === 1, 'and the rule it names is marked');
      const fine = await ask('https://example.org/feed.xml');
      record(fine.outcome === 'NOT_BLOCKED', `an address no rule names is allowed: ${fine.outcome}`);
      await chooseOption(page, '#feed-policy-test-kind', 'MASTODON');
      const server = await ask(`mastodon.${DOMAIN}`);
      record(server.outcome === 'BLOCKED', `a Mastodon server under the domain is refused too: ${server.outcome}`);
      await page.screenshot({ path: shot('feeds-policy-settings.png') });
    }
  }

  // The source the workspace already had: marked in the sidebar, and why above its entries.
  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  const kept = page.locator(`[data-testid="feed-source-row"][data-source="${KEPT}"]`);
  const keptThere = await kept.first().waitFor({ state: 'visible', timeout: 20_000 }).then(() => true).catch(() => false);
  record(keptThere, 'the kept source is in the sidebar');
  if (keptThere) {
    record((await kept.locator('[data-testid="feed-source-blocked"]').count()) === 1, 'it is marked as stopped');
    await kept.first().click();
    const note = page.locator('[data-testid="feed-source-blocked-note"]');
    const said = await note.waitFor({ state: 'visible', timeout: 10_000 }).then(() => note.textContent()).catch(() => null);
    record(said === `Blocked by the installation's feed policy: ${NOTE}`, `and says why above its entries: "${said}"`);
  }

  // Adding under the domain, through the dialog: an RSS address, then a Mastodon server.
  await page.click('[data-testid="feed-add-source"]');
  const dialog = page.locator('[data-testid="feed-add-dialog"][open]');
  await dialog.waitFor({ state: 'visible', timeout: 10_000 });
  await page.fill('[data-testid="feed-url"]', `https://blog.${DOMAIN}/feed.xml`);
  const rssRefusal = dialog.locator('[role="alert"]', { hasText: "Blocked by the installation's feed policy" });
  const rssSaid = await rssRefusal.first().waitFor({ state: 'visible', timeout: 15_000 }).then(() => rssRefusal.first().textContent()).catch(() => null);
  record(rssSaid === `Blocked by the installation's feed policy: ${NOTE}`, `an RSS address under the domain is refused in the dialog, with the note: "${rssSaid}"`);
  const rssAdd = await graphql('mutation ($input: AddFeedSourceInput!) { addFeedSource(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, kind: 'RSS', url: `https://blog.${DOMAIN}/feed.xml` },
  }).then(() => 'added', (refused) => String(refused));
  record(rssAdd.includes('"code":"FeedSourceBlocked"'), `and Add itself refuses it: ${rssAdd.slice(0, 160)}`);

  if ((await dialog.getByTestId('feed-kind-mastodon').count()) === 1) {
    await dialog.getByTestId('feed-kind-mastodon').click();
    await dialog.getByTestId('feed-mastodon-instance').fill(`mastodon.${DOMAIN}`);
    await dialog.getByTestId('feed-mastodon-target').fill('rust');
    const problem = dialog.getByTestId('feed-mastodon-problem');
    const mastodonSaid = await problem.waitFor({ state: 'visible', timeout: 15_000 }).then(() => problem.textContent()).catch(() => null);
    record(mastodonSaid === `Blocked by the installation's feed policy: ${NOTE}`, `a Mastodon server under the domain is refused in the dialog, with the note: "${mastodonSaid}"`);
  } else {
    record(false, 'the dialog offers Mastodon');
  }
  const mastodonAdd = await graphql('mutation ($input: AddFeedSourceInput!) { addFeedSource(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, kind: 'MASTODON', mastodon: { instance: `mastodon.${DOMAIN}`, timeline: 'TAG', target: 'rust' } },
  }).then(() => 'added', (refused) => String(refused));
  record(mastodonAdd.includes('"code":"FeedSourceBlocked"'), `and Add itself refuses the Mastodon source: ${mastodonAdd.slice(0, 160)}`);
  await page.screenshot({ path: shot('feeds-policy-refused.png') });
  await page.keyboard.press('Escape');

  // The allow list, with the same rule: what it does not name is refused.
  await page.goto(`${BASE}/admin/settings#feed-sources`, { waitUntil: 'domcontentloaded' });
  const allow = page.locator('[data-feed-policy-mode="ALLOW"]');
  if (await allow.waitFor({ state: 'visible', timeout: 20_000 }).then(() => true).catch(() => false)) {
    await allow.check();
    await saveThePage();
    const mode = (await graphql('{ feedPolicy { mode } }')).feedPolicy.mode;
    record(mode === 'ALLOW', `the allow list is saved: ${mode}`);
    const unlisted = await ask('https://elsewhere.invalid/feed.xml');
    record(unlisted.outcome === 'NOT_LISTED', `the tester refuses what the allow list does not name: ${unlisted.outcome}`);
    const listedOne = await ask(`https://news.${DOMAIN}/feed.xml`);
    record(listedOne.outcome === 'ALLOWED' && listedOne.text.includes('Allowed by rule 1.'), `and allows what it names: "${listedOne.text}"`);
    const elsewhere = await graphql('mutation ($input: AddFeedSourceInput!) { addFeedSource(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, kind: 'RSS', url: 'https://elsewhere.invalid/feed.xml' },
    }).then(() => 'added', (refused) => String(refused));
    record(elsewhere.includes('"code":"FeedSourceNotAllowed"') && elsewhere.includes('only the sources on its allow list may be read'), `Add refuses an unlisted address: ${elsewhere.slice(0, 200)}`);
  } else {
    record(false, 'the mode can be chosen again');
  }

  // Somebody who is no administrator: no section, and no answer. Not made on a server with no section to hide.
  if (!sectionThere) throw new Error('no Feed sources section on this server');
  await stranger();
  other = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const signedIn = await other.request.post(`${BASE}/api/session`, { data: { username: STRANGER, password: STRANGER_PASSWORD } });
  record(signedIn.ok(), `somebody who is no administrator signs in (${signedIn.status()})`);
  const theirs = await other.request.post(`${BASE}/graphql`, { data: { query: '{ feedPolicy { mode } }' } });
  const answered = await theirs.json().catch(() => ({}));
  record(answered.errors !== undefined && answered.data?.feedPolicy == null, `the policy is not read to them: ${JSON.stringify(answered).slice(0, 160)}`);
  const strangerPage = await other.newPage();
  await strangerPage.goto(`${BASE}/admin/settings#feed-sources`, { waitUntil: 'domcontentloaded' });
  await strangerPage.waitForTimeout(4000);
  record((await strangerPage.locator('h2#feed-sources').count()) === 0, 'and the section is not drawn for them');
} finally {
  await putBack();
  await sweep();
  await disarm();
  await other?.close().catch(() => undefined);
}

await finish(browser);
