/**
 * "Open in Orknux" from the file manager: a batch of files becomes a new chat
 * with them attached, and an address asked for while signed out is where
 * signing in goes.
 *
 * The desktop app opens `/chat?open=<batch>` and hands the files over through
 * its bridge, `orknuxDesktop.openedFiles`, once. A browser has no app, so the
 * bridge is stood in here by an init script that answers one batch with two
 * files - the page's half is what is under test; the app's half is
 * desktop/test/opened.test.js.
 *
 * Asserted:
 *  - signed in, the batch's address opens a new chat (a new id in the address),
 *    with both files in the composer, and the address no longer names the batch;
 *  - the bridge was asked once, by the batch's id;
 *  - a file the app could not read is named in words on the page;
 *  - signed out, the same kind of address goes to sign-in, and signing in comes
 *    back to it - the chat is made then. Before this, sign-in went to the
 *    account's home and what the link was for was gone.
 *
 * It leaves the chats it made deleted.
 */
import { BASE, PASSWORD, USER, WORKSPACE, chromium, finish, open, record, shot } from './suite/harness.mjs';

const stamp = Date.now();

/** The app's bridge, as far as this page uses it: one batch, given once. */
function bridge(batch) {
  return `(() => {
    const asked = [];
    let given = false;
    window.__openedAsked = asked;
    window.orknuxDesktop = {
      tabShortcuts() {}, windowShortcuts() {}, recordingKeys() {},
      openedFiles(id) {
        asked.push(id);
        if (id !== ${JSON.stringify(batch)} || given) return Promise.resolve(null);
        given = true;
        const bytes = (text) => new TextEncoder().encode(text);
        return Promise.resolve({
          files: [
            { name: 'harbour notes ${stamp}.md', type: 'text/markdown', bytes: bytes('# Harbour\\nThe ferry leaves at nine.') },
            { name: 'sales q4 ${stamp}.csv', type: 'text/csv', bytes: bytes('a,b\\n1,2\\n') },
          ],
          left: [{ name: 'locked.xlsx', reason: 'it could not be read' }],
        });
      },
    };
  })();`;
}

const made = [];
const { browser, context, page, graphql } = await open();
/*
 * The chats there are before this starts. A chat the check reads off an
 * address counts as its own only when it is not one of them: without the fix, /chat opens
 * the newest existing chat, and a check that deleted what it landed on would
 * delete somebody's conversation.
 */
const seen = (await graphql('{ workspaces(page: 0, size: 500) { content { id } } }')).workspaces.content;
const before = new Set();
for (const one of seen) {
  for (const chat of (await graphql('query($w: ID!) { chatSessions(workspaceId: $w) { id } }', { w: one.id })).chatSessions) before.add(chat.id);
}

async function chatOf(where) {
  const id = new URL(where).pathname.match(/^\/chat\/(\d+)$/)?.[1] ?? null;
  if (id === null || before.has(id)) return null;
  made.push(id);
  return id;
}

async function chips(on) {
  return on.locator('[class*="attachmentName"]').allTextContents();
}

try {
  // Signed in.
  const batch = `b-${stamp}`;
  await context.addInitScript(bridge(batch));
  await page.goto(`${BASE}/chat?open=${batch}`);
  await page.waitForURL(/\/chat\/\d+$/, { timeout: 20_000 }).catch(() => undefined);
  const id = await chatOf(page.url());
  record(id !== null, `the batch opened a new chat, and the address names it rather than the batch (${page.url()})`);
  await page.waitForFunction((count) => document.querySelectorAll('[class*="attachmentName"]').length >= count, 2, { timeout: 15_000 }).catch(() => undefined);
  const attached = await chips(page);
  record(
    attached.includes(`harbour notes ${stamp}.md`) && attached.includes(`sales q4 ${stamp}.csv`),
    `both files are in the composer (${JSON.stringify(attached)})`,
  );
  const asked = await page.evaluate(() => window.__openedAsked);
  record(asked.length === 1 && asked[0] === batch, `the app was asked once, for the batch (${JSON.stringify(asked)})`);
  const said = (await page.locator('[role="alert"]').allTextContents()).join(' ');
  record(said.includes('locked.xlsx'), `the file left out is named (${JSON.stringify(said)})`);
  await page.screenshot({ path: shot('chat-open-files.png') });

  // Signed out: a fresh browser with no session, the same bridge.
  const outBrowser = await chromium.launch();
  const out = await outBrowser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
  });
  const later = `c-${stamp}`;
  await out.addInitScript(bridge(later));
  const outPage = await out.newPage();
  await outPage.goto(`${BASE}/chat?open=${later}`);
  await outPage.waitForURL(/\/login/, { timeout: 15_000 }).catch(() => undefined);
  record(new URL(outPage.url()).pathname === '/login', `signed out, the address goes to sign-in (${outPage.url()})`);
  await outPage.locator('input[name="username"]').fill(USER);
  await outPage.locator('input[type="password"]').fill(PASSWORD);
  await outPage.locator('button[type="submit"]').click();
  await outPage.waitForURL(/\/chat\/\d+$/, { timeout: 20_000 }).catch(() => undefined);
  const outId = await chatOf(outPage.url());
  record(outId !== null && outId !== id, `signing in came back to the batch, which made its own chat (${outPage.url()})`);
  await outPage.waitForFunction(() => document.querySelectorAll('[class*="attachmentName"]').length >= 2, null, { timeout: 15_000 }).catch(() => undefined);
  record((await chips(outPage)).length === 2, 'and its files are in the composer');
  await outBrowser.close();

  // Each batch made one chat and no other: the page's own "start one where there are none" stood aside.
  const after = [];
  for (const one of seen) {
    for (const chat of (await graphql('query($w: ID!) { chatSessions(workspaceId: $w) { id } }', { w: one.id })).chatSessions) {
      if (!before.has(chat.id)) after.push(chat.id);
    }
  }
  record(after.length === made.length, `no chat was made beside the batches' own (${JSON.stringify(after)} new, ${JSON.stringify(made)} theirs)`);
} finally {
  for (const id of made) await graphql('mutation($id: ID!) { deleteChat(id: $id) }', { id }).catch(() => undefined);
}

await finish(browser);
