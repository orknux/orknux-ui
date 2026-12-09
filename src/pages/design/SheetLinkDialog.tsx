import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import dialog from '../../components/Dialog.module.css';
import { t, tf } from '../../i18n';
import { linkAddress } from './sheetGrid';

/** What the dialog opens on: the cell, and the link and words it already has. */
export interface SheetLinkAsk {
  address: string;
  link: string;
  text: string;
  /** Whether the cell leads anywhere now, so Remove link is offered. */
  linked: boolean;
}

export interface SheetLinkDialogProps {
  asking: SheetLinkAsk | null;
  onClose: () => void;
  /** The link to write: its address, made whole, and the words to show - the address itself where none were given. */
  onLink: (address: string, text: string) => void;
  onUnlink: () => void;
}

/**
 * Insert link, for a sheet's cell: an address and the words the cell shows.
 * Words that are the address write the address alone, which leads there by
 * itself; other words write `=HYPERLINK`, as Excel and Google Sheets do, so
 * the link survives an .xlsx either way. Only web and mail addresses are
 * taken - `example.com` gains https://, an email gains mailto: - because a
 * cell is clicked by whoever opens the sheet, and a link is the one thing in
 * it that leaves.
 */
export function SheetLinkDialog({ asking, onClose, onLink, onUnlink }: SheetLinkDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [address, setAddress] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const open = asking !== null;

  /*
   * Filled from the cell every time it is asked for, while rendering rather
   * than in an effect: the box is shown in an effect, and filled in one after it
   * showed the last cell's address for a frame.
   */
  const [filledFor, setFilledFor] = useState<SheetLinkAsk | null>(null);
  if (asking !== filledFor) {
    setFilledFor(asking);
    if (asking !== null) {
      setAddress(asking.link);
      setText(asking.text === asking.link ? '' : asking.text);
      setError(null);
    }
  }

  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
  }, [open]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const whole = linkAddress(address);
    if (whole === null) {
      setError(t('A link goes to a web address (https://…) or an email address.'));
      return;
    }
    onLink(whole, text.trim() === '' ? whole : text);
  }

  return (
    <dialog ref={ref} className={dialog.dialog} onCancel={onClose} onClose={onClose} data-testid="sheet-link-dialog">
      <form className={dialog.body} onSubmit={submit}>
        <header className={dialog.header}>
          <h2 className={dialog.title}>{asking === null ? t('Insert link') : tf('Link in {address}', { address: asking.address })}</h2>
        </header>

        <div className={dialog.field}>
          <label className={dialog.label} htmlFor="sheet-link-address">
            {t('Address')}
          </label>
          <div className={dialog.inputWrapper}>
            {/* Text, not url: a url input refuses an address without its scheme, and example.com is how people type one. */}
            <input
              id="sheet-link-address"
              className={dialog.input}
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://"
              value={address}
              onChange={(event) => {
                setAddress(event.target.value);
                setError(null);
              }}
              autoFocus
              data-testid="sheet-link-address"
            />
          </div>
        </div>

        <div className={dialog.field}>
          <label className={dialog.label} htmlFor="sheet-link-text">
            {t('Text to show')}
          </label>
          <div className={dialog.inputWrapper}>
            <input
              id="sheet-link-text"
              className={dialog.input}
              type="text"
              autoComplete="off"
              placeholder={t('The address itself')}
              value={text}
              onChange={(event) => setText(event.target.value)}
              data-testid="sheet-link-text"
            />
          </div>
        </div>

        {error !== null && (
          <p className={dialog.error} role="alert" data-testid="sheet-link-error">
            {error}
          </p>
        )}

        <div className={dialog.actions}>
          {asking?.linked === true && (
            <button type="button" className={dialog.ghost} onClick={onUnlink} data-testid="sheet-link-remove">
              {t('Remove link')}
            </button>
          )}
          <button type="button" className={dialog.ghost} onClick={onClose}>
            {t('Cancel')}
          </button>
          <button type="submit" className={dialog.filled} disabled={address.trim() === ''} data-testid="sheet-link-save">
            {t('Apply')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
