import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import type { Agent } from '../../api/agents';
import { importClaudeChats, previewClaudeChatImport } from '../../api/chat';
import type { ChatSession, ClaudeChatImportFormat } from '../../api/chat';
import type { Model } from '../../api/models';
import folderIcon from '../../assets/folder.svg';
import dialogStyles from '../../components/Dialog.module.css';
import { FieldHint } from '../../components/FieldHint';
import { Select } from '../../components/Select';
import { t, tf } from '../../i18n';
import { moment } from '../../session/timeZone';
import { dataUrl } from '../design/DocumentImportMenu';
import styles from './ImportClaudeChatDialog.module.css';

/** One discovered conversation tied back to the source payload it came from. */
interface CandidateRow {
  /** Unique row key across all picked files in this dialog session. */
  key: string;
  /** Key of the source payload in the source map. */
  sourceKey: string;
  /** Conversation id within that source payload. */
  id: string;
  title: string;
  format: ClaudeChatImportFormat;
  messageCount: number;
  updatedAt: string | null;
  /** Relative folder or filename shown as context during bulk directory imports. */
  sourceLabel: string;
}

interface SourcePayload {
  filename: string;
  content: string;
}

export interface ImportClaudeChatDialogProps {
  open: boolean;
  workspaceId: string;
  agents: Agent[];
  chatModels: Model[];
  claudeCodeAvailable: boolean;
  onClose: () => void;
  onImported: (sessions: ChatSession[]) => void;
}

const SCAN_CONCURRENCY = 4;
const ALLOWED_EXTENSIONS = ['.json', '.jsonl', '.zip'];

function isSupportedName(name: string): boolean {
  const lower = name.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function isSubagentPath(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/').toLowerCase();
  return normalized.includes('/subagents/') || normalized.startsWith('subagents/');
}

function labelForFile(file: File): string {
  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
  if (rel === '') return file.name;
  const parts = rel.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length <= 2) return parts.join('/');
  return parts.slice(-2).join('/');
}

function directoryNameFromFiles(files: File[]): string | null {
  const roots = new Set<string>();
  for (const file of files) {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
    const first = rel.replace(/\\/g, '/').split('/').find(Boolean);
    if (first !== undefined && first !== '') roots.add(first);
  }
  if (roots.size === 0) return null;
  return Array.from(roots).join(', ');
}

async function readSource(file: File): Promise<string> {
  if (file.name.toLowerCase().endsWith('.zip')) {
    return dataUrl(file);
  }
  return file.text();
}

/**
 * Imports one or more conversations from Claude exports:
 * - claude.ai `conversations.json`, a single conversation `.json`, or a `.zip` export
 * - Claude Code `.jsonl` session transcripts
 * - Bulk import from a Claude directory (e.g. `~/.claude/projects`), skipping subagent transcripts
 */
export function ImportClaudeChatDialog({
  open,
  workspaceId,
  agents,
  chatModels,
  claudeCodeAvailable,
  onClose,
  onImported,
}: ImportClaudeChatDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const [rows, setRows] = useState<CandidateRow[]>([]);
  const [sources, setSources] = useState<Map<string, SourcePayload>>(new Map());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const [answerer, setAnswerer] = useState('default');
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<{ done: number; total: number } | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [skippedFiles, setSkippedFiles] = useState(0);
  const [selectedDirectory, setSelectedDirectory] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const usableAgents = useMemo(() => agents.filter((one) => one.enabled && one.modelId !== null), [agents]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      setRows([]);
      setSources(new Map());
      setSelected(new Set());
      setFilter('');
      setAnswerer('default');
      setShowPaste(false);
      setPasteText('');
      setScanning(false);
      setScanProgress(null);
      setImporting(false);
      setImportProgress(null);
      setSkippedFiles(0);
      setSelectedDirectory(null);
      setError(null);
      setWarning(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function addDiscovered(
    nextSources: Map<string, SourcePayload>,
    nextRows: CandidateRow[],
    skipped: number,
    replace: boolean,
  ) {
    setSources((prev) => (replace ? nextSources : new Map([...prev, ...nextSources])));
    setRows((prev) => {
      const merged = replace ? nextRows : [...prev, ...nextRows];
      return merged.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    });
    setSelected((prev) => {
      const next = replace ? new Set<string>() : new Set(prev);
      for (const row of nextRows) next.add(row.key);
      return next;
    });
    setSkippedFiles(skipped);
  }

  async function scanFiles(picked: FileList | null, fromDirectory: boolean) {
    if (picked === null || picked.length === 0) return;
    const all = Array.from(picked);
    setSelectedDirectory(fromDirectory ? directoryNameFromFiles(all) : null);
    const eligible = all.filter((file) => {
      if (!isSupportedName(file.name)) return false;
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
      if (fromDirectory && isSubagentPath(rel)) return false;
      return true;
    });

    if (eligible.length === 0) {
      setError(t('No .json, .jsonl or .zip files were found.'));
      return;
    }

    setScanning(true);
    setScanProgress({ done: 0, total: eligible.length });
    setError(null);
    setWarning(null);

    const nextSources = new Map<string, SourcePayload>();
    const nextRows: CandidateRow[] = [];
    let skipped = 0;
    let firstFailure: string | null = null;
    let done = 0;
    const batchStamp = Date.now();

    for (let i = 0; i < eligible.length; i += SCAN_CONCURRENCY) {
      const chunk = eligible.slice(i, i + SCAN_CONCURRENCY);
      await Promise.all(
        chunk.map(async (file, offset) => {
          try {
            const content = await readSource(file);
            const found = await previewClaudeChatImport(workspaceId, content, file.name);
            if (found.length === 0) {
              skipped++;
              return;
            }
            const sourceKey = `${batchStamp}-${i + offset}-${file.name}`;
            const sourceLabel = labelForFile(file);
            nextSources.set(sourceKey, { filename: file.name, content });
            for (const item of found) {
              nextRows.push({
                key: `${sourceKey}::${item.id}`,
                sourceKey,
                id: item.id,
                title: item.title,
                format: item.format,
                messageCount: item.messageCount,
                updatedAt: item.updatedAt,
                sourceLabel,
              });
            }
          } catch (cause) {
            skipped++;
            if (!fromDirectory && firstFailure === null) {
              firstFailure = cause instanceof Error ? cause.message : t('Could not read the Claude export.');
            }
          } finally {
            done++;
            setScanProgress({ done, total: eligible.length });
          }
        }),
      );
    }

    setScanning(false);
    setScanProgress(null);

    if (nextRows.length === 0) {
      setError(firstFailure ?? t('No conversations with messages were found in this export.'));
      return;
    }

    addDiscovered(nextSources, nextRows, skipped, true);
    if (firstFailure !== null) setWarning(firstFailure);
  }

  async function scanPasted() {
    const trimmed = pasteText.trim();
    if (trimmed === '' || scanning) return;
    setScanning(true);
    setError(null);
    setWarning(null);
    try {
      const found = await previewClaudeChatImport(workspaceId, trimmed, 'pasted.json');
      if (found.length === 0) {
        setError(t('No conversations with messages were found in this export.'));
        return;
      }
      const sourceKey = `paste-${Date.now()}`;
      const nextSources = new Map<string, SourcePayload>([[sourceKey, { filename: 'pasted.json', content: trimmed }]]);
      const nextRows: CandidateRow[] = found.map((item) => ({
        key: `${sourceKey}::${item.id}`,
        sourceKey,
        id: item.id,
        title: item.title,
        format: item.format,
        messageCount: item.messageCount,
        updatedAt: item.updatedAt,
        sourceLabel: t('Pasted text'),
      }));
      addDiscovered(nextSources, nextRows, 0, true);
      setSelectedDirectory(null);
      setShowPaste(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not read the Claude export.'));
    } finally {
      setScanning(false);
    }
  }

  const visibleRows = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (needle === '') return rows;
    return rows.filter(
      (row) => row.title.toLowerCase().includes(needle) || row.sourceLabel.toLowerCase().includes(needle),
    );
  }, [rows, filter]);

  function toggleOne(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function selectVisible(on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const row of visibleRows) {
        if (on) next.add(row.key);
        else next.delete(row.key);
      }
      return next;
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (importing || scanning || selected.size === 0) return;

    const bySource = new Map<string, string[]>();
    for (const row of rows) {
      if (!selected.has(row.key)) continue;
      const list = bySource.get(row.sourceKey) ?? [];
      list.push(row.id);
      bySource.set(row.sourceKey, list);
    }
    if (bySource.size === 0) return;

    setImporting(true);
    setImportProgress({ done: 0, total: selected.size });
    setError(null);
    setWarning(null);

    const created: ChatSession[] = [];
    const failed: string[] = [];
    let doneCount = 0;

    const answererInput =
      answerer === 'claude-code'
        ? { own: 'CLAUDE_CODE' as const }
        : answerer.startsWith('agent:')
          ? { agentId: answerer.slice('agent:'.length) }
          : answerer.startsWith('model:')
            ? { modelId: answerer.slice('model:'.length) }
            : {};

    for (const [sourceKey, conversationIds] of bySource.entries()) {
      const source = sources.get(sourceKey);
      if (source === undefined) continue;
      try {
        const imported = await importClaudeChats({
          workspaceId,
          content: source.content,
          filename: source.filename,
          conversationIds,
          ...answererInput,
        });
        created.push(...imported);
      } catch (cause) {
        const why = cause instanceof Error ? cause.message : t('Import failed.');
        failed.push(`${source.filename}: ${why}`);
      } finally {
        doneCount += conversationIds.length;
        setImportProgress({ done: doneCount, total: selected.size });
      }
    }

    setImporting(false);
    setImportProgress(null);

    if (created.length === 0) {
      setError(failed.join(' · ') || t('Could not import the selected conversations.'));
      return;
    }

    onImported(created);
  }

  return (
    <dialog
      ref={dialogRef}
      className={`${dialogStyles.dialog} ${styles.wide}`}
      onCancel={onClose}
      onClose={onClose}
      data-testid="import-claude-chat-dialog"
    >
      <form className={dialogStyles.body} onSubmit={(event) => void submit(event)}>
        <header className={dialogStyles.header}>
          <h2 className={dialogStyles.title}>{t('Import chats from Claude')}</h2>
        </header>

        <p className={dialogStyles.dialogMessage}>
          {t('Import a claude.ai export (conversations.json or .zip), Claude Code transcripts (.jsonl), or a whole Claude folder such as ~/.claude/projects.')}
        </p>

        <div className={styles.sourceRow}>
          <button
            type="button"
            className={dialogStyles.ghost}
            onClick={() => fileInputRef.current?.click()}
            disabled={scanning || importing}
            data-testid="import-claude-pick-files"
          >
            {t('Choose files…')}
          </button>
          <button
            type="button"
            className={dialogStyles.ghost}
            onClick={() => folderInputRef.current?.click()}
            disabled={scanning || importing}
            data-testid="import-claude-pick-folder"
          >
            {t('Choose folder…')}
          </button>
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => setShowPaste((prev) => !prev)}
            disabled={scanning || importing}
          >
            {showPaste ? t('Hide paste box') : t('Paste JSON / JSONL')}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.jsonl,.zip,application/json,application/zip"
            multiple
            hidden
            onChange={(event) => {
              const files = event.target.files;
              void scanFiles(files, false);
              event.target.value = '';
            }}
            data-testid="import-claude-file-input"
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            hidden
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={(event) => {
              const files = event.target.files;
              void scanFiles(files, true);
              event.target.value = '';
            }}
            data-testid="import-claude-folder-input"
          />
        </div>

        {selectedDirectory !== null && (
          <div className={styles.selectedDirectory} data-testid="import-claude-directory">
            <img src={folderIcon} alt="" width={13} height={13} />
            <span className={styles.selectedDirectoryLabel}>{t('Folder:')}</span>
            <span className={styles.selectedDirectoryName} title={selectedDirectory}>
              {selectedDirectory}
            </span>
          </div>
        )}

        {/* What the import reads, behind a (?) as every field's explanation is. */}
        <span className={styles.sourceHint}>
          <FieldHint label={t('What is read')}>
            {t('Format is detected automatically. When choosing a folder, subagent transcripts and non-chat files are skipped.')}
          </FieldHint>
        </span>

        {showPaste && (
          <>
            <textarea
              className={styles.pasteBox}
              value={pasteText}
              onChange={(event) => setPasteText(event.target.value)}
              placeholder={t('Paste Claude JSON or JSONL here…')}
              aria-label={t('Paste Claude JSON or JSONL')}
            />
            <div className={styles.pasteActions}>
              <button
                type="button"
                className={dialogStyles.ghost}
                onClick={() => void scanPasted()}
                disabled={pasteText.trim() === '' || scanning}
              >
                {t('Read pasted text')}
              </button>
            </div>
          </>
        )}

        {scanning && scanProgress !== null && (
          <p className={styles.statusLine}>
            {tf('Scanning {done} / {total} files…', { done: scanProgress.done, total: scanProgress.total })}
          </p>
        )}

        {importing && importProgress !== null && (
          <p className={styles.statusLine}>
            {tf('Importing {done} / {total} chats…', { done: importProgress.done, total: importProgress.total })}
          </p>
        )}

        {rows.length > 0 && (
          <>
            <div className={styles.toolbar}>
              <input
                className={styles.search}
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder={t('Filter conversations…')}
                aria-label={t('Filter conversations')}
              />
              <div className={styles.bulkLinks}>
                <button type="button" className={styles.linkButton} onClick={() => selectVisible(true)}>
                  {t('Select all')}
                </button>
                <button type="button" className={styles.linkButton} onClick={() => selectVisible(false)}>
                  {t('Select none')}
                </button>
              </div>
            </div>

            <div className={styles.list} data-testid="import-claude-list">
              {visibleRows.length === 0 ? (
                <p className={styles.empty}>{t('No conversations match the filter.')}</p>
              ) : (
                visibleRows.map((row) => (
                  <label key={row.key} className={styles.row} data-testid="import-claude-row">
                    <input
                      type="checkbox"
                      checked={selected.has(row.key)}
                      onChange={() => toggleOne(row.key)}
                    />
                    <span className={styles.rowBody}>
                      <span className={styles.rowTop}>
                        <span className={styles.rowTitle}>{row.title}</span>
                        <span className={styles.badge}>
                          {row.format === 'CLAUDE_CODE' ? 'Claude Code' : 'Claude.ai'}
                        </span>
                      </span>
                      <span className={styles.rowMeta}>
                        {tf('{count} messages', { count: row.messageCount })}
                        {' · '}
                        {row.sourceLabel}
                        {row.updatedAt !== null ? ` · ${moment(row.updatedAt)}` : ''}
                      </span>
                    </span>
                  </label>
                ))
              )}
            </div>

            {skippedFiles > 0 && (
              <p className={styles.sourceHint}>
                {tf('{count} non-chat or unreadable files were skipped.', { count: skippedFiles })}
              </p>
            )}

            <div className={dialogStyles.field}>
              <label className={dialogStyles.label} htmlFor="import-claude-answerer">
                {t('Continue with')}
              </label>
              <Select
                id="import-claude-answerer"
                value={answerer}
                onChange={setAnswerer}
                aria-label={t('Continue with')}
              >
                <option value="default">{t('Workspace default')}</option>
                {claudeCodeAvailable && <option value="claude-code">{t('My Claude Code')}</option>}
                {usableAgents.map((agent) => (
                  <option key={`agent:${agent.id}`} value={`agent:${agent.id}`}>
                    {agent.name}
                  </option>
                ))}
                {chatModels.map((model) => (
                  <option key={`model:${model.id}`} value={`model:${model.id}`}>
                    {model.name}
                  </option>
                ))}
              </Select>
            </div>
          </>
        )}

        {warning !== null && <p className={styles.warning}>{warning}</p>}
        {error !== null && <p className={dialogStyles.error} role="alert">{error}</p>}

        <div className={dialogStyles.actions}>
          <button type="button" className={dialogStyles.ghost} onClick={onClose} disabled={importing}>
            {t('Cancel')}
          </button>
          <button
            type="submit"
            className={dialogStyles.filled}
            disabled={selected.size === 0 || scanning || importing}
            data-testid="import-claude-submit"
          >
            {importing
              ? t('Importing…')
              : selected.size > 0
                ? tf('Import {count}', { count: selected.size })
                : t('Import')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
