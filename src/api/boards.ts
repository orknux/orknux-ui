import { graphql } from './client';

export interface IssueBoard {
  id: string;
  workspaceId: string;
  name: string;
  query: string;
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

const BOARD = 'id workspaceId name query createdBy';

export async function fetchIssueBoards(workspaceId: string): Promise<IssueBoard[]> {
  return (await graphql<{ issueBoards: IssueBoard[] }>(`query ($w: ID!) { issueBoards(workspaceId: $w) { ${BOARD} } }`, { w: workspaceId })).issueBoards;
}

const DRAWN = `board { ${BOARD} } total cut
  columns { status label color closed total issues { id number title status type labels assignee assigneeKind updatedAt } }`;

/** The board's columns, each card list in the board's own order. */
export async function fetchIssueBoard(id: string): Promise<IssueBoardDrawn> {
  const data = await graphql<{ issueBoard: IssueBoardDrawn }>(`query ($id: ID!) { issueBoard(id: $id) { ${DRAWN} } }`, { id });
  return data.issueBoard;
}

export async function checkIssueQuery(workspaceId: string, query: string): Promise<IssueQueryCheck> {
  return (await graphql<{ checkIssueQuery: IssueQueryCheck }>(
    `query ($w: ID!, $q: String!) { checkIssueQuery(workspaceId: $w, query: $q) { valid message position count } }`,
    { w: workspaceId, q: query },
  )).checkIssueQuery;
}

export async function createIssueBoard(workspaceId: string, name: string, query: string): Promise<IssueBoard> {
  return (await graphql<{ createIssueBoard: IssueBoard }>(
    `mutation ($w: ID!, $n: String!, $q: String!) { createIssueBoard(workspaceId: $w, name: $n, query: $q) { ${BOARD} } }`,
    { w: workspaceId, n: name, q: query },
  )).createIssueBoard;
}

export async function updateIssueBoard(id: string, name: string, query: string): Promise<IssueBoard> {
  return (await graphql<{ updateIssueBoard: IssueBoard }>(
    `mutation ($id: ID!, $n: String!, $q: String!) { updateIssueBoard(id: $id, name: $n, query: $q) { ${BOARD} } }`,
    { id, n: name, q: query },
  )).updateIssueBoard;
}

export async function deleteIssueBoard(id: string): Promise<boolean> {
  return (await graphql<{ deleteIssueBoard: boolean }>('mutation ($id: ID!) { deleteIssueBoard(id: $id) }', { id })).deleteIssueBoard;
}

/** Moves a card: the issue's status, and nothing else about it. */
export async function moveIssueTo(id: string, status: string): Promise<void> {
  await graphql('mutation ($id: ID!, $status: String!) { updateIssue(id: $id, input: { status: $status }) { id } }', { id, status });
}

/**
 * Puts a card at a place on a board: before or after another card of the column
 * it goes to, or at that column's end when neither is given. `status` is the
 * column it is going to; left out, the card stays in its column and only its
 * place changes. Answers with the board as it is drawn now.
 */
export async function moveIssueOnBoard(
  boardId: string,
  issueId: string,
  place: { status?: string; beforeIssueId?: string; afterIssueId?: string },
): Promise<IssueBoardDrawn> {
  const data = await graphql<{ moveIssueOnBoard: IssueBoardDrawn }>(
    `mutation ($b: ID!, $i: ID!, $s: String, $before: ID, $after: ID) {
       moveIssueOnBoard(boardId: $b, issueId: $i, status: $s, beforeIssueId: $before, afterIssueId: $after) { ${DRAWN} }
     }`,
    { b: boardId, i: issueId, s: place.status ?? null, before: place.beforeIssueId ?? null, after: place.afterIssueId ?? null },
  );
  return data.moveIssueOnBoard;
}
