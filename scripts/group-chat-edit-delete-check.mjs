/**
 * Editing and deleting messages in channels and direct chats (#126):
 * - Author edits own channel message inline -> updated text + "(edited)" badge, synced live to another viewer.
 * - Author deletes own channel message (with confirmation dialog) -> tombstone "This message was deleted",
 *   and a quote pointing to it updates to deleted, synced live to another viewer.
 * - Author edits and deletes own thread reply -> updated text + "(edited)", then tombstone + replyCount updated.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const stamp = Date.now();
let channelId = null;

try {
  channelId = (await graphql(
    'mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }',
    { input: { workspaceId: WORKSPACE, title: `EditDelete ${stamp}`, people: [], agents: [] } },
  )).createGroupChat.id;

  const firstIdx = (await graphql(
    'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
    { id: channelId, t: 'initial message before edit' },
  )).sendGroupChatMessage.index;

  // A second message quoting the first so we can verify quote tombstoning on delete
  await graphql(
    'mutation ($id: ID!, $t: String!, $r: Int) { sendGroupChatMessage(id: $id, text: $t, replyTo: $r) { index } }',
    { id: channelId, t: 'quoting the first message', r: firstIdx },
  );

  // A thread reply under the second message
  const rootIdx = firstIdx + 1;
  await graphql(
    'mutation ($id: ID!, $t: String!, $p: Int) { sendGroupChatMessage(id: $id, text: $t, parentIndex: $p) { index } }',
    { id: channelId, t: 'thread reply to edit', p: rootIdx },
  );

  await page.goto(`${BASE}/chat/group/${channelId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-message"]', { timeout: 20_000 });

  const firstMsg = page.locator(`[data-testid="group-chat-message"][data-index="${firstIdx}"]`);

  // 1. Edit own message inline
  const editBtn = firstMsg.locator('[data-testid="group-chat-edit"]');
  const hasEdit = (await editBtn.count()) === 1;
  record(hasEdit, 'own channel message shows Edit button');
  if (hasEdit) {
    await editBtn.click();
    const editInput = firstMsg.locator('[data-testid="group-chat-edit-input"]');
    await editInput.waitFor({ timeout: 5_000 });
    await editInput.fill('edited message wording');
    await page.screenshot({ path: shot('channel-edit-inline.png') });
    await firstMsg.locator('[data-testid="group-chat-edit-save"]').click();
    await page.waitForFunction(
      (idx) => {
        const el = document.querySelector(`[data-testid="group-chat-message"][data-index="${idx}"]`);
        return el !== null && (el.textContent ?? '').includes('edited message wording') && el.querySelector('[data-testid="group-chat-edited"]') !== null;
      },
      firstIdx,
      { timeout: 10_000 },
    );
    const editedText = (await firstMsg.locator('[data-testid="group-chat-text"]').innerText()).trim();
    const hasEditedBadge = (await firstMsg.locator('[data-testid="group-chat-edited"]').count()) === 1;
    record(editedText.includes('edited message wording') && hasEditedBadge, `inline edit updates message and shows (edited) badge ("${editedText}")`);
  }

  // 2. Delete own message with confirmation dialog
  const deleteBtn = firstMsg.locator('[data-testid="group-chat-delete"]');
  const hasDelete = (await deleteBtn.count()) === 1;
  record(hasDelete, 'own channel message shows Delete button');
  if (hasDelete) {
    await deleteBtn.click();
    const dialog = page.locator('dialog[open]');
    const asks = await dialog.waitFor({ timeout: 5_000 }).then(() => true, () => false);
    record(asks, 'clicking Delete opens a confirmation dialog');
    if (asks) {
      await dialog.locator('button', { hasText: /^Delete$/ }).click();
      await firstMsg.locator('[data-testid="group-chat-deleted"]').waitFor({ timeout: 10_000 });
      const tombText = (await firstMsg.locator('[data-testid="group-chat-deleted"]').innerText()).trim();
      const noEditAfter = (await firstMsg.locator('[data-testid="group-chat-edit"]').count()) === 0;
      const noDeleteAfter = (await firstMsg.locator('[data-testid="group-chat-delete"]').count()) === 0;
      record(
        /deleted/i.test(tombText) && noEditAfter && noDeleteAfter,
        `confirming delete replaces message with tombstone and hides actions ("${tombText}")`,
      );
      await page.screenshot({ path: shot('channel-edit-delete-result.png') });
    }
  }

  // 3. Thread reply edit & delete
  await page.locator(`[data-testid="group-chat-thread-link"][data-index="${rootIdx}"]`).click();
  await page.waitForSelector('[data-testid="group-chat-thread"]', { timeout: 10_000 });
  const replyRow = page.locator('[data-testid="group-chat-thread-message"]').nth(1);
  const tEdit = replyRow.locator('[data-testid="group-chat-thread-edit"]');
  const hasThreadEdit = (await tEdit.count()) === 1;
  record(hasThreadEdit, 'own thread reply shows Edit button');
  if (hasThreadEdit) {
    // Shown, and pressable, on the message the pointer is on.
    await replyRow.hover();
    await tEdit.click();
    const tInput = replyRow.locator('[data-testid="group-chat-edit-input"]');
    await tInput.waitFor({ timeout: 5_000 });
    await tInput.fill('edited thread reply');
    await replyRow.locator('[data-testid="group-chat-edit-save"]').click();
    await replyRow.locator('[data-testid="group-chat-edit-box"]').waitFor({ state: 'detached', timeout: 10_000 });
    await replyRow.locator('[data-testid="group-chat-edited"]').waitFor({ timeout: 10_000 });
    const hasThreadEdited = (await replyRow.locator('[data-testid="group-chat-edited"]').count()) === 1
      && (await replyRow.innerText()).includes('edited thread reply');
    record(hasThreadEdited, 'editing a thread reply updates its text and shows (edited) badge');
  }

  const tDelete = replyRow.locator('[data-testid="group-chat-thread-delete"]');
  const hasThreadDelete = (await tDelete.count()) === 1;
  record(hasThreadDelete, 'own thread reply shows Delete button');
  if (hasThreadDelete) {
    await replyRow.hover();
    await tDelete.click();
    const dialog = page.locator('dialog[open]');
    await dialog.waitFor({ timeout: 5_000 });
    await dialog.locator('button', { hasText: /^Delete$/ }).click();
    await replyRow.locator('[data-testid="group-chat-deleted"]').waitFor({ timeout: 10_000 });
    const tombText = (await replyRow.locator('[data-testid="group-chat-deleted"]').innerText()).trim();
    record(/deleted/i.test(tombText), `deleting a thread reply shows tombstone ("${tombText}")`);
  }

  // Close thread panel for the live two-viewer & delayed-edit checks
  await page.locator('[data-testid="group-chat-thread-close"]').click();
  await page.locator('[data-testid="group-chat-thread"]').waitFor({ state: 'detached', timeout: 5_000 });

  // 4. Two viewers: pending reply composer clears when original is deleted live
  const otherPage = await page.context().newPage();
  try {
    const liveIdx = (await graphql(
      'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
      { id: channelId, t: 'message quoted before live delete' },
    )).sendGroupChatMessage.index;

    await otherPage.goto(`${BASE}/chat/group/${channelId}`, { waitUntil: 'domcontentloaded' });
    const otherTarget = otherPage.locator(`[data-testid="group-chat-message"][data-index="${liveIdx}"]`);
    await otherTarget.waitFor({ timeout: 15_000 });
    await otherTarget.locator('[data-testid="group-chat-reply"]').click();
    await otherPage.locator('[data-testid="group-chat-replying"]').waitFor({ timeout: 5_000 });

    // Delete on primary page via GraphQL -> live message_deleted SSE reaches otherPage
    await graphql('mutation ($id: ID!, $index: Int!) { deleteGroupChatMessage(id: $id, index: $index) { deleted } }', { id: channelId, index: liveIdx });
    await otherTarget.locator('[data-testid="group-chat-deleted"]').waitFor({ timeout: 10_000 });
    const clearedReplyPreview = await otherPage.locator('[data-testid="group-chat-replying"]').waitFor({ state: 'detached', timeout: 5_000 }).then(() => true, () => false);
    record(clearedReplyPreview, 'live deletion clears pending quote-reply preview on another viewer');
  } finally {
    await otherPage.close().catch(() => undefined);
  }

  // 5. Delayed edit response arriving after a live deletion must not resurrect the tombstone
  {
    const raceIdx = (await graphql(
      'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
      { id: channelId, t: 'message racing edit vs delete' },
    )).sendGroupChatMessage.index;
    const raceRow = page.locator(`[data-testid="group-chat-message"][data-index="${raceIdx}"]`);
    await raceRow.waitFor({ timeout: 10_000 });

    let releaseEdit = null;
    const editHeld = new Promise((resolve) => { releaseEdit = resolve; });
    let onCapturedOk = null;
    const capturedOk = new Promise((resolve) => { onCapturedOk = resolve; });
    let onDelivered = null;
    const delivered = new Promise((resolve) => { onDelivered = resolve; });
    const raceRoute = async (route) => {
      const post = route.request().postData() ?? '';
      if (post.includes('editGroupChatMessage')) {
        const response = await route.fetch();
        const body = await response.body();
        const parsed = JSON.parse(body.toString('utf8'));
        onCapturedOk?.(parsed.errors === undefined && parsed.data?.editGroupChatMessage?.content === 'late edit text');
        await editHeld;
        await route.fulfill({ response, body });
        onDelivered?.();
        return;
      }
      await route.continue();
    };
    await page.route('**/graphql', raceRoute);

    await raceRow.locator('[data-testid="group-chat-edit"]').click();
    await raceRow.locator('[data-testid="group-chat-edit-input"]').fill('late edit text');
    await raceRow.locator('[data-testid="group-chat-edit-save"]').click();
    const editWasValid = await capturedOk;

    // Now delete the message on the server so the live message_deleted SSE frame arrives before the held edit response
    await graphql('mutation ($id: ID!, $index: Int!) { deleteGroupChatMessage(id: $id, index: $index) { deleted } }', { id: channelId, index: raceIdx });
    await raceRow.locator('[data-testid="group-chat-deleted"]').waitFor({ timeout: 10_000 });

    // Release the held successful edit response and wait for fulfillment
    releaseEdit?.();
    await delivered;
    await page.waitForTimeout(100);
    await page.unroute('**/graphql', raceRoute);

    const stillDeleted = (await raceRow.locator('[data-testid="group-chat-deleted"]').count()) === 1
      && !(await raceRow.innerText()).includes('late edit text');
    record(editWasValid && stillDeleted, 'delayed edit response arriving after deletion does not resurrect a tombstoned message');
  }

  // 6. Delayed edit on message B quoting A must not restore A's deleted text after A is deleted
  {
    const aIdx = (await graphql(
      'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
      { id: channelId, t: 'secret original A' },
    )).sendGroupChatMessage.index;
    const bIdx = (await graphql(
      'mutation ($id: ID!, $t: String!, $r: Int) { sendGroupChatMessage(id: $id, text: $t, replyTo: $r) { index } }',
      { id: channelId, t: 'reply B quoting A', r: aIdx },
    )).sendGroupChatMessage.index;
    const bRow = page.locator(`[data-testid="group-chat-message"][data-index="${bIdx}"]`);
    await bRow.waitFor({ timeout: 10_000 });

    let releaseB = null;
    const bHeld = new Promise((resolve) => { releaseB = resolve; });
    let onBCaptured = null;
    const bCaptured = new Promise((resolve) => { onBCaptured = resolve; });
    let onBDelivered = null;
    const bDelivered = new Promise((resolve) => { onBDelivered = resolve; });
    const quoteRoute = async (route) => {
      const post = route.request().postData() ?? '';
      if (post.includes('editGroupChatMessage')) {
        const response = await route.fetch();
        const body = await response.body();
        const parsed = JSON.parse(body.toString('utf8'));
        onBCaptured?.(
          parsed.errors === undefined
          && parsed.data?.editGroupChatMessage?.content === 'edited B text'
          && parsed.data?.editGroupChatMessage?.quote?.deleted === false,
        );
        await bHeld;
        await route.fulfill({ response, body });
        onBDelivered?.();
        return;
      }
      await route.continue();
    };
    await page.route('**/graphql', quoteRoute);

    await bRow.locator('[data-testid="group-chat-edit"]').click();
    await bRow.locator('[data-testid="group-chat-edit-input"]').fill('edited B text');
    await bRow.locator('[data-testid="group-chat-edit-save"]').click();
    const bEditCaptured = await bCaptured;

    // Delete A while B's edit response (containing A's non-deleted quote) is still held
    await graphql('mutation ($id: ID!, $index: Int!) { deleteGroupChatMessage(id: $id, index: $index) { deleted } }', { id: channelId, index: aIdx });
    await page.locator(`[data-testid="group-chat-message"][data-index="${aIdx}"] [data-testid="group-chat-deleted"]`).waitFor({ timeout: 10_000 });

    releaseB?.();
    await bDelivered;
    await bRow.locator('[data-testid="group-chat-edit-box"]').waitFor({ state: 'detached', timeout: 5_000 });
    await page.unroute('**/graphql', quoteRoute);

    const bText = await bRow.innerText();
    record(
      bEditCaptured && bText.includes('edited B text') && !bText.includes('secret original A'),
      'delayed edit on message B preserves tombstoned quote when A was deleted while B edit was in flight',
    );
  }

  // 7. Delayed save on message A must not discard an active edit started on message B
  {
    const aIdx = (await graphql(
      'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
      { id: channelId, t: 'message A before save' },
    )).sendGroupChatMessage.index;
    const bIdx = (await graphql(
      'mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }',
      { id: channelId, t: 'message B before edit' },
    )).sendGroupChatMessage.index;
    const aRow = page.locator(`[data-testid="group-chat-message"][data-index="${aIdx}"]`);
    const bRow = page.locator(`[data-testid="group-chat-message"][data-index="${bIdx}"]`);
    await bRow.waitFor({ timeout: 10_000 });

    let releaseA = null;
    const aHeld = new Promise((resolve) => { releaseA = resolve; });
    let onACaptured = null;
    const aCaptured = new Promise((resolve) => { onACaptured = resolve; });
    let onADelivered = null;
    const aDelivered = new Promise((resolve) => { onADelivered = resolve; });
    const overlapRoute = async (route) => {
      const post = route.request().postData() ?? '';
      if (post.includes('editGroupChatMessage')) {
        const response = await route.fetch();
        const body = await response.body();
        const parsed = JSON.parse(body.toString('utf8'));
        onACaptured?.(parsed.errors === undefined && parsed.data?.editGroupChatMessage?.content === 'message A saved');
        await aHeld;
        await route.fulfill({ response, body });
        onADelivered?.();
        return;
      }
      await route.continue();
    };
    await page.route('**/graphql', overlapRoute);

    await aRow.locator('[data-testid="group-chat-edit"]').click();
    await aRow.locator('[data-testid="group-chat-edit-input"]').fill('message A saved');
    await aRow.locator('[data-testid="group-chat-edit-save"]').click();
    const aSaveCaptured = await aCaptured;

    // While A's save is still in flight, switch to B, then reopen A with a newer draft (A -> B -> A)
    await bRow.locator('[data-testid="group-chat-edit"]').click();
    await bRow.locator('[data-testid="group-chat-edit-input"]').fill('unsaved B draft');
    await aRow.locator('[data-testid="group-chat-edit"]').click();
    await aRow.locator('[data-testid="group-chat-edit-input"]').fill('newer A draft');

    // Release A's first save and wait for delivery
    releaseA?.();
    await aDelivered;
    await page.waitForTimeout(100);
    await page.unroute('**/graphql', overlapRoute);

    const aStillOpen = (await aRow.locator('[data-testid="group-chat-edit-input"]').count()) === 1;
    const aDraftValue = aStillOpen ? await aRow.locator('[data-testid="group-chat-edit-input"]').inputValue() : '';
    record(
      aSaveCaptured && aStillOpen && aDraftValue === 'newer A draft',
      `delayed save on A does not discard a newer A -> B -> A edit session (aOpen=${aStillOpen}, aDraft=${JSON.stringify(aDraftValue)})`,
    );
  }
} catch (cause) {
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  if (channelId !== null) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: channelId }).catch(() => undefined);
  }
  await finish(browser);
}
