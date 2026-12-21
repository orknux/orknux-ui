/**
 * Code or terminal output pasted into a box that is rendered as markdown is
 * put in a fenced block, with a language where one is plain.
 *
 * Pasted bare, a PowerShell error reads as prose: the `+ ~~~` markers become a
 * list, the indentation goes, a `#` comment turns into a heading, and the reply
 * quotes back something nobody wrote. The fences were being typed by hand.
 *
 * Two halves. `pastedLanguage` is the judgement - pure, so it can be read and
 * tested on its own, and deliberately reluctant: a paragraph wrapped as code is
 * a worse surprise than a stack trace left bare, so anything that is not
 * clearly code is left alone. `pasteAsCode` is the editing, and it goes through
 * the box's own editing commands so the browser's undo has two steps: the raw
 * text as a plain paste would have left it, then the fenced version. Ctrl+Z
 * straight after takes the fences away and keeps the paste. Shift held while
 * pasting (Ctrl+Shift+V, which already means "as plain text") pastes raw.
 */
import type { ClipboardEvent as ReactClipboardEvent } from 'react';

/** A line somebody typed at a prompt, or a REPL's. */
const PROMPTS: RegExp[] = [
  /^PS [A-Za-z]:\\[^>\n]*>/, // PowerShell on Windows
  /^PS \/[^>\n]*>/, // PowerShell elsewhere
  /^[A-Za-z]:\\[^>\n]*>/, // cmd.exe
  /^\$ \S/, // sh
  /^[\w.-]+@[\w.-]+(:\S*)?\s?[$#] /, // user@host:~$
  /^\[[\w.-]+@[\w.-]+[^\]]*\][$#] /, // [user@host dir]$
  /^>>> /, // Python
  /^In \[\d+\]: /, // IPython
];
const POWERSHELL_PROMPT = /^PS (?:[A-Za-z]:\\|\/)[^>\n]*>/;
const SHELL_PROMPT = [/^\$ \S/, /^[\w.-]+@[\w.-]+(:\S*)?\s?[$#] /, /^\[[\w.-]+@[\w.-]+[^\]]*\][$#] /];

/** PowerShell's own error furniture. */
const POWERSHELL_MARKS: RegExp[] = [
  /^At line:\d+ char:\d+/,
  /^\s*\+ ~+\s*$/,
  /^\s*\+ (CategoryInfo|FullyQualifiedErrorId)\s*:/,
];

/** A stack trace, from the languages people paste them from. */
const PYTHON_TRACE = [/^Traceback \(most recent call last\):/, /^\s*File ".+", line \d+/];
const JVM_TRACE = [
  /^\s+at [\w$.<>/]+\([\w$.<>\s]*(:\d+)?\)\s*$/,
  /^Exception in thread "/,
  /^Caused by: [\w.$]+(Exception|Error)\b/,
];
const JS_TRACE = [/^\s+at .+\(.+:\d+:\d+\)\s*$/, /^\s+at \S+:\d+:\d+\s*$/];

const DIFF = [/^@@ -\d+(,\d+)? \+\d+(,\d+)? @@/, /^diff --git /];

/** A line that starts the way code starts and prose does not. */
const KEYWORD =
  /^\s*(import\s+[\w{*]|from\s+[\w.]+\s+import\s|def\s+\w+\s*\(|class\s+[A-Z]\w*|(data\s+|sealed\s+)?class\s+\w+\s*[:({<]|fun\s+[\w<.]+\s*\(|function\s*\w*\s*\(|(const|let|var|val)\s+\w+\s*[:=]|package\s+[\w.]+;?\s*$|(public|private|protected|internal)\s+(static\s+|final\s+|abstract\s+|override\s+|suspend\s+)*(class|interface|enum|object|fun|void|val|var|[\w<>[\]]+\s+\w+\s*[(=;])|#include\s*[<"]|return\b.*;\s*$|(if|for|while|switch)\s*\(.*\)\s*\{?\s*$|SELECT\s.+\sFROM\s|export\s+(default\s+)?(const|function|class|interface|type)\b|interface\s+[A-Z]\w*)/;

/** A command at the start of a line, the way a script or a set of instructions is written. */
const COMMAND =
  /^\s*(sudo|cd|ls|echo|export|curl|wget|git|docker|kubectl|npm|npx|yarn|pip|apt|apt-get|brew|mvn|\.\/mvnw|make|chmod|chown|mkdir|rm|cp|mv|cat|grep|ssh|scp|systemctl|journalctl|helm|terraform|az|aws|gcloud)\s/;

/** Indented the way code is, and not the way a nested list item is. */
const INDENTED = /^( {2,}|\t)\S/;
const LIST_ITEM = /^\s*([-*+•]|\d+[.)])\s/;
const ENDS_LIKE_CODE = /[;{}]\s*$/;
const STARTS_LIKE_CODE = /^\s*[}\])]/;

const POWERSHELL_WORDS = /\b(Get|Set|New|Remove|Invoke|Write|Import|Export|Start|Stop|Select|Where|ForEach|Out|Test|Add|Install|Update)-[A-Z][A-Za-z]+\b/;
const HTML_TAG = /<(!doctype|html|head|body|div|span|p|a|ul|ol|li|table|tr|td|script|style|form|input|button|img|section|main|nav|header|footer)[\s>/]/i;
const YAML_LINE = /^\s*(#.*|-(\s.*)?|[\w.\-"'/]+:(\s.*)?|---|\.\.\.)$/;
const YAML_KEY = /^\s*(-\s+)?[\w.\-"'/]+:(\s|$)/;
const YAML_NESTED_KEY = /^\s+(-\s+)?[\w.\-"'/]+:(\s|$)/;

/** Punctuation prose does not use and code does. */
const CODE_PUNCTUATION = /[{};=]|=>|\(\)|&&|\|\|/;
/** A list's or a report's bullet, taken off before a line is read as a sentence. */
const BULLET = /^\s*([-*+•●⎿]|\d+[.)])\s+/;
/** A comment: written in words, and still part of the code around it. */
const COMMENT = /^\s*(#|\/\/|\/\*|\*|--\s|<!--|;)/;
/** A word as prose has it: letters, maybe quoted or bracketed, maybe followed by a comma or a full stop. */
const PROSE_WORD = /^[("'“‘]?[A-Za-zÀ-ž][A-Za-zÀ-ž'’-]*[)"'”’]?[.,:;!?…]*[)"'”’]?$/;

/**
 * Whether a line reads as a sentence: five words or more, nearly all of them
 * plain words, and none of code's punctuation. A comment does not count - it
 * is prose inside code - and neither does a command, whose words are names.
 */
function proseLike(line: string): boolean {
  if (COMMENT.test(line) || COMMAND.test(line) || KEYWORD.test(line)) return false;
  const bare = line.replace(BULLET, '').trim();
  if (/[{}]|=>|;\s*$|\s=\s/.test(bare)) return false;
  const tokens = bare.split(/\s+/);
  if (tokens.length < 5) return false;
  const words = tokens.filter((token) => PROSE_WORD.test(token)).length;
  return words / tokens.length >= 0.75;
}

/** The lines without the indentation all of them share. */
function dedent(lines: string[]): string[] {
  const margins = lines.map((line) => /^[ \t]*/.exec(line)?.[0].length ?? 0);
  const common = margins.length === 0 ? 0 : Math.min(...margins);
  return common === 0 ? lines : lines.map((line) => line.slice(common));
}

const anyLine = (lines: string[], patterns: RegExp[]) => lines.some((line) => patterns.some((one) => one.test(line)));
const countLines = (lines: string[], pattern: RegExp) => lines.filter((line) => pattern.test(line)).length;

function isJson(text: string): boolean {
  const body = text.trim();
  if (!/^[[{]/.test(body) || !/[\]}]$/.test(body)) return false;
  try {
    JSON.parse(body);
    return true;
  } catch {
    return false;
  }
}

function isMarkup(text: string, lines: string[]): boolean {
  const body = text.trim();
  if (!body.startsWith('<') || !body.endsWith('>')) return false;
  return countLines(lines, /<\/?[A-Za-z!?][\w:.-]*[^<>]*>/) >= 2 && /<\/[A-Za-z][\w:.-]*\s*>|\/>|<\?xml|<!doctype/i.test(body);
}

function isYaml(lines: string[]): boolean {
  if (!lines.every((line) => YAML_LINE.test(line) || INDENTED.test(line))) return false;
  if (countLines(lines, YAML_KEY) < 2) return false;
  // A heading followed by a list is a note, not configuration: YAML is told by its nesting.
  return lines[0] === '---' || countLines(lines, YAML_NESTED_KEY) >= 1;
}

/**
 * The language a pasted text is in: a fence's info string (`powershell`,
 * `python`, ...), `''` for code whose language is not plain, and `null` for
 * anything that should be pasted as it is - prose, a single line, a link, or
 * text that already carries fences of its own.
 */
export function pastedLanguage(pasted: string): string | null {
  const text = pasted.replace(/\r\n?/g, '\n');
  if (text.includes('```')) return null;
  // A copy out of a terminal carries the terminal's margin on every line; that is not code's indentation.
  const raw = text.split('\n').filter((line) => line.trim() !== '');
  const lines = dedent(raw);
  if (lines.length < 2) return null;

  // Traces are told by their own indentation, so they are read off the lines as pasted.
  const prompt = anyLine(lines, PROMPTS);
  const powershellMarks = anyLine(lines, POWERSHELL_MARKS);
  const pythonTrace = anyLine(raw, PYTHON_TRACE);
  const jvmTrace = anyLine(raw, JVM_TRACE);
  const jsTrace = anyLine(raw, JS_TRACE);
  const diff = anyLine(lines, DIFF) || (anyLine(lines, [/^--- \S/]) && anyLine(lines, [/^\+\+\+ \S/]));
  const json = isJson(text);
  const markup = isMarkup(text, lines);
  const yaml = !json && !markup && isYaml(lines);

  const keywords = countLines(lines, KEYWORD);
  const commands = countLines(lines, COMMAND);
  const indented = lines.filter((line) => INDENTED.test(line) && !LIST_ITEM.test(line)).length;
  const endings = lines.filter((line) => ENDS_LIKE_CODE.test(line) || STARTS_LIKE_CODE.test(line)).length;
  // Code's punctuation, counted by the line and not found once anywhere: one semicolon in a report is still a report.
  const punctuated = lines.filter((line) => CODE_PUNCTUATION.test(line) && !proseLike(line)).length;

  /*
   * What is unmistakable - a prompt, a trace, a diff, a document that parses -
   * is code whatever else the text says. Short of that, a text whose lines
   * mostly read as sentences is prose, and stays as it was pasted: a report
   * copied out of a terminal has its margin, a colon after a heading, a
   * semicolon somewhere, and every one of those was enough on its own.
   */
  const unmistakable = prompt || powershellMarks || pythonTrace || jvmTrace || jsTrace || diff || json || markup;
  const sentences = lines.filter(proseLike).length;
  if (!unmistakable && keywords < 2 && sentences * 2 >= lines.length) return null;

  const code =
    unmistakable ||
    yaml ||
    keywords >= 2 ||
    (keywords >= 1 && (indented >= 1 || endings >= 1)) ||
    (indented >= 2 && punctuated >= Math.max(2, lines.length * 0.3)) ||
    (endings >= 2 && endings >= lines.length * 0.4) ||
    commands >= Math.max(2, lines.length * 0.6);
  if (!code) return null;

  if (diff) return 'diff';
  if (powershellMarks || lines.some((line) => POWERSHELL_PROMPT.test(line))) return 'powershell';
  if (pythonTrace || anyLine(lines, [/^>>> /, /^In \[\d+\]: /, /^#!.*python/])) return 'python';
  if (anyLine(lines, SHELL_PROMPT) || anyLine(lines, [/^#!\/(usr\/)?bin\/(env\s+)?(ba|z|da)?sh\b/])) return 'bash';
  if (json) return 'json';
  if (markup) return HTML_TAG.test(text) ? 'html' : 'xml';
  if (yaml) return 'yaml';
  if (POWERSHELL_WORDS.test(text) && /\$\w+/.test(text)) return 'powershell';
  if (anyLine(raw, [/^\s+at .+\.kt:\d+\)/]) || anyLine(lines, [/^\s*fun\s/, /^\s*(data|sealed)\s+class\s/])) return 'kotlin';
  if (jvmTrace || anyLine(lines, [/^\s*import\s+java\./, /\bSystem\.out\./, /^\s*public\s+(final\s+)?(class|interface|static)\s/])) {
    return 'java';
  }
  if (anyLine(lines, [/^\s*def\s+\w+\s*\(.*\)\s*(->\s*.+)?:\s*$/, /^\s*from\s+[\w.]+\s+import\s/])) return 'python';
  if (
    anyLine(lines, [
      /^\s*(export\s+)?(interface|type)\s+[A-Z]\w*/,
      /^\s*import\s.+\sfrom\s+['"]/,
      /\b(const|let)\s+\w+\s*:\s*[\w<[]/,
      /\)\s*:\s*(string|number|boolean|void|Promise<)/,
    ])
  ) {
    return 'typescript';
  }
  if (jsTrace) return 'javascript';
  if (commands >= Math.max(2, lines.length * 0.6)) return 'bash';
  return '';
}

/**
 * Whether the caret, with `before` ahead of it, is inside a fenced block that is
 * still open - where a paste is already code and must not be fenced again.
 */
export function insideFence(before: string): boolean {
  const fences = before.replace(/\r\n?/g, '\n').match(/^ {0,3}(```|~~~)/gm);
  return fences !== null && fences.length % 2 === 1;
}

/**
 * What goes in the box for `pasted` in `language`, with `before` ahead of the
 * caret: the fence on a line of its own, the code without the blank lines and
 * trailing space a copy picks up at its ends, and a line after the closing fence
 * for the caret to land on.
 */
export function fencedPaste(pasted: string, language: string, before: string): string {
  const code = trimmedPaste(pasted);
  const opening = before === '' || before.endsWith('\n') ? '' : '\n';
  return `${opening}\`\`\`${language}\n${code}\n\`\`\`\n`;
}

/*
 * Whether Shift is down. A paste event does not carry the modifier keys, so the
 * keyboard is listened to instead; Ctrl+Shift+V is the one paste that is never
 * fenced, because it already means "as plain text".
 */
let shiftHeld = false;
if (typeof window !== 'undefined') {
  const note = (event: KeyboardEvent) => {
    shiftHeld = event.shiftKey;
  };
  window.addEventListener('keydown', note, true);
  window.addEventListener('keyup', note, true);
  window.addEventListener('blur', () => {
    shiftHeld = false;
  });
}

/**
 * Types `text` over the box's selection as an edit of its own, so it is one step
 * on the browser's undo stack and fires the `input` a controlled box listens to.
 */
function typeInto(box: HTMLTextAreaElement, text: string) {
  if (document.execCommand('insertText', false, text)) return;
  // Where the command is not there, the text still goes in and React still hears it; only the undo step is lost.
  box.setRangeText(text, box.selectionStart, box.selectionEnd, 'end');
  box.dispatchEvent(new Event('input', { bubbles: true }));
}

/** The code without the blank lines and trailing space a copy picks up at its ends. */
function trimmedPaste(pasted: string): string {
  return pasted.replace(/\r\n?/g, '\n').replace(/^\s*\n/, '').replace(/\s+$/, '');
}

/**
 * What a paste is, where it is code: for a box that gives it a block of its own rather than fences (CodeBoxes).
 * One fenced block and nothing else is that block. Null for everything `pasteAsCode` leaves alone.
 */
export function pastedAsCode(event: ReactClipboardEvent<HTMLTextAreaElement>): { code: string; language: string; raw: string } | null {
  if (event.defaultPrevented || shiftHeld) return null;
  const data = event.clipboardData;
  if (data === null || data.files.length > 0) return null;
  const raw = data.getData('text/plain').replace(/\r\n?/g, '\n');
  if (insideFence(event.currentTarget.value.slice(0, event.currentTarget.selectionStart))) return null;
  const fenced = /^\s*```([\w+#.-]*)[ \t]*\n([\s\S]*?)\n?```\s*$/.exec(raw);
  if (fenced !== null && !fenced[2].includes('```')) return { code: fenced[2], language: fenced[1], raw };
  const language = pastedLanguage(raw);
  return language === null ? null : { code: trimmedPaste(raw), language, raw };
}

/**
 * A textarea's paste handler: fences the paste when it is code, and returns
 * whether it did. Leaves alone a paste somebody else has already taken
 * (`defaultPrevented`), one that carries files, a Shift-paste, and a paste
 * into a block that is already fenced.
 */
export function pasteAsCode(event: ReactClipboardEvent<HTMLTextAreaElement>): boolean {
  if (event.defaultPrevented || shiftHeld) return false;
  const data = event.clipboardData;
  if (data === null || data.files.length > 0) return false;
  const raw = data.getData('text/plain');
  const language = pastedLanguage(raw);
  if (language === null) return false;

  const box = event.currentTarget;
  const start = box.selectionStart;
  const before = box.value.slice(0, start);
  if (insideFence(before)) return false;

  event.preventDefault();
  box.focus();
  // Step one is the paste as it would have been, so undo comes back to it.
  const text = raw.replace(/\r\n?/g, '\n');
  typeInto(box, text);
  box.setSelectionRange(start, start + text.length);
  typeInto(box, fencedPaste(text, language, before));

  /*
   * Undoing a replacement selects what it puts back, so straight after Ctrl+Z
   * the whole raw paste was selected and the next key typed over it. The caret
   * goes to the paste's end instead, as a plain paste would have left it. Only
   * for the very next edit: anything typed first is somebody working on.
   */
  const end = start + text.length;
  box.addEventListener(
    'input',
    (next) => {
      if ((next as InputEvent).inputType === 'historyUndo' && box.selectionStart === start && box.selectionEnd === end) {
        box.setSelectionRange(end, end);
      }
    },
    { once: true },
  );
  return true;
}
