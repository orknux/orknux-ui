/**
 * Back goes to the channel or the chat that was open before, not past it (alice #1199: "when I switch from channel to
 * chat, then when I use go back shortcut, it goes to the page I entered before channel"). Opening the first chat by
 * itself, as /chat does, leaves no entry of its own, or Back would be undone the moment it is pressed.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 900 } });
const stamp = `zzBack${Date.now()}`;
const made = { groups: [], chat: null };
const at = (path) => page.waitForURL((url) => url.pathname === path, { timeout: 10_000 }).then(() => true, () => false);

try {
  for (const n of ['one', 'two']) made.groups.push((await graphql('mutation ($i: CreateGroupChatInput!) { createGroupChat(input: $i) { id } }', { i: { workspaceId: WORKSPACE, title: `${stamp} ${n}`, people: [] } })).createGroupChat.id);
  made.chat = (await graphql('mutation ($i: StartChatInput!) { startChat(input: $i) { id } }', { i: { workspaceId: WORKSPACE, title: `${stamp} chat` } })).startChat.id;
  const [one, two] = made.groups;

  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues`, { waitUntil: 'domcontentloaded' });
  const start = new URL(page.url()).pathname;
  await page.getByRole('link', { name: 'Chat', exact: true }).first().click();
  await page.waitForURL(/\/chat\/./, { timeout: 15_000 });
  await page.waitForTimeout(800);
  await page.locator(`[data-testid="group-chat-row"][data-group-id="${one}"]`).click();
  record(await at(`/chat/group/${one}`), 'a channel pressed is in the address');
  await page.locator(`[data-testid="group-chat-row"][data-group-id="${two}"]`).click();
  await at(`/chat/group/${two}`);
  await page.getByText(`${stamp} chat`).first().click();
  record(await at(`/chat/${made.chat}`), 'and so is a chat');

  await page.goBack();
  record(await at(`/chat/group/${two}`), `Back from the chat is the channel it was opened from (${new URL(page.url()).pathname})`);
  record(await page.getByTestId('group-chat-title').filter({ hasText: `${stamp} two` }).waitFor({ timeout: 10_000 }).then(() => true, () => false), 'and that channel is what is drawn');
  await page.goBack();
  record(await at(`/chat/group/${one}`), `Back again is the channel before it (${new URL(page.url()).pathname})`);
  await page.goForward();
  record(await at(`/chat/group/${two}`), 'and Forward returns');
  await page.goBack();
  await page.goBack();
  await page.waitForTimeout(800);
  const first = new URL(page.url()).pathname;
  await page.goBack();
  await page.waitForTimeout(800);
  record(first.startsWith('/chat') && new URL(page.url()).pathname === start, `and in the end the page before Chat, not held in it (${first}, ${new URL(page.url()).pathname})`);
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  for (const id of made.groups) await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id }).catch(() => undefined);
  if (made.chat !== null) await graphql('mutation ($id: ID!) { deleteChat(id: $id) }', { id: made.chat }).catch(() => undefined);
  await finish(browser);
}
