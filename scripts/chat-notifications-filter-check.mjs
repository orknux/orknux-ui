/**
 * The chat page's Notifications tab shows all of them or only the unread, and remembers which (alice #1103).
 *
 * The news is put in the way of the page's own query, one read and one unread, so what is drawn is known.
 */
import { BASE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1280, height: 900 } });
const note = (id, unread) => ({
  id, workspaceId: '1', issueNumber: null, issueTitle: null, taskId: null, taskTitle: null, kind: 'NOTE', actor: `Actor ${id}`,
  says: unread ? 'an unread one' : 'a read one', at: new Date().toISOString(), unread, link: '/chat',
});

try {
  await page.route('**/graphql', async (route) => {
    if (!(route.request().postData() ?? '').includes('myNotifications(')) return route.continue();
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { myNotifications: [note('901', true), note('902', false)] } }) });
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
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  await finish(browser);
}
