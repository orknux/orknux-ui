import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { checkIssueQuery, createIssueBoard } from '../../api/boards';
import type { IssueBoard, IssueQueryCheck } from '../../api/boards';
import { fetchAssignees, fetchIssueLabels, fetchIssueStatuses, fetchIssueTypes } from '../../api/issues';
import type { IssueProject } from '../../api/projects';
import dialog from '../../components/Dialog.module.css';
import { FieldHint } from '../../components/FieldHint';
import { IssueQueryEditor } from '../../components/IssueQueryEditor';
import type { IssueQueryVocabulary } from '../../components/IssueQueryEditor';
import { MissingFields, Required, needed } from '../../components/MissingFields';
import { Select } from '../../components/Select';
import { t, tf } from '../../i18n';
import styles from './ProjectBoard.module.css';

/** What a new board starts from: everything, the last changed first. */
const STARTING_QUERY = 'ORDER BY updated DESC';

export interface NewBoardDialogProps {
  workspaceId: string;
  /** The projects it can be made in; asked only where there is a choice. One, inside a project: it is made there. */
  projects: IssueProject[];
  /** The one offered first. */
  projectId: string | null;
  onClose: () => void;
  onMade: (board: IssueBoard) => void;
}

/**
 * A new board, in a window over whatever page asked for it.
 *
 * It was written into the board's own page in place of the board: pressed in the menu, + New board took away the
 * board somebody was looking at and put a form there (alice #1283). Now the page stays, and Cancel is back to it.
 */
export function NewBoardDialog({ workspaceId, projects, projectId, onClose, onMade }: NewBoardDialogProps) {
  const element = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [query, setQuery] = useState(STARTING_QUERY);
  const [project, setProject] = useState(projectId ?? projects[0]?.id ?? '');
  const [check, setCheck] = useState<IssueQueryCheck | null>(null);
  const [vocabulary, setVocabulary] = useState<IssueQueryVocabulary>({ statuses: [], types: [], labels: [], people: [] });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const held = element.current;
    if (held !== null && !held.open) held.showModal();
    return () => held?.close();
  }, []);

  // What the query editor completes with: this workspace's statuses, types, labels and people.
  useEffect(() => {
    let current = true;
    void Promise.all([
      fetchIssueStatuses(workspaceId).catch(() => []),
      fetchIssueTypes(workspaceId).catch(() => []),
      fetchIssueLabels(workspaceId).catch(() => []),
      fetchAssignees(workspaceId).catch(() => []),
    ]).then(([statuses, types, labels, people]) => {
      if (!current) return;
      setVocabulary({
        statuses: statuses.map((one) => one.label),
        types: types.map((one) => one.name),
        labels,
        people: [...new Set(people.map((one) => one.name))],
      });
    });
    return () => { current = false; };
  }, [workspaceId]);

  // The query checked as it is typed: whether it reads, and how many issues it finds.
  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(() => {
      checkIssueQuery(workspaceId, query, project === '' ? undefined : project)
        .then((said) => { if (current) setCheck(said); })
        .catch(() => undefined);
    }, 300);
    return () => { current = false; window.clearTimeout(timer); };
  }, [workspaceId, query, project]);

  const missing = needed([[name.trim() === '', t('a name')], [check !== null && !check.valid, t('a query that reads')]]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (missing.length > 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      onMade(await createIssueBoard(workspaceId, name.trim(), query, project === '' ? undefined : project));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The board could not be saved.'));
      setSaving(false);
    }
  }

  return (
    <dialog ref={element} className={`${dialog.dialog} ${dialog.dialogWider}`} aria-label={t('New board')} data-testid="board-editor"
      onCancel={(event) => {
        // Escape closes the window; a list of suggestions open in the query takes it first.
        event.preventDefault();
        if (!saving) onClose();
      }}>
      <form className={dialog.body} onSubmit={(event) => void save(event)}>
        <header className={dialog.header}><h2 className={dialog.title}>{t('New board')}</h2></header>
        <div className={dialog.field}>
          <label className={dialog.label} htmlFor="board-name">{t('Name')}<Required /></label>
          <div className={dialog.inputWrapper}>
            <input id="board-name" className={dialog.input} value={name} placeholder={t('My work')} autoFocus onChange={(event) => setName(event.target.value)} />
          </div>
        </div>
        {projects.length > 1 && (
          <div className={dialog.field}>
            <label className={dialog.label} htmlFor="board-project">{t('Project')}</label>
            <Select id="board-project" className={styles.input} value={project} onChange={setProject} data-testid="board-project">
              {projects.map((one) => <option key={one.id} value={one.id}>{one.key} · {one.name}</option>)}
            </Select>
          </div>
        )}
        <div className={dialog.field}>
          <span className={styles.labelWithHint}>
            <span className={dialog.label}>{t('Query')}</span>
            <FieldHint label={t('Query')}>
              {t('Written the way Jira’s JQL is. Fields: status, type, sprint, labels, assignee, reporter, text, title, number, created, updated, commented. Operators: = != ~ in, not in, is EMPTY, < <= > >=. Optional leading WHERE; combine with AND, OR, NOT and brackets; ORDER BY sorts. Dates: 2026-12-01, -7d, startOfWeek(). Sprints: a name, activeSprints(), or sprint is EMPTY for the backlog. Examples: status in (Open, "In progress") AND assignee = currentUser() · labels = p1 ORDER BY updated DESC · text ~ login AND created >= -14d')}
            </FieldHint>
          </span>
          <IssueQueryEditor initial={STARTING_QUERY} vocabulary={vocabulary} onChange={setQuery}
            errorAt={check !== null && !check.valid ? { position: check.position ?? 0, message: check.message ?? '' } : null} />
          <p className={check !== null && !check.valid ? styles.checkBad : styles.checkGood} data-testid="board-query-check" role="status">
            {check === null ? ' ' : check.valid
              ? tf('Finds {count} issue(s).', { count: String(check.count ?? 0) })
              : tf('{message} - at character {position}.', { message: check.message ?? '', position: String(check.position ?? 0) })}
          </p>
        </div>
        {error !== null && <p className={dialog.error} role="alert">{error}</p>}
        <div className={dialog.actions}>
          <button type="button" className={dialog.ghost} onClick={onClose} disabled={saving}>{t('Cancel')}</button>
          <MissingFields missing={missing}>
            <button type="submit" className={dialog.filled} disabled={missing.length > 0 || saving} data-testid="board-save">{saving ? t('Saving…') : t('Save board')}</button>
          </MissingFields>
        </div>
      </form>
    </dialog>
  );
}
