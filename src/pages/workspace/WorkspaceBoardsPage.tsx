import { useEffect, useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';

import { fetchIssueBoard } from '../../api/boards';
import { fetchIssueProjects, projectPath } from '../../api/projects';
import type { SessionUser } from '../../api/session';
import { Loader } from '../../components/Loader';
import { t } from '../../i18n';
import { IssuesFrame } from './IssuesFrame';

export interface WorkspaceBoardsPageProps {
  session: SessionUser;
  onSignOut: () => void;
}

/**
 * The old address of a board, `.../issues/boards?board=7`, which still works:
 * boards live inside projects now, so it goes on to the board in its project.
 * Without a board it opens the first project's boards.
 */
export function WorkspaceBoardsPage({ session, onSignOut }: WorkspaceBoardsPageProps) {
  const { workspaceId = '' } = useParams();
  const [params] = useSearchParams();
  const board = params.get('board');
  const [to, setTo] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    async function find() {
      if (board !== null) {
        const drawn = await fetchIssueBoard(board);
        const project = drawn.board.projectId;
        if (project !== null) return `${projectPath(workspaceId, project, 'board')}&board=${board}`;
      }
      const projects = await fetchIssueProjects(workspaceId, false);
      const first = projects[0];
      return first === undefined ? `/workspace/${workspaceId}/issues/projects` : projectPath(workspaceId, first.id, 'board');
    }
    find().then(
      (found) => {
        if (!current) return;
        // What else the old address said goes with it - the issue open beside the board (`issue`), a new
        // board (`new`) - so a link shared before boards moved into projects still opens what it showed.
        const carried = new URLSearchParams(params);
        carried.delete('board');
        const rest = carried.toString();
        setTo(rest === '' ? found : `${found}${found.includes('?') ? '&' : '?'}${rest}`);
      },
      (cause: unknown) => { if (current) setFailed(cause instanceof Error ? cause.message : t('The board could not be read.')); },
    );
    return () => { current = false; };
  }, [workspaceId, board, params]);

  if (to !== null) return <Navigate to={to} replace state={{ withinIssues: true }} />;
  return (
    <IssuesFrame session={session} onSignOut={onSignOut} workspaceId={workspaceId} current="">
      {failed === null ? <Loader /> : <p role="alert">{failed}</p>}
    </IssuesFrame>
  );
}
