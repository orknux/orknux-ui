/**
 * The pinned row keeps room for "Pinned +N" however long the attribution beside it is.
 *
 * In the desktop app the attribution names two versions ("Client 1.7.1 · Web UI 1.7.1"),
 * and that longer line squeezed the pinned row to no width at all: "Pinned" and "+2" were
 * still drawn, on top of the version and the copyright (alice, rc.11, Admin -> Workspaces).
 *
 * The desktop app is stood in for by its bridge, which is only asked for its version here.
 * The account's pins are taken off first and put back at the end, in their order.
 *
 * Cleanup (issue #110) unpins only the pins this run created: the list was read once at the
 * top and the finally unpinned every current pin, so a pin somebody else added while the
 * check ran — a person using the product, or another worker's check — was erased. Each pin
 * made here has its id kept, and only those ids go; the pre-existing ones go back as pins,
 * and a concurrent one is left exactly where it was.
 */
import { BASE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1411, height: 900 } });
await page.addInitScript(() => {
  window.orknuxDesktop = { appVersion: () => '1.7.1-rc.11', tabShortcuts: () => undefined, recordingKeys: () => undefined };
});

// Read first, and not guessed: a failed read taken for "no pins" would have the cleanup unpin them all and put none back.
const kept = (await graphql('{ pagePins { id address title } }')).pagePins;

const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
/** The ids of the pins this run created, and only these are unpinned at the end. */
const mine = [];
/** A pin made during the run by "somebody else": the cleanup must leave it where it is. */
let concurrent = null;
/** Temporary pins created by the 30-pin full-capacity regression (tracked so finally always removes them). */
const capTracked = new Set();

const pinOne = async (address, title) => {
  const made = await graphql('mutation ($a: String!, $t: String!) { pinPage(address: $a, title: $t) { id address } }', { a: address, t: title });
  return made.pinPage.find((one) => one.address === address)?.id ?? null;
};
const unpinOne = (id) => graphql('mutation ($id: ID!) { unpinPage(id: $id) { id } }', { id });

/** Every drawn box in the pinned row and in the attribution, and whether any of them cross. */
const measure = () =>
  page.evaluate(() => {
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
    const mine = drawn(pins, (one) => one.getAttribute('aria-hidden') === 'true' || one.getAttribute('role') === 'menu');
    const theirs = drawn(words);
    const crossing = mine.some((a) => theirs.some((b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5));
    return {
      versions: footer.querySelector('[data-testid="footer-versions"]')?.textContent ?? null,
      label: pins.querySelector('[data-testid="footer-pins-label"]')?.textContent ?? null,
      more: pins.querySelector('[data-testid="footer-pins-more"]')?.textContent ?? null,
      chips: pins.querySelectorAll(':scope > [data-testid="footer-pin"]').length,
      crossing,
      pinsRight: Math.round(Math.max(0, ...mine.map((box) => box.right))),
      wordsLeft: Math.round(Math.min(...theirs.map((box) => box.left))),
    };
  });

try {
  for (const pin of kept) await unpinOne(pin.id);
  for (let n = 1; n <= 4; n += 1) {
    const address = `/admin/workspaces?room-check=${runId}-${n}`;
    const id = await pinOne(address, `Room check pinned page ${n}`);
    if (id) mine.push(id);
  }
  for (const width of [1411, 1280, 1100, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${BASE}/admin/workspaces`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="footer-pins-label"]').waitFor({ timeout: 25_000 }).catch(() => undefined);
    await page.waitForTimeout(800);
    const seen = await measure();
    await page.screenshot({ path: shot(`footer-pins-room-${width}.png`) });
    record(seen !== null && seen.versions !== null, `at ${width} px the footer names both versions, as the desktop app does (${seen?.versions})`);
    record(seen !== null && seen.label === 'Pinned' && (seen.more !== null || seen.chips === 4), `at ${width} px the row still says "Pinned" and holds the rest in "+N" (${JSON.stringify(seen)})`);
    record(seen !== null && !seen.crossing && seen.pinsRight <= seen.wordsLeft, `at ${width} px nothing in the pinned row is drawn over the attribution (${seen?.pinsRight} <= ${seen?.wordsLeft})`);
  }
  /* ---- a pin that arrives during the run, for the cleanup below to leave alone (issue #110) ---- */
  // Made after the top-of-run read, through the same GraphQL a person or another check would
  // use, so it stands for a pin the check never created and must not erase.
  const concurrentAddress = `/admin/workspaces?room-check-concurrent=${runId}`;
  concurrent = await pinOne(concurrentAddress, 'Room check concurrent pin');
  record(mine.length === 4 && concurrent !== null && !mine.includes(concurrent), `a pin made during the run is on the account and is not one of this check's (${mine.length} made, concurrent ${concurrent})`);

  // Unpin only this run's own pins and verify the concurrent pin survived BEFORE taking it off
  // and restoring `kept` (so the synthetic concurrent pin never occupies a slot when restoring
  // a full 30-pin account).
  for (const id of mine.splice(0)) await unpinOne(id);
  const stillThere = concurrent !== null && (await graphql('{ pagePins { id } }')).pagePins.some((pin) => pin.id === concurrent);
  record(stillThere, `the check's cleanup left the concurrent pin on the account (${concurrent ?? 'never made'})`);
  if (concurrent !== null) {
    const id = concurrent;
    concurrent = null;
    await unpinOne(id);
  }

  /* ---- full-capacity (30-pin) cleanup regression ---- */
  // PagePins enforces a 30-pin limit; removing the synthetic concurrent pin before restoring
  // saved pins guarantees an account starting at 30 pins does not lose its last saved pin.
  const existingCount = (await graphql('{ pagePins { id } }')).pagePins.length;
  const fillCount = Math.max(0, 30 - existingCount);
  const fullSaved = [];
  for (let i = 1; i <= fillCount; i += 1) {
    const address = `/admin/workspaces?room-check-cap=${runId}-${i}`;
    const title = `Room check cap ${i}`;
    const id = await pinOne(address, title);
    if (id) {
      capTracked.add(id);
      fullSaved.push({ id, address, title });
    }
  }
  const atCap = (await graphql('{ pagePins { id } }')).pagePins.length;
  for (const pin of fullSaved) {
    await unpinOne(pin.id);
    capTracked.delete(pin.id);
  }
  const capRunId = await pinOne(`/admin/workspaces?room-check-cap-run=${runId}`, 'Room check cap run');
  if (capRunId) capTracked.add(capRunId);
  const capConcId = await pinOne(`/admin/workspaces?room-check-cap-conc=${runId}`, 'Room check cap concurrent');
  if (capConcId) capTracked.add(capConcId);
  if (capRunId) {
    await unpinOne(capRunId);
    capTracked.delete(capRunId);
  }
  const capConcSurvived = capConcId !== null && (await graphql('{ pagePins { id } }')).pagePins.some((pin) => pin.id === capConcId);
  if (capConcId) {
    await unpinOne(capConcId);
    capTracked.delete(capConcId);
  }
  let restoredAll = true;
  for (const pin of fullSaved) {
    const id = await pinOne(pin.address, pin.title);
    if (id) capTracked.add(id);
    else restoredAll = false;
  }
  const afterRestore = (await graphql('{ pagePins { id } }')).pagePins.length;
  record(
    atCap === 30 && capConcSurvived && restoredAll && afterRestore === 30,
    `a full 30-pin account keeps the concurrent pin during cleanup and restores all 30 saved pins without hitting the cap (atCap=${atCap}, concSurvived=${capConcSurvived}, restoredAll=${restoredAll}, afterRestore=${afterRestore})`,
  );
} finally {
  // Always remove any remaining pins created by this run (including on failure) BEFORE restoring `kept`,
  // so no synthetic pin is ever left behind or steals a slot from a full 30-pin account.
  for (const id of mine) await unpinOne(id).catch(() => undefined);
  if (concurrent !== null) await unpinOne(concurrent).catch(() => undefined);
  for (const id of capTracked) await unpinOne(id).catch(() => undefined);
  for (const pin of kept) await graphql('mutation ($a: String!, $t: String!) { pinPage(address: $a, title: $t) { id } }', { a: pin.address, t: pin.title }).catch(() => undefined);
}

await finish(browser);
