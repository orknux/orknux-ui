/**
 * The pinned row keeps room for "Pinned +N" however long the attribution beside it is.
 *
 * In the desktop app the attribution names two versions ("Client 1.7.1 · Web UI 1.7.1"),
 * and that longer line squeezed the pinned row to no width at all: "Pinned" and "+2" were
 * still drawn, on top of the version and the copyright (alice, rc.11, Admin -> Workspaces).
 *
 * The desktop app is stood in for by its bridge, which is only asked for its version here.
 *
 * Isolation & cleanup (issue #110):
 * - Runs against a dedicated test user (`zz-footer-pins-check`) so the signed-in account's
 *   own pins are never touched or put at risk of hitting the 30-pin cap if a real concurrent
 *   pin arrives while the check is running.
 * - Uses per-run unique pin addresses so parallel runs cannot collide on duplicate addresses.
 * - Unpins only the pin IDs this run created, removing each ID from tracking only after its
 *   unpin mutation succeeds, and surfaces any cleanup failure rather than swallowing it.
 */
import crypto from 'node:crypto';
import { BASE, open, record, finish, shot } from './suite/harness.mjs';

const runId = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
const TESTER = `zz-footer-pins-${runId}`;
const TESTER_PASSWORD = `ZzPins-${crypto.randomUUID()}`;

const { browser, graphql } = await open({ viewport: { width: 1411, height: 900 } });

// Snapshot the signed-in admin account's pins: this check must never modify them.
const adminBefore = (await graphql('{ pagePins { id address title } }')).pagePins;
/** The ids of the pins this run created, removed from the set only after unpinPage succeeds. */
const mine = new Set();
/** A synthetic concurrent pin made during the run: cleanup must leave it alone, then remove it. */
let concurrent = null;
let testerId = null;
let testerCtx = null;

/** Every drawn box in the pinned row and in the attribution, and whether any of them cross. */
const measure = (targetPage) =>
  targetPage.evaluate(() => {
    const footer = document.querySelector('[data-shell-footer]');
    const pins = footer?.querySelector('[data-testid="footer-pins"]');
    const words = footer?.querySelector('p');
    if (!pins || !words) return null;
    const drawn = (root, skip) =>
      [...root.children]
        .filter((one) => !(skip && skip(one)))
        .map((one) => one.getBoundingClientRect())
        .filter((box) => box.width > 0 && box.height > 0);
    // The ruler is out of sight on purpose, and a menu is not open here.
    const own = drawn(pins, (one) => one.getAttribute('aria-hidden') === 'true' || one.getAttribute('role') === 'menu');
    const theirs = drawn(words);
    const crossing = own.some((a) => theirs.some((b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5));
    return {
      versions: footer.querySelector('[data-testid="footer-versions"]')?.textContent ?? null,
      label: pins.querySelector('[data-testid="footer-pins-label"]')?.textContent ?? null,
      more: pins.querySelector('[data-testid="footer-pins-more"]')?.textContent ?? null,
      chips: pins.querySelectorAll(':scope > [data-testid="footer-pin"]').length,
      crossing,
      pinsRight: Math.round(Math.max(0, ...own.map((box) => box.right))),
      wordsLeft: Math.round(Math.min(...theirs.map((box) => box.left))),
    };
  });

const origin = new URL(BASE).origin;
let testerGraphql = null;
const pinOne = async (address, title) => {
  const made = await testerGraphql('mutation ($a: String!, $t: String!) { pinPage(address: $a, title: $t) { id address } }', { a: address, t: title });
  return made.pinPage.find((one) => one.address === address)?.id ?? null;
};
const unpinOne = (id) => testerGraphql('mutation ($id: ID!) { unpinPage(id: $id) { id } }', { id });

try {
  // Create a fresh per-run dedicated test user with the ADMIN role so /admin/workspaces loads
  // without touching the primary account's pins or colliding with any pre-existing user / parallel run.
  const roles = (await graphql('{ roles { id name builtin } }')).roles;
  const adminRole = roles.find((one) => one.builtin && /admin/i.test(one.name)) ?? roles.find((one) => one.builtin) ?? roles.find((one) => /admin/i.test(one.name));
  if (!adminRole) throw new Error(`Admin role not found in ${JSON.stringify(roles)}`);

  const existing = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: TESTER })).users.find((one) => one.username === TESTER);
  if (existing) throw new Error(`Refusing to overwrite pre-existing user ${TESTER}`);
  testerId = (
    await graphql('mutation ($i: UserInput!) { createUser(input: $i) { id } }', {
      i: { username: TESTER, displayName: `Footer Pins Check ${runId}`, roleIds: [adminRole.id] },
    })
  ).createUser.id;
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: testerId, p: TESTER_PASSWORD });

  testerCtx = await browser.newContext({ viewport: { width: 1411, height: 900 } });
  const signedIn = await testerCtx.request.post(`${BASE}/api/session`, { data: { username: TESTER, password: TESTER_PASSWORD } });
  if (!signedIn.ok()) throw new Error(`Dedicated test user sign-in failed (${signedIn.status()})`);

  testerGraphql = async (query, variables = {}) => {
    const res = await testerCtx.request.post(`${BASE}/graphql`, {
      headers: { Origin: origin },
      data: { query, variables },
    });
    const body = await res.json();
    if (!res.ok() || body.errors?.length) {
      throw new Error(`GraphQL failed (${res.status()}): ${JSON.stringify(body.errors ?? body)}`);
    }
    return body.data;
  };

  const testerPage = await testerCtx.newPage();
  await testerPage.addInitScript(() => {
    window.orknuxDesktop = { appVersion: () => '1.7.1-rc.11', tabShortcuts: () => undefined, recordingKeys: () => undefined };
  });

  for (let n = 1; n <= 4; n += 1) {
    const address = `/admin/workspaces?room-check=${runId}-${n}`;
    const id = await pinOne(address, `Room check pinned page ${n}`);
    if (id) mine.add(id);
  }
  for (const width of [1411, 1280, 1100, 1600]) {
    await testerPage.setViewportSize({ width, height: 900 });
    await testerPage.goto(`${BASE}/admin/workspaces`, { waitUntil: 'domcontentloaded' });
    await testerPage.locator('[data-testid="footer-pins-label"]').waitFor({ timeout: 25_000 }).catch(() => undefined);
    await testerPage.waitForTimeout(800);
    const seen = await measure(testerPage);
    await testerPage.screenshot({ path: shot(`footer-pins-room-${width}.png`) });
    record(seen !== null && seen.versions !== null, `at ${width} px the footer names both versions, as the desktop app does (${seen?.versions})`);
    record(seen !== null && seen.label === 'Pinned' && (seen.more !== null || seen.chips === 4), `at ${width} px the row still says "Pinned" and holds the rest in "+N" (${JSON.stringify(seen)})`);
    record(seen !== null && !seen.crossing && seen.pinsRight <= seen.wordsLeft, `at ${width} px nothing in the pinned row is drawn over the attribution (${seen?.pinsRight} <= ${seen?.wordsLeft})`);
  }

  /* ---- a pin that arrives during the run, for the cleanup below to leave alone (issue #110) ---- */
  const concurrentAddress = `/admin/workspaces?room-check-concurrent=${runId}`;
  concurrent = await pinOne(concurrentAddress, 'Room check concurrent pin');
  record(mine.size === 4 && concurrent !== null && !mine.has(concurrent), `a pin made during the run is on the account and is not one of this check's (${mine.size} made, concurrent ${concurrent})`);

  // Unpin only this run's own pins, removing each id from tracking only AFTER unpinPage succeeds.
  for (const id of [...mine]) {
    await unpinOne(id);
    mine.delete(id);
  }
  const stillThere = concurrent !== null && (await testerGraphql('{ pagePins { id } }')).pagePins.some((pin) => pin.id === concurrent);
  record(stillThere, `the check's cleanup left the concurrent pin on the account (${concurrent ?? 'never made'})`);

  if (concurrent !== null) {
    await unpinOne(concurrent);
    concurrent = null;
  }

  // Verify every original pin on the primary account remains intact (while allowing legitimate
  // concurrent pins to be added) and none of this run's pins leaked onto the primary account.
  const adminAfter = (await graphql('{ pagePins { id address title } }')).pagePins;
  const allKept = adminBefore.every((before) => adminAfter.some((after) => after.id === before.id && after.address === before.address && after.title === before.title));
  const noLeaked = !adminAfter.some((pin) => pin.address.includes(`room-check=${runId}`) || pin.address.includes(`room-check-concurrent=${runId}`));
  record(
    allKept && noLeaked,
    `the primary account's original pins are all intact with no leaked check pins (${adminBefore.length} before, ${adminAfter.length} after)`,
  );
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  const cleanupErrors = [];
  if (testerGraphql !== null) {
    for (const id of [...mine]) {
      try {
        await unpinOne(id);
        mine.delete(id);
      } catch (err) {
        cleanupErrors.push(`unpin ${id}: ${err?.message ?? err}`);
      }
    }
    if (concurrent !== null) {
      try {
        await unpinOne(concurrent);
        concurrent = null;
      } catch (err) {
        cleanupErrors.push(`unpin concurrent ${concurrent}: ${err?.message ?? err}`);
      }
    }
  }
  if (testerId !== null) {
    try {
      await graphql('mutation ($id: ID!, $i: UserInput!) { updateUser(id: $id, input: $i) { id } }', {
        id: testerId,
        i: { displayName: 'Footer Pins Check', roleIds: [] },
      });
      await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', {
        id: testerId,
        p: `zz-${crypto.randomUUID()}`,
      });
    } catch (err) {
      cleanupErrors.push(`reset tester user: ${err?.message ?? err}`);
    }
  }
  await testerCtx?.close().catch((err) => cleanupErrors.push(`close context: ${err?.message ?? err}`));
  if (cleanupErrors.length > 0) {
    record(false, `cleanup failed: ${cleanupErrors.join('; ')}`);
  }
  await finish(browser);
}
