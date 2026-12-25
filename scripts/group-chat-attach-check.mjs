/**
 * Pictures and files attached to a channel message (issue #44), as a one-to-one chat takes them.
 *
 * - The composer has a + button whose menu uploads files; a pasted picture (Ctrl+V) is attached the same way, and so
 *   is a file dropped on the channel.
 * - What is attached shows as a row above the box before sending - a thumbnail for a picture, a name and size for a
 *   file - each with a cross that takes it off again (and back out of the server's store).
 * - Sent, the picture is DRAWN in the message, measured: loaded (naturalWidth > 0), a thumbnail inside the message's
 *   column, not a broken-image icon. Clicking it opens the viewer over the channel showing the full picture.
 * - Another file is a chip that downloads. A message may be a picture alone.
 * - Another member sees the picture live, and fetches it; somebody outside the channel is refused (a 404).
 *
 * Makes its own channel and its own second person, as group-chat-reply-check does, and posts into nothing else. No
 * model. The second person is left with no role and an unknown password.
 */
import { BASE, USER, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const PREFIX = 'zzAttach';
const MATE = 'zzattachmate';
const MATE_NAME = 'Attach Mate';
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;
const stamp = Date.now();

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

async function sweep() {
  const found = await graphql('query ($w: ID!) { groupChats(workspaceId: $w) { id title } }', { w: WORKSPACE });
  for (const old of found.groupChats.filter((one) => one.title.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteGroupChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

async function person() {
  const roles = (await graphql('{ roles { id builtin } }')).roles.filter((one) => one.builtin).map((one) => one.id);
  const held = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: MATE })).users.find((one) => one.username === MATE);
  let id = held?.id;
  if (id !== undefined) {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id, input: { displayName: MATE_NAME, roleIds: roles } });
  } else {
    id = (await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', { input: { username: MATE, displayName: MATE_NAME, roleIds: roles } })).createUser.id;
  }
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id, p: MATE_PASSWORD });
  return id;
}

async function until(what, ms) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await what().catch(() => false)) return true;
    await page.waitForTimeout(200);
  }
  return false;
}

/** A real PNG of a known size, drawn in the page, as a screenshot would be: a coloured block with a stripe. */
const PICTURE = { width: 320, height: 180 };
const makePicture = (on, name) =>
  on.evaluateHandle(
    async ({ width, height, name }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const draw = canvas.getContext('2d');
      draw.fillStyle = '#3b82f6';
      draw.fillRect(0, 0, width, height);
      draw.fillStyle = '#f59e0b';
      draw.fillRect(0, height / 2 - 10, width, 20);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      const data = new DataTransfer();
      data.items.add(new File([blob], name, { type: 'image/png' }));
      return data;
    },
    { ...PICTURE, name },
  );

/** What a picture in the message draws as: loaded, and how big - read off the layout. */
const pictureIn = (on, text) =>
  on.evaluate((wanted) => {
    const message = [...document.querySelectorAll('[data-testid="group-chat-message"]')].find((one) => one.innerText.includes(wanted) || one.querySelector(`img[alt="${wanted}"]`));
    const image = message?.querySelector('[data-testid="group-chat-picture"] img');
    if (!image) return null;
    const box = image.getBoundingClientRect();
    const column = (image.closest('[data-testid="group-chat-files"]') ?? image).getBoundingClientRect();
    return {
      loaded: image.complete && image.naturalWidth > 0,
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      width: Math.round(box.width),
      height: Math.round(box.height),
      inside: box.left >= column.left - 1 && box.right <= column.right + 1,
      visible: box.width > 0 && box.height > 0,
    };
  }, text);

await sweep();
let mateId;
let other;
try {
  mateId = await person();
  const group = (
    await graphql('mutation ($input: CreateGroupChatInput!) { createGroupChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}`, people: [MATE] },
    })
  ).createGroupChat;

  await page.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(800);

  other = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
  });
  const signedIn = await other.request.post(`${BASE}/api/session`, { data: { username: MATE, password: MATE_PASSWORD } });
  record(signedIn.ok(), `the second person signs in (${signedIn.status()})`);
  const matePage = await other.newPage();
  await matePage.goto(`${BASE}/chat/group/${group.id}`, { waitUntil: 'domcontentloaded' });
  await matePage.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });

  /* ------------------------------------------------------- the + button */

  const add = page.locator('[data-testid="group-chat-add"]');
  record(await add.isVisible(), 'the composer has a + button');
  await add.click();
  record(await page.locator('[data-testid="group-chat-upload-files"]').isVisible(), 'its menu offers Upload files');
  // Left open it covered the files waiting to go and the "is working" line: Escape and a click elsewhere close it.
  await page.keyboard.press('Escape');
  record((await page.locator('[data-testid="group-chat-add-menu"]').count()) === 0, 'Escape closes the + menu');
  await add.click();
  record(await page.locator('[data-testid="group-chat-add-menu"]').isVisible(), 'the + opens it again');
  await page.locator('[data-testid="group-chat-messages"]').click({ position: { x: 20, y: 20 } });
  record((await page.locator('[data-testid="group-chat-add-menu"]').count()) === 0, 'a click outside closes the + menu');
  // Picking a file through the hidden input, as the menu's item does.
  await page.setInputFiles('[data-testid="group-chat-file-input"]', {
    name: `notes-${stamp}.txt`,
    mimeType: 'text/plain',
    buffer: Buffer.from('remember the milk'),
  });
  const filed = await until(async () => (await page.locator('[data-testid="group-chat-attached"]').count()) === 1, 10_000);
  record(filed, 'a file picked with + is attached: one chip above the box');
  record((await page.locator('[data-testid="group-chat-attached"]').first().innerText()).includes(`notes-${stamp}.txt`), 'the chip names the file');

  /* ----------------------------------------------- Ctrl+V of a picture */

  const pasted = await makePicture(page, 'pasted.png');
  await page.locator('[data-testid="group-chat-input"]').focus();
  // A real ClipboardEvent carrying the picture, as Ctrl+V of a screenshot delivers one.
  await page.evaluate((transfer) => {
    document.querySelector('[data-testid="group-chat-input"]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, pasted);
  const both = await until(async () => (await page.locator('[data-testid="group-chat-attached"]').count()) === 2, 10_000);
  record(both, 'a pasted picture is attached beside it: two chips');
  const thumb = await page.locator('[data-testid="group-chat-attached-thumb"]').first().evaluate((image) => ({
    loaded: image.complete && image.naturalWidth > 0,
    width: Math.round(image.getBoundingClientRect().width),
  }));
  record(thumb.loaded && thumb.width > 0, `the preview row draws the picture's thumbnail (${JSON.stringify(thumb)})`);
  const rowBox = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="group-chat-attachments"]').getBoundingClientRect();
    const box = document.querySelector('[data-testid="group-chat-input"]').getBoundingClientRect();
    return { rowBottom: Math.round(row.bottom), inputTop: Math.round(box.top) };
  });
  record(rowBox.rowBottom <= rowBox.inputTop, `the preview row is above the box (${JSON.stringify(rowBox)})`);
  record(!(await page.locator('[data-testid="group-chat-send"]').isDisabled()), 'with nothing typed, Send is on because something is attached');

  /* --------------------------------------------------- each removable */

  await page.locator('[data-testid="group-chat-attached"]', { hasText: `notes-${stamp}.txt` }).locator('[data-testid="group-chat-attached-remove"]').click();
  record((await page.locator('[data-testid="group-chat-attached"]').count()) === 1, 'the cross takes one off: one chip is left');
  record((await page.locator('[data-testid="group-chat-attached"]').first().innerText()).includes('pasted.png'), 'and it is the other one that is left');

  /* ------------------------------------------------- send, and measure */

  await page.fill('[data-testid="group-chat-input"]', `look at this ${stamp}`);
  await page.keyboard.press('Enter');
  const drawn = await until(async () => (await pictureIn(page, `look at this ${stamp}`))?.loaded === true, 15_000);
  const mine = await pictureIn(page, `look at this ${stamp}`);
  record(drawn, `the picture is drawn in the sent message, loaded (${JSON.stringify(mine)})`);
  record(mine !== null && mine.naturalWidth === PICTURE.width && mine.naturalHeight === PICTURE.height, `it is the picture that was pasted, ${PICTURE.width}x${PICTURE.height}`);
  record(mine !== null && mine.width > 40 && mine.width <= 320 && mine.height > 20 && mine.inside, `drawn as a thumbnail, not a broken icon or the full width of the page (${mine?.width}x${mine?.height})`);
  record((await page.locator('[data-testid="group-chat-attachments"]').count()) === 0, 'the preview row is gone once it is sent');
  record((await page.locator('[data-testid="group-chat-input"]').inputValue()) === '', 'and the box is empty');

  /* --------------------------------- the same in a thread (alice #905) */

  const rootMessage = page.locator('[data-testid="group-chat-message"]', { hasText: `look at this ${stamp}` }).first();
  await rootMessage.hover();
  await page.locator('[data-testid="group-chat-thread-reply"]').last().click();
  await page.waitForSelector('[data-testid="group-chat-thread-input"]', { timeout: 10_000 });
  record((await page.locator('[data-testid="group-chat-thread-add"]').count()) === 1, "the thread's box has a + of its own");
  const threadPasted = await makePicture(page, 'threaded.png');
  await page.locator('[data-testid="group-chat-thread-input"]').focus();
  await page.evaluate((transfer) => {
    document.querySelector('[data-testid="group-chat-thread-input"]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, threadPasted);
  record(await until(async () => (await page.locator('[data-testid="group-chat-thread-attached"]').count()) === 1, 10_000), 'a picture pasted in the thread is attached to the reply');
  record((await page.locator('[data-testid="group-chat-attached"]').count()) === 0, "and not to the channel's own message");
  await page.screenshot({ path: 'scripts/suite/shots/thread-attach.png' });
  await page.locator('[data-testid="group-chat-thread-send"]').click();
  const threadPicture = page.locator('[data-testid="group-chat-thread-messages"] [data-testid="group-chat-picture"]');
  record(await until(async () => (await threadPicture.count()) >= 2, 10_000), 'sent with no words, the reply shows the picture in the thread');
  record((await page.locator('[data-testid="group-chat-thread-attached"]').count()) === 0, 'and the row above the box is gone');
  // A thread longer than its panel: one's own picture is followed to the very end, once it has loaded too (alice #1151).
  for (let n = 0; n < 5; n += 1) {
    const before = await page.locator('[data-testid="group-chat-thread-message"]').count();
    const next = await makePicture(page, `more-${n}.png`);
    await page.locator('[data-testid="group-chat-thread-input"]').focus();
    await page.evaluate((transfer) => {
      document.querySelector('[data-testid="group-chat-thread-input"]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
    }, next);
    await until(async () => (await page.locator('[data-testid="group-chat-thread-attached"]').count()) === 1, 10_000);
    await page.locator('[data-testid="group-chat-thread-send"]').click();
    await until(async () => (await page.locator('[data-testid="group-chat-thread-message"]').count()) > before, 10_000);
  }
  await page.waitForTimeout(1000);
  const end = await page.evaluate(() => {
    const list = document.querySelector('[data-testid="group-chat-thread-messages"]');
    const words = list.querySelector('p').getBoundingClientRect();
    const picture = list.querySelector('[data-testid="group-chat-picture"]').getBoundingClientRect();
    return { over: list.scrollHeight - list.clientHeight, left: Math.round(list.scrollHeight - list.scrollTop - list.clientHeight), indent: Math.round(picture.left - words.left) };
  });
  record(end.over > 200 && end.left <= 2, `a picture sent in a long thread is scrolled to, to the very bottom (${JSON.stringify(end)})`);
  record(Math.abs(end.indent) <= 2, `and pictures line up with the words (${end.indent}px off)`);
  // Scrolled up by hand, then something said: down to it (alice #1152).
  const list = page.locator('[data-testid="group-chat-thread-messages"]');
  const away = () => list.evaluate((one) => Math.round(one.scrollHeight - one.scrollTop - one.clientHeight));
  await list.hover();
  await page.mouse.wheel(0, -2000);
  await page.waitForTimeout(1300);
  const up = await away();
  await page.fill('[data-testid="group-chat-thread-input"]', 'said from further up');
  await page.locator('[data-testid="group-chat-thread-send"]').click();
  await until(async () => (await list.innerText()).includes('said from further up'), 10_000);
  await page.waitForTimeout(500);
  record(up > 200 && (await away()) <= 2, `sent while scrolled up, the thread goes down to it (${up}px up, then ${await away()}px)`);
  await page.screenshot({ path: 'scripts/suite/shots/thread-attached-sent.png' });
  await page.locator('[data-testid="group-chat-thread-close"]').click();

  /*
   * The words above the picture, both against the right edge, as the other member is shown them: side by side
   * the caption was squeezed to a few words a line on a phone.
   */
  const stacked = () =>
    page.evaluate((wanted) => {
      const message = [...document.querySelectorAll('[data-testid="group-chat-message"]')].find((one) => one.innerText.includes(wanted));
      const bubble = message?.querySelector('[data-testid="group-chat-text"]')?.getBoundingClientRect();
      const image = message?.querySelector('[data-testid="group-chat-picture"]')?.getBoundingClientRect();
      if (!bubble || !image) return null;
      return {
        bubbleBottom: Math.round(bubble.bottom),
        imageTop: Math.round(image.top),
        bubbleRight: Math.round(bubble.right),
        imageRight: Math.round(image.right),
        bubbleWidth: Math.round(bubble.width),
      };
    }, `look at this ${stamp}`);
  const isStacked = (one) => one !== null && one.bubbleBottom <= one.imageTop + 1 && Math.abs(one.bubbleRight - one.imageRight) <= 2;
  const wideStack = await stacked();
  record(isStacked(wideStack), `the sender sees the caption above the picture, both at the right (${JSON.stringify(wideStack)})`);
  const desk = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  await page.locator('[data-testid="group-chat-message"]', { hasText: `look at this ${stamp}` }).first().scrollIntoViewIfNeeded();
  const phoneStack = await stacked();
  record(isStacked(phoneStack) && phoneStack.bubbleWidth >= 150, `and at 390 px too, the caption given the row's width rather than what the picture left (${JSON.stringify(phoneStack)})`);
  await page.screenshot({ path: shot('group-chat-attach-caption-390.png') });
  if (desk) await page.setViewportSize(desk);
  // The panel covers the channel below 900 px, and the steps after this one dispatch events at the
  // channel itself: closed for certain, not for however long a resize happens to take. The click is
  // the same thing a person does - the panel's own close button - and a missing panel is fine.
  await page.locator('[data-testid="group-chat-thread-close"]').click().catch(() => undefined);
  await until(async () => (await page.locator('[data-testid="group-chat-thread"]').count()) === 0, 5_000);
  await page.waitForTimeout(400);

  /* ------------------------------------------------- opens in the viewer */

  await page.locator('[data-testid="group-chat-picture"]').first().click();
  const viewer = await until(async () => await page.locator('dialog[open] img').first().isVisible(), 5_000);
  const opened = await page.evaluate(() => {
    const dialog = document.querySelector('dialog[open]');
    const image = dialog?.querySelector('img');
    if (!image) return null;
    const box = image.getBoundingClientRect();
    return { loaded: image.complete && image.naturalWidth > 0, width: Math.round(box.width), height: Math.round(box.height), name: dialog.getAttribute('aria-label') };
  });
  record(viewer && opened !== null && opened.loaded, `clicking the picture opens it in the viewer (${JSON.stringify(opened)})`);
  record(opened !== null && opened.width >= PICTURE.width && opened.height >= PICTURE.height, 'the viewer draws it at full size, larger than the thumbnail');
  await page.screenshot({ path: shot('group-chat-attach-viewer.png') });
  await page.keyboard.press('Escape');
  record((await page.locator('dialog[open]').count()) === 0, 'Escape closes the viewer');

  /* --------------------------- a message of a picture alone, and a file */

  const dropped = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], 'report.pdf', { type: 'application/pdf' }));
    return data;
  });
  const chat = page.locator('[data-testid="group-chat"]');
  await chat.dispatchEvent('dragover', { dataTransfer: dropped });
  // Drawn on the page's next render, not by the time the event returns.
  const dropZone = await until(async () => (await page.locator('[data-testid="group-chat-drop-zone"]').count()) === 1, 5_000);
  record(dropZone, 'dragging a file over the channel says it will take it');
  await chat.dispatchEvent('drop', { dataTransfer: dropped });
  const dropAttached = await until(async () => (await page.locator('[data-testid="group-chat-attached"]').count()) === 1, 10_000);
  record(dropAttached, 'a dropped file is attached');
  record((await page.locator('[data-testid="group-chat-drop-zone"]').count()) === 0, 'and the drop zone is put away');
  await page.locator('[data-testid="group-chat-send"]').click();
  const chip = await until(async () => (await page.locator('[data-testid="group-chat-file"]', { hasText: 'report.pdf' }).count()) === 1, 10_000);
  record(chip, 'a file without words is sent as a message of its own, and shows as a chip');
  // With no words there is no bubble to draw: an empty one sat beside the file in the sender's own view (#65).
  const bare = await page.locator('[data-testid="group-chat-message"]').filter({ has: page.locator('[data-testid="group-chat-file"]', { hasText: 'report.pdf' }) })
    .locator('[data-testid="group-chat-text"]').count();
  record(bare === 0, `the sender's own file-only message draws no empty bubble (${bare})`);
  const link = await page.locator('[data-testid="group-chat-file"]', { hasText: 'report.pdf' }).evaluate((anchor) => ({ href: anchor.getAttribute('href'), download: anchor.getAttribute('download') }));
  record(/^\/api\/attachments\/\d+$/.test(link.href ?? '') && link.download === 'report.pdf', `the chip downloads from the attachment store (${JSON.stringify(link)})`);

  /* ------------------------------------- the other member, and outsiders */

  const live = await until(async () => (await pictureIn(matePage, `look at this ${stamp}`))?.loaded === true, 15_000);
  record(live, 'the other member sees the picture drawn, live');
  const fetched = await other.request.get(`${BASE}${link.href}`);
  record(fetched.ok(), `and fetches the file (${fetched.status()})`);
  const found = await graphql('query ($id: ID!) { groupChatMessages(id: $id) { index content attachments { id filename contentType } } }', { id: group.id });
  const pictureId = found.groupChatMessages.flatMap((one) => one.attachments).find((one) => one.filename === 'pasted.png').id;
  const outsider = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const refused = await outsider.request.get(`${BASE}/api/attachments/${pictureId}`);
  record(refused.status() === 401 || refused.status() === 403 || refused.status() === 404, `somebody who is not signed in is refused the picture (${refused.status()})`);
  await outsider.close();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  const again = await until(async () => (await pictureIn(page, `look at this ${stamp}`))?.loaded === true, 15_000);
  record(again, 'after a reload the picture is still drawn');
  await page.screenshot({ path: shot('group-chat-attach.png') });
} catch (failure) {
  record(false, `the check itself failed: ${failure instanceof Error ? failure.stack : failure}`);
} finally {
  await sweep().catch(() => undefined);
  if (mateId !== undefined) {
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', { id: mateId, input: { displayName: MATE_NAME, roleIds: [] } }).catch(
      () => undefined,
    );
    await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: `zz-${crypto.randomUUID()}` }).catch(() => undefined);
  }
  await other?.close().catch(() => undefined);
  await finish(browser);
}
