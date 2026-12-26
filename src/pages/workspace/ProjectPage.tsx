import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { fetchIssueProjects, projectPath } from '../../api/projects';
import type { IssueProject, ProjectTab } from '../../api/projects';
import type { SessionUser } from '../../api/session';
import { BackLink } from '../../components/BackLink';
import { Loader } from '../../components/Loader';
import plusIcon from '../../assets/plus.svg';
import { t } from '../../i18n';
import { IssuesFrame } from './IssuesFrame';
import { IssuesList } from './WorkspaceIssuesPage';
import { ProjectAutomation } from './ProjectAutomation';
import { ProjectForm } from './ProjectForm';
import { rememberProjects } from './IssuesNav';
import { projectIcon } from './projectIcons';
import styles from './ProjectPage.module.css';

export interface ProjectPageProps {
  session: SessionUser;
  onSignOut: () => void;
}

const TABS: { tab: ProjectTab; label: () => string }[] = [
  { tab: 'issues', label: () => t('Issues') },
  { tab: 'automation', label: () => t('Automation') },
  { tab: 'settings', label: () => t('Settings') },
];

/**
 * A project's page: its key and name, and three tabs - Issues (that project's
 * issues), Automation and Settings.
 */
export function ProjectPage({ session, onSignOut }: ProjectPageProps) {
  const { workspaceId = '', projectId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<IssueProject[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creatingSprint, setCreatingSprint] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);

  useEffect(() => {
    const el = headerRef.current;
    if (el === null) return;
    const measure = () => setHeaderHeight(Math.ceil(el.getBoundingClientRect().height));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [projects, projectId]);

  const reload = useCallback(async () => {
    try {
      const held = await fetchIssueProjects(workspaceId, true);
      setProjects(held);
      rememberProjects(workspaceId, held.filter((one) => !one.archived));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not read the projects.'));
    }
  }, [workspaceId]);
  useEffect(() => { void reload(); }, [reload]);

  const project = projects?.find((one) => one.id === projectId) ?? null;
  const tabs = TABS;
  const asked = params.get('tab');
  const tab: ProjectTab = tabs.find((one) => one.tab === asked)?.tab ?? 'issues';

  function openTab(next: ProjectTab) {
    // Another tab starts clean: the filters and the open board belong to the one left.
    setParams(next === 'issues' ? {} : { tab: next }, { replace: false });
  }

  return (
    <IssuesFrame session={session} onSignOut={onSignOut} workspaceId={workspaceId} current={projectId}
      projects={projects === null ? undefined : projects.filter((one) => !one.archived)}
      title={project === null ? undefined : `${project.key} · ${project.name}`}>
      <section
        className={styles.card}
        data-testid="project-page"
        style={headerHeight > 0 ? ({ '--project-header-height': `${headerHeight}px` } as CSSProperties) : undefined}
      >
        {error !== null && <p className={styles.error} role="alert">{error}</p>}
        {projects === null && error === null && <Loader />}
        {projects !== null && project === null && (
          <p className={styles.empty} role="alert">{t('That project does not exist, or you do not have access to it.')}</p>
        )}
        {project !== null && (
          <>
            <header ref={headerRef} className={styles.header} data-testid="project-header">
              <p className={styles.crumbs}>
                <BackLink to={`/workspace/${workspaceId}/issues/projects`} label={t('Projects')} />
                <Link className={styles.crumb} to={`/workspace/${workspaceId}/issues`}>{t('Issues')}</Link>
                <span>/</span>
                <Link className={styles.crumb} to={`/workspace/${workspaceId}/issues/projects`}>{t('Projects')}</Link>
              </p>
              <div className={styles.titleRow}>
                <h1 className={styles.title} data-testid="project-title">
                  <span className={styles.badge} style={project.color === null ? undefined : { background: project.color }} aria-hidden="true">
                    <img src={projectIcon(project.icon)} alt="" width={14} height={14} />
                  </span>
                  <span className={styles.key} data-testid="project-title-key">{project.key}</span>
                  <span>·</span>
                  <span>{project.name}</span>
                  {project.archived && <span className={styles.archivedTag}>{t('Archived')}</span>}
                </h1>
                {tab === 'issues' && (
                  <div className={styles.titleActions}>
                  {!project.archived && (
                    <button type="button" className={styles.createSprint} onClick={() => setCreatingSprint(true)} data-testid="sprint-new">
                      {t('New sprint')}
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.create}
                    onClick={() => navigate(`/workspace/${workspaceId}/issues/new?project=${project.id}`)}
                    data-testid="issue-new"
                  >
                    <img src={plusIcon} alt="" width={14} height={14} />
                    {t('New Issue')}
                  </button>
                  </div>
                )}
              </div>
              <div className={styles.tabs} role="tablist" aria-label={project.name}>
                {tabs.map((one) => (
                  <button key={one.tab} type="button" role="tab" aria-selected={tab === one.tab}
                    className={tab === one.tab ? styles.tabOn : styles.tab} data-project-tab={one.tab}
                    onClick={() => openTab(one.tab)}>{one.label()}</button>
                ))}
              </div>
            </header>

            {tab === 'issues' && (
              <IssuesList workspaceId={workspaceId} project={project} creatingSprint={creatingSprint}
                onCreatingSprintDone={() => setCreatingSprint(false)} onProjectChanged={() => void reload()} />
            )}
            {tab === 'automation' && <ProjectAutomation workspaceId={workspaceId} project={project} />}
            {tab === 'settings' && (
              <ProjectForm workspaceId={workspaceId} project={project}
                onSaved={() => void reload()}
                onDeleted={() => navigate(`/workspace/${workspaceId}/issues/projects`, { state: { withinIssues: true } })} />
            )}
          </>
        )}
      </section>
    </IssuesFrame>
  );
}

/** The path of this page, re-exported so the pages that link here need not know its shape. */
export { projectPath };
