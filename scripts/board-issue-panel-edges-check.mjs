/**
 * The issue panel beside a board draws its parts to one width: the fields, the description, the
 * attachments, the links, the comments and the comment box all end at the same right edge, the
 * panel's own, at whatever width the panel is.
 *
 * alice, rc.12: "that issue look terrible, not aligned on width inside". The page's two-column grid
 * aligns its columns to the start; folded into the panel's one column, that drew each part only as
 * wide as its own words, so the fields ended at one edge, the description and the comment box at
 * another, and both short of the panel.
 *
 * Measured at 1600 (the panel as it opens), 1280 and on a 390 phone.
 * One issue and a board are made for the check and removed at the end.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const marker = `zz-edges-${Date.now()}`;
let board = null;
let issue = null;

try {
  ({ createIssue: issue } = await graphql(
    'mutation($w: ID!, $t: String!, $l: [String!]) { createIssue(input: { workspaceId: $w, title: $t, labels: $l, description: $d }) { id number } }'.replace(
      '$l: [String!])',
      '$l: [String!], $d: String)',
    ),
    { w: WORKSPACE, t: `Edges ${marker}`, l: [marker], d: 'Short.' },
  ));
  ({ createIssueBoard: board } = await graphql(
    'mutation($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { id } }',
    { w: WORKSPACE, n: marker, q: `labels = ${marker}` },
  ));

  for (const width of [2200, 1600, 1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${board.id}&issue=${issue.number}`, { waitUntil: 'domcontentloaded' });
    const panel = page.getByTestId('board-issue-panel');
    await panel.getByRole('textbox', { name: 'Add a comment' }).waitFor({ timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(500);
    // Dragged wide, as alice had it: a wide panel is where the parts parted most.
    if (width >= 1600) {
      const handle = page.getByRole('separator', { name: 'Resize the issue panel' });
      const at = await handle.boundingBox().catch(() => null);
      if (at !== null) {
        await page.mouse.move(at.x + at.width / 2, at.y + 200);
        await page.mouse.down();
        await page.mouse.move(at.x - (width >= 2200 ? 700 : 300), at.y + 200, { steps: 8 });
        await page.mouse.up();
        await page.waitForTimeout(400);
      }
    }
    const edges = await panel.evaluate((aside) => {
      const split = aside.querySelector('[class*="split"]');
      if (!split) return null;
      const parts = [...split.children].filter((one) => one.getBoundingClientRect().height > 0);
      const inner = split.getBoundingClientRect();
      return {
        splitLeft: Math.round(inner.left),
        splitRight: Math.round(inner.right),
        parts: parts.map((one) => ({ tag: one.tagName.toLowerCase(), left: Math.round(one.getBoundingClientRect().left), right: Math.round(one.getBoundingClientRect().right) })),
        comment: Math.round(aside.querySelector('textarea[aria-label="Add a comment"]')?.getBoundingClientRect().right ?? -1),
        description: Math.round(aside.querySelector('[data-testid="issue-description"], [class*="description"]')?.getBoundingClientRect().right ?? -1),
      };
    });
    await page.screenshot({ path: shot(`board-issue-panel-edges-${width}.png`) });
    const right = edges?.splitRight ?? 0;
    record(edges !== null && edges.parts.length >= 2, `at ${width} px the panel draws its fields and its body (${JSON.stringify(edges?.parts)})`);
    record(edges !== null && edges.parts.every((one) => Math.abs(one.right - right) <= 1 && Math.abs(one.left - edges.splitLeft) <= 1), `at ${width} px every part spans the panel, edge to edge (${JSON.stringify(edges)})`);
    record(edges !== null && edges.comment > 0 && right - edges.comment <= 40, `at ${width} px the comment box reaches the panel's right edge (${edges?.comment} of ${right})`);
  }
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  if (board !== null) await graphql('mutation($id: ID!) { deleteIssueBoard(id: $id) }', { id: board.id }).catch(() => undefined);
  if (issue !== null) await graphql('mutation($id: ID!) { deleteIssue(id: $id) }', { id: issue.id }).catch(() => undefined);
  await finish(browser);
}
