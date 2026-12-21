/**
 * What a message is while it is being written with code in it: blocks, each with the words before it, and
 * after the last of them whatever is in the message box itself. Issue #9.
 *
 * Fences are how a message is *sent*, and nothing somebody has to look at or count while writing one. So a
 * block is a box of its own on the page and is given its backticks here, on the way out.
 */
export interface CodePart {
  id: number;
  /** The words written before the block, as they were typed. */
  before: string;
  language: string;
  code: string;
  /** What was pasted to make it, while undoing can still give it back: null for a typed one, or once it has been worked on. */
  raw: string | null;
}

/** A fence no run of backticks in [code] can close early. */
function fenceFor(code: string): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  return '`'.repeat(Math.max(3, longest + 1));
}

/** The message as it is sent: every block fenced where it stands, and one with nothing in it left out. */
export function composeParts(parts: CodePart[], tail: string): string {
  if (parts.length === 0) return tail;
  const said: string[] = [];
  for (const part of parts) {
    if (part.before.trim() !== '') said.push(part.before.replace(/\s+$/, ''));
    if (part.code.trim() === '') continue;
    const fence = fenceFor(part.code);
    said.push(`${fence}${part.language.trim()}\n${part.code.replace(/^\s*\n/, '').replace(/\s+$/, '')}\n${fence}`);
  }
  if (tail.trim() !== '') said.push(tail.replace(/^\n+/, ''));
  return said.join('\n');
}

/** Whether there is anything in the blocks to send. */
export function partsFilled(parts: CodePart[]): boolean {
  return parts.some((part) => part.before.trim() !== '' || part.code.trim() !== '');
}

/** Languages a first line on its own is taken to name, as it would be after a fence. */
const NAMES = new Set(
  ('bash c cpp csharp css diff dockerfile go graphql html ini java javascript js json jsx kotlin kt lua make markdown md php ' +
    'powershell ps1 python py ruby rust sh shell sql swift toml ts tsx typescript xml yaml yml').split(' '),
);

/** The language [code] names, where a language's name is all it is: "kotlin" typed after the backticks, as habit has it. */
export function namedLanguage(code: string): string | null {
  const word = code.trim().toLowerCase();
  return NAMES.has(word) ? word : null;
}

/** Where a fence was just typed: the text cut into what is before its line and after it, or null where none was. */
export function fenceTyped(value: string, caret: number): { before: string; after: string } | null {
  const ahead = value.slice(0, caret);
  if (!/(^|\n)```$/.test(ahead)) return null;
  const after = value.slice(caret);
  if (after !== '' && !after.startsWith('\n')) return null;
  return { before: ahead.slice(0, -3), after: after.replace(/^\n/, '') };
}
