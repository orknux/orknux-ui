/**
 * A channel scrolled up to read older messages stays where the reader put it when something new
 * arrives; one at the end is kept at the end; and what the reader sends themselves is followed down.
 *
 * alice, rc.13: "When I scroll up channel and read old messages, then once new message arrives...
 * then I'm automatically scrolled down". Every arrival pinned the log back to its end, whoever said it.
 *
 * Forty messages are said first so the log scrolls; the new ones are said over GraphQL, which the
 * page hears through the channel's stream as it hears anybody else. No model.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzScrollHold';
const stamp = Date.now();
const { browser, page, graphql } = await open({ viewport: { width: 1280, height: 800 } });

async function sweep() {
  const found = await graphql('query ($w: ID!) { groupChats(workspaceId: $w) { id title } }', { w: WORKSPACE });
  for (const old of found.groupChats.filter((one) => one.title.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

const LOG = '[data-testid="group-chat-messages"]';
const where = () =>
  page.evaluate((selector) => {
    const log = document.querySelector(selector);
    if (!log) return null;
    return { top: Math.round(log.scrollTop), gap: Math.round(log.scrollHeight - log.scrollTop - log.clientHeight), count: document.querySelectorAll('[data-testid="group-chat-message"]').length };
  }, LOG);

try {
  await sweep();
  const id = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}` },
    })
  ).createGroupChat.id;
  const say = (text) => graphql('mutation ($id: ID!, $t: String!) { sendGroupChatMessage(id: $id, text: $t) { index } }', { id, t: text });
  for (let n = 1; n <= 40; n += 1) await say(`older message ${n}\nwith a second line, so the log is tall`);

  await page.goto(`${BASE}/chat/group/${id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="group-chat-message"]').length >= 40, null, { timeout: 25_000 });
  await page.waitForTimeout(800);
  const opened = await where();
  record(opened !== null && opened.gap <= 2, `the channel opens at its end (${JSON.stringify(opened)})`);

  // At the end, an arrival keeps the reader at the end.
  await say(`arrives at the end ${stamp}`);
  await page.waitForFunction((want) => document.querySelectorAll('[data-testid="group-chat-message"]').length >= want, 41, { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(600);
  const followed = await where();
  record(followed !== null && followed.count >= 41 && followed.gap <= 2, `at the end, a new message is followed (${JSON.stringify(followed)})`);

  // Scrolled up with the wheel, as a reader does, an arrival leaves them where they are.
  // Over the log itself: its first message is far above the window by now.
  const box = await page.locator(LOG).boundingBox();
  await page.mouse.move((box?.x ?? 400) + (box?.width ?? 400) / 2, (box?.y ?? 300) + (box?.height ?? 300) / 2);
  for (let n = 0; n < 6; n += 1) {
    await page.mouse.wheel(0, -600);
    await page.waitForTimeout(80);
  }
  await page.waitForTimeout(400);
  const reading = await where();
  record(reading !== null && reading.gap > 400, `the reader scrolled up to older messages (${JSON.stringify(reading)})`);
  await say(`arrives while reading ${stamp}`);
  await page.waitForFunction((want) => document.querySelectorAll('[data-testid="group-chat-message"]').length >= want, 42, { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  const held = await where();
  await page.screenshot({ path: shot('group-chat-scroll-hold.png') });
  record(held !== null && held.count >= 42, `the new message arrived (${held?.count})`);
  record(held !== null && reading !== null && Math.abs(held.top - reading.top) <= 2, `and the reader was left where they were reading (${reading?.top} -> ${held?.top})`);

  // What the reader sends themselves is followed down, from wherever they were.
  const input = page.locator('[data-testid="group-chat-input"]');
  await input.click();
  await input.fill(`my own ${stamp}`);
  await page.keyboard.press('Enter');
  await page.waitForFunction((want) => document.querySelectorAll('[data-testid="group-chat-message"]').length >= want, 43, { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  const sent = await where();
  record(sent !== null && sent.count >= 43 && sent.gap <= 2, `one's own message is followed to the end (${JSON.stringify(sent)})`);

  // A notification of a message in the channel already open goes to it, and again when it is pressed again (alice #1176).
  await page.route('**/graphql', async (route) => {
    const asked = route.request().postData() ?? '';
    if (asked.includes('readMyNotification(')) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { readMyNotification: true } }) });
    if (!asked.includes('myNotifications(')) return route.continue();
    const note = { id: '9001', workspaceId: WORKSPACE, issueNumber: null, issueTitle: null, taskId: null, taskTitle: null, kind: 'NOTE', actor: 'Somebody', says: 'mentioned you', at: new Date().toISOString(), unread: true, link: `/chat/group/${id}?message=3` };
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { latest: [note], unread: [note] } }) });
  });
  await page.getByTestId('chat-sidebar-tab-notifications').click();
  const note = page.getByTestId('chat-sidebar-notification-item').first();
  const inSight = () => page.evaluate((selector) => {
    const log = document.querySelector(selector).getBoundingClientRect();
    const row = document.querySelector('[data-testid="group-chat-message"][data-index="3"]').getBoundingClientRect();
    return row.top >= log.top && row.bottom <= log.bottom;
  }, LOG);
  const before = await inSight();
  await note.click();
  await page.waitForTimeout(1500);
  record(!before && (await inSight()), 'a notification pressed in the channel it is about scrolls to its message');
  await page.mouse.move((box?.x ?? 400) + (box?.width ?? 400) / 2, (box?.y ?? 300) + (box?.height ?? 300) / 2);
  for (let n = 0; n < 8; n += 1) await page.mouse.wheel(0, 900);
  await page.waitForTimeout(500);
  const gone = await inSight();
  await note.click();
  await page.waitForTimeout(1500);
  record(!gone && (await inSight()), 'and so does pressing it a second time');
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  await sweep().catch(() => undefined);
  await finish(browser);
}
