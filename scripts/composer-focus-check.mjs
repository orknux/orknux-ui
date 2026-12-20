/**
 * Opening a chat or a channel puts the cursor in its message box, so the first
 * thing typed goes there - arrived at by its address, or picked from the list.
 * It used to be true of a chat and not of a channel, which opened with nothing
 * focused, so typing went nowhere until the box was clicked.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const PREFIX = 'zz composer focus';
const stamp = Date.now();

/** What has the keyboard: the composer's id or test id, or the element's tag. */
const focused = () =>
  page.evaluate(() => {
    const at = document.activeElement;
    return at?.id || at?.getAttribute('data-testid') || at?.tagName || null;
  });

/** Until the box with [selector] has the keyboard, or [ms] has gone: what had it last. */
async function focusedOn(selector, ms = 8000) {
  const stop = Date.now() + ms;
  let last = null;
  while (Date.now() < stop) {
    if (await page.locator(selector).evaluate((box) => box === document.activeElement).catch(() => false)) return { ok: true };
    last = await focused();
    await page.waitForTimeout(150);
  }
  return { ok: false, last };
}

const old = await graphql('query ($w: ID!) { groupChats(workspaceId: $w) { id title } }', { w: WORKSPACE });
for (const one of old.groupChats.filter((each) => each.title.startsWith(PREFIX))) {
  await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: one.id }).catch(() => undefined);
}
const group = (
  await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
    input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}` },
  })
).createGroupChat;

try {
  // A chat, by its address.
  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  const chat = await focusedOn('#chat-composer', 25_000);
  record(chat.ok, `a chat opened puts the cursor in its message box (${chat.last ?? 'the box'})`);

  // A channel, by its address.
  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  const channel = await focusedOn('[data-testid="group-chat-input"]', 25_000);
  record(channel.ok, `a channel opened puts the cursor in its message box (${channel.last ?? 'the box'})`);

  // A chat picked from the list, from a channel: the cursor follows it.
  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => undefined);
  const row = page.locator('a[href^="/chat/"]:not([href*="/group/"])').first();
  if ((await row.count()) > 0) {
    await row.click();
    const picked = await focusedOn('#chat-composer', 15_000);
    record(picked.ok, `a chat picked from the list puts the cursor in its message box (${picked.last ?? 'the box'})`);
  } else {
    console.log('NOTE: no chat in the list to pick; that half was not checked');
  }
} finally {
  await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: group.id }).catch(() => undefined);
}

await finish(browser);
