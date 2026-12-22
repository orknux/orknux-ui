import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent, KeyboardEvent, RefObject } from 'react';

import { t } from '../i18n';
import { composeParts, fenceTyped, namedLanguage, partsFilled } from './codeParts';
import type { CodePart } from './codeParts';
import styles from './CodeBoxes.module.css';
import { insideFence, pastedAsCode } from './pastedCode';

/** Where the caret goes once the page has been drawn: into a block, or back in the message box. */
type Wanted = { part: number; end: boolean } | { box: number } | null;

export interface CodeBoxesState {
  parts: CodePart[];
  /**
   * The message box's placeholder: [words], and nothing once there is a block. The box is empty then because what
   * was written stands above it, and an invitation to start writing under a message half written is wrong (alice #1259).
   */
  hint: (words: string) => string;
  /** Something in the blocks to send, so Send is on although the message box is empty. */
  filled: boolean;
  /** The message as it is sent, with [draft] - what the message box holds - at its end. */
  compose: (draft: string) => string;
  clear: () => void;
  /** Replaces the current blocks (e.g. when syncing after an in-flight send completes). */
  replace: (next: CodePart[]) => void;
  /** Takes a change of the message box that finished typing a fence, and opens a block instead; false for any other. */
  typed: (event: ChangeEvent<HTMLTextAreaElement>) => boolean;
  /** Takes a paste that is code; false for any other. */
  pasted: (event: ClipboardEvent<HTMLTextAreaElement>) => boolean;
  /** The message box's keys that are the blocks': back into the one above, and undoing a paste. */
  key: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  change: (id: number, part: Partial<CodePart>) => void;
  remove: (id: number) => void;
  leave: (id: number) => void;
  field: (id: number, element: HTMLTextAreaElement | null) => void;
}

/**
 * The code blocks of a message being written, beside the message box that [draft] and [box] are. Issue #9.
 *
 * The message box stays the plain one it was - its menus, its suggestions and its keys know nothing of blocks -
 * and holds what comes after the last of them.
 */
export function useCodeBoxes(
  draft: string,
  setDraft: (text: string) => void,
  box: RefObject<HTMLTextAreaElement | null>,
  initialParts: CodePart[] = [],
): CodeBoxesState {
  const [parts, setParts] = useState<CodePart[]>(() => initialParts);
  const serial = useRef(initialParts.reduce((highest, one) => Math.max(highest, one.id), 0));
  const fields = useRef(new Map<number, HTMLTextAreaElement>());
  const wanted = useRef<Wanted>(null);

  useLayoutEffect(() => {
    const place = wanted.current;
    if (place === null) return;
    wanted.current = null;
    const element = 'part' in place ? fields.current.get(place.part) : box.current;
    if (element == null) return;
    element.focus();
    const at = 'box' in place ? place.box : place.end ? element.value.length : 0;
    element.setSelectionRange(at, at);
  });

  const field = useCallback((id: number, element: HTMLTextAreaElement | null) => {
    if (element === null) fields.current.delete(id);
    else fields.current.set(id, element);
  }, []);

  function open(before: string, after: string, code: string, language: string, raw: string | null) {
    const id = ++serial.current;
    setParts((held) => [...held, { id, before, language, code, raw }]);
    setDraft(after);
    wanted.current = raw === null ? { part: id, end: true } : { box: 0 };
  }

  /** Takes a block out and puts [words] - and what was written before it - back at the start of what follows it. */
  function dissolve(id: number, words: string) {
    const at = parts.findIndex((one) => one.id === id);
    if (at < 0) return;
    const { before, raw } = parts[at];
    // The line a typed block was opened on is a line again; a paste goes back exactly where it was.
    const back = before + (raw === null && before !== '' && !before.endsWith('\n') ? '\n' : '') + words;
    const next = parts[at + 1];
    const rest = parts.filter((one) => one.id !== id);
    if (next === undefined) {
      setParts(rest);
      setDraft(back + draft);
      wanted.current = { box: back.length };
    } else {
      setParts(rest.map((one) => (one.id === next.id ? { ...one, before: back + one.before } : one)));
      wanted.current = { part: next.id, end: false };
    }
  }

  return {
    parts,
    hint: (words) => (parts.length === 0 ? words : ''),
    filled: partsFilled(parts),
    compose: (tail) => composeParts(parts, tail),
    clear: () => setParts((held) => (held.length === 0 ? held : [])),
    replace: (next) => {
      serial.current = next.reduce((highest, one) => Math.max(highest, one.id), serial.current);
      setParts(next);
    },
    typed: (event) => {
      const native = event.nativeEvent as InputEvent;
      if (native.inputType !== 'insertText' || native.data !== '`') return false;
      const cut = fenceTyped(event.target.value, event.target.selectionStart);
      if (cut === null || insideFence(cut.before)) return false;
      open(cut.before, cut.after, '', '', null);
      return true;
    },
    pasted: (event) => {
      const code = pastedAsCode(event);
      if (code === null) return false;
      event.preventDefault();
      const { value, selectionStart, selectionEnd } = event.currentTarget;
      open(value.slice(0, selectionStart), value.slice(selectionEnd), code.code, code.language, code.raw);
      return true;
    },
    key: (event) => {
      const last = parts[parts.length - 1];
      if (last === undefined) return false;
      const element = event.currentTarget;
      const atStart = element.selectionStart === 0 && element.selectionEnd === 0;
      // Straight after a paste, undo gives back what was pasted as plain words.
      if (event.key.toLowerCase() === 'z' && (event.ctrlKey || event.metaKey) && !event.shiftKey && last.raw !== null && atStart) {
        event.preventDefault();
        dissolve(last.id, last.raw);
        return true;
      }
      if (atStart && (event.key === 'Backspace' || event.key === 'ArrowUp') && !event.shiftKey) {
        event.preventDefault();
        const into = fields.current.get(last.id);
        into?.focus();
        into?.setSelectionRange(into.value.length, into.value.length);
        return true;
      }
      return false;
    },
    change: (id, part) => setParts((held) => held.map((one) => (one.id === id ? { ...one, ...part, raw: null } : one))),
    remove: (id) => dissolve(id, ''),
    leave: () => {
      box.current?.focus();
      box.current?.setSelectionRange(0, 0);
    },
    field,
  };
}

/** The words before a block: a plain field as high as what is in it. */
function Words({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (field.current === null) return;
    field.current.style.height = 'auto';
    field.current.style.height = `${field.current.scrollHeight}px`;
  }, [value]);
  return (
    <textarea ref={field} className={styles.words} rows={1} value={value} aria-label={t('Words before the code')} data-testid="code-box-words" onChange={(event) => onChange(event.target.value)} />
  );
}

/** The blocks, drawn above the message box they belong to; nothing where there are none. */
export function CodeBoxes({ boxes }: { boxes: CodeBoxesState }) {
  if (boxes.parts.length === 0) return null;
  return (
    <div className={styles.boxes} data-testid="code-boxes" data-code-boxes="">
      {boxes.parts.map((part) => (
        <div key={part.id} className={styles.part}>
          {part.before.trim() !== '' && <Words value={part.before.replace(/\n$/, '')} onChange={(before) => boxes.change(part.id, { before })} />}
          <div className={styles.code} data-testid="code-box">
            <div className={styles.head}>
              <input
                className={styles.language}
                value={part.language}
                placeholder={t('language')}
                aria-label={t('Language of the code')}
                data-testid="code-box-language"
                spellCheck={false}
                onChange={(event) => boxes.change(part.id, { language: event.target.value.replace(/[\s`]/g, '') })}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  event.currentTarget.closest('[data-testid="code-box"]')?.querySelector('textarea')?.focus();
                }}
              />
              <button type="button" className={styles.remove} aria-label={t('Remove the code block')} title={t('Remove the code block')} data-testid="code-box-remove" onClick={() => boxes.remove(part.id)}>
                ×
              </button>
            </div>
            <textarea
              ref={(element) => boxes.field(part.id, element)}
              className={styles.text}
              rows={Math.min(16, part.code.split('\n').length)}
              value={part.code}
              wrap="off"
              spellCheck={false}
              autoCapitalize="off"
              aria-label={t('Code')}
              data-testid="code-box-text"
              onChange={(event) => {
                const code = event.target.value;
                // The closing fence, typed as habit has it: the block is done, and the backticks are not part of it.
                if (event.target.selectionStart === code.length && /(^|\n)```$/.test(code)) {
                  boxes.change(part.id, { code: code.replace(/\n?```$/, '') });
                  boxes.leave(part.id);
                  return;
                }
                boxes.change(part.id, { code });
              }}
              onKeyDown={(event) => {
                const field = event.currentTarget;
                const atEnd = field.selectionStart === field.value.length && field.selectionEnd === field.value.length;
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  field.form?.requestSubmit();
                } else if (event.key === 'Enter' && atEnd && namedLanguage(part.code) !== null && part.language === '') {
                  event.preventDefault();
                  boxes.change(part.id, { code: '', language: namedLanguage(part.code) ?? '' });
                } else if (event.key === 'Escape' || (event.key === 'ArrowDown' && atEnd)) {
                  event.preventDefault();
                  event.stopPropagation();
                  boxes.leave(part.id);
                } else if (event.key === 'Backspace' && part.code === '') {
                  event.preventDefault();
                  boxes.remove(part.id);
                }
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
