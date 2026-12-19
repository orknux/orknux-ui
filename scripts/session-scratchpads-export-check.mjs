/**
 * The session page's one Export: a dialog with the transcript (.csv) ticked
 * and, where the session has pads, Scratchpads to tick. Transcript and pads
 * are one .zip - transcript.csv at the top, the pads under scratchpads/ -
 * the pads alone a .zip of them at their own paths; a pad unticked is left
 * out, and folders dropped on asking.
 *
 * Uses a session already on the server and two pads of the check's own, under
 * names nobody else would choose, which it removes again.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, context, page, graphql } = await open({ viewport: { width: 1400, height: 1000 }, context: { acceptDownloads: true } });

const listed = await graphql('query ($w: ID!) { llmSessions(workspaceId: $w, page: 0, size: 50) { content { id keyPrefix } } }', { w: WORKSPACE })
  .catch(() => null);
// Not a chat: a chat's session may be somebody's conversation with their own Claude Code.
const chosen = listed?.llmSessions?.content?.find((one) => one.keyPrefix !== 'chat') ?? null;
const stamp = Date.now();
const names = [`zz-export-check-${stamp}.md`, `zz-folder-${stamp}/notes.md`];

/** The names a zip's central directory lists, read without a library. */
function entries(bytes) {
  const found = [];
  for (let at = 0; at + 46 <= bytes.length; at++) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) continue;
    const length = bytes.readUInt16LE(at + 28);
    found.push(bytes.subarray(at + 46, at + 46 + length).toString('utf8'));
  }
  return found;
}

if (chosen === null) {
  console.log('NOTE: no session in this workspace to put scratchpads in; nothing checked');
} else {
  const id = chosen.id;
  try {
    for (const name of names) {
      await graphql('mutation ($s: ID!, $n: String!, $c: String) { createSessionScratchpad(sessionId: $s, name: $n, content: $c) { name } }', { s: id, n: name, c: `written by the check for ${name}` });
    }
    await page.goto(`${BASE}/workspace/${WORKSPACE}/sessions/${id}`, { waitUntil: 'domcontentloaded' });
    const button = page.locator('[data-testid="session-export"]');
    const there = await button.waitFor({ timeout: 20_000 }).then(() => true, () => false);
    record(there, 'the session page has one Export');
    if (there) {
      const { readFileSync } = await import('node:fs');
      const dialog = page.locator('[data-scratchpad-export-dialog]');
      /** Opens the dialog, sets it as asked, downloads: the zip's entry names, and what the file was called. */
      async function exported({ untick = [], flat = false, transcript = true } = {}) {
        await button.click();
        const opened = await dialog.waitFor({ timeout: 5_000 }).then(() => true, () => false);
        if (!opened) return null;
        const pads = dialog.locator('[data-session-export-pads]');
        if ((await pads.count()) === 0) return null;
        await pads.check();
        if (!transcript) await dialog.locator('[data-session-export-transcript]').uncheck();
        for (const name of untick) await dialog.locator(`[data-scratchpad-export-pad="${name}"]`).uncheck();
        if (flat) await dialog.locator('[data-scratchpad-export-folders]').uncheck();
        const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), dialog.locator('[data-scratchpad-export-download]').click()]);
        const bytes = readFileSync(await download.path());
        return { name: download.suggestedFilename(), bytes, inside: entries(bytes) };
      }

      const both = await exported();
      record(both !== null, 'Export opens a dialog where the scratchpads can be ticked beside the transcript');
      if (both !== null) {
        record(both.name.endsWith('-export.zip') && both.bytes.subarray(0, 2).toString() === 'PK', `transcript and pads download as one zip (${both.name})`);
        record(both.inside.includes('transcript.csv') && names.every((name) => both.inside.includes(`scratchpads/${name}`)),
          `holding transcript.csv and each pad under scratchpads/ (${both.inside.filter((one) => one.includes(String(stamp)) || one === 'transcript.csv').join(', ')})`);

        const all = await exported({ transcript: false });
        record(all !== null && !all.inside.includes('transcript.csv') && names.every((name) => all.inside.includes(name)),
          `the pads alone, at their own paths, without the transcript (${all?.inside.filter((one) => one.includes(String(stamp))).join(', ')})`);

        const less = await exported({ untick: [names[0]], transcript: false });
        record(less !== null && !less.inside.includes(names[0]) && less.inside.includes(names[1]), `a pad unticked is left out (${less?.inside.filter((one) => one.includes(String(stamp))).join(', ')})`);

        const flat = await exported({ untick: [names[0]], flat: true, transcript: false });
        record(flat !== null && flat.inside.includes('notes.md') && !flat.inside.some((one) => one.includes(`zz-folder-${stamp}/`)), `folders dropped on asking (${flat?.inside.filter((one) => one.includes('notes')).join(', ')})`);
      }
    }
  } finally {
    for (const name of names) {
      await graphql('mutation ($s: ID!, $n: String!) { deleteSessionScratchpad(sessionId: $s, name: $n) }', { s: id, n: name }).catch(() => {});
    }
  }
}

await context.close();
await finish(browser);
