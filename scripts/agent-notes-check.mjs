/**
 * What an agent tells a person with notify_person, and where it reaches them.
 *
 *   bell    - a note reads "a note for you", carries the agent's message and
 *             the agent's name, and opens the chat it came from
 *   devices - Preferences -> Notifications offers "On your devices", with the
 *             switch for this browser (localhost is a secure context, so a
 *             browser here can be offered it)
 *
 * The note is canned onto the bell's list; nothing is written, and push is
 * not switched on - that needs a push service the check cannot reach.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 900 } });

const NOTE = {
  id: '990001', workspaceId: WORKSPACE, issueNumber: null, issueTitle: null, taskId: null, taskTitle: null,
  kind: 'NOTE', actor: 'Helper', says: 'Time to call the supplier.', at: new Date().toISOString(), unread: true, link: '/chat/12345',
};
await page.route('**/graphql', async (route) => {
  const sent = route.request().postData() ?? '';
  if (sent.includes('myNotifications(')) {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { latest: [NOTE], unread: [NOTE] } }) });
  }
  if (sent.includes('myNotificationCount')) {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { myNotificationCount: 1 } }) });
  }
  return route.continue();
});

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/issues`, { waitUntil: 'domcontentloaded' });
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await bell.waitFor({ timeout: 20_000 });
  await bell.click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await panel.waitFor({ timeout: 10_000 });
  const row = panel.locator('a', { hasText: 'Time to call the supplier.' });
  const shown = await row.first().waitFor({ timeout: 10_000 }).then(() => true, () => false);
  record(shown, 'bell: the note is listed with the agent\'s message');
  if (shown) {
    const said = (await row.first().innerText()).replace(/\s+/g, ' ');
    record(said.toLowerCase().includes('a note for you') && said.includes('Helper'), `bell: it says it is a note, and from whom (${said})`);
    record((await row.first().getAttribute('href')) === '/chat/12345', `bell: it opens the chat it came from (${await row.first().getAttribute('href')})`);
  }
  await page.keyboard.press('Escape');

  await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  const devices = page.getByTestId('push-settings');
  const drawn = await devices.waitFor({ timeout: 20_000 }).then(() => true, () => false);
  record(drawn, 'devices: Preferences -> Notifications has "On your devices"');
  if (drawn) {
    const offered = await page.getByTestId('push-on').count() + (await page.getByTestId('push-off').count());
    const unsupported = await page.getByTestId('push-unsupported').count();
    record(offered === 1 || unsupported === 1, `devices: it offers this browser's switch, or says why it cannot (${offered}/${unsupported})`);
  }
} finally {
  await page.unroute('**/graphql').catch(() => {});
}

await finish(browser);
