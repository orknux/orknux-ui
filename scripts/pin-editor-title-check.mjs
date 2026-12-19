/**
 * A pinned document or wireframe is named after what is open, not after the
 * editor it is open in.
 *
 * A pin takes the title the page gives its frame, and the editors gave
 * "Document editor", "Wireframe editor" - so every pinned document read
 * "Document editor" in the footer, and two of them could not be told apart.
 * Each editor now gives the open item's name (and the generic one only while
 * it loads). Checked on the two most pinned: a document and a wireframe.
 *
 * Makes its own document and wireframe, pins each through the top bar's
 * toggle, reads the pin the server keeps and the one the footer draws, and
 * takes away only what it made - other pins are left alone.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const stamp = Date.now();
const TOGGLE = 'header [data-testid="pin-toggle"]';
const before = new Set((await graphql('{ pagePins { id } }')).pagePins.map((pin) => pin.id));

const doc = (await graphql('mutation ($w: ID!, $n: String!) { createDocument(workspaceId: $w, name: $n) { id } }', { w: WORKSPACE, n: `zzPinDoc ${stamp}` })).createDocument;
const wire = (await graphql('mutation ($w: ID!, $n: String!) { createWireframe(workspaceId: $w, name: $n) { id } }', { w: WORKSPACE, n: `zzPinWire ${stamp}` })).createWireframe;

async function pinnedAs(path, name) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(TOGGLE, { timeout: 25_000 });
  // The name arrives with the item: wait for the tab's title to carry it before pinning.
  await page.waitForFunction((wanted) => document.title.includes(wanted), name, { timeout: 15_000 }).catch(() => undefined);
  await page.click(TOGGLE);
  await page.waitForTimeout(1200);
  const mine = (await graphql('{ pagePins { id address title } }')).pagePins.filter((pin) => !before.has(pin.id));
  const pin = mine.find((one) => one.address.startsWith(path));
  const drawn = await page.locator('[data-testid="footer-pin"]').allInnerTexts().catch(() => []);
  return { pin, drawn };
}

try {
  const d = await pinnedAs(`/workspace/${WORKSPACE}/design/documents/${doc.id}`, `zzPinDoc ${stamp}`);
  record(d.pin?.title === `zzPinDoc ${stamp}`, `a pinned document is named after the document (${JSON.stringify(d.pin?.title)})`);
  record(d.drawn.some((one) => one.includes(`zzPinDoc ${stamp}`)), `and the footer draws that name (${JSON.stringify(d.drawn)})`);

  const w = await pinnedAs(`/workspace/${WORKSPACE}/design/wireframes/${wire.id}`, `zzPinWire ${stamp}`);
  record(w.pin?.title === `zzPinWire ${stamp}`, `a pinned wireframe is named after the wireframe (${JSON.stringify(w.pin?.title)})`);
} finally {
  const mine = (await graphql('{ pagePins { id } }')).pagePins.filter((pin) => !before.has(pin.id));
  for (const pin of mine) await graphql('mutation ($id: ID!) { unpinPage(id: $id) { id } }', { id: pin.id }).catch(() => undefined);
  await graphql('mutation ($id: ID!) { deleteDocument(id: $id) }', { id: doc.id }).catch(() => undefined);
  await graphql('mutation ($id: ID!) { deleteWireframe(id: $id) }', { id: wire.id }).catch(() => undefined);
}

await finish(browser);
