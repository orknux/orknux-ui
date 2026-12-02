import { useEffect, useRef, useState } from 'react';
import { exportConnection } from '../api/integrations';
import dialogStyles from './Dialog.module.css';
import styles from './ComponentTransfer.module.css';
import { t, tf } from '../i18n';

export interface ConnectionExportDialogProps {
  workspaceId: string;
  /** The connection being exported; null keeps the dialog closed. */
  connection: { id: string; name: string } | null;
  onClose: () => void;
}

/**
 * Export on a connection's row: whether its credentials go in the file.
 *
 * Without is the default and the one a template is. With is the person's own
 * choice, said before the download in the words that matter: the file holds
 * them as plain text, so whoever holds the file holds the credentials.
 */
export function ConnectionExportDialog({ workspaceId, connection, onClose }: ConnectionExportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [withCredentials, setWithCredentials] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = connection !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open) {
      // Cleared as it closes, not as it opens: reset on opening, the dialog was shown
      // for a render still holding the last export's choice - With credentials, at times.
      setWithCredentials(false);
      setBusy(false);
      setError(null);
      if (dialog.open) dialog.close();
    }
  }, [open]);

  async function download() {
    if (connection === null) return;
    setBusy(true);
    setError(null);
    try {
      await exportConnection(workspaceId, connection, withCredentials);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not export the connection.'));
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialogRef} className={dialogStyles.dialog} onCancel={onClose} onClose={onClose} data-testid="connection-export-dialog">
      <div className={dialogStyles.body}>
        <header className={dialogStyles.header}>
          <h2 className={dialogStyles.title}>{tf('Export {name}', { name: connection?.name ?? '' })}</h2>
        </header>

        <div className={styles.choices}>
          <label className={`${styles.choice} ${!withCredentials ? styles.choiceSelected : ''}`}>
            <input type="radio" name="connection-export-credentials" checked={!withCredentials} onChange={() => setWithCredentials(false)} data-testid="connection-export-without" />
            <span className={styles.choiceText}>
              <span className={styles.choiceTitle}>{t('Without credentials')}</span>
              <span className={styles.choiceNote}>
                {t('The settings only. The workspace it is imported into is asked for the credentials.')}
              </span>
            </span>
          </label>
          <label className={`${styles.choice} ${withCredentials ? styles.choiceSelected : ''}`}>
            <input type="radio" name="connection-export-credentials" checked={withCredentials} onChange={() => setWithCredentials(true)} data-testid="connection-export-with" />
            <span className={styles.choiceText}>
              <span className={styles.choiceTitle}>{t('With credentials, as plain text')}</span>
              <span className={styles.choiceNote}>
                {t('Tokens, keys and passwords are written into the file unencrypted, including those read from workspace variables. Anyone holding the file can read and use them.')}
              </span>
            </span>
          </label>
        </div>

        {error !== null && (
          <p className={dialogStyles.error} role="alert">
            {error}
          </p>
        )}

        <div className={dialogStyles.actions}>
          <button type="button" className={dialogStyles.ghost} onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </button>
          <button type="button" className={dialogStyles.filled} onClick={() => void download()} disabled={busy} data-testid="connection-export-download">
            {busy ? t('Exporting…') : t('Download')}
          </button>
        </div>
      </div>
    </dialog>
  );
}
