import { useEffect, useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';

import { fetchIssueBoard, fetchIssueBoards } from '../../api/boards';
import { fetchIssueProjects } from '../../api/projects';
import type { IssueProject } from '../../api/projects';
import type { SessionUser } from '../../api/session';
import { Loader } from '../../components/Loader';
import { t } from '../../i18n';
import { IssuesFrame } from './IssuesFrame';
import { ProjectBoard } from './ProjectBoard';
import styles from './WorkspaceBoardsPage.module.css';

export interface WorkspaceBoardsPageProps {
  session: SessionUser;
  onSignOut: () => void;
}

/**
 * A board on its own, `.../issues/boards?board=7`: the board, and nothing of its project's page around it.
 *
 * Boards live in projects, and for a while this address went on to the project's Board tab - the project's
 * heading and its Issues, Automation and Settings tabs drawn over the board. A board picked from the menu is a
 * board, not a project (alice #913): those belong to the project, opened from the project. What else the address
 * says - the issue open beside the board (`issue`) - stays with it. Without a board it opens the first there is.
 */
export function WorkspaceBoardsPage({ session, onSignOut }: WorkspaceBoardsPageProps) {
  const { workspaceId = '' } = useParams();
  const [params] = useSearchParams();
  const board = params.get('board');
  const making = params.get('new') === '1';
  const [held, setHeld] = useState<{ board: string; project: IssueProject; projects: IssueProject[] } | null>(null);
  const [first, setFirst] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setFailed(null);
    async function find() {
      if (board === null && making) {
        // A new board from the menu: drawn on the first project's boards, its editor open.
        const projects = (await fetchIssueProjects(workspaceId, false)).filter((one) => !one.archived);
        if (!current) return;
        if (projects.length === 0) setFirst('');
        else setHeld({ board: '', project: projects[0], projects });
        return;
      }
      if (board === null) {
        const boards = await fetchIssueBoards(workspaceId);
        if (current) setFirst(boards[0]?.id ?? '');
        return;
      }
      const [drawn, projects] = await Promise.all([fetchIssueBoard(board), fetchIssueProjects(workspaceId, true)]);
      const project = projects.find((one) => one.id === drawn.board.projectId) ?? projects[0];
      if (!current) return;
      if (project === undefined) setFailed(t('The board could not be read.'));
      else setHeld({ board, project, projects: projects.filter((one) => !one.archived) });
    }
    find().catch((cause: unknown) => { if (current) setFailed(cause instanceof Error ? cause.message : t('The board could not be read.')); });
    return () => { current = false; };
  }, [workspaceId, board, making]);

  if (board === null && !making && first !== null) {
    const to = first === '' ? `/workspace/${workspaceId}/issues/projects` : `/workspace/${workspaceId}/issues/boards?board=${encodeURIComponent(first)}`;
    return <Navigate to={to} replace state={{ withinIssues: true }} />;
  }
  return (
    <IssuesFrame session={session} onSignOut={onSignOut} workspaceId={workspaceId} current="" title={t('Boards')}>
      {failed !== null ? (
        <p role="alert">{failed}</p>
      ) : held === null ? (
        <Loader />
      ) : (
        // Keyed by project, so moving to a board of another project starts that board afresh.
        <section className={styles.board} data-testid="board-alone">
          <ProjectBoard key={held.project.id} session={session} workspaceId={workspaceId} project={held.project} projects={held.projects} standalone />
        </section>
      )}
    </IssuesFrame>
  );
}
