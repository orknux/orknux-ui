/**
 * The skill editor and the recipe editor draw the text where it really is,
 * however lines are typed and deleted.
 *
 * Both are a coloured `<pre>` under a transparent textarea that draws only the
 * caret and the selection, so every property that decides where a glyph lands
 * has to be the same on the two layers - including how wide the box their text
 * wraps in is. The textarea scrolls and the copy under it does not: once the
 * text was longer than the box, the textarea's scrollbar took its width out of
 * the textarea alone, its lines wrapped a word earlier than the drawn ones, and
 * from there down the caret stood in what looked like blank space while Delete
 * removed letters somebody could see a line away. Deleting lines was where it
 * was found, because that is where somebody puts the caret in what looks empty.
 *
 * So this check runs with the browser's real scrollbars - Playwright's headless
 * Chromium hides them by default, which is a browser in which the bug cannot
 * happen - and after every edit it asserts:
 *
 *  - the drawn copy holds exactly the textarea's value;
 *  - both layers wrap in the same width and scroll to the same place;
 *  - a click on a drawn glyph puts the caret before that very character, for a
 *    spread of glyphs across the visible rows, wrapped ones included;
 *
 * and, at the end, that Delete pressed in the blank space right of a drawn
 * line removes that line's end and no visible character.
 *
 * Makes a skill catalogue and a recipe catalogue of its own, with one skill
 * and one recipe in them, and deletes both catalogues; sweeps what a killed
 * run left behind by name.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({
  viewport: { width: 1440, height: 900 },
  launch: { ignoreDefaultArgs: ['--hide-scrollbars'] },
});
const PREFIX = 'zz-editor-sync';
// Leaving an edited page asks first; this check means to leave it.
page.on('dialog', (dialog) => dialog.accept().catch(() => {}));

const sweep = async () => {
  const skills = await graphql(`query($w: ID!) { skillCatalogs(workspaceId: $w) { id name } }`, { w: WORKSPACE }).catch(() => ({ skillCatalogs: [] }));
  for (const one of skills.skillCatalogs.filter((c) => c.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteSkillCatalog(id: $id) }', { id: one.id }).catch(() => {});
  }
  const recipes = await graphql('query { boxRecipeCatalogs { id name } }').catch(() => ({ boxRecipeCatalogs: [] }));
  for (const one of recipes.boxRecipeCatalogs.filter((c) => c.name.startsWith(PREFIX))) {
    await graphql('mutation ($id: ID!) { deleteBoxRecipeCatalog(id: $id) }', { id: one.id }).catch(() => {});
  }
};

/** Long enough to scroll, with lines long enough to wrap two and three times. */
const body = Array.from({ length: 36 }, (_, i) =>
  i % 4 === 0
    ? `Paragraph ${i}: ${'the build runs on the box and the tests run after it, '.repeat(3 + (i % 3))}end.`
    : i % 4 === 2
      ? ''
      : `Line ${i} is short.`,
).join('\n');

/**
 * Where the two layers disagree, if anywhere. Read in the page: the drawn
 * glyph's box from a Range over the `<pre>`'s text, then a real click at that
 * spot on the textarea above it and the caret it produced.
 */
async function disagreements(selector) {
  const layers = await page.evaluate((sel) => {
    const area = document.querySelector(sel);
    const pre = area.previousElementSibling;
    return {
      text: pre.textContent === `${area.value}\n`,
      areaWidth: area.clientWidth,
      preWidth: pre.clientWidth,
      areaTop: area.scrollTop,
      preTop: pre.scrollTop,
      areaHeight: area.scrollHeight,
      preHeight: pre.scrollHeight,
    };
  }, selector);
  const wrong = [];
  if (!layers.text) wrong.push('the drawn text is not the value');
  if (layers.areaWidth !== layers.preWidth) wrong.push(`the textarea wraps in ${layers.areaWidth}px and the drawn copy in ${layers.preWidth}px`);
  if (layers.areaTop !== layers.preTop) wrong.push(`scrolled to ${layers.areaTop} and drawn at ${layers.preTop}`);
  if (layers.areaHeight !== layers.preHeight) wrong.push(`${layers.areaHeight}px of text and ${layers.preHeight}px drawn`);

  // A spread of glyphs that are on screen: every one that starts a drawn row,
  // and the last one on it, since those are where a wrap that differs shows.
  const glyphs = await page.evaluate((sel) => {
    const area = document.querySelector(sel);
    const pre = area.previousElementSibling;
    const box = area.getBoundingClientRect();
    const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
    const spots = [];
    let offset = 0;
    let lastTop = null;
    let previous = null;
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (let i = 0; i < node.data.length; i += 1, offset += 1) {
        if (/\s/.test(node.data[i])) continue;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rect = range.getBoundingClientRect();
        if (rect.width === 0) continue;
        const spot = { offset, x: rect.left + rect.width * 0.3, y: rect.top + rect.height / 2, char: node.data[i] };
        if (lastTop === null || Math.abs(rect.top - lastTop) > 2) {
          if (previous !== null) spots.push(previous);
          spots.push(spot);
          lastTop = rect.top;
        }
        previous = spot;
      }
    }
    if (previous !== null) spots.push(previous);
    // Only what can be clicked: inside the textarea's box, clear of its edges,
    // and not under something drawn over it - the save bar covers its foot.
    return spots.filter(
      (s) => s.y > box.top + 4 && s.y < box.bottom - 4 && s.x > box.left && s.x < box.left + area.clientWidth - 2 && document.elementFromPoint(s.x, s.y) === area,
    );
  }, selector);
  const value = await page.locator(selector).inputValue();
  let missed = 0;
  let first = '';
  for (const glyph of glyphs.slice(0, 60)) {
    await page.mouse.click(glyph.x, glyph.y);
    const caret = await page.locator(selector).evaluate((area) => area.selectionStart);
    if (caret !== glyph.offset) {
      missed += 1;
      if (first === '') first = `drawn "${glyph.char}" at ${glyph.offset} put the caret at ${caret}, before "${value.slice(caret, caret + 12)}"`;
    }
  }
  if (glyphs.length === 0) wrong.push('no glyph was on screen to click');
  if (missed > 0) wrong.push(`${missed} of ${Math.min(glyphs.length, 60)} clicked glyphs put the caret elsewhere; first: ${first}`);
  return wrong;
}

async function verify(selector, after) {
  const wrong = await disagreements(selector);
  record(wrong.length === 0, `${after}: the drawn text and the caret agree${wrong.length === 0 ? '' : ` - ${wrong.join('; ')}`}`);
}

/** Drives one editor: types, deletes from the end, the middle and a selection. */
async function exercise(label, selector) {
  const area = page.locator(selector);
  await area.waitFor({ timeout: 20_000 });
  await verify(selector, `${label}, as opened`);

  await area.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nA typed line.\nAnother typed line, long enough to wrap: ' + 'words and more words, '.repeat(8) + 'done.\nLast.');
  await verify(selector, `${label}, after typing three lines at the end`);

  // Backspace from the end through the last two lines.
  await page.keyboard.press('Control+End');
  const tail = (await area.inputValue()).split('\n').slice(-2).join('\n').length + 1;
  for (let i = 0; i < tail; i += 1) await page.keyboard.press('Backspace');
  await verify(selector, `${label}, after backspacing the last two lines away`);

  // Select three lines in the middle and delete them.
  await area.evaluate((element) => {
    element.focus();
    const lines = element.value.split('\n');
    const start = lines.slice(0, 12).join('\n').length + 1;
    element.setSelectionRange(start, start);
  });
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Delete');
  await verify(selector, `${label}, after selecting and deleting rows in the middle`);

  // Delete at a line's end joins it with the next, a few times over.
  await area.evaluate((element) => {
    const at = element.value.split('\n').slice(0, 6).join('\n').length;
    element.setSelectionRange(at, at);
  });
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('Delete');
  await verify(selector, `${label}, after joining lines with Delete`);

  // Scrolled to the bottom, where a copy that wraps differently runs out.
  await area.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await page.waitForTimeout(50);
  await verify(selector, `${label}, scrolled to the bottom`);
  await area.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.waitForTimeout(50);

  // Delete in the blank right of every drawn line on screen that ends in a
  // newline: what goes is that newline, and no character anybody could see.
  // Each one is put back with Enter, which types it at the same place.
  const blanks = await page.evaluate((sel) => {
    const area = document.querySelector(sel);
    const pre = area.previousElementSibling;
    const box = area.getBoundingClientRect();
    const value = area.value;
    const found = [];
    const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
    let offset = 0;
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (let i = 0; i < node.data.length; i += 1, offset += 1) {
        // The last glyph of a line, with the blank to its right.
        if (value[offset + 1] !== '\n' || /\s/.test(value[offset])) continue;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rect = range.getBoundingClientRect();
        if (rect.top < box.top + 4 || rect.bottom > box.bottom - 4) continue;
        const x = Math.min(rect.right + 40, box.left + area.clientWidth - 4);
        if (x <= rect.right + 4 || document.elementFromPoint(x, rect.top + rect.height / 2) !== area) continue;
        found.push({ offset: offset + 1, x, y: rect.top + rect.height / 2 });
      }
    }
    return found;
  }, selector);
  if (blanks.length === 0) {
    record(false, `${label}: found a drawn line with blank space after it to click in`);
    return;
  }
  let wrongly = null;
  for (const blank of blanks) {
    const before = await area.inputValue();
    await page.mouse.click(blank.x, blank.y);
    await page.keyboard.press('Delete');
    const afterDelete = await area.inputValue();
    const expected = before.slice(0, blank.offset) + before.slice(blank.offset + 1);
    if (afterDelete !== expected) {
      wrongly = `after "${before.slice(Math.max(0, blank.offset - 16), blank.offset)}" it removed ${JSON.stringify(gone(before, afterDelete))}`;
      break;
    }
    await page.keyboard.press('Enter');
  }
  record(
    wrongly === null,
    `${label}: Delete in the blank after each of ${blanks.length} drawn lines removes that line's newline and nothing visible` +
      (wrongly === null ? '' : ` - ${wrongly}`),
  );
}

/** What one deletion took out of a text. */
function gone(before, after) {
  let start = 0;
  while (start < after.length && before[start] === after[start]) start += 1;
  return before.slice(start, start + before.length - after.length);
}

await sweep();
try {
  const skillCatalog = (
    await graphql(`mutation($w: ID!, $n: String!) { createSkillCatalog(workspaceId: $w, name: $n) { id } }`, { w: WORKSPACE, n: `${PREFIX} ${Date.now()}` })
  ).createSkillCatalog.id;
  const skill = (
    await graphql(`mutation($input: CreateSkillInput!) { createSkill(input: $input) { id } }`, {
      input: {
        workspaceId: WORKSPACE,
        catalogId: skillCatalog,
        name: 'Editor sync check',
        description: 'Typed into and deleted from by a check.',
        content: `---\nname: editor-sync-check\ndescription: Typed into and deleted from by a check.\n---\n${body}`,
      },
    })
  ).createSkill.id;
  await page.goto(`${BASE}/workspace/${WORKSPACE}/skills/${skill}`, { waitUntil: 'domcontentloaded' });
  await exercise('skill editor', 'textarea[aria-label="Skill definition"]');

  const recipeCatalog = (await graphql('mutation ($n: String!) { createBoxRecipeCatalog(name: $n) { id } }', { n: `${PREFIX} ${Date.now()}` })).createBoxRecipeCatalog.id;
  const recipe = (
    await graphql('mutation ($input: BoxRecipeInput!) { createBoxRecipe(input: $input) { id } }', {
      input: { catalogId: recipeCatalog, name: 'Editor sync check', key: 'editor-sync-check', description: 'Typed into by a check', content: body },
    })
  ).createBoxRecipe.id;
  await page.goto(`${BASE}/admin/recipes/${recipe}`, { waitUntil: 'domcontentloaded' });
  await exercise('recipe editor', 'textarea[aria-label="Recipe text"]');
} finally {
  await sweep();
}
await finish(browser);
