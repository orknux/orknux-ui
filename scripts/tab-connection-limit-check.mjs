/**
 * Ten open channel tabs do not starve an eleventh page over HTTP/1.1 (#89):
 * - A browser keeps at most six HTTP/1.1 connections to one host.
 * - Previously, every open channel tab held `/api/group-chats/{id}/follow` open
 *   even when hidden (and other streams waited 30s before releasing), so tabs
 *   7+ hung indefinitely.
 * - With `GroupChatView` using `useLookedAt()` and `visibility.ts` broadcasting
 *   `yield-hidden` on `BroadcastChannel('orknux:live-streams')`, hidden tabs
 *   release their SSE streams immediately when another Orknux tab opens or is
 *   focused, and catch up automatically when brought back into view.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, context, page, graphql } = await open();

const stamp = String(Date.now()).slice(-6);
const channelIds = [];
const extraPages = [];

async function until(fn, ms) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await Promise.resolve().then(fn).catch(() => false)) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

try {
  // 1. Create 10 channels in the workspace.
  for (let i = 1; i <= 10; i++) {
    const res = await graphql(
      'mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }',
      { input: { workspaceId: WORKSPACE, title: `zz-conn-limit-${stamp}-${i}`, people: [], agents: [] } },
    );
    channelIds.push(res.createGroupChat.id);
  }
  record(channelIds.length === 10, `created 10 test channels (${channelIds.length})`);

  // 1b. Three channel windows in plain sight are all live, untouched: a channel drawn inside the chat page
  //     counted as two streams, so the second window silenced the first.
  const windows = [page, await context.newPage(), await context.newPage()];
  extraPages.push(windows[1], windows[2]);
  for (const [i, one] of windows.entries()) {
    await one.goto(`${BASE}/chat/group/${channelIds[i]}`, { waitUntil: 'domcontentloaded', timeout: 10_000 });
    await one.locator('[data-testid="group-chat-title"]').waitFor({ state: 'visible', timeout: 10_000 });
    await one.waitForTimeout(700);
  }
  for (const [i, one] of windows.entries()) {
    const text = `side-by-side-${i}-${stamp}`;
    await graphql('mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }', { id: channelIds[i], text });
    const heard = await until(() => one.locator('main').textContent().then((t) => (t ?? '').includes(text)), 5_000);
    record(heard, `with three channel windows in sight, window ${i + 1} hears a message live`);
  }
  await windows[1].close();
  await windows[2].close();

  // 2. Open all 10 channel tabs back-to-back in the same browser context (HTTP/1.1 6-connection pool).
  const tabTimes = [];
  for (let i = 0; i < 10; i++) {
    const tab = i === 0 ? page : await context.newPage();
    if (i > 0) extraPages.push(tab);
    const start = Date.now();
    await tab.goto(`${BASE}/chat/group/${channelIds[i]}`, { waitUntil: 'domcontentloaded', timeout: 10_000 });
    await tab.locator('[data-testid="group-chat-title"]').waitFor({ state: 'visible', timeout: 10_000 });
    tabTimes.push(Date.now() - start);
  }
  const maxTabMs = Math.max(...tabTimes);
  record(tabTimes.length === 10 && maxTabMs < 8_000, `all 10 channel tabs loaded promptly (max=${maxTabMs}ms, tabs=${tabTimes.join(',')}ms)`);

  // 3. Open an 11th tab to a non-channel page and verify it loads in the usual time.
  const eleventh = await context.newPage();
  extraPages.push(eleventh);
  const start11 = Date.now();
  await eleventh.goto(`${BASE}/workspace/${WORKSPACE}/issues`, { waitUntil: 'domcontentloaded', timeout: 10_000 });
  await eleventh.locator('main').waitFor({ state: 'visible', timeout: 10_000 });
  // Also confirm a live GraphQL request completes promptly on the 11th tab (not queued behind 6 SSE slots).
  const gqlOk = await eleventh.evaluate(async () => {
    const res = await fetch('/graphql', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: '{ me { username } }' }),
    });
    return res.ok;
  });
  const eleventhMs = Date.now() - start11;
  record(gqlOk && eleventhMs < 5_000, `11th tab loaded and completed GraphQL in ${eleventhMs}ms`);

  // 4. Send a message to channel 1 while Tab 1 is evicted/unfocused, then bring Tab 1 back and verify catch-up.
  const catchupText = `missed-while-evicted-${stamp}`;
  await graphql(
    'mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }',
    { id: channelIds[0], text: catchupText },
  );
  await page.bringToFront();
  // Trigger focus/interaction so visibility.ts reclaims a stream slot in headless Chromium.
  await page.locator('[data-testid="group-chat-title"]').click();
  const caughtUp = await until(
    () => page.locator('main').textContent().then((t) => (t ?? '').includes(catchupText)),
    8_000,
  );
  record(caughtUp, 'bringing evicted channel tab 1 back catches up on messages sent while paused');

  // 5. Verify live delivery resumes on Tab 1 once it reclaims a stream slot.
  const liveText = `live-after-return-${stamp}`;
  await graphql(
    'mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }',
    { id: channelIds[0], text: liveText },
  );
  const liveArrived = await until(
    () => page.locator('main').textContent().then((t) => (t ?? '').includes(liveText)),
    8_000,
  );
  record(liveArrived, 'live stream resumes on channel tab 1 after returning');

  // 6. Regression (#1886): a channel opened in a background tab (hidden on mount)
  //    must catch up on messages sent between its initial snapshot and its first focus.
  const hiddenTab = await context.newPage();
  extraPages.push(hiddenTab);
  await hiddenTab.addInitScript(() => {
    let state = 'hidden';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => state,
    });
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => state === 'hidden',
    });
    window.__setVisibility = (next) => {
      state = next;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  await hiddenTab.goto(`${BASE}/chat/group/${channelIds[1]}`, { waitUntil: 'domcontentloaded', timeout: 10_000 });
  await hiddenTab.locator('[data-testid="group-chat-title"]').waitFor({ state: 'visible', timeout: 10_000 });
  const missedWhileMountedHidden = `sent-before-first-focus-${stamp}`;
  await graphql(
    'mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }',
    { id: channelIds[1], text: missedWhileMountedHidden },
  );
  await hiddenTab.evaluate(() => window.__setVisibility('visible'));
  const deliveredOnFirstFocus = await until(
    () => hiddenTab.locator('main').textContent().then((t) => (t ?? '').includes(missedWhileMountedHidden)),
    8_000,
  );
  record(deliveredOnFirstFocus, 'channel opened hidden catches up on messages sent before first focus');

  // 7. Regression (#1890): if the first catch-up fetch fails on first focus, unread state
  //    survives (markGroupChatRead is not called until catch-up succeeds while visible).
  const failCatchupTab = await context.newPage();
  extraPages.push(failCatchupTab);
  await failCatchupTab.addInitScript(() => {
    let state = 'hidden';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
    window.__setVisibility = (next) => {
      state = next;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  let initialSnapshotDone = false;
  let failedFirstCatchup = false;
  let retryHeld = false;
  let retryReleased = false;
  let releaseRetry = () => undefined;
  const retryGate = new Promise((resolve) => {
    releaseRetry = resolve;
  });
  let markReadBeforeDelivery = 0;
  let markReadAfterDelivery = 0;
  await failCatchupTab.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('markGroupChatRead')) {
      if (!retryReleased) markReadBeforeDelivery += 1;
      else markReadAfterDelivery += 1;
    }
    if (initialSnapshotDone && !failedFirstCatchup && body.includes('groupChatMessages')) {
      failedFirstCatchup = true;
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{"errors":[{"message":"injected catch-up failure"}]}' });
      return;
    }
    if (failedFirstCatchup && !retryHeld && body.includes('groupChatMessages')) {
      retryHeld = true;
      await retryGate;
      retryReleased = true;
    }
    await route.continue();
  });
  await failCatchupTab.goto(`${BASE}/chat/group/${channelIds[2]}`, { waitUntil: 'domcontentloaded', timeout: 10_000 });
  await failCatchupTab.locator('[data-testid="group-chat-title"]').waitFor({ state: 'visible', timeout: 10_000 });
  initialSnapshotDone = true;
  const retryText = `catchup-after-retry-${stamp}`;
  await graphql(
    'mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }',
    { id: channelIds[2], text: retryText },
  );
  await failCatchupTab.evaluate(() => window.__setVisibility('visible'));
  const heldOnRetry = await until(() => retryHeld, 8_000);
  // Simulate another hide/show within the grace period while catch-up retry is still pending (#1892).
  await failCatchupTab.evaluate(() => {
    window.__setVisibility('hidden');
    window.__setVisibility('visible');
  });
  await failCatchupTab.waitForTimeout(300);
  record(heldOnRetry && markReadBeforeDelivery === 0, 'failed catch-up and hide/show during retry do not prematurely call markGroupChatRead');
  releaseRetry();
  const recoveredOnRetry = await until(async () => {
    const text = (await failCatchupTab.locator('main').textContent()) ?? '';
    return text.includes(retryText) && markReadAfterDelivery > 0;
  }, 10_000);
  record(recoveredOnRetry, 'channel catches up on retry and marks read only after messages arrive');

  // 8. Regression (#1895): a dropped live stream followed by hide/show during reconnect backoff
  //    must not prematurely call markGroupChatRead before the reconnect catch-up succeeds.
  const dropTab = await context.newPage();
  extraPages.push(dropTab);
  await dropTab.addInitScript(() => {
    let state = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
    window.__setVisibility = (next) => {
      state = next;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  let dropInitialDone = false;
  let releaseDropInitial = () => undefined;
  const dropInitialGate = new Promise((resolve) => {
    releaseDropInitial = resolve;
  });
  let followCount = 0;
  let droppedFirstFollow = false;
  let dropCatchupHeld = false;
  let dropCatchupReleased = false;
  let releaseDropCatchup = () => undefined;
  const dropCatchupGate = new Promise((resolve) => {
    releaseDropCatchup = resolve;
  });
  let dropMarkReadDuringBackoff = 0;
  let dropMarkReadAfterCatchup = 0;
  await dropTab.route(`**/api/group-chats/${channelIds[3]}/follow`, async (route) => {
    followCount += 1;
    if (!dropInitialDone) {
      await dropInitialGate;
      droppedFirstFollow = true;
      // Terminate the active initial live stream(s) after load to trigger reconnect backoff.
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: '' }).catch(() => undefined);
      return;
    }
    await route.continue();
  });
  await dropTab.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (dropInitialDone && droppedFirstFollow && body.includes('markGroupChatRead')) {
      if (!dropCatchupReleased) dropMarkReadDuringBackoff += 1;
      else dropMarkReadAfterCatchup += 1;
    }
    if (dropInitialDone && droppedFirstFollow && !dropCatchupHeld && body.includes('groupChatMessages')) {
      dropCatchupHeld = true;
      await dropCatchupGate;
      dropCatchupReleased = true;
    }
    await route.continue();
  });
  await dropTab.goto(`${BASE}/chat/group/${channelIds[3]}`, { waitUntil: 'domcontentloaded', timeout: 10_000 });
  await dropTab.locator('[data-testid="group-chat-title"]').waitFor({ state: 'visible', timeout: 10_000 });
  await dropTab.waitForTimeout(300);
  dropInitialDone = true;
  releaseDropInitial();
  const followDropped = await until(() => droppedFirstFollow, 5_000);
  const backoffMsg = `sent-during-backoff-${stamp}`;
  await graphql(
    'mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }',
    { id: channelIds[3], text: backoffMsg },
  );
  const catchupHeld = await until(() => dropCatchupHeld, 8_000);
  // Hide/show while disconnect catch-up is still held (before response resolves).
  await dropTab.evaluate(() => {
    window.__setVisibility('hidden');
    window.__setVisibility('visible');
  });
  await dropTab.waitForTimeout(300);
  record(
    followDropped && catchupHeld && dropMarkReadDuringBackoff === 0,
    `hide/show during disconnect backoff/catch-up does not prematurely call markGroupChatRead (dropped=${followDropped}, held=${catchupHeld}, before=${dropMarkReadDuringBackoff}, followCount=${followCount})`,
  );
  releaseDropCatchup();
  const recoveredAfterDrop = await until(async () => {
    const text = (await dropTab.locator('main').textContent()) ?? '';
    return text.includes(backoffMsg) && dropMarkReadAfterCatchup > 0;
  }, 10_000);
  record(
    recoveredAfterDrop,
    `channel catches up after disconnect backoff and marks read only after messages arrive (after=${dropMarkReadAfterCatchup})`,
  );

  // 9. Regression (#1897): a delayed initial snapshot resolving after focus while catch-up
  //    is pending/failing must not prematurely call markGroupChatRead.
  const delayedSnapTab = await context.newPage();
  extraPages.push(delayedSnapTab);
  await delayedSnapTab.addInitScript(() => {
    let state = 'hidden';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
    window.__setVisibility = (next) => {
      state = next;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  let snapMsgCalls = 0;
  let snapHeld = false;
  let snapCatchupFailed = false;
  let snapRetryDone = false;
  let releaseInitialSnap = () => undefined;
  const initialSnapGate = new Promise((resolve) => {
    releaseInitialSnap = resolve;
  });
  let snapMarkReadBeforeRetry = 0;
  let snapMarkReadAfterRetry = 0;
  await delayedSnapTab.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('markGroupChatRead')) {
      if (!snapRetryDone) snapMarkReadBeforeRetry += 1;
      else snapMarkReadAfterRetry += 1;
    }
    if (body.includes('groupChatMessages')) {
      snapMsgCalls += 1;
      if (snapMsgCalls === 1) {
        snapHeld = true;
        await initialSnapGate;
        await route.continue();
        return;
      }
      if (snapMsgCalls === 2) {
        snapCatchupFailed = true;
        await route.fulfill({ status: 500, contentType: 'application/json', body: '{"errors":[{"message":"injected catch-up failure"}]}' });
        return;
      }
      snapRetryDone = true;
    }
    await route.continue();
  });
  await delayedSnapTab.goto(`${BASE}/chat/group/${channelIds[4]}`, { waitUntil: 'domcontentloaded', timeout: 10_000 });
  const initialHeld = await until(() => snapHeld, 8_000);
  const delayedMsg = `sent-before-delayed-snap-${stamp}`;
  await graphql(
    'mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }',
    { id: channelIds[4], text: delayedMsg },
  );
  // Focus the tab before the initial snapshot resolves; first catch-up fails with 500.
  await delayedSnapTab.evaluate(() => window.__setVisibility('visible'));
  const firstCatchupRejected = await until(() => snapCatchupFailed, 8_000);
  // Now let the delayed initial snapshot resolve while catch-up is still retrying.
  releaseInitialSnap();
  await delayedSnapTab.waitForTimeout(300);
  record(initialHeld && firstCatchupRejected && snapMarkReadBeforeRetry === 0, 'delayed initial snapshot resolving while catch-up is pending/failing does not mark read');
  const delayedRecovered = await until(async () => {
    const text = (await delayedSnapTab.locator('main').textContent()) ?? '';
    return text.includes(delayedMsg) && snapMarkReadAfterRetry > 0;
  }, 10_000);
  record(delayedRecovered, 'channel with delayed initial snapshot catches up on retry and marks read only after delivery');

  // 10. Regression (#1901): subscribe-before-snapshot ensures a message sent AFTER the
  //     catch-up snapshot is computed on the server (while its response is held in flight)
  //     is still delivered live without another focus change.
  const gapTab = await context.newPage();
  extraPages.push(gapTab);
  await gapTab.addInitScript(() => {
    let state = 'hidden';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
    window.__setVisibility = (next) => {
      state = next;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  let gapInitialDone = false;
  let gapCatchupHeld = false;
  let releaseGapCatchup = () => undefined;
  const gapCatchupGate = new Promise((resolve) => {
    releaseGapCatchup = resolve;
  });
  await gapTab.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (gapInitialDone && !gapCatchupHeld && body.includes('groupChatMessages')) {
      // Fetch the snapshot from the server first, then signal readiness so the test sends
      // the gap message strictly after the snapshot was computed.
      const response = await route.fetch();
      gapCatchupHeld = true;
      await gapCatchupGate;
      await route.fulfill({ response });
      return;
    }
    await route.continue();
  });
  await gapTab.goto(`${BASE}/chat/group/${channelIds[5]}`, { waitUntil: 'domcontentloaded', timeout: 10_000 });
  await gapTab.locator('[data-testid="group-chat-title"]').waitFor({ state: 'visible', timeout: 10_000 });
  gapInitialDone = true;
  const beforeFocusMsg = `before-focus-${stamp}`;
  await graphql(
    'mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }',
    { id: channelIds[5], text: beforeFocusMsg },
  );
  await gapTab.evaluate(() => window.__setVisibility('visible'));
  const gapHeld = await until(() => gapCatchupHeld, 8_000);
  const inGapMsg = `during-held-snapshot-${stamp}`;
  const inGapSent = await graphql(
    'mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }',
    { id: channelIds[5], text: inGapMsg },
  );
  // Also add a reaction while the catch-up snapshot response is still held (#1907).
  await graphql(
    'mutation ($id: ID!, $index: Int!, $emoji: String!) { reactToGroupChatMessage(groupChatId: $id, messageIndex: $index, emoji: $emoji, on: true) { emoji } }',
    { id: channelIds[5], index: inGapSent.sendGroupChatMessage.index, emoji: '👍' },
  );
  releaseGapCatchup();
  const bothDelivered = await until(async () => {
    const text = (await gapTab.locator('main').textContent()) ?? '';
    return text.includes(beforeFocusMsg) && text.includes(inGapMsg) && text.includes('👍');
  }, 10_000);
  record(gapHeld && bothDelivered, 'message and reaction sent while catch-up snapshot response is held survive release');

  // 11. Regression (#1905): a stale catch-up response from a disconnected attempt must not
  //     overwrite messages delivered by a newer reconnect attempt.
  const staleTab = await context.newPage();
  extraPages.push(staleTab);
  await staleTab.addInitScript(() => {
    let state = 'hidden';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
    window.__setVisibility = (next) => {
      state = next;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  let staleInitialDone = false;
  let staleCatchupHeld = false;
  let releaseStaleCatchup = () => undefined;
  const staleCatchupGate = new Promise((resolve) => {
    releaseStaleCatchup = resolve;
  });
  let releaseFirstFollow = () => undefined;
  const firstFollowGate = new Promise((resolve) => {
    releaseFirstFollow = resolve;
  });
  let staleFollowCount = 0;
  await staleTab.route(`**/api/group-chats/${channelIds[6]}/follow`, async (route) => {
    staleFollowCount += 1;
    if (staleFollowCount === 1) {
      // Emit initial `state` so catch-up starts, then hold until catch-up is captured and drop.
      await firstFollowGate;
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'event: state\ndata: []\n\n' });
      return;
    }
    await route.continue();
  });
  await staleTab.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (staleInitialDone && !staleCatchupHeld && body.includes('groupChatMessages')) {
      const response = await route.fetch();
      staleCatchupHeld = true;
      await staleCatchupGate;
      await route.fulfill({ response });
      return;
    }
    await route.continue();
  });
  await staleTab.goto(`${BASE}/chat/group/${channelIds[6]}`, { waitUntil: 'domcontentloaded', timeout: 10_000 });
  await staleTab.locator('[data-testid="group-chat-title"]').waitFor({ state: 'visible', timeout: 10_000 });
  staleInitialDone = true;
  await staleTab.evaluate(() => window.__setVisibility('visible'));
  // Drop attempt #1 right after sending `state` so its catch-up starts and then disconnects.
  releaseFirstFollow();
  const staleHeld = await until(() => staleCatchupHeld, 8_000);
  // Send a newer message that attempt #2's catch-up will pick up.
  const newerMsg = `newer-reconnect-msg-${stamp}`;
  await graphql(
    'mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }',
    { id: channelIds[6], text: newerMsg },
  );
  const secondAttemptSynced = await until(
    async () => ((await staleTab.locator('main').textContent()) ?? '').includes(newerMsg),
    10_000,
  );
  // Release the stale catch-up response from disconnected attempt #1; newerMsg must survive.
  releaseStaleCatchup();
  await staleTab.waitForTimeout(300);
  const newerSurvived = await staleTab.locator('main').textContent().then((t) => (t ?? '').includes(newerMsg));
  record(staleHeld && secondAttemptSynced && newerSurvived, 'stale catch-up from a disconnected attempt does not overwrite newer messages');

  // 12. Regression (#1907): a delayed initial snapshot resolving AFTER catch-up already
  //     synced a deletion must not resurrect the deleted message.
  const doomedText = `doomed-before-catchup-${stamp}`;
  const doomed = await graphql(
    'mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }',
    { id: channelIds[7], text: doomedText },
  );
  const delSnapTab = await context.newPage();
  extraPages.push(delSnapTab);
  await delSnapTab.addInitScript(() => {
    let state = 'hidden';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
    window.__setVisibility = (next) => {
      state = next;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  let delSnapMsgCalls = 0;
  let delInitialHeld = false;
  let releaseDelInitial = () => undefined;
  const delInitialGate = new Promise((resolve) => {
    releaseDelInitial = resolve;
  });
  await delSnapTab.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('groupChatMessages')) {
      delSnapMsgCalls += 1;
      if (delSnapMsgCalls === 1) {
        // Fetch the initial snapshot BEFORE deletion, then hold it past focus + catch-up.
        const response = await route.fetch();
        delInitialHeld = true;
        await delInitialGate;
        await route.fulfill({ response });
        return;
      }
    }
    await route.continue();
  });
  await delSnapTab.goto(`${BASE}/chat/group/${channelIds[7]}`, { waitUntil: 'domcontentloaded', timeout: 10_000 });
  const delHeld = await until(() => delInitialHeld, 8_000);
  // Delete the message and send a survivor marker, then focus so catch-up syncs the tombstone.
  await graphql(
    'mutation ($id: ID!, $index: Int!) { deleteGroupChatMessage(id: $id, index: $index) { index } }',
    { id: channelIds[7], index: doomed.sendGroupChatMessage.index },
  );
  const survivorMarker = `after-delete-marker-${stamp}`;
  await graphql(
    'mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }',
    { id: channelIds[7], text: survivorMarker },
  );
  await delSnapTab.evaluate(() => window.__setVisibility('visible'));
  const catchupSyncedDelete = await until(async () => {
    const text = (await delSnapTab.locator('main').textContent()) ?? '';
    return text.includes(survivorMarker) && !text.includes(doomedText);
  }, 10_000);
  // Now release the stale pre-deletion initial snapshot; the tombstone must survive.
  releaseDelInitial();
  await delSnapTab.waitForTimeout(300);
  const tombstoneSurvived = await delSnapTab.locator('main').textContent().then((t) => {
    const text = t ?? '';
    return text.includes(survivorMarker) && !text.includes(doomedText);
  });
  record(delHeld && catchupSyncedDelete && tombstoneSurvived, 'delayed initial snapshot does not resurrect a message deleted before catch-up');
} finally {
  for (const p of extraPages) {
    await p.close().catch(() => undefined);
  }
  for (const id of channelIds) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id }).catch(() => undefined);
  }
  await browser.close();
}

finish();
