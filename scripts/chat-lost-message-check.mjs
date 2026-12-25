/**
 * Chat message preservation when the connection breaks while sending (#116):
 * 1. Send fails before server stores the message (empty composer) -> text, code blocks, and
 *    attachments return to the composer with an error alert.
 * 2. Delayed recovery while the user already typed newer text, a newer code box, and attached a
 *    newer file -> newer composer input is NOT overwritten or corrupted; the failed draft is held
 *    aside with a "Restore unsent message" banner button that restores the complete failed draft.
 * 3. Recovery readBack itself fails (network fully down) -> optimistic bubbles are removed and
 *    the unsent draft is restored.
 * 4. Connection breaks AFTER the server already stored the message (with delayed readBack) ->
 *    waits for readBack to actually finish, verifies exactly 1 stored bubble, empty composer,
 *    and no duplicate or lost subsequent turn.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const stamp = Date.now();
const marker = `zzLostMsg${stamp}`;

const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 900 } });

async function until(predicate, ms = 10_000) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await predicate().catch(() => false)) return true;
    await page.waitForTimeout(120);
  }
  return false;
}

let chatId = null;
let modelId = null;
let providerId = null;
const cleanupErrors = [];

try {
  const provider = (await graphql(
    'mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }',
    {
      input: {
        workspaceId: WORKSPACE,
        name: `zzLostMsgProvider ${stamp}`,
        endpoint: 'http://127.0.0.1:1',
        type: 'OPENAI',
        secret: 'unused-test-secret',
      },
    },
  )).createModelProvider;
  providerId = provider.id;

  const model = (await graphql(
    'mutation ($input: CreateModelInput!) { createModel(input: $input) { id } }',
    {
      input: {
        providerId,
        name: `zzLostMsgModel ${stamp}`,
        modelId: 'test-model',
        kind: 'CHAT',
        contextWindow: 8192,
        maxOutput: 1024,
        requestsPerMinute: 60,
        tokenLimit: 100000,
      },
    },
  )).createModel;
  modelId = model.id;

  const created = (await graphql(
    'mutation ($input: StartChatInput!) { startChat(input: $input) { id } }',
    { input: { workspaceId: WORKSPACE, title: `zzLostMsg ${stamp}`, modelId } },
  )).startChat;
  chatId = created.id;

  await page.goto(`${BASE}/chat/${chatId}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#chat-composer').waitFor({ state: 'visible', timeout: 25_000 });

  // 1. Connection breaks BEFORE the server stores the message -> text, code box, and file return to composer.
  let abortedFirst = false;
  await page.route('**/*', async (route) => {
    const req = route.request();
    const body = req.method() === 'POST' ? (req.postData() ?? '') : '';
    if (req.url().includes('/api/chats/') && body.includes(marker)) {
      abortedFirst = true;
      return route.abort('failed');
    }
    return route.continue().catch(() => undefined);
  });

  await page.locator('form input[type="file"]').first().setInputFiles({
    name: `orig-${stamp}.txt`,
    mimeType: 'text/plain',
    buffer: Buffer.from('original attachment content'),
  });
  const origAttached = await until(async () => (await page.getByText(`orig-${stamp}.txt`).count()) > 0);
  record(origAttached, 'original file attached to composer');

  await page.locator('#chat-composer').click();
  await page.keyboard.type(`before ${marker}`);
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('```');
  await page.keyboard.type('kotlin');
  await page.keyboard.press('Enter');
  await page.keyboard.type('val x = 42');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type(`after ${marker}`);

  await page.keyboard.press('Enter');
  const firstAborted = await until(async () => abortedFirst);
  record(firstAborted, 'first send request was intercepted and aborted before reaching server');

  const restored = await until(async () => {
    const val = await page.locator('#chat-composer').inputValue();
    const boxes = await page.getByTestId('code-box').count();
    const codeText = boxes === 1 ? await page.getByTestId('code-box-text').inputValue() : '';
    const hasOrigFile = (await page.getByText(`orig-${stamp}.txt`).count()) > 0;
    return val.includes(`after ${marker}`) && boxes === 1 && codeText.includes('val x = 42') && hasOrigFile;
  });
  record(restored, 'when server never stored the message, typed text, code box, and attachment are restored to the composer');

  const errorShown = await until(async () => (await page.locator('[role="alert"]').count()) > 0);
  record(errorShown, 'an error alert is shown when the send fails');

  // 2. Delayed recovery while user enters newer text, newer code box, and newer file:
  //    newer draft must NOT be overwritten, and failed draft must remain recoverable via banner.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  let abortedDelayed = false;
  let releaseDelayedReadBack = null;
  let delayedReadBackDone = false;
  await page.route('**/*', async (route) => {
    const req = route.request();
    const body = req.method() === 'POST' ? (req.postData() ?? '') : '';
    if (req.url().includes('/api/chats/') && body.includes(marker)) {
      abortedDelayed = true;
      return route.abort('failed');
    }
    if (abortedDelayed && !delayedReadBackDone && req.url().includes('/graphql') && body.includes('chatMessages')) {
      await new Promise((resolve) => {
        releaseDelayedReadBack = resolve;
      });
      delayedReadBackDone = true;
      return route.continue().catch(() => undefined);
    }
    return route.continue().catch(() => undefined);
  });

  await page.locator('#chat-composer').click();
  await page.keyboard.press('Enter');
  const delayedAborted = await until(async () => abortedDelayed && releaseDelayedReadBack !== null);
  record(delayedAborted, 'delayed-recovery send was aborted and readBack is paused in flight');

  // Type newer text + newer code box + attach newer file while recovery is in flight
  await page.locator('form input[type="file"]').first().setInputFiles({
    name: `newer-${stamp}.txt`,
    mimeType: 'text/plain',
    buffer: Buffer.from('newer attachment content'),
  });
  await until(async () => (await page.getByText(`newer-${stamp}.txt`).count()) > 0);
  await page.locator('#chat-composer').click();
  await page.keyboard.type('```');
  await page.keyboard.type('ts');
  await page.keyboard.press('Enter');
  await page.keyboard.type('const newer = true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type(`newer draft ${stamp}`);

  // Release readBack so recovery completes
  releaseDelayedReadBack();
  const bannerShown = await until(async () => (await page.getByTestId('restore-failed-draft-banner').count()) === 1);
  record(bannerShown, 'when composer already has newer input during recovery, failed draft is preserved in a restore banner');

  const newerIntact = await until(async () => {
    const val = await page.locator('#chat-composer').inputValue();
    const boxes = await page.getByTestId('code-box').count();
    const codeText = boxes === 1 ? await page.getByTestId('code-box-text').inputValue() : '';
    const hasNewerFile = (await page.getByText(`newer-${stamp}.txt`).count()) > 0;
    return val.includes(`newer draft ${stamp}`) && boxes === 1 && codeText.includes('const newer = true') && hasNewerFile;
  });
  record(newerIntact, 'newer text, newer code box, and newer attachment remain untouched when recovery completes');

  await page.getByTestId('restore-failed-draft-button').click();
  const swappedToOriginal = await until(async () => {
    const val = await page.locator('#chat-composer').inputValue();
    const boxes = await page.getByTestId('code-box').count();
    const codeText = boxes === 1 ? await page.getByTestId('code-box-text').inputValue() : '';
    const hasOrigFile = (await page.getByText(`orig-${stamp}.txt`).count()) > 0;
    const bannerStillPresent = (await page.getByTestId('restore-failed-draft-banner').count()) === 1;
    return val.includes(`after ${marker}`) && boxes === 1 && codeText.includes('val x = 42') && hasOrigFile && bannerStillPresent;
  });
  record(swappedToOriginal, 'clicking Restore unsent message swaps the failed draft into composer while keeping newer draft in banner');

  // Clicking Restore a second time swaps the newer draft back into the composer (both drafts remain recoverable).
  await page.getByTestId('restore-failed-draft-button').click();
  const swappedBackToNewer = await until(async () => {
    const val = await page.locator('#chat-composer').inputValue();
    const boxes = await page.getByTestId('code-box').count();
    const codeText = boxes === 1 ? await page.getByTestId('code-box-text').inputValue() : '';
    const hasNewerFile = (await page.getByText(`newer-${stamp}.txt`).count()) > 0;
    const bannerStillPresent = (await page.getByTestId('restore-failed-draft-banner').count()) === 1;
    return val.includes(`newer draft ${stamp}`) && boxes === 1 && codeText.includes('const newer = true') && hasNewerFile && bannerStillPresent;
  });
  record(swappedBackToNewer, 'clicking Restore again swaps the newer draft back into composer so neither draft is lost');

  // 2b. Second consecutive failed send while draft A (original) is still pending in the banner:
  //     send draft B (newer) while disconnected -> draft B recovers to composer AND draft A stays in the banner!
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  let abortedConsecutive = false;
  await page.route('**/*', async (route) => {
    const req = route.request();
    const body = req.method() === 'POST' ? (req.postData() ?? '') : '';
    if (req.url().includes('/api/chats/') && body.includes(`newer draft ${stamp}`)) {
      abortedConsecutive = true;
      return route.abort('failed');
    }
    return route.continue().catch(() => undefined);
  });

  await page.locator('#chat-composer').click();
  await page.keyboard.press('Enter');
  const consecutiveRecovered = await until(async () => {
    if (!abortedConsecutive) return false;
    const val = await page.locator('#chat-composer').inputValue();
    const boxes = await page.getByTestId('code-box').count();
    const codeText = boxes === 1 ? await page.getByTestId('code-box-text').inputValue() : '';
    const hasNewerFile = (await page.getByText(`newer-${stamp}.txt`).count()) > 0;
    const pendingItems = await page.getByTestId('restore-failed-draft-item').count();
    return val.includes(`newer draft ${stamp}`) && boxes === 1 && codeText.includes('const newer = true') && hasNewerFile && pendingItems === 1;
  });
  record(consecutiveRecovered, 'second consecutive failed send restores draft B to composer without discarding pending draft A in banner');

  // Swap back to draft A (original) and verify draft A is still completely intact (text, code box, file),
  // and draft B is now preserved in the banner.
  await page.getByTestId('restore-failed-draft-button').first().click();
  const bothRecoverableAfterTwoFailures = await until(async () => {
    const val = await page.locator('#chat-composer').inputValue();
    const boxes = await page.getByTestId('code-box').count();
    const codeText = boxes === 1 ? await page.getByTestId('code-box-text').inputValue() : '';
    const hasOrigFile = (await page.getByText(`orig-${stamp}.txt`).count()) > 0;
    const pendingItems = await page.getByTestId('restore-failed-draft-item').count();
    return val.includes(`after ${marker}`) && boxes === 1 && codeText.includes('val x = 42') && hasOrigFile && pendingItems === 1;
  });
  record(bothRecoverableAfterTwoFailures, 'after two consecutive failures, draft A is still completely recoverable (text, code box, file) while draft B stays in banner');

  // Dismiss draft B from banner for the remaining scenarios.
  await page.getByTestId('dismiss-failed-draft-button').first().click();
  await until(async () => (await page.getByTestId('restore-failed-draft-banner').count()) === 0);

  // 3. Recovery readBack itself fails (network fully down) -> optimistic bubbles removed, draft restored.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  let abortedDown = false;
  let abortedReadBack = false;
  await page.route('**/*', async (route) => {
    const req = route.request();
    const body = req.method() === 'POST' ? (req.postData() ?? '') : '';
    if (req.url().includes('/api/chats/') && body.includes(marker)) {
      abortedDown = true;
      return route.abort('failed');
    }
    if (abortedDown && req.url().includes('/graphql') && body.includes('chatMessages')) {
      abortedReadBack = true;
      return route.abort('failed');
    }
    return route.continue().catch(() => undefined);
  });

  await page.locator('#chat-composer').click();
  await page.keyboard.press('Enter');
  const downRecovered = await until(async () => {
    if (!abortedDown || !abortedReadBack) return false;
    const bubbles = await page.locator('[class*="userBubble"]').filter({ hasText: marker }).count();
    const val = await page.locator('#chat-composer').inputValue();
    const boxes = await page.getByTestId('code-box').count();
    const codeText = boxes === 1 ? await page.getByTestId('code-box-text').inputValue() : '';
    return bubbles === 0 && val.includes(`after ${marker}`) && boxes === 1 && codeText.includes('val x = 42');
  });
  record(downRecovered, 'when readBack also fails, optimistic bubbles are cleared and unsent draft is restored');

  // 3b. Identical text in history with an EXTRA attachment must NOT suppress recovery (exact attachment ID set equality).
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  let abortedExtraAtt = false;
  let extraAttReadBackDone = false;
  let extraAttPayload = null;
  await page.route('**/*', async (route) => {
    const req = route.request();
    const body = req.method() === 'POST' ? (req.postData() ?? '') : '';
    if (req.url().includes('/api/chats/') && body.includes(marker)) {
      abortedExtraAtt = true;
      try {
        extraAttPayload = JSON.parse(body);
      } catch {
        extraAttPayload = null;
      }
      return route.abort('failed');
    }
    if (abortedExtraAtt && req.url().includes('/graphql') && body.includes('chatMessages')) {
      const answered = await route.fetch();
      const parsed = JSON.parse(await answered.text());
      if (parsed?.data?.chatMessages) {
        const attachmentIds = Array.isArray(extraAttPayload?.attachmentIds) ? extraAttPayload.attachmentIds : [];
        parsed.data.chatMessages = [
          {
            role: 'user',
            content: extraAttPayload?.text ?? '',
            actor: null,
            takes: [],
            thinking: null,
            thinkingMillis: null,
            at: new Date().toISOString(),
            attachments: [
              ...attachmentIds.map((id) => ({
                id: String(id),
                filename: `orig-${stamp}.txt`,
                contentType: 'text/plain',
                sizeBytes: 27,
              })),
              {
                id: '999999',
                filename: 'extra-image.png',
                contentType: 'image/png',
                sizeBytes: 128,
              },
            ],
          },
        ];
      }
      extraAttReadBackDone = true;
      return route.fulfill({ response: answered, body: JSON.stringify(parsed) }).catch(() => undefined);
    }
    return route.continue().catch(() => undefined);
  });

  await page.locator('#chat-composer').click();
  await page.keyboard.press('Enter');
  const extraAttRestored = await until(async () => {
    if (!abortedExtraAtt || !extraAttReadBackDone) return false;
    const val = await page.locator('#chat-composer').inputValue();
    const boxes = await page.getByTestId('code-box').count();
    return val.includes(`after ${marker}`) && boxes === 1;
  });
  record(extraAttRestored, 'same text with an extra attachment in history does not suppress draft recovery');

  // 4. Connection breaks AFTER the server stored the message (delayed readBack) ->
  //    wait for mocked readBack to complete, verify exactly 1 stored bubble and empty composer.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  let abortedStored = false;
  let storedReadBackFulfilled = false;
  let sentPayload = null;
  await page.route('**/*', async (route) => {
    const req = route.request();
    const body = req.method() === 'POST' ? (req.postData() ?? '') : '';
    if (req.url().includes('/api/chats/') && body.includes(marker)) {
      abortedStored = true;
      try {
        sentPayload = JSON.parse(body);
      } catch {
        sentPayload = null;
      }
      return route.abort('failed');
    }
    if (abortedStored && req.url().includes('/graphql') && body.includes('chatMessages')) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      const answered = await route.fetch();
      const parsed = JSON.parse(await answered.text());
      if (parsed?.data?.chatMessages) {
        const attachmentIds = Array.isArray(sentPayload?.attachmentIds) ? sentPayload.attachmentIds : [];
        parsed.data.chatMessages = [
          {
            role: 'user',
            content: 'earlier unrelated message',
            actor: null,
            takes: [],
            thinking: null,
            thinkingMillis: null,
            at: new Date().toISOString(),
            attachments: [],
          },
          {
            role: 'user',
            content: sentPayload?.text ?? `before ${marker}\n\`\`\`kotlin\nval x = 42\n\`\`\`\nafter ${marker}\n\nAttached: orig-${stamp}.txt`,
            actor: null,
            takes: [],
            thinking: null,
            thinkingMillis: null,
            at: new Date().toISOString(),
            attachments: attachmentIds.map((id) => ({
              id: String(id),
              filename: `orig-${stamp}.txt`,
              contentType: 'text/plain',
              sizeBytes: 27,
            })),
          },
        ];
      }
      storedReadBackFulfilled = true;
      return route.fulfill({ response: answered, body: JSON.stringify(parsed) }).catch(() => undefined);
    }
    return route.continue().catch(() => undefined);
  });

  await page.locator('#chat-composer').click();
  await page.keyboard.press('Enter');
  const readBackCompleted = await until(async () => abortedStored && storedReadBackFulfilled);
  record(readBackCompleted, 'stored-message send aborted and delayed mocked readBack completed');

  // Give React a beat after readBack fulfills so state updates and finally { setSending(false) } settle.
  await page.waitForTimeout(300);
  const keptExactlyOne = await until(async () => {
    const bubbleCount = await page.locator('[class*="userBubble"]').filter({ hasText: marker }).count();
    const composerVal = await page.locator('#chat-composer').inputValue();
    const boxes = await page.getByTestId('code-box').count();
    const bannerCount = await page.getByTestId('restore-failed-draft-banner').count();
    return bubbleCount === 1 && composerVal === '' && boxes === 0 && bannerCount === 0;
  });
  record(keptExactlyOne, 'when server already stored the message before disconnect, exactly 1 bubble stays in history and composer remains empty');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
} catch (cause) {
  record(false, `check failed: ${cause?.message ?? cause}`);
} finally {
  if (chatId !== null) {
    await graphql('mutation ($id: ID!) { deleteChat(id: $id) }', { id: chatId }).catch((e) =>
      cleanupErrors.push(`deleteChat(${chatId}): ${e?.message ?? e}`),
    );
  }
  if (modelId !== null) {
    await graphql('mutation ($id: ID!) { removeModel(id: $id) }', { id: modelId }).catch((e) =>
      cleanupErrors.push(`removeModel(${modelId}): ${e?.message ?? e}`),
    );
  }
  if (providerId !== null) {
    await graphql('mutation ($id: ID!) { removeModelProvider(id: $id) }', { id: providerId }).catch((e) =>
      cleanupErrors.push(`removeModelProvider(${providerId}): ${e?.message ?? e}`),
    );
  }
  record(cleanupErrors.length === 0, `cleanup succeeded${cleanupErrors.length > 0 ? ` (${cleanupErrors.join('; ')})` : ''}`);
  await finish(browser);
}
