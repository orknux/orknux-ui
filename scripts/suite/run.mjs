/**
 * Runs every check in scripts/suite/suite.mjs and exits non-zero if any failed.
 *
 *   docker exec orknux-ui-dev-1 node scripts/suite/run.mjs
 *   docker exec orknux-ui-dev-1 node scripts/suite/run.mjs --only turn-check,bend-check
 *   docker exec orknux-ui-dev-1 node scripts/suite/run.mjs --needs workflow
 *   docker exec orknux-ui-dev-1 node scripts/suite/run.mjs --ci
 *   docker exec orknux-ui-dev-1 node scripts/suite/run.mjs --fail-fast
 *   docker exec orknux-ui-dev-1 node scripts/suite/run.mjs --in-order
 *   docker exec orknux-ui-dev-1 node scripts/suite/run.mjs --any-workspace
 *   docker exec orknux-ui-dev-1 node scripts/suite/run.mjs --jobs 4
 *   docker exec orknux-ui-dev-1 node scripts/suite/run.mjs --once
 *   docker exec orknux-ui-dev-1 node scripts/suite/run.mjs --shard 2/4
 *   docker exec orknux-ui-dev-1 node scripts/suite/run.mjs --prioritize-changed origin/main
 *   docker exec orknux-ui-dev-1 node scripts/suite/run.mjs --progress /tmp/progress.json --skip-passed --unseen-first
 *
 * Issue #112 is why the three planning flags are here: one process walking
 * every check costs up to two hours, a push pays it whether or not the push
 * could have touched the checks, and a cancelled run pays for what it had
 * already finished a second time. `--shard` cuts the list into lanes that CI
 * runs beside each other; `--prioritize-changed` (or `--changed-files`) puts
 * the checks the diff could have touched at the front; `--progress` writes
 * what finished after every single check, atomically, so a kill mid-run
 * leaves a book the rerun reads with `--skip-passed` / `--unseen-first`.
 * `--list` shows the exact planned lane and order under any of them.
 *
 * Against the shipped image rather than the dev server - the way CI runs it -
 * reach it as localhost and not as host.docker.internal: Chromium trusts the
 * first with a microphone and not the second, and the voice checks measure
 * whether one is offered at all. The container has no localhost:18099 of its
 * own, so forward one to the host first, in the background:
 *
 *   docker exec -d orknux-ui-dev-1 node scripts/suite/forward.mjs 18099
 *
 * then ORKNUX_UI_URL=http://localhost:18099, the same as CI's BASE.
 *
 * Each check is a process of its own rather than a function called in this one.
 * That is deliberate and it is what makes the timeout below mean anything: a
 * check that hangs waiting for a selector that will never appear is killed and
 * reported, and the ones after it still run. In one process the first hang ends
 * the suite and everything behind it is simply unknown.
 *
 * Output is collected rather than streamed, so a passing check prints one line
 * and a failing one prints one line and then everything it said. The whole
 * point of a suite is that a green run is short enough to read.
 *
 * The JUnit file at the end is for the same reason the server's suite writes
 * one: GitHub renders it, and "SOME FAILED" in a log twelve thousand lines down
 * is not a report.
 *
 * ---------------------------------------------------------------------------
 * The proxy stall, and why a timeout here is now worth believing
 *
 * Against the development server these checks speak to vite on 5173, which
 * proxies /graphql and /api to the server on 8080. That proxy used to stall: a
 * few requests in a thousand hung for thirty-five seconds, which from inside a
 * check reads as a `waitForSelector` that never resolves or a screen reported
 * as having drawn nothing - indistinguishable from a real defect, and the cause
 * of three false bug reports in a day. Issue #163 is the whole account of it.
 *
 * It was the connection, not the proxy. Vite opened a new one to the server for
 * every request it forwarded; from the container that crossing loses a SYN
 * every few hundred attempts, and the wait is then Linux's retry ladder -
 * 1s, 3s, 7s, 15s, 31s. `orknux-ui/vite.config.ts` now hands the proxy a
 * keep-alive agent, so it makes the crossing about once per hundred requests
 * instead of once per request. Same query, 1600 times each way at four in
 * flight, before and after:
 *
 *   through vite, before : median 20ms, p99 1291ms, max 35.7s, 2 unanswered
 *   through vite, after  : median  8ms, p99  169ms, max  0.9s, none over 2s
 *
 * So: a check that times out here is now much more likely to be telling the
 * truth. Run it again once to be sure - the machine can still be busy - but do
 * not write a timeout off as the proxy without looking, and if the long hangs
 * come back, measure the connection rather than the check.
 * ---------------------------------------------------------------------------
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TESTS, inCi } from './suite.mjs';
import {
  applyProgressOrdering,
  changedPathsFromGit,
  parseShard,
  partitionShard,
  prioritizeChanged,
  readProgress,
  writeProgressAtomic,
} from './plan.mjs';
import { readLastPassed, recordPasses, leftOutEntries, describeLeftOut } from './last-passed.mjs';
import { fixtureTrouble } from './fixture-check.mjs';
import { fixtureEnv } from './fixture.mjs';
import { workflowKeeper } from './workflow-keeper.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = resolve(HERE, '..');
const ROOT = resolve(SCRIPTS, '..');

/*
 * Long, and on purpose. These are end-to-end checks against a real server: one
 * of them waits two minutes for a model and several deliberately hold the API
 * back to watch a loading mark appear. The number exists to catch a hang, not
 * to enforce a budget - a check killed at four minutes has hung.
 */
const TIMEOUT = Number(process.env.ORKNUX_SUITE_TIMEOUT ?? 240_000);

/*
 * A check may ask for longer with `budget` in `suite.mjs`, and one does. The
 * number above catches a hang, which means it has to sit near what the slowest
 * healthy check takes - and a check that walks every address in the product is
 * not slow because it is stuck, it is slow because there are forty-seven of
 * them. Raising TIMEOUT for all of it would blind the other hundred-odd checks
 * to the hang it exists to catch, so the one that needs room says how much.
 */
function budgetFor(test) {
  return Number(test.budget ?? TIMEOUT);
}

const RESULTS = process.env.ORKNUX_SUITE_RESULTS ?? resolve(SCRIPTS, 'suite/results');

/**
 * What each check took last time, so the cheap ones can go first.
 *
 * Recorded rather than declared. A number written into `suite.mjs` is a number
 * that was true once and drifts silently afterwards, and the ordering it buys
 * is not worth a second thing to keep up to date; what a run already knows is
 * how long every check took, so it writes that down and the next run reads it.
 *
 * A check with no entry - a new one, or a first run - is treated as expensive
 * and goes last, which is the safe way round: an unknown check that turns out
 * to be cheap costs one run of bad ordering, and one assumed cheap would hold
 * up the first answer, which is the whole point of the ordering.
 */
const TIMINGS = resolve(RESULTS, 'timings.json');

/**
 * When each check last passed, read before the run and written after it.
 *
 * It is what the left-out report below has to be honest with: a check the run
 * did not choose - a `ci: false` one under `--ci`, one another `--only` did
 * not ask for - is not thereby a check that has never passed, and "never
 * recorded" printed for one that passed yesterday would be the report lying.
 */
const LAST_PASSED = resolve(RESULTS, 'last-passed.json');

/* ------------------------------------------------------------------ choosing */

const argv = process.argv.slice(2);
const flag = (name) => {
  const at = argv.indexOf(name);
  return at === -1 ? null : (argv[at + 1] ?? '');
};

let chosen = TESTS;
const ciOnly = argv.includes('--ci');
if (ciOnly) chosen = chosen.filter(inCi);

const only = flag('--only');
if (only !== null) {
  const wanted = new Set(only.split(',').map((name) => name.trim().replace(/\.mjs$/, '')));
  const unknown = [...wanted].filter((name) => !TESTS.some((test) => test.name === name));
  if (unknown.length > 0) {
    console.error(`No such check: ${unknown.join(', ')}`);
    console.error(`There is: ${TESTS.map((test) => test.name).join(', ')}`);
    process.exit(2);
  }
  chosen = chosen.filter((test) => wanted.has(test.name));
}

const needs = flag('--needs');
if (needs !== null) {
  const wanted = new Set(needs.split(',').map((name) => name.trim()));
  chosen = chosen.filter((test) => test.needs.some((need) => wanted.has(need)));
}

/* ------------------------------------------------------------------ ordering */

/**
 * Cheapest first, so a broken build says so in a minute rather than in forty.
 *
 * The checks used to run in declaration order, which is the order somebody
 * wrote them in and has nothing to do with what they cost - so a break a
 * nine-second check would have caught could surface half an hour in, behind a
 * two-minute one waiting on a model. Issue #308.
 *
 * Ties keep declaration order, which is what `sort` being stable gives, so a
 * fresh checkout with no timings runs exactly as it always did.
 *
 * `--in-order` puts it back for the run where the order itself matters: reading
 * a full log against the file, or reproducing a run somebody else described.
 */
let timings = {};
try {
  timings = JSON.parse(readFileSync(TIMINGS, 'utf8'));
} catch {
  // No file yet, which is a first run and not a problem.
}

/*
 * And when each check last passed, as the run found it - the report at the end
 * answers from this, so a check that fails today is still listed with the last
 * time it actually passed, and one the run never chose is not made out to have
 * never run at all. Same courtesy as `timings`: an absent file is a first run.
 */
const lastPassed = readLastPassed(LAST_PASSED);

const inOrder = argv.includes('--in-order');
if (!inOrder) {
  chosen = [...chosen].sort((one, two) => (timings[one.name] ?? Infinity) - (timings[two.name] ?? Infinity));
}

/* ------------------------------------------------------------------ planning */

/**
 * The three cuts, in the order they apply:
 *
 * 1. `--shard` decides *membership* - which checks this run owns at all -
 *    and is taken from the cheapest-first list, so every lane inherits the
 *    cheap-first order and starts answering fast questions first.
 * 2. `--skip-passed` / `--unseen-first` filter and reorder around what a
 *    previous run already finished.
 * 3. `--prioritize-changed` / `--changed-files` run LAST, moving checks
 *    touched by the diff ahead of everything else (including unrelated unseen
 *    checks) without re-sorting inside either bucket.
 *
 * `--list` sits below all three, on purpose: what it prints is the plan this
 * run will actually carry out, which is what an operator typing a shard into
 * a CI matrix needs to see and what issue #112's parallel lanes need to
 * agree on.
 */
const progressKey = flag('--progress-key') ?? process.env.GITHUB_SHA ?? '';

const selectedBeforePlan = chosen;

const shardSpec = flag('--shard');
if (shardSpec !== null) {
  const { index, total } = parseShard(shardSpec);
  chosen = partitionShard(chosen, timings, index, total);
}

/*
 * The book this run writes to, and reads back what a previous run of the
 * same key left. The default is next to the JUnit report, where the results
 * of a run already live; `--progress ''` switches it off for a run that must
 * not write one. A book under another key - another commit - is replaced
 * rather than extended: a pass of an older commit is not a pass of this one.
 */
const progressSpec = flag('--progress');
const progressFile =
  progressSpec === null
    ? resolve(RESULTS, 'progress.json')
    : progressSpec === ''
      ? null
      : resolve(progressSpec);

const optionalFlag = (name) => {
  const at = argv.indexOf(name);
  if (at === -1) return null;
  const next = argv[at + 1];
  return next === undefined || next.startsWith('-') ? '' : next;
};

let progressState = { key: progressKey, passed: [], failed: [], updatedAt: null };
let previousProgress = { key: '', passed: [], failed: [], updatedAt: null };
if (progressFile !== null) {
  previousProgress = readProgress(progressFile);
  if (progressKey !== '' && previousProgress.key === progressKey) progressState = previousProgress;
}

/*
 * The ordering flags take an optional path - a book to consult that this run
 * does not write to, which is how a lane reruns against the book a whole-suite
 * run kept. A bare `--skip-passed` / `--unseen-first` uses this run's own book
 * (and `--unseen-first` consults the previous book even when the commit key
 * changed, so a new push starts with checks the cancelled push never reached).
 */
const skipPassedSpec = optionalFlag('--skip-passed');
const unseenFirstSpec = optionalFlag('--unseen-first');
const beforeSkip = chosen.length;
const skipBook =
  skipPassedSpec !== null && skipPassedSpec !== ''
    ? readProgress(skipPassedSpec)
    : progressState;
const unseenBook =
  unseenFirstSpec !== null && unseenFirstSpec !== ''
    ? readProgress(unseenFirstSpec)
    : previousProgress;
if (skipPassedSpec !== null) {
  chosen = applyProgressOrdering(chosen, skipBook, {
    skipPassed: true,
    unseenFirst: false,
    progressKey,
  });
}
if (unseenFirstSpec !== null) {
  chosen = applyProgressOrdering(chosen, unseenBook, {
    skipPassed: false,
    unseenFirst: true,
    progressKey,
  });
}

const changedPaths = [];
const changedFilesPath = flag('--changed-files');
if (changedFilesPath !== null && changedFilesPath !== '') {
  try {
    changedPaths.push(
      ...readFileSync(changedFilesPath, 'utf8')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== ''),
    );
  } catch (unreadable) {
    console.error(`Could not read --changed-files ${changedFilesPath}: ${unreadable.message}`);
    process.exit(2);
  }
}
const baseRef = flag('--prioritize-changed');
if (baseRef !== null && baseRef !== '') {
  changedPaths.push(...changedPathsFromGit(baseRef, ROOT));
}
if (changedPaths.length > 0) chosen = prioritizeChanged(chosen, changedPaths);

if (argv.includes('--list')) {
  for (const test of chosen) {
    const held = inCi(test) ? '' : '[not in CI] ';
    console.log(`${test.name.padEnd(26)} ${test.needs.join(',').padEnd(12)} ${held}${test.what}`);
  }
  process.exit(0);
}

if (chosen.length === 0) {
  if (skipPassedSpec !== null && beforeSkip > 0) {
    console.log('All checks already passed for this key; nothing left to run.');
    process.exit(0);
  }
  console.error('Nothing to run.');
  process.exit(2);
}

/**
 * Stop at the first failure.
 *
 * For the question "is this build broken at all", which is most of the times
 * this is run by hand and none of the times it is run in CI - there the whole
 * list is the report, and stopping early would hide the other four things that
 * are also wrong.
 */
const failFast = argv.includes('--fail-fast');

/* ------------------------------------------------------------------- fixture */

/*
 * Asked before anything is spawned, because the answer decides whether running
 * at all means anything. A suite pointed at the wrong workspace does not fail -
 * it passes vacuously on empty pages - so being told in five seconds is worth
 * more than every check this could have started in the meantime.
 */
/**
 * How many checks run at once, and the isolation that makes that honest.
 *
 * One by default, which is what this has always done. Above one the checks
 * cannot share a workspace: two in the same one walk over each other's rows and
 * a list assertion sees the other's fixture, which is why issue #308 says
 * isolation first and concurrency second.
 *
 * The unit of isolation is the **worker** and not the check. A copy of the
 * fixture per check would be a hundred and thirty-one seeds to build; four
 * workers is four copies, and within a worker the checks run one at a time
 * exactly as they always have. Each worker is handed the ids of its own copy
 * through the environment - the same environment `fixture.mjs` prints - so no
 * check changes, because every check already takes its workspace from there.
 */
const jobs = Math.max(1, Number(flag('--jobs') ?? 1) || 1);

const trouble = argv.includes('--any-workspace') || jobs > 1 ? null : await fixtureTrouble();
if (trouble !== null) {
  console.error(trouble.join('\n'));
  console.error('If the checks you are running build their own fixture, --any-workspace says so.');
  process.exit(2);
}

/**
 * One copy of the fixture per worker, resolved before any of them start.
 *
 * The first worker takes the copy that is already there - no suffix, the one a
 * single-job run and every screenshot use - and the rest take `#2`, `#3`. Each
 * is looked up rather than built: seeding is the seed's job, and a runner that
 * quietly built four workspaces would be a runner quietly building four
 * workspaces on somebody's server.
 *
 * Refused with the command that fixes it, for the reason the check above is
 * refused at all: without this the second worker points at the first's
 * workspace, and the two would produce failures that are nothing of the sort.
 */
const shards = [];
if (jobs > 1) {
  for (let worker = 0; worker < jobs; worker += 1) {
    const shard = worker === 0 ? '' : String(worker + 1);
    try {
      shards.push(await fixtureEnv(shard));
    } catch (unbuilt) {
      console.error(`Worker ${worker + 1} has no fixture: ${unbuilt.message}`);
      console.error(`Build it:  ORKNUX_SUITE_SHARD=${shard} node scripts/seed-demo.mjs`);
      console.error('Or run with fewer --jobs.');
      process.exit(2);
    }
  }
  console.log(`${jobs} workers, on workspaces ${shards.map((held) => held.ORKNUX_WORKSPACE).join(', ')}`);
}

/* ------------------------------------------------------------------- running */

/** One check, as a child process, with its output kept and a timeout on it. */
function run(test, worker = 0) {
  return new Promise((done) => {
    const began = Date.now();
    /*
     * Its own process group, which is what makes the timeout below work. A
     * check is a node process that has launched a chromium, and killing only
     * the node leaves the browser running and holding the pipes open - so the
     * runner goes on waiting for output from a process it has already killed.
     * The group is killed instead, and the browser goes with it.
     */
    const child = spawn(process.execPath, [`scripts/${test.name}.mjs`], {
      cwd: ROOT,
      // The worker's own copy of the fixture, where there is more than one. A
      // single-job run hands over exactly what it was given, unchanged.
      env: shards.length === 0 ? process.env : { ...process.env, ...shards[worker] },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });

    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });

    // Killed rather than waited on. SIGKILL because a chromium that is not
    // answering will not answer a polite signal either.
    const limit = budgetFor(test);
    const alarm = setTimeout(() => {
      child.kill('SIGKILL');
      output += `\n--- killed after ${limit / 1000}s ---\n`;
    }, limit);

    child.on('error', (problem) => {
      clearTimeout(alarm);
      done({ test, code: 127, output: `${output}\n${problem.message}`, took: Date.now() - began });
    });

    child.on('exit', (code, signal) => {
      clearTimeout(alarm);
      if (signal !== null) output += `
--- ended by ${signal} ---
`;
      setTimeout(() => {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          // Already gone, which is the ordinary case.
        }
        done({ test, code: code ?? 1, output, took: Date.now() - began });
      }, 250);
    });
  });
}

console.log(`${chosen.length} checks against ${process.env.ORKNUX_UI_URL ?? 'http://localhost:5173'}\n`);

/**
 * One check finished, written down at once.
 *
 * After every single check rather than at the end of the run: the point of
 * the book is that a run cancelled an hour in keeps the hour it did. The
 * write is atomic (`writeProgressAtomic`), so a SIGTERM that lands in the
 * middle of it leaves the previous page whole - the worst case is one check
 * repeated, never a book that cannot be read.
 *
 * Kept in a `try` and swallowed: a book that cannot be written - a read-only
 * disk, a directory that went away - must not turn a green run red.
 */
function recordProgress(result) {
  if (progressFile === null) return;
  const page = result.code === 0 ? progressState.passed : progressState.failed;
  const other = result.code === 0 ? progressState.failed : progressState.passed;
  if (!page.includes(result.test.name)) page.push(result.test.name);
  const wasThere = other.indexOf(result.test.name);
  if (wasThere !== -1) other.splice(wasThere, 1);
  try {
    writeProgressAtomic(progressFile, { ...progressState, key: progressKey });
  } catch {
    // The run's answer does not depend on the book; the next check tries again.
  }
}

const done = [];
let stoppedAt = null;

const quoted = (output) =>
  output
    .split('\n')
    .map((line) => `      | ${line}`)
    .join('\n');

/**
 * One check's line, and everything it said when it failed.
 *
 * A second go (`result.first` is the first) is marked `[again]`, and a pass on
 * it still prints what the first go said: that output is the only record of
 * the race, and a green line that hid it would be the receipt this suite's
 * notes warn against.
 */
function report(result, worker) {
  const seconds = `${(result.took / 1000).toFixed(1)}s`;
  const verdict = result.code === 0 ? 'PASS' : 'FAIL';
  // The worker is named only where there is more than one, so a single-job run
  // prints exactly the line it always printed.
  const whose = result.first !== undefined ? '[again] ' : shards.length === 0 ? '' : `[${worker + 1}] `;
  console.log(`${verdict}  ${whose}${result.test.name.padEnd(26)} ${seconds.padStart(7)}  ${result.test.what}`);
  if (result.first !== undefined && result.code === 0) {
    console.log('      | passed on a second attempt, by itself. The first time it said:');
    console.log(quoted(result.first.output));
  } else if (result.code !== 0) {
    if (result.first !== undefined) console.log('      | failed twice, the second time by itself. It said:');
    console.log(quoted(result.output));
  }
}

/**
 * The checks, taken one at a time by whichever worker is free.
 *
 * A shared queue rather than a slice of the list each: the checks differ by
 * more than an order of magnitude in what they cost, so handing worker three a
 * fixed third of them means worker three finishing ten minutes after the rest.
 * Taking the next one when free is what makes four workers cost a quarter
 * rather than a third.
 *
 * The order is still cheapest-first, so the first answers are still the fast
 * ones - and `--fail-fast` still stops, though what it stops is *starting*
 * anything new: the checks already running are let finish, because killing a
 * browser mid-assertion produces output nobody can read and the answer to "is
 * this build broken" has already arrived.
 */
/*
 * Except the ones that cannot share the installation.
 *
 * Sharding gives each worker its own workspace, which is the whole of what a
 * check normally touches. Two do not stop there: `chat-off-check` switches chat
 * off for the *installation*, and `language-check` puts alice into Polish - and
 * every worker signs in as alice. Anything running beside either one is reading
 * a different product, and it fails for a reason that is nowhere in its own
 * output.
 *
 * That is what the last full run's three unexplained failures were:
 * `hint-hover`, `component-history` and `agent-retry` all pass alone and all
 * failed beside those two. So a check marked `alone` waits for the others to
 * finish, runs by itself, and lets them start again - which costs the length of
 * that one check and buys an answer that means something.
 */
let running = 0;
let holding = false;

/** Nothing else in flight, and nothing else starting, until this one is done. */
async function toItself(test, at) {
  holding = true;
  while (running > 0) await new Promise((wake) => setTimeout(wake, 100));
  running += 1;
  try {
    return await run(test, at);
  } finally {
    running -= 1;
    holding = false;
  }
}

let next = 0;
async function worker(at) {
  // The fixture workflow as this worker found it, put back after any check that saved over it.
  const keeper = await workflowKeeper(shards.length === 0 ? process.env : { ...process.env, ...shards[at] });
  for (;;) {
    if (stoppedAt !== null) return;
    while (holding && stoppedAt === null) await new Promise((wake) => setTimeout(wake, 100));
    if (stoppedAt !== null) return;
    const mine = next;
    next += 1;
    if (mine >= chosen.length) return;

    const test = chosen[mine];
    let result;
    if (test.alone === true && jobs > 1) {
      result = await toItself(test, at);
    } else {
      running += 1;
      try {
        result = await run(test, at);
      } finally {
        running -= 1;
      }
    }
    try {
      if (await keeper.restore()) result.output += '\n(the fixture workflow was put back as it was)\n';
    } catch (unkept) {
      result.output += `\nThe fixture workflow could not be put back: ${unkept.message}\n`;
    }
    done.push(result);
    recordProgress(result);
    report(result, at);
    if (result.code !== 0 && failFast) {
      stoppedAt = result.test.name;
      return;
    }
  }
}

await Promise.all(Array.from({ length: Math.min(jobs, chosen.length) }, (_unused, at) => worker(at)));

/* ------------------------------------------------------------- a second go */

/**
 * A check that failed is run once more, by itself, after everything else.
 *
 * The header says what a person does with a failure here: run it again once
 * to be sure, because the machine can still be busy. On a CI runner it always
 * is - the server, two browsers and this process on four cores - and four
 * runs of the whole suite came back red on two or three checks each, a
 * different handful every time, none of which failed twice. At that rate the
 * suite is a coin: five hundred and seventy-eight checks that each fail one
 * run in three hundred come back all green about one run in seven, however
 * sound each of them is.
 *
 * So the runner does what the person would have done, and says so. The check
 * runs again with nothing beside it, and a pass on that go is reported as
 * exactly that: `[again]` in its line, the first go's output under it, its
 * name in the summary, and a <flakyFailure> in the JUnit file holding what
 * the first go said - the element surefire writes for the same thing. What
 * it is not is a pass like the others. A check that needed a second go has a
 * race in it, and the list at the end is the list of what to look at next;
 * it is kept short by being printed, not by being hidden.
 *
 * Only when a few failed. Past MOST_SECOND_GOES the build is broken rather
 * than the machine busy, and running the breakage twice costs more than it
 * tells. Not under `--fail-fast`, whose whole point is the first answer. And
 * `--once` switches it off, for somebody measuring how often a check fails -
 * which is what a check on that list needs next.
 */
const MOST_SECOND_GOES = 8;
const once = argv.includes('--once');
/** The checks that passed only on their second go. */
const secondGoes = [];

const firstFailed = done.filter((result) => result.code !== 0);
const secondGoesDue = !once && stoppedAt === null && firstFailed.length > 0 && firstFailed.length <= MOST_SECOND_GOES;
if (secondGoesDue) {
  console.log(`\n${firstFailed.length} failed. Each runs once more, by itself, in case the machine was busy.\n`);
  // The first worker's copy of the fixture, and a keeper of its own for the
  // workflow, since the workers' keepers went with them.
  const keeper = await workflowKeeper(shards.length === 0 ? process.env : { ...process.env, ...shards[0] });
  for (const first of firstFailed) {
    const again = await run(first.test, 0);
    try {
      if (await keeper.restore()) again.output += '\n(the fixture workflow was put back as it was)\n';
    } catch (unkept) {
      again.output += `\nThe fixture workflow could not be put back: ${unkept.message}\n`;
    }
    again.first = first;
    done[done.indexOf(first)] = again;
    recordProgress(again);
    if (again.code === 0) secondGoes.push(again);
    report(again, 0);
  }
}

/* ---------------------------------------------------------------- the report */

const failed = done.filter((result) => result.code !== 0);

/*
 * XML 1.0 cannot carry most control characters at all - not even escaped - and
 * playwright's error output is full of the escape that starts a colour code. A
 * report that fails to parse is a report nobody sees, so they are dropped here
 * rather than passed through.
 */
const escape = (text) =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const seconds = (ms) => (ms / 1000).toFixed(3);

const xml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  `<testsuite name="orknux-ui" tests="${done.length}" failures="${failed.length}" time="${seconds(
    done.reduce((sum, result) => sum + result.took, 0),
  )}">`,
  ...done.map((result) => {
    const open = `  <testcase classname="orknux-ui.suite" name="${escape(result.test.name)}" time="${seconds(result.took)}">`;
    if (result.code === 0 && result.first === undefined) return `${open}</testcase>`;
    // A pass on the second go is a <flakyFailure>, as surefire writes one: the
    // case passed, and here is what the first go said.
    if (result.code === 0) {
      return [
        open,
        `    <flakyFailure message="passed on a second attempt: ${escape(result.test.what)}">${escape(result.first.output)}</flakyFailure>`,
        '  </testcase>',
      ].join('\n');
    }
    const said =
      result.first === undefined
        ? result.output
        : `--- first attempt ---\n${result.first.output}\n--- second attempt, by itself ---\n${result.output}`;
    return [open, `    <failure message="${escape(result.test.what)}">${escape(said)}</failure>`, '  </testcase>'].join('\n');
  }),
  '</testsuite>',
  '',
].join('\n');

mkdirSync(RESULTS, { recursive: true });
writeFileSync(resolve(RESULTS, 'junit.xml'), xml);

/*
 * What this run cost, for the next one to order by.
 *
 * Merged into what was already there rather than replacing it, because a run
 * with `--only` or `--ci` knows about a handful of checks, and knowing nothing
 * about the rest is not the same as their being fast. A killed check is written
 * down too, at the timeout it was killed at: it is the most expensive thing
 * here and it going last is right.
 */
writeFileSync(
  resolve(RESULTS, 'timings.json'),
  `${JSON.stringify(
    { ...timings, ...Object.fromEntries(done.map((result) => [result.test.name, result.took])) },
    null,
    1,
  )}\n`,
);

console.log(`\n${done.length - failed.length} of ${done.length} passed.`);
if (secondGoes.length > 0) {
  console.log(
    `${secondGoes.length} of those only on a second attempt, which is a race to look at: ${secondGoes.map((result) => result.test.name).join(', ')}`,
  );
}
if (!once && stoppedAt === null && firstFailed.length > MOST_SECOND_GOES) {
  console.log(`${firstFailed.length} failed, which is more than a busy machine explains, so none was run again.`);
}
const skipped = chosen.length - done.length;
if (skipped > 0) {
  console.log(`Stopped at ${stoppedAt}: ${skipped} not run. Drop --fail-fast for the whole list.`);
}
if (failed.length > 0) console.log(`Failed: ${failed.map((result) => result.test.name).join(', ')}`);

/*
 * What this run did not look at.
 *
 * The checks in `suite.mjs` that no flag chose: a `ci: false` one left behind
 * by `--ci`, the many an `--only` did not name. They are not failures and they
 * are not run, but a green line is only worth what it covers - so the run says
 * plainly what it did not cover, with the reason it did not (the runner's own
 * flags are the only witness to that) and when each one last passed, which is
 * what turns "not chosen today" from a worry into a fact. A check with no
 * entry says so rather than pretending to an age.
 */
if (selectedBeforePlan.length < TESTS.length) {
  const leftOut = leftOutEntries(TESTS, selectedBeforePlan.map((test) => test.name), lastPassed, (test) =>
    ciOnly && !inCi(test) ? 'not in CI (ci: false)' : "not asked for by this run's flags",
  );
  if (leftOut.length > 0) {
    console.log(`\n${describeLeftOut(leftOut).join('\n')}`);
  }
}

/*
 * When what passed, passed. Only the passing names go in, and they are merged
 * into what was already there: a failing check keeps the date of the last time
 * it actually passed, and a run that knew about a handful of checks says
 * nothing about the rest. `--list` exits long before here, so it writes nothing.
 */
const passedNames = done.filter((result) => result.code === 0).map((result) => result.test.name);
if (passedNames.length > 0) recordPasses(LAST_PASSED, passedNames);

console.log(`Report: ${resolve(RESULTS, 'junit.xml')}`);

process.exit(failed.length > 0 ? 1 : 0);
