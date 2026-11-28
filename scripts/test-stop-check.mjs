/**
 * A Test button that is waiting can be stopped.
 *
 * A box at an address that never answers held "Testing…" until a timeout
 * nobody on the page chose, with the button dead. Now the button, pressed
 * again while it waits, gives up: the request is abandoned in the browser,
 * the button reads Test again, and no error is shown for a test the person
 * stopped themselves.
 *
 * The server is not what is being tried, so the test's request is held
 * unanswered by the browser rather than sent to a host that hangs - which is
 * also what keeps the check off the network. Nothing is saved.
 */
import { BASE, open, record, drawn, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

let held = 0;
let abandoned = 0;
await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  if (!body.includes('testBoxConnection')) return route.continue();
  held += 1;
  // Never answered: the only way this request ends is the page giving up on it.
});
page.on('requestfailed', (request) => {
  if ((request.postData() ?? '').includes('testBoxConnection')) abandoned += 1;
});

await page.goto(`${BASE}/admin/boxes/new`, { waitUntil: 'domcontentloaded' });
record(await drawn(page, 'a new box'), 'the new box form opens');
await page.locator('#box-address').first().fill('http://test-stop-check.invalid:8090');

const button = page.locator('[data-box-test]');
await button.click();
await page.waitForTimeout(300);
record(held === 1, 'the test was asked for');
const waiting = (await button.textContent())?.trim();
record(waiting === 'Stop testing', `while it waits the button offers to stop it (${waiting})`);
record(await button.isEnabled(), 'and can be pressed');

await button.click();
await page.waitForTimeout(500);
const after = (await button.textContent())?.trim();
record(after === 'Test connection', `stopped, it reads Test connection again (${after})`);
record(abandoned === 1, 'the request was abandoned, not left open');
record((await page.locator('[role="alert"]').count()) === 0, 'and no error is shown for a test the person stopped');

await finish(browser);
