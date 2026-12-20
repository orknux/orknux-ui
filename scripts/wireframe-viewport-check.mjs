/**
 * A wireframe's zoom and position belong to the person looking at it, not the
 * drawing. A reload, another tab and a return from another wireframe restore
 * the view; a wireframe never visited starts fitted. Fit is kept too. Makes
 * its own wireframes and removes them at the end.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, context, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const ids = [];
const document = JSON.stringify({ elements: [
  { id: 'frame', type: 'frame', x: 0, y: 0, w: 1600, h: 1000, text: 'Large screen' },
  { id: 'box', type: 'rect', x: 1000, y: 600, w: 220, h: 140 },
] });
const url = (id) => `${BASE}/workspace/${WORKSPACE}/design/wireframes/${id}`;
const view = (p) => p.locator('[data-testid="wireframe-svg"] > g[transform]').first().getAttribute('transform');
const arrive = async (p, id) => {
  await p.goto(url(id), { waitUntil: 'domcontentloaded' });
  await p.getByTestId('wireframe-svg').waitFor({ timeout: 20_000 });
  await p.locator('[data-element-type="frame"]').first().waitFor({ timeout: 20_000 });
  await p.waitForTimeout(700);
};

try {
  for (const name of ['first', 'second']) {
    const made = await graphql('mutation ($w: ID!, $n: String!, $d: String) { createWireframe(workspaceId: $w, name: $n, document: $d) { id } }', {
      w: WORKSPACE, n: `Viewport ${name} ${Date.now()}`, d: document,
    });
    ids.push(made.createWireframe.id);
  }
  await arrive(page, ids[0]);
  const initial = await view(page);
  await page.getByTestId('wireframe-zoom-in').click();
  await page.getByTestId('wireframe-zoom-in').click();
  const canvas = await page.getByTestId('wireframe-svg').boundingBox();
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
  await page.mouse.wheel(145, 210);
  await page.waitForTimeout(400);
  const changed = await view(page);
  const zoom = await page.getByTestId('wireframe-zoom').innerText();
  record(changed !== initial, `zooming and scrolling change the first view (${initial} -> ${changed}, ${zoom})`);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByTestId('wireframe-svg').waitFor({ timeout: 20_000 });
  await page.waitForTimeout(700);
  const reloaded = await view(page);
  record(reloaded === changed && (await page.getByTestId('wireframe-zoom').innerText()) === zoom,
    `reload restores its zoom and position (${changed} -> ${reloaded})`);

  const otherTab = await context.newPage();
  await arrive(otherTab, ids[0]);
  const tabView = await view(otherTab);
  record(tabView === changed, `a new tab restores the same view (${tabView})`);
  await otherTab.close();

  await arrive(page, ids[1]);
  const second = await view(page);
  record(second === initial && second !== changed, `another wireframe starts fitted, not at the first one's view (${second})`);
  await arrive(page, ids[0]);
  const returned = await view(page);
  record(returned === changed, `returning to the first wireframe restores its own view (${returned})`);

  // Fit must overwrite the moved view, not merely happen to match a default.
  await page.getByTestId('wireframe-zoom').click();
  await page.waitForTimeout(300);
  const fitted = await view(page);
  record(fitted === initial, `Fit still fits the drawing (${fitted})`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByTestId('wireframe-svg').waitFor({ timeout: 20_000 });
  await page.waitForTimeout(700);
  const fitReloaded = await view(page);
  record(fitReloaded === fitted, `the result of Fit is remembered (${fitReloaded})`);

  // Each wireframe keeps its own view, not only the last one opened.
  await arrive(page, ids[1]);
  await page.getByTestId('wireframe-zoom-in').click();
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
  await page.mouse.wheel(75, 110);
  await page.waitForTimeout(300);
  const secondMoved = await view(page);
  await arrive(page, ids[0]);
  record((await view(page)) === fitted, 'changing the second wireframe does not replace the first wireframe’s view');
  await arrive(page, ids[1]);
  record((await view(page)) === secondMoved && secondMoved !== second, 'the second wireframe has a remembered view of its own');

  // Broken data and a disabled store must behave like a first visit.
  const key = `orknux.wireframe.view.${ids[0]}`;
  for (const bad of ['not json', JSON.stringify({ x: 1, y: 2, zoom: 0 }), JSON.stringify({ x: null, y: 2, zoom: 1 }), JSON.stringify({ x: 1, y: 2, zoom: 1000 })]) {
    await page.evaluate(({ key, bad }) => localStorage.setItem(key, bad), { key, bad });
    await arrive(page, ids[0]);
    record((await view(page)) === initial, `invalid stored data falls back to Fit (${bad})`);
  }
  const blockedContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: await context.storageState() });
  await blockedContext.addInitScript(() => {
    const denied = () => { throw new DOMException('Storage disabled', 'SecurityError'); };
    Object.defineProperty(window, 'localStorage', { configurable: true, get: denied });
  });
  const blockedPage = await blockedContext.newPage();
  await arrive(blockedPage, ids[0]);
  record((await view(blockedPage)) === initial, 'without browser storage the editor opens fitted');
  await blockedPage.getByTestId('wireframe-zoom-in').click();
  record((await view(blockedPage)) !== initial, 'zoom still works without browser storage');
  await blockedContext.close();
} finally {
  for (const id of ids) await graphql('mutation ($id: ID!) { deleteWireframe(id: $id) }', { id }).catch(() => undefined);
}

await finish(browser);
