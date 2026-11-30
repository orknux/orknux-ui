/**
 * A trigger's action is read whole on the triggers list.
 *
 * A webhook's action is its address - /api/webhooks/jira/comment-created - and
 * the column was fixed at 180px, so it was cut to "/api/webhooks/jira/comme…"
 * with the rest of the row empty beside it and no way to see the end of it.
 * Measured as drawn: nothing of the address is clipped at an ordinary window -
 * it wraps where the row cannot hold it - and the whole of it is on hover.
 *
 * Makes one webhook trigger and removes it.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

const shapes = await graphql(`query($ws: ID!) { workspaceObjects(workspaceId: $ws) { content { id } } }`, { ws: WORKSPACE });
const objectId = shapes.workspaceObjects.content[0]?.id;
if (objectId === undefined) {
  record(false, `workspace ${WORKSPACE} has no object for a webhook to be shaped by`);
  await finish(browser);
}
const stamp = Date.now();
const path = `jira/comment-created-${stamp}`;
const made = await graphql(
  `mutation($input: CreateTriggerInput!) { createTrigger(input: $input) { id event } }`,
  { input: { workspaceId: WORKSPACE, name: `zz wide action ${stamp}`, type: 'WEBHOOK', webhookPath: path, objectId } },
);
const trigger = made.createTrigger;

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/triggers?q=${encodeURIComponent(`zz wide action ${stamp}`)}`, { waitUntil: 'domcontentloaded' });
  const cell = page.locator(`[title="${trigger.event}"]`).first();
  await cell.waitFor({ timeout: 20_000 }).catch(() => {});
  const drawn = await cell
    .evaluate((one) => ({
      text: one.textContent.trim(),
      clipped: one.scrollWidth > one.clientWidth + 1 || one.scrollHeight > one.clientHeight + 1,
      width: Math.round(one.clientWidth),
      wants: one.scrollWidth,
      lines: Math.round(one.getBoundingClientRect().height / parseFloat(getComputedStyle(one).lineHeight)),
    }))
    .catch(() => null);

  record(drawn !== null, `the action carries its whole address on hover (${trigger.event})`);
  record(
    drawn !== null && drawn.text === trigger.event && !drawn.clipped,
    `and at 1440px it is drawn whole, wrapped where it must be: ${drawn === null ? 'no cell' : `${drawn.width}px wide, ${drawn.lines} line(s), ${drawn.wants}px of text`}`,
  );
} finally {
  await graphql(`mutation($id: ID!) { deleteTrigger(id: $id) }`, { id: trigger.id }).catch(() => {});
}

await finish(browser);
