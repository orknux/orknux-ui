/**
 * The Action node's "Choose an action…" list uses the room it has.
 *
 * Reported: with a few plugins loaded, the search and the catalogue chips took
 * most of the picker's fixed 260 pixels, and the list itself showed two and a
 * half rows while the panel below it stood empty. It now grows into the room on
 * the side it opens to - at least as tall as before, at most most of the window.
 *
 * Makes its own workflow with one unset Action node, and removes it.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1400, height: 900 } });
const STAMP = Date.now();
let workflow = null;

try {
  workflow = (await graphql(`mutation($input: CreateWorkflowInput!) { createWorkflow(input: $input) { workflowId } }`, {
    input: { workspaceId: WORKSPACE, name: `zzPickerHeight ${STAMP}`, description: 'Made by action-picker-height-check.' },
  })).createWorkflow.workflowId;
  await graphql(
    `mutation($w: ID!, $f: ID!, $input: WorkflowGraphInput!) { saveWorkflowGraph(workspaceId: $w, workflowId: $f, input: $input) { nodes { key } } }`,
    { w: WORKSPACE, f: workflow, input: { nodes: [{ key: 'one', kind: 'ACTION', name: 'Pick me', x: 200, y: 160 }], edges: [] } },
  );

  await page.goto(`${BASE}/workspace/${WORKSPACE}/workflows/${workflow}/editor`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.react-flow__node', { timeout: 20_000 });
  await page.locator('.react-flow__node', { hasText: 'Pick me' }).first().click();

  const trigger = page.locator('button[aria-haspopup="listbox"]', { hasText: 'Choose an action' }).first();
  const there = await trigger.waitFor({ timeout: 10_000 }).then(() => true, () => false);
  record(there, 'the node panel offers Choose an action…');
  if (there) {
    await trigger.click();
    const list = page.locator('[role="listbox"]').first();
    await list.waitFor({ timeout: 5_000 });
    const measured = await list.evaluate((box) => {
      const rect = box.getBoundingClientRect();
      const options = [...box.querySelectorAll('[role="option"]')];
      // Rows whose whole height is inside the list's visible box.
      const whole = options.filter((one) => {
        const at = one.getBoundingClientRect();
        return at.top >= rect.top && at.bottom <= rect.bottom;
      }).length;
      return { height: Math.round(rect.height), options: options.length, whole, opens: box.getAttribute('data-opens') };
    });
    const enough = Math.min(6, measured.options);
    record(measured.height >= 240 && measured.whole >= enough,
      `the list shows at least ${enough} whole rows in a 900-pixel window (${JSON.stringify(measured)})`);
    record(measured.height > 260 || measured.options <= 6,
      `and grows past the old 260 pixels when it has more to show (${measured.height} px for ${measured.options} options)`);

    // A plugin action chosen in the node: its declaration is not drawn again above the node's own parameter rows.
    const sync = list.locator('[role="option"]', { hasText: 'Sync a memory catalog from a file' }).first();
    if ((await sync.count()) === 1) {
      await sync.click();
      const rows = page.getByText('prune', { exact: false }).first();
      await rows.waitFor({ timeout: 10_000 }).catch(() => {});
      await page.waitForTimeout(500);
      const block = await page.locator('[data-param-list="plugin-action-parameters"], [data-param-list="plugin-action-outputs"]').count();
      record(block === 0, `the node panel does not repeat the plugin action's declaration (${block} such lists)`);
    } else {
      record(false, 'the Orknux memory action is offered in the picker');
    }
  }
} finally {
  if (workflow !== null) await graphql('mutation($id: ID!) { removeWorkflow(id: $id) }', { id: workflow }).catch(() => undefined);
}

await finish(browser);
