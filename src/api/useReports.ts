import { graphql } from './client';
import type { UsageFilter } from './usage';

/** Which report: the tools agents called, or the boxes they opened. */
export type UseReportKind = 'tools' | 'boxes';

/** What a heading of the Tools or Boxes table orders by. */
export type UseOrder =
  | 'USES'
  | 'SUBJECT'
  | 'AGENT'
  | 'WORKSPACE'
  | 'SESSIONS'
  | 'LAST_AT'
  | 'RESULT_TOKENS'
  | 'AVERAGE_RESULT_TOKENS'
  | 'DEFINITION_TOKENS'
  | 'CALL_TOKENS'
  | 'AVERAGE_CALL_TOKENS';

/** One tool (or box) and one agent: how often, in how many sessions, and when last. */
export interface UseRow {
  subject: string;
  /** Null where the transcript does not say which agent called it. */
  agent: string | null;
  uses: number;
  sessions: number;
  lastAt: string;
  /** The workspace the uses were in; null for a session since removed. */
  workspaceId: string | null;
  workspaceName: string | null;
  /** The agent, where the row is one agent that still exists: for a link. */
  agentId: string | null;
  agentWorkspaceId: string | null;
  /** Boxes only: the box, for a link. */
  boxRef: string | null;
  /** Tools only: where the tool comes from, as a [UseOrigin] key, and in words. */
  origin: string | null;
  originLabel: string | null;
  /** Tools only: a workspace's own tool, for a link. */
  toolId: string | null;
  toolWorkspaceId: string | null;
  /**
   * Tools only, and estimates from characters at four to a token: what the
   * results put into conversations, in all and per call, and what the tool's
   * declaration adds to each request it is offered in - null where no session
   * behind the row kept the tool array that declared it.
   */
  resultTokens: number | null;
  averageResultTokens: number | null;
  definitionTokens: number | null;
  /**
   * Tools only, estimated the same way: what the model wrote to make the calls -
   * their arguments, output tokens - in all and per call.
   */
  callTokens: number | null;
  averageCallTokens: number | null;
}

/** One place the period's tools come from: built in, a workspace's own, a plugin, or MCP servers. */
export interface UseOrigin {
  key: string;
  label: string;
  uses: number;
}

export interface UseReport {
  total: number;
  uses: number;
  subjects: number;
  agents: number;
  rows: UseRow[];
  origins: UseOrigin[];
  /** Tools only: the estimated tokens every call's result put into its conversation, across pages. */
  resultTokens: number | null;
  /** Tools only: the estimated tokens the model wrote to make every call, across pages. */
  callTokens: number | null;
}

/** One session behind a row, with how often in it. */
export interface UseSession {
  sessionId: string;
  /** Null for a session since removed. */
  workspaceId: string | null;
  workspaceName: string | null;
  title: string | null;
  uses: number;
  lastAt: string;
}

const QUERY: Record<UseReportKind, { report: string; sessions: string }> = {
  tools: { report: 'toolReport', sessions: 'toolReportSessions' },
  boxes: { report: 'boxReport', sessions: 'boxReportSessions' },
};

export async function fetchUseReport(
  kind: UseReportKind,
  filter: UsageFilter,
  page: number,
  size: number,
  order: UseOrder,
  ascending: boolean,
): Promise<UseReport> {
  const name = QUERY[kind].report;
  const data = await graphql<Record<string, UseReport>>(
    `query($filter: UsageReportFilter, $page: Int, $size: Int, $order: UseOrder, $ascending: Boolean) {
       ${name}(filter: $filter, page: $page, size: $size, order: $order, ascending: $ascending) {
         total uses subjects agents resultTokens callTokens origins { key label uses } rows { subject agent uses sessions lastAt workspaceId workspaceName agentId agentWorkspaceId boxRef origin originLabel toolId toolWorkspaceId resultTokens averageResultTokens definitionTokens callTokens averageCallTokens }
       }
     }`,
    { filter, page, size, order, ascending },
  );
  return data[name];
}

export async function fetchUseSessions(
  kind: UseReportKind,
  filter: UsageFilter,
  subject: string,
  agent: string | null,
  workspaceId: string | null,
  page: number,
  size: number,
): Promise<{ total: number; items: UseSession[] }> {
  const name = QUERY[kind].sessions;
  const data = await graphql<Record<string, { total: number; items: UseSession[] }>>(
    `query($filter: UsageReportFilter, $subject: String!, $agent: String, $workspaceId: ID, $page: Int, $size: Int) {
       ${name}(filter: $filter, subject: $subject, agent: $agent, workspaceId: $workspaceId, page: $page, size: $size) {
         total items { sessionId workspaceId workspaceName title uses lastAt }
       }
     }`,
    { filter, subject, agent, workspaceId, page, size },
  );
  return data[name];
}
