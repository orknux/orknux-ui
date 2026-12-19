import type { MouseEvent as ReactMouseEvent } from 'react';

/** What a person types into or picks from, which takes focus on a click as it always did. */
const TAKES_FOCUS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-takes-focus]';

/** What is pressed rather than typed into: a click on one of these leaves focus where it was. */
const PRESSED = 'button, [role="button"], [role="menuitem"], [role="option"], summary';

/**
 * Keeps the caret in a chat's message box when something in the conversation
 * is clicked - Accept on a card, a reaction, copy, a suggested reply.
 *
 * Put on the conversation as `onMouseDown`, it stops a pressed control from
 * taking focus: a button's mousedown is what moves focus to it, and with that
 * default prevented the click still happens and focus stays in the composer,
 * so a person halfway through a sentence who answers a question goes on
 * typing. Only the main button, and only on things that are pressed - a field
 * typed into, a select or a secret's box takes focus as before, and so does a
 * link. The keyboard is untouched: Tab reaches every control in the same
 * order, and Enter or Space on a focused one still works it.
 */
export function keepComposerFocus(event: ReactMouseEvent<HTMLElement>): void {
  if (event.button !== 0) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest(TAKES_FOCUS) !== null) return;
  if (target.closest(PRESSED) === null) return;
  event.preventDefault();
}
