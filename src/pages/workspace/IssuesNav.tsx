import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { fetchIssueBoards } from '../../api/boards';
import type { IssueBoard } from '../../api/boards';
import { fetchIssueProjects, projectPath } from '../../api/projects';
import type { IssueProject } from '../../api/projects';
import { t } from '../../i18n';
import { isModuleOff } from '../../navigation';
import { useModulesOff } from '../../session/modules';
import styles from './IssuesNav.module.css';
import { NewBoardDialog } from './NewBoardDialog';

/** What a move inside the tracker carries, so the page arriving draws without its entrance. */
export const WITHIN_ISSUES = { withinIssues: true };

/** Whether this page was reached from the tracker's own menu. */
export function useArrivedWithinIssues(): boolean {
  const state: unknown = useLocation().state;
  return typeof state === 'object' && state !== null && (state as { withinIssues?: boolean }).withinIssues === true;
}

/**
 * The projects last read, per workspace, so the menu is drawn whole the moment
 * a page opens rather than growing a line after the read - which moved
 * + New project down under the pointer.
 */
const remembered = new Map<string, IssueProject[]>();
const rememberedBoardsMap = new Map<string, IssueBoard[]>();

/** Keeps what a page read, for the next page's menu. */
export function rememberProjects(workspaceId: string, projects: IssueProject[]): void {
  remembered.set(workspaceId, projects);
}

/** What the menu last knew for this workspace, or null before the first read. */
export function rememberedProjects(workspaceId: string): IssueProject[] | null {
  return remembered.get(workspaceId) ?? null;
}

function rememberedBoards(workspaceId: string): IssueBoard[] | null {
  return rememberedBoardsMap.get(workspaceId) ?? null;
}

export interface IssuesNavProps {
  workspaceId: string;
  /** Which view is open: every issue, the projects page, or a project by its id. */
  current: 'issues' | 'projects' | string;
  /** The projects where the page already holds them, so a save shows here at once; read here otherwise. */
  projects?: IssueProject[] | null;
}

/**
 * The menu to the left of the tracker: All issues - every issue of the
 * workspace, across projects - then PROJECTS (with + New project), then BOARDS
 * linking directly to each board inside its project (#666).
 */
/** Said on the window when a board is made, imported, changed or removed, so the menu reads its boards again. */
export const BOARDS_CHANGED = 'orknux:boards-changed';

export function IssuesNav({ workspaceId, current, projects }: IssuesNavProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [making, setMaking] = useState(false);
  const modulesOff = useModulesOff();
  const boardsOff = modulesOff !== null && isModuleOff('workspace.boards', modulesOff);
  const [read, setRead] = useState<IssueProject[] | null>(() => rememberedProjects(workspaceId));
  const [boards, setBoards] = useState<IssueBoard[] | null>(() => rememberedBoards(workspaceId));
  useEffect(() => {
    if (projects !== undefined) {
      if (projects !== null) rememberProjects(workspaceId, projects);
      return;
    }
    void fetchIssueProjects(workspaceId, false).then((held) => { rememberProjects(workspaceId, held); setRead(held); }, () => setRead([]));
  }, [workspaceId, projects]);
  useEffect(() => {
    if (boardsOff) return undefined;
    const read = () => void fetchIssueBoards(workspaceId).then((held) => { rememberedBoardsMap.set(workspaceId, held); setBoards(held); }, () => setBoards([]));
    read();
    // A board made, imported, renamed or removed on the page is listed here at once, not on the next visit (alice, rc.19).
    window.addEventListener(BOARDS_CHANGED, read);
    return () => window.removeEventListener(BOARDS_CHANGED, read);
  }, [workspaceId, boardsOff]);
  const shown = (projects ?? read ?? rememberedProjects(workspaceId) ?? []).filter((one) => !one.archived);
  const shownBoards = boards ?? rememberedBoards(workspaceId) ?? [];
  const params = new URLSearchParams(location.search);
  const activeBoard = location.pathname.endsWith('/issues/boards') || params.get('tab') === 'board' ? params.get('board') : null;
  const base = `/workspace/${workspaceId}/issues`;

  return (
    <nav className={styles.nav} aria-label={t('Issues')} data-testid="issues-nav">
      <Link to={base} state={WITHIN_ISSUES} className={current === 'issues' ? styles.itemActive : styles.item}
        aria-current={current === 'issues' ? 'page' : undefined} data-testid="issues-nav-issues">
        {t('All issues')}
      </Link>
      <Link to={`${base}/projects`} state={WITHIN_ISSUES} className={styles.heading} data-testid="issues-nav-projects">{t('Projects')}</Link>
      {shown.map((project) => (
        <Link key={project.id} to={projectPath(workspaceId, project.id)} state={WITHIN_ISSUES} title={project.name}
          className={current === project.id && activeBoard === null ? styles.itemActive : styles.item}
          aria-current={current === project.id && activeBoard === null ? 'page' : undefined} data-issues-nav-project={project.id}>
          <span className={styles.projectKey}>{project.key}</span>
          {project.name}
        </Link>
      ))}
      <Link to={`${base}/projects/new`} state={WITHIN_ISSUES} className={styles.add} data-testid="project-new">{t('+ New project')}</Link>
      {!boardsOff && (
        <>
          <span className={styles.heading} data-testid="issues-nav-boards">{t('Boards')}</span>
          {shownBoards.map((board) => {
            // The board alone: a project's Issues, Automation and Settings are the project's, opened from it (alice #913).
            const to = `${base}/boards?board=${encodeURIComponent(board.id)}`;
            const isCurrent = activeBoard === board.id;
            return (
              <Link key={board.id} to={to} state={WITHIN_ISSUES} title={board.project !== null ? `${board.project.key} · ${board.name}` : board.name}
                className={isCurrent ? styles.itemActive : styles.item}
                aria-current={isCurrent ? 'page' : undefined} data-issues-nav-board={board.id}>
                {board.name}
              </Link>
            );
          })}
          {/* The way to a first board, now that a project has no Board tab to make one from (alice #974). */}
          <button type="button" className={styles.add} onClick={() => setMaking(true)} data-testid="issues-nav-board-new">{t('+ New board')}</button>
        </>
      )}
      {making && (
        <NewBoardDialog workspaceId={workspaceId} projects={shown}
          projectId={shown.find((one) => one.id === current)?.id ?? shownBoards.find((one) => one.id === activeBoard)?.projectId ?? null}
          onClose={() => setMaking(false)}
          onMade={(made) => {
            setMaking(false);
            window.dispatchEvent(new Event(BOARDS_CHANGED));
            navigate(`${base}/boards?board=${encodeURIComponent(made.id)}`, { state: WITHIN_ISSUES });
          }} />
      )}
    </nav>
  );
}
