import { Fragment, useEffect, useMemo, useRef, useState } from 'react';

import { ApiError } from '../../api/client';
import type { FileSecretPlacement, FileSecretRule, FileSecretRuleInput, FileSecrets } from '../../api/fileSecrets';
import { fetchFileSecrets, previewFileSecretRules, saveFileSecretRules, syncFileSecrets } from '../../api/fileSecrets';
import type { SessionUser } from '../../api/session';
import { timeAgo } from '../../api/tools';
import arrowUpIcon from '../../assets/arrow-up.svg';
import chevronIcon from '../../assets/chevron-down.svg';
import trashIcon from '../../assets/trash-2.svg';
import { AdminSidebar } from '../../components/AdminSidebar';
import { AppShell } from '../../components/AppShell';
import { CodeEditor } from '../../components/CodeEditor';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { RegexField, RegexText, readRegex, readTemplate } from '../../components/RegexField';
import { DiscardButton, SaveBar } from '../../components/SaveBar';
import { Select } from '../../components/Select';
import { compile } from '../../components/monaco';
import { shellUser } from '../../session/user';
import page from './AdminSettingsPage.module.css';
import http from './HttpToolsSection.module.css';
import styles from './AdminFileSecretsPage.module.css';
import { t, tf } from '../../i18n';

export interface AdminFileSecretsPageProps {
  session: SessionUser;
  onSignOut: () => void;
}

/** What a new TypeScript rule starts with: the shape of the answer, and one way of spelling a place in a file name. */
const SCRIPT_START = `/**
 * Where one mounted file goes. Handed its path under the directory, with /
 * between the parts; answers the workspace (its id or its name), the catalog
 * (made where it is missing) and the variable's name - or null to hand the
 * file to the next rule.
 */
export default function place(path: string): { workspace: string | number; catalog: string; name: string } | null {
  // "engineering__DB_URL": the workspace, then the secret's name.
  const [workspace, name] = path.split('__');
  if (name === undefined) return null;
  return { workspace, catalog: 'files', name };
}
`;

/** What a new regular expression rule starts with: workspace/catalog/NAME. */
const REGEX_START: FileSecretRule = {
  kind: 'REGEX',
  description: null,
  pattern: '^([^/]+)/([^/]+)/([^/]+)$',
  workspace: '$1',
  catalog: '$2',
  name: '$3',
  script: null,
};

/** A rule as the page holds it: the key is the page's own, so a moved or removed rule keeps its editor and its fold. */
interface DraftRule extends FileSecretRule {
  key: number;
}

/** Why the rules as they stand could not be tried, and which rule it was, where one was named. */
interface Trouble {
  rule: number | null;
  reason: string;
}

const bare = (rules: DraftRule[]): FileSecretRule[] =>
  rules.map(({ kind, description, pattern, workspace, catalog, name, script }) => ({ kind, description, pattern, workspace, catalog, name, script }));

/**
 * Admin -> External Secrets: the secrets an operator mounted as files, and the
 * rules that say which workspace, catalog and name each file becomes.
 *
 * Drawn the way Settings -> HTTP tools is: a numbered row per rule, tried in
 * order. In place of that page's tester, the rules as they stand on screen are
 * tried against the files there now, a moment after each change, so every
 * rule says how many files it places and the table under them says where each
 * one goes - before anything is saved, and never what a file holds.
 *
 * The directory is named by ORKNUX_FILE_SECRETS_DIR and never here: a path
 * typed into a page is a page that can be pointed at /etc.
 */
export function AdminFileSecretsPage({ session, onSignOut }: AdminFileSecretsPageProps) {
  const [held, setHeld] = useState<FileSecrets | null>(null);
  const [rules, setRules] = useState<DraftRule[]>([]);
  const [folded, setFolded] = useState<Set<number>>(new Set());
  const [placements, setPlacements] = useState<FileSecretPlacement[] | null>(null);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [trying, setTrying] = useState(false);
  const [busy, setBusy] = useState<'save' | 'sync' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const next = useRef(0);

  function hold(found: FileSecrets, fold: boolean) {
    setHeld(found);
    const keyed = found.rules.map((rule) => ({ ...rule, key: next.current++ }));
    setRules(keyed);
    // Rules already saved open folded: the page is read far more often than written.
    if (fold) setFolded(new Set(keyed.map((rule) => rule.key)));
  }

  useEffect(() => {
    let current = true;
    fetchFileSecrets()
      .then((found) => current && hold(found, true))
      .catch((cause: unknown) => current && setError(cause instanceof Error ? cause.message : t('That could not be loaded.')));
    return () => {
      current = false;
    };
  }, []);

  const rulesText = JSON.stringify(bare(rules));
  const dirty = held !== null && rulesText !== JSON.stringify(held.rules);

  /* The rules on screen, tried against the files a moment after the last keystroke. */
  const available = held?.available ?? false;
  useEffect(() => {
    if (!available) return;
    let current = true;
    const timer = window.setTimeout(() => {
      setTrying(true);
      compiled(JSON.parse(rulesText) as FileSecretRule[])
        .then((sent) => previewFileSecretRules(sent))
        .then((found) => {
          if (!current) return;
          setPlacements(found);
          setTrouble(null);
        })
        .catch((cause: unknown) => {
          if (!current) return;
          const rule = cause instanceof ApiError ? Number(cause.arguments_?.rule) : NaN;
          const reason = cause instanceof ApiError && typeof cause.arguments_?.reason === 'string' ? cause.arguments_.reason : null;
          setTrouble({
            rule: Number.isFinite(rule) ? rule : null,
            reason: reason ?? (cause instanceof Error ? cause.message : t('The rules could not be tried.')),
          });
        })
        .finally(() => {
          if (current) setTrying(false);
        });
    }, 450);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [rulesText, available]);

  async function act(what: 'save' | 'sync', work: () => Promise<void>) {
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

  const save = () => act('save', async () => hold(await saveFileSecretRules(await compiled(bare(rules))), false));
  const sync = () => act('sync', async () => setHeld(await syncFileSecrets()));

  function change(key: number, edit: Partial<FileSecretRule>) {
    setRules((all) => all.map((rule) => (rule.key === key ? { ...rule, ...edit } : rule)));
  }

  function move(index: number, by: -1 | 1) {
    setRules((all) => {
      const to = index + by;
      if (to < 0 || to >= all.length) return all;
      const moved = [...all];
      [moved[index], moved[to]] = [moved[to], moved[index]];
      return moved;
    });
  }

  function fold(key: number) {
    setFolded((was) => {
      const now = new Set(was);
      if (now.has(key)) now.delete(key);
      else now.add(key);
      return now;
    });
  }

  function add(rule: FileSecretRule) {
    setRules((all) => [...all, { ...rule, key: next.current++ }]);
  }

  const counted = useMemo(() => {
    const by = new Map<number, number>();
    for (const placed of placements ?? []) if (placed.rule !== null) by.set(placed.rule, (by.get(placed.rule) ?? 0) + 1);
    return by;
  }, [placements]);
  const placedCount = placements?.filter((placed) => placed.skipped === null).length ?? 0;
  const allFolded = rules.length > 0 && rules.every((rule) => folded.has(rule.key));

  return (
    <AppShell scrollContent user={shellUser(session)} onSignOut={onSignOut} sidebar={<AdminSidebar active="external-secrets" />}>
      <section className={page.card}>
        <header className={page.header}>
          <div className={page.titleBlock}>
            <h1 className={page.title}>
              <span className={page.headingWithHint}>
                {t('External Secrets')}
                <FieldHint label={t('External Secrets')}>
                  {t('Each file in the mounted directory, and each environment variable the operator named, is one secret. The first rule that places it decides its workspace, catalog and name. What it holds is never shown here.')}
                </FieldHint>
              </span>
            </h1>
            <p className={page.subtitle}>{t('Secrets the server reads from mounted files and its environment variables, kept in the workspaces\' secrets.')}</p>
          </div>
        </header>

        {error !== null && (
          <p className={`${page.notice} ${page.noticeError}`} role="alert">
            {error}
          </p>
        )}

        {held === null ? (
          error === null && <Loader label={t('Loading…')} />
        ) : (
          <>
            <h2 className={page.sectionHeading}>{t('Directory')}</h2>
            <div className={page.setting} data-testid="file-secrets-status">
              <div className={page.settingText}>
                {held.directory === null ? (
                  <p className={page.settingLabel}>{t('Not set')}</p>
                ) : (
                  <p className={`${page.settingLabel} ${styles.mono}`}>
                    {held.directory}
                    {!held.available && <span className={styles.warning}> - {t('not there')}</span>}
                  </p>
                )}
                <p className={page.settingNote} data-testid="file-secrets-last">
                  {held.directory === null
                    ? t('An operator sets ORKNUX_FILE_SECRETS_DIR and mounts the secrets there.')
                    : held.lastSyncedAt === null
                      ? t('Not read since the server started.')
                      : tf('Read {when}: {files} files, {added} added, {changed} changed, {removed} removed.', {
                          when: timeAgo(held.lastSyncedAt),
                          files: held.files,
                          added: held.added.length,
                          changed: held.changed.length,
                          removed: held.removed.length,
                        })}
                </p>
                {held.failure !== null && <p className={styles.warning}>{held.failure}</p>}
                {held.notes.length > 0 && (
                  <ul className={styles.notes} data-testid="file-secrets-notes">
                    {held.notes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                type="button"
                className={http.secondaryButton}
                onClick={() => void sync()}
                disabled={busy !== null || !held.available}
                data-testid="file-secrets-sync"
              >
                {busy === 'sync' ? t('Syncing…') : t('Sync now')}
              </button>
            </div>

            <h2 className={page.sectionHeading}>
              <span className={page.headingWithHint}>
                {t('Environment variables')}
                <FieldHint label={t('Environment variables')}>
                  {t('The server\'s environment variables the operator named in ORKNUX_ENV_SECRETS, by name or with *. Each is placed by the rules below as the path env:NAME - a rule with the pattern ^env:(.+)$ and the name $1 takes them all. The server\'s own settings, ORKNUX_* and SPRING_*, are never read.')}
                </FieldHint>
              </span>
            </h2>
            <div className={page.setting} data-testid="file-secrets-environment">
              <div className={page.settingText}>
                {held.environment.length > 0 ? (
                  <p className={styles.envNames}>
                    {held.environment.map((name) => (
                      <code key={name} className={styles.envName}>{`env:${name}`}</code>
                    ))}
                  </p>
                ) : (
                  <p className={page.settingLabel}>{held.environmentNamed.length > 0 ? t('None of them is set') : t('None named')}</p>
                )}
                <p className={page.settingNote}>
                  {held.environmentNamed.length > 0
                    ? tf('ORKNUX_ENV_SECRETS names {named}.', { named: held.environmentNamed.join(', ') })
                    : t('An operator names them in ORKNUX_ENV_SECRETS, such as GITHUB_TOKEN,STRIPE_*.')}
                </p>
              </div>
            </div>

            <div className={styles.rulesHead}>
              <h2 className={page.sectionHeading}>
                <span className={page.headingWithHint}>
                  {t('Rules')}
                  <FieldHint label={t('Rules')}>
                    {t('Tried in order against each file\'s path under the directory; the first that places a file decides it. A workspace is named by its id or its name. A regular expression matches the whole path, and $1 or ${name} in the three fields under it is what a group matched.')}
                  </FieldHint>
                </span>
              </h2>
              {rules.length > 0 && (
                <button
                  type="button"
                  className={styles.link}
                  onClick={() => setFolded(allFolded ? new Set() : new Set(rules.map((rule) => rule.key)))}
                  data-testid="file-secrets-fold-all"
                >
                  {allFolded ? t('Expand all') : t('Collapse all')}
                </button>
              )}
            </div>

            <div className={http.rules}>
              {rules.length === 0 && <p className={page.settingNote}>{t('No rules yet, so no file is placed.')}</p>}
              {rules.map((rule, index) => {
                const position = index + 1;
                const open = !folded.has(rule.key);
                const pattern = readRegex(rule.pattern ?? '');
                const fields = [
                  { key: 'workspace', label: t('Workspace'), value: rule.workspace ?? '' },
                  { key: 'catalog', label: t('Catalog'), value: rule.catalog ?? '' },
                  { key: 'name', label: t('Name'), value: rule.name ?? '' },
                ] as const;
                const readings = fields.map((field) => readTemplate(field.value, pattern));
                const localError = rule.kind === 'REGEX' ? (pattern.error ?? readings.find((one) => one.error !== null)?.error ?? null) : null;
                const serverError = trouble !== null && trouble.rule === position ? trouble.reason : null;
                const shown = localError ?? serverError;
                const count = counted.get(position) ?? 0;
                return (
                  <div key={rule.key} className={`${http.rule} ${styles.rule}`} data-testid="file-secret-rule" data-open={open ? 'yes' : 'no'}>
                    <div className={styles.ruleHead}>
                      <span className={http.position}>{position}</span>
                      <button
                        type="button"
                        className={styles.fold}
                        onClick={() => fold(rule.key)}
                        aria-expanded={open}
                        aria-label={open ? tf('Collapse rule {number}', { number: position }) : tf('Expand rule {number}', { number: position })}
                        data-testid="rule-fold"
                      >
                        <img src={chevronIcon} alt="" width={16} height={16} className={open ? styles.chevronOpen : styles.chevron} />
                      </button>
                      {open ? (
                        <div className={styles.kind}>
                          <Select
                            id={`rule-${rule.key}-kind`}
                            className={styles.kindSelect}
                            value={rule.kind}
                            aria-label={tf('Kind of rule {number}', { number: position })}
                            onChange={(value) =>
                              change(rule.key, value === 'SCRIPT'
                                ? { kind: 'SCRIPT', script: rule.script ?? SCRIPT_START }
                                : { ...REGEX_START, ...(rule.pattern === null ? {} : { pattern: rule.pattern, workspace: rule.workspace, catalog: rule.catalog, name: rule.name }), kind: 'REGEX' })
                            }
                          >
                            <option value="REGEX">{t('Regular expression')}</option>
                            <option value="SCRIPT">{t('TypeScript')}</option>
                          </Select>
                        </div>
                      ) : (
                        <button type="button" className={styles.summary} onClick={() => fold(rule.key)} data-testid="rule-summary">
                          {rule.description !== null && rule.description !== '' && (
                            <span className={styles.described}>{rule.description}</span>
                          )}
                          {rule.kind === 'REGEX' ? (
                            <>
                              <RegexText reading={pattern} className={styles.mono} />
                              <span className={styles.arrow}>→</span>
                              <span className={styles.mono}>
                                {readings.map((reading, at) => (
                                  <Fragment key={at}>
                                    {at > 0 && <span className={styles.arrow}> / </span>}
                                    <RegexText reading={reading} />
                                  </Fragment>
                                ))}
                              </span>
                            </>
                          ) : (
                            <span>{t('TypeScript')}</span>
                          )}
                        </button>
                      )}
                      <span className={styles.spacer} />
                      {shown !== null && !open && <span className={styles.badgeError}>{t('Error')}</span>}
                      <span className={count > 0 ? styles.count : `${styles.count} ${styles.countNone}`} data-testid="rule-count">
                        {placements === null ? '…' : count === 1 ? t('1 file') : tf('{count} files', { count })}
                      </span>
                      <button type="button" className={http.remove} onClick={() => move(index, -1)} disabled={index === 0}
                        aria-label={tf('Move rule {number} up', { number: position })}>
                        <img src={arrowUpIcon} alt="" width={16} height={16} />
                      </button>
                      <button type="button" className={http.remove} onClick={() => move(index, 1)} disabled={index === rules.length - 1}
                        aria-label={tf('Move rule {number} down', { number: position })}>
                        <img src={arrowUpIcon} alt="" width={16} height={16} className={styles.down} />
                      </button>
                      <button type="button" className={http.remove} onClick={() => setRules((all) => all.filter((one) => one.key !== rule.key))}
                        aria-label={tf('Remove rule {number}', { number: position })}>
                        <img src={trashIcon} alt="" width={16} height={16} />
                      </button>
                    </div>

                    {open && (
                      <label className={`${styles.field} ${styles.describe}`}>
                        <span className={styles.label}>{t('Description')}</span>
                        <input
                          className={styles.textInput}
                          value={rule.description ?? ''}
                          maxLength={500}
                          placeholder={t('What this rule is for, shown when it is collapsed')}
                          onChange={(event) => change(rule.key, { description: event.target.value === '' ? null : event.target.value })}
                          data-testid="rule-description"
                        />
                      </label>
                    )}
                    {open && rule.kind === 'REGEX' && (
                      <div className={styles.body}>
                        <label className={styles.field}>
                          <span className={styles.label}>{t('Path pattern')}</span>
                          <RegexField
                            value={rule.pattern ?? ''}
                            reading={pattern}
                            onChange={(value) => change(rule.key, { pattern: value })}
                            ariaLabel={tf('Path pattern of rule {number}', { number: position })}
                            testId="rule-pattern"
                          />
                        </label>
                        <div className={styles.places}>
                          {fields.map((field, at) => (
                            <label key={field.key} className={styles.field}>
                              <span className={styles.label}>{field.label}</span>
                              <RegexField
                                value={field.value}
                                reading={readings[at]}
                                onChange={(value) => change(rule.key, { [field.key]: value })}
                                ariaLabel={`${field.label} - ${tf('Rule {number}', { number: position })}`}
                              />
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                    {open && rule.kind === 'SCRIPT' && (
                      <div className={styles.editor}>
                        <CodeEditor
                          value={rule.script ?? ''}
                          onChange={(value) => change(rule.key, { script: value })}
                          language="typescript"
                          ariaLabel={tf('Script of rule {number}', { number: position })}
                        />
                      </div>
                    )}
                    {open && shown !== null && (
                      <p className={http.error} data-testid="rule-error">{shown}</p>
                    )}
                  </div>
                );
              })}
              <div className={styles.adding}>
                <button type="button" className={http.secondaryButton} onClick={() => add(REGEX_START)} data-testid="add-regex-rule">
                  {t('+ Regular expression')}
                </button>
                <button type="button" className={http.secondaryButton}
                  onClick={() => add({ kind: 'SCRIPT', description: null, pattern: null, workspace: null, catalog: null, name: null, script: SCRIPT_START })}
                  data-testid="add-script-rule">
                  {t('+ TypeScript')}
                </button>
              </div>
            </div>

            {trouble !== null && trouble.rule === null && <p className={http.error}>{trouble.reason}</p>}

            {held.available && (
              <section className={http.testCard} data-testid="file-secrets-placements">
                <h3 className={http.testTitle}>
                  <span className={page.labelWithHint}>
                    {t('Files detected')}
                    <FieldHint label={t('Files detected')}>
                      {t('Where each file in the directory goes under the rules as they are on this page, before they are saved.')}
                    </FieldHint>
                  </span>
                </h3>
                {placements === null ? (
                  <p className={page.settingNote}>{trying ? t('Reading…') : '…'}</p>
                ) : (
                  <>
                    <p className={page.settingNote} data-testid="file-secrets-detected">
                      {tf('{files} files, {placed} placed by a rule.', { files: placements.length, placed: placedCount })}
                    </p>
                    {placements.length > 0 && (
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
                                <td colSpan={3} className={styles.skipped}>{placed.skipped}</td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </>
                )}
              </section>
            )}

            <SaveBar>
              <DiscardButton onDiscard={() => hold(held, false)} disabled={busy !== null || !dirty} />
              <button type="button" className={styles.primary} onClick={() => void save()} disabled={busy !== null || !dirty} data-testid="file-secrets-save">
                {busy === 'save' ? t('Saving…') : t('Save and sync')}
              </button>
            </SaveBar>
          </>
        )}
      </section>
    </AppShell>
  );
}

/** The rules as sent: a script compiled here, now, from the exact text on screen. */
async function compiled(from: FileSecretRule[]): Promise<FileSecretRuleInput[]> {
  const out: FileSecretRuleInput[] = [];
  for (const [index, rule] of from.entries()) {
    if (rule.kind === 'SCRIPT') {
      const emitted = await compile(rule.script ?? '');
      if (!emitted.ok) {
        throw new ApiError(tf('Rule {number} does not compile: {reason}', { number: index + 1, reason: emitted.reason }), 400,
          'FileSecretRuleInvalid', { rule: index + 1, reason: emitted.reason });
      }
      out.push({ ...rule, pattern: null, workspace: null, catalog: null, name: null, scriptJs: emitted.javascript });
    } else {
      out.push({ ...rule, script: null, scriptJs: null });
    }
  }
  return out;
}
