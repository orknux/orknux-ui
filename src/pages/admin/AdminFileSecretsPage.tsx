import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { ApiError } from '../../api/client';
import type { ExternalSecretSource, FileSecretPlacement, FileSecretRule, FileSecretRuleInput, FileSecrets } from '../../api/fileSecrets';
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

/** What each kind of source starts a new rule with, and what its rules are matched against. */
const STARTS: Record<ExternalSecretSource, { regex: FileSecretRule; script: string; matched: string }> = {
  FILES: {
    regex: {
      source: 'FILES', kind: 'REGEX', description: null,
      pattern: '^([^/]+)/([^/]+)/([^/]+)$', workspace: '$1', catalog: '$2', name: '$3', script: null,
    },
    script: `/**
 * Where one mounted file goes. Handed its path under the directory, with /
 * between the parts; answers the workspace (its id or its name), the catalog
 * (made where it is missing) and the secret's name - or null to hand the file
 * to the next rule.
 */
export default function place(path: string): { workspace: string | number; catalog: string; name: string } | null {
  // "engineering__DB_URL": the workspace, then the secret's name.
  const [workspace, name] = path.split('__');
  if (name === undefined) return null;
  return { workspace, catalog: 'files', name };
}
`,
    matched: 'Path pattern',
  },
  ENVIRONMENT: {
    regex: {
      source: 'ENVIRONMENT', kind: 'REGEX', description: null,
      pattern: '^(.+)$', workspace: '', catalog: 'environment', name: '$1', script: null,
    },
    script: `/**
 * Where one environment variable goes. Handed its name; answers the workspace
 * (its id or its name), the catalog (made where it is missing) and the
 * secret's name - or null to hand the variable to the next rule.
 */
export default function place(name: string): { workspace: string | number; catalog: string; name: string } | null {
  // "BILLING_STRIPE_KEY": the workspace, then the secret's name.
  const at = name.indexOf('_');
  if (at < 0) return null;
  return { workspace: name.slice(0, at).toLowerCase(), catalog: 'environment', name: name.slice(at + 1) };
}
`,
    matched: 'Name pattern',
  },
};

/** What each field of a rule means, said in its (?): the same words for files and variables, but for what is matched. */
function hintFor(field: 'kind' | 'description' | 'pattern' | 'workspace' | 'catalog' | 'name', source: ExternalSecretSource): string {
  const files = source === 'FILES';
  switch (field) {
    case 'kind':
      return files
        ? t('How this rule decides where a file goes: a regular expression matched against the file\'s path, with three fields filled from what it matched - or a TypeScript function handed the path, for anything a pattern cannot say.')
        : t('How this rule decides where a variable goes: a regular expression matched against the variable\'s name, with three fields filled from what it matched - or a TypeScript function handed the name, for anything a pattern cannot say.');
    case 'description':
      return t('Your own note on what this rule is for. Shown on the rule\'s line when it is collapsed; it changes nothing about what the rule does.');
    case 'pattern':
      return files
        ? t('A regular expression the whole path must match, such as ^([^/]+)/([^/]+)/(.+)$ for engineering/production/DB_URL. A file it does not match goes on to the next rule. Each (...) is a group; the fields below use what a group matched as $1, $2, ... in order, or (?<team>...) as ${team}.')
        : t('A regular expression the whole variable name must match, such as ^(.+)$ for any name, or ^STRIPE_(.+)$ for the ones starting STRIPE_. A variable it does not match goes on to the next rule. Each (...) is a group; the fields below use what a group matched as $1, $2, ... in order.');
    case 'workspace':
      return t('Which workspace the secret goes into: its number (the id in its address) or its name. Plain text, or $1 and the like to take it from the pattern - $1 is what the first group matched.');
    case 'catalog':
      return t('Which catalog of that workspace\'s Variables it goes into, by name. It is made if the workspace has none of that name. Plain text such as environment, or $2 and the like from the pattern.');
    case 'name':
      return files
        ? t('What the secret is called in the workspace - what a connection, a function or an agent refers to it by. Usually from the pattern, such as $3 for the file\'s own name.')
        : t('What the secret is called in the workspace - what a connection, a function or an agent refers to it by. $1 with the pattern ^(.+)$ keeps the variable\'s own name.');
  }
}

/** A field's name and its (?), above the field itself. */
function Labelled({ label, hint, children, className }: { label: string; hint: string; children: ReactNode; className?: string }) {
  return (
    <div className={className === undefined ? styles.field : `${styles.field} ${className}`}>
      <span className={`${styles.label} ${styles.labelWithHint}`}>
        {label}
        <FieldHint label={label}>{hint}</FieldHint>
      </span>
      {children}
    </div>
  );
}

/** A rule as the page holds it: the key is the page's own, so a moved or removed rule keeps its editor and its fold. */
interface DraftRule extends FileSecretRule {
  key: number;
}

/** Why the rules as they stand could not be tried, and which rule of which list it was, where one was named. */
interface Trouble {
  source: ExternalSecretSource | null;
  rule: number | null;
  reason: string;
}

/** The rules as saved and sent: files first, then variables, each list in its own order. */
const bare = (rules: DraftRule[]): FileSecretRule[] =>
  (['FILES', 'ENVIRONMENT'] as const).flatMap((source) =>
    rules
      .filter((rule) => rule.source === source)
      .map(({ source: from, kind, description, pattern, workspace, catalog, name, script }) => ({
        source: from, kind, description, pattern, workspace, catalog, name, script,
      })),
  );

/**
 * Admin -> External Secrets: the secrets the server reads from outside - files
 * an operator mounted, and environment variables an operator named - and the
 * rules that say which workspace, catalog and name each becomes.
 *
 * Two sections, one per source, each with rules of its own: a file rule is
 * matched against a file's path and a variable rule against a variable's
 * name, so neither list needs a spelling to tell the two apart. Drawn the way
 * Settings -> HTTP tools is: a numbered row per rule, tried in order. In place
 * of that page's tester, the rules as they stand on screen are tried a moment
 * after each change, so every rule says how many it places and each section's
 * table says where each one goes - before anything is saved, and never what
 * anything holds.
 *
 * The directory and the variables are named by the operator
 * (ORKNUX_FILE_SECRETS_DIR, ORKNUX_ENV_SECRETS) and never here: a path typed
 * into a page is a page that can be pointed at /etc.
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

  /* The rules on screen, tried a moment after the last keystroke. */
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
          const said = cause instanceof ApiError ? cause.arguments_ : undefined;
          const rule = Number(said?.rule);
          setTrouble({
            source: said?.source === 'ENVIRONMENT' ? 'ENVIRONMENT' : said?.source === 'FILES' ? 'FILES' : null,
            rule: Number.isFinite(rule) ? rule : null,
            reason: typeof said?.reason === 'string' ? said.reason : cause instanceof Error ? cause.message : t('The rules could not be tried.'),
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

  /** Swaps a rule with its neighbour in the same list; the other list is not in the way. */
  function move(key: number, by: -1 | 1) {
    setRules((all) => {
      const at = all.findIndex((rule) => rule.key === key);
      if (at < 0) return all;
      const same = all.map((rule, index) => (rule.source === all[at].source ? index : -1)).filter((index) => index >= 0);
      const to = same[same.indexOf(at) + by];
      if (to === undefined) return all;
      const moved = [...all];
      [moved[at], moved[to]] = [moved[to], moved[at]];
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
    const by = new Map<string, number>();
    for (const placed of placements ?? []) {
      if (placed.rule !== null && placed.skipped === null) {
        const key = `${placed.source}:${placed.rule}`;
        by.set(key, (by.get(key) ?? 0) + 1);
      }
    }
    return by;
  }, [placements]);

  /** One source's rules, their add buttons and the table of where its entries go. */
  function section(source: ExternalSecretSource) {
    if (held === null) return null;
    const mine = rules.filter((rule) => rule.source === source);
    const files = source === 'FILES';
    const prefix = files ? 'file-secrets' : 'env-secrets';
    const allFolded = mine.length > 0 && mine.every((rule) => folded.has(rule.key));
    const placed = placements?.filter((one) => one.source === source) ?? null;
    const reachable = files ? held.directory !== null && held.available : held.environment.length > 0;
    return (
      <>
        <div className={styles.rulesHead}>
          <h3 className={styles.subHeading}>
            <span className={page.headingWithHint}>
              {files ? t('File rules') : t('Variable rules')}
              <FieldHint label={files ? t('File rules') : t('Variable rules')}>
                {files
                  ? t('Tried in order against each file\'s path under the directory, such as engineering/production/DB_URL; the first that places a file decides its workspace (by id or name), catalog and name. $1 or ${name} in the three fields is what a group of the pattern matched.')
                  : t('Tried in order against each named environment variable\'s name, such as STRIPE_KEY; the first that places a variable decides its workspace (by id or name), catalog and name. $1 or ${name} in the three fields is what a group of the pattern matched.')}
              </FieldHint>
            </span>
          </h3>
          {mine.length > 0 && (
            <button
              type="button"
              className={styles.link}
              onClick={() => setFolded((was) => {
                const now = new Set(was);
                for (const rule of mine) {
                  if (allFolded) now.delete(rule.key);
                  else now.add(rule.key);
                }
                return now;
              })}
              data-testid={`${prefix}-fold-all`}
            >
              {allFolded ? t('Expand all') : t('Collapse all')}
            </button>
          )}
        </div>

        <div className={http.rules} data-testid={`${prefix}-rules`}>
          {mine.length === 0 && (
            <p className={page.settingNote}>{files ? t('No file rules yet, so no file is placed.') : t('No variable rules yet, so no variable is placed.')}</p>
          )}
          {mine.map((rule, index) => rowOf(rule, index + 1, mine.length))}
          <div className={styles.adding}>
            <button type="button" className={http.secondaryButton} onClick={() => add(STARTS[source].regex)} data-testid={files ? 'add-regex-rule' : 'add-env-regex-rule'}>
              {t('+ Regular expression')}
            </button>
            <button
              type="button"
              className={http.secondaryButton}
              onClick={() => add({ source, kind: 'SCRIPT', description: null, pattern: null, workspace: null, catalog: null, name: null, script: STARTS[source].script })}
              data-testid={files ? 'add-script-rule' : 'add-env-script-rule'}
            >
              {t('+ TypeScript')}
            </button>
          </div>
        </div>

        {trouble !== null && trouble.rule === null && trouble.source === source && <p className={http.error}>{trouble.reason}</p>}

        {reachable && (
          <section className={http.testCard} data-testid={files ? 'file-secrets-placements' : 'env-secrets-placements'}>
            <h3 className={http.testTitle}>
              <span className={page.labelWithHint}>
                {files ? t('Files detected') : t('Variables detected')}
                <FieldHint label={files ? t('Files detected') : t('Variables detected')}>
                  {files
                    ? t('Where each file in the directory goes under the rules as they are on this page, before they are saved.')
                    : t('Where each named environment variable goes under the rules as they are on this page, before they are saved.')}
                </FieldHint>
              </span>
            </h3>
            {placed === null ? (
              <p className={page.settingNote}>{trying ? t('Reading…') : '…'}</p>
            ) : (
              <>
                <p className={page.settingNote} data-testid={files ? 'file-secrets-detected' : 'env-secrets-detected'}>
                  {files
                    ? tf('{files} files, {placed} placed by a rule.', { files: placed.length, placed: placed.filter((one) => one.skipped === null).length })
                    : tf('{count} variables, {placed} placed by a rule.', { count: placed.length, placed: placed.filter((one) => one.skipped === null).length })}
                </p>
                {placed.length > 0 && (
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>{files ? t('File') : t('Variable')}</th>
                        <th>{t('Rule')}</th>
                        <th>{t('Workspace')}</th>
                        <th>{t('Catalog')}</th>
                        <th>{t('Name')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {placed.map((one) => (
                        <tr key={one.path} data-placed={one.skipped === null ? 'yes' : 'no'}>
                          <td className={styles.mono}>{one.path}</td>
                          <td>{one.rule ?? '-'}</td>
                          {one.skipped === null ? (
                            <>
                              <td>{one.workspaceName}</td>
                              <td className={styles.mono}>{one.catalog}</td>
                              <td className={styles.mono}>{one.name}</td>
                            </>
                          ) : (
                            <td colSpan={3} className={styles.skipped}>{one.skipped}</td>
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
      </>
    );
  }

  /** One rule: a numbered row that folds to a line, and opens to what it matches and where it puts it. */
  function rowOf(rule: DraftRule, position: number, total: number) {
    const open = !folded.has(rule.key);
    const pattern = readRegex(rule.pattern ?? '');
    const fields = [
      { key: 'workspace', label: t('Workspace'), value: rule.workspace ?? '' },
      { key: 'catalog', label: t('Catalog'), value: rule.catalog ?? '' },
      { key: 'name', label: t('Name'), value: rule.name ?? '' },
    ] as const;
    const readings = fields.map((field) => readTemplate(field.value, pattern));
    const localError = rule.kind === 'REGEX' ? (pattern.error ?? readings.find((one) => one.error !== null)?.error ?? null) : null;
    const serverError = trouble !== null && trouble.source === rule.source && trouble.rule === position ? trouble.reason : null;
    const shown = localError ?? serverError;
    const count = counted.get(`${rule.source}:${position}`) ?? 0;
    const unit = rule.source === 'FILES'
      ? (count === 1 ? t('1 file') : tf('{count} files', { count }))
      : (count === 1 ? t('1 variable') : tf('{count} variables', { count }));
    return (
      <div key={rule.key} className={`${http.rule} ${styles.rule}`} data-testid="file-secret-rule" data-source={rule.source} data-open={open ? 'yes' : 'no'}>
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
              <span className={styles.kindRow}>
              <Select
                id={`rule-${rule.key}-kind`}
                className={styles.kindSelect}
                value={rule.kind}
                aria-label={tf('Kind of rule {number}', { number: position })}
                onChange={(value) =>
                  change(rule.key, value === 'SCRIPT'
                    ? { kind: 'SCRIPT', script: rule.script ?? STARTS[rule.source].script }
                    : { ...STARTS[rule.source].regex, ...(rule.pattern === null ? {} : { pattern: rule.pattern, workspace: rule.workspace, catalog: rule.catalog, name: rule.name }), description: rule.description, kind: 'REGEX' })
                }
              >
                <option value="REGEX">{t('Regular expression')}</option>
                <option value="SCRIPT">{t('TypeScript')}</option>
              </Select>
              <FieldHint label={t('Kind of rule')}>{hintFor('kind', rule.source)}</FieldHint>
              </span>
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
            {placements === null ? '…' : unit}
          </span>
          <button type="button" className={http.remove} onClick={() => move(rule.key, -1)} disabled={position === 1}
            aria-label={tf('Move rule {number} up', { number: position })}>
            <img src={arrowUpIcon} alt="" width={16} height={16} />
          </button>
          <button type="button" className={http.remove} onClick={() => move(rule.key, 1)} disabled={position === total}
            aria-label={tf('Move rule {number} down', { number: position })}>
            <img src={arrowUpIcon} alt="" width={16} height={16} className={styles.down} />
          </button>
          <button type="button" className={http.remove} onClick={() => setRules((all) => all.filter((one) => one.key !== rule.key))}
            aria-label={tf('Remove rule {number}', { number: position })}>
            <img src={trashIcon} alt="" width={16} height={16} />
          </button>
        </div>

        {open && (
          <Labelled className={styles.describe} label={t('Description')} hint={hintFor('description', rule.source)}>
            <input
              aria-label={tf('Description of rule {number}', { number: position })}
              className={styles.textInput}
              value={rule.description ?? ''}
              maxLength={500}
              placeholder={t('What this rule is for, shown when it is collapsed')}
              onChange={(event) => change(rule.key, { description: event.target.value === '' ? null : event.target.value })}
              data-testid="rule-description"
            />
          </Labelled>
        )}
        {open && rule.kind === 'REGEX' && (
          <div className={styles.body}>
            <Labelled label={t(STARTS[rule.source].matched)} hint={hintFor('pattern', rule.source)}>
              <RegexField
                value={rule.pattern ?? ''}
                reading={pattern}
                onChange={(value) => change(rule.key, { pattern: value })}
                ariaLabel={tf('Pattern of rule {number}', { number: position })}
                testId="rule-pattern"
              />
            </Labelled>
            <div className={styles.places}>
              {fields.map((field, at) => (
                <Labelled key={field.key} label={field.label} hint={hintFor(field.key, rule.source)}>
                  <RegexField
                    value={field.value}
                    reading={readings[at]}
                    onChange={(value) => change(rule.key, { [field.key]: value })}
                    ariaLabel={`${field.label} - ${tf('Rule {number}', { number: position })}`}
                  />
                </Labelled>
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
  }

  return (
    <AppShell scrollContent user={shellUser(session)} onSignOut={onSignOut} sidebar={<AdminSidebar active="external-secrets" />}>
      <section className={page.card}>
        <header className={page.header}>
          <div className={page.titleBlock}>
            <h1 className={page.title}>
              <span className={page.headingWithHint}>
                {t('External Secrets')}
                <FieldHint label={t('External Secrets')}>
                  {t('Each mounted file, and each environment variable the operator named, is one secret. Files and variables have rules of their own, and the first rule that places one decides its workspace, catalog and name. What any of them holds is never shown here.')}
                </FieldHint>
              </span>
            </h1>
            <p className={page.subtitle}>{t('Secrets the server reads from mounted files and its environment variables, kept in the workspaces\' secrets.')}</p>
          </div>
          {held !== null && (
            <button
              type="button"
              className={http.secondaryButton}
              onClick={() => void sync()}
              disabled={busy !== null || !held.available}
              data-testid="file-secrets-sync"
            >
              {busy === 'sync' ? t('Syncing…') : t('Sync now')}
            </button>
          )}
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
            <h2 className={page.sectionHeading}>{t('Files')}</h2>
            <div className={page.setting} data-testid="file-secrets-status">
              <div className={page.settingText}>
                {held.directory === null ? (
                  <p className={page.settingLabel}>{t('No directory')}</p>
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
                      : tf('Read {when}: {files} entries, {added} added, {changed} changed, {removed} removed.', {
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
            </div>
            {section('FILES')}

            <h2 className={page.sectionHeading}>{t('Environment variables')}</h2>
            <div className={page.setting} data-testid="file-secrets-environment">
              <div className={page.settingText}>
                {held.environment.length > 0 ? (
                  <p className={styles.envNames}>
                    {held.environment.map((name) => (
                      <code key={name} className={styles.envName}>{name}</code>
                    ))}
                  </p>
                ) : (
                  <p className={page.settingLabel}>{held.environmentNamed.length > 0 ? t('None of them is set') : t('None named')}</p>
                )}
                <p className={page.settingNote}>
                  {held.environmentNamed.length > 0
                    ? tf('ORKNUX_ENV_SECRETS names {named}. ORKNUX_* and SPRING_* are never read.', { named: held.environmentNamed.join(', ') })
                    : t('An operator names them in ORKNUX_ENV_SECRETS, such as GITHUB_TOKEN,STRIPE_*.')}
                </p>
              </div>
            </div>
            {section('ENVIRONMENT')}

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
        const number = from.slice(0, index + 1).filter((one) => one.source === rule.source).length;
        throw new ApiError(tf('Rule {number} does not compile: {reason}', { number, reason: emitted.reason }), 400,
          'FileSecretRuleInvalid', { rule: number, reason: emitted.reason, source: rule.source });
      }
      out.push({ ...rule, pattern: null, workspace: null, catalog: null, name: null, scriptJs: emitted.javascript });
    } else {
      out.push({ ...rule, script: null, scriptJs: null });
    }
  }
  return out;
}
