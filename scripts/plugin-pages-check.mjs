/**
 * A page a plugin adds: listed in its section's menu and drawn in the
 * interface's own card - heading, description, whose it is - with the plugin's
 * HTML in a frame that grows with what it holds, answers `orknux.call` through
 * the plugin's `handle`, saves a file through `orknux.download`, and can reach
 * nothing by itself. An Admin page is listed under Admin. Both are found by
 * Quick actions, as every built-in page is.
 *
 * Loads a scratch plugin and unloads it again; `alone`, since a loaded plugin's
 * pages are in every workspace's menu while it is in.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

/** Nobody's plugin is called this. The sweep is by key. */
const KEY = 'zzpagescratch';

const BOARD = `
<h2 id="heading">Scratch board</h2>
<button id="ask">Ask</button> <button id="save">Save</button>
<p id="answer"></p><p id="net"></p><p id="cookie"></p>
<div style="height:640px"></div>
<p id="bottom">the end</p>
<script>
  document.getElementById('ask').onclick = async () => {
    const answer = await orknux.call('double', { n: 21 });
    document.getElementById('answer').textContent = 'answered ' + answer.doubled + ' in ' + answer.workspace;
  };
  document.getElementById('save').onclick = () => orknux.download({ filename: 'scratch.txt', base64: btoa('hello'), contentType: 'text/plain' });
  fetch('/graphql', { method: 'POST' }).then(() => { document.getElementById('net').textContent = 'reached'; },
    () => { document.getElementById('net').textContent = 'blocked'; });
  try { document.getElementById('cookie').textContent = 'cookie:' + document.cookie; }
  catch (e) { document.getElementById('cookie').textContent = 'no cookie'; }
</script>`;

const SOURCE = `export default class Scratch extends OrknuxPlugin {
  id() { return '${KEY}'; }
  apiVersion() { return 1; }
  pages() {
    return [
      { name: 'board', title: 'Scratch Board', description: 'A page the scratch plugin adds.', perspective: 'Flow',
        render: () => ${JSON.stringify(BOARD)},
        handle: (call, context) => ({ doubled: call.data.n * 2, workspace: context.workspaceId }) },
      { name: 'setup', title: 'Scratch Setup', perspective: 'Admin', render: () => '<p id="admin">for administrators</p>' },
    ];
  }
}
`;

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const unloadMine = async () => {
  const { plugins } = await graphql(`query { plugins { id key } }`);
  const mine = plugins.find((one) => one.key === KEY);
  if (mine === undefined) return false;
  await graphql(`mutation ($id: ID!) { unloadPlugin(id: $id) }`, { id: mine.id });
  return true;
};

if (await unloadMine()) console.log('NOTE: swept a scratch plugin from an earlier run');

try {
  const loaded = await page.request.post(`${BASE}/api/plugins`, {
    multipart: { file: { name: `${KEY}.js`, mimeType: 'text/javascript', buffer: Buffer.from(SOURCE, 'utf8') } },
  });
  record(loaded.ok(), `the scratch plugin loads (${loaded.status()})`);

  // Into Flow, where the page is listed, and through its menu entry.
  await page.goto(`${BASE}/workspace/${WORKSPACE}`, { waitUntil: 'domcontentloaded' });
  const entry = page.locator('nav a', { hasText: 'Scratch Board' }).first();
  await entry.waitFor({ timeout: 15_000 }).catch(() => undefined);
  record((await entry.count()) === 1, 'Flow\'s menu lists the plugin\'s page');
  await entry.click().catch(() => undefined);
  await page.waitForURL(`**/workspace/${WORKSPACE}/plugin-pages/flow/${KEY}/board`, { timeout: 10_000 }).catch(() => undefined);
  record(page.url().endsWith(`/workspace/${WORKSPACE}/plugin-pages/flow/${KEY}/board`), `the entry opens the page (${page.url()})`);

  const card = page.getByTestId('plugin-page');
  await card.waitFor({ timeout: 10_000 });
  // Counted once the page is drawn: until then the menu is the page it was opened from.
  const marked = await page.locator('a[aria-current="page"]', { hasText: 'Scratch Board' }).count();
  const unmarked = await page.locator('a:not([aria-current="page"])', { hasText: 'Scratch Board' }).count();
  record(marked >= 1 && unmarked === 0, `the entry is marked as the page open (${marked} marked, ${unmarked} not)`);
  record((await card.locator('h1').textContent()) === 'Scratch Board', 'the card is headed with the page\'s title');
  record(((await card.textContent()) ?? '').includes('A page the scratch plugin adds.'), 'and says its description under it');
  record(/From the .+ plugin/.test((await card.textContent()) ?? ''), 'and whose page it is');

  const frame = page.frameLocator('[data-testid="plugin-page-frame"]');
  await frame.locator('#heading').waitFor({ timeout: 10_000 });
  record((await frame.locator('#heading').textContent()) === 'Scratch board', 'the plugin\'s HTML is drawn inside the card');

  // As tall as what it holds: the frame grows to the bottom of its document rather than scrolling inside itself.
  await page.waitForFunction(() => (document.querySelector('[data-testid="plugin-page-frame"]')?.getBoundingClientRect().height ?? 0) > 640, null, { timeout: 5_000 }).catch(() => undefined);
  const height = await page.getByTestId('plugin-page-frame').evaluate((one) => one.getBoundingClientRect().height);
  record(height > 640, `the frame grows with what it holds (${Math.round(height)}px)`);

  // Nothing of its own: no API, and no cookie.
  await frame.locator('#net:not(:empty)').waitFor({ timeout: 5_000 }).catch(() => undefined);
  record((await frame.locator('#net').textContent()) === 'blocked', `the page reaches no API by itself (${await frame.locator('#net').textContent()})`);
  const cookie = await frame.locator('#cookie').textContent();
  record(cookie === 'no cookie' || cookie === 'cookie:', `and holds no cookie (${cookie})`);

  await frame.locator('#ask').click();
  await frame.locator('#answer:not(:empty)').waitFor({ timeout: 10_000 }).catch(() => undefined);
  record((await frame.locator('#answer').textContent()) === `answered 42 in ${WORKSPACE}`, `orknux.call is answered by the plugin's handle, in this workspace (${await frame.locator('#answer').textContent()})`);

  const download = page.waitForEvent('download', { timeout: 10_000 }).catch(() => null);
  await frame.locator('#save').click();
  const saved = await download;
  record(saved?.suggestedFilename() === 'scratch.txt', `orknux.download saves the file it names (${saved?.suggestedFilename()})`);

  // Quick actions finds both, as it finds every built-in page, and opens them.
  // From somewhere else, so arriving is the row's doing.
  await page.goto(`${BASE}/workspace/${WORKSPACE}`, { waitUntil: 'domcontentloaded' });
  const box = page.locator('input[aria-label="Quick actions"]');
  await box.waitFor({ timeout: 15_000 });
  async function found(typed) {
    await box.click();
    await box.fill(typed);
    const row = page.locator('ul[role="listbox"] [role="option"]', { hasText: typed }).first();
    await row.waitFor({ timeout: 5_000 }).catch(() => undefined);
    return row;
  }
  const boardRow = await found('Scratch Board');
  record((await boardRow.count()) === 1, 'Quick actions finds the plugin\'s page by its title');
  await boardRow.click().catch(() => undefined);
  await page.waitForURL(`**/plugin-pages/flow/${KEY}/board`, { timeout: 10_000 }).catch(() => undefined);
  record(page.url().endsWith(`/workspace/${WORKSPACE}/plugin-pages/flow/${KEY}/board`), `and opens it (${page.url()})`);
  const setupRow = await found('Scratch Setup');
  record((await setupRow.count()) === 1, 'Quick actions finds the plugin\'s Admin page too, for an administrator');
  await page.keyboard.press('Escape');

  // The Admin page, under Admin.
  await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  const admin = page.locator('nav a', { hasText: 'Scratch Setup' }).first();
  await admin.waitFor({ timeout: 15_000 }).catch(() => undefined);
  record((await admin.count()) === 1, 'Admin\'s menu lists the plugin\'s Admin page');
  await admin.click().catch(() => undefined);
  await page.frameLocator('[data-testid="plugin-page-frame"]').locator('#admin').waitFor({ timeout: 10_000 }).catch(() => undefined);
  record((await page.frameLocator('[data-testid="plugin-page-frame"]').locator('#admin').count()) === 1, 'and it opens there');
} finally {
  await unloadMine();
}

await browser.close();
finish();
