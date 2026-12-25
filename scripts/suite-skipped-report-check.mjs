/**
 * The skipped/left-out report's own halves, without a browser or a server:
 *
 * - a pass is written into last-passed.json, and entries already there are kept;
 * - the checks a run left out are listed with when each last passed, or
 *   "never recorded" where there is no entry;
 * - a check that fails leaves its earlier last-passed timestamp standing -
 *   which is to say recording a pass merges, and recording nothing changes nothing.
 *
 *   node scripts/suite-skipped-report-check.mjs
 *
 * Self-contained: the helper it tests (scripts/suite/last-passed.mjs) touches
 * only a scratch directory of its own, and this makes that directory in the
 * system's temporary folder and takes it away again.
 */
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLastPassed, recordPasses, mergePasses, leftOutEntries, describeLeftOut } from './suite/last-passed.mjs';

let failed = 0;
const record = (ok, message) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${message}`);
};

const dir = mkdtempSync(join(tmpdir(), 'last-passed-'));
const file = join(dir, 'last-passed.json');

try {
  /* ------------------------------------------------ (a) a pass is recorded, and prior entries survive */
  const first = recordPasses(file, ['turn-check', 'bend-check'], '2026-01-01T10:00:00.000Z');
  record(first['turn-check'] === '2026-01-01T10:00:00.000Z', 'a passing check is written with the time it passed');
  const onDisk = JSON.parse(readFileSync(file, 'utf8'));
  record(onDisk['turn-check'] === '2026-01-01T10:00:00.000Z' && onDisk['bend-check'] === '2026-01-01T10:00:00.000Z', 'and it is on disk, both of them');

  // A later run knows only about one of them -- an --only run -- and must not take the other's entry with it.
  const second = recordPasses(file, ['turn-check'], '2026-01-02T11:30:00.000Z');
  record(second['turn-check'] === '2026-01-02T11:30:00.000Z', 'a later pass moves that check forward');
  record(second['bend-check'] === '2026-01-01T10:00:00.000Z', 'and keeps the check it did not run exactly where it was');
  record(readLastPassed(file)['bend-check'] === '2026-01-01T10:00:00.000Z', 'read back off disk the same');

  // A merge that does not write: held is not mutated, and nothing lands on disk.
  const held = { 'turn-check': '2026-01-02T11:30:00.000Z' };
  const merged = mergePasses(held, ['new-check'], '2026-01-03T00:00:00.000Z');
  record(held['new-check'] === undefined && merged['new-check'] === '2026-01-03T00:00:00.000Z' && merged['turn-check'] === '2026-01-02T11:30:00.000Z', 'merging adds to a copy and leaves the held entries alone');

  /* ------------------------------------------------ (b) left-out checks, with when each last passed */
  const tests = [
    { name: 'turn-check', what: 'the control that turns a node' },
    { name: 'bend-check', what: "a line's points moving it as far as they were dragged" },
    { name: 'flags-report-check', what: 'Admin > Reports > Flags', ci: false },
    { name: 'brand-new-check', what: 'one that has never run' },
  ];
  const chosen = ['turn-check', 'bend-check'];
  const why = (test) => (test.ci === false ? 'not in CI (ci: false)' : 'not asked for by --only');
  const entries = leftOutEntries(tests, chosen, readLastPassed(file), why);
  record(entries.length === 2 && entries.map((one) => one.name).join(',') === 'flags-report-check,brand-new-check', `the checks the run did not choose are the ones listed (${entries.map((one) => one.name).join(', ')})`);
  record(entries[0].lastPassed === null, `one with no entry says it was never recorded (${JSON.stringify(entries[0].lastPassed)})`);
  const lines = describeLeftOut(entries);
  record(lines.some((line) => line.includes('flags-report-check') && line.includes('not in CI (ci: false)') && line.includes('never recorded')), `a ci:false check never run reads "never recorded" beside its reason (${lines[1]})`);
  record(lines[0].includes('2'), `the header counts what was left out ("${lines[0]}")`);

  // And one that has passed before carries its timestamp through the report.
  const withPast = leftOutEntries(tests, ['brand-new-check'], readLastPassed(file), why);
  const bend = withPast.find((one) => one.name === 'bend-check');
  record(bend?.lastPassed === '2026-01-01T10:00:00.000Z', `a left-out check that passed before is listed with when it last did (${bend?.lastPassed})`);

  /* ------------------------------------------------ (c) a failure does not overwrite an earlier last pass */
  const beforeFailure = readLastPassed(file);
  // What a failing check costs the file: nothing. The runner calls recordPasses
  // only with the names that passed, so the failed one is simply absent from
  // `names` -- and a pass recorded for the others must not touch it either.
  recordPasses(file, ['turn-check'], '2026-01-04T09:00:00.000Z');
  const afterFailure = readLastPassed(file);
  record(afterFailure['bend-check'] === beforeFailure['bend-check'], `a check that failed keeps its earlier last-passed time (${afterFailure['bend-check']})`);
  record(afterFailure['turn-check'] === '2026-01-04T09:00:00.000Z', 'while the check that passed on the same run moves on');

  // And the report read after a failure still says when it last passed - that is the point of keeping it.
  const afterFailureEntries = leftOutEntries(tests, ['turn-check'], afterFailure, why);
  const failedCheck = afterFailureEntries.find((one) => one.name === 'bend-check');
  record(failedCheck?.lastPassed === '2026-01-01T10:00:00.000Z', `the report still shows the failing check's last real pass (${failedCheck?.lastPassed})`);

  /* ------------------------------------------------ a first run with no file at all */
  const empty = join(dir, 'nowhere', 'last-passed.json');
  record(Object.keys(readLastPassed(empty)).length === 0, 'no file yet reads as an empty book, not an error');
  recordPasses(empty, ['fresh-check'], '2026-01-05T08:00:00.000Z');
  record(existsSync(empty) && readLastPassed(empty)['fresh-check'] === '2026-01-05T08:00:00.000Z', 'and the first pass makes the file, directories and all');
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failed === 0 ? 'ALL PASS' : `SOME FAILED (${failed})`);
process.exit(failed === 0 ? 0 : 1);
