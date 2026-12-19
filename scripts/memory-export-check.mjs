/**
 * The Memory page saves memories: the button beside a catalog's name downloads
 * that catalog, the one above the catalog list every catalog. Each asks which
 * format first - a zip holding a folder per catalog and a Markdown file per
 * memory, or one CSV with a row per memory. And an empty catalog says so
 * straight under its toolbar, not a band of padding lower.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, context, page, graphql } = await open({ viewport: { width: 1400, height: 900 }, context: { acceptDownloads: true } });

/*
 * One memory of the check's own, in the catalog every workspace has. Not a
 * catalog of its own: a new catalog is granted to every agent, and then it
 * cannot be deleted again without editing them.
 */
const listed = await graphql('query ($ws: ID!) { memoryCatalogs(workspaceId: $ws) { id name isDefault } }', { ws: WORKSPACE });
const home = listed.memoryCatalogs.find((catalog) => catalog.isDefault);
const catalogId = home.id;
const name = home.name;
const title = `Door code ${Date.now()}`;
const made = await graphql('mutation ($input: CreateMemoryInput!) { createMemory(input: $input) { id } }', {
  input: { catalogId, title, content: 'The door code is 4711.' },
});

/** The download a click starts, read whole: its name and its bytes. */
async function downloaded(locator) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), locator.click()]);
  const path = await download.path();
  const { readFileSync } = await import('node:fs');
  return { name: download.suggestedFilename(), bytes: readFileSync(path) };
}

/** The names a zip's central directory lists, read without a library. */
function entries(bytes) {
  const names = [];
  for (let at = 0; at + 46 <= bytes.length; at++) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) continue;
    const length = bytes.readUInt16LE(at + 28);
    names.push(bytes.subarray(at + 46, at + 46 + length).toString('utf8'));
  }
  return names;
}

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/memory?catalog=${catalogId}`, { waitUntil: 'domcontentloaded' });
  await page.locator('h1', { hasText: name }).waitFor({ timeout: 15_000 });

  /** Opens a download button's menu and picks a format. */
  async function chosen(button, format) {
    await button.click();
    const item = page.locator(`[data-memory-export-menu] [data-memory-export-format="${format}"]`);
    const there = await item.waitFor({ timeout: 5_000 }).then(() => true, () => false);
    if (!there) await page.keyboard.press('Escape');
    return there ? downloaded(item) : { name: '(no menu)', bytes: Buffer.alloc(0) };
  }

  const one = page.locator('[data-memory-export]');
  // The import beside it drawn as the export and the pen are: the same picture size, centred on the same line, the same grey glyph.
  const pictureOf = async (selector) => page.locator(selector).first().locator('img').evaluate((img) => {
    const box = img.getBoundingClientRect();
    return { w: Math.round(box.width), h: Math.round(box.height), mid: Math.round(box.top + box.height / 2), src: img.getAttribute('src') ?? '' };
  }).catch(() => null);
  const exportPicture = await pictureOf('[data-memory-export]');
  const importPicture = await pictureOf('[data-memory-import]');
  record(exportPicture !== null && importPicture !== null && exportPicture.w === importPicture.w && exportPicture.h === importPicture.h
    && Math.abs(exportPicture.mid - importPicture.mid) <= 1 && /A1A1AA/i.test(decodeURIComponent(importPicture.src)) && /stroke-width='2'/.test(decodeURIComponent(importPicture.src)),
    `the import icon matches the export icon beside it (${exportPicture?.w}x${exportPicture?.h} vs ${importPicture?.w}x${importPicture?.h}, the same grey glyph)`);
  record((await one.count()) === 1, 'the open catalog has an export button beside its name');
  if ((await one.count()) === 1) {
    await one.click();
    const offered = await page.locator('[data-memory-export-menu] [data-memory-export-format]').evaluateAll((items) => items.map((item) => item.getAttribute('data-memory-export-format')));
    record(offered.join(',') === 'zip,csv', `the button opens a menu offering .zip and .csv (${offered.join(', ')})`);
    await page.keyboard.press('Escape');
    const file = await chosen(one, 'zip');
    const inside = entries(file.bytes);
    record(file.name === `${name}.zip` && file.bytes.subarray(0, 2).toString() === 'PK', `the catalog downloads as ${name}.zip (${file.name})`);
    record(inside.includes(`${name}/${title}.md`), `it holds the memory as ${name}/${title}.md (${inside.join(', ')})`);
    const sheet = await chosen(one, 'csv');
    const text = sheet.bytes.toString('utf8').replace(/^\uFEFF/, '');
    record(sheet.name === `${name}.csv`, `the catalog downloads as ${name}.csv (${sheet.name})`);
    record(text.startsWith('"catalog","title","content"') && text.includes(`"${name}","${title}","The door code is 4711."`), `the csv has a row per memory (${text.slice(0, 120).replace(/\r\n/g, ' | ')})`);
  }

  const all = page.locator('[data-memory-export-all]');
  record((await all.count()) === 1, 'the catalog list has an export-everything button');
  if ((await all.count()) === 1) {
    const file = await chosen(all, 'zip');
    const folders = new Set(entries(file.bytes).map((entry) => entry.split('/')[0]));
    record(folders.has(name) && folders.size > 1, `everything downloads as one zip, a folder per catalog (${[...folders].join(', ')})`);
    const sheet = await chosen(all, 'csv');
    const rows = sheet.bytes.toString('utf8').split('\r\n').filter(Boolean).length - 1;
    record(rows >= 1 && sheet.name.endsWith('.csv'), `everything downloads as one csv (${sheet.name}, ${rows} rows)`);
  }

  // Your own catalog is set apart from the workspace's: under a "Private" label, with a lock.
  const personal = page.locator('[data-catalog-personal]');
  if ((await personal.count()) > 0) {
    const label = page.locator('[data-catalog-group-personal]');
    const above = await label.boundingBox().catch(() => null);
    const row = await personal.first().boundingBox();
    const icon = await personal.first().locator('img').getAttribute('src');
    record(above !== null && above.y < row.y && /lock/.test(icon ?? ''), `the private catalog sits under its own label, with a lock (${icon})`);
  } else {
    record(false, 'a private catalog to look at (alice has one on the test server)');
  }

  // An empty catalog: the words sit right under its heading's rule, on the toolbar's row.
  const emptyId = (await graphql('mutation ($ws: ID!, $name: String!) { createMemoryCatalog(workspaceId: $ws, name: $name) { id } }', { ws: WORKSPACE, name: `Empty ${Date.now()}` }).catch(() => null))?.createMemoryCatalog?.id;
  if (emptyId) {
    try {
      await page.goto(`${BASE}/workspace/${WORKSPACE}/memory?catalog=${emptyId}`, { waitUntil: 'domcontentloaded' });
      const words = page.getByText('Nothing written down here yet.');
      await words.waitFor({ timeout: 15_000 });
      const heading = await page.locator('h1').first().boundingBox();
      const said = await words.boundingBox();
      const gap = said.y - (heading.y + heading.height);
      record(gap < 80, `an empty catalog says so right under its name (${Math.round(gap)} px below it)`);
    } finally {
      await graphql('mutation ($id: ID!) { deleteMemoryCatalog(id: $id) }', { id: emptyId }).catch(() => {});
    }
  } else {
    record(false, 'an empty catalog could be made to look at');
  }
} finally {
  await graphql('mutation ($id: ID!) { deleteMemory(id: $id) }', { id: made.createMemory.id }).catch(() => {});
}

await context.close();
await finish(browser);
