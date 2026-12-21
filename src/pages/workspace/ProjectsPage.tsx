import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';

import { fetchIssueProjects, projectPath, rememberProject } from '../../api/projects';
import type { IssueProject } from '../../api/projects';
import type { SessionUser } from '../../api/session';
import { BackLink } from '../../components/BackLink';
import { Loader } from '../../components/Loader';
import { t, tf } from '../../i18n';
import { IssuesFrame } from './IssuesFrame';
import { rememberProjects, WITHIN_ISSUES } from './IssuesNav';
import { ProjectForm } from './ProjectForm';
import { projectIcon } from './projectIcons';
import styles from './ProjectPage.module.css';
import listStyles from './ProjectsPage.module.css';

export interface ProjectsPageProps {
  session: SessionUser;
  onSignOut: () => void;
}

/**
 * Issues -> Projects: every project of the workspace, archived ones apart, and
 * `/new` - the form that makes one. A project is renamed and archived on its own
 * page, under Settings; one that holds issues is archived rather than deleted.
 */
export function ProjectsPage({ session, onSignOut }: ProjectsPageProps) {
  const { workspaceId = '' } = useParams();
  const creating = useLocation().pathname.endsWith('/projects/new');
  const navigate = useNavigate();
  const [projects, setProjects] = useState<IssueProject[] | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const open = (projects ?? []).filter((one) => !one.archived);
  const archived = (projects ?? []).filter((one) => one.archived);

  return (
    <IssuesFrame session={session} onSignOut={onSignOut} workspaceId={workspaceId} current="projects"
      projects={projects === null ? undefined : open}>
      <section className={styles.card} data-testid="projects-page">
        <header className={styles.header}>
          <p className={styles.crumbs}>
            <BackLink to={`/workspace/${workspaceId}/issues`} label={t('Issues')} />
            <Link className={styles.crumb} to={`/workspace/${workspaceId}/issues`}>{t('Issues')}</Link>
            <span>/</span>
            <span>{t('Projects')}</span>
          </p>
          <h1 className={styles.title} data-testid="projects-title">{creating ? t('New project') : t('Projects')}</h1>
        </header>

        {error !== null && <p className={styles.error} role="alert">{error}</p>}

        {creating ? (
          <ProjectForm workspaceId={workspaceId} project={null}
            onCancel={() => navigate(`/workspace/${workspaceId}/issues/projects`, { state: WITHIN_ISSUES })}
            onSaved={(made) => {
              rememberProject(workspaceId, made.id);
              navigate(projectPath(workspaceId, made.id), { state: WITHIN_ISSUES });
            }} />
        ) : projects === null ? (
          error === null && <Loader />
        ) : (
          <>
            <ul className={listStyles.list} data-testid="projects-list">
              {open.map((one) => <ProjectRow key={one.id} workspaceId={workspaceId} project={one} />)}
            </ul>
            <div>
              <Link className={listStyles.add} to={`/workspace/${workspaceId}/issues/projects/new`} state={WITHIN_ISSUES} data-testid="projects-new">
                {t('+ New project')}
              </Link>
            </div>
            {archived.length > 0 && (
              <>
                <h2 className={listStyles.heading}>{t('Archived')}</h2>
                <ul className={listStyles.list} data-testid="projects-archived">
                  {archived.map((one) => <ProjectRow key={one.id} workspaceId={workspaceId} project={one} />)}
                </ul>
              </>
            )}
          </>
        )}
      </section>
    </IssuesFrame>
  );
}

function ProjectRow({ workspaceId, project }: { workspaceId: string; project: IssueProject }) {
  return (
    <li>
      <Link className={listStyles.row} to={projectPath(workspaceId, project.id)} state={WITHIN_ISSUES} data-project-row={project.key}>
        <span className={listStyles.badge} style={project.color === null ? undefined : { background: project.color }} aria-hidden="true">
          <img src={projectIcon(project.icon)} alt="" width={14} height={14} />
        </span>
        <span className={listStyles.key}>{project.key}</span>
        <span className={listStyles.name}>{project.name}</span>
        <span className={listStyles.counts}>
          {tf('{issues} issue(s), {boards} board(s)', { issues: String(project.issues), boards: String(project.boards) })}
        </span>
      </Link>
    </li>
  );
}
