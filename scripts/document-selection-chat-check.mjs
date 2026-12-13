/**
 * Lines selected in a document go with the next turn of its chat: the
 * composer shows them quoted above the box ("Selected: 2 lines" and the lines),
 * they survive the focus moving to the box, the turn sent carries them as data
 * - the words, the blocks, which top-level blocks they are in - and the
 * person's message in the conversation shows them quoted above the words. A
 * long selection shows its first lines and "…N more"; × leaves it out.
 *
 * And the selection stays drawn in the document while the chat holds it, though
 * the focus - and with it the browser's own selection - has gone to the chat
 * box: a decoration on exactly the selected words, following the document
 * through an edit elsewhere, inside a table's cell and across list items alike.
 * The chip over the box draws it stronger while it is under the pointer, and a
 * press on the chip scrolls the document back to it, leaving the focus in the
 * chat box. Sent or ×, it is no longer drawn.
 *
 * The model's answer is held by the page's own network, so no model is
 * needed; what is asserted is what the editor sent and what it drew.
 *
 * Makes its own document and removes it.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';
import { standInForDocumentAsks } from './suite/editor-asks.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1500, height: 900 } });
// What is looked for is drawn at once or not at all: a missing quote is a failure to say, not thirty seconds to wait.
page.setDefaultTimeout(5_000);
const stamp = Date.now().toString(36);
const paragraph = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const content = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Plan' }] },
    paragraph('Alpha one'),
    paragraph('Bravo two'),
    paragraph('Charlie three'),
    paragraph('Delta four'),
    // Enough after it that the page can be scrolled away from what is selected.
    ...Array.from({ length: 40 }, (_, at) => paragraph(`Filler line ${at + 1}`)),
    {
      type: 'bulletList',
      content: ['Echo item', 'Foxtrot item', 'Golf item'].map((text) => ({ type: 'listItem', content: [paragraph(text)] })),
    },
    {
      type: 'table',
      content: [
        ['Cell one', 'Cell two'],
        ['Five were already on the branch', 'Cell four'],
      ].map((row) => ({ type: 'tableRow', content: row.map((text) => ({ type: 'tableCell', content: [paragraph(text)] })) })),
    },
  ],
};
const id = (await graphql(
  'mutation ($w: ID!, $n: String!, $d: String) { createDocument(workspaceId: $w, name: $n, content: $d) { id } }',
  { w: WORKSPACE, n: `Selection chat ${stamp}`, d: JSON.stringify(content) },
)).createDocument.id;

const asked = [];
// The first answer is held until the band drawn while the model works has been measured.
let release = () => undefined;
const gate = new Promise((done) => { release = done; });
await standInForDocumentAsks(page, async (body) => {
  asked.push(body);
  if (asked.length === 1) await gate;
  return { answer: 'Done.' };
});

await page.goto(`${BASE}/workspace/${WORKSPACE}/design/documents/${id}`, { waitUntil: 'domcontentloaded' });
await page.getByTestId('document-prose').waitFor({ timeout: 20_000 });
await page.waitForTimeout(800);

/** Selects from the start of block [first] to the end of block [last], as a person sweeping over them would. */
async function select(first, last, { from = 0, to = null } = {}) {
  await page.getByTestId('document-prose').evaluate((prose, [a, b, start, end]) => {
    const blocks = prose.querySelectorAll(':scope > p, :scope > h1, :scope > h2, :scope > h3');
    const head = blocks[a].firstChild;
    const tail = blocks[b].firstChild;
    const range = document.createRange();
    range.setStart(head, start);
    range.setEnd(tail, end ?? tail.textContent.length);
    prose.focus();
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  }, [first, last, from, to]);
  await page.waitForTimeout(400);
}


/** What the held selection is drawn on: the words under each of its decorations, and how the first is painted. */
async function held() {
  return page.getByTestId('document-prose').evaluate((prose) => {
    const marks = [...prose.querySelectorAll('[data-held-selection]')];
    const look = marks.length === 0 ? null : getComputedStyle(marks[0]);
    return {
      words: marks.map((one) => one.textContent).join('|'),
      count: marks.length,
      kind: marks[0]?.getAttribute('data-held-selection') ?? null,
      background: look?.backgroundColor ?? null,
      outline: look === null ? null : `${look.outlineStyle} ${look.outlineWidth}`,
    };
  });
}

/** Selects from [start] in the text of the element [first] finds to [end] in the one [last] finds, by CSS selector, as a person sweeping over them would. */
async function selectIn(first, last, start = 0, end = null) {
  await page.getByTestId('document-prose').evaluate((prose, [a, b, from, to]) => {
    const text = (selector) => {
      const element = prose.querySelector(selector);
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      return walker.nextNode();
    };
    const head = text(a);
    const tail = text(b);
    const range = document.createRange();
    range.setStart(head, from);
    range.setEnd(tail, to ?? tail.textContent.length);
    prose.focus();
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  }, [first, last, start, end]);
  await page.waitForTimeout(400);
}

const quote = page.getByTestId('document-chat-selection');
record(await quote.count() === 0, 'with nothing selected nothing is quoted over the chat box');

// Bravo and Charlie, then the box - where the person goes next, taking the focus from the document.
await select(2, 3);
await page.getByTestId('document-chat-input').click();
await page.getByTestId('document-chat-input').fill('make these a table');
await quote.waitFor({ timeout: 3_000 }).catch(() => undefined);
const counted = await quote.getByTestId('document-chat-selection-count').textContent().catch(() => null);
const lines = await quote.getByTestId('document-chat-selection-lines').innerText().catch(() => '');
record(counted === 'Selected: 2 lines', `the composer says what is selected, after the focus left the document (${JSON.stringify(counted)})`);
record(lines.includes('Bravo two') && lines.includes('Charlie three') && !lines.includes('Alpha') && !lines.includes('Delta'), `and shows the lines themselves (${JSON.stringify(lines)})`);
const box = await page.getByTestId('document-chat-input').boundingBox();
const drawn = await quote.boundingBox().catch(() => null);
record(drawn !== null && box !== null && drawn.y + drawn.height <= box.y + 1, `above the box (${JSON.stringify({ quote: drawn, box })})`);
// Room under it: the quoted lines were drawn against the chip's edge and the typed words right under it.
const room = await page.evaluate(() => {
  const chip = document.querySelector('[data-testid="document-chat-selection"]');
  const lines = document.querySelector('[data-testid="document-chat-selection-lines"]');
  const input = document.querySelector('[data-testid="document-chat-input"]');
  if (!chip || !lines || !input) return null;
  const c = chip.getBoundingClientRect();
  return { inside: Math.round(c.bottom - lines.getBoundingClientRect().bottom), below: Math.round(input.getBoundingClientRect().top - c.bottom) };
});
record(room !== null && room.inside >= 7 && room.below >= 10, `with room under the quoted lines and under the chip (${JSON.stringify(room)})`);
await page.screenshot({ path: shot('document-selection-chat-composer.png') });

// Kept drawn in the document, the focus in the chat box: on the selected words and nothing else. Measured once its fade has run.
await page.waitForTimeout(300);
const kept = await held();
record(kept.words === 'Bravo two|Charlie three', `the selection stays drawn in the document once the focus is in the chat box (${JSON.stringify(kept)})`);
record(kept.background !== null && !/rgba\(0, 0, 0, 0\)|transparent/.test(kept.background), `in a colour, not clear (${kept.background})`);
await page.screenshot({ path: shot('document-selection-chat-held.png') });

// Pointed at, the chip draws it stronger; let go, as it was.
await quote.hover();
await page.waitForTimeout(300);
const pointed = await held();
await page.screenshot({ path: shot('document-selection-chat-pointed.png') });
record(pointed.kind === 'strong' && pointed.background !== kept.background, `pointing at the chip draws it stronger (${JSON.stringify([kept.background, pointed.background, pointed.outline])})`);
await page.getByTestId('document-chat-input').hover();
await page.waitForTimeout(300);
const left = await held();
record(left.kind === 'held' && left.background === kept.background, `and moving off it draws it as it was (${JSON.stringify(left)})`);
const chipLook = await quote.evaluate((one) => ({ cursor: getComputedStyle(one).cursor, title: one.getAttribute('title'), tab: one.tabIndex }));
record(chipLook.cursor === 'pointer' && /^(Show the selected lines in the document|Pokaż zaznaczone wiersze w dokumencie)$/.test(chipLook.title ?? '') && chipLook.tab === 0, `the chip says it can be pressed, and can be reached with the keyboard (${JSON.stringify(chipLook)})`);

// The document changes elsewhere - words put before it - and what is drawn follows the same words.
await page.getByTestId('document-prose').evaluate((prose) => {
  const { view } = prose.editor;
  view.dispatch(view.state.tr.insertText('Zulu ', 1));
});
await page.waitForTimeout(300);
const mapped = await held();
record(mapped.words === 'Bravo two|Charlie three', `an edit elsewhere leaves it on the same words (${JSON.stringify(mapped)})`);

/** Where the first drawn piece of the selection is, against the box the pages scroll in. */
async function inView() {
  return page.getByTestId('document-prose').evaluate((prose) => {
    let scroller = prose.parentElement;
    while (scroller !== null && !(/(auto|scroll)/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement;
    const mark = prose.querySelector('[data-held-selection]');
    if (scroller === null || mark === null) return null;
    const box = scroller.getBoundingClientRect();
    const at = mark.getBoundingClientRect();
    return { inside: at.top >= box.top && at.bottom <= box.bottom, top: Math.round(at.top), box: [Math.round(box.top), Math.round(box.bottom)], scrolled: scroller.scrollTop };
  });
}

// Scrolled away, a press on the chip brings it back into view, and the chat box keeps the focus.
await page.getByTestId('document-prose').evaluate((prose) => {
  let scroller = prose.parentElement;
  while (scroller !== null && !(/(auto|scroll)/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement;
  scroller?.scrollTo({ top: scroller.scrollHeight });
});
await page.waitForTimeout(400);
const away = await inView();
record(away !== null && !away.inside, `scrolled away, it is out of view (${JSON.stringify(away)})`);
await quote.getByTestId('document-chat-selection-count').click();
await page.waitForTimeout(1_000);
const back = await inView();
record(back !== null && back.inside, `a press on the chip scrolls the document to it (${JSON.stringify(back)})`);
const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
record(focused === 'document-chat-input', `with the focus left in the chat box (${focused})`);

// Away again, and Enter on the chip goes there too.
await page.getByTestId('document-prose').evaluate((prose) => {
  let scroller = prose.parentElement;
  while (scroller !== null && !(/(auto|scroll)/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement;
  scroller?.scrollTo({ top: scroller.scrollHeight });
});
await page.waitForTimeout(400);
await quote.focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(1_000);
const keyed = await inView();
record(keyed !== null && keyed.inside, `and Enter on the chip does the same (${JSON.stringify(keyed)})`);
await page.getByTestId('document-chat-input').click();

await page.getByTestId('document-chat-input').press('Enter');
// While it works, the band says where: on the lines it was given, not the whole document.
await page.getByTestId('document-writing-area').waitFor({ timeout: 5_000 }).catch(() => undefined);
const working = await page.evaluate(() => {
  const area = document.querySelector('[data-testid="document-writing-area"]')?.getBoundingClientRect();
  const prose = document.querySelector('[data-testid="document-prose"]');
  const blocks = prose?.querySelectorAll(':scope > p, :scope > h2');
  if (!area || !prose || !blocks) return null;
  const bravo = blocks[2].getBoundingClientRect();
  const charlie = blocks[3].getBoundingClientRect();
  return {
    covers: area.top <= bravo.top && area.bottom >= charlie.bottom,
    height: Math.round(area.height),
    lines: Math.round(charlie.bottom - bravo.top),
    whole: Math.round(prose.getBoundingClientRect().height),
  };
});
record(working !== null && working.covers && working.height < working.lines + 60, `while it works, only the selected lines are marked, not the whole document (${JSON.stringify(working)})`);
release();
await page.getByText('Done.').waitFor({ timeout: 8_000 }).catch(() => undefined);
const turn = asked[0]?.messages?.at(-1);
record(turn?.content === 'make these a table', `the words go as typed (${JSON.stringify(turn?.content)})`);
record(turn?.selection?.text === 'Bravo two\nCharlie three', `the selection goes with them, a block to a line (${JSON.stringify(turn?.selection?.text)})`);
record(turn?.selection?.firstBlock === 2 && turn?.selection?.lastBlock === 3, `with the top-level blocks it is in (${JSON.stringify([turn?.selection?.firstBlock, turn?.selection?.lastBlock])})`);
const blocks = (() => {
  try {
    return JSON.parse(turn?.selection?.content ?? 'null');
  } catch {
    return null;
  }
})();
record(Array.isArray(blocks) && blocks.length === 2 && blocks.every((one) => one.type === 'paragraph'), `and the blocks themselves, for the model's Markdown (${JSON.stringify(blocks)})`);
record(turn?.selection?.section === 'Plan', `and the heading it stands under (${JSON.stringify(turn?.selection?.section)})`);

const mine = page.locator('[data-testid="document-chat-message"][data-role="user"]').last();
const quoted = mine.getByTestId('document-chat-message-quote');
const quotedText = await quoted.innerText().catch(() => '');
record(quotedText.includes('Selected: 2 lines') && quotedText.includes('Bravo two') && quotedText.includes('Charlie three'), `the message in the conversation keeps the lines quoted (${JSON.stringify(quotedText)})`);
const quoteBox = await quoted.boundingBox().catch(() => null);
const wordsAt = await mine.evaluate((one) => {
  const walker = document.createTreeWalker(one, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.textContent.includes('make these a table')) {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().y;
    }
  }
  return null;
});
record(quoteBox !== null && wordsAt !== null && quoteBox.y + quoteBox.height <= wordsAt + 1, `above the words (${JSON.stringify({ quote: quoteBox, words: wordsAt })})`);
record(await quote.count() === 0, 'and the composer lets it go once it is sent');
record((await held()).count === 0, 'and the document no longer draws it');
await page.screenshot({ path: shot('document-selection-chat-sent.png') });

// Part of a line, left out with ×: the next turn goes without it.
await select(1, 1, { from: 0, to: 5 });
await page.getByTestId('document-chat-input').click();
const part = await quote.getByTestId('document-chat-selection-count').textContent().catch(() => null);
const partLines = await quote.getByTestId('document-chat-selection-lines').innerText().catch(() => '');
record(part === 'Selected: 1 line' && partLines.trim() === 'Alpha', `part of a line is one line, as selected (${JSON.stringify([part, partLines])})`);
await page.getByTestId('document-chat-selection-remove').click().catch(() => undefined);
record(await quote.count() === 0, '× takes it off the box');
record((await held()).count === 0, 'and out of the document');
await page.getByTestId('document-chat-input').fill('thanks');
await page.getByTestId('document-chat-input').press('Enter');
await page.waitForTimeout(600);
record(asked.length === 2 && asked[1].messages.at(-1).selection === undefined, `and the next turn goes without it (${JSON.stringify(asked[1]?.messages?.at(-1))})`);
record(asked[1]?.messages?.[asked[1].messages.length - 3]?.selection?.text === 'Bravo two\nCharlie three', 'while the earlier turn still carries its own');

// Everything: five lines, the first three shown and the rest a press away.
await select(0, 4);
await page.getByTestId('document-chat-input').click();
const many = await quote.getByTestId('document-chat-selection-lines').locator('span').count().catch(() => 0);
const more = await quote.getByTestId('document-chat-selection-more').textContent().catch(() => null);
record(many === 3 && more === '…2 more', `a long selection shows its first lines and how many more (${JSON.stringify([many, more])})`);
await quote.getByTestId('document-chat-selection-more').click().catch(() => undefined);
const all = await quote.getByTestId('document-chat-selection-lines').locator('span').count().catch(() => 0);
record(all === 5, `and opens to all of them (${all})`);
await page.screenshot({ path: shot('document-selection-chat-many.png') });


// Inside a table's cell, and across list items: drawn on what was selected there.
await selectIn('tr:nth-child(2) td p', 'tr:nth-child(2) td p', 0, 9);
await page.getByTestId('document-chat-input').click();
await page.waitForTimeout(300);
const cell = await held();
record(cell.words === 'Five were' && cell.background === kept.background, `part of a table's cell stays drawn (${JSON.stringify(cell)})`);
await selectIn('li:nth-child(1) p', 'li:nth-child(2) p');
await page.getByTestId('document-chat-input').click();
await page.waitForTimeout(300);
const items = await held();
record(items.words === 'Echo item|Foxtrot item' && items.background === kept.background, `and across list items (${JSON.stringify(items)})`);
// On a dark page it is drawn in the dark page's own blue, still a colour.
await page.getByTestId('document-dark-page').click();
await page.getByTestId('document-chat-input').click();
await page.waitForTimeout(300);
const dark = await held();
record(dark.words === 'Echo item|Foxtrot item' && dark.background !== null && dark.background !== kept.background && !/rgba\(0, 0, 0, 0\)/.test(dark.background), `and on a dark page, in its own colour (${dark.background})`);
await quote.getByTestId('document-chat-selection-count').click();
await page.waitForTimeout(1_600);
await page.screenshot({ path: shot('document-selection-chat-dark.png') });
await page.getByTestId('document-dark-page').click();
await page.getByTestId('document-chat-selection-remove').click().catch(() => undefined);

await graphql('mutation ($id: ID!) { deleteDocument(id: $id) }', { id });
await finish(browser);
