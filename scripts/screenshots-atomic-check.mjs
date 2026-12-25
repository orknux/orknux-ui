/**
 * The screenshots gate, tested without a browser.
 *
 * `screenshots.mjs` photographs a seeded installation and cannot run here -
 * and none of what issue #115 asked for needs one. What it asked for is that
 * the folder the manual serves is only ever replaced whole: every picture
 * present and non-empty, or nothing touched and the missing names printed.
 * That is `screens-staging.mjs`, and this exercises it against temporary
 * folders, in milliseconds.
 *
 * The three behaviours the issue names:
 *
 *   1. a capture fails while an old picture of that name is already served -
 *      the run fails, names it, and the served folder is byte for byte what it
 *      was, down to the file list and every modification time;
 *   2. a page showing the stand-in model's "There is nothing here I can draw"
 *      is refused, and again the served folder is untouched;
 *   3. every expected picture captured - they are all copied through, and
 *      what was there before is replaced.
 *
 * Run on its own - `node scripts/screenshots-atomic-check.mjs` - it needs no
 * server, no browser and no network.
 */
import { mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MODEL_FALLBACK_TEXT,
  commitStaging,
  finalizeCaptures,
  makeStagingDir,
  pageShowsModelFallback,
  runGuardedCapture,
} from './screens-staging.mjs';

const results = [];
/** One assertion, the way the suite's checks say it: said, and remembered. */
function record(passed, said) {
  results.push({ passed, said });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${said}`);
}

/** A folder to serve the manual from, with an old picture already in it. */
async function servedFolder(withStale = true) {
  const target = await mkdtemp(join(tmpdir(), 'orknux-screens-check-target-'));
  if (withStale) {
    await writeFile(join(target, 'workflows.png'), 'the picture the manual serves today');
    await writeFile(join(target, 'editor.png'), 'another one already published');
  }
  return target;
}

/** Everything about a served folder that a failed run must leave alone. */
async function snapshot(dir) {
  const names = (await readdir(dir)).sort();
  const files = {};
  for (const name of names) {
    const bytes = await readFile(join(dir, name));
    files[name] = { bytes: bytes.toString('hex'), mtimeMs: (await stat(join(dir, name))).mtimeMs };
  }
  return { names, files };
}

/** What a capture would have written, in the staging folder. */
async function captured(stagingDir, name, body = 'a freshly taken picture') {
  await writeFile(join(stagingDir, `${name}.png`), body);
}

/*
 * 1. One capture fails, and an old picture of that same name is being served.
 *
 * The trap the issue describes: a run that cannot take `workflows` while the
 * manual is already showing a `workflows.png` from last month. The old picture
 * must still be there afterwards - untouched, not replaced, not deleted - and
 * the failure must say which name it was.
 */
{
  const target = await servedFolder();
  const before = await snapshot(target);
  const staging = await makeStagingDir();
  await captured(staging, 'editor'); // the one page that worked
  // `workflows` failed: nothing written for it, the reason the capture gave.
  const verdict = await finalizeCaptures({
    stagingDir: staging,
    target,
    expected: ['workflows', 'editor'],
    failed: [['workflows', 'the graph never drew a node']],
  });

  record(verdict.ok === false, 'a run with one failed capture fails');
  record(
    verdict.missing.length === 1 && verdict.missing[0].name === 'workflows',
    `the failed picture is named (${verdict.missing.map((one) => one.name).join(', ')})`,
  );
  record(
    verdict.missing[0]?.reason === 'the graph never drew a node',
    'the reason the capture gave is printed with it',
  );

  const after = await snapshot(target);
  record(
    JSON.stringify(after) === JSON.stringify(before),
    'the served folder is byte for byte, mtime for mtime, what it was',
  );
  record(
    after.names.includes('workflows.png') &&
      (await readFile(join(target, 'workflows.png'), 'utf8')) === 'the picture the manual serves today',
    'the old picture the manual was serving is still there, unchanged',
  );
  record(
    (await readFile(join(target, 'editor.png'), 'utf8')) === 'another one already published',
    'the capture that succeeded is not half-published: its old picture still stands',
  );
}

/*
 * 2. The page that answered with the stand-in model's fallback.
 *
 * A capture of a page showing "There is nothing here I can draw" is a picture
 * of a model apologising. It is refused before the shutter, and the served
 * folder is left alone. Checked on the page's own text, since that is where
 * the sentence shows - in a chat's answer, a task's log, a panel's reply.
 */
{
  record(
    pageShowsModelFallback('The agent thought for a moment. There is nothing here I can draw') === true,
    'a page showing the fallback sentence is detected',
  );
  record(
    pageShowsModelFallback('A perfectly ordinary answer, drawn and saved') === false,
    'an ordinary page is not mistaken for one',
  );
  record(
    pageShowsModelFallback(undefined) === false && pageShowsModelFallback(null) === false,
    'a page with no text at all does not throw the detector',
  );
  record(MODEL_FALLBACK_TEXT === 'There is nothing here I can draw', 'the sentence is the one the issue names');

  const target = await servedFolder();
  const before = await snapshot(target);
  const staging = await makeStagingDir();
  await captured(staging, 'chat'); // taken before anyone noticed the sentence
  const verdict = await finalizeCaptures({
    stagingDir: staging,
    target,
    expected: ['chat'],
    failed: [['chat', `the page shows the scripted model's fallback (${MODEL_FALLBACK_TEXT})`]],
  });

  record(verdict.ok === false, 'a capture of the fallback page fails the run');
  record(
    verdict.missing[0]?.name === 'chat' && verdict.missing[0]?.reason.includes(MODEL_FALLBACK_TEXT),
    'and names the page and the sentence it was refused for',
  );
  record(
    JSON.stringify(await snapshot(target)) === JSON.stringify(before),
    'the served folder is untouched by the refused capture',
  );
}

/*
 * 3. Everything captured: the commit.
 *
 * Every expected picture present and non-empty is copied over what the manual
 * serves, in one pass - the new set replaces the old set together, which is
 * what makes the replace atomic from a reader's point of view.
 */
{
  const target = await servedFolder();
  const staging = await makeStagingDir();
  await captured(staging, 'workflows', 'the new workflows picture');
  await captured(staging, 'editor', 'the new editor picture');
  const verdict = await finalizeCaptures({
    stagingDir: staging,
    target,
    expected: ['workflows', 'editor'],
  });

  record(verdict.ok === true, 'a complete run commits');
  record(
    (await readFile(join(target, 'workflows.png'), 'utf8')) === 'the new workflows picture' &&
      (await readFile(join(target, 'editor.png'), 'utf8')) === 'the new editor picture',
    'every expected picture is copied into the served folder',
  );
  record(
    (await readdir(target)).sort().join(',') === 'editor.png,workflows.png',
    'and nothing else arrived with them',
  );
  record(
    !(await stat(staging).then(() => true, () => false)),
    'the staging folder is gone once the pictures are through',
  );
}

/*
 * 4. The silent miss.
 *
 * The worst failure is the quiet one: a shot the loop believed it took, whose
 * file never landed or landed empty. Named here rather than passed, because a
 * zero-byte picture in the manual reads as a feature that draws nothing.
 */
{
  const target = await servedFolder(false);
  const staging = await makeStagingDir();
  await writeFile(join(staging, 'tasks.png'), ''); // the shutter ran; nothing arrived
  const verdict = await finalizeCaptures({
    stagingDir: staging,
    target,
    expected: ['tasks'],
  });
  record(
    verdict.ok === false && verdict.missing[0]?.name === 'tasks',
    'a capture that wrote nothing is named rather than passed',
  );
  record((await readdir(target)).length === 0, 'and an empty run publishes nothing at all');
}

/*
 * 5. Sign-in failure and fallback go through the same guarded capture path.
 *
 * Regression for #115 review: a sign-in navigation/screenshot failure (or fallback
 * text on the sign-in screen) must not escape before `finalizeCaptures`, must name
 * `sign-in`, clean up staging, and leave existing published files untouched.
 */
{
  const target = await servedFolder();
  await writeFile(join(target, 'sign-in.png'), 'existing published sign-in image');
  const before = await snapshot(target);
  const staging = await makeStagingDir();
  const failedShots = [];

  const ok = await runGuardedCapture({
    name: 'sign-in',
    stagingDir: staging,
    failedShots,
    readText: async () => {
      throw new Error('page.goto: net::ERR_CONNECTION_REFUSED');
    },
    capture: async () => undefined,
  });
  await captured(staging, 'workflows', 'fresh workflows');

  const verdict = await finalizeCaptures({
    stagingDir: staging,
    target,
    expected: ['sign-in', 'workflows'],
    failed: failedShots,
  });

  record(ok === false && verdict.ok === false, 'a failed sign-in capture fails the run via finalizeCaptures');
  record(
    verdict.missing.length === 1 &&
      verdict.missing[0].name === 'sign-in' &&
      verdict.missing[0].reason.includes('ERR_CONNECTION_REFUSED'),
    'sign-in failure is named with its error reason',
  );
  record(
    JSON.stringify(await snapshot(target)) === JSON.stringify(before),
    'existing published sign-in.png and other files are completely unchanged',
  );
  record(
    !(await stat(staging).then(() => true, () => false)),
    'staging directory is cleaned up after sign-in failure',
  );
}

/*
 * 6. Mid-copy failure rolls back already-overwritten files.
 */
{
  const target = await servedFolder();
  const staging = await makeStagingDir();
  await captured(staging, 'workflows', 'new workflows bytes');
  await captured(staging, 'editor', 'new editor bytes');
  let calls = 0;
  let threw = false;
  try {
    await commitStaging({
      stagingDir: staging,
      target,
      names: ['workflows', 'editor'],
      copy: async (src, dest) => {
        calls += 1;
        if (calls === 2) throw new Error('ENOSPC: simulated disk full');
        await writeFile(dest, await readFile(src));
      },
    });
  } catch (err) {
    threw = String(err?.message ?? err).includes('ENOSPC');
  }

  record(threw, 'a mid-copy error rejects commitStaging');
  record(
    (await readFile(join(target, 'workflows.png'), 'utf8')) === 'the picture the manual serves today',
    'already-copied workflows.png is rolled back to its original contents',
  );
  record(
    (await readFile(join(target, 'editor.png'), 'utf8')) === 'another one already published',
    'uncopied editor.png retains its original contents',
  );
  record(
    !(await stat(staging).then(() => true, () => false)),
    'staging directory is cleaned up after mid-copy rollback',
  );
}

/*
 * 7. Non-ENOENT backup read error (e.g. EACCES) never deletes the existing picture.
 */
{
  const target = await servedFolder();
  const staging = await makeStagingDir();
  await captured(staging, 'workflows', 'new workflows bytes');
  let threwEacces = false;
  try {
    await commitStaging({
      stagingDir: staging,
      target,
      names: ['workflows'],
      read: async () => {
        const err = new Error('EACCES: permission denied');
        err.code = 'EACCES';
        throw err;
      },
    });
  } catch (err) {
    threwEacces = err?.code === 'EACCES';
  }

  record(threwEacces, 'non-ENOENT backup read error propagates instead of being treated as absent');
  record(
    (await readFile(join(target, 'workflows.png'), 'utf8')) === 'the picture the manual serves today',
    'existing workflows.png survives intact when backup read fails with EACCES',
  );
  record(
    !(await stat(staging).then(() => true, () => false)),
    'staging directory is cleaned up after backup read error',
  );
}

/*
 * 8. Notifications setup failure (navigation/timeout before shutter) is caught by
 *    runGuardedCapture, names `notifications`, cleans staging, and preserves existing files.
 */
{
  const target = await servedFolder();
  await writeFile(join(target, 'notifications.png'), 'existing published notifications image');
  const before = await snapshot(target);
  const staging = await makeStagingDir();
  const failedShots = [];

  const ok = await runGuardedCapture({
    name: 'notifications',
    stagingDir: staging,
    failedShots,
    readText: async () => {
      throw new Error('page.waitForSelector: Timeout 15000ms exceeded waiting for main');
    },
    capture: async () => undefined,
  });
  await captured(staging, 'workflows', 'fresh workflows');

  const verdict = await finalizeCaptures({
    stagingDir: staging,
    target,
    expected: ['workflows', 'notifications'],
    failed: failedShots,
  });

  record(ok === false && verdict.ok === false, 'a notifications setup failure fails the run via finalizeCaptures');
  record(
    verdict.missing.length === 1 &&
      verdict.missing[0].name === 'notifications' &&
      verdict.missing[0].reason.includes('Timeout 15000ms'),
    'notifications setup failure is named with its timeout reason',
  );
  record(
    JSON.stringify(await snapshot(target)) === JSON.stringify(before),
    'existing published notifications.png and other files are completely unchanged',
  );
  record(
    !(await stat(staging).then(() => true, () => false)),
    'staging directory is cleaned up after notifications setup failure',
  );
}

const failed = results.filter((one) => !one.passed);
console.log(`\n${results.length - failed.length} of ${results.length} held.`);
if (failed.length > 0) process.exit(1);
