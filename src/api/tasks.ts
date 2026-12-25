import { whileLookedAt } from '../session/visibility';
import { graphql } from './client';
import type { LlmSessionEventKind, SessionSpend } from './llmSessions';
import { payloadOf, readEventStream } from './sse';
import { t, tf } from '../i18n';
import { currentLanguage } from '../session/language';
import { timeAgo } from './tools';

/**
 * Where a task has got to.
 *
 * The interesting one is WAITING: a task that stopped to ask a person something
 * and is doing nothing at all until it is answered.
 */
export type TaskStatus = 'QUEUED' | 'RUNNING' | 'WAITING' | 'DONE' | 'FAILED' | 'STOPPED';

/** Something a task may be given that its agent was not. */
export type TaskCapability =
  | 'ORKNUX'
  | 'TOOL'
  | 'MCP_SERVER'
  | 'SKILL_CATALOG'
  | 'MEMORY_CATALOG'
  | 'BOX';

export type TaskRequestKind = 'PERMISSION' | 'QUESTION';

export type TaskDecision = 'GRANTED' | 'REFUSED' | 'ANSWERED';

export interface TaskRequest {
  id: string;
  kind: TaskRequestKind;
  /** Set on a permission, null on a question. */
  capability: TaskCapability | null;
  /** Which one, for the capabilities that name something. */
  subject: string | null;
  /** The question, or why the agent says it needs the thing. */
  asks: string;
  askedAt: string;
  /** Null while it is still waiting. */
  decision: TaskDecision | null;
  answer: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

/**
 * Something a person said to a task while it was working.
 *
 * The other direction from a request. A request is the agent stopping to ask and
 * somebody answering; this is nobody having asked - the work is going, and
 * whoever is watching it wants it shaped differently.
 */
export interface TaskMessage {
  id: string;
  saidBy: string;
  body: string;
  sentAt: string;
  /**
   * When the agent was shown it, and null while it has not been.
   *
   * The field this page has to draw. A message is read at the top of the next
   * turn, so one sent while the model is mid-turn sits unread for as long as
   * that turn takes - and telling somebody their correction had landed when it
   * had not is the one thing this box must not do.
   */
  readAt: string | null;
}

export interface TaskGrant {
  id: string;
  capability: TaskCapability;
  subject: string | null;
  grantedBy: string;
  grantedAt: string;
}

/** Why a task that is not over is not moving, where the reason is not a person. Issue #40. */
export type TaskPauseKind = 'AGENT_OFF' | 'MODEL_OFF' | 'MODEL_UNREACHABLE';

/**
 * What is holding a task: its agent or its model switched off, or the model
 * out of reach and being tried again.
 *
 * The status does not say it - a task held for a switched-off agent is still
 * RUNNING on the server, because the fact is the agent's and is read from
 * there - so everything that shows a state reads this beside it, through
 * [taskStateLabel] and [pausedLine].
 */
export interface TaskPause {
  kind: TaskPauseKind;
  /** In words: "Worker is switched off". */
  reason: string;
  agentId: string | null;
  agentName: string | null;
  modelId: string | null;
  modelName: string | null;
}

/**
 * A problem given to an agent, and the agent working at it until it is done.
 *
 * What it *did* is not on this type. `sessionId` names an LLM session, and the
 * event log is that session's events - read with `fetchLlmSessionEvents`, the
 * same call the Sessions screen makes. There is one transcript in this product
 * and this is it.
 */
export interface Task {
  id: string;
  workspaceId: string;
  title: string;
  prompt: string;
  agentId: string | null;
  agentName: string | null;
  modelId: string | null;
  /** The level it thinks at from start to end, `default` where nobody chose one; null for a task from before this. Issue #149. */
  reasoningEffort: string | null;
  status: TaskStatus;
  /** Where the event log is. Null only on a task whose log was thrown away. */
  sessionId: string | null;
  issueId: string | null;
  createdBy: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  progressPercent: number | null;
  progressNote: string | null;
  progressAt: string | null;
  expectedFinishAt: string | null;
  turnsSpent: number;
  turnsAllowed: number;
  /**
   * Rounds begun in the turn in progress, and null when no turn is. `turnsSpent`
   * counts turns that have ended, so a task an hour into its first reads 0 there.
   */
  roundsThisTurn: number | null;
  /** When the newest line of its log was written. Null before it has written one. */
  lastStepAt: string | null;
  /** Seconds actually worked. Time parked waiting for somebody counts for none of it. */
  workedSeconds: number;
  /** Over every run of the task; null where the earlier ones were not kept. [workedSeconds] is the last run alone. */
  workedSecondsInAll?: number | null;
  /** How often it was asked to carry on after it had ended. */
  timesCarriedOn?: number;
  secondsAllowed: number;
  waitingUntil: string | null;
  /** When it began waiting for a free place among the server's agent turns; null unless it is Queued for one. */
  queuedAt: string | null;
  /** Why it has no place yet - "waiting for a free place - 8 agent turns are running". */
  queuedBecause: string | null;
  /** Its place in the queue for one, from 1. */
  queuePosition: number | null;
  outcome: string | null;
  endedBecause: string | null;
  requests: TaskRequest[];
  grants: TaskGrant[];
  messages: TaskMessage[];
  /** What its session has spent so far; the numbers its session's page shows. Null before it has one. */
  spent: SessionSpend | null;
  /**
   * Why it is not moving, or null for a task at work or over. Absent from a
   * server older than the field, which reads the same as null.
   */
  paused?: TaskPause | null;
  /** The newest line of its session, or null while it has written none. What a list shows it doing now. */
  lastActivity: TaskActivity | null;
}

/** One line of a task's session, as a list shows it: who wrote it, and what it said or called. */
export interface TaskActivity {
  /** ISO-8601 offset date-time. */
  at: string;
  kind: LlmSessionEventKind;
  /** The agent that spoke, or the tool it called. */
  actor: string;
  text: string | null;
}

export interface TaskPage {
  totalElements: number;
  content: Task[];
}

/** What each state is called where somebody reads it. */
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  QUEUED: 'Queued',
  RUNNING: 'Working',
  WAITING: t('Needs you'),
  DONE: 'Done',
  FAILED: 'Failed',
  STOPPED: 'Stopped',
};

/** The states worth offering as a filter, in the order somebody scans for them. */
/**
 * What a state badge is drawn as: the task's status, or PAUSED where it is
 * held and would otherwise read Working or Queued. Issue #40.
 *
 * A task waiting for a person keeps saying so - that is the thing somebody can
 * act on first - and its pause is said beside it rather than instead of it.
 */
export function taskState(task: Task): TaskStatus | 'PAUSED' {
  const held = task.paused ?? null;
  if (held === null) return task.status;
  return task.status === 'RUNNING' || task.status === 'QUEUED' ? 'PAUSED' : task.status;
}

/** The word on a state badge: "Paused" for a held task, the status's own otherwise. */
export function taskStateLabel(task: Task): string {
  const state = taskState(task);
  return state === 'PAUSED' ? t('Paused') : TASK_STATUS_LABEL[state];
}

/**
 * "Paused - Worker is switched off", or null for a task nothing is holding.
 *
 * The whole sentence, for a row with room for one line: the state and why.
 */
export function pausedLine(task: Task): string | null {
  const held = task.paused ?? null;
  if (held === null || ['DONE', 'FAILED', 'STOPPED'].includes(task.status)) return null;
  return `${t('Paused')} - ${held.reason}`;
}

export const TASK_STATUSES: TaskStatus[] = [
  'WAITING',
  'RUNNING',
  'QUEUED',
  'DONE',
  'FAILED',
  'STOPPED',
];

/**
 * What a Queued task says about itself, or null where it is not waiting for a
 * place: why it has none and where it stands. Issue #41.
 */
export function queuedLine(task: Task): string | null {
  if (task.status !== 'QUEUED' || task.queuedBecause === null) return null;
  return task.queuePosition === null
    ? task.queuedBecause
    : `${task.queuedBecause} (${tf('number {place} in the queue', { place: task.queuePosition })})`;
}

/** What each capability is called on the button somebody presses. */
export const CAPABILITY_LABEL: Record<TaskCapability, string> = {
  ORKNUX: 'orknux',
  TOOL: 'a tool',
  MCP_SERVER: 'an MCP server',
  SKILL_CATALOG: 'a skill catalog',
  MEMORY_CATALOG: 'a memory catalog',
  BOX: 'a box',
};

/** What was asked for, as one phrase: "orknux", "a tool, weather". */
export function asked(request: TaskRequest): string {
  if (request.capability === null) return 'an answer';
  const what = CAPABILITY_LABEL[request.capability];
  return request.subject === null ? what : `${what}, ${request.subject}`;
}

/** The states a task does not come back from by itself. */
const TASK_OVER: TaskStatus[] = ['DONE', 'FAILED', 'STOPPED'];

/**
 * What a working task is doing now, as the list and the header say it: "turn 1
 * · 37 rounds". Null for a task that is in no turn.
 *
 * The turn count beside it is finished turns only, and a first turn can run for
 * an hour of rounds, so "0/5000" was what a task hard at work and a task that
 * was stuck both read. The turn in progress is the one after the last counted.
 */
export function turnInProgress(task: Task): string | null {
  if (task.status !== 'RUNNING' || task.roundsThisTurn == null) return null;
  const turn = task.turnsSpent + 1;
  if (task.roundsThisTurn === 0) return tf('turn {turn} · starting', { turn });
  if (task.roundsThisTurn === 1) return tf('turn {turn} · 1 round', { turn });
  return tf('turn {turn} · {rounds} rounds', { turn, rounds: task.roundsThisTurn });
}

/**
 * "last step 20 minutes ago" for a task that is not over, and null otherwise.
 *
 * The last line written to its log, not when it or its turn started: a busy
 * task reads "just now" and one that has done nothing for twenty minutes says
 * so, which is the only thing that tells the two apart.
 *
 * @param newer a line the page already holds that the task's own answer may
 *   not have caught up with - the stream delivers steps before state.
 */
export function lastStep(task: Task, newer: string | null = null): string | null {
  if (TASK_OVER.includes(task.status)) return null;
  const known = task.lastStepAt ?? null;
  const at = known !== null && newer !== null ? (Date.parse(newer) > Date.parse(known) ? newer : known) : (known ?? newer);
  return at === null ? null : tf('last step {ago}', { ago: timeAgo(at) });
}

/** The one it is standing still for, or null when it is not standing still. */
export function openRequest(task: Task): TaskRequest | null {
  return task.requests.find((one) => one.decision === null) ?? null;
}

/**
 * A task's working time, in the largest unit that says something.
 *
 * `formatDuration` in `executions.ts` is the runs page's and stays there: it
 * stops at minutes, because a workflow run that takes an hour is a workflow
 * run that has gone wrong. A task is allowed two hours by default, so the same
 * function would draw its budget as "120m 0s" - a number nobody reads as two
 * hours.
 *
 * Seconds only below a minute, because a task measured in seconds is one that
 * failed on its first turn and the seconds are the whole story.
 */
export function workedTime(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

/** "worked 1h 12m", over every run of it; null for one that has not worked, or whose earlier runs were not kept. */
export function workedInAll(task: Task): string | null {
  const seconds = task.workedSecondsInAll ?? 0;
  return seconds === 0 ? null : tf('worked {time}', { time: workedTime(seconds) });
}

/** What a task carried on says beside the time of its last run: all of it, and how often. Null for one that was not. */
export function carriedOnText(task: Task): string | null {
  const count = task.timesCarriedOn ?? 0;
  if (count === 0) return null;
  const often = count === 1 ? t('carried on once') : tf('carried on {count} times', { count }, new Intl.PluralRules(currentLanguage()).select(count));
  const seconds = task.workedSecondsInAll ?? null;
  return seconds === null ? often : tf('{time} in all, {often}', { time: workedTime(seconds), often });
}

const REQUEST_FIELDS =
  'id kind capability subject asks askedAt decision answer decidedBy decidedAt';

const GRANT_FIELDS = 'id capability subject grantedBy grantedAt';

const MESSAGE_FIELDS = 'id saidBy body sentAt readAt';

const TASK_FIELDS = `
  id workspaceId title prompt agentId agentName modelId reasoningEffort status sessionId issueId
  createdBy createdAt startedAt finishedAt
  turnsSpent turnsAllowed roundsThisTurn lastStepAt workedSeconds workedSecondsInAll timesCarriedOn secondsAllowed waitingUntil queuedAt queuedBecause queuePosition outcome endedBecause
  requests { ${REQUEST_FIELDS} }
  grants { ${GRANT_FIELDS} }
  messages { ${MESSAGE_FIELDS} }
  spent { inputTokens outputTokens cachedInputTokens cost partlyUnpriced }
  paused { kind reason agentId agentName modelId modelName }
  lastActivity { at kind actor text }
`;

const PROGRESS_FIELDS = 'progressPercent progressNote progressAt expectedFinishAt';

/**
 * A newer client can still read and change tasks on an older server. GraphQL
 * rejects the whole request on an unknown field, before a mutation executes,
 * so only that validation error is retried without the four additive fields.
 */
async function taskGraphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  try {
    return await graphql<T>(query.replaceAll(TASK_FIELDS, `${TASK_FIELDS} ${PROGRESS_FIELDS}`), variables);
  } catch (cause) {
    const said = cause instanceof Error ? cause.message : '';
    if (!(said.includes('FieldUndefined') || said.includes('is undefined')) ||
      !/progressPercent|progressNote|progressAt|expectedFinishAt/.test(said)) throw cause;
    return graphql<T>(query, variables);
  }
}

/** What the tasks list can be put in the order of; see `TASK_ORDERS` on the server. */
export type TaskOrder = 'TASK' | 'DOING' | 'STATE' | 'TURNS' | 'STARTED';

export async function fetchTasks(
  workspaceId: string,
  options: {
    status?: TaskStatus;
    page?: number;
    size?: number;
    search?: string;
    order?: TaskOrder;
    ascending?: boolean;
    /** Only this agent's tasks. */
    agentId?: string;
  } = {},
): Promise<TaskPage> {
  // The argument is only written when it is used, so the list still loads from a server that predates it.
  const byAgent = options.agentId !== undefined && options.agentId !== '';
  // Blank is "every title", which is what absent means to the server.
  const looking = (options.search ?? '').trim();
  const data = await taskGraphql<{ workspaceTasks: TaskPage }>(
    `query (
       $workspaceId: ID!, $status: TaskStatus, $page: Int, $size: Int, $search: String,
       $order: String, $ascending: Boolean${byAgent ? ', $agentId: ID' : ''}
     ) {
       workspaceTasks(
         workspaceId: $workspaceId, status: $status, page: $page, size: $size, search: $search,
         order: $order, ascending: $ascending${byAgent ? ', agentId: $agentId' : ''}
       ) {
         totalElements
         content { ${TASK_FIELDS} }
       }
     }`,
    {
      workspaceId,
      status: options.status ?? null,
      page: options.page ?? 0,
      size: options.size ?? 20,
      search: looking === '' ? null : looking,
      order: options.order ?? 'STARTED',
      // Newest first unless somebody asked otherwise.
      ascending: options.ascending ?? false,
      ...(byAgent ? { agentId: options.agentId } : {}),
    },
  );
  return data.workspaceTasks;
}

/** Null where there is no such task, or it is not one this person may see. */
export async function fetchTask(id: string): Promise<Task | null> {
  const data = await taskGraphql<{ task: Task | null }>(
    `query ($id: ID!) { task(id: $id) { ${TASK_FIELDS} } }`,
    { id },
  );
  return data.task;
}

/**
 * Sets an agent to work on a problem.
 *
 * `issueId` is the link back, and it is what decides who else hears about the
 * task - which is why "Start by AI" on an issue is this same call.
 */
export async function startTask(input: {
  workspaceId: string;
  prompt: string;
  /**
   * The agent to do it.
   *
   * Required. It used to be optional, and leaving it out meant a bare model -
   * an agent with no tools, no skills, no grants and no instructions, set to a
   * job that is defined by doing.
   */
  agentId: string;
  title?: string;
  issueId?: string | null;
  /** Empty is the agent's own level, then its model's. */
  reasoningEffort?: string;
}): Promise<Task> {
  const data = await taskGraphql<{ startTask: Task }>(
    `mutation ($input: StartTaskInput!) { startTask(input: $input) { ${TASK_FIELDS} } }`,
    {
      input: {
        workspaceId: input.workspaceId,
        prompt: input.prompt,
        title: input.title ?? null,
        agentId: input.agentId,
        issueId: input.issueId ?? null,
        reasoningEffort: input.reasoningEffort || null,
      },
    },
  );
  return data.startTask;
}

/**
 * "Start by AI" on an issue: its agent, set to work on the issue.
 *
 * `startTask` underneath, with a prompt the server composes from the issue -
 * the browser does not write it, because what an agent is handed is a product
 * decision and not a page's. The issue moves to In progress; nothing moves it
 * back afterwards.
 */
export async function startIssueTask(issueId: string, reasoningEffort = ''): Promise<Task> {
  const data = await taskGraphql<{ startIssueTask: Task }>(
    `mutation ($issueId: ID!, $effort: String) { startIssueTask(issueId: $issueId, reasoningEffort: $effort) { ${TASK_FIELDS} } }`,
    { issueId, effort: reasoningEffort || null },
  );
  return data.startIssueTask;
}

/** Everything one issue has started, newest first. The link back. */
export async function fetchIssueTasks(issueId: string): Promise<Task[]> {
  const data = await taskGraphql<{ issueTasks: Task[] }>(
    `query ($issueId: ID!) { issueTasks(issueId: $issueId) { ${TASK_FIELDS} } }`,
    { issueId },
  );
  return data.issueTasks;
}

/**
 * What an agent is doing that is not over yet, oldest first. Issue #40.
 *
 * Asked before an agent is switched off, so the tasks that will pause can be
 * named. Only what naming them needs: a row here is a number and a title.
 */
export async function fetchAgentTasksInFlight(agentId: string): Promise<Array<Pick<Task, 'id' | 'title' | 'status'>>> {
  const data = await graphql<{ agentTasksInFlight: Array<Pick<Task, 'id' | 'title' | 'status'>> }>(
    `query ($agentId: ID!) { agentTasksInFlight(agentId: $agentId) { id title status } }`,
    { agentId },
  );
  return data.agentTasksInFlight;
}

/** The one still going, or null. What decides whether the button is a button. */
export function stillGoing(tasks: Task[]): Task | null {
  return tasks.find((one) => !['DONE', 'FAILED', 'STOPPED'].includes(one.status)) ?? null;
}

/** Gives a parked task the one thing it asked for, and lets it carry on. */
export async function approveTaskRequest(id: string): Promise<Task> {
  const data = await taskGraphql<{ approveTaskRequest: Task }>(
    `mutation ($id: ID!) { approveTaskRequest(id: $id) { ${TASK_FIELDS} } }`,
    { id },
  );
  return data.approveTaskRequest;
}

export async function refuseTaskRequest(id: string): Promise<Task> {
  const data = await taskGraphql<{ refuseTaskRequest: Task }>(
    `mutation ($id: ID!) { refuseTaskRequest(id: $id) { ${TASK_FIELDS} } }`,
    { id },
  );
  return data.refuseTaskRequest;
}

export async function answerTaskRequest(id: string, said: string): Promise<Task> {
  const data = await taskGraphql<{ answerTaskRequest: Task }>(
    `mutation ($id: ID!, $said: String!) { answerTaskRequest(id: $id, said: $said) { ${TASK_FIELDS} } }`,
    { id, said },
  );
  return data.answerTaskRequest;
}

/**
 * Says something to a task that is still working.
 *
 * Not instant, and the returned task says so: the agent reads it at the top of
 * its next turn, so the message comes back with `readAt` null until that turn
 * begins. Refused on a task that has already ended.
 */
export async function sendTaskMessage(id: string, said: string): Promise<Task> {
  const data = await taskGraphql<{ sendTaskMessage: Task }>(
    `mutation ($id: ID!, $said: String!) { sendTaskMessage(id: $id, said: $said) { ${TASK_FIELDS} } }`,
    { id, said },
  );
  return data.sendTaskMessage;
}

export async function stopTask(id: string): Promise<Task> {
  const data = await taskGraphql<{ stopTask: Task }>(
    `mutation ($id: ID!) { stopTask(id: $id) { ${TASK_FIELDS} } }`,
    { id },
  );
  return data.stopTask;
}

/** Throws a finished task away, its event log with it. Stop it first. */
export async function deleteTask(id: string): Promise<boolean> {
  const data = await graphql<{ deleteTask: boolean }>(
    `mutation ($id: ID!) { deleteTask(id: $id) }`,
    { id },
  );
  return data.deleteTask;
}

/**
 * How a task's page is watching, in the words it says out loud.
 *
 * Three, and the middle one is the honest one. A page that has lost the stream
 * and is coming back must not draw itself as live, because the whole promise of
 * this screen is that what is on it is what is happening.
 */
export type TaskWatchState = 'live' | 'returning' | 'ended';

/** One line of a task's session, as the stream sends it. */
export interface TaskStep {
  id: string;
  kind: LlmSessionEventKind;
  actor: string;
  content: string | null;
  /** What a call gave back. Null while its tool has not answered. */
  result: string | null;
  /**
   * How long a THINKING line thought for, and null while it still is.
   *
   * The one field on a step that carries two facts, and on purpose: a page
   * watching a task has to know both how long the model has been at it and
   * whether it has stopped, and a second field for the second would be one that
   * could disagree with this.
   */
  millis: number | null;
  at: string;
}

export interface TaskWatchHandlers {
  /**
   * A line arrived, or one already drawn was filled in.
   *
   * The same id can arrive twice on purpose: a call is sent the moment it is
   * made, with nothing back from it, and again when its tool answers. The page
   * merges by id, which is why the id is on the frame at all.
   */
  onStep: (step: TaskStep) => void;
  /** The task itself, whenever anything about it changed. */
  onTask: (task: Task) => void;
  /** What the page should say it is doing. */
  onWatching: (state: TaskWatchState) => void;
}

/**
 * How long to wait before coming back after a stream that failed.
 *
 * Only after a *failure*. A stint that ended the way it was meant to reconnects
 * at once, because nothing is wrong and a gap there would be a page that stops
 * being live for a second every four minutes.
 */
const RETURN_AFTER_MS = 2_000;

/**
 * Follows a task as it works, and returns the way to stop.
 *
 * The connection is not the account — the account is in the database, and this
 * is a cursor over it. So a drop is not an error to report: the page keeps the
 * id of the newest line it holds, and coming back asks for everything after it.
 * Nothing is replayed from the beginning, which for a task that ran overnight is
 * the difference between a reconnect and rebuilding the page.
 *
 * The server ends a stint every few minutes on purpose and says `again` when it
 * does. That is the same path a dropped connection takes, which is the point of
 * doing it: a recovery path that only runs when something has gone wrong is one
 * nobody finds out is broken until the night it is needed.
 *
 * @param from the newest event id the page already holds, or '0' for a page
 *   holding none. A page that has just drawn the log so far passes the highest
 *   of what it drew and is given only what came after.
 */
export function watchTask(id: string, from: string, handlers: TaskWatchHandlers): () => void {
  const stopper = new AbortController();
  let cursor = from;
  let stopped = false;
  /*
   * Out of sight, the page lets go of its stream (see session/visibility) and
   * asks again from its cursor when looked at, which is the reconnect it
   * already makes after a drop: nothing it missed is lost.
   */
  let streaming: AbortController | null = null;
  let away = false;
  let back: (() => void) | null = null;
  const stopLooking = whileLookedAt(
    () => {
      away = true;
      streaming?.abort();
    },
    () => {
      away = false;
      back?.();
    },
  );

  async function stint(): Promise<'again' | 'ended'> {
    streaming = new AbortController();
    const ended = () => streaming?.abort();
    stopper.signal.addEventListener('abort', ended, { once: true });
    const response = await fetch(`/api/tasks/${id}/stream?after=${encodeURIComponent(cursor)}`, {
      credentials: 'same-origin',
      headers: { Accept: 'text/event-stream' },
      signal: streaming.signal,
    });

    let ending: 'again' | 'ended' = 'again';
    await readEventStream(response, (frame) => {
      if (frame.event === 'step') {
        const step = payloadOf<TaskStep>(frame);
        if (step === null) return;
        /*
         * The cursor moves on the frame's id, and only forwards. A call is sent
         * once when it is made and again when its tool answers, so the second
         * frame carries an id the page has already passed - and a cursor that
         * followed it would ask the server for everything since, all over again.
         */
        if (frame.id !== null && Number(frame.id) > Number(cursor)) cursor = frame.id;
        handlers.onStep(step);
      } else if (frame.event === 'state') {
        const task = payloadOf<Task>(frame);
        if (task !== null) handlers.onTask(task);
      } else if (frame.event === 'end') {
        ending = 'ended';
      }
      // `again` needs nothing done to it: the stream is about to close and the
      // loop below opens the next one, which is what it was announcing.
    });
    return ending;
  }

  void (async () => {
    for (;;) {
      if (stopped) return;
      if (away) {
        await new Promise<void>((wake) => {
          back = wake;
        });
        back = null;
        continue;
      }
      try {
        handlers.onWatching('live');
        const ending = await stint();
        if (stopped) return;
        if (away) continue;
        if (ending === 'ended') {
          handlers.onWatching('ended');
          return;
        }
      } catch (cause: unknown) {
        if (stopped) return;
        // Let go of because the page went out of sight: wait to be looked at.
        if (cause instanceof DOMException && cause.name === 'AbortError') {
          if (away) continue;
          return;
        }
        /*
         * Anything else — the server restarting, a network that went away, a
         * proxy that closed it — is the same thing and is answered the same way.
         * There is nothing to report, because nothing is lost: the cursor says
         * what is still owed and the next attempt asks for exactly that.
         */
        handlers.onWatching('returning');
        await new Promise((wake) => {
          window.setTimeout(wake, RETURN_AFTER_MS);
        });
      }
    }
  })();

  return () => {
    stopped = true;
    stopLooking();
    back?.();
    stopper.abort();
    streaming?.abort();
  };
}
