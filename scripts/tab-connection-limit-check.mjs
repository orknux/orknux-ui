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
    if (await fn().catch(() => false)) return true;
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
