/**
 * Chat message preservation when the connection breaks while sending (#116):
 * - When the send fails before the server stores the message, the typed text and code blocks
 *   return to the composer with an error above it (nothing is lost).
 * - When the connection breaks AFTER the server already stored the message, the message stays
 *   in the chat log and the composer remains empty so it is not sent twice.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const stamp = Date.now();
const marker = `zzLostMsg${stamp}`;

const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 900 } });

async function until(predicate, ms = 10_000) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await predicate().catch(() => false)) return true;
    await page.waitForTimeout(150);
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

  // 1. Connection breaks BEFORE the server stores the message -> text and code box come back to composer.
  let abortedFirst = false;
  await page.route('**/*', async (route) => {
    const req = route.request();
    const body = req.method() === 'POST' ? (req.postData() ?? '') : '';
    if (req.url().includes('/api/chats/') && body.includes(marker)) {
      abortedFirst = true;
      return route.abort('failed');
    }
    return route.continue();
  });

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
    return val.includes(`after ${marker}`) && boxes === 1 && codeText.includes('val x = 42');
  });
  record(restored, 'when server never stored the message, typed text and code box are restored to the composer');

  const errorShown = await until(async () => (await page.locator('[role="alert"]').count()) > 0);
  record(errorShown, 'an error alert is shown when the send fails');

  // 2. Connection breaks AFTER the server stored the message -> message stays in history, composer stays empty.
  await page.unroute('**/*');
  let abortedSecond = false;
  await page.route('**/*', async (route) => {
    const req = route.request();
    const body = req.method() === 'POST' ? (req.postData() ?? '') : '';
    if (req.url().includes('/api/chats/') && body.includes(marker)) {
      abortedSecond = true;
      return route.abort('failed');
    }
    if (abortedSecond && req.url().includes('/graphql') && body.includes('chatMessages')) {
      const answered = await route.fetch();
      const parsed = JSON.parse(await answered.text());
      if (parsed?.data?.chatMessages) {
        parsed.data.chatMessages = [
          {
            role: 'user',
            content: `before ${marker}\n\`\`\`kotlin\nval x = 42\n\`\`\`\nafter ${marker}`,
            actor: null,
            takes: [],
            thinking: null,
            thinkingMillis: null,
            at: new Date().toISOString(),
            attachments: [],
          },
        ];
      }
      return route.fulfill({ response: answered, body: JSON.stringify(parsed) }).catch(() => undefined);
    }
    return route.continue().catch(() => undefined);
  });

  await page.locator('#chat-composer').click();
  await page.keyboard.press('Enter');
  const secondAborted = await until(async () => abortedSecond);
  record(secondAborted, 'second send request was intercepted and aborted');

  const keptInHistory = await until(async () => {
    const hasBubble = (await page.locator('[class*="userBubble"]').filter({ hasText: marker }).count()) >= 1;
    const composerVal = await page.locator('#chat-composer').inputValue();
    const boxes = await page.getByTestId('code-box').count();
    return hasBubble && composerVal === '' && boxes === 0;
  });
  record(keptInHistory, 'when server already stored the message before disconnect, it stays in history and composer remains empty');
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
