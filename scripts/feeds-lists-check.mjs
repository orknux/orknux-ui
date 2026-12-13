/**
 * Explore -> Feeds: a person's lists of sources, and sources private unless
 * shared - as they are drawn, for two people.
 *
 * - The rail draws a default list named after the person signed in, holding
 *   their sources, under All.
 * - Its pencil, Edit the list, renames it.
 * - New list makes another, drawn as a row of its own.
 * - A source dragged onto that list is drawn under it, in from its edge.
 * - Choosing the list lists the entries of its sources and of no other.
 * - A new source is private: a second person of the workspace, signed in in a
 *   browser of their own, has no row for it.
 * - Visibility is the list's: Edit the source has no checkbox, and Add a
 *   source says the list a source goes into and whether that is shared.
 * - Visible to everybody in the workspace, ticked in Edit the list, says what
 *   it does to the list's source and shares both: the second person has the
 *   list, with its owner's name and its source under it, and neither offers
 *   them a pencil or a bin; they can file the source among their own.
 * - Moved by its owner into a private list, the source is asked about first
 *   and then gone for the second person, even where they had filed it.
 * - On a phone's width a list and its source are chips in one row.
 *
 * The sources are made by an OPML import, which reads nothing, so no feed has
 * to be reachable; their entries are answered by a route standing in for
 * feedItems, one an asked-for source, so which entries are drawn says which
 * sources the page asked for. The second person is an internal user the check
 * makes, holding a role made for it that opens this workspace and nothing
 * more - an administrator would be allowed to edit a shared source, which is
 * exactly what must not be what this sees. All of it is undone at the end: the
 * sources and the list removed, the default list's name put back, the role
 * taken off the workspace and deleted, and the user left with no role and a
 * password nobody knows.
 */
import { BASE, USER, WORKSPACE, chooseOption, finish, open, record, shot } from './suite/harness.mjs';

const PREFIX = 'zzLists';
const MATE = 'zzfeedlistsmate';
const ROLE = 'zzfeedlistsreader';
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;
const stamp = Date.now();
const KEPT = `${PREFIX} kept ${stamp}`;
const OTHER = `${PREFIX} other ${stamp}`;
const LIST = `${PREFIX} reading ${stamp}`;
const renamed = `${PREFIX} mine ${stamp}`;

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

/* ----------------------------------------------------------- the fixture */

async function sweep() {
  const found = await graphql('query ($w: ID!) { feedSources(workspaceId: $w) { id name } }', { w: WORKSPACE });
  for (const old of found.feedSources.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteFeedSource(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  const lists = await graphql('query ($w: ID!) { feedLists(workspaceId: $w) { id name isDefault } }', { w: WORKSPACE }).catch(() => ({ feedLists: [] }));
  for (const old of lists.feedLists.filter((one) => one.name.startsWith(PREFIX) && !one.isDefault)) {
    await graphql('mutation ($id: ID!) { deleteFeedList(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

const me = (await graphql('query ($s: String) { users(search: $s) { username displayName } }', { s: USER })).users.find((one) => one.username === USER);
const myName = me?.displayName ?? USER;
const workspace = (await graphql('query ($id: ID!) { workspace(id: $id) { name description roles { id } adminRoles { id } } }', { id: WORKSPACE })).workspace;

let roleId;
let mateId;
let other;
let defaultBefore = null;

async function reader() {
  const roles = (await graphql('{ roles { id name } }')).roles;
  roleId = roles.find((one) => one.name === ROLE)?.id ?? (await graphql('mutation ($input: RoleInput!) { createRole(input: $input) { id } }', { input: { name: ROLE } })).createRole.id;
  await graphql('mutation ($id: ID!, $input: UpdateWorkspaceInput!) { updateWorkspace(id: $id, input: $input) { id } }', {
    id: WORKSPACE,
    input: {
      name: workspace.name,
      description: workspace.description,
      roleIds: [...new Set([...workspace.roles.map((one) => one.id), roleId])],
      adminRoleIds: workspace.adminRoles.map((one) => one.id),
    },
  });
  const held = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: MATE })).users.find((one) => one.username === MATE);
  mateId = held?.id;
  if (mateId === undefined) {
    mateId = (await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', { input: { username: MATE, displayName: 'Feed Lists Mate', roleIds: [roleId] } })).createUser.id;
  } else {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id: mateId, input: { displayName: 'Feed Lists Mate', roleIds: [roleId] } });
  }
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: MATE_PASSWORD });
}

async function undo() {
  await sweep().catch(() => undefined);
  if (defaultBefore !== null) {
    await graphql('mutation ($id: ID!, $n: String) { updateFeedList(id: $id, name: $n, collapsed: false) { id } }', { id: defaultBefore.id, n: defaultBefore.name }).catch(() => undefined);
  }
  await graphql('mutation ($id: ID!, $input: UpdateWorkspaceInput!) { updateWorkspace(id: $id, input: $input) { id } }', {
    id: WORKSPACE,
    input: { name: workspace.name, description: workspace.description, roleIds: workspace.roles.map((one) => one.id), adminRoleIds: workspace.adminRoles.map((one) => one.id) },
  }).catch(() => undefined);
  if (mateId !== undefined) {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id: mateId, input: { displayName: 'Feed Lists Mate', roleIds: [] } }).catch(() => undefined);
    await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: `zz-${crypto.randomUUID()}` }).catch(() => undefined);
  }
  if (roleId !== undefined) await graphql('mutation ($id: ID!) { deleteRole(id: $id) }', { id: roleId }).catch(() => undefined);
}

/** Two private sources, read by nothing: an OPML import keeps them without fetching. */
async function sources() {
  const opml = `<?xml version="1.0"?><opml version="2.0"><head><title>t</title></head><body>
    <outline type="rss" text="${KEPT}" title="${KEPT}" xmlUrl="https://kept-${stamp}.invalid/feed.xml"/>
    <outline type="rss" text="${OTHER}" title="${OTHER}" xmlUrl="https://other-${stamp}.invalid/feed.xml"/>
  </body></opml>`;
  const added = (await graphql('mutation ($w: ID!, $o: String!) { importFeedOpml(workspaceId: $w, opml: $o) { added { id name } } }', { w: WORKSPACE, o: opml })).importFeedOpml.added;
  return Object.fromEntries(added.map((one) => [one.name, one.id]));
}

/** feedItems answered with one entry per source asked for - every source the page knows of where it asks for none. */
async function cannedEntries(target, names) {
  await target.route(`${BASE}/graphql`, async (route) => {
    const body = route.request().postDataJSON();
    if (typeof body?.query !== 'string' || !body.query.includes('feedItems(')) return route.continue();
    const asked = body.variables?.sourceIds ?? (body.variables?.sourceId ? [body.variables.sourceId] : Object.keys(names));
    const items = asked
      .filter((id) => names[id] !== undefined)
      .map((id, at) => ({
        id: `${9_000_000 + at}`,
        sourceId: id,
        sourceName: names[id],
        title: `Entry of ${names[id]}`,
        link: null,
        summary: null,
        author: null,
        imageUrl: null,
        publishedAt: new Date(Date.now() - at * 60_000).toISOString(),
        read: false,
        bookmarked: false,
        discussionUrl: null,
        points: null,
        commentCount: null,
      }));
    await route.fulfill({ json: { data: { feedItems: { items, page: 0, size: 50, hasMore: false } } } });
  });
}

const row = (target, name) => target.locator(`[data-testid="feed-source-row"][data-source="${name}"]`);
const listRow = (target, name) => target.locator(`[data-testid="feed-list-row"][data-list="${name}"]`);

try {
  await sweep();
  const ids = await sources();
  const names = Object.fromEntries(Object.entries(ids).map(([name, id]) => [id, name]));
  await cannedEntries(page, names);
  await reader();

  /* ---------------------------------------------------- the default list */

  await page.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="feed-sources"]', { timeout: 25_000 });
  const defaultRow = page.locator('[data-testid="feed-list-row"][data-default="true"]');
  await defaultRow.first().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined);
  const defaultName = await defaultRow.first().getAttribute('data-list').catch(() => null);
  const held = (await graphql('query ($w: ID!) { feedLists(workspaceId: $w) { id name isDefault } }', { w: WORKSPACE }).catch(() => ({ feedLists: [] }))).feedLists;
  defaultBefore = held.find((one) => one.isDefault) ?? null;
  record(defaultName !== null, `the rail draws a default list (${defaultName})`);
  record(defaultBefore === null || defaultBefore.name !== myName || defaultName === myName, `named after the person signed in where they have not renamed it ("${defaultName}", they are "${myName}")`);
  const keptBox = await row(page, KEPT).boundingBox();
  const defaultBox = await defaultRow.first().boundingBox();
  record(
    keptBox !== null && defaultBox !== null && keptBox.y > defaultBox.y && keptBox.x > defaultBox.x,
    `a new source is drawn under the default list, in from its edge (list ${JSON.stringify(defaultBox)}, source ${JSON.stringify(keptBox)})`,
  );

  // Renamed through Edit the list.
  await defaultRow.first().locator('[data-testid="feed-list-choose"]').click().catch(() => undefined);
  await page.click('[data-testid="feed-list-edit"]', { timeout: 5_000 }).catch(() => undefined);
  await page.fill('[data-testid="feed-list-name"]', renamed).catch(() => undefined);
  await page.click('[data-testid="feed-list-save"]').catch(() => undefined);
  await listRow(page, renamed).waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
  record((await listRow(page, renamed).count()) === 1, 'the pencil renames the default list, and the rail draws the new name');
  record((await page.locator('[data-testid="feed-heading"]').innerText().catch(() => '')) === renamed, 'and the heading over the entries says it');

  /* --------------------------------------------------------- a new list */

  await page.click('[data-testid="feed-new-list"]', { timeout: 5_000 }).catch(() => undefined);
  const newName = page.locator('[data-testid="feed-new-list-name"]');
  await newName.fill(LIST).catch(() => undefined);
  await newName.press('Enter').catch(() => undefined);
  await listRow(page, LIST).waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
  record((await listRow(page, LIST).count()) === 1, 'New list makes a list, drawn as a row of its own');

  // A source dragged onto it.
  await row(page, KEPT).dragTo(listRow(page, LIST), { timeout: 5_000 }).catch(() => undefined);
  const inList = page.locator(`[data-testid="feed-list-sources"][data-list="${LIST}"] [data-testid="feed-source-row"][data-source="${KEPT}"]`);
  await inList.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
  const listBox = await listRow(page, LIST).boundingBox();
  const movedBox = await inList.boundingBox().catch(() => null);
  record(
    movedBox !== null && listBox !== null && movedBox.y > listBox.y && movedBox.x > listBox.x,
    `a source dragged onto the list is drawn under it (list ${JSON.stringify(listBox)}, source ${JSON.stringify(movedBox)})`,
  );

  // Choosing the list lists its sources' entries and no other's.
  await listRow(page, LIST).locator('[data-testid="feed-list-choose"]').click().catch(() => undefined);
  await page.waitForTimeout(800);
  const titles = await page.locator('[data-testid="feed-row-title"]').allInnerTexts();
  record(
    titles.includes(`Entry of ${KEPT}`) && !titles.includes(`Entry of ${OTHER}`),
    `choosing the list lists its source's entries and not the other's (${JSON.stringify(titles.filter((one) => one.includes(PREFIX)))})`,
  );
  await page.screenshot({ path: shot('feeds-lists.png') }).catch(() => undefined);

  /* ---------------------------------------------- the second person */

  other = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
  });
  const signedIn = await other.request.post(`${BASE}/api/session`, { data: { username: MATE, password: MATE_PASSWORD } });
  record(signedIn.ok(), `the second person signs in (${signedIn.status()})`);
  const mate = await other.newPage();
  await mate.goto(`${BASE}/workspace/${WORKSPACE}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  await mate.waitForSelector('[data-testid="feed-list-row"]', { timeout: 25_000 }).catch(() => undefined);
  record(
    (await mate.locator('[data-testid="feed-list-row"][data-default="true"]').getAttribute('data-list').catch(() => null)) === 'Feed Lists Mate',
    'the second person has a default list of their own, named after them',
  );
  record((await row(mate, KEPT).count()) === 0 && (await row(mate, OTHER).count()) === 0, 'a new source is private: the second person has no row for either');

  // No checkbox on a source any more: who sees it is its list's to say.
  await row(page, KEPT).click();
  await page.click('[data-testid="feed-edit-source"]', { timeout: 5_000 });
  await page.waitForSelector('[data-testid="feed-edit-dialog"][open]', { timeout: 5_000 });
  record((await page.locator('[data-testid="feed-edit-shared"]').count()) === 0, 'Edit the source carries no visibility of its own');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="feed-edit-dialog"]', { state: 'hidden', timeout: 5_000 }).catch(() => undefined);

  // Add a source says where a source goes, and whether that list is shared - private, here.
  await listRow(page, LIST).locator('[data-testid="feed-list-choose"]').click();
  await page.click('[data-testid="feed-add-source"]');
  const into = page.locator('[data-testid="feed-add-into"]');
  await into.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
  const intoText = (await into.innerText().catch(() => '')).replace(/\s+/g, ' ');
  record(
    (await page.locator('[data-testid="feed-add-shared"]').count()) === 0 && intoText.includes(LIST) && /Private|Prywatna/.test(intoText),
    `Add a source has no checkbox, and says the list it goes into and that it is private ("${intoText}")`,
  );
  await page.click('[data-testid="feed-add-close"]');

  // A private list carries a lock beside its name; a shared one carries none.
  record((await listRow(page, LIST).locator('[data-testid="feed-list-private"]').count()) === 1, 'a private list shows a lock beside its name');
  // The list shared through Edit the list, which says first what that does to its source.
  await page.click('[data-testid="feed-list-edit"]', { timeout: 5_000 });
  await page.waitForSelector('[data-testid="feed-list-dialog"][open]', { timeout: 5_000 });
  record(!(await page.isChecked('[data-testid="feed-list-shared"]')), 'Edit the list says it is not visible to everybody');
  await page.check('[data-testid="feed-list-shared"]');
  const warned = await page.locator('[data-testid="feed-list-sharing"]').innerText().catch(() => '');
  record(warned.length > 0, `ticking it says its source becomes visible to everybody ("${warned}")`);
  await page.click('[data-testid="feed-list-save"]');
  await page.waitForSelector('[data-testid="feed-list-dialog"]', { state: 'hidden', timeout: 10_000 }).catch(() => undefined);
  await row(page, KEPT).locator('[data-testid="feed-source-shared"]').waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
  record(
    (await listRow(page, LIST).getAttribute('data-shared')) === 'true' && (await row(page, KEPT).locator('[data-testid="feed-source-shared"]').count()) === 1,
    'once shared, the list and its source carry the shared mark',
  );
  record((await listRow(page, LIST).locator('[data-testid="feed-list-private"]').count()) === 0, 'and the lock is gone');

  await mate.reload({ waitUntil: 'domcontentloaded' });
  const theirList = listRow(mate, LIST);
  await theirList.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined);
  record((await theirList.getAttribute('data-owner').catch(() => null)) !== null, `the second person now has the list, with its owner's name (${await theirList.getAttribute('data-owner').catch(() => null)})`);
  const underIt = mate.locator(`[data-testid="feed-list-sources"][data-list="${LIST}"] [data-testid="feed-source-row"][data-source="${KEPT}"]`);
  record((await underIt.count()) === 1, 'with its source under it');
  record((await row(mate, OTHER).count()) === 0, 'and still not the source left in a private list');
  await theirList.locator('[data-testid="feed-list-choose"]').click().catch(() => undefined);
  await mate.waitForTimeout(500);
  record((await mate.locator('[data-testid="feed-list-edit"]').count()) === 0 && (await mate.locator('[data-testid="feed-list-remove"]').count()) === 0, 'chosen, the list offers them no pencil and no bin');
  await underIt.click().catch(() => undefined);
  await mate.waitForSelector('[data-testid="feed-move-to-list"]', { timeout: 5_000 }).catch(() => undefined);
  record(
    (await mate.locator('[data-testid="feed-edit-source"]').count()) === 0 && (await mate.locator('[data-testid="feed-remove-source"]').count()) === 0,
    'nor does its source: read-only',
  );
  // Filed with Move to list, the way a phone does it, among their own.
  await chooseOption(mate, '[data-testid="feed-move-to-list"]', { label: 'Feed Lists Mate' }).catch(() => undefined);
  await mate.waitForTimeout(600);
  const filed = mate.locator(`[data-testid="feed-list-sources"][data-list="Feed Lists Mate"] [data-testid="feed-source-row"][data-source="${KEPT}"]`);
  record((await filed.count()) === 1, 'Move to list files it in the second person\'s own list as well');

  // Moved by its owner into a private list: asked first, then gone for everybody else.
  await row(page, KEPT).first().click();
  await chooseOption(page, '[data-testid="feed-move-to-list"]', { label: renamed }).catch(() => undefined);
  const asking = page.locator('dialog[open]').filter({ hasText: /Make the source private|Uczyń źródło prywatnym/ });
  await asking.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
  record((await asking.count()) === 1, 'moving the shared source into a private list asks first');
  await asking.getByRole('button', { name: /^(Move|Przenieś)$/ }).click().catch(() => undefined);
  await page.waitForTimeout(800);
  await mate.reload({ waitUntil: 'domcontentloaded' });
  await mate.waitForSelector('[data-testid="feed-list-row"]', { timeout: 15_000 }).catch(() => undefined);
  await mate.waitForTimeout(500);
  record((await row(mate, KEPT).count()) === 0, 'and then the second person no longer has it anywhere, not even where they had filed it');

  /* ------------------------------------------------ a phone's width */

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const chipList = await listRow(page, renamed).boundingBox();
  const chipSource = await row(page, KEPT).first().boundingBox();
  record(
    chipList !== null && chipSource !== null && Math.abs(chipList.y + chipList.height / 2 - (chipSource.y + chipSource.height / 2)) < 6 && chipSource.x > chipList.x,
    `on a phone the list and its source are chips in one row (list ${JSON.stringify(chipList)}, source ${JSON.stringify(chipSource)})`,
  );
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  record(scroll <= 1, `and the page does not scroll sideways (${scroll}px)`);
} catch (failed) {
  record(false, `the check could not go on: ${failed instanceof Error ? failed.message.slice(0, 400) : String(failed)}`);
} finally {
  await other?.close().catch(() => undefined);
  await undo();
}

await finish(browser);
