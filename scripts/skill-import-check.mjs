/**
 * The Skills page imports and exports skills, the way Memory does - and shows
 * what an import would do before it does it (issue #18).
 *
 * Beside a catalog's name the import button brings a file into that catalog.
 * Here it is a .zip of a Claude skills folder: the dialog draws a preview -
 * one skill new, one that is already here to be updated - names the files that
 * sat beside SKILL.md and stay behind, says `allowed-tools` is applied to
 * nothing, and writes nothing until Import is pressed. A skill with no
 * description is refused in words, and Import is not offered. Then the round
 * trip: the page's own export of that catalog, imported at the top of the
 * catalog list of a second workspace, makes the same catalog with the same
 * skills.
 *
 * Makes two workspaces and removes them.
 */
import { crc32 } from 'node:zlib';
import { readFileSync } from 'node:fs';

import { BASE, open, record, finish } from './suite/harness.mjs';

/** A .zip of [files] - path to text - stored, not compressed: enough for a fixture, and no dependency. */
function zipOf(files) {
  const local = [];
  const central = [];
  let at = 0;
  for (const [path, text] of Object.entries(files)) {
    const name = Buffer.from(path);
    const data = Buffer.from(text);
    const sum = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt32LE(sum, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    local.push(head, name, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt32LE(sum, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    central.push(entry, name);
    at += head.length + name.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, directory, end]);
}

const { browser, context, page, graphql } = await open({ viewport: { width: 1440, height: 900 }, context: { acceptDownloads: true } });

const stamp = Date.now();
const workspace = async (name) =>
  (await graphql('mutation($input: CreateWorkspaceInput!) { createWorkspace(input: $input) { id } }', {
    input: { name: `zz ${name} ${stamp}`, description: 'Made by skill-import-check.mjs.' },
  })).createWorkspace.id;
const from = await workspace('skill import');
const into = await workspace('skill import copy');

/** The skills a workspace holds, by name. */
async function held(workspaceId) {
  const found = await graphql('query($w: ID!) { workspaceSkills(workspaceId: $w, page: 0, size: 100) { content { name key content catalogId } } }', { w: workspaceId });
  return Object.fromEntries(found.workspaceSkills.content.map((one) => [one.name, one]));
}

const tone = '---\nname: Tone\ndescription: How we write\n---\n\nPlainly.';
const claude = zipOf({
  'skills/rotate-keys/SKILL.md':
    '---\nname: rotate-keys\ndescription: Rotate the signing keys. Use when: a key is due\nallowed-tools: Bash, Write\nlicense: MIT\n---\n\n# Rotating keys\n\nRun `python scripts/rotate.py`.\n',
  'skills/rotate-keys/scripts/rotate.py': "print('rotated')\n",
  'skills/tone/SKILL.md': '---\nname: Tone\ndescription: How we write\n---\n\nPlainly, and briefly.\n',
});

/** Opens the dialog from [button], hands it [file], and waits for the preview or the refusal. */
async function previewed(button, file) {
  await button.click();
  const dialog = page.locator('dialog[open][data-skill-import-dialog]');
  await dialog.waitFor({ timeout: 10_000 });
  await dialog.locator('[data-skill-import-file]').setInputFiles(file);
  await dialog.locator('[data-skill-import-preview], [data-skill-import-error]').first().waitFor({ timeout: 15_000 }).catch(() => undefined);
  return dialog;
}

try {
  const guides = (await graphql('mutation($w: ID!, $n: String!) { createSkillCatalog(workspaceId: $w, name: $n) { id } }', { w: from, n: 'Guides' })).createSkillCatalog.id;
  await graphql('mutation($input: CreateSkillInput!) { createSkill(input: $input) { id } }', {
    input: { workspaceId: from, name: 'Tone', description: 'How we write', content: tone, catalogId: guides },
  });

  await page.goto(`${BASE}/workspace/${from}/skills?catalog=${guides}`, { waitUntil: 'domcontentloaded' });
  await page.locator('h1', { hasText: 'Guides' }).waitFor({ timeout: 20_000 });

  const beside = page.locator('[data-skill-import]');
  record((await beside.count()) === 1 && (await page.locator('[data-skill-export]').count()) === 1, 'the open catalog has an import and an export button beside its name');
  record(
    (await page.locator('[data-skill-import-all]').count()) === 1 && (await page.locator('[data-skill-export-all]').count()) === 1,
    'and the catalog list has an import and an export of its own',
  );

  // --- a Claude skills folder, into the open catalog -------------------------
  const dialog = await previewed(beside, { name: 'my-skills.zip', mimeType: 'application/zip', buffer: claude });
  const named = await dialog.locator('[data-skill-import-catalog]').inputValue().catch(() => '');
  record(named === 'Guides', `the dialog imports into the open catalog (${named})`);

  const summary = await dialog.locator('[data-skill-import-summary]').innerText().catch(() => '(no preview)');
  record(/2 skills/.test(summary) && /Claude/.test(summary) && /1 new, 1 to update, 0 unchanged/.test(summary), `the preview says what was found and what would happen (${summary})`);
  const target = dialog.locator('[data-skill-import-catalog-plan="Guides"]');
  record((await target.getAttribute('data-exists').catch(() => null)) === 'true', 'into the catalog that is already there');

  const fresh = dialog.locator('[data-skill-import-row="rotate-keys"]');
  const changed = dialog.locator('[data-skill-import-row="Tone"]');
  record((await fresh.getAttribute('data-status').catch(() => null)) === 'NEW', 'a skill the workspace lacks is marked new');
  record((await changed.getAttribute('data-status').catch(() => null)) === 'UPDATE', 'and one already in the catalog, saying something else, would update');
  const dropped = await fresh.locator('[data-skill-import-dropped]').innerText().catch(() => '');
  record(dropped.includes('scripts/rotate.py'), `the file beside SKILL.md is named as not imported (${dropped})`);
  const recorded = await fresh.locator('[data-skill-import-recorded]').innerText().catch(() => '');
  record(/allowed-tools: Bash, Write - not applied/.test(recorded) && recorded.includes('license: MIT'), `allowed-tools is said to be applied to nothing, and the licence is kept (${recorded})`);

  // The words are drawn, and told apart by more than the word: the two marks differ visibly in colour.
  const marks = await dialog.evaluate((root) => {
    const colour = (name) => {
      const mark = root.querySelector(`[data-skill-import-row="${name}"] [data-skill-import-status]`);
      if (mark === null) return null;
      const box = mark.getBoundingClientRect();
      return { text: mark.textContent.trim(), rgb: getComputedStyle(mark).color.match(/\d+/g).slice(0, 3).map(Number), width: box.width, height: box.height };
    };
    return { fresh: colour('rotate-keys'), changed: colour('Tone') };
  });
  const apart = marks.fresh !== null && marks.changed !== null ? Math.max(...marks.fresh.rgb.map((value, index) => Math.abs(value - marks.changed.rgb[index]))) : 0;
  record(
    marks.fresh?.text === 'new' && marks.changed?.text === 'would update' && marks.fresh.width > 10 && apart >= 60,
    `each row carries its mark in words, and new and would-update are ${apart} apart in colour (at least 60)`,
  );

  // The preview scrolls inside the dialog: Import stays on the screen.
  const submit = dialog.locator('[data-skill-import-submit]');
  const button = await submit.boundingBox();
  record(button !== null && button.y + button.height <= 900, `Import is on the screen under the preview (bottom at ${button ? Math.round(button.y + button.height) : 'none'} of 900)`);

  const before = await held(from);
  record(Object.keys(before).length === 1 && before.Tone.content === tone, 'nothing is written while the preview is shown');

  record(await submit.isEnabled(), 'Import is offered once the preview is drawn');
  await submit.click();
  const said = page.locator('[data-skill-imported]');
  const done = await said.waitFor({ timeout: 15_000 }).then(() => true, () => false);
  const notice = done ? await said.innerText() : `(${await dialog.locator('[data-skill-import-error]').innerText().catch(() => 'nothing said')})`;
  record(/Imported into Guides: 1 added, 1 updated, 0 unchanged/.test(notice), `importing says what it did (${notice})`);
  record(await page.locator('[data-skill-card="rotate-keys"]').first().waitFor({ timeout: 10_000 }).then(() => true, () => false), 'the new skill is drawn without a reload');

  const after = await held(from);
  record(after.Tone?.content.includes('Plainly, and briefly.'), 'the skill that differed says what the file says');
  const rotate = after['rotate-keys']?.content ?? '';
  record(
    rotate.startsWith('---\nname: rotate-keys\ndescription: Rotate the signing keys. Use when: a key is due\n---\n') && rotate.includes('Run `python scripts/rotate.py`.'),
    'the Claude skill is a page with a header and its body intact',
  );
  record(
    rotate.includes('## Files in the Claude folder that were not imported') && rotate.includes('`scripts/rotate.py`') && rotate.includes('allowed-tools: Bash, Write - not applied'),
    'and the page itself names what stayed behind and what was not applied',
  );

  // --- a skill that cannot be imported ----------------------------------------
  const refusing = await previewed(beside, { name: 'SKILL.md', mimeType: 'text/markdown', buffer: Buffer.from('---\nname: quiet\n---\n\nDoes things.\n') });
  const reason = await refusing.locator('[data-skill-import-reason]').first().innerText().catch(() => '(no reason)');
  record(/SKILL\.md: it has no description/.test(reason), `a skill with no description is refused, naming the file and the reason (${reason})`);
  record(await refusing.locator('[data-skill-import-submit]').isDisabled(), 'and Import is not offered');
  await refusing.getByRole('button', { name: 'Cancel' }).click();
  record(Object.keys(await held(from)).length === 2, 'nothing was written by it');

  // --- the round trip: this catalog exported, and imported into another workspace
  await page.locator('[data-skill-export]').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-skill-export-menu] [data-skill-export-format="zip"]').click()]);
  record(download.suggestedFilename() === 'Guides.zip', `the catalog downloads as a .zip named after it (${download.suggestedFilename()})`);
  const exported = readFileSync(await download.path());

  await page.goto(`${BASE}/workspace/${into}/skills`, { waitUntil: 'domcontentloaded' });
  const top = page.locator('[data-skill-import-all]');
  await top.waitFor({ timeout: 20_000 });
  const copying = await previewed(top, { name: 'Guides.zip', mimeType: 'application/zip', buffer: exported });
  const copySummary = await copying.locator('[data-skill-import-summary]').innerText().catch(() => '(no preview)');
  record(/2 skills/.test(copySummary) && /Orknux/.test(copySummary) && /2 new/.test(copySummary), `its own export previews as two new skills (${copySummary})`);
  record(
    (await copying.locator('[data-skill-import-catalog-plan="Guides"]').getAttribute('data-exists').catch(() => null)) === 'false',
    'into a new catalog, named as the file names it',
  );
  await page
    .waitForFunction(() => document.querySelector('dialog[open] [data-skill-import-catalog]')?.value === 'Guides', null, { timeout: 5_000 })
    .catch(() => undefined);
  record((await copying.locator('[data-skill-import-catalog]').inputValue()) === 'Guides', 'and the catalog field is filled with that name, to keep or change');
  await copying.locator('[data-skill-import-submit]').click();
  await page.locator('[data-skill-imported]').waitFor({ timeout: 15_000 }).catch(() => undefined);
  record(await page.locator('h1', { hasText: 'Guides' }).waitFor({ timeout: 10_000 }).then(() => true, () => false), 'the page opens the catalog it made');

  const copy = await held(into);
  const same = (name) => copy[name] !== undefined && copy[name].key === after[name].key && copy[name].content.trim() === after[name].content.trim();
  record(Object.keys(copy).length === 2 && same('Tone') && same('rotate-keys'), 'the other workspace holds the same skills, with the same ids and the same pages');
} finally {
  await graphql('mutation($id: ID!) { deleteWorkspace(id: $id) }', { id: from }).catch(() => undefined);
  await graphql('mutation($id: ID!) { deleteWorkspace(id: $id) }', { id: into }).catch(() => undefined);
}

await context.close();
await finish(browser);
