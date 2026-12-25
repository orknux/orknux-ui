/**
 * The plan module's whole contract, in one process: no server, no browser, no
 * dependency. Run it before trusting a cut:
 *
 *   node scripts/suite-plan-check.mjs
 *
 * Everything below would have caught one of the two ways a planning change
 * can quietly eat checks: a shard that overlaps or omits - the union of the
 * lanes no longer the whole list - and a progress book that drops what a
 * cancelled run finished. The last section runs the real `run.mjs --list`
 * through every lane of a four-way cut and holds it to the same union.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyProgressOrdering,
  changedPathsFromGit,
  parseShard,
  partitionShard,
  prioritizeChanged,
  readProgress,
  writeProgressAtomic,
} from './suite/plan.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

let run = 0;
let failed = 0;
/** One assertion, said in one line: what was held, what came, what was wanted. */
function check(holds, label, detail = '') {
  run += 1;
  if (holds) {
    console.log(`ok   ${label}`);
  } else {
    failed += 1;
    console.log(`FAIL ${label}${detail === '' ? '' : ` - ${detail}`}`);
  }
}
const equal = (came, wanted) => JSON.stringify(came) === JSON.stringify(wanted);
const throws = (call) => {
  try {
    call();
    return false;
  } catch {
    return true;
  }
};

/* --------------------------------------------------------------- parseShard */

console.log('\n# parseShard');

check(equal(parseShard('1/4'), { index: 1, total: 4 }), '1/4 is lane 1 of 4');
check(equal(parseShard('4/4'), { index: 4, total: 4 }), '4/4 is lane 4 of 4');
check(equal(parseShard(' 2/9 '), { index: 2, total: 9 }), 'surrounding space is tolerated');
check(equal(parseShard('1/1'), { index: 1, total: 1 }), '1/1 is the whole list in one lane');
for (const bad of ['', '2', '2/', '/4', '0/4', '5/4', '2/0', '2/-1', '2/4/6', 'a/b', '2 / 4', null, undefined]) {
  check(
    throws(() => parseShard(bad)),
    `refuses ${JSON.stringify(bad) ?? String(bad)}`,
  );
}
check(
  (() => {
    try {
      parseShard('9/4');
    } catch (problem) {
      return /between 1 and/.test(problem.message) && problem.message.includes('9/4');
    }
    return false;
  })(),
  'the error says what was wanted and what arrived',
);

/* ------------------------------------------------------------ partitionShard */

console.log('\n# partitionShard');

const named = (prefix, count) =>
  Array.from({ length: count }, (_unused, at) => ({
    name: `${prefix}-${String(at).padStart(2, '0')}`,
    needs: [],
  }));

/* Completeness: every test in exactly one lane, whatever the timings say. */
for (const total of [1, 2, 3, 4, 7]) {
  const tests = named('t', 40);
  const timings = Object.fromEntries(tests.map((test, at) => [test.name, (at % 5) * 13_000 + 1_000]));
  const lanes = Array.from({ length: total }, (_unused, lane) => partitionShard(tests, timings, lane + 1, total));
  const counts = lanes.map((lane) => lane.length);
  const union = lanes.flat().map((test) => test.name).sort();
  const whole = tests.map((test) => test.name).sort();
  check(equal(union, whole), `total ${total}: the lanes together are exactly the whole list`);
  check(
    lanes.every((lane) => new Set(lane.map((test) => test.name)).size === lane.length),
    `total ${total}: no lane repeats a check`,
  );
  const want = Math.ceil(tests.length / total);
  check(
    lanes.every((lane) => equal(lane.map((test) => test.name), tests.filter((test) => lane.includes(test)).map((test) => test.name))),
    `total ${total}: relative order preserved within the lane`,
  );
  const laneCosts = lanes.map((lane) => lane.reduce((sum, test) => sum + timings[test.name], 0));
  const wholeCost = laneCosts.reduce((sum, cost) => sum + cost, 0);
  const fair = wholeCost / total;
  check(
    laneCosts.every((cost) => cost <= fair + 53_000),
    `total ${total}: costs balanced LPT-wise (${laneCosts.join(', ')} against ${Math.round(fair)})`,
  );
  check(
    counts.every((count) => count >= 1),
    `total ${total}: no lane left empty (${counts.join(', ')})`,
  );
  void want;
}

/* Balance: LPT actually balances what the timings say it costs. */
{
  const tests = named('b', 24);
  const timings = {};
  tests.forEach((test, at) => {
    timings[test.name] = at < 4 ? 100_000 : 1_000;
  });
  const total = 4;
  const costs = Array.from({ length: total }, (_unused, lane) =>
    partitionShard(tests, timings, lane + 1, total).reduce((sum, test) => sum + timings[test.name], 0),
  );
  const heaviest = Math.max(...costs);
  const lightest = Math.min(...costs);
  check(
    heaviest - lightest <= 100_000,
    `four lanes over one slow check each: spread ${heaviest - lightest}ms, not ${4 * 100_000}ms`,
  );
  /*
   * 420_000ms over four lanes is 105_000 each; the whole point of LPT is that
   * no lane pays for two of the slow ones, which would be 201_000.
   */
  check(
    costs.every((cost) => cost <= 105_000),
    `no lane holds two of the four slow checks (costs ${costs.join(', ')})`,
  );
}

/* Deterministic: the same list and timings cut the same way, twice. */
{
  const tests = named('d', 50);
  const timings = Object.fromEntries(tests.map((test, at) => [test.name, ((at * 7919) % 23) * 1_000]));
  const once = partitionShard(tests, timings, 2, 5);
  const twice = partitionShard(tests, timings, 2, 5);
  check(equal(once, twice), 'the same cut twice is the same cut');
}

/* No timings at all: balanced by count, still complete. */
{
  const tests = named('n', 11);
  const lanes = Array.from({ length: 3 }, (_unused, lane) => partitionShard(tests, {}, lane + 1, 3));
  check(
    equal(
      lanes.flat().map((test) => test.name).sort(),
      tests.map((test) => test.name).sort(),
    ),
    'no timings: the lanes still cover the list',
  );
  check(
    lanes.map((lane) => lane.length).every((count) => Math.abs(count - Math.ceil(11 / 3)) <= 1),
    `no timings: balanced by count (${lanes.map((lane) => lane.length).join(', ')})`,
  );
}

/* ---------------------------------------------------------- prioritizeChanged */

console.log('\n# prioritizeChanged');

{
  const tests = [
    { name: 'alpha-check', needs: [] },
    { name: 'beta-check', needs: [] },
    { name: 'omega-check', needs: [] },
    { name: 'gamma-check', needs: [] },
  ];
  check(
    equal(prioritizeChanged(tests, []).map((test) => test.name), ['alpha-check', 'beta-check', 'omega-check', 'gamma-check']),
    'no changed paths: the order is exactly as it came',
  );
  check(
    equal(prioritizeChanged(tests, ['scripts/omega-check.mjs']).map((test) => test.name), ['omega-check', 'alpha-check', 'beta-check', 'gamma-check']),
    'direct script match moves the check ahead, in place',
  );
  check(
    equal(prioritizeChanged(tests, ['orknux-ui/scripts/omega-check.mjs']).map((test) => test.name), ['omega-check', 'alpha-check', 'beta-check', 'gamma-check']),
    'a repo-prefixed script path matches too',
  );
  check(
    equal(
      prioritizeChanged(tests, ['src/pages/omega/Omega.tsx']).map((test) => test.name),
      ['omega-check', 'alpha-check', 'beta-check', 'gamma-check'],
    ),
    'a src token match moves the check ahead',
  );
  check(
    equal(
      prioritizeChanged(tests, ['src/components/shared/Widget.tsx', 'app/settings/Profile.tsx']).map((test) => test.name),
      ['alpha-check', 'beta-check', 'omega-check', 'gamma-check'],
    ),
    'changes to nothing any check names move nothing',
  );
  check(
    equal(
      prioritizeChanged(tests, ['src/lib/util.ts', 'src/index.ts', 'src/styles/tokens.css']).map((test) => test.name),
      ['alpha-check', 'beta-check', 'omega-check', 'gamma-check'],
    ),
    'generic words never match: util, index, styles are not areas',
  );
  check(
    equal(
      prioritizeChanged(tests, ['README.md', 'package.json']).map((test) => test.name),
      ['alpha-check', 'beta-check', 'omega-check', 'gamma-check'],
    ),
    'a change outside src/, scripts/ and app/ contributes no tokens',
  );
  check(
    equal(
      prioritizeChanged(tests, ['src/pages/omega/Omega.tsx', 'src/components/beta/Beta.tsx']).map((test) => test.name),
      ['beta-check', 'omega-check', 'alpha-check', 'gamma-check'],
    ),
    'two matches keep their relative order ahead of the rest',
  );
  check(
    equal(
      prioritizeChanged(tests, ['scripts/needs-check.mjs']).map((test) => test.name),
      ['alpha-check', 'beta-check', 'omega-check', 'gamma-check'],
    ),
    'a changed check file no test names matches by script only',
  );
  check(
    equal(
      prioritizeChanged([{ name: 'workflow-thing', needs: ['workflow'] }], ['src/workflow/Flow.tsx']).map((test) => test.name),
      ['workflow-thing'],
    ),
    'a token in `needs` matches too',
  );
}

/* ------------------------------------------------------------------ progress */

console.log('\n# readProgress / writeProgressAtomic');

const scratch = mkdtempSync(join(tmpdir(), 'suite-plan-check-'));
try {
  const book = join(scratch, 'nested', 'deeply', 'progress.json');
  const state = { key: 'abc123', passed: ['turn-check', 'bend-check'], failed: ['hint-check'], updatedAt: null };
  writeProgressAtomic(book, state);
  check(existsSync(book), 'the book is written, parents created');
  check(
    !existsSync(join(scratch, 'nested', 'deeply', `.${'progress.json'}.${process.pid}.tmp`)),
    'no temporary file is left behind',
  );
  const readBack = readProgress(book);
  check(readBack.key === 'abc123', 'round-trip: the key survives');
  check(equal(readBack.passed, ['turn-check', 'bend-check']), 'round-trip: passed survives');
  check(equal(readBack.failed, ['hint-check']), 'round-trip: failed survives');
  check(typeof readBack.updatedAt === 'string' && !Number.isNaN(Date.parse(readBack.updatedAt)), 'updatedAt is a timestamp');
  const onDisk = JSON.parse(readFileSync(book, 'utf8'));
  check(onDisk.updatedAt === readBack.updatedAt, 'the timestamp is in the file, not just in memory');

  /* Overwrite: the second write replaces the first, whole. */
  writeProgressAtomic(book, { key: 'def456', passed: [], failed: [], updatedAt: null });
  check(readProgress(book).key === 'def456', 'a second write replaces the first');

  /* Missing, corrupt, wrong-shaped: an empty book, never an exception. */
  const missing = readProgress(join(scratch, 'no-such-book.json'));
  check(equal(missing, { key: '', passed: [], failed: [], updatedAt: null }), 'a missing file reads as an empty book');
  writeFileSync(join(scratch, 'torn.json'), '{"key": "abc", "passed": ["turn-');
  check(readProgress(join(scratch, 'torn.json')).passed.length === 0, 'a torn file reads as an empty book');
  writeFileSync(join(scratch, 'wrong.json'), '[1, 2, 3]');
  const wrong = readProgress(join(scratch, 'wrong.json'));
  check(equal(wrong, { key: '', passed: [], failed: [], updatedAt: null }), 'a file that is not an object reads as an empty book');
  writeFileSync(join(scratch, 'sloppy.json'), '{"key": 7, "passed": ["ok-check", 3, null], "failed": "nope"}');
  const sloppy = readProgress(join(scratch, 'sloppy.json'));
  check(sloppy.key === '' && equal(sloppy.passed, ['ok-check']) && equal(sloppy.failed, []), 'wrong-typed fields are dropped, the rest kept');

  /* Atomicity, as far as a process can see it: many writes, one reader. */
  let torn = 0;
  for (let round = 0; round < 40; round += 1) {
    writeProgressAtomic(book, { key: 'abc123', passed: Array.from({ length: round }, (_u, at) => `check-${at}`), failed: [], updatedAt: null });
    const seen = readProgress(book);
    if (seen.passed.length !== round) torn += 1;
  }
  check(torn === 0, '40 writes, each read back whole');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

/* ---------------------------------------------------- applyProgressOrdering */

console.log('\n# applyProgressOrdering');

{
  const tests = [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }].map((test) => ({ needs: [], ...test }));
  const progress = { key: 'k1', passed: ['a', 'c'], failed: ['d'], updatedAt: null };

  check(
    equal(applyProgressOrdering(tests, progress, {}).map((test) => test.name), ['a', 'b', 'c', 'd']),
    'no options: the order is exactly as it came',
  );
  check(
    equal(applyProgressOrdering(tests, progress, { unseenFirst: true }).map((test) => test.name), ['b', 'd', 'a', 'c']),
    'unseenFirst: not-yet-passed ahead of passed, order kept within each bucket',
  );
  check(
    equal(applyProgressOrdering(tests, progress, { skipPassed: true, progressKey: 'k1' }).map((test) => test.name), ['b', 'd']),
    'skipPassed with the matching key: passed are dropped',
  );
  check(
    equal(applyProgressOrdering(tests, progress, { skipPassed: true, progressKey: 'k2' }).map((test) => test.name), ['a', 'b', 'c', 'd']),
    'skipPassed under another key: nothing is dropped',
  );
  check(
    equal(applyProgressOrdering(tests, progress, { skipPassed: true }).map((test) => test.name), ['a', 'b', 'c', 'd']),
    'skipPassed with no key: nothing is dropped',
  );
  check(
    equal(applyProgressOrdering(tests, progress, { unseenFirst: true, skipPassed: true, progressKey: 'k1' }).map((test) => test.name), ['b', 'd']),
    'both together: the passed are gone, so unseen is all of it',
  );
  check(
    equal(applyProgressOrdering(tests, { key: 'k1', passed: [], failed: [], updatedAt: null }, { unseenFirst: true }).map((test) => test.name), ['a', 'b', 'c', 'd']),
    'an empty book: unseenFirst changes nothing',
  );
  check(
    equal(applyProgressOrdering([], progress, { unseenFirst: true, skipPassed: true, progressKey: 'k1' }), []),
    'an empty list stays empty',
  );
}

/* ------------------------------------------------------- changedPathsFromGit */

console.log('\n# changedPathsFromGit');

{
  const repo = join(scratch, 'git-repo');
  try {
    execFileSync('git', ['init', '-q', repo]);
    const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
    const git = (args, cwd = repo) => execFileSync('git', args, { cwd, env, stdio: 'pipe' });
    writeFileSync(join(repo, 'a.txt'), 'one\n');
    git(['add', '.']);
    git(['commit', '-qm', 'first']);
    git(['branch', 'base']);
    writeFileSync(join(repo, 'b.txt'), 'two\n');
    mkdirP(join(repo, 'src', 'pages', 'omega'));
    writeFileSync(join(repo, 'src', 'pages', 'omega', 'Omega.tsx'), 'four\n');
    writeFileSync(join(repo, 'café menu.txt'), 'three\n');
    git(['add', '.']);
    git(['commit', '-qm', 'second']);

    const paths = changedPathsFromGit('base', repo);
    check(paths.includes('b.txt'), 'a changed file is named');
    check(paths.includes('café menu.txt'), 'a non-ASCII filename arrives exactly as git saw it');
    check(paths.includes('src/pages/omega/Omega.tsx'), 'a changed src file is named');
    check(changedPathsFromGit('', repo).length === 0, 'no base ref: no paths, no throw');
    check(changedPathsFromGit('not-a-real-ref', repo).length === 0, 'an invalid base ref: no paths, no throw');
    check(changedPathsFromGit('base', join(scratch, 'not-a-repo')).length === 0, 'not a repository: no paths, no throw');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

/* ------------------------------------------------------------------ CLI smoke */

console.log('\n# run.mjs --list under --shard');

{
  const list = (args) =>
    spawnSync(process.execPath, ['scripts/suite/run.mjs', '--ci', '--list', ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    }).stdout.split('\n').filter((line) => line.trim() !== '');

  const whole = list([]);
  check(whole.length > 100, `the whole CI list is non-trivial (${whole.length} checks)`);
  const total = 4;
  const lanes = Array.from({ length: total }, (_unused, lane) => list(['--shard', `${lane + 1}/${total}`]));
  const names = (lines) => lines.map((line) => line.trim().split(/\s+/)[0]);
  const flat = lanes.flatMap(names);
  check(
    equal(
      [...flat].sort(),
      names(whole).sort(),
    ),
    `the union of 1/4..4/4 is exactly --ci --list (${lanes.map((lane) => lane.length).join(' + ')} = ${whole.length})`,
  );
  check(new Set(flat).size === flat.length, 'no check is in two lanes');
  const costs = lanes.map((lane) => lane.length);
  check(
    Math.max(...costs) - Math.min(...costs) <= 1,
    `the lanes are near even without timings (${costs.join(', ')})`,
  );
  check(
    equal(
      flat.sort(),
      names(whole).sort(),
    ),
    'union == whole, checked twice, two ways',
  );

  /* Bare --skip-passed / --unseen-first flags before another flag, cross-commit --unseen-first, and all-passed exit 0. */
  const book = join(scratch, 'cli-progress.json');
  const firstTwo = names(whole).slice(0, 2);
  writeProgressAtomic(book, { key: 'sha-old', passed: firstTwo, failed: [] });

  const bareUnseen = list(['--progress', book, '--progress-key', 'sha-new', '--unseen-first', '--in-order']);
  const bareUnseenNames = names(bareUnseen);
  check(
    bareUnseenNames.length === whole.length &&
      !firstTwo.includes(bareUnseenNames[0]) &&
      firstTwo.every((n) => bareUnseenNames.slice(-2).includes(n)),
    'bare --unseen-first before another flag consults the previous key book and moves passed checks to the end',
  );

  const bareSkipSame = list(['--progress', book, '--progress-key', 'sha-old', '--skip-passed', '--unseen-first', '--in-order']);
  check(
    bareSkipSame.length === whole.length - 2 && !names(bareSkipSame).some((n) => firstTwo.includes(n)),
    'bare --skip-passed --unseen-first does not swallow the next flag and skips passed checks for the matching key',
  );

  const emptyKeyNoSkip = applyProgressOrdering(
    [{ name: 'a' }, { name: 'b' }],
    { key: '', passed: ['a'], failed: [] },
    { skipPassed: true, progressKey: '' },
  );
  check(
    emptyKeyNoSkip.length === 2,
    'applyProgressOrdering: empty progressKey never skips checks',
  );

  const allDone = spawnSync(
    process.execPath,
    ['scripts/suite/run.mjs', '--only', firstTwo.join(','), '--progress', book, '--progress-key', 'sha-old', '--skip-passed'],
    { cwd: ROOT, encoding: 'utf8' },
  );
  check(
    allDone.status === 0 && allDone.stdout.includes('nothing left to run'),
    'run.mjs exits 0 when --skip-passed skips every selected check',
  );

  /* Combined flags: a check that passed on the previous commit but whose script just changed MUST still run first ahead of unseen checks. */
  const changedListFile = join(scratch, 'changed-list.txt');
  writeFileSync(changedListFile, `scripts/${firstTwo[0]}.mjs\n`, 'utf8');
  const combined = names(
    list([
      '--progress',
      book,
      '--progress-key',
      'sha-new',
      '--unseen-first',
      '--changed-files',
      changedListFile,
      '--in-order',
    ]),
  );
  check(
    combined.indexOf(firstTwo[0]) >= 0 &&
      combined.indexOf('login-look-check') > combined.indexOf(firstTwo[0]) &&
      combined[combined.length - 1] === firstTwo[1],
    'combined --unseen-first + --changed-files: newly changed check runs ahead of unrelated unseen checks even if it passed on previous commit, while unchanged passed check stays last',
  );

  /* Partial timings: untimed checks must spread across shards rather than piling into the lightest measured shard. */
  const mixedTests = [
    { name: 'm1' },
    { name: 'm2' },
    { name: 'm3' },
    { name: 'm4' },
    ...Array.from({ length: 12 }, (_, i) => ({ name: `u${i + 1}` })),
  ];
  const partialTimings = { m1: 10_000, m2: 9_000, m3: 8_000, m4: 7_000 };
  const mixedCounts = [1, 2, 3, 4].map((i) => partitionShard(mixedTests, partialTimings, i, 4).length);
  check(
    Math.max(...mixedCounts) - Math.min(...mixedCounts) <= 1,
    `partial timings: untimed checks spread across all shards instead of piling into one (${mixedCounts.join(', ')})`,
  );
}

console.log(`\n${run - failed} of ${run} checks passed.${failed === 0 ? '' : ` FAILED: ${failed}.`}`);
process.exit(failed === 0 ? 0 : 1);

function mkdirP(path) {
  execFileSync('mkdir', ['-p', path]);
}
