/**
 * A workspace exported from its row and imported from the header comes back as
 * a new workspace. Issue #590.
 *
 * A scratch workspace of its own with one function in it, named to sort first
 * so its row is on the first page. What is pinned is what is drawn: the Export
 * on its row hands over a file, the Import workspace control beside Create
 * Workspace is a button with a pointer rather than the browser's grey file box,
 * Export first asks what the file holds - everything ticked, the feeds and the
 * chat history among it, and a part ticked off left out of the file, which
 * says format version 2 once it carries chats; with Include credentials it
 * wants a password typed twice, seals them with it, and the import asks for
 * it in a masked field -
 * choosing the file draws the same result block a duplicate does - saying it
 * was imported, and under which name - and that name is a row in the list.
 * Every workspace it made is deleted afterwards.
 */
import { readFile } from 'node:fs/promises';
import { BASE, open, record, drawn, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1400, height: 1000 } });
const NAME = `aaa export check ${Date.now()}`;

const sweep = async () => {
  const { workspaces } = await graphql(`{ workspaces(page: 0, size: 200) { content { id name } } }`);
  for (const old of workspaces.content.filter((one) => one.name.startsWith('aaa export check'))) {
    await graphql(`mutation($id: ID!) { deleteWorkspace(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
};
await sweep();

const made = (await graphql(`mutation($n: String!) { createWorkspace(input: { name: $n }) { id } }`, { n: NAME }))
  .createWorkspace;
await graphql(`mutation($id: ID!) { createFunction(input: { workspaceId: $id, name: "exportCheck" }) { id } }`, { id: made.id });

await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
record(await drawn(page, 'the workspaces'), 'the workspaces are on screen');

/* The import control is a button, drawn like the one beside it. */
const importButton = page.locator('[data-workspace-import]');
record(await importButton.isVisible().catch(() => false), 'Import workspace is beside Create Workspace');
const looks = await importButton.evaluate((node) => getComputedStyle(node).cursor).catch(() => '');
record(looks === 'pointer', `and it shows a pointer (${looks})`);
const fileBox = await page.locator('[data-workspace-import-file]').evaluate((node) => node.getBoundingClientRect().width).catch(() => -1);
record(fileBox === 0, `the browser's own file control is not drawn (${fileBox}px wide)`);

/* Export: the row's button asks what the file holds, then hands over a file named after the workspace. */
const exportButton = page.getByRole('button', { name: `Export ${NAME}`, exact: true });
await exportButton.waitFor({ timeout: 20_000 });
await page.evaluate(() => {
  try {
    window.localStorage.removeItem('orknux.workspaceExportParts');
  } catch {
    // Nothing remembered either way.
  }
});
await exportButton.click();
const dialog = page.getByTestId('export-workspace-dialog');
record(await dialog.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'Export asks what the file holds');
const part = (name) => dialog.locator(`[data-copy-part="${name}"]`);
const ticked = {};
for (const name of ['CHATS', 'FEEDS', 'MEMORIES', 'FUNCTIONS']) ticked[name] = await part(name).isChecked();
record(Object.values(ticked).every(Boolean), `everything starts ticked, the feeds and the chat history among it (${JSON.stringify(ticked)})`);

// Chosen: the functions out.
await part('FUNCTIONS').uncheck();
const [chosenDownload] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), dialog.getByTestId('workspace-parts-submit').click()]);
const chosen = JSON.parse(await readFile(await chosenDownload.path(), 'utf8'));
record(
  Array.isArray(chosen.chats) && Array.isArray(chosen.feeds) && chosen.formatVersion === 2 && !JSON.stringify(chosen.components).includes('exportCheck'),
  `ticked, the file holds the feeds and the chat history and says version 2; unticked, the function is left out (${JSON.stringify({ chats: Array.isArray(chosen.chats), feeds: Array.isArray(chosen.feeds), version: chosen.formatVersion })})`,
);

// Asked again it starts from that choice; put back as it was, the file is the plain export.
await exportButton.click();
await dialog.waitFor({ timeout: 10_000 });
record((await part('CHATS').isChecked()) && !(await part('FUNCTIONS').isChecked()), 'asked again, it starts from the last choice');
for (const name of ['CHATS', 'FEEDS', 'MEMORIES']) await part(name).uncheck();
await part('FUNCTIONS').check();
const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), dialog.getByTestId('workspace-parts-submit').click()]);
const fileName = download.suggestedFilename();
record(fileName === `${NAME}.orkx-workspace.json`, `the export is a file named for the workspace (${fileName})`);
const path = await download.path();
const content = await readFile(path, 'utf8');
record(content.includes('"orknux-workspace"') && content.includes('exportCheck') && !content.includes('"chats"'), 'and it holds the workspace and its function, and no chats');

/* Import: the same file, chosen under Import workspace. */
await page.locator('[data-workspace-import-file]').setInputFiles({ name: fileName, mimeType: 'application/json', buffer: Buffer.from(content) });
const result = page.locator('[data-copy-result="import"]');
record(await result.waitFor({ timeout: 60_000 }).then(() => true).catch(() => false), 'the import answers in the result block');
const said = (await result.textContent().catch(() => '')) ?? '';
// The source still holds the file's name, so the import takes the next free one.
record(said.includes(`Imported as ${NAME} 2`), `it says it was imported, and as what (${said})`);
record(said.includes('1 function'), 'and how much came');

const row = page.getByRole('link', { name: `${NAME} 2`, exact: true });
record(await row.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false), 'the new workspace is a row in the list');

/* With its credentials: a password typed twice, sealed in the file, asked for again on import. */
await exportButton.click();
await dialog.waitFor({ timeout: 10_000 });
await dialog.locator('[data-export-with-credentials]').check();
const submit = dialog.getByTestId('workspace-parts-submit');
await dialog.locator('[data-export-password]').fill('sealed-check-1');
await dialog.locator('[data-export-password-again]').fill('sealed-check-2');
record(await submit.isDisabled(), 'with credentials ticked, two different passwords hold the export back');
await dialog.locator('[data-export-password-again]').fill('sealed-check-1');
const [sealedDownload] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), submit.click()]);
const sealedFile = await readFile(await sealedDownload.path(), 'utf8');
const sealedRoot = JSON.parse(sealedFile);
record(sealedRoot.credentials?.algorithm === 'AES-256-GCM/PBKDF2-SHA256' && !sealedFile.includes('sealed-check-1'), `the file holds its credentials sealed, and not the password (${sealedRoot.credentials?.algorithm})`);

await page.locator('[data-workspace-import-file]').setInputFiles({ name: 'sealed.orkx-workspace.json', mimeType: 'application/json', buffer: Buffer.from(sealedFile) });
const asking = page.getByTestId('import-password-dialog');
record(await asking.waitFor({ timeout: 10_000 }).then(() => true, () => false), 'importing it asks for the password');
record((await asking.locator('[data-import-password]').getAttribute('type')) === 'password', 'in a masked field');
await asking.locator('[data-import-password]').fill('sealed-check-1');
await asking.getByTestId('import-password-submit').click();
const sealedResult = page.locator('[data-copy-result="import"]');
await page.waitForFunction(() => /Imported as .* 3/.test(document.querySelector('[data-copy-result="import"]')?.textContent ?? ''), null, { timeout: 60_000 }).catch(() => undefined);
const sealedSaid = (await sealedResult.textContent().catch(() => '')) ?? '';
record(sealedSaid.includes(`Imported as ${NAME} 3`) && !sealedSaid.includes('not opened'), `and with it, the import opens them (${sealedSaid.slice(0, 120)})`);

await sweep();
await finish(browser);
