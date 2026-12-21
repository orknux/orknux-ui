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

const DRAWN = `board { ${BOARD} } total cut
  columns { status label color closed total issues { id number title status type labels assignee assigneeKind updatedAt } }`;

/** The board's columns, each card list in the board's own order. */
export async function fetchIssueBoard(id: string): Promise<IssueBoardDrawn> {
  const data = await graphql<{ issueBoard: IssueBoardDrawn }>(`query ($id: ID!) { issueBoard(id: $id) { ${DRAWN} } }`, { id });
  return data.issueBoard;
}

/**
 * A board's issues as rows of text - every issue its query finds, by column and then in its order. A row is number,
 * title, type, status, assignee, reporter, labels, created, updated and URL; [columns] are the page's headings for those.
 */
export async function fetchIssueBoardRows(id: string, columns: string[]): Promise<(string | null)[][]> {
  return (await graphql<{ issueBoardExport: { rows: (string | null)[][] } }>(
    'query ($id: ID!, $c: [String!]) { issueBoardExport(id: $id, columns: $c) { rows } }',
    { id, c: columns },
  )).issueBoardExport.rows;
}

/** The same rows as an .xlsx workbook, base64, written by the server. */
export async function fetchIssueBoardWorkbook(id: string, columns: string[]): Promise<string> {
  return (await graphql<{ issueBoardExport: { workbook: string } }>(
    'query ($id: ID!, $c: [String!]) { issueBoardExport(id: $id, columns: $c) { workbook } }',
    { id, c: columns },
  )).issueBoardExport.workbook;
}

/** The board's own definition as JSON text (name, query, project, columns, card order) for restoring or moving. */
export async function fetchIssueBoardDefinition(id: string): Promise<string> {
  return (await graphql<{ issueBoardDefinition: string }>(
    'query ($id: ID!) { issueBoardDefinition(id: $id) }',
    { id },
  )).issueBoardDefinition;
}

/** Restores a board from a definition JSON written by fetchIssueBoardDefinition. */
export async function importIssueBoard(workspaceId: string, json: string, projectId?: string): Promise<IssueBoard> {
  return (await graphql<{ importIssueBoard: IssueBoard }>(
    `mutation ($w: ID!, $p: ID, $j: String!) { importIssueBoard(workspaceId: $w, projectId: $p, json: $j) { ${BOARD} } }`,
    { w: workspaceId, p: projectId ?? null, j: json },
  )).importIssueBoard;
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
