import { graphql } from './client';

export type IssueSprintState = 'PLANNED' | 'ACTIVE' | 'CLOSED';

/** A sprint as an issue carries it. */
export interface IssueSprintRef {
  id: string;
  name: string;
  state: IssueSprintState;
}

/** What a project's issues are listed under; an issue in none is in the backlog. */
export interface IssueSprint extends IssueSprintRef {
  projectId: string;
  goal: string | null;
  /** ISO dates, shown and nothing more: only a person starts or closes a sprint. */
  startsOn: string | null;
  endsOn: string | null;
  issues: number;
  closedIssues: number;
}

/** Empty clears a field; absent leaves it alone. */
export interface IssueSprintInput {
  name?: string;
  goal?: string;
  startsOn?: string;
  endsOn?: string;
}

/** What becomes of a closing sprint's unfinished issues. */
export type UnfinishedIssues = 'MOVE' | 'BACKLOG' | 'KEEP';

const SPRINT = 'id projectId name goal startsOn endsOn state issues closedIssues';

/** A project's sprints: active, then planned, then closed with the latest first. */
export async function fetchIssueSprints(projectId: string): Promise<IssueSprint[]> {
  return (await graphql<{ issueSprints: IssueSprint[] }>(`query ($p: ID!) { issueSprints(projectId: $p) { ${SPRINT} } }`, { p: projectId })).issueSprints;
}

export async function createIssueSprint(projectId: string, input: IssueSprintInput): Promise<IssueSprint> {
  return (await graphql<{ createIssueSprint: IssueSprint }>(
    `mutation ($p: ID!, $input: IssueSprintInput!) { createIssueSprint(projectId: $p, input: $input) { ${SPRINT} } }`,
    { p: projectId, input },
  )).createIssueSprint;
}

export async function updateIssueSprint(id: string, input: IssueSprintInput): Promise<IssueSprint> {
  return (await graphql<{ updateIssueSprint: IssueSprint }>(
    `mutation ($id: ID!, $input: IssueSprintInput!) { updateIssueSprint(id: $id, input: $input) { ${SPRINT} } }`,
    { id, input },
  )).updateIssueSprint;
}

/** Starts a planned sprint, or opens a closed one again. */
export async function startIssueSprint(id: string): Promise<IssueSprint> {
  return (await graphql<{ startIssueSprint: IssueSprint }>(`mutation ($id: ID!) { startIssueSprint(id: $id) { ${SPRINT} } }`, { id })).startIssueSprint;
}

export async function closeIssueSprint(id: string, unfinished: UnfinishedIssues, moveTo: string | null): Promise<IssueSprint> {
  return (await graphql<{ closeIssueSprint: IssueSprint }>(
    `mutation ($id: ID!, $u: UnfinishedIssues!, $to: ID) { closeIssueSprint(id: $id, unfinished: $u, moveTo: $to) { ${SPRINT} } }`,
    { id, u: unfinished, to: moveTo },
  )).closeIssueSprint;
}

export async function deleteIssueSprint(id: string): Promise<boolean> {
  return (await graphql<{ deleteIssueSprint: boolean }>('mutation ($id: ID!) { deleteIssueSprint(id: $id) }', { id })).deleteIssueSprint;
}
