/**
 * The session page's one Export: a dialog with the transcript (.csv) ticked
 * and, where the session has pads, Scratchpads to tick. Transcript and pads
 * are one .zip - transcript.csv at the top, the pads under scratchpads/ -
 * the pads alone a .zip of them at their own paths; a pad unticked is left
 * out, and folders dropped on asking.
 *
 * Uses a session already on the server and two pads of the check's own, under
 * names nobody else would choose, which it removes again.
 *
 * Copy to clipboard, beside Download: pressed, the clipboard holds the
 * transcript as readable text - one block per line, "[hh:mm:ss] actor: ..." -
 * not CSV, and it holds this session's own lines, read here through GraphQL.
 * The context is granted the clipboard so the asynchronous API answers and
 * what was copied can be read back.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, context, page, graphql } = await open({ viewport: { width: 1400, height: 1000 }, context: { acceptDownloads: true } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin }).catch(() => {});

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
      let noteChecked = false;
      /** Opens the dialog, sets it as asked, downloads: the zip's entry names, and what the file was called. */
      async function exported({ untick = [], flat = false, transcript = true } = {}) {
        await button.click();
        const opened = await dialog.waitFor({ timeout: 5_000 }).then(() => true, () => false);
        if (!opened) return null;
        // The transcript's note sits just under its checkbox, lined up with its words - not at the far right.
        if (!noteChecked) {
          noteChecked = true;
          const placed = await dialog.evaluate((box) => {
            const check = box.querySelector('[data-session-export-transcript]')?.closest('label')?.getBoundingClientRect();
            const note = box.querySelector('[data-session-export-transcript]')?.closest('label')?.nextElementSibling?.getBoundingClientRect();
            return check && note ? { gap: Math.round(note.top - check.bottom), indent: Math.round(note.left - check.left) } : null;
          });
          record(placed !== null && placed.gap <= 8 && placed.indent >= 0 && placed.indent <= 40,
            `the transcript's note sits under its checkbox (${JSON.stringify(placed)})`);
        }
        const pads = dialog.locator('[data-session-export-pads]');
        if ((await pads.count()) === 0) return null;
        await pads.check();
        if (!transcript) await dialog.locator('[data-session-export-transcript]').uncheck();
        for (const name of untick) {
          const row = dialog.locator(`[data-scratchpad-export-pad="${name}"]`);
          if (!(await row.waitFor({ timeout: 10_000 }).then(() => true, () => false))) {
            const listed = await dialog.locator('[data-scratchpad-export-pad]').evaluateAll((all) => all.map((one) => one.getAttribute('data-scratchpad-export-pad')));
            record(false, `the dialog lists ${name} to untick (${JSON.stringify(listed)}) ${JSON.stringify((await dialog.innerText()).slice(0, 600))}`);
            await page.keyboard.press('Escape');
            return null;
          }
          await row.uncheck();
        }
        if (flat) await dialog.locator('[data-scratchpad-export-folders]').uncheck();
        const asked = [];
        const heard = (response) => {
          if (/\/api\/sessions\/\d+\/(scratchpads|export)\.zip/.test(response.url())) asked.push(`${response.request().method()} ${response.status()}`);
        };
        page.on('response', heard);
        const [download] = await Promise.all([
          page.waitForEvent('download', { timeout: 15_000 }).catch(() => null),
          dialog.locator('[data-scratchpad-export-download]').click(),
        ]);
        page.off('response', heard);
        /*
         * No download is a failure with a reason rather than a timeout thrown
         * out of the run: CI's 1.7.0 run stopped here on its research session's
         * pads alone and said nothing about what the server answered.
         */
        if (download === null) {
          const enabled = await dialog.locator('[data-scratchpad-export-download]').isEnabled().catch(() => null);
          record(false, `a download arrives (${JSON.stringify({ untick, flat, transcript, asked, dialogStillOpen: await dialog.isVisible(), downloadEnabled: enabled })})`);
          if (await dialog.isVisible()) await page.keyboard.press('Escape');
          return null;
        }
        const bytes = readFileSync(await download.path());
        return { name: download.suggestedFilename(), bytes, inside: entries(bytes) };
      }

      /* ---- Copy to clipboard: the transcript as text, the session's own lines in it ---- */
      const lines = await graphql('query ($s: ID!) { llmSessionEvents(sessionId: $s, page: 0, size: 5, ascending: true) { totalElements content { kind actor content } } }', { s: id })
        .then((data) => data.llmSessionEvents)
        .catch(() => null);
      await button.click();
      const opened = await dialog.waitFor({ timeout: 5_000 }).then(() => true, () => false);
      const copyButton = dialog.locator('[data-session-export-copy]');
      record(opened && (await copyButton.count()) === 1, 'the Export dialog has Copy to clipboard beside Download');
      if (opened && (await copyButton.count()) === 1) {
        // Beside Download, on its row.
        const row = await dialog.evaluate((box) => {
          const copy = box.querySelector('[data-session-export-copy]')?.getBoundingClientRect();
          const download = box.querySelector('[data-scratchpad-export-download]')?.getBoundingClientRect();
          return copy && download ? { dy: Math.round(Math.abs(copy.top - download.top)), left: copy.right <= download.left + 1 } : null;
        });
        record(row !== null && row.dy <= 4 && row.left, `Copy sits on Download's row, before it (${JSON.stringify(row)})`);
        await page.evaluate(() => navigator.clipboard.writeText('before the copy')).catch(() => {});
        await copyButton.click();
        const said = await dialog.locator('[data-session-export-copied], [data-session-export-copy-fallback], [data-session-export-copy-error]')
          .first().waitFor({ timeout: 15_000 }).then(() => true, () => false);
        const copiedNote = await dialog.locator('[data-session-export-copied]').count();
        record(said && copiedNote === 1, 'Copy says it copied');
        // Every line: a long tool answer is shortened in the copy, never a reason to leave lines out.
        const note = copiedNote === 1 ? await dialog.locator('[data-session-export-copied]').innerText() : '';
        record(!/cut short/.test(note), `and copied every line (${JSON.stringify(note)})`);
        const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
        console.log(`clipboard: ${clip.length} chars, starting ${JSON.stringify(clip.slice(0, 160))}`);
        record(clip !== 'before the copy' && /^(— \d{4}-\d{2}-\d{2} —\n)?\[\d{2}:\d{2}:\d{2}\] /.test(clip),
          'the clipboard holds readable text, a block per line with its time - not CSV');
        record(!clip.startsWith('\uFEFF') && !clip.startsWith('"at","kind"'), 'and not the CSV header');
        const theirs = (lines?.content ?? []).filter((line) => line.kind !== 'AGENT_DETAILS');
        const missingActors = theirs.filter((line) => !clip.includes(`] ${line.actor}`)).map((line) => line.actor);
        record(theirs.length === 0 || missingActors.length === 0,
          `each of the session's first lines is there by who said it (${theirs.length} read, missing: ${missingActors.join(', ') || 'none'})`);
        const firstSaid = theirs.find((line) => line.kind !== 'TOOL' && (line.content ?? '').trim() !== '');
        const firstWords = (firstSaid?.content ?? '').trim().split('\n')[0].slice(0, 40);
        record(firstSaid === undefined || clip.includes(firstWords), `with what they said (${JSON.stringify(firstWords)})`);
        await dialog.locator('button', { hasText: 'Cancel' }).click().catch(() => page.keyboard.press('Escape'));
        await dialog.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => {});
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

    if (there) {
      // Opened before the pads have arrived: they are ticked when they do. They came unticked, and Download stayed grey.
      const dialog = page.locator('[data-scratchpad-export-dialog]');
      const slow = async (route) => {
        if (/scratchpads/i.test(route.request().postData() ?? '')) await new Promise((after) => { setTimeout(after, 3_000); });
        await route.continue().catch(() => undefined);
      };
      await page.route('**/graphql', slow);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('[data-testid="session-export"]').click();
      const early = await dialog.locator('[data-session-export-pads]').count();
      await dialog.locator('[data-session-export-pads]').check({ timeout: 15_000 });
      const summary = await dialog.locator('[data-scratchpad-export-summary]').innerText();
      record(early === 0 && !/^0 /.test(summary) && (await dialog.locator('[data-scratchpad-export-download]').isEnabled()),
        `opened before its pads arrived, the dialog has them ticked and Download ready (${early} at first, then ${summary})`);
      await page.unroute('**/graphql', slow);

      // Opened again, it never shows the last opening's ticks - a press on one of those was taken back.
      await dialog.locator('button', { hasText: 'Cancel' }).click();
      const drawn = await page.evaluate(() => new Promise((done) => {
        const seen = [];
        const look = () => {
          const box = document.querySelector('[data-scratchpad-export-dialog]');
          if (box?.open) seen.push(box.querySelector('[data-session-export-pads]')?.checked);
        };
        new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
        document.querySelector('[data-testid="session-export"]').click();
        look();
        setTimeout(() => { look(); done(seen); }, 600);
      }));
      record(drawn.length > 0 && drawn.every((one) => one === false), `opened again, it starts from its own choices and never draws the last ones (${JSON.stringify(drawn)})`);
    }
  } finally {
    for (const name of names) {
      await graphql('mutation ($s: ID!, $n: String!) { deleteSessionScratchpad(sessionId: $s, name: $n) }', { s: id, n: name }).catch(() => {});
    }
  }
}

await context.close();
await finish(browser);
