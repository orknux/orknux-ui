/**
 * Thread composer auto-grow and drag-resize (#127):
 * - Typing multiple lines into a thread reply grows the textarea's height
 *   beyond its initial single-line height (and past the old 160px cap up to ~1/3 viewport).
 * - Dragging the top resize handle upward makes the thread reply box taller.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const stamp = Date.now();
let channelId = null;

try {
  channelId = (await graphql(
    'mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }',
    { input: { workspaceId: WORKSPACE, title: `ThreadExpand ${stamp}`, people: [], agents: [] } },
  )).createGroupChat.id;

  await graphql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: channelId, t: 'thread root for expand check' },
  );

  await page.goto(`${BASE}/chat/group/${channelId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 20_000 });
  await page.locator('[data-testid="group-chat-thread-reply"]').first().click();
  await page.waitForSelector('[data-testid="group-chat-thread"]', { timeout: 10_000 });

  const input = page.locator('[data-testid="group-chat-thread-input"]');
  await input.waitFor({ timeout: 5_000 });
  const initialBox = await input.boundingBox();
  const initialH = initialBox?.height ?? 0;

  // 1. Typing / pasting 12 lines grows the thread composer well past its initial height and past 160px (to ~240px at 900px viewport)
  await input.click();
  const twelveLines = Array.from({ length: 12 }, (_, i) => `Line ${i + 1} of a longer thread reply`).join('\n');
  await input.fill(twelveLines);
  await page.waitForTimeout(150);
  const grownBox = await input.boundingBox();
  const grownH = grownBox?.height ?? 0;
  record(
    grownH > initialH + 100 && grownH > 180,
    `typing 12 lines grows thread composer height past 180px (initial=${Math.round(initialH)}px, grown=${Math.round(grownH)}px)`,
  );

  // 2. Drag handle exists and dragging it upward makes the thread composer taller
  const handle = page.locator('[data-testid="group-chat-thread-resize"]');
  const hasHandle = (await handle.count()) === 1;
  record(hasHandle, 'thread composer has a drag-resize handle');
  if (hasHandle) {
    // Reset to short text so drag-up growth is unmistakable
    await input.fill('short text');
    await page.waitForTimeout(100);
    const beforeDragH = (await input.boundingBox())?.height ?? 0;
    const hBox = await handle.boundingBox();
    if (hBox !== null) {
      const cx = hBox.x + hBox.width / 2;
      const cy = hBox.y + hBox.height / 2;
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx, cy - 180, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(150);
    }
    const afterDragH = (await input.boundingBox())?.height ?? 0;
    record(
      afterDragH >= beforeDragH + 120,
      `dragging the resize handle upward makes the thread composer taller (before=${Math.round(beforeDragH)}px, after=${Math.round(afterDragH)}px)`,
    );
    await page.screenshot({ path: shot('thread-composer-expanded.png') });
  }
} catch (cause) {
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  if (channelId !== null) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: channelId }).catch(() => undefined);
  }
  await finish(browser);
}
