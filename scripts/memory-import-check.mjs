/**
 * The Memory page imports memories: the import button beside a catalog's name
 * brings a .csv into that catalog, adding and updating by title, and the one
 * above the catalog list makes a new catalog named after the file - here from
 * the .zip the page's own export wrote.
 *
 * Import from Claude is drawn as the app's other dialogs are, measured: the
 * app's own button over a hidden file input rather than the browser's grey
 * "Choose Files", a paste box on the dark field colour, and each memory found
 * as a card with no list bullet, its kind and source on one line under the
 * title rather than squeezed into a column beside it. Cancelled: nothing of it
 * is written.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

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
  // Let go of below before it answers: then the request has gone on unheld, and continuing it again would throw.
  await page.route('**/memories/import', async (route) => { await new Promise((done) => setTimeout(done, 1500)); await route.continue().catch(() => undefined); });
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

  /* ---------------------------------------------- Import from Claude, drawn */

  await page.goto(`${BASE}/workspace/${WORKSPACE}/memory?catalog=${home.id}`, { waitUntil: 'domcontentloaded' });
  await page.locator('h1', { hasText: home.name }).waitFor({ timeout: 15_000 });
  await page.locator('[data-claude-memory-import-button]').click();
  const claude = page.locator('dialog[open][data-claude-memory-import-dialog]');
  await claude.waitFor({ timeout: 5_000 });
  const furniture = await claude.evaluate((dialog) => {
    const native = dialog.querySelector('[data-claude-memory-file]');
    const choose = dialog.querySelector('[data-claude-memory-choose]');
    const cancel = [...dialog.querySelectorAll('button')].find((one) => one.textContent?.trim() === 'Cancel');
    const paste = dialog.querySelector('[data-claude-memory-paste]');
    const rgb = (colour) => (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const lightness = (colour) => {
      const [r, g, b] = rgb(colour);
      return Math.round(((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255) * 100);
    };
    return {
      nativeShown: native !== null && native.getBoundingClientRect().width > 0,
      chooseShown: choose !== null && choose.getBoundingClientRect().width > 0,
      chooseLikeCancel: choose && cancel ? getComputedStyle(choose).backgroundColor === getComputedStyle(cancel).backgroundColor && getComputedStyle(choose).borderTopColor === getComputedStyle(cancel).borderTopColor : false,
      pasteLight: paste ? lightness(getComputedStyle(paste).backgroundColor) : null,
      pasteText: paste ? lightness(getComputedStyle(paste).color) : null,
      pasteBorder: paste ? parseFloat(getComputedStyle(paste).borderTopWidth) : 0,
    };
  });
  record(!furniture.nativeShown && furniture.chooseShown && furniture.chooseLikeCancel, `Import from Claude picks files with the app's own button, the browser's file input hidden (${JSON.stringify(furniture)})`);
  record(furniture.pasteLight !== null && furniture.pasteLight < 20 && furniture.pasteText > 60 && furniture.pasteBorder >= 1, `its paste box is a dark field with light text and a border (lightness ${furniture.pasteLight} under ${furniture.pasteText})`);
  const exported = `---\nname: Prefers dark ${stamp}\ndescription: The person wants every drawn page dark\ntype: user\n---\nThe person reads everything in dark mode; anything drawn for them should be dark.\n`;
  await claude.locator('[data-claude-memory-paste]').fill(exported);
  await claude.locator('[data-claude-memory-read]').click();
  await claude.locator('[data-claude-memory-entry]').first().waitFor({ timeout: 10_000 }).catch(() => undefined);
  const drawnEntries = () =>
    claude.evaluate((dialog) =>
      [...dialog.querySelectorAll('[data-claude-memory-entry]')].map((entry) => {
        const item = entry.closest('li');
        const source = entry.querySelector('[data-claude-memory-source]');
        const box = entry.querySelector('[data-claude-memory-tick]').getBoundingClientRect();
        const title = entry.querySelector('[class*="entryTitle"]')?.getBoundingClientRect();
        const line = source ? parseFloat(getComputedStyle(source).lineHeight) || 16 : 16;
        const sourceBox = source?.getBoundingClientRect();
        return {
          bullet: item ? getComputedStyle(item).display === 'list-item' && getComputedStyle(item).listStyleType !== 'none' : true,
          sourceLines: sourceBox ? Math.round(sourceBox.height / line) : 0,
          sourceUnderTitle: title && sourceBox ? sourceBox.top >= title.bottom - 1 : false,
          boxBesideTitle: title ? box.right <= title.left && Math.abs(box.top - title.top) <= 8 : false,
          said: source?.textContent ?? null,
        };
      }),
    );
  const entries = await drawnEntries();
  record(entries.length === 1, `reading the pasted text finds the one memory (${entries.length})`);
  record(entries.length > 0 && entries.every((one) => !one.bullet && one.boxBesideTitle), `each memory is a card with its box beside the title and no list bullet (${JSON.stringify(entries)})`);
  record(entries.length > 0 && entries.every((one) => one.sourceLines === 1 && one.sourceUnderTitle), 'its kind and source sit on one line under the title, not squeezed beside it');
  await page.screenshot({ path: shot('memory-import-claude.png') });
  const desk = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const phone = await drawnEntries();
  record(phone.length > 0 && phone.every((one) => one.sourceLines === 1 && one.sourceUnderTitle), `at 390 px too (${JSON.stringify(phone.map((one) => one.sourceLines))})`);
  await page.screenshot({ path: shot('memory-import-claude-390.png') });
  if (desk) await page.setViewportSize(desk);
  await claude.getByRole('button', { name: 'Cancel' }).click();
  record(!(`Prefers dark ${stamp}` in (await heldIn(home.id))), 'cancelled, nothing of it is written');
} catch (cause) {
  // finish() ends the process from the finally below, so a throw would otherwise go unsaid and count as a pass.
  record(false, `the check stopped: ${cause?.message ?? cause}`);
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
