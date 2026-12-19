/**
 * The chat's composer and list, drawn as they should be.
 *
 * - A picture pasted into the box is attached the way an uploaded one is. It
 *   could only be uploaded through the menu, so a screenshot had to be saved to
 *   a file first.
 * - The "+" menu opens above the button on one line. A sweep for the 32px row
 *   button had restyled it by its shape, and "Upload files" wrapped inside a
 *   32px box hanging over the input.
 * - A chat's row in the list is its title. The same speech bubble on every row
 *   said nothing and cost the title its room.
 *
 * The upload is stubbed, so nothing is stored.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });

const uploads = [];
await page.route('**/api/workspaces/*/attachments', async (route) => {
  if (route.request().method() !== 'POST') return route.continue();
  uploads.push(route.request().postDataBuffer()?.length ?? 0);
  const n = uploads.length;
  return route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ attachments: [{ id: `pasted-${n}`, filename: `pasted-${n}.png`, contentType: 'image/png', sizeBytes: 68 }] }),
  });
});

await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
const composer = page.locator('#chat-composer');
await composer.waitFor({ state: 'visible', timeout: 20_000 });
await page.waitForTimeout(800);

/* ---- the list ---- */
const rows = await page.evaluate(() =>
  [...document.querySelectorAll('[class*="_sessionButton_"]')].filter((row) => row.getAttribute('data-testid') !== 'group-chat-row').slice(0, 8).map((button) => {
    /*
     * What the row starts with: its title, or on a pinned chat the dot that
     * says so - kept on purpose when the icon went ("A pinned one keeps its
     * dot, which does"), so its title starts past the dot and not at the
     * padding. The dot is not an icon (no img, no svg), and it is what has to
     * start at the padding there; a developer's database with a pinned chat
     * failed this on a title 30px in while nothing had changed.
     */
    /*
     * Since 1.5.8 a row starts with small faces of who the chat is with - the person asked for them - so the
     * generic icon this used to forbid is still forbidden, but the faces are the row's first thing instead of
     * its title.
     */
    const title = button.querySelector('[class*="_sessionTitle_"]');
    const faces = button.querySelector('[data-testid="chat-row-faces"]');
    const first = button.querySelector('[class*="_pinDot_"]') ?? faces ?? title;
    const outside = [...button.querySelectorAll('img, svg')].filter((one) => faces === null || !faces.contains(one));
    return {
      images: outside.length,
      faces: faces !== null,
      offset: first ? Math.round(first.getBoundingClientRect().left - button.getBoundingClientRect().left) : null,
      height: Math.round(button.getBoundingClientRect().height),
    };
  }),
);
record(rows.length > 0 && rows.every((one) => one.images === 0 && one.faces), `a chat's row draws who it is with, and no other icon (${JSON.stringify(rows.map((one) => [one.faces, one.images]))})`);
record(
  rows.length > 0 && rows.every((one) => one.offset !== null && one.offset <= 16),
  `and its faces, or a pinned chat's dot, start at the row's padding (${JSON.stringify(rows.map((one) => one.offset))})`,
);

/* ---- the "+" menu ---- */
const add = page.getByRole('button', { name: 'Add to this message' });
if ((await add.count()) === 0) {
  record(false, 'the open chat offers no "+" - attachments are off for its model, so nothing here can be checked');
  await finish(browser);
}
const centres = await page.evaluate(() => {
  const button = document.querySelector('button[aria-label="Add to this message"]');
  const input = document.querySelector('#chat-composer');
  const a = button.getBoundingClientRect();
  const b = input.getBoundingClientRect();
  return { button: a.top + a.height / 2, input: b.top + b.height / 2 };
});
record(Math.abs(centres.button - centres.input) <= 2, `the "+" sits level with the box (${JSON.stringify(centres)})`);
await add.click();
const item = page.getByRole('menuitem', { name: 'Upload files' });
await item.waitFor({ timeout: 3_000 }).catch(() => {});
const menu = await page.evaluate(() => {
  const item = [...document.querySelectorAll('[role="menuitem"]')].find((one) => one.textContent?.trim() === 'Upload files');
  const button = document.querySelector('button[aria-label="Add to this message"]');
  if (!item || !button) return null;
  const a = item.getBoundingClientRect();
  const b = button.getBoundingClientRect();
  return { height: Math.round(a.height), bottom: Math.round(a.bottom), buttonTop: Math.round(b.top) };
});
record(menu !== null && menu.height < 40, `"Upload files" is one line (${menu?.height}px tall)`);
record(menu !== null && menu.bottom <= menu.buttonTop, `and the menu opens above the button, clear of the box (${JSON.stringify(menu)})`);
await page.keyboard.press('Escape');
await add.click().catch(() => {});

/* ---- pasting a picture ---- */
const before = await page.locator('[class*="_attachment_"]').count();
await composer.click();
await composer.evaluate((box) => {
  // A 1x1 PNG.
  const bytes = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
    (c) => c.charCodeAt(0),
  );
  const transfer = new DataTransfer();
  transfer.items.add(new File([bytes], 'screenshot.png', { type: 'image/png' }));
  transfer.items.add(new File([bytes], 'second.png', { type: 'image/png' }));
  box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
});
await page.waitForTimeout(1_000);
const after = await page.locator('[class*="_attachment_"]').count();
/* One file a request, since f2dcc7ab: a request is then never larger than its file, which is what the server's multipart cap is sized for. */
record(uploads.length === 2, `both pasted pictures are uploaded, one request each (${uploads.length} requests)`);
record(after > before, `and it is drawn as an attachment, as an uploaded one is (${before} then ${after})`);

/* A picture on its own is a message: Send is offered with nothing typed. */
await composer.fill('');
const send = page.locator('form:has(#chat-composer) button[type="submit"]');
record((await composer.inputValue()) === '' && (await send.isEnabled()), 'with only an attachment and no text, Send can be pressed');

/* Pasting text is still pasting text. */
const draft = await composer.inputValue();
await composer.evaluate((box) => {
  const transfer = new DataTransfer();
  transfer.setData('text/plain', 'just words');
  box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
});
await page.waitForTimeout(300);
record(uploads.length === 2, `pasting text uploads nothing (${uploads.length} requests, the pictures' two)`);
record((await composer.inputValue()) === draft, 'and the page does not take it over');

/* A command typed in the box is marked as one: "/goal ..." read as plain words before. */
await composer.fill('/goal all changes are implemented and tested');
await composer.press('End');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
const marked = await page.locator('[data-composer-command]').allInnerTexts().catch(() => []);
record(marked.length === 1 && marked[0] === '/goal', `a slash command in the box is highlighted (${JSON.stringify(marked)})`);
await composer.fill('/usr/local is a path');
await page.waitForTimeout(200);
record((await page.locator('[data-composer-command]').count()) === 0, 'and a path that is no command is not');
await composer.fill('');

await finish(browser);
