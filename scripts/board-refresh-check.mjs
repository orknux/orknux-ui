/**
 * A board reads itself again on its own, every 5 seconds unless chosen
 * otherwise, and has a Refresh by hand - agents move issues while it is open.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';
import { aBoard } from './suite/board.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const board = await aBoard(graphql, WORKSPACE);
await page.goto(`${BASE}/workspace/${WORKSPACE}/issues/boards?board=${board.id}`, { waitUntil: 'domcontentloaded' });
const title = page.getByTestId('board-title');
await title.waitFor({ timeout: 20_000 }).catch(() => undefined);
const refresh = page.getByTestId('board-refresh');
if (!(await refresh.waitFor({ timeout: 10_000 }).then(() => true, () => false))) {
  record(false, 'a board has a Refresh button (none - is there a board in this workspace?)');
} else {
  const auto = page.locator('[aria-label="Refresh automatically"]').first();
  const shown = ((await auto.innerText().catch(() => '')) || '').trim();
  record(/5\s*s/.test(shown), `Auto reads 5s on a first visit (${JSON.stringify(shown)})`);
  const asked = page.waitForRequest((r) => r.url().includes('/graphql') && /issueBoard\b|issueBoard\(/.test(r.postData() ?? ''), { timeout: 5_000 }).then(() => true, () => false);
  await refresh.click();
  record(await asked, 'pressing Refresh reads the board again');
}
await board.remove();
await finish(browser);
