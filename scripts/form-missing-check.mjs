/**
 * A form whose submit is greyed out says what it is waiting for.
 *
 * Reported: the workflow editor's Create Trigger panel, a webhook with a name,
 * a path, a function to authenticate with and no expected object, sat with its
 * button greyed out and nothing on the screen saying why - "even I don't know
 * what is wrong". The expected object was the blocker, and it should never
 * have been one: a webhook without one takes any JSON.
 *
 * What is held here, in the shape the user then asked for:
 *  - each field the form cannot be sent without carries a red star, and only
 *    while it is required - the URL path only for a webhook, never the
 *    expected object;
 *  - hovering the disabled Create Trigger says "Still needed: …", from the
 *    wrapper around it (`[data-missing-fields]`, its title), since a disabled
 *    button shows no tooltip of its own;
 *  - nothing "Still needed" is printed in the open;
 *  - a webhook with a name and a path, and no expected object, is complete.
 *
 * Makes a workflow with one trigger node and opens the panel from the node's
 * New; nothing is created from the panel, and the workflow is removed after.
 */
import { BASE, WORKSPACE, open, drawn, record, finish, selectNode, chooseOption, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const STAMP = Date.now();
let workflowId = null;

// Visible only: a dialog that is closed keeps its form in the page.
const wrapper = () => page.locator('[data-missing-fields]:visible').first();
const button = () => page.getByRole('button', { name: 'Create Trigger', exact: true });
const hover = async () => ((await wrapper().count()) > 0 ? (await wrapper().getAttribute('title')) ?? '' : '');
/** Whether the label for `id` is drawn with the red star after it. */
const starred = (id) =>
  page.locator(`label[for="${id}"]:visible`).first().evaluate((label) => {
    const star = label.querySelector('[data-required]');
    if (star === null) return false;
    return star.textContent.trim() === '*' && star.getAttribute('aria-hidden') === 'true'
      && getComputedStyle(star).color !== getComputedStyle(label).color;
  }).catch(() => false);
/** "Still needed" printed anywhere on screen rather than only on hover. */
const printed = () =>
  page.evaluate(() => [...document.querySelectorAll('body *')].some((one) =>
    one.children.length === 0 && one.checkVisibility() && /Still needed/.test(one.textContent ?? '')));

try {
  workflowId = (await graphql(
    `mutation($input: CreateWorkflowInput!) { createWorkflow(input: $input) { workflowId } }`,
    { input: { workspaceId: WORKSPACE, name: `zz form missing ${STAMP}` } },
  )).createWorkflow.workflowId;
  await graphql(
    `mutation($w: ID!, $f: ID!, $input: WorkflowGraphInput!) { saveWorkflowGraph(workspaceId: $w, workflowId: $f, input: $input) { workflowId } }`,
    { w: WORKSPACE, f: workflowId, input: {
      nodes: [{ key: 'start', kind: 'TRIGGER', name: 'Hook arrives', x: 200, y: 200 }],
      edges: [],
    } },
  );

  await page.goto(`${BASE}/workspace/${WORKSPACE}/workflows/${workflowId}/editor`, { waitUntil: 'domcontentloaded' });
  record(await drawn(page, 'the workflow editor'), 'the editor opens');
  await selectNode(page, page.locator('.react-flow__node', { hasText: 'Hook arrives' }).first(), 'the trigger node');

  // The New beside the node's Trigger label: label -> its hint wrapper -> the label row.
  const row = page.locator('label[for="node-trigger"]').locator('xpath=../..');
  await row.getByRole('button', { name: 'New', exact: true }).click();
  await page.waitForSelector('#trigger-name', { state: 'visible', timeout: 10_000 });

  await chooseOption(page, '#trigger-type', { value: 'WEBHOOK', label: 'Webhook' });
  await page.fill('#trigger-name', `zz hook ${STAMP}`);
  await page.waitForTimeout(300);

  record(await starred('trigger-name'), 'Trigger Name carries the red star');
  record(await starred('trigger-webhook-path'), 'a webhook\'s URL path carries the red star');
  record(!(await starred('trigger-object')), 'the Expected object does not');

  const waiting = await hover();
  record(await button().isDisabled(), 'with no URL path, Create Trigger is disabled');
  record(/^Still needed:.*URL path/.test(waiting), `and hovering it says what is still needed (${JSON.stringify(waiting)})`);
  record(!/object/i.test(waiting), `and does not ask for an expected object (${JSON.stringify(waiting)})`);
  record(!(await printed()), 'and nothing "Still needed" is printed in the open');

  // The pointer, not only the attribute: a disabled button has to let it through to the wrapper.
  const box = await button().boundingBox();
  if (box !== null) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const under = await page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y);
      return hit?.closest('[data-missing-fields]')?.getAttribute('title') ?? null;
    }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    record(under === waiting, `the pointer over the disabled button reaches the hover text (${JSON.stringify(under)})`);
  } else {
    record(false, 'the Create Trigger button has a box on screen');
  }
  await page.screenshot({ path: shot('form-missing-waiting.png') });

  await page.fill('#trigger-webhook-path', `zz-hook-${STAMP}`);
  await page.waitForTimeout(300);

  record(await button().isEnabled(), 'with a name and a path, and no expected object, Create Trigger enables');
  record((await hover()) === '', `and there is nothing left to say on hover (${JSON.stringify(await hover())})`);

  // Emptied again, the name is named, from the same list that greys the button.
  await page.fill('#trigger-name', '');
  await page.waitForTimeout(300);
  const again = await hover();
  record(
    (await button().isDisabled()) && /trigger name/i.test(again),
    `an emptied name disables it again and is named on hover (${JSON.stringify(again)})`,
  );
} finally {
  if (workflowId !== null) {
    await graphql(`mutation($id: ID!) { removeWorkflow(id: $id) }`, { id: workflowId }).catch(() => undefined);
  }
}

await finish(browser);
