import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { t } from '../i18n';
import styles from './Dialog.module.css';

export interface ImportPasswordDialogProps {
  /** Whether a file with sealed credentials is waiting to be imported. */
  open: boolean;
  onCancel: () => void;
  /** Imports it: with the password typed, or without its credentials where none was. */
  onImport: (password: string | undefined) => void;
}

/**
 * The password a workspace file's credentials were sealed with, asked for
 * before it is imported. Masked, as any password field is; empty imports the
 * file without its credentials, which the result then says.
 */
export function ImportPasswordDialog({ open, onCancel, onImport }: ImportPasswordDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState('');

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      setPassword('');
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onImport(password === '' ? undefined : password);
  }

  return (
    <dialog ref={ref} className={styles.dialog} onCancel={onCancel} onClose={onCancel} data-testid="import-password-dialog">
      <form className={styles.body} onSubmit={submit}>
        <header className={styles.header}>
          <h2 className={styles.title}>{t('Import with credentials')}</h2>
        </header>
        <p className={styles.dialogMessage}>
          {t('This file holds its credentials, sealed with a password. Type it to bring them in, or leave it empty to import without them.')}
        </p>
        <div className={styles.field}>
          <input
            type="password"
            className={styles.input}
            autoComplete="off"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-label={t('Password')}
            data-import-password=""
          />
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={onCancel}>
            {t('Cancel')}
          </button>
          <button type="submit" className={styles.filled} data-testid="import-password-submit">
            {password === '' ? t('Import without them') : t('Import')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
