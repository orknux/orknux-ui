/**
 * The pre-merge collision guard for `scripts/` and `src/` (#109).
 *
 * Two people branch off main, each adds a check, both register it in
 * `scripts/suite/suite.mjs` or both name their file the same, and whichever
 * pull request merges second is broken in a way its own branch never saw -
 * the name it registered now belongs to somebody else's file, or the registry
 * holds one name twice. The suite only finds that out on the next full run,
 * hours later, on a machine with a server and a browser. This guard finds it
 * on the pull request, in milliseconds, with no server and no browser.
 *
 * Three guards, each cheap enough to sit at the top of CI, before
 * `npm run build`, so a pull request fails fast:
 *
 *   registration  every name in `TESTS` has its `scripts/<name>.mjs` on disk,
 *                 no name is in `TESTS` twice, and every `scripts/*-check.mjs`
 *                 on disk is either registered or on the `STANDALONE_CHECKS`
 *                 allowlist below - so a check that is not run by the suite
 *                 has to say so here rather than sit unregistered and unrun.
 *   screenshots   no picture the suite photographs is committed. `.shots/`
 *                 and `scripts/suite/shots/` are where a run leaves them.
 *   conflict      no unresolved git conflict marker in a tracked text file
 *                 under `src/` or `scripts/` - the remains of a rebase
 *                 finished too quickly, which compiles fine and ships both
 *                 half-answers.
 *
 * Each guard's decision is a plain function of the data it judges - a list of
 * registered names, a list of files, a list of tracked paths - so
 * `ci-guard-check.mjs` can exercise every branch against temporary fixtures
 * without a clone, a server or a browser.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const SUITE_PATH = 'scripts/suite/suite.mjs';

/**
 * `scripts/*-check.mjs` files that are on disk but deliberately not in
 * `TESTS`. Each one has to be listed here with a reason written beside it, or
 * the registration guard fails the pull request that added it:
 *
 *  - `screenshots-atomic-check` tests `screens-staging.mjs` against temporary
 *    folders and needs no server, no browser and no network. It runs on its
 *    own - `node scripts/screenshots-atomic-check.mjs` - so it is not part of
 *    the browser suite. See the note at the top of that file.
 *  - `group-chat-edit-delete-check`, `plugin-in-use-check`,
 *    `share-popover-check` and `thread-composer-expand-check` arrived with
 *    their features (#126, the plugin-uninstall reason, #98/#104, #127) and
 *    were never added to `TESTS`, so the suite has never run them. They drive
 *    the real interface through `suite/harness.mjs`, so they cannot be
 *    self-contained; registering them with a `needs` they have never been
 *    measured against is a separate decision from catching the next one that
 *    lands unregistered. They are named here so the gap is a written-down
 *    list rather than something only `git log` knows.
 *  - `ci-guard-check` is this file's own regression test: self-contained,
 *    run on its own, and not a check of the product at all.
 *  - `suite-skipped-report-check` is a self-contained unit test for
 *    `scripts/suite/last-passed.mjs` (needs no server or browser; run on its
 *    own via `node scripts/suite-skipped-report-check.mjs`).
 */
export const STANDALONE_CHECKS = [
  'screenshots-atomic-check',
  'group-chat-edit-delete-check',
  'plugin-in-use-check',
  'share-popover-check',
  'thread-composer-expand-check',
  'ci-guard-check',
  'suite-plan-check',
  'suite-skipped-report-check',
  'voice-turn-detector-check',
  'read-aloud-playback-check',
];

/**
 * Guard 1 - registration.
 *
 * `tests` is what `suite.mjs` exports as `TESTS` - one `{ name }` per check -
 * and `checkFiles` is every `scripts/*-check.mjs` on disk, as bare file
 * names. Every registered name must have its file; no name may appear twice;
 * every file must be registered or on `STANDALONE_CHECKS`.
 */
export function checkRegistration(tests, checkFiles) {
  const problems = [];
  const firstSeenAt = new Map();
  const registered = new Set();
  tests.forEach((test, index) => {
    const name = test && test.name;
    if (typeof name !== 'string' || name === '') {
      problems.push(`TESTS entry at index ${index} has no name - every entry needs one, it is what names the file`);
      return;
    }
    if (registered.has(name)) {
      problems.push(`duplicate registration: '${name}' is in TESTS at index ${firstSeenAt.get(name)} and again at index ${index} - two checks cannot share a file name`);
    } else {
      registered.add(name);
      firstSeenAt.set(name, index);
    }
    if (!checkFiles.includes(`${name}.mjs`)) {
      problems.push(`registered but not on disk: TESTS names '${name}', but scripts/${name}.mjs does not exist - create the file or remove the entry`);
    }
  });
  for (const file of checkFiles) {
    // TESTS names carry the `-check` suffix (name: 'turn-check'), so the name
    // a file answers to is its name with `.mjs` taken off, nothing more.
    const name = file.replace(/\.mjs$/, '');
    if (!registered.has(name) && !STANDALONE_CHECKS.includes(name)) {
      problems.push(`on disk but not registered: scripts/${file} is not in TESTS and not in STANDALONE_CHECKS - register it in scripts/suite/suite.mjs, or add it to STANDALONE_CHECKS in scripts/ci-guard.mjs with a written reason`);
    }
  }
  return problems;
}

/**
 * Guard 2 - stray screenshots.
 *
 * `trackedFiles` is what `git ls-files` says is committed - a picture a run
 * left on disk is invisible to this guard, and rightly so; only git decides
 * what is in the repository. The two folders are the ones the harness and the
 * screenshot flow write into.
 */
export function checkShots(trackedFiles) {
  const stray = trackedFiles.filter(
    (f) => /(^|\/)\.shots\/[^/]+\.png$/.test(f) || /(^|\/)suite\/shots\/[^/]+\.png$/.test(f),
  );
  return stray.map(
    (f) => `stray screenshot committed: ${f} - .shots/ and scripts/suite/shots/ are where a run leaves its pictures; delete it and keep them out of git`,
  );
}

/**
 * Guard 3 - unresolved conflict markers.
 *
 * `textOf(path)` hands the guard a file's text; it is a parameter rather than
 * a hard-wired `readFileSync` so the fixture test can hand it a string. Files
 * outside `src/` and `scripts/` are not read, a path that no longer exists is
 * skipped, and a file with a NUL byte in it is treated as binary and skipped -
 * a marker check that reports a picture is a check people learn to ignore.
 */
export function checkConflicts(trackedFiles, textOf) {
  const problems = [];
  const markers = [
    [/^<{7}(?: |$)/, '<<<<<<<'],
    [/^={7}$/, '======='],
    [/^>{7}(?: |$)/, '>>>>>>>'],
  ];
  for (const f of trackedFiles) {
    if (!f.startsWith('src/') && !f.startsWith('scripts/')) continue;
    const text = textOf(f);
    if (text == null || text.includes('\u0000')) continue;
    text.split(/\r?\n/).forEach((line, i) => {
      for (const [marker, name] of markers) {
        if (marker.test(line)) problems.push(`unresolved conflict marker (${name}) at ${f}:${i + 1} - finish the rebase or the merge; a committed marker is two half-answers shipping as one`);
      }
    });
  }
  return problems;
}

/**
 * The whole guard, pointed at a checkout. Answers each guard's problems, and
 * how many checks the registry holds. Everything is a parameter so the
 * fixture test can point the guard at a temporary directory; what is left out
 * is read from `root`, which defaults to the repository this file sits in.
 */
export async function runGuards({
  root = '.',
  tests,
  checkFiles,
  trackedFiles,
  textOf,
} = {}) {
  const read =
    textOf ??
    ((f) => {
      try {
        return readFileSync(join(root, f), 'utf8');
      } catch {
        return null;
      }
    });

  let testsList = tests;
  if (testsList == null) {
    const suite = await import(pathToFileURL(join(root, SUITE_PATH)).href);
    testsList = suite.TESTS ?? [];
  }

  let files = checkFiles;
  if (files == null) {
    const dir = join(root, 'scripts');
    files = existsSync(dir)
      ? readdirSync(dir).filter((f) => f.endsWith('-check.mjs')).sort()
      : [];
  }

  let tracked = trackedFiles;
  if (tracked == null) {
    // `git ls-files -z` is NUL-delimited and never quotes non-ASCII or special
    // characters, so paths like `.shots/żółć.png` or `src/żółć.tsx` cannot
    // escape either file guard.
    tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
      .split('\u0000')
      .filter(Boolean);
  }

  return {
    registeredCount: testsList.filter((t) => typeof t?.name === 'string').length,
    registration: checkRegistration(testsList, files),
    shots: checkShots(tracked),
    conflicts: checkConflicts(tracked, read),
  };
}

// -------------------------------------------------------------- entry point

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const { registration, shots, conflicts, registeredCount } = await runGuards({ root: '.' });
  const problems = [
    ['registration', registration],
    ['screenshots', shots],
    ['conflict markers', conflicts],
  ];
  let total = 0;
  for (const [guard, list] of problems) {
    if (list.length === 0) continue;
    total += list.length;
    console.error(`ci-guard: ${guard}:`);
    for (const p of list) console.error(`  - ${p}`);
  }
  if (total === 0) {
    console.log(`ci-guard: all guards pass. ${registeredCount} checks registered, no duplicates, every *-check.mjs accounted for, no stray screenshots, no conflict markers.`);
    process.exit(0);
  }
  console.error(`ci-guard: FAIL - ${total} problem${total === 1 ? '' : 's'} found. Fix them and push again.`);
  process.exit(1);
}
