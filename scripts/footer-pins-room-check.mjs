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

/** The ids of the pins this run created, and only these are unpinned at the end. */
const mine = [];
/** A pin made during the run by "somebody else": the cleanup must leave it where it is. */
let concurrent = null;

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
  for (const pin of kept) await graphql('mutation ($id: ID!) { unpinPage(id: $id) { id } }', { id: pin.id });
  for (let n = 1; n <= 4; n += 1) {
    const address = `/admin/workspaces?room-check=${n}`;
    const made = await graphql('mutation ($a: String!, $t: String!) { pinPage(address: $a, title: $t) { id address } }', { a: address, t: `Room check pinned page ${n}` });
    const pin = made.pinPage.find((one) => one.address === address);
    if (pin?.id) mine.push(pin.id);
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
  const concurrentAddress = `/admin/workspaces?room-check-concurrent=${Date.now()}`;
  const madeConcurrent = await graphql('mutation ($a: String!, $t: String!) { pinPage(address: $a, title: $t) { id address } }', { a: concurrentAddress, t: 'Room check concurrent pin' });
  concurrent = madeConcurrent.pinPage.find((one) => one.address === concurrentAddress)?.id ?? null;
  record(mine.length === 4 && concurrent !== null && !mine.includes(concurrent), `a pin made during the run is on the account and is not one of this check's (${mine.length} made, concurrent ${concurrent})`);
} finally {
  // Only this run's own pins come off: the list was read once at the top, and unpinning every
  // current pin took other people's and other checks' pins down with it (issue #110).
  for (const id of mine) await graphql('mutation ($id: ID!) { unpinPage(id: $id) { id } }', { id }).catch(() => undefined);
  for (const pin of kept) await graphql('mutation ($a: String!, $t: String!) { pinPage(address: $a, title: $t) { id } }', { a: pin.address, t: pin.title });
}

/* After the cleanup, and only there, the concurrent pin can be judged: it must still be on the
 * account, then it is taken off again in its own finally, so a failure above it cannot leave it behind. */
try {
  const stillThere = concurrent !== null && (await graphql('{ pagePins { id } }')).pagePins.some((pin) => pin.id === concurrent);
  record(stillThere, `the check's cleanup left the concurrent pin on the account (${concurrent ?? 'never made'})`);
} finally {
  if (concurrent !== null) await graphql('mutation ($id: ID!) { unpinPage(id: $id) { id } }', { id: concurrent }).catch(() => undefined);
}

await finish(browser);
