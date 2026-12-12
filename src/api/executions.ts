import { graphql } from './client';
import type { PageOf } from './client';
import type { EdgeBranch, NodeKind } from './graph';
import type { ConnectionType } from './integrations';
import type { TriggerAction } from './triggers';
import { t } from '../i18n';

export type ExecutionStatus = 'RUNNING' | 'COMPLETED' | 'FAILED' | 'STOPPED';
/**
 * What started a run, as stored. An event arriving on a connection - a Slack
 * mention, say - is stored as `WEBHOOK`, so that a server rolled back to an
 * older release can still read the row; `source` is what tells the two apart.
 */
export type ExecutionTrigger = 'WEBHOOK' | 'MANUAL' | 'SCHEDULE' | 'API';

/** For a run an event on a connection started, which kind of connection and which event. */
export interface ExecutionSource {
  connectionType: ConnectionType;
  action: TriggerAction;
}

export interface Execution {
  id: string;
  workflowId: string;
  workflowName: string;
  status: ExecutionStatus;
  trigger: ExecutionTrigger;
  /** Null except on a run a connection event started, whose trigger is still there to ask. */
  source: ExecutionSource | null;
  startedAt: string;
  finishedAt: string | null;
  /** Null while the run is still going. */
  durationSeconds: number | null;
  /**
   * What ended the run early, when a condition decided there was nothing
   * further to do. Null for a run that went all the way through.
   */
  stoppedReason: string | null;
  /**
   * Whether the workspace still lists the workflow this run named.
   *
   * False for a run whose workflow has been removed. The run is untouched and
   * still opens; what it has no longer got is a workflow page to link to, so
   * the row names the workflow instead of pretending it can be reached.
   */
  workflowAssigned: boolean;
}

/**
 * A workflow the executions list can be filtered by: one this workspace has
 * runs of, whether or not it still lists it.
 *
 * Read off the runs rather than off the workflows list, which is the whole
 * point of it. The filter used to be built from assigned workflows alone, so
 * runs of a removed workflow could be scrolled past and never singled out.
 */
export interface ExecutionWorkflow {
  workflowId: string;
  /** The name its most recent run recorded, which for a removed one is all there is. */
  name: string;
  /** False for one the workspace has removed. */
  assigned: boolean;
}

/**
 * Where one node of the graph got to in a run. `WAITING` is a step parked until
 * a time passes or something it waits on holds: open, and holding nothing.
 */
export type StepStatus = 'PENDING' | 'RUNNING' | 'WAITING' | 'COMPLETED' | 'FAILED' | 'SKIPPED';
export type LogLevel = 'INFO' | 'SUCCESS' | 'ERROR';

export interface ExecutionStep {
  key: string;
  kind: NodeKind;
  name: string;
  description: string | null;
  status: StepStatus;
  startedAt: string | null;
  finishedAt: string | null;
  durationSeconds: number | null;
  input: string | null;
  output: string | null;
  error: string | null;
  /** The catalogue entry the step ran, which the run links back to. */
  actionId: string | null;
  conditionId: string | null;
  /** The agent an agent step ran, for the same link back to its definition. */
  agentId: string | null;
  /** The LLM session an agent step talked into, so the run links to it; null for a step that kept none. */
  sessionId: string | null;
  /** Whether an agent step handed on what its agent said as it said it, as the run copied the node's setting. */
  streamOutput: boolean;
  /**
   * Which way out of itself this step sent the run; null where it answered
   * nothing. FAILURE means the step failed and the run went on down the node's
   * failure edge rather than stopping there.
   */
  branch: EdgeBranch | null;
  /** Which option of a decision the run went by, on an OPTION branch. Issue #577. */
  branchOption?: string | null;
  /** The run a WORKFLOW step started, once it has. */
  childExecutionId?: string | null;
  /**
   * How many attempts the step spent. More than one only where its node was
   * given a retry policy and needed it.
   */
  attempts: number;
  /**
   * How long one attempt of the step may take, in seconds, as its node said
   * when the run started; null where it may take as long as it takes.
   */
  timeoutSeconds?: number | null;
  /**
   * Copied from an earlier run rather than performed here, which is what every
   * step ahead of a re-run's starting point is. Its status and its times are
   * that earlier run's, so the page has to say where they came from.
   */
  carriedOver: boolean;
  /** Whether its node was switched on; off, it was skipped and the run passed through it. */
  enabled: boolean;
  x: number;
  y: number;
}

export interface ExecutionLogLine {
  id: string;
  /** Null for lines about the run itself rather than one step. */
  nodeKey: string | null;
  at: string;
  level: LogLevel;
  message: string;
}

/** What a run's model calls cost, in dollars: its steps' sessions, the agents they asked, and the runs it called. */
export interface RunCost {
  /** A decimal; null when nothing priced was spent. */
  amount: string | null;
  /** Some call's model had no price, so amount is part of the whole. */
  partlyUnpriced: boolean;
  sessions: number;
}

export interface ExecutionDetail extends Execution {
  workspaceId: string;
  cost: RunCost;
  /** Why the run stopped, when it stopped badly. */
  error: string | null;
  /** The node that ended the run early; null for a run that went all the way through. */
  stoppedAtNodeKey: string | null;
  /**
   * The run this one was started from, when it came of re-running an earlier
   * one - all of it, or from one of its steps. Null for a run nobody re-ran.
   */
  startedFrom: string | null;
  /** The run whose WORKFLOW node started this one; null for every run nothing called. */
  parentExecutionId?: string | null;
  /** Which version of the workflow it ran, against the workflow now; null on runs from before that was kept. */
  version?: RanVersion | null;
  /** What each step was handed for its parameters; workspace variables are left as written. */
  parameters?: StepParameter[];
  steps: ExecutionStep[];
  /**
   * The graph the run went through. The branch is on it because a line the run
   * could only take on a failure is worth drawing as one, and the option because
   * which of a decision's lines the run took is read off the step that chose.
   */
  edges: Array<{ source: string; target: string; branch: EdgeBranch | null; option?: string | null }>;
  logs: ExecutionLogLine[];
  /**
   * Temporal's own screen for this run: every attempt behind what is shown
   * here. Null when Temporal is off or has no interface to send anybody to.
   */
  temporalUrl?: string | null;
  /**
   * The pictures this run drew, each keyed to its step by nodeKey.
   *
   * An image node's, and since #349 an agent's too: an agent inside a run can
   * ask for one with `draw_picture`, and it is filed against the step the same
   * way, so the graph draws it under whichever node made it without knowing
   * which kind of node that was.
   */
  pictures?: ExecutionPicture[];
  /**
   * What this run said out loud, each keyed to its step by nodeKey.
   *
   * Empty for a run that spoke nothing, which is most of them. Issue #264.
   */
  speeches?: ExecutionSpeech[];
}

/** One picture a step drew, as the run graph shows it. */
export interface ExecutionPicture {
  id: string;
  /** Which step drew it, so it shows under that node. */
  nodeKey: string;
  /** Where the bytes are: an <img src> and the download. */
  url: string;
  /** What it was drawn from, its alt text. */
  prompt: string;
  filename: string;
  contentType: string;
}

/** One thing a run said out loud, as the run graph plays it. Issue #264. */
export interface ExecutionSpeech {
  id: string;
  /** Which step said it, so it plays under that node. */
  nodeKey: string;
  /** Where the bytes are: an <audio src> and the download. */
  url: string;
  /** The words it read, because audio cannot be read at a glance. */
  said: string;
  filename: string;
  contentType: string;
}

export interface ExecutionFilters {
  status?: ExecutionStatus;
  workflowId?: string;
  /** Only runs started in the last N days; omit for all time. */
  days?: number;
  search?: string;
  /** Which column the list is in the order of; see the server's `orders`. */
  order?: ExecutionOrder;
  ascending?: boolean;
}

/** What the runs list can be put in the order of. */
export type ExecutionOrder = 'RUN' | 'WORKFLOW' | 'STATUS' | 'STARTED' | 'TRIGGER';

const WORKSPACE_EXECUTIONS_QUERY = `
  query WorkspaceExecutions(
    $workspaceId: ID!
    $page: Int!
    $size: Int!
    $status: ExecutionStatus
    $workflowId: ID
    $days: Int
    $search: String
    $order: String
    $ascending: Boolean
  ) {
    workspaceExecutions(
      workspaceId: $workspaceId
      page: $page
      size: $size
      status: $status
      workflowId: $workflowId
      days: $days
      search: $search
      order: $order
      ascending: $ascending
    ) {
      content { id workflowId workflowName status trigger source { connectionType action } startedAt finishedAt durationSeconds workflowAssigned }
      page
      size
      totalElements
      totalPages
    }
  }
`;

/** `page` is 0-based, matching the server. */
export async function fetchWorkspaceExecutions(
  workspaceId: string,
  page: number,
  size: number,
  filters: ExecutionFilters = {},
): Promise<PageOf<Execution>> {
  const data = await graphql<{ workspaceExecutions: PageOf<Execution> }>(WORKSPACE_EXECUTIONS_QUERY, {
    workspaceId,
    page,
    size,
    status: filters.status ?? null,
    workflowId: filters.workflowId ?? null,
    days: filters.days ?? null,
    search: filters.search ?? null,
    order: filters.order ?? 'STARTED',
    // Newest first unless somebody asked otherwise, which is what this list is.
    ascending: filters.ascending ?? false,
  });
  return data.workspaceExecutions;
}

const EXECUTION_WORKFLOWS_QUERY = `
  query ExecutionWorkflows($workspaceId: ID!) {
    executionWorkflows(workspaceId: $workspaceId) { workflowId name assigned }
  }
`;

/** Every workflow this workspace has runs of, for the Workflow filter. */
export async function fetchExecutionWorkflows(workspaceId: string): Promise<ExecutionWorkflow[]> {
  const data = await graphql<{ executionWorkflows: ExecutionWorkflow[] }>(EXECUTION_WORKFLOWS_QUERY, {
    workspaceId,
  });
  return data.executionWorkflows;
}

export const STATUS_LABEL: Record<ExecutionStatus, string> = {
  RUNNING: 'Running',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  STOPPED: 'Stopped',
};

export const TRIGGER_LABEL: Record<ExecutionTrigger, string> = {
  WEBHOOK: t('Webhook'),
  MANUAL: t('Manual'),
  SCHEDULE: t('Schedule'),
  API: 'API',
};

/**
 * The event a connection run was started by, where the run knows it. Spelled
 * out whole rather than put together from the connection and the event, so the
 * Polish can say each one the way it is said rather than as two words in a row.
 */
const SOURCE_LABEL: Record<string, string> = {
  'SLACK:MENTION': t('Slack mention'),
  'SLACK:MESSAGE': t('Slack message'),
  'SLACK:REPLY': t('Slack reply'),
};

/** "Slack mention" for a run a mention started, and the stored trigger's label for everything else. */
export function triggerLabel(run: Pick<Execution, 'trigger' | 'source'>): string {
  // Absent as well as null: a server older than the field, or a run stood in
  // for by a check, answers without it, and one missing field must not take
  // the whole run page down with it.
  const source = run.source ?? null;
  if (source !== null) {
    const said = SOURCE_LABEL[`${source.connectionType}:${source.action}`];
    if (said !== undefined) return said;
  }
  return TRIGGER_LABEL[run.trigger] ?? run.trigger;
}

/** 83 -> "1m 23s", 45 -> "45s"; null while the run is going. */
export function formatDuration(seconds: number | null): string {
  if (seconds === null) return '—';
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

/** "2 min ago", as the design shows the start time. */
export function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;

  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return 'just now';

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;

  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

const EXECUTION_DETAIL_FIELDS = `
  id workspaceId workflowId workflowName status trigger source { connectionType action } startedAt finishedAt durationSeconds error workflowAssigned
  stoppedAtNodeKey stoppedReason startedFrom parentExecutionId
  cost { amount partlyUnpriced sessions }
  version { draft publicationId publishedAt publishedBy current editedSince newestPublishedAt }
  parameters { nodeKey name value reference expression }
  steps { key kind name description status startedAt finishedAt durationSeconds input output error actionId conditionId agentId sessionId streamOutput branch branchOption childExecutionId attempts timeoutSeconds carriedOver enabled x y }
  edges { source target branch option }
  logs { id nodeKey at level message }
  pictures { id nodeKey url prompt filename contentType }
  speeches { id nodeKey url said filename contentType }
  temporalUrl
`;

const EXECUTION_QUERY = `
  query Execution($id: ID!) {
    execution(id: $id) { ${EXECUTION_DETAIL_FIELDS} }
  }
`;

const RERUN_MUTATION = `
  mutation RerunExecution($id: ID!) {
    rerunExecution(id: $id) { ${EXECUTION_DETAIL_FIELDS} }
  }
`;

const RERUN_STEP_MUTATION = `
  mutation RerunExecutionStep($id: ID!, $nodeKey: String!) {
    rerunExecutionStep(id: $id, nodeKey: $nodeKey) { ${EXECUTION_DETAIL_FIELDS} }
  }
`;

export async function fetchExecution(id: string): Promise<ExecutionDetail | null> {
  const data = await graphql<{ execution: ExecutionDetail | null }>(EXECUTION_QUERY, { id });
  return data.execution;
}

/** Queues the workflow again with the graph as it stands now. */
export async function rerunExecution(id: string): Promise<ExecutionDetail> {
  const data = await graphql<{ rerunExecution: ExecutionDetail }>(RERUN_MUTATION, { id });
  return data.rerunExecution;
}

/**
 * Asks a running execution to stop. Issue #395.
 *
 * The engine ends it before its next step; a stopped run is terminal and does
 * not resume. Answers with the run as it stands - running still, until the
 * engine notices - so a page that polls sees it become stopped.
 */
export async function stopExecution(id: string): Promise<ExecutionDetail> {
  const data = await graphql<{ stopExecution: ExecutionDetail }>(
    `mutation StopExecution($id: ID!) { stopExecution(id: $id) { ${EXECUTION_DETAIL_FIELDS} } }`,
    { id },
  );
  return data.stopExecution;
}

/**
 * Queues the workflow again from one of this run's steps, carrying what the run
 * had produced by the time it reached it.
 *
 * Whether a given step can be started from is the server's judgement and not
 * this module's - it knows what the earlier run recorded and what the graph
 * looks like now - so the call is always made and the refusal comes back as the
 * sentence the server wrote.
 */
export async function rerunExecutionStep(id: string, nodeKey: string): Promise<ExecutionDetail> {
  const data = await graphql<{ rerunExecutionStep: ExecutionDetail }>(RERUN_STEP_MUTATION, {
    id,
    nodeKey,
  });
  return data.rerunExecutionStep;
}

const START_EXECUTION_MUTATION = `
  mutation StartExecution($workspaceId: ID!, $workflowId: ID!, $input: String) {
    startExecution(workspaceId: $workspaceId, workflowId: $workflowId, input: $input) { id status }
  }
`;

/**
 * Runs a workflow by hand, from the workflows list.
 *
 * `input` is what the first node is handed, as JSON; a trigger supplies it from
 * whatever fired, and a run started here can be given one or nothing.
 */
export async function startExecution(
  workspaceId: string,
  workflowId: string,
  input?: string,
): Promise<{ id: string; status: ExecutionStatus }> {
  const data = await graphql<{ startExecution: { id: string; status: ExecutionStatus } }>(
    START_EXECUTION_MUTATION,
    { workspaceId, workflowId, input: input ?? null },
  );
  return data.startExecution;
}

/** Which copy of its workflow a run ran. */
export interface RanVersion {
  /** It ran the draft - a run somebody started by hand. */
  draft: boolean;
  publicationId: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
  /** False when the publication it ran has been replaced since. */
  current: boolean;
  /** True when it ran the newest publication and the draft has changed since. */
  editedSince: boolean;
  /** When the publication that replaced it was made. */
  newestPublishedAt: string | null;
}

/** One parameter of one step, as the step was handed it. */
export interface StepParameter {
  nodeKey: string;
  name: string;
  value: string;
  reference: boolean;
  /** As written on the node: the text, or the field a reference reads. */
  expression: string;
}
