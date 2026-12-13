/**
 * To-do lists in a document: made from the toolbar and by typing `[ ] ` and
 * `- [x] ` at the start of a line, nested with Tab and taken out with
 * Shift+Tab, turned into a bulleted list and back, ticked by a press on the
 * box, drawn muted and struck through when ticked, kept by a save and a
 * reload, exported to Markdown as `- [x]`, and drawn inside the page at phone
 * width.
 *
 * Asserted off what is drawn: a box is an element with a size, beside its
 * words and not where a bullet would be; a ticked item's words are struck
 * through and in a colour other than the ink of one that is not.
 *
 * Makes its own document and removes it.
 */
import { saveEditor } from './suite/harness.mjs';
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });
const stamp = Date.now().toString(36);

// No suggestion while typing: one drawn after the caret is what Tab would take, rather than nesting the item.
await page.route('**/graphql', async (route) => {
  if ((route.request().postData() ?? '').includes('query DocumentCompletion(')) {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { documentCompletion: '' } }) });
    return;
  }
  await route.fallback();
});

const id = (await graphql('mutation ($w: ID!, $n: String!) { createDocument(workspaceId: $w, name: $n) { id } }', { w: WORKSPACE, n: `To-do ${stamp}` })).createDocument.id;
const at = `${BASE}/workspace/${WORKSPACE}/design/documents/${id}`;
await page.goto(at, { waitUntil: 'domcontentloaded' });
await page.getByTestId('document-prose').waitFor({ timeout: 20_000 });
await page.waitForTimeout(500);

/** Every to-do item drawn, in order: its words, whether ticked, how deep, its box's place and its words' look. */
async function items() {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="document-prose"] li[data-type="taskItem"]')].map((li) => {
      const box = li.querySelector(':scope > label > input[type="checkbox"]');
      const words = li.querySelector(':scope > div > p');
      const boxRect = box?.getBoundingClientRect();
      const wordsRect = words?.getBoundingClientRect();
      let depth = 0;
      for (let up = li.parentElement; up !== null; up = up.parentElement) if (up.matches('li[data-type="taskItem"]')) depth++;
      return {
        text: words?.textContent ?? '',
        checked: li.getAttribute('data-checked') === 'true',
        boxChecked: box?.checked ?? null,
        depth,
        box: boxRect === undefined ? null : { x: boxRect.x, y: boxRect.y, w: boxRect.width, h: boxRect.height },
        words: wordsRect === undefined ? null : { x: wordsRect.x, y: wordsRect.y, h: wordsRect.height, right: wordsRect.right },
        struck: words === null ? false : getComputedStyle(words).textDecorationLine.includes('line-through'),
        colour: words === null ? null : getComputedStyle(words).color,
        bullet: getComputedStyle(li.parentElement).listStyleType,
      };
    }),
  );
}

// The toolbar's button makes a to-do list where the caret is, and Enter makes the next item.
await page.locator('[data-testid="document-prose"] > p').first().click();
await page.keyboard.type('Plan for today:', { delay: 10 });
await page.keyboard.press('Enter');
await page.getByTestId('document-todo').click();
await page.keyboard.type('Buy milk', { delay: 10 });
await page.keyboard.press('Enter');
await page.keyboard.type('Call the plumber', { delay: 10 });
await page.waitForTimeout(200);
let drawn = await items();
record(
  drawn.length === 2 && drawn.every((one) => one.box !== null && one.box.w >= 8 && one.box.h >= 8 && one.words !== null && one.box.x + one.box.w <= one.words.x && one.bullet === 'none'),
  `the toolbar's To-do list makes a list of two items, each with a box drawn before its words and no bullet (${JSON.stringify(drawn.map((one) => ({ text: one.text, box: one.box, x: one.words?.x, bullet: one.bullet })))})`,
);
const toolPressed = await page.getByTestId('document-todo').getAttribute('aria-pressed');
record(toolPressed === 'true', `and the button says it is on inside one (${toolPressed})`);

// Typed: `[ ] ` at the start of a line, and `- [x] ` - which is a bullet by the time the box is typed.
await page.keyboard.press('Enter');
await page.keyboard.press('Enter');
await page.keyboard.type('[ ] Typed item', { delay: 10 });
await page.keyboard.press('Enter');
await page.keyboard.press('Enter');
await page.keyboard.type('- [x] Done already', { delay: 10 });
await page.waitForTimeout(200);
drawn = await items();
const bullets = await page.locator('[data-testid="document-prose"] ul:not([data-type])').count();
record(
  drawn.map((one) => one.text).join('|') === 'Buy milk|Call the plumber|Typed item|Done already' && drawn[3].checked && !drawn[2].checked && bullets === 0,
  `"[ ] " and "- [x] " typed at the start of a line make to-do items, the second ticked, with no bullet left behind (${JSON.stringify(drawn.map((one) => [one.text, one.checked]))}, bullets ${bullets})`,
);
const lists = await page.locator('[data-testid="document-prose"] > ul[data-type="taskList"]').count();
record(lists === 1, `and they join the list above them rather than starting lists of their own (${lists} lists)`);

// Tab nests an item under the one above it, and Shift+Tab takes it back out.
const words = (text) => page.locator('[data-testid="document-prose"] li[data-type="taskItem"] > div > p').filter({ hasText: new RegExp(`^${text}$`) });
await words('Typed item').click();
await page.keyboard.press('End');
// The editor takes the caret from the browser's selection a moment after the press; Tab before then acts where it was.
await page.waitForTimeout(250);
await page.keyboard.press('Tab');
await page.waitForTimeout(150);
const nested = (await items()).find((one) => one.text === 'Typed item');
await page.keyboard.press('Shift+Tab');
await page.waitForTimeout(150);
const lifted = (await items()).find((one) => one.text === 'Typed item');
record(nested?.depth === 1 && lifted?.depth === 0 && (nested?.words?.x ?? 0) > (lifted?.words?.x ?? 0),
  `Tab nests an item, drawn further in, and Shift+Tab takes it out (${JSON.stringify({ nested: [nested?.depth, nested?.words?.x], lifted: [lifted?.depth, lifted?.words?.x] })})`);

// The bulleted list's button turns the whole list into bullets, and To-do list turns it back.
await words('Call the plumber').click();
await page.waitForTimeout(250);
await page.getByTestId('document-bullets').click();
await page.waitForTimeout(150);
const asBullets = await page.evaluate(() => {
  const list = document.querySelector('[data-testid="document-prose"] > ul');
  return { todo: list?.getAttribute('data-type') ?? null, items: list?.querySelectorAll(':scope > li').length ?? 0, boxes: document.querySelectorAll('[data-testid="document-prose"] input[type="checkbox"]').length };
});
await page.getByTestId('document-todo').click();
await page.waitForTimeout(150);
drawn = await items();
record(asBullets.todo === null && asBullets.items === 4 && asBullets.boxes === 0 && drawn.length === 4,
  `the list's four items become a bulleted list with no boxes, and a to-do list again (${JSON.stringify(asBullets)}, then ${drawn.length} items)`);

// A press on a box ticks it; the ticked item is struck through and muted, the others are not.
const milk = (await items()).find((one) => one.text === 'Buy milk');
await page.mouse.click(milk.box.x + milk.box.w / 2, milk.box.y + milk.box.h / 2);
await page.waitForTimeout(200);
drawn = await items();
const ticked = drawn.find((one) => one.text === 'Buy milk');
const open_ = drawn.find((one) => one.text === 'Call the plumber');
record(ticked?.checked && ticked?.boxChecked && ticked?.struck && !open_?.struck && ticked?.colour !== open_?.colour,
  `a press on a box ticks its item, drawn struck through and muted beside one that is not (${JSON.stringify({ ticked: [ticked?.checked, ticked?.struck, ticked?.colour], open: [open_?.checked, open_?.struck, open_?.colour] })})`);
await page.screenshot({ path: shot('document-checklist.png') });

// Kept by a save and a reload, as the editor's own nodes.
await saveEditor(page, 'document-save');
await page.waitForTimeout(800);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.getByTestId('document-prose').waitFor({ timeout: 20_000 });
await page.waitForTimeout(600);
drawn = await items();
record(drawn.map((one) => `${one.text}:${one.checked}`).join('|') === 'Buy milk:true|Call the plumber:false|Typed item:false|Done already:false' && drawn[0].struck,
  `after a reload the ticks are as they were (${JSON.stringify(drawn.map((one) => [one.text, one.checked]))})`);
const stored = JSON.parse((await graphql('query ($id: ID!) { document(id: $id) { content } }', { id })).document.content);
const list = stored.content.find((block) => block.type === 'taskList');
record(list?.content?.[0]?.attrs?.checked === true && list?.content?.[1]?.attrs?.checked === false, `and saved as a to-do list with its ticks (${JSON.stringify(list?.content?.map((one) => one.attrs))})`);

// Markdown says it as GitHub does.
const md = await page.evaluate(async (documentId) => (await fetch(`/api/documents/${documentId}/export/md`)).text(), id);
record(md.includes('- [x] Buy milk') && md.includes('- [ ] Call the plumber'), `the Markdown export holds "- [x]" and "- [ ]" (${JSON.stringify(md)})`);

// At phone width the sheet keeps its paper's width and the desk scrolls, as it does for any document: each box is
// still drawn on its words' line, before them, and one brought into view ticks to a press that nothing covers.
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(600);
drawn = await items();
record(drawn.length === 4 && drawn.every((one) => one.box !== null && one.box.w >= 8 && one.words !== null && one.box.x + one.box.w <= one.words.x && Math.abs(one.box.y + one.box.h / 2 - (one.words.y + 12)) < 12),
  `at 390px every box is drawn on its words' first line, before them (${JSON.stringify(drawn.map((one) => ({ box: one.box, words: one.words })))})`);
const box = page.locator('[data-testid="document-prose"] li[data-type="taskItem"]').filter({ hasText: 'Call the plumber' }).locator(':scope > label > input');
await box.scrollIntoViewIfNeeded();
await box.click({ timeout: 5_000 }).catch((cause) => console.log(`the box could not be pressed: ${cause.message.split('\n')[0]}`));
await page.waitForTimeout(200);
record((await items()).find((one) => one.text === 'Call the plumber')?.checked === true, 'and a press on a box ticks it there too');
await page.screenshot({ path: shot('document-checklist-phone.png') });

await graphql('mutation ($id: ID!) { deleteDocument(id: $id) }', { id });
await finish(browser);
