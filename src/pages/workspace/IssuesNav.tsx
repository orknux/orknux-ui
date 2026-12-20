import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { fetchIssueProjects, projectPath } from '../../api/projects';
import type { IssueProject } from '../../api/projects';
import { t } from '../../i18n';
import styles from './IssuesNav.module.css';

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

/** Keeps what a page read, for the next page's menu. */
export function rememberProjects(workspaceId: string, projects: IssueProject[]): void {
  remembered.set(workspaceId, projects);
}

/** What the menu last knew for this workspace, or null before the first read. */
export function rememberedProjects(workspaceId: string): IssueProject[] | null {
  return remembered.get(workspaceId) ?? null;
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
 * workspace, across projects - then PROJECTS, a flat list of them by key and
 * name, and + New project at its end. A project opens on its own page, whose
 * tabs hold its issues, its boards, its automation and its settings; there is
 * no menu of boards, since a board lives inside a project.
 */
export function IssuesNav({ workspaceId, current, projects }: IssuesNavProps) {
  const [read, setRead] = useState<IssueProject[] | null>(() => rememberedProjects(workspaceId));
  useEffect(() => {
    if (projects !== undefined) {
      if (projects !== null) rememberProjects(workspaceId, projects);
      return;
    }
    void fetchIssueProjects(workspaceId, false).then((held) => { rememberProjects(workspaceId, held); setRead(held); }, () => setRead([]));
  }, [workspaceId, projects]);
  const shown = (projects ?? read ?? rememberedProjects(workspaceId) ?? []).filter((one) => !one.archived);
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
          className={current === project.id ? styles.itemActive : styles.item}
          aria-current={current === project.id ? 'page' : undefined} data-issues-nav-project={project.id}>
          <span className={styles.projectKey}>{project.key}</span>
          {project.name}
        </Link>
      ))}
      <Link to={`${base}/projects/new`} state={WITHIN_ISSUES} className={styles.add} data-testid="project-new">{t('+ New project')}</Link>
    </nav>
  );
}
