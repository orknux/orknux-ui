/**
 * `@Name` in a group chat's messages, set apart as a mention.
 *
 * Read the way the server reads a mention (`GroupChats.mentioned`): the name
 * whole and case-blind, after the start or anything that cannot carry a name
 * on, and followed by nothing that could - so `@Helper,` names Helper and
 * `@Helpers` does not - and the longest name first, so an agent called "Code
 * Review" is not read as one called "Code" with " Review" after it. A name may
 * have spaces in it, because an agent's often does.
 *
 * Two halves: [splitMentions] for a person's words, drawn as plain text, and
 * [rehypeMentions] for an agent's Markdown, which marks only the prose - never
 * inside code, where `@Helper` is code, nor inside a link.
 */

/** What to mark: the names that follow @, which of them are the reader's own, and the classes to mark them with. */
export interface MentionMarks {
  names: readonly string[];
  /** Names that are the reader's own, marked more strongly. */
  mine: readonly string[];
  className: string;
  mineClassName: string;
}

/** One piece of a text: words, or a mention of [mention] - the name as the list spells it. */
export interface MentionPiece {
  text: string;
  mention: string | null;
}

function patternOf(names: readonly string[]): RegExp | null {
  const usable = [...new Set(names.filter((one) => one.trim() !== ''))].sort((a, b) => b.length - a.length);
  if (usable.length === 0) return null;
  const alternatives = usable.map((one) => one.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`(^|[^\\w@])@(${alternatives})(?![\\w-])`, 'gi');
}

/** [text] cut into words and mentions of [names]; one plain piece where it names nobody. */
export function splitMentions(text: string, names: readonly string[]): MentionPiece[] {
  const pattern = patternOf(names);
  if (pattern === null) return [{ text, mention: null }];
  const pieces: MentionPiece[] = [];
  let at = 0;
  for (let hit = pattern.exec(text); hit !== null; hit = pattern.exec(text)) {
    const start = hit.index + hit[1].length;
    if (start > at) pieces.push({ text: text.slice(at, start), mention: null });
    const said = hit[2];
    const name = names.find((one) => one.toLowerCase() === said.toLowerCase()) ?? said;
    pieces.push({ text: `@${said}`, mention: name });
    at = start + said.length + 1;
    // A match can end where the next begins ("@A @B" has no character between to spare), so look again from here.
    pattern.lastIndex = at;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), mention: null });
  return pieces.length === 0 ? [{ text, mention: null }] : pieces;
}

/** Whether [name] is one of [mine], as a mention is matched: case-blind. */
export function isMine(name: string, mine: readonly string[]): boolean {
  return mine.some((one) => one.toLowerCase() === name.toLowerCase());
}

interface HastText {
  type: 'text';
  value: string;
}

interface HastElement {
  type: 'element';
  tagName: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

type HastNode = HastText | HastElement | { type: string; children?: HastNode[] };

/** A rehype plugin marking the mentions in [marks] as spans, outside code and links. */
export function rehypeMentions(marks: MentionMarks) {
  return function plugin() {
    return function transform(tree: unknown) {
      visit(tree as { children?: HastNode[] }, marks);
    };
  };
}

function visit(node: { children?: HastNode[] }, marks: MentionMarks): void {
  if (!Array.isArray(node.children)) return;
  const rebuilt: HastNode[] = [];
  for (const child of node.children) {
    const element = child as HastElement;
    if (element.type === 'element' && (element.tagName === 'code' || element.tagName === 'pre' || element.tagName === 'a')) {
      rebuilt.push(child);
      continue;
    }
    const text = child as HastText;
    if (text.type === 'text' && typeof text.value === 'string') {
      const pieces = splitMentions(text.value, marks.names);
      if (pieces.length === 1 && pieces[0].mention === null) {
        rebuilt.push(child);
        continue;
      }
      for (const piece of pieces) {
        if (piece.mention === null) {
          rebuilt.push({ type: 'text', value: piece.text });
        } else {
          const mine = isMine(piece.mention, marks.mine);
          rebuilt.push({
            type: 'element',
            tagName: 'span',
            properties: {
              className: mine ? [marks.className, marks.mineClassName] : [marks.className],
              dataMention: piece.mention,
              dataMine: mine ? 'true' : undefined,
            },
            children: [{ type: 'text', value: piece.text }],
          });
        }
      }
      continue;
    }
    visit(child as { children?: HastNode[] }, marks);
    rebuilt.push(child);
  }
  node.children = rebuilt;
}
