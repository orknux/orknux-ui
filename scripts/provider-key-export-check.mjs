/**
 * A provider exported with its API key, and read back in.
 *
 *   dialog   - Export on a provider's row asks what the file holds; the key is
 *              off, and on needs a password typed twice
 *   file     - the file holds the key sealed, never as written
 *   import   - reading it back asks for the password, and the provider arrives
 *              with its key set
 *
 * Makes a provider of its own on the workspace, and removes what it made.
 */
import { BASE, WORKSPACE, open, record, finish, drawn } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const NAME = `zz keyed ${Date.now()}`;
const KEY = `sk-zz-${Date.now()}`;
const PASSWORD = 'zz-password-1';

const providerNamed = async () => {
  const { modelProviders } = await graphql('query ($w: ID!) { modelProviders(workspaceId: $w) { id name secretSet } }', { w: WORKSPACE });
  return modelProviders.find((one) => one.name === NAME) ?? null;
};

let made = null;
try {
  made = (await graphql(
    'mutation ($i: CreateModelProviderInput!) { createModelProvider(input: $i) { id } }',
    { i: { workspaceId: WORKSPACE, name: NAME, type: 'OPENAI', endpoint: 'http://zz-keyed.invalid/v1', secret: KEY } },
  )).createModelProvider.id;

  await page.goto(`${BASE}/workspace/${WORKSPACE}/models`, { waitUntil: 'domcontentloaded' });
  await drawn(page, 'Models');
  const row = page.locator('tr, [role="row"], div').filter({ hasText: NAME }).filter({ has: page.getByTestId('provider-export') }).last();
  await row.waitFor({ timeout: 15_000 });
  await row.getByTestId('provider-export').click();

  const dialog = page.getByTestId('export-provider-dialog');
  record(await dialog.isVisible(), 'dialog: Export on the row asks what the file holds');
  const box = dialog.locator('[data-export-provider-key]');
  record(!(await box.isChecked()), 'dialog: the key is left out unless asked for');
  await box.check();
  await dialog.locator('[data-export-password]').fill(PASSWORD);
  await dialog.locator('[data-export-password-again]').fill('something else');
  record(await dialog.getByTestId('export-provider-submit').isDisabled(), 'dialog: two different passwords cannot export');
  await dialog.locator('[data-export-password-again]').fill(PASSWORD);

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByTestId('export-provider-submit').click()]);
  const file = await download.path().then((path) => import('node:fs').then((fs) => fs.readFileSync(path, 'utf8')));
  record(file.includes('"credentials"') && !file.includes(KEY), `file: the key is in it sealed, never as written (${file.length} bytes)`);

  /* Removed here, then read back in from the file. */
  await graphql(`mutation { removeModelProvider(id: ${made}) }`);
  made = null;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await drawn(page, 'Models');
  await page.locator('input[type="file"][accept*="json"]').first().setInputFiles({ name: 'keyed.orkx.json', mimeType: 'application/json', buffer: Buffer.from(file) });
  const asking = page.locator('dialog[open]').filter({ hasText: 'Import with credentials' });
  record(await asking.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'import: the sealed file asks for its password');
  await asking.locator('input[type="password"]').fill(PASSWORD);
  await asking.locator('button[type="submit"]').click();
  const note = page.getByTestId('providers-transfer-note').or(page.locator('[role="status"]')).first();
  await note.waitFor({ timeout: 10_000 }).catch(() => {});
  const said = await note.innerText().catch(() => '');
  record(said.includes('key set for'), `import: it says the key was set (${said})`);
  const back = await providerNamed();
  made = back?.id ?? null;
  record(back?.secretSet === true, `import: the provider is back with its key (${JSON.stringify(back)})`);
} finally {
  const left = made ?? (await providerNamed().catch(() => null))?.id;
  if (left) await graphql(`mutation { removeModelProvider(id: ${left}) }`).catch(() => {});
}

await finish(browser);
