import { graphql } from './client';

/**
 * A project as an issue or a board carries it: enough to draw `ORK #28` and
 * the project's chip, and nothing more.
 */
export interface IssueProjectRef {
  id: string;
  key: string;
  name: string;
  /** A CSS colour, or null for the interface's own. */
  color: string | null;
  /** The name of an icon (see `projectIcons.ts`), or null. */
  icon: string | null;
  archived: boolean;
}

/**
 * What a workspace's issues and boards belong to, as a Jira project wraps a set
 * of issues. Issue numbers stay per workspace; the key is drawn beside one.
 */
export interface IssueProject extends IssueProjectRef {
  workspaceId: string;
  description: string | null;
  issues: number;
  boards: number;
  /** The sprint a new issue lands in when nobody names one, or null for the backlog. */
  newIssuesSprintId: string | null;
  createdBy: string;
  createdAt: string;
}

/** What is sent to make or change one. Empty clears description, colour and icon; absent leaves them alone. */
export interface IssueProjectInput {
  name?: string;
  key?: string;
  description?: string;
  color?: string;
  icon?: string;
  /** Empty is the backlog; absent leaves it alone. */
  newIssuesSprintId?: string;
}

/** The fields of a project as a list, a page and a form read it. */
export const PROJECT_REF_FIELDS = 'id key name color icon archived';
const PROJECT = `${PROJECT_REF_FIELDS} workspaceId description issues boards newIssuesSprintId createdBy createdAt`;

/** The workspace's projects by name, archived ones too unless asked not to. */
export async function fetchIssueProjects(workspaceId: string, includeArchived = true): Promise<IssueProject[]> {
  return (await graphql<{ issueProjects: IssueProject[] }>(
    `query ($w: ID!, $a: Boolean) { issueProjects(workspaceId: $w, includeArchived: $a) { ${PROJECT} } }`,
    { w: workspaceId, a: includeArchived },
  )).issueProjects;
}

export async function fetchIssueProject(id: string): Promise<IssueProject | null> {
  return (await graphql<{ issueProject: IssueProject | null }>(
    `query ($id: ID!) { issueProject(id: $id) { ${PROJECT} } }`,
    { id },
  )).issueProject;
}

export async function createIssueProject(workspaceId: string, input: IssueProjectInput): Promise<IssueProject> {
  return (await graphql<{ createIssueProject: IssueProject }>(
    `mutation ($w: ID!, $input: IssueProjectInput!) { createIssueProject(workspaceId: $w, input: $input) { ${PROJECT} } }`,
    { w: workspaceId, input },
  )).createIssueProject;
}

export async function updateIssueProject(id: string, input: IssueProjectInput): Promise<IssueProject> {
  return (await graphql<{ updateIssueProject: IssueProject }>(
    `mutation ($id: ID!, $input: IssueProjectInput!) { updateIssueProject(id: $id, input: $input) { ${PROJECT} } }`,
    { id, input },
  )).updateIssueProject;
}

export async function archiveIssueProject(id: string, archived: boolean): Promise<IssueProject> {
  return (await graphql<{ archiveIssueProject: IssueProject }>(
    `mutation ($id: ID!, $archived: Boolean!) { archiveIssueProject(id: $id, archived: $archived) { ${PROJECT} } }`,
    { id, archived },
  )).archiveIssueProject;
}

export async function deleteIssueProject(id: string): Promise<boolean> {
  return (await graphql<{ deleteIssueProject: boolean }>('mutation ($id: ID!) { deleteIssueProject(id: $id) }', { id })).deleteIssueProject;
}

/**
 * The project somebody filed into last, per workspace, remembered in this
 * browser: a new issue opens on it, which is what "defaulting to the last used"
 * is for a person who files three in a row.
 */
const LAST_KEY = 'orknux.lastProject.';

export function lastProjectOf(workspaceId: string): string | null {
  try {
    return window.localStorage.getItem(LAST_KEY + workspaceId);
  } catch {
    return null;
  }
}

export function rememberProject(workspaceId: string, projectId: string): void {
  try {
    window.localStorage.setItem(LAST_KEY + workspaceId, projectId);
  } catch {
    // A browser that refuses storage still files; it just opens on the first project.
  }
}

/** Where a project is opened, on one of its tabs. */
export function projectPath(workspaceId: string, projectId: string, tab?: ProjectTab): string {
  const base = `/workspace/${workspaceId}/issues/projects/${projectId}`;
  return tab === undefined || tab === 'issues' ? base : `${base}?tab=${tab}`;
}

export type ProjectTab = 'issues' | 'board' | 'automation' | 'settings';
