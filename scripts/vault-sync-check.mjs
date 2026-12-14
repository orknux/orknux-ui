/**
 * A variable catalog synced from HashiCorp Vault, as its page draws it.
 *
 * Asked for as "take secrets from Vault and synchronise them into Orknux
 * secrets". The catalog's header offers the link; the dialog asks for what a
 * token, an AppRole or a Kubernetes sign-in each need and nothing else; a
 * linked catalog says where it reads from, how the last sync went - its
 * failure in the open - and offers Sync now; and a secret Vault keeps is read
 * here and changed there: its name and value cannot be typed into, and a
 * badge stands where its move and delete would.
 *
 * Nothing here needs a Vault: the server's half is VariableVaultSyncTest, run
 * against Vault's own API. The three Vault calls are answered at the page's
 * edge, and the catalog and its secret are made for real and deleted again.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const NAME = `zzVault${Date.now()}`;

const sweep = async () => {
  const held = await graphql(`query($id: ID!) { variableCatalogs(workspaceId: $id) { id name } }`, { id: WORKSPACE });
  for (const old of held.variableCatalogs.filter((one) => one.name.startsWith('zzVault'))) {
    const inside = await graphql(`query($w: ID!, $c: ID) { workspaceVariables(workspaceId: $w, catalogId: $c, size: 100) { content { id } } }`, { w: WORKSPACE, c: old.id });
    await graphql(`mutation($c: ID!) { removeVariableCatalogVault(catalogId: $c) }`, { c: old.id }).catch(() => undefined);
    for (const one of inside.workspaceVariables.content) await graphql(`mutation($id: ID!) { deleteVariable(id: $id) }`, { id: one.id }).catch(() => undefined);
    await graphql(`mutation($id: ID!) { deleteVariableCatalog(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
};

await sweep();
const catalog = (await graphql(`mutation($w: ID!, $n: String!) { createVariableCatalog(workspaceId: $w, name: $n) { id } }`, { w: WORKSPACE, n: NAME })).createVariableCatalog.id;
const secret = (await graphql(
  `mutation($input: CreateVariableInput!) { createVariable(input: $input) { id } }`,
  { input: { workspaceId: WORKSPACE, catalogId: catalog, name: 'DB_PASSWORD', type: 'STRING', kind: 'SECRET', value: 's3cret' } },
)).createVariable.id;

/* What the server answers once the catalog is linked - the part a Vault would decide. */
let linked = null;
const sent = [];
const VAULT = {
  address: 'https://vault.example.com:8200', namespace: null, mount: 'secret', path: 'orknux/demo', kvVersion: 2,
  authMethod: 'TOKEN', role: null, authMount: null, secretSet: true,
  lastTriedAt: new Date().toISOString(), lastSyncedAt: new Date().toISOString(),
  lastError: 'api_key was made here by hand, so the catalog\'s own was kept and Vault\'s left out.', syncedCount: 1,
};
await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON() ?? {};
  const query = body.query ?? '';
  if (query.includes('SetVariableCatalogVault')) {
    sent.push(body.variables.input);
    linked = VAULT;
    return route.fulfill({ json: { data: { setVariableCatalogVault: VAULT } } });
  }
  if (query.includes('SyncVariableCatalogVault')) {
    sent.push('sync');
    return route.fulfill({ json: { data: { syncVariableCatalogVault: VAULT } } });
  }
  if (linked !== null && query.includes('VariableCatalogs')) {
    const answered = await route.fetch();
    const json = await answered.json();
    for (const one of json.data?.variableCatalogs ?? []) if (one.id === catalog) one.vault = linked;
    return route.fulfill({ response: answered, json });
  }
  if (linked !== null && query.includes('workspaceVariables')) {
    const answered = await route.fetch();
    const json = await answered.json();
    for (const one of json.data?.workspaceVariables?.content ?? []) if (one.id === secret) one.syncedFrom = 'VAULT';
    return route.fulfill({ response: answered, json });
  }
  return route.continue();
});

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/variables?catalog=${catalog}`, { waitUntil: 'domcontentloaded' });
  const button = page.locator('[data-testid="catalog-vault"]');
  await button.waitFor({ timeout: 30_000 });
  record((await button.getAttribute('title')) === 'Sync from Vault', 'an unlinked catalog offers Sync from Vault in its header');
  record((await page.locator('[data-testid="vault-status"]').count()) === 0, 'and says nothing about Vault until it is linked');

  await button.click();
  const dialog = page.locator('[data-testid="vault-dialog"]');
  await dialog.waitFor({ timeout: 10_000 });
  const save = dialog.locator('[data-testid="vault-save"]');
  record(await save.isDisabled(), 'Save waits for an address, a path and a token');

  await dialog.locator('#vault-address').fill('https://vault.example.com:8200');
  await dialog.locator('#vault-path').fill('orknux/demo');
  record((await dialog.locator('#vault-role').count()) === 0, 'a token sign-in asks for no role');
  record(await save.isDisabled(), 'still waiting for the token');
  await dialog.locator('#vault-secret').fill('hvs.token');
  record(!(await save.isDisabled()), 'and can be saved once the token is there');

  // Kubernetes reads its own token: no secret field, a role instead.
  await dialog.locator('#vault-method').click();
  await page.getByRole('option', { name: 'Kubernetes' }).click();
  record((await dialog.locator('#vault-secret').count()) === 0 && (await dialog.locator('#vault-role').count()) === 1,
    'a Kubernetes sign-in asks for a role and no secret');
  await dialog.locator('#vault-method').click();
  await page.getByRole('option', { name: 'Token' }).click();
  await dialog.locator('#vault-secret').fill('hvs.token');

  await save.click();
  await dialog.waitFor({ state: 'hidden', timeout: 10_000 });
  record(JSON.stringify(sent[0]) === JSON.stringify({
    address: 'https://vault.example.com:8200', namespace: null, mount: 'secret', path: 'orknux/demo', kvVersion: 2,
    authMethod: 'TOKEN', role: null, authMount: null, secret: 'hvs.token',
  }), `the link is sent as typed (${JSON.stringify(sent[0])})`);

  const status = page.locator('[data-testid="vault-status"]');
  await status.waitFor({ timeout: 10_000 });
  const said = (await status.innerText()).replace(/\s+/g, ' ');
  record(said.includes('Synced from Vault secret/orknux/demo') && said.includes('1 secrets'), `the catalog says where it reads from (${said})`);
  record(await page.locator('[data-testid="vault-error"]').isVisible(), 'and what the last sync could not do, in the open');

  await page.locator('[data-testid="vault-sync-now"]').click();
  await page.waitForTimeout(400);
  record(sent.includes('sync'), 'Sync now asks the server to read Vault now');

  // The secret Vault keeps: read here, changed there.
  const name = page.locator(`input[aria-label="Name of DB_PASSWORD"]`);
  await name.waitFor({ timeout: 10_000 });
  record(await name.evaluate((input) => input.readOnly), 'its name cannot be typed into');
  record((await page.locator('[data-testid="variable-synced"]').count()) === 1, 'its value is drawn read-only');
  record((await page.locator('[data-testid="variable-synced-badge"]').count()) === 1
    && (await page.locator('button[aria-label="Delete DB_PASSWORD"]').count()) === 0,
    'and a Vault badge stands where its delete would');
  const badge = await page.locator('[data-testid="variable-synced-badge"]').evaluate((one) => {
    const box = one.getBoundingClientRect();
    return { width: box.width, height: box.height, wraps: one.scrollWidth > one.clientWidth + 1 };
  });
  record(badge.width > 0 && badge.height <= 28 && !badge.wraps, `the badge is one line (${JSON.stringify(badge)})`);
} finally {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await sweep();
}

await finish(browser);
