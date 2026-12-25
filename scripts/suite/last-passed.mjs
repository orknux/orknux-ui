/**
 * When each check last passed, and what a run left out.
 *
 * Two jobs, both for `run.mjs`:
 *
 * - `recordPasses` keeps `last-passed.json` beside `timings.json`: one ISO
 *   timestamp per check that passed a run. It is merged into what was already
 *   there, because a run with `--only` or `--ci` knows about a handful of
 *   checks, and knowing nothing about the rest is not the same as their having
 *   never passed - the same reason `timings.json` is merged rather than
 *   replaced. A check that failed writes nothing: its last pass is the last
 *   time it actually passed, however long ago that now is.
 *
 * - `leftOutEntries` names the checks in `suite.mjs` that a run did not
 *   choose - a `ci: false` one under `--ci`, one another `--only` did not ask
 *   for - so the end of the run can say what was not looked at and when each
 *   of those last was. A green run that quietly covered half the suite is the
 *   green run that misleads, and the remedy is the same one the JUnit file
 *   came from: print it, in a form a person reads at a glance.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** What `last-passed.json` holds now; `{}` where there is none yet, which is a first run and not a problem. */
export function readLastPassed(path) {
  try {
    const held = JSON.parse(readFileSync(path, 'utf8'));
    return held !== null && typeof held === 'object' && !Array.isArray(held) ? held : {};
  } catch {
    return {};
  }
}

/** The merge itself, kept apart from the file so a test can hold it to the clock. */
export function mergePasses(held, names, when) {
  return { ...held, ...Object.fromEntries(names.map((name) => [name, when])) };
}

/**
 * Writes down that these checks passed at `when`, keeping every entry already there.
 * Failing checks are simply not in `names`, so nothing of theirs is touched.
 */
export function recordPasses(path, names, when = new Date().toISOString()) {
  const merged = mergePasses(readLastPassed(path), names, when);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(merged, null, 1)}\n`);
  return merged;
}

/**
 * The checks in `tests` that this run did not choose, each with why (said by
 * `why`, which the runner writes - only it knows its flags) and when it last
 * passed, or `null` for never recorded.
 */
export function leftOutEntries(tests, chosenNames, lastPassed, why) {
  const chosen = new Set(chosenNames);
  return tests
    .filter((test) => !chosen.has(test.name))
    .map((test) => ({ name: test.name, why: why(test), lastPassed: lastPassed[test.name] ?? null }));
}

/** The report's lines, without the trailing blank - `run.mjs` prints them as they are. */
export function describeLeftOut(entries) {
  const width = Math.max(...entries.map((one) => one.name.length), 0);
  return [
    `Left out of this run (${entries.length} of the suite's checks not chosen):`,
    ...entries.map(
      (one) =>
        `  ${one.name.padEnd(width)}  ${one.why}  last passed ${one.lastPassed ?? 'never recorded'}`,
    ),
  ];
}
