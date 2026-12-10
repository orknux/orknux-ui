import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { t, tf } from '../i18n';
import styles from './Dialog.module.css';
import own from './CopyWorkspaceDialog.module.css';

export interface ExportProviderDialogProps {
  /** The provider being exported; null keeps the dialog closed. */
  provider: { id: string; name: string } | null;
  onClose: () => void;
  /** Exports it: with the key sealed under [password], or without the key where none was given. */
  onExport: (password: string | undefined) => void;
}

/**
 * What a provider's file holds: always the provider and every model it has,
 * and its API key only where asked for - sealed with a password typed twice,
 * as a workspace exported with its credentials is. Offered to administrators,
 * because a key nobody can read on its page is readable in the file.
 */
export function ExportProviderDialog({ provider, onClose, onExport }: ExportProviderDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [withKey, setWithKey] = useState(false);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const problem = !withKey
    ? null
    : password.length < 8
      ? t('At least 8 characters.')
      : password !== again
        ? t('The two passwords differ.')
        : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (provider !== null && !dialog.open) {
      setWithKey(false);
      setPassword('');
      setAgain('');
      dialog.showModal();
    } else if (provider === null && dialog.open) {
      dialog.close();
    }
  }, [provider]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (problem !== null) return;
    onExport(withKey ? password : undefined);
  }

  return (
    <dialog ref={dialogRef} className={styles.dialog} onCancel={onClose} onClose={onClose} data-testid="export-provider-dialog">
      <form className={styles.body} onSubmit={submit}>
        <header className={styles.header}>
          <h2 className={styles.title}>{provider === null ? t('Export') : tf('Export {name}', { name: provider.name })}</h2>
        </header>

        <p className={styles.dialogMessage}>{t('The provider and every model it has, with their settings.')}</p>

        <div className={own.credentials}>
          <label className={own.part}>
            <input type="checkbox" checked={withKey} onChange={(event) => setWithKey(event.target.checked)} data-export-provider-key="" />
            <span className={own.partText}>
              <span>{t('Include its API key')}</span>
              <span className={own.hint}>{t('Sealed with a password; importing the file asks for it.')}</span>
            </span>
          </label>
          {withKey && (
            <div className={own.passwords}>
              <input
                type="password"
                className={styles.input}
                autoComplete="new-password"
                placeholder={t('Password')}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-label={t('Password')}
                data-export-password=""
              />
              <input
                type="password"
                className={styles.input}
                autoComplete="new-password"
                placeholder={t('Password again')}
                value={again}
                onChange={(event) => setAgain(event.target.value)}
                aria-label={t('Password again')}
                data-export-password-again=""
              />
              {problem !== null && (password !== '' || again !== '') && <span className={own.hint}>{problem}</span>}
            </div>
          )}
        </div>

        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={onClose}>
            {t('Cancel')}
          </button>
          <button type="submit" className={styles.filled} disabled={problem !== null} data-testid="export-provider-submit">
            {t('Export')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
