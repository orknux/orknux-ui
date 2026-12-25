/**
 * Pure planning helpers for the suite runner: deterministic sharding,
 * changed-files-first ordering, and crash-safe progress bookkeeping.
 *
 * Everything here is plain Node - no dependency, no server, no browser - and
 * every function takes what it needs as an argument, so
 * `scripts/suite-plan-check.mjs` can exercise all of it in one process.
 *
 * The shape of the runner's problem, issue #112: a push waits up to two hours
 * for one process to walk eight hundred checks. Sharding cuts the list into
 * lanes that can run beside each other; changed-first puts the checks most
 * likely to fail at the front of each lane; progress keeps what a cancelled
 * run already finished so the rerun does not pay for it twice.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

/* ------------------------------------------------------------------- shards */

/**
 * `2/4` into `{ index: 2, total: 4 }`, and a refusal of anything else.
 *
 * One-indexed, because `--shard 1/4` reads as "lane one of four" to the person
 * typing it and to every CI matrix that writes `matrix.shard + 1`. The error
 * says what was wanted and what arrived, because a matrix variable that comes
 * out empty should say so in one line rather than in a stack trace.
 */
export function parseShard(spec) {
  const text = String(spec ?? '').trim();
  const match = /^(\d+)\/(\d+)$/.exec(text);
  if (match === null) {
    throw new Error(
      `a shard is <index>/<total>, one-indexed, for example 2/4 - got ${JSON.stringify(spec)}`,
    );
  }
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (total < 1) {
    throw new Error(`a shard's total must be at least 1 - got ${JSON.stringify(spec)}`);
  }
  if (index < 1 || index > total) {
    throw new Error(
      `a shard's index must be between 1 and its total (${total}) - got ${JSON.stringify(spec)}`,
    );
  }
  return { index, total };
}

/**
 * The checks of one lane, cut so the lanes together cost about the same as
 * the whole list divided by the number of lanes.
 *
 * Greedy longest-processing-time-first: the checks are taken longest first
 * and each is handed to the lane that is currently the lightest. That is the
 * one greedy pass with a bound on how badly it can lose to the perfect cut,
 * and it is why a lane never sits idle behind one lane holding three of the
 * four slowest checks.
 *
 * A check with no timing on record is treated as costing nothing for the cut,
 * which spreads unknowns round-robin rather than piling them onto one lane; a
 * first run with no timings at all is therefore balanced by count.
 *
 * Deterministic, and it has to be: every lane is a separate process, probably
 * on a separate machine, and the four cuts must agree with each other or the
 * lanes will not cover the suite between them. Ties are broken by position in
 * `tests`, so the same list and the same timings always cut the same way.
 *
 * What comes back is lane `index`'s checks in the relative order they had in
 * `tests` - membership is the LPT cut's business, order stays the caller's.
 */
export function partitionShard(tests, timings, index, total) {
  const list = Array.isArray(tests) ? tests : [];
  const lanes = Array.from({ length: total }, () => ({ cost: 0, items: [] }));
  const measured = [];
  for (const test of list) {
    const raw = Number(timings?.[test.name] ?? 0);
    if (Number.isFinite(raw) && raw > 0) measured.push(raw);
  }
  measured.sort((a, b) => a - b);
  const fallbackCost =
    measured.length > 0
      ? measured[Math.floor(measured.length / 2)]
      : 1;
  const timed = list.map((test, at) => {
    const raw = Number(timings?.[test.name] ?? 0);
    return {
      test,
      at,
      cost: Number.isFinite(raw) && raw > 0 ? raw : fallbackCost,
    };
  });
  const order = [...timed].sort((one, two) => two.cost - one.cost || one.at - two.at);
  for (const item of order) {
    let least = 0;
    for (let lane = 1; lane < total; lane += 1) {
      const here = lanes[lane];
      const best = lanes[least];
      if (here.cost < best.cost || (here.cost === best.cost && here.items.length < best.items.length)) {
        least = lane;
      }
    }
    lanes[least].items.push(item);
    lanes[least].cost += item.cost;
  }
  return lanes[index - 1].items.sort((one, two) => one.at - two.at).map((item) => item.test);
}

/* ----------------------------------------------------------------- changed */

/**
 * The words that say nothing about what a file is about. `src/pages/user/
 * User.tsx` is about `user`, not about `src`, `pages` or `tsx`; and `check`
 * is in every check's name, so letting it match would prioritise everything
 * and prioritising everything is prioritising nothing.
 */
const GENERIC = new Set([
  'src',
  'index',
  'test',
  'tests',
  'spec',
  'page',
  'pages',
  'component',
  'components',
  'view',
  'views',
  'util',
  'utils',
  'scripts',
  'suite',
  'check',
  'checks',
  'module',
  'assets',
  'styles',
  'lib',
  'mjs',
  'js',
  'ts',
  'tsx',
  'jsx',
  'css',
  'scss',
  'md',
  'json',
  'yml',
  'yaml',
]);

const words = (text) =>
  String(text)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '' && !GENERIC.has(word));

/**
 * The lower-case tokens of what changed, taken from the parts of a path that
 * name a thing: `src/pages/omega/Omega.tsx` contributes `omega`. Only `src/`,
 * `scripts/` and `app/` files contribute - a changed README says nothing
 * about which checks to run first.
 */
function changedTokens(changedPaths) {
  const tokens = new Set();
  for (const raw of changedPaths ?? []) {
    const parts = String(raw).replaceAll('\\', '/').split('/');
    if (parts[0] === 'orknux-ui') parts.shift();
    const top = parts[0];
    if (top !== 'src' && top !== 'scripts' && top !== 'app') continue;
    for (const part of parts.slice(1)) {
      const withoutSuffix = part.replace(/\.[a-z0-9]+$/, '');
      for (const word of words(withoutSuffix)) tokens.add(word);
    }
  }
  return tokens;
}

/**
 * The paths `git diff` named, whole and unquoted.
 *
 * `-z` is what makes a filename with a space, a quote or a letter outside
 * ASCII arrive exactly as git saw it rather than inside C quoting; splitting
 * on NUL is then the whole of the parsing. Anything that goes wrong - a ref
 * that does not exist, a directory that is not a repository, no git at all -
 * comes back as no paths: an ordering hint must never be the thing that
 * breaks a run.
 */
export function changedPathsFromGit(baseRef, cwd = process.cwd()) {
  if (typeof baseRef !== 'string' || baseRef.trim() === '') return [];
  try {
    const said = execFileSync('git', ['diff', '--name-only', '-z', `${baseRef.trim()}...HEAD`], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      // Git's own complaint about a ref it does not know is not this run's
      // news: the fallback below is the answer, and a fatal line in the
      // middle of a suite's output reads as the suite having failed.
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return said.split('\0').filter((path) => path !== '');
  } catch {
    return [];
  }
}

/**
 * The checks that touch what changed, ahead of the rest.
 *
 * Two ways to match, both deliberately coarse:
 *
 * - direct: the check's own file is in the diff;
 * - by token: a word from a changed `src/` / `scripts/` / `app/` path appears
 *   in the check's name or in what it needs - `src/pages/omega/Omega.tsx`
 *   puts `omega-check` first, and so does a change to something a `workflow`
 *   check exercises.
 *
 * Both buckets keep the order they came in: this moves checks ahead, it does
 * not re-sort them, so whatever ordering the caller had already paid for
 * survives within each bucket.
 */
export function prioritizeChanged(tests, changedPaths) {
  const list = Array.isArray(tests) ? tests : [];
  const paths = (changedPaths ?? []).map(String);
  if (paths.length === 0) return [...list];
  const direct = new Set(paths);
  const tokens = changedTokens(paths);
  const matched = [];
  const rest = [];
  for (const test of list) {
    const script = `scripts/${test.name}.mjs`;
    const nameWords = words(test.name);
    const needWords = (test.needs ?? []).flatMap((need) => words(need));
    const hits =
      direct.has(script) ||
      direct.has(`orknux-ui/${script}`) ||
      nameWords.some((word) => tokens.has(word)) ||
      needWords.some((word) => tokens.has(word));
    (hits ? matched : rest).push(test);
  }
  return [...matched, ...rest];
}

/* ---------------------------------------------------------------- progress */

/**
 * The empty book, for a file that is not there yet or is not a progress file.
 *
 * A progress file is a convenience, so a corrupt one is thrown away rather
 * than reported: the worst case is a rerun repeating work, never a run that
 * will not start.
 */
const emptyProgress = () => ({ key: '', passed: [], failed: [], updatedAt: null });

/**
 * A progress file: which run it belongs to, what passed, what failed.
 *
 * Anything short of the shape above reads as no book at all - never an
 * exception, because this is called on a file a killed process may have been
 * writing a moment ago.
 */
export function readProgress(filePath) {
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    if (parsed === null || typeof parsed !== 'object') return emptyProgress();
    const list = (value) =>
      Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
    return {
      key: typeof parsed.key === 'string' ? parsed.key : '',
      passed: list(parsed.passed),
      failed: list(parsed.failed),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch {
    return emptyProgress();
  }
}

/**
 * A progress file written so that a kill in the middle of writing it cannot
 * leave half of one.
 *
 * The page goes to a temporary file in the same directory - same directory
 * because `rename` is only atomic within one filesystem - and is renamed over
 * the real one. A SIGTERM between the two leaves the old file intact and one
 * stray `.tmp`, and the next run overwrites the stray with its own.
 */
export function writeProgressAtomic(filePath, state) {
  const directory = dirname(filePath);
  mkdirSync(directory, { recursive: true });
  const page = `${JSON.stringify({ ...state, updatedAt: new Date().toISOString() }, null, 1)}\n`;
  const scratch = join(directory, `.${basename(filePath)}.${process.pid}.tmp`);
  writeFileSync(scratch, page);
  renameSync(scratch, filePath);
}

/**
 * The checks of this run, reordered around what a previous run finished.
 *
 * - `skipPassed` drops what already passed - but only when `progressKey` is
 *   the key the book was written under, because a pass under another commit
 *   is not a pass of this one;
 * - `unseenFirst` puts what has not passed ahead of what has, so a rerun
 *   answers the open question before re-walking the closed ones.
 *
 * Whatever the caller's order was within each bucket stays.
 */
export function applyProgressOrdering(tests, progress, options = {}) {
  const { unseenFirst = false, skipPassed = false, progressKey = '' } = options;
  const passed = new Set(progress?.passed ?? []);
  let out = Array.isArray(tests) ? [...tests] : [];
  if (skipPassed && progressKey !== '' && progressKey === (progress?.key ?? '')) {
    out = out.filter((test) => !passed.has(test.name));
  }
  if (unseenFirst) {
    const unseen = [];
    const seen = [];
    for (const test of out) (passed.has(test.name) ? seen : unseen).push(test);
    out = [...unseen, ...seen];
  }
  return out;
}
