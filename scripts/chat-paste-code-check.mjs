/**
 * Code or terminal output pasted into the chat's box arrives fenced.
 *
 * A PowerShell error pasted into the composer went out as prose: its `+ ~~~`
 * lines became a list, its indentation went, and the fences had to be typed
 * round it by hand. Now the box fences a paste that is clearly code, with the
 * language where it is plain, and leaves everything else exactly as pasted.
 *
 * Two halves. The judgement - `pastedLanguage` - is read straight out of the
 * source and asked about texts of every kind, prose included, because the
 * failure that matters most is a paragraph wrapped as code. Then the editing,
 * in the real composer: the PowerShell sample becomes a ```powershell block,
 * Ctrl+Z straight after leaves the raw paste (the undo stack holds two steps),
 * a paragraph is untouched, and a paste with Shift held is raw.
 *
 * A report copied out of a terminal - a margin on every line, a colon after
 * each heading, a semicolon somewhere - was fenced as code; those are cases
 * now, and must come back null.
 *
 * Then the drawing: a fenced block in the box is drawn by the overlay behind
 * the textarea's words as a band with its fence lines veiled. The band's rect
 * is measured against the box's own lines - which line it starts on, how many
 * it covers, where its left edge is - because an overlay whose lines break
 * anywhere else than the box's draws its marks beside the words.
 *
 * Nothing is sent: the composer is filled, read and emptied again.
 */
import { BASE, open, record, finish } from './suite/harness.mjs';
import { pastedLanguage, insideFence, fencedPaste } from '../src/components/pastedCode.ts';

const POWERSHELL = [
  'PS C:\\Users\\micha\\Documents> $t = .\\azure-token.ps1 -Quiet       # just the token, for reuse in a pipeline',
  '.\\azure-token.ps1 : File C:\\Users\\micha\\Documents\\azure-token.ps1 cannot be loaded because running scripts is disabled',
  'on this system. ...',
  'At line:1 char:6',
  '+ $t = .\\azure-token.ps1 -Quiet       # just the token, for reuse in a ...',
  '+      ~~~~~~~~~~~~~~~~~',
  '    + CategoryInfo          : SecurityError: (:) [], PSSecurityException',
].join('\n');

const PROSE =
  'I tried running the script again this morning and it still fails.\n' +
  'Could you have a look at the execution policy on that machine? I think it was changed\n' +
  'when the laptop was re-imaged last week (or maybe the week before).';

/* ---- the judgement: text in, language out (null = pasted as it is) ---- */
const CASES = [
  ['the PowerShell error from the report', POWERSHELL, 'powershell'],
  ['a paragraph of prose', PROSE, null],
  ['one line', 'npm run typecheck', null],
  ['a link', 'https://example.invalid/some/path?with=query', null],
  ['two links', 'https://example.invalid/a\nhttps://example.invalid/b', null],
  ['text that is already fenced', '```\nls -la\ntotal 0\n```', null],
  ['a markdown list', 'Todo:\n- buy milk\n- eggs\n  - free range', null],
  ['an email header', 'From: Anna\nTo: Bob\nSubject: the deploy', null],
  ['a shell session', '$ ls -la\ntotal 8\ndrwxr-xr-x 2 me me 4096 Dec 19 10:00 .', 'bash'],
  ['a prompt with user and host', 'me@box:~/src$ git status\nOn branch main\nnothing to commit', 'bash'],
  ['a cmd.exe session', 'C:\\Users\\me>dir\n Volume in drive C has no label.', ''],
  [
    'a Python traceback',
    'Traceback (most recent call last):\n  File "main.py", line 3, in <module>\n    foo()\nNameError: name \'foo\' is not defined',
    'python',
  ],
  ['a Python REPL', '>>> 1 + 1\n2', 'python'],
  ['a Python function', 'def add(a, b):\n    return a + b', 'python'],
  [
    'a Java stack trace',
    'Exception in thread "main" java.lang.NullPointerException\n\tat com.example.App.run(App.java:12)\n\tat com.example.App.main(App.java:5)',
    'java',
  ],
  [
    'a Kotlin stack trace',
    'java.lang.IllegalStateException: boom\n\tat io.example.Thing.go(Thing.kt:41)\n\tat io.example.MainKt.main(Main.kt:7)',
    'kotlin',
  ],
  ['Kotlin', 'fun main() {\n    val x = 1\n    println(x)\n}', 'kotlin'],
  ['TypeScript', "import { a } from './a';\nexport const b: number = a + 1;", 'typescript'],
  ['a JavaScript stack trace', 'TypeError: x is undefined\n    at run (/app/index.js:10:5)\n    at main (/app/index.js:20:3)', 'javascript'],
  ['JSON', '{\n  "name": "orknux",\n  "version": "1.6.2"\n}', 'json'],
  ['YAML', 'services:\n  dev:\n    image: node:22', 'yaml'],
  ['HTML', '<div class="a">\n  <span>hi</span>\n</div>', 'html'],
  ['XML', '<?xml version="1.0"?>\n<project>\n  <version>1</version>\n</project>', 'xml'],
  ['a diff', 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n-old\n+new', 'diff'],
  ['C-like code with no language marker', 'int x = 1;\nx++;\nprintf("%d", x);', ''],
  ['a set of shell commands', 'cd orknux-ui\ndocker compose run --rm dev npm run typecheck\ngit status', 'bash'],
  // A report is prose however it was copied: the sentence from the report that was fenced, and the shapes a terminal gives it.
  ['the sentence that was fenced', 'Models page, provider form and Add Model: Anthropic, OpenAI, Ollama and Gemini marks, not white squares.', null],
  [
    'the same, wrapped and indented by a terminal',
    '  Models page, provider form and Add Model: Anthropic, OpenAI, Ollama and Gemini\n  marks, not white squares.',
    null,
  ],
  [
    'a report with headings, a colon on every line',
    'Fixed:\n  Models: Anthropic, OpenAI, Ollama and Gemini marks, not white squares.\n  Chat: the picker draws them too.',
    null,
  ],
  [
    "a report with a semicolon and brackets in it",
    '● Done. What changed:\n\n  Models page, provider form and Add Model: Anthropic, OpenAI, Ollama and Gemini marks, not white squares.\n' +
      '  Chat header (model picker): the same marks; the fallback is the initial (no white square).\n' +
      '  Files: src/components/ProviderMark.tsx (new), src/pages/models/ModelsPage.tsx',
    null,
  ],
  ['a bulleted report', '  - Models page: marks, not white squares, on every provider row.\n  - Chat: the picker draws the same marks.', null],
  ['two commands', 'git status\ndocker compose run --rm dev npm run typecheck', 'bash'],
  ['code indented by a terminal', '  const a = 1;\n  if (a > 0) {\n    run(a);\n  }', ''],
  ['Kotlin under a KDoc of sentences', '/**\n * Reads the thing and returns what it found in the list.\n */\nfun read(): Int {\n    return 1\n}', 'kotlin'],
  ['a Java trace without its first line', '\tat com.example.App.run(App.java:12)\n\tat com.example.App.main(App.java:5)', 'java'],
];
for (const [what, text, wanted] of CASES) {
  const got = pastedLanguage(text);
  record(got === wanted, `${what}: ${JSON.stringify(got)}${got === wanted ? '' : `, wanted ${JSON.stringify(wanted)}`}`);
}
record(insideFence('look:\n```bash\nls\n') && !insideFence('```\nls\n```\nand '), 'a caret inside an open fence is told from one after a closed fence');
record(
  fencedPaste('\n  a\n  b\n\n', 'x', 'see') === '\n```x\n  a\n  b\n```\n' && fencedPaste('a\nb', '', '') === '```\na\nb\n```\n',
  'the fence goes on a line of its own, keeps the indentation, drops blank ends, and leaves the caret on a new line',
);

/* ---- the composer ---- */
const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });
await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
const composer = page.locator('#chat-composer');
await composer.waitFor({ state: 'visible', timeout: 20_000 });
await page.waitForTimeout(800);
const held = await composer.inputValue();

/** A paste as the clipboard would deliver it: a trusted paste's default is not run for a synthetic one, so what lands is the page's doing. */
const paste = (text) =>
  composer.evaluate((box, pasted) => {
    const transfer = new DataTransfer();
    transfer.setData('text/plain', pasted);
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, text);

await composer.fill('');
await composer.click();
await composer.pressSequentially('Why does this fail? ');
await paste(POWERSHELL);
await page.waitForTimeout(200);
const fenced = await composer.inputValue();
record(
  fenced === `Why does this fail? \n\`\`\`powershell\n${POWERSHELL}\n\`\`\`\n`,
  `the PowerShell output is fenced as powershell, on its own lines (${JSON.stringify(fenced.slice(0, 60))}…)`,
);
const caret = await composer.evaluate((box) => [box.selectionStart, box.value.length]);
record(caret[0] === caret[1], `and the caret is after the closing fence, on a new line (${caret[0]} of ${caret[1]})`);

/* ---- the fenced block is drawn as one, behind the box's own lines ---- */
/** Where the overlay drew the block, against where the box's lines are: its top edge, line height and the block's lines. */
const band = () =>
  page.evaluate(() => {
    const box = document.querySelector('#chat-composer');
    const block = document.querySelector('[data-composer-code]');
    const overlay = document.querySelector('[data-testid="chat-composer-ghost"]');
    if (box === null || block === null || overlay === null) return null;
    const style = getComputedStyle(box);
    const over = getComputedStyle(overlay);
    const boxRect = box.getBoundingClientRect();
    const rect = block.getBoundingClientRect();
    const fences = [...block.querySelectorAll('[data-composer-fence]')].map((one) => getComputedStyle(one).backgroundColor);
    // Faint, not covered (issue #9): a solid cover left a three-character gap with what follows looking indented. The veil is
    // translucent - the backticks show through dimmed - and sits on the backticks only.
    const solid = [...block.querySelectorAll('[data-composer-fence]')].every((one) => {
      const colour = getComputedStyle(one).backgroundColor;
      // rgba(r, g, b, a) or, for a colour-mix, color(srgb r g b / a); no alpha written means fully opaque.
      const alpha = colour.match(/rgba\([^)]*,\s*([\d.]+)\)$/) ?? colour.match(/\/\s*([\d.]+)\)$/);
      const opacity = alpha === null ? 1 : parseFloat(alpha[1]);
      return !/transparent/.test(colour) && opacity > 0.2 && opacity < 0.95 && /^`{3,}$/.test(one.textContent ?? '');
    });
    const label = getComputedStyle(block.querySelector('[data-composer-fence]'), '::after').content;
    return {
      lineHeight: parseFloat(style.lineHeight),
      // The top of the box's text, where its first line is drawn, scrolled as it is.
      textTop: boxRect.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop) - box.scrollTop,
      textLeft: boxRect.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
      top: rect.top,
      left: rect.left,
      height: rect.height,
      background: getComputedStyle(block).backgroundColor,
      fences,
      solid,
      label,
      sameFont: over.fontFamily === style.fontFamily && over.fontSize === style.fontSize && over.lineHeight === style.lineHeight,
    };
  });
{
  const drawn = await band();
  record(drawn !== null, 'the pasted block is drawn as a block in the composer');
  if (drawn !== null) {
    const line = Math.round((drawn.top - drawn.textTop) / drawn.lineHeight);
    record(
      line === 1 && Math.abs(drawn.top - (drawn.textTop + drawn.lineHeight)) <= 1,
      `its band starts on the box's second line, under the question (${(drawn.top - drawn.textTop).toFixed(1)}px down, a line is ${drawn.lineHeight}px)`,
    );
  }
}


await page.keyboard.press('Control+Z');
await page.waitForTimeout(200);
const undone = await composer.inputValue();
record(undone === `Why does this fail? ${POWERSHELL}`, `Ctrl+Z straight after takes the fences away and keeps the paste (${JSON.stringify(undone.slice(0, 60))}…)`);

/* Undoing a replacement selects what it restores; left so, the next key typed over the whole paste. */
const afterUndo = await composer.evaluate((box) => [box.selectionStart, box.selectionEnd, box.value.length]);
record(afterUndo[0] === afterUndo[2] && afterUndo[1] === afterUndo[2], `and leaves the caret after the paste, nothing selected (${JSON.stringify(afterUndo)})`);

/* What React holds has to follow the box, or the next keystroke puts the fences back. */
await composer.pressSequentially('!');
const typed = await composer.inputValue();
record(typed === `Why does this fail? ${POWERSHELL}!`, 'and typing after the undo carries on from the raw paste');

await composer.fill('');
await paste(PROSE);
await page.waitForTimeout(200);
/* A synthetic paste of text the page leaves alone inserts nothing, so an untouched paste is an empty box. */
record((await composer.inputValue()) === '', 'a paragraph of prose is not taken over');

await composer.fill('');
await page.keyboard.down('Shift');
await paste(POWERSHELL);
await page.keyboard.up('Shift');
await page.waitForTimeout(200);
record((await composer.inputValue()) === '', 'with Shift held (Ctrl+Shift+V) the paste is left raw, never fenced');

await composer.fill('```\n');
await composer.evaluate((box) => box.setSelectionRange(box.value.length, box.value.length));
await paste(POWERSHELL);
await page.waitForTimeout(200);
record((await composer.inputValue()) === '```\n', 'a paste inside a fence already open is not fenced again');

/* ---- a block typed rather than pasted, drawn the same ---- */
await composer.fill('Look:\n```js\nconst a = 1;\nrun(a);\n```\nand again');
await page.waitForTimeout(200);
{
  const drawn = await band();
  if (drawn === null) {
    record(false, 'a block typed into the box is drawn too');
  } else {
    record(
      Math.abs(drawn.top - (drawn.textTop + drawn.lineHeight)) <= 1 && Math.abs(drawn.height - 4 * drawn.lineHeight) <= 1,
      `a typed block's band covers its four lines exactly (${(drawn.top - drawn.textTop).toFixed(1)}px down, ${drawn.height.toFixed(1)}px high, a line is ${drawn.lineHeight}px)`,
    );
    record(Math.abs(drawn.left - drawn.textLeft) <= 1, `and starts where the box's text does (${drawn.left.toFixed(1)} and ${drawn.textLeft.toFixed(1)})`);
    record(!/rgba\(0, 0, 0, 0\)|transparent/.test(drawn.background), `it is tinted (${drawn.background})`);
    record(
      drawn.fences.length === 2 && drawn.fences.every((one) => !/rgba\(0, 0, 0, 0\)|transparent/.test(one)),
      `and its two fence lines are veiled (${JSON.stringify(drawn.fences)})`,
    );
    record(drawn.solid, `the backticks alone are veiled faint, not covered - no gap, and nothing typed after them is hidden (${JSON.stringify(drawn.fences)})`);
    record(drawn.label === 'none' || drawn.label === 'normal' || drawn.label === '""', `and a fence with a language draws no label over the box either (${drawn.label})`);
    record(drawn.sameFont, 'the overlay is in the same font, size and line height as the box, so its lines break where the box breaks them');
  }
}
await composer.fill('Look:\n\n```\nx\n```\n\nafter');
await page.waitForTimeout(200);
{
  const drawn = await band();
  record(
    drawn !== null && Math.abs(drawn.top - (drawn.textTop + 2 * drawn.lineHeight)) <= 1,
    `a blank line above a block is kept, so the band starts on the third line (${drawn === null ? 'none' : (drawn.top - drawn.textTop).toFixed(1)}px down)`,
  );
  // A plain ``` says nothing at all: no "code" placeholder in the box.
  record(drawn !== null && (drawn.label === 'none' || drawn.label === 'normal' || drawn.label === '""'), `and a plain fence draws no label (${drawn?.label})`);
}
// Words typed straight after ``` are drawn: the cover is over the backticks only, never over what is typed.
await composer.fill('```hello there');
await page.waitForTimeout(200);
const typedAfter = await page.evaluate(() => {
  const fence = document.querySelector('[data-composer-fence]');
  return { covered: fence?.textContent ?? null, coverWidth: fence ? Math.round(fence.getBoundingClientRect().width) : null };
});
record(typedAfter.covered === '```' && (typedAfter.coverWidth ?? 999) < 60, `typing after an opening fence stays visible: only "\`\`\`" is covered (${JSON.stringify(typedAfter)})`);
await composer.fill('no fence here');
await page.waitForTimeout(200);
record((await page.locator('[data-composer-code]').count()) === 0, 'a box with no fence draws no band');
await composer.fill(held);
await finish(browser);
