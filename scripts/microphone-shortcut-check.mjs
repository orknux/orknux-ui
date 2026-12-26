/**
 * The microphone's shortcut (#159): one key starts and stops the microphone of the message box somebody is at.
 *
 * In a chat and a channel it works with the caret in the box and without it; with a thread open it is the thread's
 * box when the caret is there and the channel's when it is there, never both; an open microphone is stopped wherever
 * the caret has gone since. Nothing is typed into the box by it. Preferences changes it, the button's tooltip says
 * the one in force, and the old one does nothing.
 *
 * The microphone is a silent stream made in the page, so no sound card and no model are used.
 * Makes one chat and one channel and deletes them.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const stamp = Date.now();
await page.addInitScript(() => {
  const media = { getUserMedia: async () => new AudioContext().createMediaStreamDestination().stream };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, get: () => media });
});
await page.route('**/api/workspaces/*/transcription', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"text":""}' }));
await page.route('**/graphql', async (route) => {
  if (!(route.request().postData() ?? '').includes('transcriptionModelId')) return route.fallback();
  const got = await route.fetch();
  const said = await got.json();
  if (said.data?.workspace) said.data.workspace.transcriptionModelId = '1';
  return route.fulfill({ response: got, json: said });
});

/** Whether a microphone reaches the state asked for. */
const becomes = (id, on) =>
  page.waitForFunction(([at, want]) => {
    const one = document.querySelector(`[data-testid="${at}"]`);
    return one?.getAttribute('aria-pressed') === want && !one.disabled;
  }, [id, String(on)], { timeout: 5_000 }).then(() => true, () => false);
const pressed = (id) => page.getByTestId(id).getAttribute('aria-pressed');

let chat = null;
let channel = null;
try {
  chat = (await graphql('mutation ($input: StartChatInput!) { startChat(input: $input) { id } }', { input: { workspaceId: WORKSPACE, title: `zz microphone ${stamp}` } })).startChat.id;
  channel = (await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', { input: { workspaceId: WORKSPACE, title: `zz-microphone-${stamp}`, people: [], agents: [] } })).createGroupChat.id;
  const root = (await graphql('mutation ($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { index } }', { id: channel, text: 'Say something' })).sendGroupChatMessage.index;

  await page.goto(`${BASE}/chat/${chat}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('chat-dictate').waitFor({ timeout: 25_000 });
  await page.locator('#chat-composer').click();
  await page.keyboard.press('Alt+r');
  record(await becomes('chat-dictate', true), 'chat: the shortcut opens the microphone');
  await page.keyboard.press('Alt+r');
  record((await becomes('chat-dictate', false)) && (await page.locator('#chat-composer').inputValue()) === '', 'chat: pressed again it closes it, and types nothing');

  await page.goto(`${BASE}/chat/group/${channel}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('group-chat-dictate').waitFor({ timeout: 25_000 });
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Alt+r');
  record(await becomes('group-chat-dictate', true), 'channel: it opens with the caret nowhere');
  await page.keyboard.press('Alt+r');
  await becomes('group-chat-dictate', false);
  const tip = await page.getByTestId('group-chat-dictate').getAttribute('title');
  record(tip === 'Record a message (Alt+R)', `channel: the button says the shortcut (${tip})`);

  const message = page.locator(`[data-testid="group-chat-message"][data-index="${root}"]`);
  await message.hover();
  await message.getByRole('button', { name: 'Reply in thread' }).first().click();
  await page.getByTestId('group-chat-thread-dictate').waitFor({ timeout: 10_000 });
  await page.getByTestId('group-chat-thread-input').click();
  await page.keyboard.press('Alt+r');
  record((await becomes('group-chat-thread-dictate', true)) && (await pressed('group-chat-dictate')) === 'false', "thread: with the caret in the thread it is the thread's, and not the channel's too");
  await page.getByTestId('group-chat-input').click();
  await page.keyboard.press('Alt+r');
  record((await becomes('group-chat-thread-dictate', false)) && (await pressed('group-chat-dictate')) === 'false', 'thread: an open microphone is closed wherever the caret has gone, and no other opened');
  await page.getByTestId('group-chat-input').click();
  await page.keyboard.press('Alt+r');
  record((await becomes('group-chat-dictate', true)) && (await pressed('group-chat-thread-dictate')) === 'false', "thread: with the caret in the channel's box it is the channel's");
  await page.keyboard.press('Alt+r');
  await becomes('group-chat-dictate', false);

  await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  const setting = page.locator('[data-microphone-setting]');
  if (!(await setting.isVisible().catch(() => false))) await page.getByText('Shortcuts', { exact: true }).first().click({ timeout: 10_000 }).catch(() => undefined);
  await setting.scrollIntoViewIfNeeded({ timeout: 10_000 });
  await page.locator('[data-microphone-record]').click();
  await page.keyboard.press('Alt+k');
  await page.waitForTimeout(200);
  record((await page.locator('[data-microphone-record]').innerText()) === 'Alt+K', 'preferences: another combination can be recorded');
  await page.screenshot({ path: shot('microphone-shortcut-preferences.png') });
  await page.getByRole('button', { name: 'Save', exact: true }).first().click();
  await page.waitForTimeout(500);
  await page.goto(`${BASE}/chat/group/${channel}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('group-chat-dictate').waitFor({ timeout: 25_000 });
  await page.getByTestId('group-chat-input').click();
  await page.keyboard.press('Alt+r');
  await page.waitForTimeout(600);
  const old = await pressed('group-chat-dictate');
  await page.keyboard.press('Alt+k');
  record(old === 'false' && (await becomes('group-chat-dictate', true)), 'preferences: the new one opens the microphone and the old one does nothing');
} catch (stopped) {
  record(false, `the check stopped: ${String(stopped.message ?? stopped).slice(0, 400)}`);
} finally {
  if (chat !== null) await graphql('mutation ($id: ID!) { deleteChat(id: $id) }', { id: chat }).catch(() => undefined);
  if (channel !== null) await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: channel }).catch(() => undefined);
}
await finish(browser);
