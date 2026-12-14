import { useEffect, useState } from 'react';

import type { FileSecretPlacement, FileSecretRule, FileSecretRuleInput, FileSecrets } from '../../api/fileSecrets';
import { fetchFileSecrets, previewFileSecretRules, saveFileSecretRules, syncFileSecrets } from '../../api/fileSecrets';
import type { SessionUser } from '../../api/session';
import { timeAgo } from '../../api/tools';
import { AdminSidebar } from '../../components/AdminSidebar';
import { AppShell } from '../../components/AppShell';
import { CodeEditor } from '../../components/CodeEditor';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { DiscardButton, SaveBar } from '../../components/SaveBar';
import { Select } from '../../components/Select';
import { compile } from '../../components/monaco';
import { shellUser } from '../../session/user';
import styles from './AdminFileSecretsPage.module.css';
import { t, tf } from '../../i18n';

export interface AdminFileSecretsPageProps {
  session: SessionUser;
  onSignOut: () => void;
}

/** What a new TypeScript rule starts with: the shape of the answer, and a flat Kubernetes Secret's spelling. */
const SCRIPT_START = `/**
 * Where one mounted file goes. Handed its path under the directory, with /
 * between the parts; answers the workspace (its id or its name), the catalog
 * (made where it is missing) and the variable's name - or null to hand the
 * file to the next rule.
 */
export default function place(path: string): { workspace: string | number; catalog: string; name: string } | null {
  // A Kubernetes Secret's keys cannot hold a slash, so "engineering__DB_URL" spells the place in the name.
  const [workspace, name] = path.split('__');
  if (name === undefined) return null;
  return { workspace, catalog: 'kubernetes', name };
}
`;

/** What a new regular expression rule starts with: workspace/catalog/NAME. */
const REGEX_START: FileSecretRule = {
  kind: 'REGEX',
  pattern: '^([^/]+)/([^/]+)/([^/]+)$',
  workspace: '$1',
  catalog: '$2',
  name: '$3',
  script: null,
};

/**
 * Admin -> Secrets from files: the secrets an operator mounted as files - a
 * Kubernetes Secret volume, a Docker secret - and the rules that say which
 * workspace, catalog and name each file becomes.
 *
 * The directory is named by ORKNUX_FILE_SECRETS_DIR and never here: a path
 * typed into a page is a page that can be pointed at /etc. Rules are tried in
 * order and the first that places a file decides it; Preview shows where every
 * file would go under the rules as they stand on screen, before anything
 * moves, and never what a file holds.
 */
export function AdminFileSecretsPage({ session, onSignOut }: AdminFileSecretsPageProps) {
  const [held, setHeld] = useState<FileSecrets | null>(null);
  const [rules, setRules] = useState<FileSecretRule[]>([]);
  const [placements, setPlacements] = useState<FileSecretPlacement[] | null>(null);
  const [busy, setBusy] = useState<'save' | 'sync' | 'preview' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    fetchFileSecrets()
      .then((found) => {
        if (!current) return;
        setHeld(found);
        setRules(found.rules);
      })
      .catch((cause: unknown) => current && setError(cause instanceof Error ? cause.message : t('That could not be loaded.')));
    return () => {
      current = false;
    };
  }, []);

  const dirty = held !== null && JSON.stringify(rules) !== JSON.stringify(held.rules);

  /** The rules as sent: a script compiled here, now, from the exact text on screen. */
  async function compiled(): Promise<FileSecretRuleInput[]> {
    const out: FileSecretRuleInput[] = [];
    for (const [index, rule] of rules.entries()) {
      if (rule.kind === 'SCRIPT') {
        const emitted = await compile(rule.script ?? '');
        if (!emitted.ok) {
          throw new Error(tf('Rule {number} does not compile: {reason}', { number: index + 1, reason: emitted.reason }));
        }
        out.push({ ...rule, pattern: null, workspace: null, catalog: null, name: null, scriptJs: emitted.javascript });
      } else {
        out.push({ ...rule, script: null, scriptJs: null });
      }
    }
    return out;
  }

  async function run(what: 'save' | 'sync' | 'preview', work: () => Promise<void>) {
    if (busy !== null) return;
    setBusy(what);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That did not work.'));
    } finally {
      setBusy(null);
    }
  }

  const save = () =>
    run('save', async () => {
      const saved = await saveFileSecretRules(await compiled());
      setHeld(saved);
      setRules(saved.rules);
      setPlacements(null);
    });
  const sync = () =>
    run('sync', async () => {
      setHeld(await syncFileSecrets());
    });
  const preview = () =>
    run('preview', async () => {
      setPlacements(await previewFileSecretRules(await compiled()));
    });

  function change(index: number, next: Partial<FileSecretRule>) {
    setRules((all) => all.map((rule, at) => (at === index ? { ...rule, ...next } : rule)));
  }

  function move(index: number, by: -1 | 1) {
    setRules((all) => {
      const to = index + by;
      if (to < 0 || to >= all.length) return all;
      const next = [...all];
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });
  }

  return (
    <AppShell scrollContent user={shellUser(session)} onSignOut={onSignOut} sidebar={<AdminSidebar active="file-secrets" />}>
      <header className={styles.titleBar}>
        <h1 className={styles.title}>
          <span className={styles.titleWithHint}>
            {t('Secrets from files')}
            <FieldHint label={t('Secrets from files')}>
              <p>
                {t('Secrets mounted as files - a Kubernetes Secret volume, a Docker secret - kept in the workspaces\' secrets. Each file is one secret; the first rule that places it decides its workspace, catalog and name. What a file holds is never shown here.')}
              </p>
            </FieldHint>
          </span>
        </h1>
      </header>

      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {held === null ? (
        error === null && <Loader label={t('Loading…')} />
      ) : (
        <>
          <section className={styles.card} data-testid="file-secrets-status">
            <div className={styles.cardRow}>
              <span className={styles.label}>{t('Directory')}</span>
              {held.directory === null ? (
                <span className={styles.muted}>
                  {t('Not set. An operator sets ORKNUX_FILE_SECRETS_DIR and mounts the secrets there.')}
                </span>
              ) : (
                <span className={styles.mono}>
                  {held.directory}
                  {!held.available && <span className={styles.warning}> - {t('not there')}</span>}
                </span>
              )}
              <button
                type="button"
                className={styles.secondary}
                onClick={() => void sync()}
                disabled={busy !== null || !held.available}
                data-testid="file-secrets-sync"
              >
                {busy === 'sync' ? t('Syncing…') : t('Sync now')}
              </button>
            </div>
            <div className={styles.cardRow}>
              <span className={styles.label}>{t('Last read')}</span>
              <span className={styles.muted} data-testid="file-secrets-last">
                {held.lastSyncedAt === null
                  ? t('not since the server started')
                  : tf('{when}: {files} files, {added} added, {changed} changed, {removed} removed', {
                      when: timeAgo(held.lastSyncedAt),
                      files: held.files,
                      added: held.added.length,
                      changed: held.changed.length,
                      removed: held.removed.length,
                    })}
              </span>
            </div>
            {held.failure !== null && <p className={styles.warning}>{held.failure}</p>}
            {held.notes.length > 0 && (
              <ul className={styles.notes} data-testid="file-secrets-notes">
                {held.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
          </section>

          <h2 className={styles.heading}>{t('Rules')}</h2>
          <p className={styles.muted}>
            {t('Tried in order against each file\'s path under the directory; the first that places a file decides it. A workspace is named by its id or its name.')}
          </p>

          {rules.length === 0 && <p className={styles.empty}>{t('No rules yet, so no file is placed.')}</p>}

          {rules.map((rule, index) => (
            <section key={index} className={styles.rule} data-testid="file-secret-rule">
              <div className={styles.ruleHead}>
                <span className={styles.ruleNumber}>{tf('Rule {number}', { number: index + 1 })}</span>
                <div className={styles.kind}>
                  <Select
                    id={`rule-${index}-kind`}
                    className={styles.input}
                    value={rule.kind}
                    aria-label={tf('Kind of rule {number}', { number: index + 1 })}
                    onChange={(value) =>
                      change(index, value === 'SCRIPT'
                        ? { kind: 'SCRIPT', script: rule.script ?? SCRIPT_START }
                        : { ...REGEX_START, ...(rule.pattern === null ? {} : { pattern: rule.pattern, workspace: rule.workspace, catalog: rule.catalog, name: rule.name }), kind: 'REGEX' })
                    }
                  >
                    <option value="REGEX">{t('Regular expression')}</option>
                    <option value="SCRIPT">{t('TypeScript')}</option>
                  </Select>
                </div>
                <span className={styles.ruleActions}>
                  <button type="button" className={styles.link} onClick={() => move(index, -1)} disabled={index === 0}>{t('Up')}</button>
                  <button type="button" className={styles.link} onClick={() => move(index, 1)} disabled={index === rules.length - 1}>{t('Down')}</button>
                  <button type="button" className={styles.link} onClick={() => setRules((all) => all.filter((_, at) => at !== index))}>{t('Remove')}</button>
                </span>
              </div>
              {rule.kind === 'REGEX' ? (
                <div className={styles.fields}>
                  <label className={styles.field}>
                    <span className={styles.label}>{t('Path pattern')}</span>
                    <input className={`${styles.input} ${styles.mono}`} value={rule.pattern ?? ''} spellCheck={false}
                      onChange={(event) => change(index, { pattern: event.target.value })} data-testid="rule-pattern" />
                  </label>
                  <label className={styles.field}>
                    <span className={styles.label}>{t('Workspace')}</span>
                    <input className={`${styles.input} ${styles.mono}`} value={rule.workspace ?? ''} spellCheck={false}
                      onChange={(event) => change(index, { workspace: event.target.value })} />
                  </label>
                  <label className={styles.field}>
                    <span className={styles.label}>{t('Catalog')}</span>
                    <input className={`${styles.input} ${styles.mono}`} value={rule.catalog ?? ''} spellCheck={false}
                      onChange={(event) => change(index, { catalog: event.target.value })} />
                  </label>
                  <label className={styles.field}>
                    <span className={styles.label}>{t('Name')}</span>
                    <input className={`${styles.input} ${styles.mono}`} value={rule.name ?? ''} spellCheck={false}
                      onChange={(event) => change(index, { name: event.target.value })} />
                  </label>
                  <p className={styles.hint}>
                    {t('The pattern matches the whole path; the other three are replacements, where $1 or ${name} is what a group matched.')}
                  </p>
                </div>
              ) : (
                <div className={styles.editor}>
                  <CodeEditor
                    value={rule.script ?? ''}
                    onChange={(value) => change(index, { script: value })}
                    language="typescript"
                    ariaLabel={tf('Script of rule {number}', { number: index + 1 })}
                  />
                </div>
              )}
            </section>
          ))}

          <div className={styles.adding}>
            <button type="button" className={styles.secondary} onClick={() => setRules((all) => [...all, REGEX_START])} data-testid="add-regex-rule">
              {t('+ Regular expression')}
            </button>
            <button type="button" className={styles.secondary}
              onClick={() => setRules((all) => [...all, { kind: 'SCRIPT', pattern: null, workspace: null, catalog: null, name: null, script: SCRIPT_START }])}
              data-testid="add-script-rule">
              {t('+ TypeScript')}
            </button>
            <button type="button" className={styles.secondary} onClick={() => void preview()} disabled={busy !== null || !held.available} data-testid="file-secrets-preview">
              {busy === 'preview' ? t('Reading…') : t('Preview')}
            </button>
          </div>

          {placements !== null && (
            <section className={styles.card} data-testid="file-secrets-placements">
              <h2 className={styles.heading}>{t('Where each file would go')}</h2>
              {placements.length === 0 ? (
                <p className={styles.empty}>{t('There are no files in the directory.')}</p>
              ) : (
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>{t('File')}</th>
                      <th>{t('Rule')}</th>
                      <th>{t('Workspace')}</th>
                      <th>{t('Catalog')}</th>
                      <th>{t('Name')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {placements.map((placed) => (
                      <tr key={placed.path} data-placed={placed.skipped === null ? 'yes' : 'no'}>
                        <td className={styles.mono}>{placed.path}</td>
                        <td>{placed.rule ?? '-'}</td>
                        {placed.skipped === null ? (
                          <>
                            <td>{placed.workspaceName}</td>
                            <td className={styles.mono}>{placed.catalog}</td>
                            <td className={styles.mono}>{placed.name}</td>
                          </>
                        ) : (
                          <td colSpan={3} className={styles.muted}>{placed.skipped}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          <SaveBar>
            <DiscardButton onDiscard={() => setRules(held.rules)} disabled={busy !== null || !dirty} />
            <button type="button" className={styles.primary} onClick={() => void save()} disabled={busy !== null || !dirty} data-testid="file-secrets-save">
              {busy === 'save' ? t('Saving…') : t('Save and sync')}
            </button>
          </SaveBar>
        </>
      )}
    </AppShell>
  );
}
