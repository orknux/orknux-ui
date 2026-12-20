/**
 * The Memory page imports memories: the import button beside a catalog's name
 * brings a .csv into that catalog, adding and updating by title, and the one
 * above the catalog list makes a new catalog named after the file - here from
 * the .zip the page's own export wrote.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, context, page, graphql } = await open({ viewport: { width: 1400, height: 900 }, context: { acceptDownloads: true } });

const stamp = Date.now();
const listed = await graphql('query ($ws: ID!) { memoryCatalogs(workspaceId: $ws) { id name isDefault } }', { ws: WORKSPACE });
const home = listed.memoryCatalogs.find((catalog) => catalog.isDefault);
const made = await graphql('mutation ($input: CreateMemoryInput!) { createMemory(input: $input) { id } }', {
  input: { catalogId: home.id, title: `Rota ${stamp}`, content: 'Monday: Ola' },
});
const fresh = `Imported ${stamp}`;
let freshId = null;
const busySeen = [];

/** The memories a catalog holds, title to text. */
async function heldIn(catalogId) {
  const found = await graphql('query ($id: ID!) { memories(catalogId: $id, page: 0, size: 200) { content { title content } } }', { id: catalogId })
    .catch(() => null);
  return Object.fromEntries((found?.memories?.content ?? []).map((one) => [one.title, one.content]));
}

/** Fills the dialog and imports; answers what the page then says, or why it did not. */
async function imported(file, catalog) {
  const dialog = page.locator('[data-memory-import-dialog]');
  await dialog.waitFor({ timeout: 5_000 });
  await dialog.locator('[data-memory-import-file]').setInputFiles(file);
  if (catalog !== undefined) await dialog.locator('[data-memory-import-catalog]').fill(catalog);
  // Held back a moment, so what the dialog shows while it waits can be seen.
  await page.route('**/memories/import', async (route) => { await new Promise((done) => setTimeout(done, 1500)); await route.continue(); });
  await dialog.locator('[data-memory-import-submit]').click();
  busySeen.push(await dialog.locator('[data-memory-import-busy] svg').first().waitFor({ timeout: 1_200 }).then(() => true, () => false));
  await page.unroute('**/memories/import');
  const said = page.locator('[data-memory-imported]');
  const done = await said.waitFor({ timeout: 15_000 }).then(() => true, () => false);
  return done ? said.innerText() : `(${await dialog.locator('[data-memory-import-error]').innerText().catch(() => 'nothing said')})`;
}

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/memory?catalog=${home.id}`, { waitUntil: 'domcontentloaded' });
  await page.locator('h1', { hasText: home.name }).waitFor({ timeout: 15_000 });

  const into = page.locator('[data-memory-import]');
  record((await into.count()) === 1, 'the open catalog has an import button beside its name');
  if ((await into.count()) === 1) {
    await into.click();
    /*
     * The field is filled by the effect that opens the dialog, a render after
     * the click, and the input is in the page closed too - read at once it is
     * the closed dialog's empty value. Waited for, open and filled.
     */
    const field = page.locator('dialog[open] [data-memory-import-catalog]');
    await field.waitFor({ timeout: 10_000 }).catch(() => undefined);
    await page
      .waitForFunction((name) => document.querySelector('dialog[open] [data-memory-import-catalog]')?.value === name, home.name, { timeout: 5_000 })
      .catch(() => undefined);
    const named = await field.inputValue().catch(() => '');
    record(named === home.name, `the dialog imports into the open catalog (${named})`);
    const csv = Buffer.from(`title,content\n"Rota ${stamp}","Monday: Ola, Tuesday: Ben"\n"Wifi ${stamp}","guest / tea"\n`);
    const said = await imported({ name: 'rota.csv', mimeType: 'text/csv', buffer: csv });
    record(/1 added, 1 updated/.test(said), `importing a CSV says what it did (${said})`);
    const held = await heldIn(home.id);
    record(held[`Rota ${stamp}`] === 'Monday: Ola, Tuesday: Ben' && held[`Wifi ${stamp}`] === 'guest / tea', 'the catalog holds the updated and the added memory');
    record(busySeen[0] === true, 'while it imports, the dialog shows it is working, with the loading mark');
    // "Showing N memories" sits on the toolbar's row, straight under the rule.
    const stats = await page.locator('[data-memory-stats]').boundingBox().catch(() => null);
    const add = await page.getByText('+ Add Memory').boundingBox().catch(() => null);
    record(stats !== null && add !== null && Math.abs((stats.y + stats.height / 2) - (add.y + add.height / 2)) <= 4, `how many are shown is said on the toolbar's row (${stats ? Math.round(stats.y) : 'none'} vs ${add ? Math.round(add.y) : 'none'})`);
    record(await page.getByText(`Wifi ${stamp}`).first().waitFor({ timeout: 5_000 }).then(() => true, () => false), 'the added memory is drawn without a reload');
  }

  const all = page.locator('[data-memory-import-all]');
  record((await all.count()) === 1, 'the catalog list has an import button for a new catalog');
  if ((await all.count()) === 1) {
    // The page's own export of the open catalog, renamed, as the file to import.
    await page.locator('[data-memory-export]').click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-memory-export-menu] [data-memory-export-format="zip"]').click()]);
    const { readFileSync } = await import('node:fs');
    const zip = readFileSync(await download.path());
    await all.click();
    const said = await imported({ name: `${fresh}.zip`, mimeType: 'application/zip', buffer: zip }, fresh);
    const now = await graphql('query ($ws: ID!) { memoryCatalogs(workspaceId: $ws) { id name } }', { ws: WORKSPACE });
    freshId = now.memoryCatalogs.find((catalog) => catalog.name === fresh)?.id ?? null;
    record(freshId !== null && /Imported into/.test(said), `the exported zip imports as a new catalog (${said})`);
    if (freshId !== null) {
      const held = await heldIn(freshId);
      record(held[`Wifi ${stamp}`] === 'guest / tea', 'with the memories it was exported with');
      record(await page.locator('h1', { hasText: fresh }).isVisible().catch(() => false), 'and the page opens it');
    }
  }
} finally {
  const left = await heldIn(home.id).catch(() => ({}));
  void left;
  const ids = await graphql('query ($id: ID!) { memories(catalogId: $id, page: 0, size: 200) { content { id title } } }', { id: home.id }).catch(() => null);
  for (const one of ids?.memories?.content ?? []) {
    if (one.title.endsWith(String(stamp))) await graphql('mutation ($id: ID!) { deleteMemory(id: $id) }', { id: one.id }).catch(() => {});
  }
  await graphql('mutation ($id: ID!) { deleteMemory(id: $id) }', { id: made.createMemory.id }).catch(() => {});
  if (freshId !== null) await graphql('mutation ($id: ID!) { deleteMemoryCatalog(id: $id) }', { id: freshId }).catch(() => {});
}

await context.close();
await finish(browser);
