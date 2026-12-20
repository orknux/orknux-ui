import { graphql } from './client';
import type { IssueProjectRef } from './projects';

export interface IssueBoard {
  id: string;
  workspaceId: string;
  name: string;
  /** Scoped to its project without saying so: `project = ORK` is implied, never typed. */
  query: string;
  projectId: string | null;
  /** The project it lives in: it shows that project's issues. */
  project: IssueProjectRef | null;
  createdBy: string;
}

export interface IssueCard {
  id: string;
  number: number;
  title: string;
  status: string;
  type: string | null;
  labels: string[];
  assignee: string | null;
  assigneeKind: 'USER' | 'AGENT' | 'MODEL' | null;
  updatedAt: string;
}

export interface IssueBoardColumn {
  status: string;
  label: string;
  color: string | null;
  closed: boolean;
  total: number;
  issues: IssueCard[];
}

export interface IssueBoardDrawn {
  board: IssueBoard;
  columns: IssueBoardColumn[];
  total: number;
  cut: boolean;
}

export interface IssueQueryCheck {
  valid: boolean;
  message: string | null;
  position: number | null;
  count: number | null;
}

const BOARD = 'id workspaceId name query projectId project { id key name color icon archived } createdBy';

/** The workspace's boards; with a project, only the ones in it. */
export async function fetchIssueBoards(workspaceId: string, projectId?: string): Promise<IssueBoard[]> {
  return (await graphql<{ issueBoards: IssueBoard[] }>(
    `query ($w: ID!, $p: ID) { issueBoards(workspaceId: $w, projectId: $p) { ${BOARD} } }`,
    { w: workspaceId, p: projectId ?? null },
  )).issueBoards;
}

export async function fetchIssueBoard(id: string): Promise<IssueBoardDrawn> {
  const data = await graphql<{ issueBoard: IssueBoardDrawn }>(
    `query ($id: ID!) { issueBoard(id: $id) {
       board { ${BOARD} } total cut
       columns { status label color closed total issues { id number title status type labels assignee assigneeKind updatedAt } }
     } }`,
    { id },
  );
  return data.issueBoard;
}

/** With a project the count is of that project's issues only, as the board's own is. */
export async function checkIssueQuery(workspaceId: string, query: string, projectId?: string): Promise<IssueQueryCheck> {
  return (await graphql<{ checkIssueQuery: IssueQueryCheck }>(
    `query ($w: ID!, $q: String!, $p: ID) { checkIssueQuery(workspaceId: $w, query: $q, projectId: $p) { valid message position count } }`,
    { w: workspaceId, q: query, p: projectId ?? null },
  )).checkIssueQuery;
}

/** Made in the project, or in the workspace's default one when none is given. */
export async function createIssueBoard(workspaceId: string, name: string, query: string, projectId?: string): Promise<IssueBoard> {
  return (await graphql<{ createIssueBoard: IssueBoard }>(
    `mutation ($w: ID!, $n: String!, $q: String!, $p: ID) { createIssueBoard(workspaceId: $w, name: $n, query: $q, projectId: $p) { ${BOARD} } }`,
    { w: workspaceId, n: name, q: query, p: projectId ?? null },
  )).createIssueBoard;
}

/** With a project the board is moved to it; absent leaves it where it is. */
export async function updateIssueBoard(id: string, name: string, query: string, projectId?: string): Promise<IssueBoard> {
  return (await graphql<{ updateIssueBoard: IssueBoard }>(
    `mutation ($id: ID!, $n: String!, $q: String!, $p: ID) { updateIssueBoard(id: $id, name: $n, query: $q, projectId: $p) { ${BOARD} } }`,
    { id, n: name, q: query, p: projectId ?? null },
  )).updateIssueBoard;
}

export async function deleteIssueBoard(id: string): Promise<boolean> {
  return (await graphql<{ deleteIssueBoard: boolean }>('mutation ($id: ID!) { deleteIssueBoard(id: $id) }', { id })).deleteIssueBoard;
}

/** Moves a card: the issue's status, and nothing else about it. */
export async function moveIssueTo(id: string, status: string): Promise<void> {
  await graphql('mutation ($id: ID!, $status: String!) { updateIssue(id: $id, input: { status: $status }) { id } }', { id, status });
}
