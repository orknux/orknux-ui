/**
 * An error under the chat that only said the server could not be reached
 * clears itself once the server answers again.
 *
 * A server restarting answers 502 to whatever the page asks meanwhile, and the
 * line stayed under the composer over a chat that was working again until the
 * next message was sent. Now the page asks every few seconds whether the
 * server is back and clears the line when it is. An error that says something
 * else - a refusal - stays, because waiting does not change it.
 *
 * A connection that broke is said in a sentence of the client's own - "The
 * server could not be reached, or the connection to it broke before it
 * answered." - which the page did not recognise, so that one never cleared. The failures
 * are canned onto the chats query; nothing is written.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

let failChats = 502;
let serverDown = true;

await page.route('**/api/client/compatibility**', async (route) => {
  if (serverDown) return route.fulfill({ status: 502, body: 'Bad Gateway' });
  return route.continue();
});
await page.route('**/graphql', async (route) => {
  const body = route.request().postData() ?? '';
  if (failChats !== 0 && body.includes('chatSessions(')) {
    const status = failChats;
    failChats = 0;
    if (status === 'dropped') return route.abort('failed');
    return route.fulfill({ status, contentType: 'text/plain', body: 'nope' });
  }
  return route.continue();
});

const banner = page.locator('p[role="alert"]', { hasText: 'Request failed with status' });

try {
  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  const shown = await banner.first().waitFor({ timeout: 20_000 }).then(() => true, () => false);
  record(shown, 'a 502 on loading the chats is said under the chat');

  await page.waitForTimeout(6_000);
  record((await banner.count()) === 1, 'while the server is still not answering, it stays');

  serverDown = false;
  const cleared = await banner.first().waitFor({ state: 'detached', timeout: 12_000 }).then(() => true, () => false);
  record(cleared, 'once the server answers again, it clears by itself');

  failChats = 'dropped';
  serverDown = true;
  const dropped = page.locator('p[role="alert"]', { hasText: 'could not be reached' });
  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  record(await dropped.first().waitFor({ timeout: 20_000 }).then(() => true, () => false), 'a dropped connection is said under the chat');
  serverDown = false;
  record(
    await dropped.first().waitFor({ state: 'detached', timeout: 12_000 }).then(() => true, () => false),
    'and it clears by itself too, once the server answers',
  );

  failChats = 400;
  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  await banner.first().waitFor({ timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(9_000);
  record((await banner.first().innerText().catch(() => '')).includes('status 400'), 'an error waiting does not change stays');
} catch (cause) {
  record(false, `the check stopped: ${cause instanceof Error ? cause.message : String(cause)}`);
} finally {
  await page.unroute('**/graphql').catch(() => {});
  await page.unroute('**/api/client/compatibility**').catch(() => {});
}

await finish(browser);
