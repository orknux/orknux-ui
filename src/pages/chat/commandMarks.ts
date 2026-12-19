/** A piece of the composer's text, and whether it is a command the chat knows. */
export interface MarkedPiece {
  text: string;
  command: boolean;
}

/**
 * The composer's text cut where it names a command: `/goal` (or any slash
 * command the chat offers) at the very start, and `!skill` - the workspace's
 * marker and a skill this agent can load - anywhere, as a word of its own.
 * Only commands that exist are marked, so a path like `/usr` or a stray `!`
 * stays plain text. Pure, for the overlay that draws the marks.
 */
export function commandPieces(draft: string, commands: Set<string>, marker: string | null, skills: Set<string>): MarkedPiece[] {
  const marks: Array<[number, number]> = [];
  const slash = /^\/([a-z][\w-]*)(?=\s|$)/i.exec(draft);
  if (slash !== null && commands.has(slash[1].toLowerCase())) marks.push([0, slash[0].length]);
  if (marker !== null && marker !== '' && skills.size > 0) {
    const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const word = new RegExp(`(^|\\s)(${escaped}([\\w-]+(?:=[^\\s]*)?))`, 'g');
    for (let found = word.exec(draft); found !== null; found = word.exec(draft)) {
      const key = found[3].split('=')[0].toLowerCase();
      if (!skills.has(key)) continue;
      const start = found.index + found[1].length;
      marks.push([start, start + found[2].length]);
    }
  }
  if (marks.length === 0) return [{ text: draft, command: false }];
  marks.sort((a, b) => a[0] - b[0]);
  const pieces: MarkedPiece[] = [];
  let at = 0;
  for (const [from, to] of marks) {
    if (from < at) continue;
    if (from > at) pieces.push({ text: draft.slice(at, from), command: false });
    pieces.push({ text: draft.slice(from, to), command: true });
    at = to;
  }
  if (at < draft.length) pieces.push({ text: draft.slice(at), command: false });
  return pieces;
}

/** One line of a fenced block in the composer, and whether it is a fence (```) rather than code. */
export interface FencedLine {
  text: string;
  fence: boolean;
}

/** A stretch of the composer's text: plain (with its commands marked), or a fenced block drawn as code. */
export type ComposerSegment = { kind: 'text'; pieces: MarkedPiece[] } | { kind: 'code'; lines: FencedLine[] };

const FENCE_LINE = /^ {0,3}(```|~~~)/;

/** Whether the text holds a fence at the start of any line, which is when the overlay has a block to draw. */
export function hasFence(draft: string): boolean {
  return /(^|\n) {0,3}(```|~~~)/.test(draft);
}

/** The pieces that fall between `from` and `to` of the text they were cut from. */
function slicePieces(pieces: MarkedPiece[], from: number, to: number): MarkedPiece[] {
  const out: MarkedPiece[] = [];
  let at = 0;
  for (const piece of pieces) {
    const end = at + piece.text.length;
    const a = Math.max(at, from);
    const b = Math.min(end, to);
    if (a < b) out.push({ text: piece.text.slice(a - at, b - at), command: piece.command });
    at = end;
  }
  return out;
}

/**
 * The composer's text cut into plain stretches and fenced blocks, for the
 * overlay that draws a block as a band behind its lines - the lines from an
 * opening fence to its closing one, or to the end while it is still open.
 *
 * A block is drawn as a block, so the newline on either side of it is the
 * block's own edge and is taken off the text beside it: the lines then fall
 * where the textarea puts them. A stretch that ends in a newline right before
 * a block gets a zero-width space after it, because a block's last newline
 * makes no line of its own when it is drawn, and it does in a textarea.
 */
export function composerSegments(draft: string, pieces: MarkedPiece[]): ComposerSegment[] {
  const blocks: Array<[number, number]> = [];
  let open: number | null = null;
  let at = 0;
  for (const line of draft.split('\n')) {
    const end = at + line.length;
    if (FENCE_LINE.test(line)) {
      if (open === null) open = at;
      else {
        blocks.push([open, end]);
        open = null;
      }
    }
    at = end + 1;
  }
  if (open !== null) blocks.push([open, draft.length]);
  if (blocks.length === 0) return [{ kind: 'text', pieces }];

  const segments: ComposerSegment[] = [];
  let from = 0;
  for (const [start, end] of blocks) {
    const before = start > from ? start - 1 : start; // the newline the block's top edge stands for
    if (before > from) {
      const text = slicePieces(pieces, from, before);
      if (draft[before - 1] === '\n') text.push({ text: '​', command: false });
      segments.push({ kind: 'text', pieces: text });
    } else if (before === from && start > from) {
      // Only that newline: a blank line above the block.
      segments.push({ kind: 'text', pieces: [{ text: '​', command: false }] });
    }
    // Inside a block only its opening and closing lines can look like a fence: another would have closed it.
    const lines = draft.slice(start, end).split('\n').map((text) => ({ text, fence: FENCE_LINE.test(text) }));
    segments.push({ kind: 'code', lines });
    from = draft[end] === '\n' ? end + 1 : end;
  }
  if (from < draft.length) segments.push({ kind: 'text', pieces: slicePieces(pieces, from, draft.length) });
  return segments;
}
