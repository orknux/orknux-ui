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
  // What the password is for is said beside it, and what is typed can be seen.
  const sealHint = dialog.locator('[data-hint="Password for this file"]');
  record((await sealHint.count()) === 1, 'dialog: the password has a (?) saying what it is');
  if ((await sealHint.count()) === 1) {
    await sealHint.click();
    const said = (await page.locator('[role="note"]').last().textContent().catch(() => '')) ?? '';
    record(/for this file only/.test(said) && /not your Orknux password/.test(said), `dialog: and it says it is one made up for this file (${said.slice(0, 80)})`);
    await page.keyboard.press('Escape').catch(() => undefined);
  }
  await dialog.locator('[data-export-password]').fill(PASSWORD);
  const eye = dialog.locator('button[aria-label="Show password"]');
  record((await eye.count()) === 1, 'dialog: an eye shows the password typed');
  if ((await eye.count()) === 1) {
    await eye.click();
    record((await dialog.locator('[data-export-password]').getAttribute('type')) === 'text', 'dialog: pressed, the password is shown');
    await dialog.locator('button[aria-label="Hide password"]').click();
  }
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
  // Two files picked at once - the same provider twice - each asked about by name, one after the other.
  await page.locator('input[type="file"][accept*="json"]').first().setInputFiles([
    { name: 'keyed.orkx.json', mimeType: 'application/json', buffer: Buffer.from(file) },
    { name: 'keyed-again.orkx.json', mimeType: 'application/json', buffer: Buffer.from(file) },
  ]);
  const asking = page.locator('dialog[open]').filter({ hasText: 'with credentials' });
  record(await asking.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'import: the sealed file asks for its password');
  record((await asking.locator('h2').innerText()).includes('keyed.orkx.json'), 'import: naming the file it is asking about');
  // The box is drawn - framed, labelled - and what is typed can be shown.
  const frame = await asking.locator('[data-import-password]').evaluate((input) => {
    const around = input.parentElement;
    const style = around === null ? null : getComputedStyle(around);
    const label = document.querySelector(`label[for="${input.id}"]`);
    return { border: style?.borderTopWidth ?? '0px', label: label?.textContent ?? null };
  });
  record(frame.border !== '0px' && frame.label !== null && frame.label.trim() !== '', `import: the password box is framed and labelled (${JSON.stringify(frame)})`);
  await asking.locator('[data-import-password]').fill(PASSWORD);
  const show = asking.locator('button[aria-label="Show password"]');
  record((await show.count()) === 1, 'import: an eye shows the password typed');
  if ((await show.count()) === 1) {
    await show.click();
    record((await asking.locator('[data-import-password]').getAttribute('type')) === 'text', 'import: pressed, it is shown');
  }
  await asking.locator('button[type="submit"]').click();
  const second = page.locator('dialog[open]').filter({ hasText: 'keyed-again.orkx.json' });
  record(await second.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'import: then the second file is asked about');
  if (await second.isVisible()) {
    await second.locator('[data-import-password]').fill(PASSWORD);
    await second.locator('button[type="submit"]').click();
  }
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
