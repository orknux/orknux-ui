/**
 * The Tasks list refreshes itself every 5 seconds unless somebody chose
 * otherwise: it is the page people keep open while agents work, and with
 * Auto off a task that needed them sat there unseen.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 900 } });
// A fresh browser has no choice stored, so what shows is the page's default.
await page.goto(`${BASE}/workspace/${WORKSPACE}/tasks`, { waitUntil: 'domcontentloaded' });
const auto = page.getByRole('button', { name: /Refresh automatically/ }).or(page.locator('[aria-label="Refresh automatically"]')).first();
await auto.waitFor({ timeout: 20_000 });
const shown = ((await auto.innerText().catch(() => '')) || (await auto.inputValue().catch(() => ''))).trim();
record(/5\s*s/.test(shown), `Auto reads 5s on a first visit (${JSON.stringify(shown)})`);
// And a Refresh by hand beside it, which reads the list again when pressed.
const button = page.getByTestId('tasks-refresh');
record((await button.count()) === 1, 'a Refresh button sits beside Auto');
if ((await button.count()) === 1) {
  const asked = page.waitForRequest((request) => request.url().includes('/graphql') && /workspaceTasks|tasks\(/.test(request.postData() ?? ''), { timeout: 5_000 }).then(() => true, () => false);
  await button.click();
  record(await asked, 'pressing it reads the list again');
}
await finish(browser);
