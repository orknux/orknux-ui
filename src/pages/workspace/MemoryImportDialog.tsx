import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { importMemories } from '../../api/memory';
import type { MemoryImportResult } from '../../api/memory';
import styles from '../../components/Dialog.module.css';
import { Loader } from '../../components/Loader';
import { MissingFields, Required, needed } from '../../components/MissingFields';
import { t, tf } from '../../i18n';

/** A file's name without its extension: what a catalog made from it is called unless somebody says otherwise. */
function nameOf(file: File): string {
  return file.name.replace(/\.[^.]+$/, '').trim();
}

/**
 * Brings a .zip or .csv into a memory catalog: the shape the export writes, or
 * one written by hand with title and content columns. Into the open catalog,
 * or a new one named after the file; the import adds new memories, updates
 * changed ones and, when asked, deletes the ones the file no longer holds.
 */
export function MemoryImportDialog({
  open,
  workspaceId,
  catalogName,
  onClose,
  onImported,
}: {
  open: boolean;
  workspaceId: string;
  /** The catalog to import into; empty starts a new one named after the file. */
  catalogName: string;
  onClose: () => void;
  onImported: (result: MemoryImportResult) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [catalog, setCatalog] = useState(catalogName);
  const [prune, setPrune] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      setFile(null);
      setCatalog(catalogName);
      setPrune(false);
      setError(null);
      setSubmitting(false);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, catalogName]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file === null || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      onImported(await importMemories(workspaceId, file, catalog, prune));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The memories could not be imported.'));
      setSubmitting(false);
    }
  }

  const missing = needed([
    [file === null, t('a file')],
    [catalog.trim() === '', t('a catalog')],
  ]);

  return (
    <dialog ref={dialogRef} className={styles.dialog} onCancel={onClose} onClose={onClose} data-memory-import-dialog="">
      <form className={styles.body} onSubmit={handleSubmit}>
        <header className={styles.header}>
          <h2 className={styles.title}>{t('Import memories')}</h2>
        </header>

        <p className={styles.dialogMessage}>
          {t('A .zip or .csv as the export writes it, or a CSV of your own with title and content columns. New titles are added and changed ones updated.')}
        </p>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="memory-import-file">
            {t('File')}<Required />
          </label>
          <input
            id="memory-import-file"
            className={styles.input}
            type="file"
            accept=".zip,.csv,application/zip,text/csv"
            onChange={(event) => {
              const chosen = event.target.files?.[0] ?? null;
              setFile(chosen);
              // A new catalog is named after the file until somebody types a name.
              if (chosen !== null && catalogName === '' && catalog.trim() === '') setCatalog(nameOf(chosen));
            }}
            data-memory-import-file=""
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="memory-import-catalog">
            {t('Catalog')}<Required />
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="memory-import-catalog"
              className={styles.input}
              type="text"
              value={catalog}
              onChange={(event) => setCatalog(event.target.value)}
              data-memory-import-catalog=""
            />
          </div>
        </div>

        <label className={styles.checkboxField}>
          <input type="checkbox" checked={prune} onChange={(event) => setPrune(event.target.checked)} data-memory-import-prune="" />
          {t('Delete memories the file does not hold')}
        </label>

        {/* A large file takes a while to go up and be read: say so where the button was pressed. */}
        {submitting && (
          <div className={styles.dialogMessage} role="status" data-memory-import-busy="" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-8)' }}>
            <Loader delay={0} size={18} label={t('Importing…')} />
            {tf('Reading {file} and writing the memories…', { file: file?.name ?? '' })}
          </div>
        )}

        {error !== null && (
          <p className={styles.error} role="alert" data-memory-import-error="">
            {error}
          </p>
        )}

        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={onClose} disabled={submitting}>
            {t('Cancel')}
          </button>
          <MissingFields missing={missing}>
            <button type="submit" className={styles.filled} disabled={missing.length > 0 || submitting} data-memory-import-submit="">
              {submitting ? t('Importing…') : t('Import')}
            </button>
          </MissingFields>
        </div>
      </form>
    </dialog>
  );
}
