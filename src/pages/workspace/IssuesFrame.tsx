import type { ReactNode } from 'react';

import type { IssueProject } from '../../api/projects';
import type { SessionUser } from '../../api/session';
import { AppShell } from '../../components/AppShell';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { shellUser } from '../../session/user';
import { IssuesNav, useArrivedWithinIssues } from './IssuesNav';
import navStyles from './IssuesNav.module.css';

export interface IssuesFrameProps {
  session: SessionUser;
  onSignOut: () => void;
  workspaceId: string;
  /** What the tracker's menu marks as open; see `IssuesNav`. */
  current: string;
  /** The projects where the page already holds them, so a change shows in the menu at once. */
  projects?: IssueProject[] | null;
  title?: string;
  children: ReactNode;
}

/** The shell, the workspace menu and the tracker's own menu around one of its pages. */
export function IssuesFrame({ session, onSignOut, workspaceId, current, projects, title, children }: IssuesFrameProps) {
  const arrivedWithin = useArrivedWithinIssues();
  return (
    <AppShell
      title={title}
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
      still={arrivedWithin}
      scrollContent
    >
      <div className={navStyles.layout}>
        <IssuesNav workspaceId={workspaceId} current={current} projects={projects} />
        {children}
      </div>
    </AppShell>
  );
}
