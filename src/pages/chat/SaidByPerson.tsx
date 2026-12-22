import { Markdown } from '../../components/Markdown';
import styles from './SaidByPerson.module.css';

/** A piece of what a person wrote: their words as typed, or a fenced block with its fences. */
export interface SaidPiece {
  code: boolean;
  text: string;
}

/**
 * [text] cut at its fenced code blocks, in order.
 *
 * A fence is closed by one of its own kind at least as long, as Markdown has it; one that is never closed is
 * not a block, and stays words.
 */
export function saidPieces(text: string): SaidPiece[] {
  const lines = text.split('\n');
  const pieces: SaidPiece[] = [];
  let words: string[] = [];
  const say = () => {
    // The line breaks between words and a block are the block's own room, not empty lines of the words.
    const said = words.join('\n').replace(/^\n+|\n+$/g, '');
    if (said.trim() !== '') pieces.push({ code: false, text: said });
    words = [];
  };
  for (let at = 0; at < lines.length; at += 1) {
    const open = /^ {0,3}(`{3,}|~{3,})([^`]*)$/.exec(lines[at]);
    const end = open === null ? -1 : lines.findIndex((line, index) => {
      const close = index > at ? /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line) : null;
      return close !== null && close[1][0] === open[1][0] && close[1].length >= open[1].length;
    });
    if (end === -1) { words.push(lines[at]); continue; }
    say();
    pieces.push({ code: true, text: lines.slice(at, end + 1).join('\n') });
    at = end;
  }
  say();
  return pieces;
}

/**
 * A person's own message in a chat: their words as they typed them, and the code they put in a block as a block.
 *
 * Only the code. The composer shows a block without its backticks and sent it with them, so the message came back
 * with backticks nobody had typed (alice #1292); the words were never written as Markdown, and a line starting with
 * a # or a * is what it says.
 */
export function SaidByPerson({ text }: { text: string }) {
  const pieces = saidPieces(text);
  if (!pieces.some((one) => one.code)) return text;
  return (
    <div className={styles.said}>
      {pieces.map((one, at) => one.code
        ? <div key={at} className={styles.code} data-said-code=""><Markdown>{one.text}</Markdown></div>
        : <div key={at} className={styles.words}>{one.text}</div>)}
    </div>
  );
}
