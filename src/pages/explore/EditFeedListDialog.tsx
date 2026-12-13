import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { updateFeedList } from '../../api/feeds';
import type { FeedList } from '../../api/feeds';
import dialog from '../../components/Dialog.module.css';
import { t, tf } from '../../i18n';

export interface EditFeedListDialogProps {
  /** The list being edited, or null when the dialog is closed. */
  list: FeedList | null;
  /** How many of its owner's sources are in it: what sharing it, or making it private, takes along. */
  sourceCount: number;
  onClose: () => void;
  onSaved: (list: FeedList) => Promise<void> | void;
}

/**
 * Edit the list: its name, and whether everybody in the workspace sees it.
 *
 * Who sees a source is its list's to say, so the checkbox is here and not on
 * a source, and the dialog says what ticking or clearing it does to the
 * sources in it before it is saved: shared, they are read by everybody in the
 * workspace; made private, by their owner alone - and gone from wherever
 * anybody else had filed them.
 */
export function EditFeedListDialog({ list, sourceCount, onClose, onSaved }: EditFeedListDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    if (list !== null && !element.open) {
      setName(list.name);
      setShared(list.shared);
      setBusy(false);
      setError(null);
      element.showModal();
    } else if (list === null && element.open) {
      element.close();
    }
  }, [list]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (list === null || busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await updateFeedList(list.id, {
        name: name.trim() !== '' && name.trim() !== list.name ? name.trim() : null,
        shared: shared !== list.shared ? shared : null,
      });
      await onSaved(saved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That did not work.'));
      setBusy(false);
    }
  }

  const sharing = list !== null && shared && !list.shared;
  const hiding = list !== null && !shared && list.shared;

  return (
    <dialog ref={ref} className={dialog.dialog} onCancel={onClose} onClose={onClose} data-testid="feed-list-dialog">
      <form className={dialog.body} onSubmit={submit}>
        <header className={dialog.header}>
          <h2 className={dialog.title}>{t('Edit the list')}</h2>
        </header>

        <div className={dialog.field}>
          <label className={dialog.label} htmlFor="feed-list-name">
            {t('Name')}
          </label>
          <div className={dialog.inputWrapper}>
            <input
              id="feed-list-name"
              className={dialog.input}
              type="text"
              value={name}
              maxLength={200}
              onChange={(event) => setName(event.target.value)}
              autoFocus
              data-testid="feed-list-name"
            />
          </div>
        </div>

        <label className={dialog.checkboxField}>
          <input type="checkbox" checked={shared} onChange={(event) => setShared(event.target.checked)} data-testid="feed-list-shared" />
          {t('Visible to everybody in the workspace')}
        </label>

        {/* Asked here, before Save: what the change does to the sources in the list. */}
        {sharing && sourceCount > 0 && (
          <p className={dialog.warning} role="note" data-testid="feed-list-sharing">
            {sourceCount === 1
              ? t('Sharing this list makes its source visible to everybody in the workspace.')
              : tf('Sharing this list makes its {count} sources visible to everybody in the workspace.', { count: sourceCount })}
          </p>
        )}
        {hiding && sourceCount > 0 && (
          <p className={dialog.warning} role="note" data-testid="feed-list-hiding">
            {sourceCount === 1
              ? t('Making this list private hides its source from everybody else, wherever they had filed it.')
              : tf('Making this list private hides its {count} sources from everybody else, wherever they had filed them.', { count: sourceCount })}
          </p>
        )}

        {error !== null && (
          <p className={dialog.error} role="alert" data-testid="feed-list-error">
            {error}
          </p>
        )}

        <div className={dialog.actions}>
          <button type="button" className={dialog.ghost} onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </button>
          <button type="submit" className={dialog.filled} disabled={busy || name.trim() === ''} data-testid="feed-list-save">
            {busy ? t('Saving…') : t('Save')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
