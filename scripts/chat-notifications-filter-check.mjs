/**
 * The chat page's Notifications tab shows all of them or only the unread, and remembers which (alice #1103), and
 * marks them all as read (alice #1114), which clears the bell's number too.
 *
 * The news is put in the way of the page's own query, one read and one unread, so what is drawn is known.
 */
import { BASE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1280, height: 900 } });
const note = (id, unread) => ({
  id, workspaceId: '1', issueNumber: null, issueTitle: null, taskId: null, taskTitle: null, kind: 'NOTE', actor: `Actor ${id}`,
  says: unread ? 'an unread one' : 'a read one', at: new Date().toISOString(), unread, link: '/chat',
});

let read = false;
let opened = null;
/** Which ones Mark all as read asked for. */
let readChat = null;
/** Set for the part about the number: what the server holds, newest first, instead of the two notes. */
let listed = null;

try {
  await page.route('**/graphql', async (route) => {
    const asked = route.request().postData() ?? '';
    const answer = (data) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) });
    if (asked.includes('readMyNotifications')) {
      read = true;
      readChat = JSON.parse(asked).variables?.chat ?? null;
      return answer({ readMyNotifications: 1 });
    }
    if (asked.includes('readMyNotification(')) {
      opened = JSON.parse(asked).variables.id;
      return answer({ readMyNotification: true });
    }
    // The bell and the tab's badge count by category; the one number is what the page asked for before that.
    if (asked.includes('myNotificationCounts')) {
      if (listed !== null) {
        const chat = listed.filter((one) => one.unread && one.kind === 'NOTE').length;
        const issues = listed.filter((one) => one.unread && one.kind !== 'NOTE').length;
        return answer({ myNotificationCounts: { total: chat + issues, chatMentions: chat, chatMessages: 0, chatMessagesOrMentions: chat, issuesAndTasks: issues } });
      }
      const waiting = read || opened !== null ? 0 : 1;
      return answer({ myNotificationCounts: { total: waiting, chatMentions: waiting, chatMessages: 0, chatMessagesOrMentions: waiting, issuesAndTasks: 0 } });
    }
    if (asked.includes('myNotificationCount')) return answer({ myNotificationCount: read || opened !== null ? 0 : 1 });
    if (asked.includes('myNotifications(')) {
      const wanted = JSON.parse(asked).variables?.chat;
      const all = (listed ?? [note('901', !read && opened === null), note('902', false)]).filter((one) => wanted == null || (one.kind === 'NOTE') === wanted);
      return answer({ latest: all.slice(0, 50), unread: all.filter((one) => one.unread) });
    }
    return route.continue();
  });
  const items = page.getByTestId('chat-sidebar-notification-item');
  const visit = async () => {
    await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('chat-sidebar-tab-notifications').click({ timeout: 25_000 });
    await items.first().waitFor({ timeout: 10_000 });
  };

  await visit();
  record((await items.count()) === 2, `at first it shows all of them (${await items.count()} of 2)`);
  record((await page.getByTestId('chat-notifications-all').getAttribute('aria-pressed')) === 'true', 'with All chosen');
  await page.getByTestId('chat-notifications-unread').click();
  record((await items.count()) === 1 && (await items.first().innerText()).includes('an unread one'), 'Unread leaves only the unread one');
  await page.screenshot({ path: shot('chat-notifications-filter.png'), clip: { x: 0, y: 0, width: 640, height: 500 } });

  await visit();
  record((await items.count()) === 1 && (await page.getByTestId('chat-notifications-unread').getAttribute('aria-pressed')) === 'true', 'and the page opened again still shows only the unread');
  await page.getByTestId('chat-notifications-all').click();
  record((await items.count()) === 2, 'All brings the other back');

  const mark = page.getByTestId('chat-notifications-mark-read');
  const row = await page.evaluate(() => {
    const button = document.querySelector('[data-testid="chat-notifications-mark-read"]')?.getBoundingClientRect();
    const list = document.querySelector('[data-testid="chat-sidebar-notifications"]').getBoundingClientRect();
    const all = document.querySelector('[data-testid="chat-notifications-all"]').getBoundingClientRect();
    return button ? { inside: button.right <= list.right + 1 && button.left >= list.left, sameLine: Math.abs(button.top + button.height / 2 - all.top - all.height / 2) < 3 } : null;
  });
  record(row?.inside === true && row.sameLine, `Mark all as read is beside the filter, inside the list (${JSON.stringify(row)})`);
  await page.screenshot({ path: shot('chat-notifications-mark.png'), clip: { x: 0, y: 0, width: 640, height: 500 } });
  record((await page.getByRole('button', { name: 'Notifications, 1 waiting' }).count()) === 1, 'the bell counts one');
  await mark.click();
  await mark.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
  record((await page.getByRole('button', { name: /Notifications, \d+ waiting/ }).count()) === 0, "pressed, the bell's number is gone at once");
  record((await mark.count()) === 0, 'and the button with nothing left to mark');
  await page.getByTestId('chat-notifications-unread').click();
  record((await items.count()) === 0, 'and Unread is empty');

  // One opened on its own is read too, and says so to the server (alice #1176).
  read = false;
  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('chat-sidebar-tab-notifications').click({ timeout: 25_000 });
  await items.first().waitFor({ timeout: 10_000 });
  await items.first().click();
  await page.waitForTimeout(800);
  record(opened === '901' && (await items.count()) === 0, `pressing one marks it read, and it leaves Unread (${opened})`);
  record((await page.getByRole('button', { name: /Notifications, \d+ waiting/ }).count()) === 0, 'and the bell counts one less');

  // The number on the tab and the list under it are the same news (alice #2080: 5 beside two rows, 3 beside none),
  // and both are about chats alone: an issue's is the bell's (alice #2097).
  const aboutIssue = { ...note('800', true), kind: 'COMMENT', issueNumber: 7, issueTitle: 'The late reply', link: null, says: 'have a look' };
  listed = [note('999', true), aboutIssue, ...Array.from({ length: 60 }, (_, at) => note(String(700 - at), false)), note('100', true)];
  await visit();
  await page.getByTestId('chat-notifications-unread').click();
  const badge = async () => (await page.getByTestId('chat-sidebar-notifications-count').textContent({ timeout: 3_000 }).catch(() => '0')).trim();
  await page.waitForTimeout(500);
  record((await badge()) === '2' && (await items.count()) === 2, `what is counted is listed: one in a chat, and one older than the newest fifty (${await badge()} counted, ${await items.count()} listed)`);
  record(!(await page.getByTestId('chat-sidebar-notifications').innerText()).includes('The late reply'), 'the one on an issue is not in it');
  const bell = () => page.getByRole('button', { name: 'Notifications, 3 waiting' }).count();
  record((await bell()) === 1, 'and is still counted by the bell');
  // The bell's own list holds all three, the issue's among them. Opening it is not done here: that reads them all.
  await page.screenshot({ path: shot('chat-notifications-counted.png'), clip: { x: 0, y: 0, width: 640, height: 500 } });
  // One is read somewhere in the page - a message seen in its channel: the others stay unread.
  listed = listed.map((one) => (one.id === '999' ? { ...one, unread: false } : one));
  await page.evaluate(() => window.dispatchEvent(new Event('orknux:notifications-read')));
  await page.waitForTimeout(800);
  record((await badge()) === '1' && (await items.count()) === 1, `one of them read leaves the other (${await badge()} counted, ${await items.count()} listed)`);
  readChat = null;
  await page.getByTestId('chat-notifications-mark-read').click();
  await page.waitForTimeout(500);
  record(readChat === true, `Mark all as read here asks for the chats' own alone (${JSON.stringify(readChat)})`);
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  await finish(browser);
}
