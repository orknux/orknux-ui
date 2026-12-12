/**
 * A file going up from the chat is seen going up, and a file refused for its
 * size links to the setting that would let it through.
 *
 *   progress - while the upload is on its way, a chip with the file's name, a
 *              spinner and a bar stands where the file will be; it used to be
 *              nothing at all until the file appeared, which for 200 MB is a
 *              minute of a page that looks as if it ignored the pick
 *   link     - "Admin Settings → Attachments" in the refusal is a link, and it
 *              opens the settings at Largest file, marked
 *
 * The upload is answered here - held a few seconds, then kept; then refused
 * with the server's own sentence - so nothing is stored.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const { startChat } = await graphql('mutation($w: ID!) { startChat(input: { workspaceId: $w, title: "zz upload progress" }) { id } }', { w: WORKSPACE });
const chatId = startChat.id;

let refuse = false;
await page.route('**/api/workspaces/*/attachments', async (route) => {
  if (route.request().method() !== 'POST') return route.continue();
  if (refuse) {
    return route.fulfill({
      status: 413,
      contentType: 'application/json',
      body: JSON.stringify({
        message: 'big.csv is 191 MB; uploads are limited to 25 MB - an administrator can raise it in Admin Settings → Attachments',
        code: 'AttachmentTooLarge',
        arguments: { name: 'big.csv', sizeMb: 191, limitMb: 25 },
      }),
    });
  }
  await new Promise((done) => setTimeout(done, 3000));
  return route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ attachments: [{ id: '9901', filename: 'notes.csv', contentType: 'text/csv', sizeBytes: 300000 }] }),
  });
});

try {
  await page.goto(`${BASE}/chat/${chatId}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#chat-composer').waitFor({ timeout: 20_000 }).catch(() => undefined);
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.alloc(300000, 'a') });

  const going = page.getByTestId('chat-upload');
  const seen = await going.first().waitFor({ timeout: 2000 }).then(() => true, () => false);
  record(seen, 'progress: a chip stands for the file while it goes up');
  if (seen) {
    const said = await going.first().innerText();
    record(said.includes('notes.csv'), `progress: it names the file (${said.replace(/\s+/g, ' ')})`);
    const bar = await going.first().getByRole('progressbar').getAttribute('aria-valuenow').catch(() => null);
    record(bar !== null, `progress: it has a bar saying how far (${bar}%)`);
  }
  const done = await page.locator('[class*="_attachment_"]', { hasText: 'notes.csv' }).filter({ hasNot: page.getByRole('progressbar') }).first()
    .waitFor({ timeout: 8000 }).then(() => true, () => false);
  record(done && (await going.count()) === 0, 'progress: once kept, the file is an ordinary chip and the bar is gone');

  refuse = true;
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.alloc(1000, 'b') });
  const link = page.getByTestId('said-setting-link');
  const linked = await link.first().waitFor({ timeout: 5000 }).then(() => true, () => false);
  record(linked, 'link: the setting the refusal names is a link');
  if (linked) {
    await link.first().click();
    await page.waitForURL(/\/admin\/settings/, { timeout: 10_000 }).catch(() => undefined);
    record(new URL(page.url()).hash === '#attachment-max-file-size-mb', `link: it opens the settings at Largest file (${new URL(page.url()).hash})`);
    const marked = await page.locator('[data-linked="true"] #attachment-max-file-size-mb').waitFor({ timeout: 10_000 }).then(() => true, () => false);
    record(marked, 'link: Largest file is marked there');
    const inView = await page.locator('#attachment-max-file-size-mb').evaluate((one) => {
      const box = one.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= window.innerHeight;
    }).catch(() => false);
    record(inView, 'link: and scrolled into view');
  }
} finally {
  await graphql('mutation($id: ID!) { deleteChat(id: $id) }', { id: chatId }).catch(() => undefined);
}

await finish(browser);
