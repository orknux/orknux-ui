import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import type { WorkspaceCopyPart } from '../api/workspaces';
import { t } from '../i18n';
import styles from './Dialog.module.css';
import own from './CopyWorkspaceDialog.module.css';

/** What can be copied, in the groups the dialog draws them in, with what each one is. */
const GROUPS: Array<{ heading: string; parts: Array<{ part: WorkspaceCopyPart; label: string; hint: string }> }> = [
  {
    heading: t('Connections and models'),
    parts: [
      { part: 'CONNECTIONS', label: t('Connections'), hint: t('Without their credentials') },
      { part: 'MCP_SERVERS', label: t('MCP servers'), hint: t('Without their credentials') },
      { part: 'MODELS', label: t('Model providers and models'), hint: t('Without their keys') },
    ],
  },
  {
    heading: t('What it knows'),
    parts: [
      { part: 'VARIABLES', label: t('Variables'), hint: t('Secrets come with their values') },
      { part: 'MEMORIES', label: t('Memories'), hint: t('Every catalog and what is in it') },
      { part: 'FEEDS', label: t('Feeds'), hint: t('Every source, its entries, and what was read and bookmarked') },
      { part: 'CHATS', label: t('Chat history'), hint: t('Every chat and its messages, with who had it and with which agent') },
    ],
  },
  {
    heading: t('What it does'),
    parts: [
      { part: 'OBJECTS', label: t('Objects'), hint: '' },
      { part: 'FUNCTIONS', label: t('Functions'), hint: '' },
      { part: 'CONDITIONS', label: t('Conditions'), hint: '' },
      { part: 'TOOLS', label: t('Tools'), hint: '' },
      { part: 'SKILLS', label: t('Skills'), hint: '' },
      { part: 'ACTIONS', label: t('Actions'), hint: '' },
      { part: 'AGENTS', label: t('Agents'), hint: '' },
      { part: 'TRIGGERS', label: t('Triggers'), hint: t('Arrive switched off') },
      { part: 'WORKFLOWS', label: t('Workflows'), hint: t('Arrive published') },
    ],
  },
];

const EVERY: WorkspaceCopyPart[] = GROUPS.flatMap((group) => group.parts.map((one) => one.part));

/** Whether the dialog asks for a copy, or for what an export file holds. */
export type WorkspacePartsMode = 'copy' | 'export';

/** Where the last choice is kept, so the next copy - or export - starts from it. */
const REMEMBERED: Record<WorkspacePartsMode, string> = { copy: 'orknux.workspaceCopyParts', export: 'orknux.workspaceExportParts' };

/**
 * What is ticked before anybody chose. An export is how a whole workspace
 * moves to another installation, so everything; a copy is a second workspace
 * beside the first, so everything but the chat history, which is somebody's
 * conversation and comes into a copy only when asked for.
 */
const UNCHOSEN: Record<WorkspacePartsMode, WorkspaceCopyPart[]> = {
  copy: EVERY.filter((part) => part !== 'CHATS'),
  export: EVERY,
};

/**
 * The last choice, kept with the parts there were when it was made, so a part
 * added since starts as it would for somebody who never chose rather than
 * unticked as though it had been turned off.
 */
function remembered(mode: WorkspacePartsMode): Set<WorkspaceCopyPart> {
  try {
    const held = JSON.parse(window.localStorage.getItem(REMEMBERED[mode]) ?? 'null') as unknown;
    // Before the parts were kept with it, a bare list; Feeds and Chat history came after it.
    const chosen = Array.isArray(held) ? (held as unknown[]) : ((held as { chosen?: unknown[] } | null)?.chosen ?? null);
    const seen = Array.isArray(held) ? EVERY.filter((part) => part !== 'FEEDS' && part !== 'CHATS') : ((held as { seen?: unknown[] } | null)?.seen ?? []);
    if (chosen !== null) {
      const kept = chosen.filter((one): one is WorkspaceCopyPart => EVERY.includes(one as WorkspaceCopyPart));
      const added = UNCHOSEN[mode].filter((part) => !seen.includes(part));
      return new Set([...kept, ...added]);
    }
  } catch {
    // Unreadable or turned off: as it is for somebody who never chose.
  }
  return new Set(UNCHOSEN[mode]);
}

export interface CopyWorkspaceDialogProps {
  /** The workspace being copied or exported; null while the dialog is closed. */
  workspace: { id: string; name: string } | null;
  /** A copy, the default, or an export - which asks for no name, and whose parts are what the file holds. */
  mode?: WorkspacePartsMode;
  onClose: () => void;
  /**
   * Starts the copy, or the export; a blank name is the server's to choose,
   * and an export has none. [password] is given only for an export that
   * carries its credentials, sealed with it.
   */
  onCopy: (name: string | null, parts: WorkspaceCopyPart[], password?: string) => void;
}

/**
 * What a copy of a workspace takes with it, asked before it starts.
 *
 * Its own settings always come; everything else is a switch, grouped by what it
 * is. Leaving out something another part needs is allowed - the copy says what
 * it could not bring and why - so the switches are a choice, not a puzzle.
 */
export function CopyWorkspaceDialog({ workspace, mode = 'copy', onClose, onCopy }: CopyWorkspaceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<Set<WorkspaceCopyPart>>(() => remembered(mode));
  const exporting = mode === 'export';
  /** Whether the export carries its credentials, and the password they are sealed with, typed twice. */
  const [withCredentials, setWithCredentials] = useState(false);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const passwordProblem = !withCredentials
    ? null
    : password.length < 8
      ? t('At least 8 characters.')
      : password !== again
        ? t('The two passwords differ.')
        : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (workspace !== null && !dialog.open) {
      setName('');
      setChosen(remembered(mode));
      setWithCredentials(false);
      setPassword('');
      setAgain('');
      dialog.showModal();
    } else if (workspace === null && dialog.open) {
      dialog.close();
    }
  }, [workspace, mode]);

  function toggle(part: WorkspaceCopyPart, on: boolean) {
    setChosen((was) => {
      const next = new Set(was);
      if (on) next.add(part);
      else next.delete(part);
      return next;
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parts = EVERY.filter((part) => chosen.has(part));
    try {
      window.localStorage.setItem(REMEMBERED[mode], JSON.stringify({ chosen: parts, seen: EVERY }));
    } catch {
      // Not remembered is not broken.
    }
    if (exporting && passwordProblem !== null) return;
    onCopy(exporting || name.trim() === '' ? null : name.trim(), parts, exporting && withCredentials ? password : undefined);
  }

  return (
    <dialog
      ref={dialogRef}
      className={`${styles.dialog} ${styles.dialogWide}`}
      onCancel={onClose}
      onClose={onClose}
      data-testid={exporting ? 'export-workspace-dialog' : 'copy-workspace-dialog'}
    >
      <form className={styles.body} onSubmit={handleSubmit}>
        <header className={styles.header}>
          <h2 className={styles.title}>
            {exporting
              ? workspace === null
                ? t('Export workspace')
                : `${t('Export')} ${workspace.name}`
              : workspace === null
                ? t('Copy workspace')
                : `${t('Copy')} ${workspace.name}`}
          </h2>
        </header>

        {!exporting && (
        <div className={styles.field}>
          <label className={styles.label} htmlFor="copy-workspace-name">
            {t('Name')} <span className={styles.optional}>{t('optional')}</span>
          </label>
          <input
            id="copy-workspace-name"
            className={styles.input}
            value={name}
            placeholder={workspace === null ? '' : `${workspace.name} ${t('copy')}`}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        )}

        <div className={own.head}>
          <span className={styles.label}>{exporting ? t('What the file holds') : t('What to copy')}</span>
          <span className={own.quick}>
            <button type="button" className={own.link} onClick={() => setChosen(new Set(EVERY))}>
              {t('All')}
            </button>
            <button type="button" className={own.link} onClick={() => setChosen(new Set())}>
              {t('None')}
            </button>
          </span>
        </div>

        <div className={own.groups}>
          {GROUPS.map((group) => (
            <fieldset key={group.heading} className={own.group}>
              <legend className={own.legend}>{group.heading}</legend>
              {group.parts.map(({ part, label, hint }) => (
                <label key={part} className={own.part}>
                  <input
                    type="checkbox"
                    checked={chosen.has(part)}
                    onChange={(event) => toggle(part, event.target.checked)}
                    data-copy-part={part}
                  />
                  <span className={own.partText}>
                    <span>{label}</span>
                    {hint !== '' && <span className={own.hint}>{hint}</span>}
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>

        {exporting && (
          <div className={own.credentials} data-export-credentials="">
            <label className={own.part}>
              <input type="checkbox" checked={withCredentials} onChange={(event) => setWithCredentials(event.target.checked)} data-export-with-credentials="" />
              <span className={own.partText}>
                <span>{t('Include credentials')}</span>
                <span className={own.hint}>
                  {t('Every key, token and secret variable, sealed with a password; the import asks for it.')}
                </span>
              </span>
            </label>
            {withCredentials && (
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
                {passwordProblem !== null && (password !== '' || again !== '') && <span className={own.hint}>{passwordProblem}</span>}
              </div>
            )}
          </div>
        )}

        <p className={styles.dialogMessage}>
          {exporting
            ? withCredentials
              ? t('Its own settings are always in it; runs, sessions and roles never are. Keep the password: without it the credentials cannot be read.')
              : t('Its own settings are always in it; credentials, runs, sessions and roles never are.')
            : t('Its own settings always come; its runs, sessions and roles never do.')}
        </p>

        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={onClose}>
            {t('Cancel')}
          </button>
          <button type="submit" className={styles.filled} disabled={exporting && passwordProblem !== null} data-testid="workspace-parts-submit">
            {exporting ? t('Export') : t('Copy')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
