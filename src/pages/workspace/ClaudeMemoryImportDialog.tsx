import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { importClaudeMemories, previewClaudeMemories } from '../../api/claudeMemory';
import type { ClaudeMemoryEntry, ClaudeMemoryFileInput, ClaudeMemoryImportResult } from '../../api/claudeMemory';
import { fetchMemoryCatalogs } from '../../api/memory';
import type { MemoryCatalog } from '../../api/memory';
import styles from '../../components/Dialog.module.css';
import { Loader } from '../../components/Loader';
import { Select } from '../../components/Select';
import own from './ClaudeMemoryImportDialog.module.css';
import { t, tf } from '../../i18n';

/** Reads a chosen file as text, keeping its name. */
async function readFiles(list: FileList): Promise<ClaudeMemoryFileInput[]> {
  return Promise.all(Array.from(list).map(async (file) => ({ name: file.name, text: await file.text() })));
}

/**
 * Brings what Claude remembers into a memory catalog: a claude.ai export or a
 * Claude Code memory directory. The person sees each memory before anything is
 * written, ticks the ones to keep, picks the catalog, and imports.
 *
 * The text is data: it is shown and stored as written, never run.
 */
export function ClaudeMemoryImportDialog({
  open,
  workspaceId,
  onClose,
  onImported,
}: {
  open: boolean;
  workspaceId: string;
  onClose: () => void;
  onImported: (result: ClaudeMemoryImportResult) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [chosenFiles, setChosenFiles] = useState<string[]>([]);
  const [pasted, setPasted] = useState('');
  const [entries, setEntries] = useState<ClaudeMemoryEntry[] | null>(null);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [catalogs, setCatalogs] = useState<MemoryCatalog[]>([]);
  const [catalogId, setCatalogId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      setPasted('');
      setChosenFiles([]);
      setEntries(null);
      setTicked(new Set());
      setBusy(false);
      setError(null);
      dialog.showModal();
      fetchMemoryCatalogs(workspaceId)
        .then((found) => {
          setCatalogs(found);
          setCatalogId(found[0]?.id ?? '');
        })
        .catch(() => setCatalogs([]));
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, workspaceId]);

  async function preview(files: ClaudeMemoryFileInput[]) {
    setBusy(true);
    setError(null);
    try {
      const found = await previewClaudeMemories(workspaceId, files);
      setEntries(found);
      setTicked(new Set(found.map((_, index) => index)));
    } catch (cause) {
      setEntries(null);
      setError(cause instanceof Error ? cause.message : t('This is not a Claude memory export.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleFiles(list: FileList | null) {
    if (list === null || list.length === 0) return;
    setChosenFiles(Array.from(list).map((file) => file.name));
    await preview(await readFiles(list));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (entries === null || catalogId === '' || busy) return;
    const chosen = entries.filter((_, index) => ticked.has(index));
    if (chosen.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      onImported(await importClaudeMemories(catalogId, chosen));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The memories could not be imported.'));
      setBusy(false);
    }
  }

  function toggle(index: number) {
    setTicked((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  const chosenCount = entries === null ? 0 : entries.filter((_, index) => ticked.has(index)).length;

  return (
    <dialog ref={dialogRef} className={`${styles.dialog} ${own.wide}`} onCancel={onClose} onClose={onClose} data-claude-memory-import-dialog="">
      <form className={styles.body} onSubmit={handleSubmit}>
        <header className={styles.header}>
          <h2 className={styles.title}>{t('Import from Claude')}</h2>
        </header>

        <p className={styles.dialogMessage}>
          {t('A claude.ai memory export (JSON or Markdown), or Claude Code\'s CLAUDE.md and MEMORY.md with the memory files beside them. Nothing is written until you import.')}
        </p>

        {/*
          * The app's own button over a hidden input, as Import chats from Claude has: the browser's file input
          * drew its grey "Choose Files" in the operating system's colours in the middle of a dark dialog.
          */}
        <div className={styles.field}>
          <span className={styles.label}>{t('File')}</span>
          <div className={own.fileRow}>
            <button
              type="button"
              className={styles.ghost}
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              data-claude-memory-choose=""
            >
              {t('Choose files…')}
            </button>
            {chosenFiles.length > 0 && (
              <span className={own.fileNames} title={chosenFiles.join(', ')} data-claude-memory-chosen="">
                {chosenFiles.join(', ')}
              </span>
            )}
          </div>
          <input
            ref={fileRef}
            id="claude-memory-files"
            type="file"
            multiple
            hidden
            accept=".json,.md,.txt,application/json,text/markdown,text/plain"
            disabled={busy}
            onChange={(event) => {
              void handleFiles(event.target.files);
              // The same file chosen again, after an edit to it, is read again.
              event.target.value = '';
            }}
            data-claude-memory-file=""
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="claude-memory-paste">
            {t('Or paste its text')}
          </label>
          <textarea
            id="claude-memory-paste"
            className={`${styles.input} ${styles.textarea} ${styles.textareaAlone} ${own.paste}`}
            rows={4}
            value={pasted}
            disabled={busy}
            onChange={(event) => setPasted(event.target.value)}
            data-claude-memory-paste=""
          />
          <button
            type="button"
            className={`${styles.ghost} ${own.readButton}`}
            disabled={busy || pasted.trim() === ''}
            onClick={() => void preview([{ name: null, text: pasted }])}
            data-claude-memory-read=""
          >
            {t('Read the text')}
          </button>
        </div>

        {busy && (
          <div className={styles.dialogMessage} role="status" data-claude-memory-busy="">
            <Loader delay={0} size={18} label={t('Reading…')} />
          </div>
        )}

        {error !== null && (
          <p className={styles.error} role="alert" data-claude-memory-error="">
            {error}
          </p>
        )}

        {/* A card per memory, its kind and source on a line of their own: in a column beside the title they wrapped a word a line. */}
        {entries !== null && (
          <ul className={own.preview} data-claude-memory-preview="">
            {entries.map((entry, index) => (
              <li key={index}>
                <label className={own.entry} data-claude-memory-entry="">
                  <input
                    type="checkbox"
                    checked={ticked.has(index)}
                    onChange={() => toggle(index)}
                    data-claude-memory-tick=""
                  />
                  <span className={own.entryBody}>
                    <span className={own.entryTitle}>{entry.title}</span>
                    <span className={own.entrySource} data-claude-memory-source="">
                      {tf('{type} from {file}', { type: entry.sourceType, file: entry.file ?? t('pasted text') })}
                    </span>
                    <span className={own.entryContent}>{entry.content}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}

        {entries !== null && (
          <div className={styles.field}>
            <label className={styles.label} htmlFor="claude-memory-catalog">
              {t('Catalog')}
            </label>
            <Select
              id="claude-memory-catalog"
              className={`${styles.input} ${styles.select}`}
              value={catalogId}
              onChange={(picked) => setCatalogId(picked)}
              data-claude-memory-catalog=""
            >
              {catalogs.map((catalog) => (
                <option key={catalog.id} value={catalog.id}>
                  {catalog.personal ? `${catalog.name} (${t('private')})` : catalog.name}
                </option>
              ))}
            </Select>
          </div>
        )}

        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </button>
          {entries !== null && (
            <button
              type="submit"
              className={styles.filled}
              disabled={busy || chosenCount === 0 || catalogId === ''}
              data-claude-memory-submit=""
            >
              {tf('Import {count}', { count: chosenCount })}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
