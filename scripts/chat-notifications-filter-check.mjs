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

try {
  await page.route('**/graphql', async (route) => {
    const asked = route.request().postData() ?? '';
    const answer = (data) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) });
    if (asked.includes('readMyNotifications')) {
      read = true;
      return answer({ readMyNotifications: 1 });
    }
    if (asked.includes('readMyNotification(')) {
      opened = JSON.parse(asked).variables.id;
      return answer({ readMyNotification: true });
    }
    // The bell and the tab's badge count by category; the one number is what the page asked for before that.
    if (asked.includes('myNotificationCounts')) {
      const waiting = read || opened !== null ? 0 : 1;
      return answer({ myNotificationCounts: { total: waiting, chatMentions: waiting, chatMessages: 0, chatMessagesOrMentions: waiting, issuesAndTasks: 0 } });
    }
    if (asked.includes('myNotificationCount')) return answer({ myNotificationCount: read || opened !== null ? 0 : 1 });
    if (asked.includes('myNotifications(')) return answer({ myNotifications: [note('901', !read && opened === null), note('902', false)] });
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
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  await finish(browser);
}
