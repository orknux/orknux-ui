import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { fetchIssues, updateIssue } from '../../api/issues';
import type { Issue, IssueListQuery } from '../../api/issues';
import type { IssueProject } from '../../api/projects';
import { fetchIssueSprints, startIssueSprint } from '../../api/sprints';
import type { IssueSprint, IssueSprintState } from '../../api/sprints';
import chevronDownIcon from '../../assets/chevron-down.svg';
import pencilIcon from '../../assets/pencil.svg';
import { Loader } from '../../components/Loader';
import { t, tf } from '../../i18n';
import { currentLanguage } from '../../session/language';
import { CloseSprintDialog, SprintDialog } from './SprintDialogs';
import styles from './ProjectSprints.module.css';

/** The backlog's key among the sections: no sprint has it for an id. */
const BACKLOG = 'backlog';

/** How many issues a section shows before "Show more". */
const PAGE = 50;

/** What a dragged issue is carried as, so nothing else dropped here is taken for one. */
const DRAGGED = 'application/x-orknux-issue';

const FOLDED = 'orknux.sprints.folded.';

export interface ProjectSprintsProps {
  workspaceId: string;
  project: IssueProject;
  /** The list's filters and order; the sprint and the page are each section's own. */
  query: IssueListQuery;
  /** Bumped to read everything again without showing it as loading. */
  asked: number;
  /** Draws one issue as the list does. */
  row: (issue: Issue) => ReactNode;
  /** Whether the "New sprint" dialog is open: its button is in the page's header. */
  creating: boolean;
  onCreatingDone: () => void;
  /** Told after something changed that the project itself shows: its counts, where new issues go. */
  onChanged?: () => void;
}

/**
 * A project's issues, listed under their sprint (#100): the active sprints, then the planned ones, then
 * the backlog - every issue in no sprint - with the closed ones a click away. An issue is dragged from one
 * to another, or moved by the Sprint field on its own page.
 */
export function ProjectSprints({ workspaceId, project, query, asked, row, creating, onCreatingDone, onChanged }: ProjectSprintsProps) {
  const [sprints, setSprints] = useState<IssueSprint[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [showClosed, setShowClosed] = useState(false);
  const [editing, setEditing] = useState<IssueSprint | null>(null);
  const [closing, setClosing] = useState<IssueSprint | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => readFolded(project.id));
  const tick = asked + version;

  useEffect(() => {
    let current = true;
    fetchIssueSprints(project.id)
      .then((held) => { if (current) { setSprints(held); setError(null); } })
      .catch((cause: unknown) => { if (current) setError(cause instanceof Error ? cause.message : t('Could not load the sprints.')); });
    return () => { current = false; };
  }, [project.id, tick]);

  const changed = useCallback(() => {
    setVersion((now) => now + 1);
    onChanged?.();
  }, [onChanged]);

  function fold(key: string) {
    setFolded((now) => {
      const next = new Set(now);
      if (!next.delete(key)) next.add(key);
      try {
        window.localStorage.setItem(FOLDED + project.id, JSON.stringify([...next]));
      } catch {
        // A browser that refuses storage still folds; it only forgets.
      }
      return next;
    });
  }

  async function start(sprint: IssueSprint) {
    setError(null);
    try {
      await startIssueSprint(sprint.id);
      changed();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The sprint could not be started.'));
    }
  }

  async function drop(issueId: string, sprintId: string) {
    setError(null);
    try {
      await updateIssue(issueId, { sprintId });
      changed();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The issue could not be moved.'));
    }
  }

  if (sprints === null) return error === null ? <p className={styles.notice}><Loader /></p> : <p className={styles.error} role="alert">{error}</p>;

  const open = sprints.filter((one) => one.state !== 'CLOSED');
  const closed = sprints.filter((one) => one.state === 'CLOSED');
  const section = (sprint: IssueSprint | null) => {
    const key = sprint?.id ?? BACKLOG;
    // A closed sprint opens folded: it is there to be looked something up in.
    const isFolded = folded.has(key) !== (sprint?.state === 'CLOSED');
    return (
      <SprintSection
        key={key}
        workspaceId={workspaceId}
        project={project}
        sprint={sprint}
        query={query}
        tick={tick}
        folded={isFolded}
        onFold={() => fold(key)}
        row={row}
        onDrop={(issueId) => void drop(issueId, sprint?.id ?? '')}
        onStart={() => sprint !== null && void start(sprint)}
        onClose={() => setClosing(sprint)}
        onEdit={() => setEditing(sprint)}
      />
    );
  };

  return (
    <div className={styles.sprints} data-testid="project-sprints">
      {error !== null && <p className={styles.error} role="alert">{error}</p>}
      {open.map(section)}
      {section(null)}
      {closed.length > 0 && (
        <button type="button" className={styles.showClosed} onClick={() => setShowClosed((now) => !now)} aria-expanded={showClosed} data-testid="sprints-show-closed">
          {showClosed ? t('Hide closed sprints') : tf('Show closed sprints ({count})', { count: closed.length })}
        </button>
      )}
      {showClosed && closed.map(section)}

      {(creating || editing !== null) && (
        <SprintDialog
          projectId={project.id}
          sprint={editing}
          onDone={() => { setEditing(null); onCreatingDone(); changed(); }}
          onClose={() => { setEditing(null); onCreatingDone(); }}
        />
      )}
      {closing !== null && (
        <CloseSprintDialog
          sprint={closing}
          others={open.filter((one) => one.id !== closing.id)}
          onDone={() => { setClosing(null); changed(); }}
          onClose={() => setClosing(null)}
        />
      )}
    </div>
  );
}

interface SprintSectionProps {
  workspaceId: string;
  project: IssueProject;
  /** The sprint, or null for the backlog. */
  sprint: IssueSprint | null;
  query: IssueListQuery;
  tick: number;
  folded: boolean;
  onFold: () => void;
  row: (issue: Issue) => ReactNode;
  onDrop: (issueId: string) => void;
  onStart: () => void;
  onClose: () => void;
  onEdit: () => void;
}

function SprintSection({ workspaceId, project, sprint, query, tick, folded, onFold, row, onDrop, onStart, onClose, onEdit }: SprintSectionProps) {
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  /** Entering a child leaves its parent, so the two are counted rather than believed. */
  const inside = useRef(0);
  const name = sprint?.name ?? t('Backlog');
  const sprintId = sprint?.id ?? '';
  const asking = JSON.stringify(query);

  // Another filter starts from the first page again.
  useEffect(() => { setPages(1); }, [asking]);

  useEffect(() => {
    // A folded sprint says its counts from the sprint itself; the backlog has only this to count by.
    if (folded && sprintId !== '') return;
    let current = true;
    const wanted = JSON.parse(asking) as IssueListQuery;
    Promise.all(
      Array.from({ length: folded ? 1 : pages }, (_, page) =>
        fetchIssues(workspaceId, { ...wanted, projectIds: [project.id], sprintId, page, size: PAGE })),
    )
      .then((found) => {
        if (!current) return;
        setIssues(found.flatMap((one) => one.content));
        setTotal(found[0].totalElements);
        setError(null);
      })
      .catch((cause: unknown) => { if (current) setError(cause instanceof Error ? cause.message : t('Could not load the issues.')); });
    return () => { current = false; };
  }, [workspaceId, project.id, sprintId, asking, pages, tick, folded]);

  const takes = sprint?.state !== 'CLOSED';
  const carried = (event: DragEvent) => takes && event.dataTransfer.types.includes(DRAGGED);

  return (
    <section
      className={over ? `${styles.section} ${styles.sectionOver}` : styles.section}
      aria-label={name}
      data-sprint={sprint?.id ?? BACKLOG}
      data-sprint-state={sprint?.state}
      onDragEnter={(event) => {
        if (!carried(event)) return;
        event.preventDefault();
        inside.current += 1;
        setOver(true);
      }}
      onDragOver={(event) => {
        if (!carried(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
      }}
      onDragLeave={(event) => {
        if (!carried(event)) return;
        inside.current = Math.max(0, inside.current - 1);
        if (inside.current === 0) setOver(false);
      }}
      onDrop={(event) => {
        inside.current = 0;
        setOver(false);
        if (!carried(event)) return;
        event.preventDefault();
        const id = event.dataTransfer.getData(DRAGGED);
        if (id !== '' && !(issues ?? []).some((one) => one.id === id)) onDrop(id);
      }}
    >
      <header className={styles.head}>
        <button type="button" className={styles.fold} onClick={onFold} aria-expanded={!folded} data-testid="sprint-fold">
          <img src={chevronDownIcon} alt="" width={16} height={16} className={folded ? styles.chevronFolded : undefined} />
          <span className={styles.name}>{name}</span>
        </button>
        {sprint !== null && <span className={sprint.state === 'ACTIVE' ? styles.stateActive : styles.state}>{stateLabel(sprint.state)}</span>}
        {sprint !== null && datesOf(sprint) !== null && <span className={styles.muted}>{datesOf(sprint)}</span>}
        <span className={styles.gap} />
        {sprint === null ? (
          <span className={styles.muted} data-testid="sprint-count">{issues === null ? '' : tf('Issues: {count}', { count: total })}</span>
        ) : (
          <>
            {sprint.state !== 'PLANNED' && sprint.issues > 0 && (
              <span className={styles.bar} aria-hidden="true"><i style={{ width: `${(100 * sprint.closedIssues) / sprint.issues}%` }} /></span>
            )}
            <span className={styles.muted} data-testid="sprint-count">
              {sprint.state === 'PLANNED'
                ? tf('Issues: {count}', { count: sprint.issues })
                : tf('{done} of {count} closed', { done: sprint.closedIssues, count: sprint.issues })}
            </span>
            <button type="button" className={styles.edit} onClick={onEdit} title={t('Edit sprint')} aria-label={tf('Edit sprint {name}', { name })} data-testid="sprint-edit">
              <img src={pencilIcon} alt="" width={14} height={14} />
            </button>
            {sprint.state === 'ACTIVE' ? (
              <button type="button" className={styles.action} onClick={onClose} data-testid="sprint-close">{t('Close sprint')}</button>
            ) : (
              <button type="button" className={styles.action} onClick={onStart} data-testid="sprint-start">
                {sprint.state === 'PLANNED' ? t('Start sprint') : t('Reopen')}
              </button>
            )}
          </>
        )}
      </header>

      {!folded && (
        <div className={styles.rows}>
          {sprint?.goal != null && <p className={styles.goal}>{sprint.goal}</p>}
          {error !== null && <p className={styles.error} role="alert">{error}</p>}
          {issues === null && error === null && <p className={styles.notice}><Loader /></p>}
          {issues?.length === 0 && (
            <p className={styles.empty}>
              {sprint !== null && sprint.issues > 0
                ? t('Nothing here matches the filters.')
                : sprint === null
                  ? t('Nothing in the Backlog.')
                  : t('No issues yet. Drag one here.')}
            </p>
          )}
          {issues?.map((issue) => (
            <div
              key={issue.id}
              className={styles.draggable}
              draggable={!project.archived}
              data-sprint-issue={issue.number}
              onDragStart={(event) => {
                event.dataTransfer.setData(DRAGGED, issue.id);
                event.dataTransfer.effectAllowed = 'move';
              }}
            >
              {row(issue)}
            </div>
          ))}
          {issues !== null && total > issues.length && (
            <button type="button" className={styles.add} onClick={() => setPages((now) => now + 1)}>
              {tf('Show more ({count} left)', { count: total - issues.length })}
            </button>
          )}
          {takes && !project.archived && (
            <Link className={styles.add} to={`/workspace/${workspaceId}/issues/new?project=${project.id}&sprint=${sprint?.id ?? BACKLOG}`} data-testid="sprint-add-issue">
              {t('+ Add issue')}
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

function stateLabel(state: IssueSprintState): string {
  switch (state) {
    case 'ACTIVE': return t('Active', 'sprint');
    case 'PLANNED': return t('Planned', 'sprint');
    default: return t('Closed', 'sprint');
  }
}

/** "22 Dec – 2 Jan", "from 5 Jan", "until 2 Jan", or null where no date was given. */
function datesOf(sprint: IssueSprint): string | null {
  const say = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString(currentLanguage() === 'pl' ? 'pl' : 'en-GB', { day: 'numeric', month: 'short' });
  if (sprint.startsOn !== null && sprint.endsOn !== null) return `${say(sprint.startsOn)} – ${say(sprint.endsOn)}`;
  if (sprint.startsOn !== null) return tf('from {date}', { date: say(sprint.startsOn) });
  if (sprint.endsOn !== null) return tf('until {date}', { date: say(sprint.endsOn) });
  return null;
}

function readFolded(projectId: string): ReadonlySet<string> {
  try {
    const held: unknown = JSON.parse(window.localStorage.getItem(FOLDED + projectId) ?? '[]');
    return new Set(Array.isArray(held) ? held.filter((one): one is string => typeof one === 'string') : []);
  } catch {
    return new Set();
  }
}
