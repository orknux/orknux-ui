/**
 * Diagram views already use their own React Flow canvas and browser storage.
 * Check that moving a diagram survives a reload and a new tab, stays separate
 * from another diagram, and that a linked node takes precedence over the view.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, context, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const ids = [];
const document = JSON.stringify({ nodes: [
  { id: 'a', kind: 'box', label: 'First', x: 0, y: 0, w: 160, h: 80 },
  { id: 'b', kind: 'box', label: 'Second', x: 1400, y: 800, w: 160, h: 80 },
], edges: [] });
const url = (id) => `${BASE}/workspace/${WORKSPACE}/explore/diagrams/${id}`;
const view = (p) => p.locator('.react-flow__viewport').evaluate((one) => getComputedStyle(one).transform);
const arrive = async (p, id, suffix = '') => {
  await p.goto(`${url(id)}${suffix}`, { waitUntil: 'domcontentloaded' });
  await p.locator('.react-flow__node[data-id="a"]').waitFor({ timeout: 20_000 });
  await p.waitForTimeout(800);
};
try {
  for (const name of ['first', 'second']) {
    const made = await graphql('mutation ($w: ID!, $n: String!, $d: String) { createDiagram(workspaceId: $w, name: $n, document: $d) { id } }', {
      w: WORKSPACE, n: `Viewport diagram ${name} ${Date.now()}`, d: document,
    });
    ids.push(made.createDiagram.id);
  }
  await arrive(page, ids[0]);
  const initial = await view(page);
  await page.getByTestId('diagram-zoom-in').click();
  const pane = await page.locator('.react-flow__pane').boundingBox();
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  await page.mouse.down();
  await page.mouse.move(pane.x + pane.width / 2 + 110, pane.y + pane.height / 2 + 85, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const changed = await view(page);
  record(changed !== initial, `zoom and pan move the diagram (${initial} -> ${changed})`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.react-flow__node[data-id="a"]').waitFor({ timeout: 20_000 });
  await page.waitForTimeout(800);
  record((await view(page)) === changed, `reload restores the diagram view (${await view(page)})`);
  const tab = await context.newPage();
  await arrive(tab, ids[0]);
  record((await view(tab)) === changed, `a new tab restores the diagram view (${await view(tab)})`);
  await tab.close();
  await arrive(page, ids[1]);
  record((await view(page)) === initial, `another diagram starts fitted (${await view(page)})`);
  await arrive(page, ids[0], '?node=b');
  const node = await page.locator('.react-flow__node[data-id="b"]').boundingBox();
  const canvas = await page.locator('.react-flow').boundingBox();
  record(node !== null && canvas !== null && Math.abs((node.x + node.width / 2) - (canvas.x + canvas.width / 2)) < 5
    && Math.abs((node.y + node.height / 2) - (canvas.y + canvas.height / 2)) < 5,
    'a link to a node still centres that node rather than restoring the previous view');
} finally {
  for (const id of ids) await graphql('mutation ($id: ID!) { deleteDiagram(id: $id) }', { id }).catch(() => undefined);
}
await finish(browser);
