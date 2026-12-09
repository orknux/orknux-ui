/**
 * A plugin whose connection parameter needs no choosing, on the Plugins page.
 *
 * Confluence asked to be pointed at its Wiki connection when the workspace
 * held only one Confluence connection: a required parameter with one thing in
 * its list. The server now uses the only one and leaves the parameter out of
 * what the page is sent - so the row has nothing to open, and has to say why
 * without claiming the plugin declares nothing.
 *
 *   nothing to set  - a plugin that declares a parameter, none of which is
 *                     shown, says "nothing to set" and is not a button
 *   declares none   - a plugin that declares nothing still says so
 *   lent            - a connection another workspace lends this one is in a
 *                     plugin's picker, named with the workspace lending it;
 *                     the server accepts one, and the picker used to offer
 *                     only the workspace's own
 *
 * Both plugins are canned into the real `workspacePlugins` answer; nothing is
 * written to the server.
 */
import { BASE, WORKSPACE, drawn, open, record, finish, selectControl } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

const plugin = (id, name, declaredParameters) => ({
  id,
  key: name.toLowerCase(),
  name,
  filename: `${name.toLowerCase()}.js`,
  sizeBytes: 1024,
  apiVersion: 1,
  sha256: '0'.repeat(64),
  uploadedAt: '2026-01-01T00:00:00Z',
  uploadedBy: 'alice',
  enabled: true,
  libraries: [],
  marketplaceKey: null,
  marketplaceVersion: null,
  icon: null,
  iconDark: null,
  summary: 'Canned for plugin-only-connection-check',
  author: null,
  version: '1.0.0',
  declaredFunctions: [],
  skills: [],
  declaredParameters,
  connectionTypes: [],
  actions: [],
  permissions: [],
  permissionsAcceptedAt: null,
  permissionsAcceptedBy: null,
});

const ONLY = plugin('999990', 'Zzonlywiki', [
  { name: 'wiki', description: null, type: 'connection', required: true, secret: false },
]);
const NONE = plugin('999991', 'Zznothingwiki', []);
const PICKS = plugin('999992', 'Zzpickwiki', [
  { name: 'wiki', description: null, type: 'connection', required: true, secret: false },
]);
const LENT = { id: '999980', name: 'Zz lent wiki', lender: 'Zz lender' };

await page.route('**/graphql', async (route) => {
  try {
    const query = String(route.request().postDataJSON()?.query ?? '');
    if (query.includes('sharedConnections(')) {
      // The picker reads a connection's id, name and kind; the rest is whatever a lent one already holds.
      const real = await route.fetch();
      const parsed = await real.json();
      parsed.data.sharedConnections = [
        ...parsed.data.sharedConnections,
        { ...(parsed.data.sharedConnections[0] ?? {}), id: LENT.id, name: LENT.name, type: 'HTTP', pluginType: null, workspaceId: '999970' },
      ];
      return await route.fulfill({ response: real, body: JSON.stringify(parsed) });
    }
    if (query.includes('workspaceSharesReceived(')) {
      const real = await route.fetch();
      const parsed = await real.json();
      parsed.data.workspaceSharesReceived = [
        ...parsed.data.workspaceSharesReceived,
        { id: '999960', kind: 'CONNECTION', componentId: LENT.id, componentName: LENT.name, grant: null, ownerWorkspaceId: '999970', ownerWorkspaceName: LENT.lender, granteeWorkspaceId: String(WORKSPACE), granteeWorkspaceName: null, everyWorkspace: false, createdAt: '2026-01-01T00:00:00Z', createdBy: 'alice' },
      ];
      return await route.fulfill({ response: real, body: JSON.stringify(parsed) });
    }
    if (!query.includes('workspacePlugins(')) return await route.continue();
    const real = await route.fetch();
    const parsed = await real.json();
    parsed.data.workspacePlugins = [
      { plugin: ONLY, missing: [], parameters: [] },
      { plugin: NONE, missing: [], parameters: [] },
      {
        plugin: PICKS,
        missing: ['wiki'],
        parameters: [
          { name: 'wiki', description: null, type: 'connection', connectionType: 'HTTP', required: true, secret: false, options: [], literal: null, secretSet: false, variableId: null, variableName: null, missing: true },
        ],
      },
      ...parsed.data.workspacePlugins,
    ];
    return await route.fulfill({ response: real, body: JSON.stringify(parsed) });
  } catch {
    // The page is done with.
  }
});

/** The row a canned plugin is drawn in, searched for so paging does not hide it. */
async function row(name) {
  await page.fill('input[placeholder="Search plugins..."]', name);
  await page.waitForTimeout(800);
  return page.locator('[class*="row"]', { hasText: name }).first();
}

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/plugins`, { waitUntil: 'domcontentloaded' });
  if (await drawn(page, 'plugins')) {
    const only = await row(ONLY.name);
    const onlyText = (await only.innerText()).replace(/\s+/g, ' ');
    record(onlyText.includes('nothing to set'), `only connection: the row says nothing to set (${onlyText})`);
    record(!onlyText.includes('declares no parameters'), 'only connection: and does not claim it declares none');
    record((await only.locator('button', { hasText: ONLY.name }).count()) === 0, 'only connection: nothing to open');

    const none = await row(NONE.name);
    const noneText = (await none.innerText()).replace(/\s+/g, ' ');
    record(noneText.includes('declares no parameters'), `declares none: still says so (${noneText})`);

    await row(PICKS.name);
    await page.locator('button', { hasText: /^Zzpickwiki/ }).click();
    const picker = page.locator(`#plugin-parameter-${PICKS.id}-wiki`);
    await picker.waitFor({ state: 'visible', timeout: 10_000 });
    const control = await selectControl(page, `#plugin-parameter-${PICKS.id}-wiki`);
    await control.click();
    const menu = page.locator(`[id="${await control.getAttribute('aria-controls')}"]`);
    await menu.waitFor({ timeout: 5000 });
    const offered = (await menu.locator('[role="option"]').allInnerTexts()).map((one) => one.trim());
    record(
      offered.includes(`${LENT.name} (shared by workspace ${LENT.lender})`),
      `lent: the lent connection is offered, with who lends it (${offered.join(' | ')})`,
    );
  }
} finally {
  await page.unroute('**/graphql').catch(() => {});
}

await finish(browser);
