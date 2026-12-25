/**
 * The collision guard, tested without a browser.
 *
 * `ci-guard.mjs` decides from data - a registry, a list of files, a list of
 * tracked paths - and this hands it fixtures: temporary lists built here, in
 * a few milliseconds, with no server and no browser. What issue #109 asked
 * the guard to catch, one case at a time:
 *
 *   pass          a registry that matches the disk, and nothing tracked that
 *                 any of the three guards cares about;
 *   missing       a name `TESTS` registers whose file does not exist - the
 *                 post-merge state after two branches deleted the same file;
 *   duplicate     the same name in `TESTS` twice - two branches that both
 *                 registered a check of the same name;
 *   unregistered  a `scripts/*-check.mjs` on disk that is neither in `TESTS`
 *                 nor on `STANDALONE_CHECKS` - a check nobody runs;
 *   stray shots   a `.shots/*.png` or `scripts/suite/shots/*.png` in git -
 *                 the pictures a run photographs, committed;
 *   conflict      a `<<<<<<<` / `=======` / `>>>>>>>` at the start of a line
 *                 under `src/` or `scripts/` - a rebase finished too quickly.
 *
 * Run on its own - `node scripts/ci-guard-check.mjs` - it needs no server, no
 * browser and no network.
 */
import {
  STANDALONE_CHECKS,
  checkConflicts,
  checkRegistration,
  checkShots,
  runGuards,
} from './ci-guard.mjs';

const results = [];
/** One assertion, the way the suite's checks say it: said, and remembered. */
function record(passed, said) {
  results.push({ passed, said });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${said}`);
}

// ------------------------------------------------------------- registration

const REGISTERED = [{ name: 'alpha-check' }, { name: 'beta-check' }];
const ON_DISK = ['alpha-check.mjs', 'beta-check.mjs'];

record(checkRegistration(REGISTERED, ON_DISK).length === 0,
  'pass case: a registry that matches the disk raises nothing');

record(
  checkRegistration(REGISTERED, [...ON_DISK, 'screenshots-atomic-check.mjs']).length === 0,
  'allowlist: a *-check.mjs named in STANDALONE_CHECKS is not asked to be registered',
);

record(
  checkRegistration(REGISTERED, ['alpha-check.mjs', 'beta-check.mjs', 'zeta-check.mjs'])
    .some((p) => p.startsWith('on disk but not registered') && p.includes('zeta-check.mjs')),
  'unregistered check: a *-check.mjs on disk in neither TESTS nor the allowlist is named',
);

const missing = checkRegistration([{ name: 'gamma-check' }], []);
record(
  missing.some((p) => p.startsWith('registered but not on disk')) &&
    missing.every((p) => p.includes('gamma-check')),
  'missing on disk: a registered name with no scripts/<name>.mjs is named, and only that',
);

record(
  checkRegistration([{ name: 'alpha-check' }, { name: 'alpha-check' }], ON_DISK).some(
    (p) => p.startsWith('duplicate registration') && p.includes("'alpha-check'"),
  ),
  'duplicate registration: the same name in TESTS twice is named',
);

record(
  checkRegistration([{ what: 'no name here' }], []).some((p) => p.includes('no name')),
  'nameless entry: a TESTS entry without a name is reported rather than crashing',
);

record(
  checkRegistration([{ name: 'alpha-check' }], ON_DISK).length === 1,
  'one problem each: a single broken entry raises one problem, not one per file on disk',
);

// --------------------------------------------------------------- screenshots

record(
  checkShots(['src/.shots/editor.png', 'scripts/suite/shots/turn.png']).length === 2,
  'stray screenshots: a .shots/*.png and a scripts/suite/shots/*.png in git are both named',
);

record(
  checkShots(['screenshots/accent-moss.png', 'docs/.shots/notes.txt', 'src/.shots/']).length === 0,
  'ordinary files: the committed screenshots/ folder, a non-png and a directory name raise nothing',
);

record(
  checkShots(['deep/nested/.shots/a.png', 'a/b/scripts/suite/shots/b.png']).length === 2,
  'any depth: the two folders are matched wherever they sit in the tree',
);

// ------------------------------------------------------------ conflict markers

const withMarkers = (path, text) => checkConflicts([path], () => text);

const threeMarkers = withMarkers(
  'src/App.tsx',
  'const a = 1;\n<<<<<<< HEAD\nconst b = 2;\n=======\nconst b = 3;\n>>>>>>> other\n',
);
record(
  threeMarkers.length === 3,
  'conflict markers: <<<<<<<, ======= and >>>>>>> at the start of a line are each named',
);

record(
  withMarkers('src/App.tsx', 'const a = 1;\n<<<<<<< HEAD\n').every((p) =>
    p.includes('src/App.tsx:2'),
  ),
  'line numbers: the report points at the line the marker sits on',
);

record(
  withMarkers('src/App.tsx', 'if (a <<<<<<< b) {}\nconst seven ======= eight;\nconst arrow = a >>>>>>> b;\n').length === 0,
  'mid-line is fine: the same characters not at the start of a line raise nothing - a guard that reads every <<<< as a marker is a guard people switch off',
);

record(
  checkConflicts(['README.md'], () => '<<<<<<< HEAD\n').length === 0,
  'scope: a marker outside src/ and scripts/ is not reported',
);

record(
  checkConflicts(['src/logo.png'], () => 'not really text\u0000<<<<<<< HEAD\n').length === 0,
  'binary: a file with a NUL byte is skipped, not read as text',
);

record(
  checkConflicts(['src/gone.tsx'], () => null).length === 0,
  'stale path: a tracked path that no longer exists is skipped',
);

// ---------------------------------------------------------------- the wiring

record(
  STANDALONE_CHECKS.includes('ci-guard-check') &&
    STANDALONE_CHECKS.includes('screenshots-atomic-check'),
  'the allowlist names this check and screenshots-atomic-check, so the guard it tests would not fail on them',
);

const wired = await runGuards({
  tests: REGISTERED,
  checkFiles: ON_DISK,
  trackedFiles: [],
  textOf: () => null,
  root: '.',
});
record(
  wired.registration.length === 0 && wired.shots.length === 0 && wired.conflicts.length === 0,
  'runGuards: with every input handed to it, the whole guard answers three problem lists and touches no clone',
);

const allParams = await runGuards({
  tests: [{ name: 'alpha-check' }, { name: 'alpha-check' }],
  checkFiles: ['alpha-check.mjs', 'zeta-check.mjs'],
  trackedFiles: ['src/.shots/a.png', 'scripts/suite/shots/b.png'],
  textOf: (f) => (f === 'scripts/suite/shots/b.png' ? null : '<<<<<<< HEAD\n'),
  root: '.',
});
record(
  allParams.registration.length === 2 &&
    allParams.shots.length === 2 &&
    allParams.conflicts.length === 1,
  'runGuards: one fixture that breaks all three guards is caught by all three at once',
);

const crlfConflict = checkConflicts(['src/Win.tsx'], () => '<<<<<<< HEAD\r\na\r\n=======\r\nb\r\n>>>>>>> main\r\n');
record(
  crlfConflict.length === 3,
  'conflict guard: catches all three conflict markers in CRLF files',
);

// ------------------------------------------------------------------- summary

const failed = results.filter((r) => !r.passed);
console.log(
  failed.length === 0
    ? `ci-guard-check: ${results.length} assertions, all pass.`
    : `ci-guard-check: ${failed.length} of ${results.length} assertions failed.`,
);
process.exit(failed.length === 0 ? 0 : 1);
