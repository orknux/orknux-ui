import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { t, tf } from '../i18n';
import styles from './Dialog.module.css';
import { RevealToggle } from './RevealToggle';

export interface ImportPasswordDialogProps {
  /** Whether a file with sealed credentials is waiting to be imported. */
  open: boolean;
  onCancel: () => void;
  /** Imports it: with the password typed, or without its credentials where none was. */
  onImport: (password: string | undefined) => void;
  /** The file being asked about, where several were picked at once; said in the title. */
  fileName?: string;
}

/**
 * The password a workspace file's credentials were sealed with, asked for
 * before it is imported. Masked, as any password field is; empty imports the
 * file without its credentials, which the result then says.
 */
export function ImportPasswordDialog({ open, onCancel, onImport, fileName }: ImportPasswordDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      setPassword('');
      setShown(false);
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
          <h2 className={styles.title}>{fileName === undefined ? t('Import with credentials') : tf('Import {file} with credentials', { file: fileName })}</h2>
        </header>
        <p className={styles.dialogMessage}>
          {t('This file holds its credentials, sealed with a password. Type it to bring them in, or leave it empty to import without them.')}
        </p>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="import-password">{t('Password the file was sealed with')}</label>
          <div className={styles.inputWrapper}>
            <input
              id="import-password"
              type={shown ? 'text' : 'password'}
              className={styles.input}
              autoComplete="off"
              autoFocus
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              data-import-password=""
            />
            <RevealToggle shown={shown} label={t('password')} onToggle={() => setShown((on) => !on)} />
          </div>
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
