/**
 * Replaces `from` to `to` in the box with `text` as if it had been typed, and leaves the caret after it.
 *
 * Something picked from a menu - a mention, a command, a skill - used to be written by handing the box
 * a new value, and a value set from code empties the browser's undo history: Ctrl+Z then did nothing,
 * for the mention or for anything typed before it (#157). Typed in as an edit it is one step of that
 * history, and the box's own `onChange` hears it like any other keystroke.
 *
 * Answers false where it could not be typed - no box, a box under a modal dialog, a browser without the
 * command - and then nothing was changed, so the caller sets the value itself.
 */
export function typeOver(box: HTMLTextAreaElement | null, from: number, to: number, text: string): boolean {
  if (box === null || box.disabled || box.readOnly) return false;
  box.focus();
  // The command writes wherever the focus is, so never unless that is this box.
  if (document.activeElement !== box) return false;
  box.setSelectionRange(from, to);
  return document.execCommand('insertText', false, text);
}
