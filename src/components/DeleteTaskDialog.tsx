import { useEffect, useRef, useState } from 'react';

import { deleteTask } from '../api/tasks';
import type { Task } from '../api/tasks';
import trashIcon from '../assets/trash-18.svg';
import styles from './Dialog.module.css';
import { t } from '../i18n';

export interface DeleteTaskDialogProps {
  /** The task to delete, or null when the dialog is closed. */
  task: Task | null;
  onClose: () => void;
  onDeleted: () => void;
}

/**
 * Deleting a finished task removes its row, what it asked and was granted, and
 * its transcript. The issue it came from keeps its comments, and the link to the
 * task reads as removed. The click asks first, the way deleting an issue does.
 *
 * Only offered once the task has ended; a task still working or waiting is
 * stopped first, and the server refuses it in words if asked anyway.
 */
export function DeleteTaskDialog({ task, onClose, onDeleted }: DeleteTaskDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;

    if (task !== null && !dialog.open) {
      setError(null);
      setSubmitting(false);
      dialog.showModal();
    } else if (task === null && dialog.open) {
      dialog.close();
    }
  }, [task]);

  async function handleDelete() {
    if (task === null || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await deleteTask(task.id);
      onDeleted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not delete the task.'));
      setSubmitting(false);
    }
  }

  return (
    <dialog ref={dialogRef} className={styles.dialog} onCancel={onClose} onClose={onClose}>
      <div className={styles.body}>
        <header className={styles.header}>
          <h2 className={styles.title}>{t('Delete Task')}</h2>
        </header>

        <div className={styles.warning}>
          <span className={styles.warningBadge}>
            <img src={trashIcon} alt="" width={18} height={18} />
          </span>
          <p className={styles.warningMessage}>
            {t('Are you sure you want to delete')} <strong>&quot;{task?.title}&quot;</strong>? {t('This permanently removes the task with its requests, grants, messages and its session (the transcript). The issue it came from keeps its comments.')}
          </p>
        </div>

        {error !== null && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={onClose} disabled={submitting}>
            {t('Cancel')}
          </button>
          <button
            type="button"
            className={styles.destructive}
            onClick={handleDelete}
            disabled={submitting}
            autoFocus
            data-testid="task-delete-confirm"
          >
            {submitting ? t('Deleting…') : t('Delete Task')}
          </button>
        </div>
      </div>
    </dialog>
  );
}
