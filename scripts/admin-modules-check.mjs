/**
 * Orknux Modular: Admin -> Settings -> Modules switches pages and whole
 * perspectives off for the people using the installation.
 *
 * - The section draws a tree: each perspective (AI, Chat, Design, Explore,
 *   Flow, Workspace) with a switch, and its pages under it, each with its own.
 * - Feeds switched off there, and saved, is said at a glance in the summary.
 * - For somebody who is not an administrator, Feeds is then gone from Explore's
 *   menu, from the phone's drawer and from Quick actions; its address shows the
 *   "switched off" screen; and the browser never fetches the Feeds page's code
 *   - no request for its chunk all the while it is off.
 * - The server refuses that person Feeds' own query, with the code the
 *   interface translates.
 * - The Design perspective switched off takes Design out of the top bar and
 *   the drawer.
 * - An administrator opening Feeds by its address is shown the same screen
 *   with a way to open it anyway, marked as switched off for users.
 * - Reset to all on, saved, brings everything back.
 *
 * Makes its own second person - a role opening the fixture workspace and an
 * internal user holding only that - and puts everything back in a `finally`:
 * the switches as they were, the workspace's roles as they were, and the user
 * left with no role and a password nobody knows.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const READER = 'zzmodulereader';
const ROLE = 'zzmodulereader';
const READER_PASSWORD = `zz-${crypto.randomUUID()}`;
const W = `/workspace/${WORKSPACE}`;

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

let offBefore = null;
let rolesBefore = null;
let workspaceBefore = null;
let readerId;
let reader;
let phone;
let roleId;
/** Set once everything is back on: from then the reader opening Feeds must fetch its code, which proves the watch can see it. */
let backOn = false;

/** The interface's request for the Feeds page's own code, by the chunk's name. */
const isFeedsChunk = (url) => /\/FeedsPage[-.][^/]*\.js/.test(url) || /\/pages\/explore\/FeedsPage\.tsx/.test(url);

async function saveSettings() {
  await page.click('button[aria-label="Save the settings on this page"]');
  await page.waitForFunction(() => document.body.innerText.includes('Saved.'), null, { timeout: 15_000 }).catch(() => undefined);
}

async function readerQuery(context, query, variables = {}) {
  const answer = await context.request.post(`${BASE}/graphql`, { data: { query, variables } });
  return answer.json();
}

try {
  /* ---------------------------------------------------------- the fixture */
  offBefore = (await graphql('{ modulesSwitchedOff }')).modulesSwitchedOff;
  await graphql('mutation { resetModules { id } }');

  const roles = (await graphql('{ roles { id name } }')).roles;
  const role = roles.find((one) => one.name === ROLE) ?? (await graphql('mutation ($i: RoleInput!) { createRole(input: $i) { id name } }', { i: { name: ROLE } })).createRole;
  roleId = role.id;
  workspaceBefore = (await graphql('query ($id: ID!) { workspace(id: $id) { name description roles { id } adminRoles { id } } }', { id: WORKSPACE })).workspace;
  rolesBefore = workspaceBefore.roles.map((one) => one.id);
  await graphql('mutation ($id: ID!, $i: UpdateWorkspaceInput!) { updateWorkspace(id: $id, input: $i) { id } }', {
    id: WORKSPACE,
    i: { name: workspaceBefore.name, description: workspaceBefore.description, roleIds: [...new Set([...rolesBefore, role.id])] },
  });
  const held = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: READER })).users.find((one) => one.username === READER);
  readerId =
    held?.id ??
    (await graphql('mutation ($i: UserInput!) { createUser(input: $i) { id } }', { i: { username: READER, displayName: 'Module Reader', roleIds: [role.id] } })).createUser.id;
  await graphql('mutation ($id: ID!, $i: UserInput!) { updateUser(id: $id, input: $i) { id } }', { id: readerId, i: { displayName: 'Module Reader', roleIds: [role.id] } });
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: readerId, p: READER_PASSWORD });

  /* ------------------------------------------------------------ the tree */
  await page.goto(`${BASE}/admin/settings#modules`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="modules-tree"]', { timeout: 25_000 });
  const perspectives = await page.$$eval('[data-testid="modules-tree"] > section[data-module]', (all) => all.map((one) => one.getAttribute('data-module')));
  record(
    JSON.stringify(perspectives) === JSON.stringify(['ai', 'chat', 'design', 'explore', 'flow', 'workspace']),
    `the section draws each perspective, in the top bar's order (${perspectives.join(', ')})`,
  );
  const explorePages = await page.$$eval('[data-testid="modules-tree"] > section[data-module="explore"] [data-module]', (all) => all.map((one) => one.getAttribute('data-module')));
  record(
    JSON.stringify(explorePages) === JSON.stringify(['explore.research', 'explore.diagrams', 'explore.feeds']),
    `and under Explore its pages, each with a switch (${explorePages.join(', ')})`,
  );
  const switches = await page.locator('[data-testid="modules-tree"] [role="switch"]').count();
  record(switches > perspectives.length * 2, `every perspective and every page has a switch (${switches})`);
  record((await page.locator('[data-testid="modules-summary"]').innerText()).includes('Every module is on'), 'and the summary says every module is on');

  /* ----------------------------------------------- Feeds switched off */
  await page.click('[data-testid="module-switch-explore.feeds"]');
  await saveSettings();
  await page.waitForFunction(() => (document.querySelector('[data-testid="modules-summary"]')?.textContent ?? '').includes('Feeds'), null, { timeout: 10_000 }).catch(() => undefined);
  const summary = await page.locator('[data-testid="modules-summary"]').innerText();
  record(summary.includes('Switched off for users') && summary.includes('Feeds'), `Feeds switched off and saved is said at a glance ("${summary.trim()}")`);
  await page.screenshot({ path: shot('admin-modules.png'), fullPage: false });
  record((await graphql('{ modulesSwitchedOff }')).modulesSwitchedOff.includes('explore.feeds'), 'and the server holds it off');

  /* ---------------------------------------------- what the reader sees */
  const chunkRequests = [];
  const chunkRequestsBackOn = [];
  const watch = (context) =>
    context.on('request', (request) => {
      if (isFeedsChunk(request.url())) (backOn ? chunkRequestsBackOn : chunkRequests).push(request.url());
    });

  reader = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
  });
  watch(reader);
  const signedIn = await reader.request.post(`${BASE}/api/session`, { data: { username: READER, password: READER_PASSWORD } });
  record(signedIn.ok(), `the reader, who is no administrator, signs in (${signedIn.status()})`);
  const readerPage = await reader.newPage();
  await readerPage.goto(`${BASE}${W}/explore/research`, { waitUntil: 'domcontentloaded' });
  await readerPage.waitForSelector(`a[href$="/explore/diagrams"]`, { timeout: 25_000 }).catch(() => undefined);
  record((await readerPage.locator(`a[href$="/explore/diagrams"]`).count()) > 0, "Explore's menu is drawn for the reader");
  record((await readerPage.locator(`a[href$="/explore/feeds"]`).count()) === 0, 'and Feeds is not in it');

  // Quick actions: typing its name offers nothing that goes there.
  await readerPage.click('input[aria-label="Quick actions"]');
  await readerPage.keyboard.type('Feeds');
  await readerPage.waitForTimeout(800);
  const offered = await readerPage.$$eval('[role="listbox"] [role="option"]', (all) => all.map((one) => (one.textContent ?? '').trim()));
  record(!offered.some((one) => /^Feeds(?![a-z])/.test(one)), `Quick actions does not offer Feeds (${offered.slice(0, 5).join(' | ') || 'nothing'})`);
  await readerPage.keyboard.press('Escape');

  await readerPage.goto(`${BASE}${W}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  const offShown = await readerPage.waitForSelector('[data-testid="module-off"]', { timeout: 20_000 }).then(() => true).catch(() => false);
  record(offShown, "Feeds' address shows the switched-off screen");
  record(
    (await readerPage.locator('[data-testid="module-off"]').innerText().catch(() => '')).includes('switched off by your administrator'),
    'which says it is switched off by the administrator',
  );
  record((await readerPage.locator('[data-testid="module-off-open"]').count()) === 0, 'and offers the reader no way to open it anyway');
  await readerPage.screenshot({ path: shot('admin-modules-reader-off.png') });

  const refused = await readerQuery(reader, 'query ($w: ID!) { feedSources(workspaceId: $w) { id } }', { w: WORKSPACE });
  const code = refused.errors?.[0]?.extensions?.code;
  record(code === 'ModuleSwitchedOff', `the server refuses the reader Feeds' own query (${code ?? JSON.stringify(refused).slice(0, 120)})`);

  /* --------------------------------------------------- on the phone */
  phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
  });
  watch(phone);
  await phone.request.post(`${BASE}/api/session`, { data: { username: READER, password: READER_PASSWORD } });
  const phonePage = await phone.newPage();
  await phonePage.goto(`${BASE}${W}/explore/research`, { waitUntil: 'domcontentloaded' });
  await phonePage.waitForSelector('[data-testid="shell-menu-button"]', { timeout: 25_000 });
  await phonePage.click('[data-testid="shell-menu-button"]');
  await phonePage.waitForSelector('[data-testid="drawer-sections"]', { state: 'visible', timeout: 10_000 }).catch(() => undefined);
  await phonePage.waitForTimeout(400);
  const drawerDiagrams = await phonePage.locator('a[href$="/explore/diagrams"]:visible').count();
  const drawerFeeds = await phonePage.locator('a[href$="/explore/feeds"]').count();
  record(drawerDiagrams > 0 && drawerFeeds === 0, `the phone's drawer lists Explore's pages without Feeds (diagrams ${drawerDiagrams}, feeds ${drawerFeeds})`);

  /* ------------------------------------------- a perspective switched off */
  await graphql('mutation { setModuleEnabled(id: "design", enabled: false) { id } }');
  await readerPage.goto(`${BASE}${W}/explore/research`, { waitUntil: 'domcontentloaded' });
  await readerPage.waitForSelector('nav[aria-label="Sections"]', { timeout: 25_000 });
  await readerPage.waitForFunction(() => (document.querySelector('nav[aria-label="Sections"]')?.textContent ?? '').includes('Explore'), null, { timeout: 10_000 }).catch(() => undefined);
  const bar = await readerPage.locator('nav[aria-label="Sections"]').first().innerText();
  record(!/\bDesign\b/.test(bar) && /\bExplore\b/.test(bar), `Design switched off is gone from the reader's top bar ("${bar.replace(/\s+/g, ' ').trim()}")`);
  await phonePage.goto(`${BASE}${W}/explore/research`, { waitUntil: 'domcontentloaded' });
  await phonePage.waitForSelector('[data-testid="shell-menu-button"]', { timeout: 25_000 });
  await phonePage.click('[data-testid="shell-menu-button"]');
  await phonePage.waitForTimeout(500);
  const drawerBar = await phonePage.locator('[data-testid="drawer-sections"]').innerText().catch(() => '');
  record(!/\bDesign\b/.test(drawerBar) && /\bExplore\b/.test(drawerBar), `and from the phone's drawer ("${drawerBar.replace(/\s+/g, ' ').trim()}")`);
  await readerPage.goto(`${BASE}${W}/design/documents`, { waitUntil: 'domcontentloaded' });
  record(
    await readerPage.waitForSelector('[data-testid="module-off"]', { timeout: 20_000 }).then(() => true).catch(() => false),
    'and a page under it shows the switched-off screen',
  );

  record(chunkRequests.length === 0, `the reader's browsers never fetched the Feeds page's code (${chunkRequests.length} requests${chunkRequests.length ? `: ${chunkRequests[0]}` : ''})`);

  /* ------------------------------------------------ the administrator */
  await page.goto(`${BASE}${W}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  const adminOff = await page.waitForSelector('[data-testid="module-off"]', { timeout: 20_000 }).then(() => true).catch(() => false);
  record(adminOff, 'an administrator at the address sees the same screen');
  const openAnyway = page.locator('[data-testid="module-off-open"]');
  record((await openAnyway.count()) === 1, 'with a way to open it anyway');
  if ((await openAnyway.count()) === 1) {
    await openAnyway.click();
    record(
      await page.waitForSelector('[data-testid="module-off-badge"]', { timeout: 20_000 }).then(() => true).catch(() => false),
      'which opens the page marked as switched off for users',
    );
  }

  /* ------------------------------------------------------------ reset */
  await page.goto(`${BASE}/admin/settings#modules`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="modules-reset"]', { timeout: 25_000 });
  await page.click('[data-testid="modules-reset"]');
  await saveSettings();
  await page.waitForFunction(() => (document.querySelector('[data-testid="modules-summary"]')?.textContent ?? '').includes('Every module is on'), null, { timeout: 10_000 }).catch(() => undefined);
  record((await page.locator('[data-testid="modules-summary"]').innerText()).includes('Every module is on'), 'Reset to all on, saved, says every module is on');
  record((await graphql('{ modulesSwitchedOff }')).modulesSwitchedOff.length === 0, 'and the server holds nothing off');
  await readerPage.goto(`${BASE}${W}/explore/research`, { waitUntil: 'domcontentloaded' });
  await readerPage.waitForSelector(`a[href$="/explore/feeds"]`, { timeout: 25_000 }).catch(() => undefined);
  record((await readerPage.locator(`a[href$="/explore/feeds"]`).count()) > 0, 'and the reader has Feeds in the menu again');
  await readerPage.click('input[aria-label="Quick actions"]');
  await readerPage.keyboard.type('Feeds');
  await readerPage.waitForTimeout(800);
  const offeredAgain = await readerPage.$$eval('[role="listbox"] [role="option"]', (all) => all.map((one) => (one.textContent ?? '').trim()));
  record(offeredAgain.some((one) => /^Feeds(?![a-z])/.test(one)), `and Quick actions offers it again (${offeredAgain.slice(0, 3).join(' | ') || 'nothing'})`);
  await readerPage.keyboard.press('Escape');
  backOn = true;
  await readerPage.goto(`${BASE}${W}/explore/feeds`, { waitUntil: 'domcontentloaded' });
  await readerPage.waitForTimeout(3000);
  record(
    chunkRequestsBackOn.length > 0,
    `and opening it now fetches its code, so the watch above could have seen it (${chunkRequestsBackOn[0] ?? 'no request'})`,
  );
} finally {
  /* ------------------------------------------------------------ tidy up */
  await graphql('mutation { resetModules { id } }').catch(() => undefined);
  for (const id of offBefore ?? []) {
    await graphql('mutation ($id: String!) { setModuleEnabled(id: $id, enabled: false) { id } }', { id }).catch(() => undefined);
  }
  if (workspaceBefore !== null && rolesBefore !== null) {
    await graphql('mutation ($id: ID!, $i: UpdateWorkspaceInput!) { updateWorkspace(id: $id, input: $i) { id } }', {
      id: WORKSPACE,
      i: { name: workspaceBefore.name, description: workspaceBefore.description, roleIds: rolesBefore, adminRoleIds: workspaceBefore.adminRoles.map((one) => one.id) },
    }).catch(() => undefined);
  }
  if (readerId !== undefined) {
    await graphql('mutation ($id: ID!, $i: UserInput!) { updateUser(id: $id, input: $i) { id } }', { id: readerId, i: { displayName: 'Module Reader', roleIds: [] } }).catch(() => undefined);
    await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: readerId, p: `zz-${crypto.randomUUID()}` }).catch(() => undefined);
  }
  if (roleId !== undefined) await graphql('mutation ($id: ID!) { deleteRole(id: $id) }', { id: roleId }).catch(() => undefined);
  await reader?.close().catch(() => undefined);
  await phone?.close().catch(() => undefined);
  await finish(browser);
}
