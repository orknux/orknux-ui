import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { updateFeedSource } from '../../api/feeds';
import type { FeedSource } from '../../api/feeds';
import dialog from '../../components/Dialog.module.css';
import { t } from '../../i18n';
import { FeedLookBox, useFeedLook } from './FeedPreview';

export interface EditFeedSourceDialogProps {
  /** The source being edited; null while the dialog is closed. */
  source: FeedSource | null;
  onClose: () => void;
  onSaved: (source: FeedSource) => Promise<void> | void;
}

/**
 * Edit a source: its name, and an RSS source's address.
 *
 * A changed address is read as it is typed, exactly as Add reads one - an
 * address without its scheme too - and read again by the server before it is
 * kept, so one that is no feed, or that another source already reads, is
 * refused here in words. The items the source holds stay, with what anybody
 * read of them; the new feed's entries join them. A workflow source has no
 * address, so its dialog asks only for the name.
 */
export function EditFeedSourceDialog({ source, onClose, onSaved }: EditFeedSourceDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = source !== null;
  const rss = source?.kind === 'RSS';
  const moved = rss && url.trim() !== '' && url.trim() !== (source?.url ?? '');
  const look = useFeedLook(source?.workspaceId ?? '', url, open && moved);

  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    if (open && !element.open) {
      setName(source.name);
      setUrl(source.url ?? '');
      setError(null);
      setBusy(false);
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open, source]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (source === null || busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await updateFeedSource(source.id, {
        name: name.trim() !== '' && name.trim() !== source.name ? name.trim() : null,
        url: moved ? (look.preview?.url ?? url.trim()) : null,
      });
      await onSaved(saved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That did not work.'));
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className={dialog.dialog} onCancel={onClose} onClose={onClose} data-testid="feed-edit-dialog">
      <form className={dialog.body} onSubmit={submit}>
        <header className={dialog.header}>
          <h2 className={dialog.title}>{t('Edit the source')}</h2>
        </header>

        <div className={dialog.field}>
          <label className={dialog.label} htmlFor="feed-edit-name">
            {t('Name')}
          </label>
          <div className={dialog.inputWrapper}>
            <input id="feed-edit-name" className={dialog.input} type="text" value={name} onChange={(event) => setName(event.target.value)} autoFocus data-testid="feed-edit-name" />
          </div>
        </div>

        {rss && (
          <div className={dialog.field}>
            <label className={dialog.label} htmlFor="feed-edit-url">
              {t('Address')}
            </label>
            <div className={dialog.inputWrapper}>
              {/* Text, not url, for the reason Add's box is: a url input refuses an address without its scheme. */}
              <input
                id="feed-edit-url"
                className={dialog.input}
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                data-testid="feed-edit-url"
              />
            </div>
            {moved ? (
              <FeedLookBox look={look} asked={url} />
            ) : (
              <p className={dialog.fieldHint}>{t('A new address is read before it is kept; the items the source holds stay.')}</p>
            )}
          </div>
        )}

        {error !== null && (
          <p className={dialog.error} role="alert" data-testid="feed-edit-error">
            {error}
          </p>
        )}

        <div className={dialog.actions}>
          <button type="button" className={dialog.ghost} onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </button>
          <button type="submit" className={dialog.filled} disabled={busy || name.trim() === '' || (rss && url.trim() === '')} data-testid="feed-edit-save">
            {busy ? t('Saving…') : t('Save')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
