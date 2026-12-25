import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';

import { setAgentEnabled } from '../../api/agents';
import { costAmount, startChat, tokensSpent } from '../../api/chat';
import { fetchWorkspace } from '../../api/workspaces';
import { fetchLlmSessionEvents, fetchSessionScratchpad, fetchSessionScratchpads } from '../../api/llmSessions';
import type { LlmSessionEvent, SessionScratchpad, SessionScratchpadContent } from '../../api/llmSessions';
import type { SessionUser } from '../../api/session';
import {
  answerTaskRequest,
  approveTaskRequest,
  asked,
  fetchTask,
  lastStep,
  openRequest,
  refuseTaskRequest,
  sendTaskMessage,
  stopTask,
  taskState,
  taskStateLabel,
  queuedLine,
  turnInProgress,
  watchTask,
  workedTime,
  carriedOnText,
} from '../../api/tasks';
import type { Task, TaskStep, TaskWatchState } from '../../api/tasks';
import { timeAgo } from '../../api/tools';
import { isPageActive, readNotificationsFor } from '../../api/notifications';
import { AppShell } from '../../components/AppShell';
import { AutoRefresh } from '../../components/AutoRefresh';
import { CallLine } from '../../components/CallLine';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DeleteTaskDialog } from '../../components/DeleteTaskDialog';
import { FieldHint } from '../../components/FieldHint';
import { effortLabel } from '../../components/ModelForm';
import { Loader } from '../../components/Loader';
import { TaskProgress } from '../../components/TaskProgress';
import { Markdown } from '../../components/Markdown';
import { Thinking } from '../../components/Thinking';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { shellUser } from '../../session/user';
import styles from './TaskPage.module.css';
import { t, tf } from '../../i18n';
import { zoned } from '../../session/timeZone';

export interface TaskPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/**
 * How much of the session to draw before following it.
 *
 * The *newest* of it, which is the half that matters and was the other way
 * round: a task that ran overnight has thousands of lines and the first hundred
 * of them are the part that stopped being interesting hours ago. It is also what
 * makes the cursor right — the stream is asked for everything after the newest
 * line drawn, so drawing the oldest ones would mean asking for the whole night
 * again.
 *
 * A hundred because that is what the server will give: `llmSessionEvents` caps a
 * page there, so the two hundred this used to ask for was a hundred that read
 * like a decision.
 */
const LOG_SIZE = 100;

/** Where the task log's Auto scroll switch is remembered, per browser. */
const FOLLOW_KEY = 'orknux.taskLog.follow';

/** What the page says it is doing, in one word. */
const WATCHING_LABEL: Record<TaskWatchState, string> = {
  live: 'Live',
  returning: 'Reconnecting',
  ended: 'Finished',
};

/** The states that mean nothing further will happen. */
const OVER: Task['status'][] = ['DONE', 'FAILED', 'STOPPED'];

/**
 * One task, watched as it is worked on.
 *
 * A session view rather than a table that reloads. Each step appears when it
 * happens, a tool call is named the moment it is made and fills in with what
 * came back when the tool answers, and the state — working, needs you, done,
 * failed — is on the page the instant it changes. Nothing here waits on a
 * refresh, and for as long as the stream is up nothing needs one.
 *
 * **The timer is the fallback, not the mechanism.** A stream can stop without
 * saying so — a proxy that idles a connection out, a laptop that slept, a
 * network that came back on a different address — and what that looks like from
 * the reader's side is a task that has simply gone quiet, which is also what a
 * model thinking for four minutes looks like. So the same interval control the
 * run and audit screens carry is offered here, defaulting to Off and sharing
 * their setting. It asks the two queries the page opened with; it does not
 * touch the connection, and it is not offered on a task that has finished,
 * which cannot change again.
 *
 * **And it reads the same afterwards.** Nothing here is kept only in the
 * stream. What is drawn is the task's LLM session, which every agent in this
 * application writes into and which was already durable before any of this —
 * so somebody opening a task that finished last week gets the same account,
 * assembled the same way, with the live part simply having nothing left to add.
 * That is also the answer to two people watching at once: they are two cursors
 * over one log rather than two halves of one connection, and neither can be too
 * late for anything.
 */
/**
 * As much of a task's name as a tab can show.
 *
 * Long enough to tell two tasks apart and short enough that the product name
 * after it survives - which is the half somebody with a dozen tabs open is
 * reading. Cut on a word where there is one nearby, because a tab ending
 * mid-syllable reads as a fault rather than as a cut.
 */
function excerpt(title: string): string {
  const cut = title.trim();
  if (cut.length <= 44) return cut;
  const space = cut.lastIndexOf(' ', 44);
  return `${cut.slice(0, space > 24 ? space : 44).trimEnd()}…`;
}

/**
 * What a task has spent, in the words the chat's line uses: "19,383,678 tokens
 * (16,299,530 cached) · $0.83". The money only where a model carried a price -
 * an unpriced run says its tokens and no "$0" - with a "+" where some of its
 * calls had none. Null before anything was spent.
 */
function spentLine(spent: Task['spent']): string | null {
  if (spent == null) return null;
  const tokens = tokensSpent(spent.inputTokens + spent.outputTokens, spent.cachedInputTokens);
  if (tokens === null) return null;
  const cost = spent.cost !== null && Number(spent.cost) > 0 ? costAmount(Number(spent.cost)) : null;
  return cost === null ? tokens : `${tokens} · ${cost}${spent.partlyUnpriced ? '+' : ''}`;
}

export function TaskPage({ session, onSignOut }: TaskPageProps) {
  const { workspaceId = '', taskId = '' } = useParams();
  const navigate = useNavigate();
  /*
   * The list's filters, as the list handed them over when a row was opened.
   * The back link used to name the bare list and so reset State and Doing it to
   * All, while the browser's own Back kept them - two ways back that disagreed
   * about where back was. Absent where the task was reached some other way.
   */
  const listSearch = (useLocation().state as { listSearch?: unknown } | null)?.listSearch;
  const backTo = `/workspace/${workspaceId}/tasks${typeof listSearch === 'string' && listSearch !== '' ? `?${listSearch}` : ''}`;
  /** Whether this workspace shows what a session has cost - the session page's own switch. */
  const [costShown, setCostShown] = useState(true);
  useEffect(() => {
    if (workspaceId === '') return;
    fetchWorkspace(workspaceId)
      .then((found) => setCostShown(found?.sessionCostShown ?? true))
      .catch(() => setCostShown(true));
  }, [workspaceId]);
  /** Continue in chat asked about: the chat writes into the task's session, which the workspace reads. */
  /** The message box, so a sent message's lines give their height back. */
  const messageBox = useRef<HTMLTextAreaElement>(null);
  const [askContinue, setAskContinue] = useState(false);
  /** Delete asked about. */
  const [deleting, setDeleting] = useState(false);
  const [continueError, setContinueError] = useState<string | null>(null);

  const [task, setTask] = useState<Task | null>(null);
  const [log, setLog] = useState<LlmSessionEvent[]>([]);
  /**
   * Newest first unless somebody flips it, the way a session's transcript is
   * drawn. The log itself stays oldest first, which is what the stream merges
   * into by id; only the drawing turns it round.
   */
  const [oldestFirst, setOldestFirst] = useState(false);
  /*
   * Auto scroll: each entry that arrives is scrolled into view - at the bottom when
   * the oldest is first, at the top of the log when the newest is. Its own switch,
   * off until pressed, and remembered, because scrolling a page somebody is reading
   * is only welcome when they asked for it.
   */
  const [follow, setFollowState] = useState<boolean>(() => {
    try { return window.localStorage.getItem(FOLLOW_KEY) === 'on'; } catch { return false; }
  });
  const setFollow = useCallback((next: (was: boolean) => boolean) => {
    setFollowState((was) => {
      const now = next(was);
      try { window.localStorage.setItem(FOLLOW_KEY, now ? 'on' : 'off'); } catch { /* private window */ }
      return now;
    });
  }, []);
  const newestId = log.length === 0 ? null : log[log.length - 1].id;
  useEffect(() => {
    if (!follow || newestId === null) return;
    const line = document.querySelector(`[data-testid="task-log"] [data-id="${newestId}"]`);
    line?.scrollIntoView({ block: oldestFirst ? 'end' : 'start', behavior: 'smooth' });
  }, [follow, newestId, oldestFirst]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  const [deciding, setDeciding] = useState(false);
  const [decideError, setDecideError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  // Switching the task's agent back on from here; see the paused line in the header. #40.
  const [switchingOn, setSwitchingOn] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [watching, setWatching] = useState<TaskWatchState>('live');
  /**
   * A clock for the header's "last step … ago", and nothing else.
   *
   * The task that most needs that line to move is the one nothing arrives for:
   * a stuck task sends no steps and no state, so without this it would go on
   * reading "just now" for as long as the page stayed open. #42.
   */
  const [, setNow] = useState(0);
  const going = task !== null && !OVER.includes(task.status);
  useEffect(() => {
    if (!going) return undefined;
    const clock = window.setInterval(() => setNow((ticks) => ticks + 1), 15_000);
    return () => window.clearInterval(clock);
  }, [going]);
  /** How many times the timer has asked, which the scratchpads follow as well. */
  const [refreshes, setRefreshes] = useState(0);

  /**
   * The newest line drawn, which is where following starts.
   *
   * A ref and not state on purpose: the stream is opened once, in an effect that
   * must not be torn down and rebuilt every time a line arrives — which is what
   * putting the cursor in state would do, and it would reconnect on every step.
   */
  const cursor = useRef('0');

  /** One tick at a time, so a slow answer does not have another sent after it. */
  const pulling = useRef(false);

  /**
   * The task and the tail of its log, fetched.
   *
   * @param afresh whether what arrives replaces what is held or is merged into
   *   it. Opening a task replaces — the lines on screen belong to whichever task
   *   was open before, and keeping them would draw two tasks as one. A refresh
   *   merges, because the stream is writing into the same list at the same time
   *   and a replacement drops whatever arrived between the fetch going out and
   *   its answer coming back. For the same reason the cursor only ever moves
   *   forward here: a fetch that answers late must not wind following back to
   *   where the page was a moment ago and replay it.
   */
  /** Bumped by a decision made on this page, so a refresh read before it is not drawn over it. */
  const changedHere = useRef(0);
  const loadedTaskId = task?.id ?? null;
  const taskUpdateSignal = task === null
    ? ''
    : `${task.status}:${task.turnsSpent}:${task.requests.length}:${task.finishedAt ?? ''}:${log.length}`;
  useEffect(() => {
    if (loadedTaskId === null) return;
    const flush = () => {
      if (!isPageActive()) return;
      void readNotificationsFor({ workspaceId, taskId: loadedTaskId }).catch(() => undefined);
    };
    flush();
    window.addEventListener('focus', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('focus', flush);
      document.removeEventListener('visibilitychange', flush);
    };
  }, [workspaceId, loadedTaskId, taskUpdateSignal]);

  const pull = useCallback(async (afresh: boolean) => {
    if (taskId === '' || pulling.current) return;
    pulling.current = true;
    const asOf = changedHere.current;
    try {
      const found = await fetchTask(taskId);
      // Read before somebody approved, refused or answered on this page: it holds the
      // request they just settled, and drawing it brought the card back for a moment.
      if (asOf !== changedHere.current) return;
      setTask(found);
      setError(null);
      if (found?.sessionId != null) {
        // Newest first and turned round, so what is drawn is the tail of the
        // session rather than its opening.
        const page = await fetchLlmSessionEvents(found.sessionId, {
          size: LOG_SIZE,
          ascending: false,
        });
        const lines = [...page.content].reverse();
        setLog((held) => (afresh ? lines : lines.reduce(merged, held)));
        const newest = lines.reduce(
          (highest, line) => (Number(line.id) > Number(highest) ? line.id : highest),
          '0',
        );
        if (afresh || Number(newest) > Number(cursor.current)) cursor.current = newest;
      } else if (afresh) {
        setLog([]);
        cursor.current = '0';
      }
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : t('Could not load the task.'));
    } finally {
      pulling.current = false;
    }
  }, [taskId]);

  const load = useCallback(async () => {
    if (taskId === '') return;
    setLoading(true);
    try {
      await pull(true);
    } finally {
      setLoading(false);
    }
  }, [taskId, pull]);

  /**
   * The timer's road in, which is [pull] and deliberately not [load].
   *
   * `load` raises the loading flag, and the effect that follows the task is
   * keyed on that flag — so wiring the timer to it would tear the connection
   * down and open another one every few seconds, which is the one shape worse
   * than polling. This leaves the stream where it is and asks the same two
   * queries beside it.
   */
  const refresh = useCallback(() => {
    void pull(false);
    setRefreshes((count) => count + 1);
  }, [pull]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Follows the task, once there is something to follow from.
   *
   * Keyed on the task, the loading flag and the session, and deliberately on
   * nothing else. The cursor and the log are what the stream *writes*, so
   * listing either here would tear the connection down and open another on every
   * line that arrived — a reconnect per step, which is the one shape worse than
   * polling.
   */
  const sessionId = task?.sessionId ?? null;
  const running = task !== null && !OVER.includes(task.status);
  useEffect(() => {
    if (taskId === '' || loading || sessionId === null) return;
    return watchTask(taskId, cursor.current, {
      onStep: (step) => setLog((held) => merged(held, step)),
      onTask: setTask,
      onWatching: setWatching,
    });
    /*
     * `running` is in here and nothing else new is, for one case: a finished
     * task asked to carry on. The server sets it working again and the answer
     * to that mutation is the task, so the page knows before any stream does -
     * and the stream that was open had already ended, because the task had. Key
     * it on the task alone and the page would sit on a task that is working
     * with nothing arriving until somebody reloaded.
     *
     * It is a boolean over the status rather than the status itself, which
     * changes on every park and unpark and would reconnect for each.
     */
  }, [taskId, loading, sessionId, running]);

  const waiting = task === null ? null : openRequest(task);
  const over = task !== null && OVER.includes(task.status);
  /** Waiting for the person: nothing is writing into its session, so it may be carried on in chat - stopped first. */
  const waitingForYou = task !== null && task.status === 'WAITING';
  /** What has been said to it and not yet put in front of the agent. */
  const unread = task === null ? [] : task.messages.filter((one) => one.readAt === null);

  async function decide(what: () => Promise<Task>) {
    if (deciding) return;
    setDeciding(true);
    setDecideError(null);
    changedHere.current += 1;
    try {
      const settled = await what();
      changedHere.current += 1;
      setTask(settled);
      setAnswer('');
    } catch (cause: unknown) {
      setDecideError(cause instanceof Error ? cause.message : t('That could not be done.'));
    } finally {
      setDeciding(false);
    }
  }

  /**
   * Says something to a task that nobody stopped.
   *
   * Its own handler rather than [decide]'s, and its own error beside it, for one
   * reason: on a parked task both boxes are on screen at once. Sharing the
   * refusal would print "that could not be done" under the question the agent
   * asked when what failed was a message about something else entirely, and
   * sharing the clearing would empty a half-typed answer.
   *
   * What was typed survives a refusal. Somebody whose message was refused
   * because the task finished a second earlier has somewhere else to put those
   * words, and retyping them is a second chance to lose them.
   */
  /**
   * Switches the task's agent back on, from the line that says it is off.
   *
   * The agent's own switch, pressed from where its being off is in the way.
   * The task is read again afterwards rather than waited for: the server sets
   * it going at once, and the stream carries what it does next.
   */
  async function switchOn() {
    const agentId = task?.paused?.agentId ?? null;
    if (switchingOn || task === null || agentId === null) return;
    setSwitchingOn(true);
    setSwitchError(null);
    try {
      await setAgentEnabled(agentId, true);
      const now = await fetchTask(task.id);
      if (now !== null) setTask(now);
    } catch (cause: unknown) {
      setSwitchError(cause instanceof Error ? cause.message : t('It could not be switched on.'));
    } finally {
      setSwitchingOn(false);
    }
  }

  async function say() {
    const words = message.trim();
    if (sending || task === null || words === '') return;
    setSending(true);
    setSendError(null);
    try {
      // The answer is the task as it now stands, which for a finished one is a
      // task that is working again - so the page turns back into the live view
      // without being reloaded, and the effect below reopens the stream.
      setTask(await sendTaskMessage(task.id, words));
      setMessage('');
      if (messageBox.current !== null) messageBox.current.style.height = '';
    } catch (cause: unknown) {
      setSendError(cause instanceof Error ? cause.message : t('That could not be said.'));
    } finally {
      setSending(false);
    }
  }

  return (
    <AppShell
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      /*
        The tab says what kind of page this is and which one of them.
        
        The name alone was not enough: a task is named after the first line of
        its prompt, so a tab reading "Write me a poem about the Lord of the
        Rings" could as easily have been a chat, an issue or a note - the one
        thing it did not say was that it was a task. An issue has `#12` doing
        that work; a task has nothing of its own, so the word does it.

        Cut, because a prompt is as long as somebody felt like typing and a tab
        shows about thirty characters before the strip cuts it for us.
      */
      title={task === null ? undefined : `${t('Task')}: ${excerpt(task.title)}`}
      sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
    >
      <header className={styles.titleHeader}>
        <Link className={styles.back} to={backTo} data-testid="task-back">{t('← Tasks')}</Link>
        <h1 className={styles.title}>{task?.title ?? 'Task'}</h1>
        {task !== null && (
          <p className={styles.subtitle}>
            <span className={styles.state} data-state={taskState(task)} data-testid="task-state">
              {taskStateLabel(task)}
            </span>
            {task.progressPercent != null && <> {' · '} <TaskProgress task={task} /></>}
            {' · '}
            {task.agentName ?? 'a model'}
            {' · '}
            {/*
              The two budgets that can end a task, each with the (?) that says
              where its ceiling came from.

              A bare fraction says what the ceiling is and nothing about who
              chose it — which is how "why 40 turns, is it configurable?" came
              to be asked twice about a number that has been configurable all
              along. The working-time budget was not drawn at all, which is
              worse than bare: a task can stop for having spent it and the page
              gave no sign the allowance existed.
            */}
            <span className={styles.labelWithHint}>
              <span data-testid="task-turns">
                {task.turnsSpent}/{task.turnsAllowed} turns
              </span>
              <FieldHint label={t('Turns')}>
                {t('One turn is one exchange with the model — what it says back, and any tools it runs on the way. The ceiling is the installation’s, set by')}{' '}
                <code>ORKNUX_TASK_MAX_TURNS</code>{' '}
                {t('and copied onto the task when it starts, so changing it later cannot move the goalposts under a task already running.')}
              </FieldHint>
            </span>
            {/*
              What it is doing now. The fraction above is finished turns, and a
              first turn can be an hour of rounds - "0/5000" is what a task hard
              at work and a stuck one both read. #42.
            */}
            {turnInProgress(task) !== null && (
              <>
                {' · '}
                <span data-testid="task-turn">{turnInProgress(task)}</span>
              </>
            )}
            {' · '}
            <span className={styles.labelWithHint}>
              <span data-testid="task-worked">
                {workedTime(task.workedSeconds)} of {workedTime(task.secondsAllowed)}
              </span>
              <FieldHint label={t('Working time')}>
                {t('Time the agent spent actually working. Time parked waiting for somebody to answer counts for none of it. The allowance is the installation’s, set by')}{' '}
                <code>ORKNUX_TASK_WORKING_TIME</code>{' '}
                {t('and copied onto the task when it starts, the same way the turn ceiling is.')}
              </FieldHint>
            </span>
            {/* The level it was started at, which is the one it ends at; `default` is a model nobody set one for. #149. */}
            {task.reasoningEffort !== null && task.reasoningEffort !== 'default' && (
              <span data-testid="task-level"> · {tf('Reasoning effort: {level}', { level: effortLabel(task.reasoningEffort) })}</span>
            )}
            {carriedOnText(task) !== null && <span data-testid="task-carried-on"> · {carriedOnText(task)}</span>}
            {task.startedAt !== null && ` · started ${timeAgo(task.startedAt)}`}
            {/*
              The last line of its log, which the stream may hold before the
              task's own answer says so - not when it started, which is the
              same for a task at work and one that stopped moving an hour ago.
            */}
            {lastStep(task, log.length > 0 ? log[log.length - 1].at : null) !== null && (
              <>
                {' · '}
                <span data-testid="task-last-step">
                  {lastStep(task, log.length > 0 ? log[log.length - 1].at : null)}
                </span>
              </>
            )}
            {/*
              What it has cost so far, beside what it has spent in turns and
              time - the stream's state frames carry it as it moves, and the
              timer's refresh reads it again.
            */}
            {costShown && spentLine(task.spent) !== null && (
              <>
                {' · '}
                <span data-testid="task-spent">{spentLine(task.spent)}</span>
              </>
            )}
            {task.sessionId !== null && (
              <>
                {' · '}
                <Link
                  className={styles.sessionLink}
                  to={`/workspace/${workspaceId}/sessions/${task.sessionId}`}
                  data-testid="task-session"
                >
                  {tf('Session #{id}', { id: String(task.sessionId) })}
                </Link>
                {' '}
                {/*
                  The session page's Continue in chat, from here: a chat bound to
                  the task's session, holding what was already said and writing
                  what is said next back into it. Only once the task has stopped -
                  the chat is seeded from the session when it opens and a task
                  still working would go on writing into the same session beside
                  it, two conversations in one transcript.
                */}
                <button
                  type="button"
                  className={styles.continue}
                  data-testid="task-continue"
                  disabled={!over && !waitingForYou}
                  title={
                    over
                      ? undefined
                      : waitingForYou
                        ? t('Stops the task, then carries its conversation on in a chat.')
                        : t('Available once the task has stopped. Until then, say something to it below.')
                  }
                  onClick={() => setAskContinue(true)}
                >
                  {t('Continue in chat')}
                </button>
              </>
            )}
            {over && (
              <>
                {' · '}
                {/*
                  Only once the task has ended: a task still working is stopped
                  first, and the server refuses it in words if asked anyway.
                */}
                <button
                  type="button"
                  className={styles.continue}
                  data-testid="task-delete"
                  onClick={() => setDeleting(true)}
                >
                  {t('Delete')}
                </button>
              </>
            )}
          </p>
        )}
        {/*
          Why nothing is happening, where the reason is not this task's own:
          its agent switched off, its model switched off or out of reach. Issue
          #40 - the header read Working over a task whose agent had been
          switched off an hour before, and nothing on the page said so. With
          the way out beside it: the agent's switch, and its settings.
        */}
        {task !== null && !over && (task.paused ?? null) !== null && (
          <p className={styles.paused} data-testid="task-paused" data-pause={task.paused?.kind}>
            <span data-testid="task-paused-reason">
              {t('Paused')} - {task.paused?.reason}
            </span>
            {task.paused?.kind === 'AGENT_OFF' && task.paused.agentId !== null && (
              <>
                <Link
                  className={styles.pausedLink}
                  to={`/workspace/${workspaceId}/agents/${task.paused.agentId}/settings`}
                  data-testid="task-paused-agent"
                >
                  {t('Agent settings')}
                </Link>
                <button
                  type="button"
                  className={styles.continue}
                  data-testid="task-switch-on"
                  disabled={switchingOn}
                  onClick={() => void switchOn()}
                >
                  {switchingOn ? t('Switching on…') : t('Switch it on')}
                </button>
              </>
            )}
            {task.paused?.kind !== 'AGENT_OFF' && task.paused?.modelId != null && (
              <Link
                className={styles.pausedLink}
                to={`/workspace/${workspaceId}/models/${task.paused.modelId}`}
                data-testid="task-paused-model"
              >
                {t('Model settings')}
              </Link>
            )}
            {switchError !== null && (
              <span className={styles.pausedError} role="alert">
                {switchError}
              </span>
            )}
          </p>
        )}
        {task !== null && queuedLine(task) !== null && (
          <p className={styles.queuedWhy} data-testid="task-queued-why">
            {queuedLine(task)}
          </p>
        )}
        {continueError !== null && (
          <p className={`${styles.notice} ${styles.noticeError}`} role="alert">
            {continueError}
          </p>
        )}
      </header>

      {loading && task === null && (
        <p className={styles.notice}>
          <Loader />
        </p>
      )}
      {error !== null && (
        <p className={`${styles.notice} ${styles.noticeError}`} role="alert">
          {error}
        </p>
      )}

      {/*
        A task deleted from another window, or the link from an issue's comment
        after the task is gone, reads as removed rather than as an error.
      */}
      {task === null && !loading && error === null && (
        <p className={styles.notice} data-testid="task-removed">
          {t('This task was removed. The issue it came from keeps its comments.')}
        </p>
      )}

      {task !== null && (
        <>
          <section className={styles.card}>
            <div className={styles.cardHead}>
              <span className={styles.label}>{t('Prompt')}</span>
              <span className={styles.headRight}>
                {!over && (
                  <button
                    type="button"
                    className={styles.stop}
                    onClick={() => void decide(() => stopTask(task.id))}
                  >{t('Stop')}</button>
                )}
              </span>
            </div>
            {/* Drawn as Markdown, as the issue it often comes from is: a prompt written there with
                headings, lists and **bold** read as its source here. */}
            <div className={styles.prompt} data-testid="task-prompt"><Markdown issuesIn={workspaceId}>{task.prompt}</Markdown></div>
          </section>

          {/*
            What it stopped for, right under the prompt, because it is the only
            thing on this page anybody has to do something about. A parked task
            does nothing at all until somebody decides.
          */}
          {waiting !== null && (
            <section className={styles.asking} data-testid="task-waiting">
              <p className={styles.askingHead}>
                <span className={styles.labelWithHint}>
                  {waiting.kind === 'PERMISSION'
                    ? `It needs ${asked(waiting)} to go on.`
                    : t('It has a question.')}
                  <FieldHint label={t('What a task is waiting for')}>
                    {waiting.kind === 'PERMISSION' ? (
                      <>
                        Approving gives this <strong>{t('one task')}</strong> the one thing it named, for as
                        long as the task runs. It does not change what the agent may do anywhere
                        else, and it is recorded against your name. Refusing lets the task carry on
                        without it, or stop and say what it could not do.
                      </>
                    ) : (
                      <>
                        The agent cannot sensibly go on until it is told this — most often because
                        the prompt did not say where what it is producing should end up. What you
                        write goes to it as the next thing said, and it carries on from there.
                      </>
                    )}
                  </FieldHint>
                </span>
              </p>
              {/*
                What the agent wrote, so markdown - links, bold, code and lists
                drawn rather than shown as the asterisks it typed.
              */}
              <div className={styles.asks} data-testid="task-asks">
                <Markdown issuesIn={workspaceId}>{waiting.asks}</Markdown>
              </div>

              {/*
                How long it will stand here, which is the one thing a parked
                task's page could not say. A task waiting for a person does
                nothing at all until it is answered and is given up on in the
                end — and a deadline nobody is shown is a task that vanishes
                for a reason its own page never mentioned.

                Two words and a date, deliberately: the sentence explaining the
                deadline belongs behind the (?), not printed under it.
              */}
              {task.waitingUntil !== null && (
                <p className={styles.patience} data-testid="task-patience">
                  <span className={styles.labelWithHint}>
                    <span>
                      {t('Waits until')}{' '}
                      {new Date(task.waitingUntil).toLocaleString(undefined, zoned())}
                    </span>
                    <FieldHint label={t('How long it waits')}>
                      {t('A task that has stopped to ask does nothing at all until somebody answers, so it is not left standing for ever. How long it waits is the installation’s, set by')}{' '}
                      <code>ORKNUX_TASK_PATIENCE</code>{' '}
                      {t('and counted from when it asked. Answering it now clears the deadline.')}
                    </FieldHint>
                  </span>
                </p>
              )}

              {waiting.kind === 'PERMISSION' ? (
                <div className={styles.askingRow}>
                  <button
                    type="button"
                    className={styles.approve}
                    disabled={deciding}
                    onClick={() => void decide(() => approveTaskRequest(waiting.id))}
                  >{t('Approve')}</button>
                  <button
                    type="button"
                    className={styles.refuse}
                    disabled={deciding}
                    onClick={() => void decide(() => refuseTaskRequest(waiting.id))}
                  >{t('Refuse')}</button>
                </div>
              ) : (
                <div className={styles.askingRow}>
                  <input
                    className={styles.answer}
                    type="text"
                    placeholder={t('Answer it…')}
                    aria-label={t('Answer the task')}
                    value={answer}
                    onChange={(event) => setAnswer(event.target.value)}
                  />
                  <button
                    type="button"
                    className={styles.approve}
                    disabled={deciding || answer.trim() === ''}
                    onClick={() => void decide(() => answerTaskRequest(waiting.id, answer.trim()))}
                  >{t('Answer')}</button>
                </div>
              )}

              {decideError !== null && (
                <p className={styles.startError} role="alert">
                  {decideError}
                </p>
              )}
            </section>
          )}

          {/*
            Saying something to a task nobody stopped.

            Under what it is waiting for and above what it is doing, which is
            where it belongs in the order of the page: a parked task has one
            thing somebody must decide and this is not it, and a message is
            about the work below rather than about the prompt above.

            Offered whether the task is going or over, and it means something
            different in each - which is why the words change and the control
            does not.

            While it works it changes what is being produced. Afterwards it sets
            the task going again on the same session, so "make the third stanza
            shorter" is this piece of work continued rather than a new task that
            has to be told the whole job by somebody who just watched it be
            done. The box used to be hidden here, and starting again from
            nothing was the only route.

            What was said outlives either. A message that was never read stays
            on screen after the task ends, because the alternative is what
            happened on task 30: somebody's correction disappeared with the card
            and left no sign anywhere that it had been typed.
          */}
          <section className={styles.card} data-testid="task-message">
              <div className={styles.cardHead}>
                <span className={styles.labelWithHint}>
                  <span className={styles.label}>{over ? t('Ask it to carry on') : t('Say something')}</span>
                  <FieldHint label={over ? t('Asking a finished task for more') : t('Talking to a task while it works')}>
                    {over
                      ? t('It starts working again on the same task, with everything it already knows — the turn and time allowances start over, and the outcome it wrote is replaced by the next one.')
                      : t('The agent picks this up between the tools it is running, so a correction reaches it within seconds rather than at the end of the turn, and a task cannot finish while something said to it is still unread.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.askingRow}>
                {/*
                  A box that takes lines, as the chat's does: Enter sends, Shift+Enter starts a new line,
                  and it grows with what is written up to a few lines before it scrolls.
                */}
                <textarea
                  ref={messageBox}
                  className={`${styles.answer} ${styles.messageBox}`}
                  rows={1}
                  data-testid="task-message-box"
                  placeholder={over ? t('Ask for a change…') : t('Change what it is doing…')}
                  aria-label={t('Say something to the task')}
                  value={message}
                  onChange={(event) => {
                    setMessage(event.target.value);
                    const box = event.target;
                    box.style.height = 'auto';
                    box.style.height = `${Math.min(box.scrollHeight, 200)}px`;
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      void say();
                    }
                  }}
                />
                {/* The word says what pressing it does, which on a task that is
                    over is not "send" - it sets the work going again. */}
                <button
                  type="button"
                  className={styles.approve}
                  data-testid="task-message-send"
                  disabled={sending || message.trim() === ''}
                  onClick={() => void say()}
                >{over ? t('Carry on') : t('Send')}</button>
              </div>

              {/*
                What has been said and not yet read, which is the state of the
                thing being looked at rather than an explanation of it. A
                message is read at a turn boundary or when the agent tries to
                finish, whichever comes first, and a turn is minutes - so a page
                that drew it as delivered the moment it was sent would be
                telling somebody their correction had landed when it had not.
                Once it is read it is in the log below, under their name, and
                drops off here.

                On a task that is over it is the record that it never landed at
                all, which is the one thing worth saying about it.
              */}
              {unread.length > 0 && (
                <ul className={styles.pending} data-testid="task-message-pending">
                  {unread.map((one) => (
                    <li key={one.id} className={styles.pendingLine}>
                      <span className={styles.pendingBody}>{one.body}</span>
                      <span className={styles.pendingState}>
                        {over ? t('never read — the task ended first') : t('not read yet')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {sendError !== null && (
                <p className={styles.startError} role="alert">
                  {sendError}
                </p>
              )}
          </section>

          <section className={styles.card} data-testid="task-log">
            <div className={styles.cardHead}>
              <span className={styles.label}>{t('What it is doing')}</span>
              <span className={styles.headRight}>
                {/*
                  An ended task says how it ended, in the list's colours: every
                  ending read "Finished" in green, so a task somebody stopped
                  looked like one that had done its work.
                */}
                <span
                  className={styles.watching}
                  data-testid="task-watching"
                  data-watching={over ? 'ended' : watching}
                  data-state={task?.status}
                >
                  {over ? (task.status === 'DONE' ? t(WATCHING_LABEL.ended) : t(taskStateLabel(task))) : t(WATCHING_LABEL[watching])}
                </span>
                {/*
                  Beside the word that says whether the stream is up, because
                  that is what it is a fallback for. A task that is over is not
                  going to change again, so the control goes rather than sitting
                  there offering to ask about it every five seconds.
                */}
                {!over && (
                  <span className={styles.autoRefresh}>
                    <AutoRefresh onRefresh={refresh} busy={loading} />
                  </span>
                )}
                <FieldHint label={t('How this page keeps up')}>
                  {t('Each step is sent as it is recorded, so nothing here waits on a refresh. If the connection drops the page comes back and asks for whatever it missed. Set an interval beside this for a stream that has gone quiet without saying so, and to keep a long task in view. A finished task reads the same, from the same record.')}
                </FieldHint>
                <span className={styles.muted} data-testid="task-log-count">
                  {log.length === 1 ? t('1 line') : tf('{count} lines', { count: log.length })}
                </span>
                <button
                  type="button"
                  className={follow ? styles.followOn : styles.follow}
                  onClick={() => setFollow((was) => !was)}
                  aria-pressed={follow}
                  title={follow ? t('Following the newest entry - press to stop') : t('Keep the newest entry in view as it arrives')}
                  data-testid="task-log-follow"
                >
                  {t('Auto scroll')}
                </button>
                <button
                  type="button"
                  className={styles.sortDirection}
                  onClick={() => setOldestFirst((was) => !was)}
                  title={oldestFirst ? t('Oldest first - press for newest first') : t('Newest first - press for oldest first')}
                  aria-label={oldestFirst ? t('Oldest first') : t('Newest first')}
                  data-task-log-order={oldestFirst ? 'oldest' : 'newest'}
                >
                  {oldestFirst ? '↑' : '↓'}
                </button>
              </span>
            </div>

            {log.length === 0 && <p className={styles.notice}>{t('Nothing has happened yet.')}</p>}

            {(oldestFirst ? log : [...log].reverse()).map((line) => (
              <div key={line.id} className={styles.line} data-kind={line.kind} data-id={line.id}>
                {line.kind === 'TOOL' ? (
                  <CallLine
                    actor={line.actor}
                    content={line.content ?? ''}
                    result={line.result}
                    when={timeAgo(line.at)}
                  />
                ) : line.kind === 'THINKING' ? (
                  /*
                    The same block the chat draws, and the same component.

                    Two differences, and both are about which page it is on.
                    The one being written is drawn open, because seeing the
                    model think *now* is what this page was asked for; every
                    earlier turn's is folded, because a task takes dozens of
                    turns and a page that drew all of them open would have the
                    work scrolled off the bottom.

                    And "still thinking" is the server's own answer — a line
                    with no duration on it — narrowed by whether the task is
                    over. A process that died mid-thought leaves a line that
                    never settled, and a finished task whose page said the model
                    was still thinking would be the one lie this screen must not
                    tell.
                  */
                  <Thinking
                    text={line.content ?? ''}
                    live={!over && line.millis === null}
                    millis={line.millis}
                    startOpen={!over && line.millis === null}
                  />
                ) : (
                  <>
                    <span className={styles.lineHead}>
                      <span className={styles.kind} data-kind={line.kind}>
                        {speakerFor(line, task)}
                      </span>
                      {line.kind !== 'AGENT' && <span className={styles.actor}>{line.actor}</span>}
                      <span className={styles.when}>{timeAgo(line.at)}</span>
                    </span>
                    {/*
                      The agent's setup, said as which agent on which model -
                      the whole snapshot is a page of JSON, and the session page
                      is where it opens. Issue #441.
                    */}
                    {line.content !== null && line.kind === 'AGENT_DETAILS' && (
                      <div className={styles.said}>
                        {/*
                          And the agent it names leads to the agent. A task is one
                          agent's conversation, so the link is the same one the
                          session page draws - the setup behind the name is a page
                          away rather than a search of the Agents list. Plain text
                          on a line written before the id was kept. Issue #454.
                        */}
                        {(() => {
                          const said = agentDetailsSummary(line.content);
                          return said.agentId === null ? (
                            said.text
                          ) : (
                            <Link
                              to={`/workspace/${workspaceId}/agents/${said.agentId}/settings`}
                              aria-label={t('Open the agent\'s definition')}
                              data-agent-details-link={said.agentId}
                            >
                              {said.text}
                            </Link>
                          );
                        })()}
                      </div>
                    )}
                    {line.content !== null && line.kind !== 'AGENT_DETAILS' && (
                      <div className={styles.said}>
                        <Markdown>{line.content}</Markdown>
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </section>

          {(task.outcome !== null || task.endedBecause !== null) && (
            <section className={styles.card} data-testid="task-outcome">
              <div className={styles.cardHead}>
                <span className={styles.label}>{t('Outcome')}</span>
                <span className={styles.muted}>{task.endedBecause}</span>
              </div>
              {task.outcome !== null && (
                <div className={styles.said}>
                  {/*
                   * Zoomable, unlike everywhere else a model's words are drawn.
                   * A task can draw a picture (#283) and the server shows every
                   * one it drew here, so this is the one place in the interface
                   * where what a model produced is a picture rather than an
                   * illustration of prose - in a card narrower than the picture.
                   */}
                  <Markdown zoomImages pictureLinks>{task.outcome}</Markdown>
                </div>
              )}
            </section>
          )}

          {/*
            What it wrote on the way, under what it said at the end. A task that
            made poem.html and turned it into a PDF showed the PDF and none of
            the page it came from. Issue #575.
          */}
          {task.sessionId !== null && (
            <TaskScratchpads
              workspaceId={workspaceId}
              // A string whichever road the task came by: the stream's frames carry
              // the id as a number and GraphQL as text, and a key that flips
              // between the two would close an open pad on every frame.
              sessionId={String(task.sessionId)}
              tick={`${refreshes}:${log.length}:${log.filter((line) => line.result !== null).length}`}
            />
          )}

          {task.grants.length > 0 && (
            <section className={styles.card}>
              <div className={styles.cardHead}>
                <span className={styles.label}>{t('Granted for this task')}</span>
              </div>
              {task.grants.map((grant) => (
                <p key={grant.id} className={styles.grant}>
                  {grant.capability.toLowerCase().replace('_', ' ')}
                  {grant.subject !== null && ` — ${grant.subject}`}
                  <span className={styles.muted}> by {grant.grantedBy}</span>
                </p>
              ))}
            </section>
          )}
        </>
      )}
      <ConfirmDialog
        subject={askContinue && task !== null ? task.title : null}
        kind="continueShared"
        onClose={() => setAskContinue(false)}
        onConfirm={async () => {
          if (task === null || task.sessionId === null) return;
          setContinueError(null);
          try {
            // A task waiting for its person is stopped first, so the chat is the only thing writing into the session.
            if (task.status === 'WAITING') await stopTask(task.id);
            // The agent is left for the server to read off the session, as the session page does.
            const chat = await startChat(workspaceId, task.title, undefined, String(task.sessionId));
            setAskContinue(false);
            navigate(`/chat/${chat.id}`);
          } catch (cause) {
            setAskContinue(false);
            setContinueError(cause instanceof Error ? cause.message : t('That conversation could not be continued.'));
          }
        }}
      />

      <DeleteTaskDialog
        task={deleting ? task : null}
        onClose={() => setDeleting(false)}
        onDeleted={() => {
          setDeleting(false);
          navigate(`/workspace/${workspaceId}/tasks`);
        }}
      />
    </AppShell>
  );
}

/** A byte count in the words a person reads, the way the session page says it. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/**
 * The task's scratchpads, read-only. Issue #575.
 *
 * The working files its agent kept in the session - the same list the session
 * page draws beside its transcript. Pressing one shows it here; changing it is
 * the session page's, which is where the editor, Save and Delete already are,
 * so this is a window onto the files rather than a second place to edit them.
 *
 * Asked again whenever `tick` moves: the page folds a step into it each time
 * one arrives or a tool answers, so a file the task has just written is listed
 * without a reload, and the pad that is open is read again with it.
 */
function TaskScratchpads({ workspaceId, sessionId, tick }: { workspaceId: string; sessionId: string; tick: string }) {
  const [pads, setPads] = useState<SessionScratchpad[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [content, setContent] = useState<SessionScratchpadContent | null>(null);
  const [padError, setPadError] = useState<string | null>(null);

  useEffect(() => {
    setOpen(null);
    setContent(null);
    setPads(null);
  }, [sessionId]);

  useEffect(() => {
    let current = true;
    // A burst of steps is one question, not one per step.
    const wait = window.setTimeout(() => {
      fetchSessionScratchpads(sessionId)
        .then((found) => {
          if (!current) return;
          setPads(found);
          setFailed(false);
        })
        .catch(() => {
          if (current) setFailed(true);
        });
    }, 300);
    return () => {
      current = false;
      window.clearTimeout(wait);
    };
  }, [sessionId, tick]);

  useEffect(() => {
    if (open === null) return;
    let current = true;
    fetchSessionScratchpad(sessionId, open)
      .then((found) => {
        if (!current) return;
        setContent(found);
        setPadError(found === null ? t('That scratchpad is no longer here.') : null);
      })
      .catch((cause: unknown) => {
        if (current) setPadError(cause instanceof Error ? cause.message : t('Could not open that scratchpad.'));
      });
    return () => {
      current = false;
    };
  }, [sessionId, open, tick]);

  return (
    <section className={styles.card} data-testid="task-scratchpads">
      <div className={styles.cardHead}>
        <span className={styles.label}>{t('Scratchpads')}</span>
        <Link className={styles.padEdit} to={`/workspace/${workspaceId}/sessions/${sessionId}`} data-task-scratchpad-edit="">
          {t('Edit in session')}
        </Link>
      </div>
      {failed && pads === null ? (
        <p className={styles.notice}>{t('Could not load the scratchpads.')}</p>
      ) : pads === null ? null : pads.length === 0 ? (
        <p className={styles.notice}>{t('It has not written any.')}</p>
      ) : (
        <ul className={styles.padList}>
          {pads.map((pad) => (
            <li key={pad.name}>
              <button
                type="button"
                className={pad.name === open ? `${styles.padRow} ${styles.padRowOpen}` : styles.padRow}
                aria-expanded={pad.name === open}
                data-task-scratchpad={pad.name}
                onClick={() => {
                  setContent(null);
                  setPadError(null);
                  setOpen((was) => (was === pad.name ? null : pad.name));
                }}
              >
                <span className={styles.padName}>{pad.name}</span>
                {pad.description !== null && pad.description !== '' && (
                  <span className={styles.padDescription}>{pad.description}</span>
                )}
                <span className={styles.padBytes}>{formatBytes(pad.bytes)}</span>
              </button>
              {pad.name === open && (
                padError !== null ? (
                  <p className={`${styles.notice} ${styles.noticeError}`} role="alert">{padError}</p>
                ) : content !== null && content.name === pad.name ? (
                  <pre className={styles.padContent} data-task-scratchpad-content={pad.name}>{content.content}</pre>
                ) : (
                  <p className={styles.notice}><Loader /></p>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Who a line is from, where the actor's own name is not the answer. */
const SPEAKER: Record<string, string> = {
  SYSTEM: 'Note',
  TOOL: 'Tool',
  AGENT: 'Agent',
  AGENT_DETAILS: 'Agent details',
};

/**
 * What a line of the log is called: who spoke it, in a word.
 *
 * A line from a person is something they *said*, and the task says which of the
 * three it was: an answered request keeps the words it was given, and the prompt
 * is what the task was started with, written into the log verbatim. Anything
 * else a person wrote is something they said.
 *
 * None of them is something the task asked, which is what every one of them was
 * called until issue #23 - `ASKED` beside an actor of `task`, so the page read as
 * the task having asked its own question, with the machinery's name where the
 * person's belongs. The server stopped signing their words `task` in the same
 * release; the name drawn beside these words is theirs now.
 */
function speakerFor(line: LlmSessionEvent | TaskStep, task: Task | null): string {
  if (line.kind === 'AGENT') return line.actor;
  if (line.kind === 'USER') {
    const said = line.content;
    if (task !== null && said !== null) {
      if (task.requests.some((one) => one.decision === 'ANSWERED' && one.answer === said)) return t('Answered');
      if (said === task.prompt) return t('Prompt');
    }
    return t('Said');
  }
  return SPEAKER[line.kind] ?? line.kind;
}

/**
 * An AGENT_DETAILS line's content, in the words this page draws it with.
 * Issue #441.
 *
 * The line carries the agent's whole setup as JSON, and the session page draws
 * that as a block that opens. A task is one agent's conversation, so what this
 * page wants from it is the one fact that could have changed between turns -
 * which agent, on which model - rather than a page of prompt rendered as
 * markdown. The session page has the rest. Falls back to the text where the
 * record cannot be read, so nothing is hidden.
 *
 * With the agent's id beside the words since #454, so the line can lead to the
 * agent. Null where the record is older than that or could not be read, and then
 * the summary is drawn as the plain text it always was.
 */
function agentDetailsSummary(content: string): { text: string; agentId: string | null } {
  try {
    const held = JSON.parse(content) as { agent?: unknown; model?: unknown; agentId?: unknown };
    const agent = typeof held.agent === 'string' ? held.agent : '';
    const model = typeof held.model === 'string' ? held.model : null;
    // A number in the JSON, which is what a URL needs as a string.
    const agentId = typeof held.agentId === 'number' ? String(held.agentId) : null;
    if (agent === '') return { text: content, agentId: null };
    return { text: model === null ? agent : `${agent} · ${model}`, agentId };
  } catch {
    return { text: content, agentId: null };
  }
}

/**
 * A line arriving, put where it belongs.
 *
 * Merged by id rather than appended, because the same id arrives more than once
 * by design: a call is sent the moment it is made, with nothing back from it,
 * and again when its tool answers, and a block of thinking is sent again every
 * time it has grown. Appending would draw the lookup twice — once running for
 * ever and once returned — and the reasoning once per frame that arrived.
 *
 * Sorted by id afterwards, and only by id. The clock cannot order these: a turn
 * writes its question, its calls and its answer inside the same millisecond, so
 * sorting on the time would leave one exchange in whatever order it happened to
 * be handed over in, and it would change between two renders.
 */
function merged(held: LlmSessionEvent[], step: TaskStep): LlmSessionEvent[] {
  const line: LlmSessionEvent = {
    id: step.id,
    kind: step.kind,
    actor: step.actor,
    content: step.content,
    result: step.result,
    millis: step.millis,
    at: step.at,
    // A step arrives as the stream sends it, without the resolved setup an
    // AGENT_DETAILS line carries on the session page; this page reads what it
    // needs out of the content instead. Issue #441.
    agentDetails: null,
  };
  const at = held.findIndex((seen) => seen.id === line.id);
  if (at !== -1) {
    const next = [...held];
    next[at] = line;
    return next;
  }
  return [...held, line].sort((one, other) => Number(one.id) - Number(other.id));
}
