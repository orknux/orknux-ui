import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { fetchWorkspaceAgents } from '../../api/agents';
import type { Agent } from '../../api/agents';
import { fetchModels } from '../../api/models';
import type { Model } from '../../api/models';
import type { SessionUser } from '../../api/session';
import {
  startTask,
  workedInAll,
  fetchTasks,
  lastStep,
  openRequest,
  taskState,
  taskStateLabel,
  turnInProgress,
  queuedLine,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
} from '../../api/tasks';
import type { Task, TaskOrder, TaskPage, TaskStatus } from '../../api/tasks';
import { timeAgo } from '../../api/tools';
import chevronDown12Icon from '../../assets/chevron-down-12.svg';
import { AppShell } from '../../components/AppShell';
import { ColumnHeader } from '../../components/ColumnHeader';
import { AutoRefresh } from '../../components/AutoRefresh';
import { CompactPagination } from '../../components/CompactPagination';
import { DeleteTaskDialog } from '../../components/DeleteTaskDialog';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { effortLabel } from '../../components/ModelForm';
import { ReasoningLevel } from '../../components/ReasoningLevel';
import { TaskProgress } from '../../components/TaskProgress';
import { SearchBox } from '../../components/SearchBox';
import { useSearch } from '../../components/useSearch';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { PAGE_SIZES, usePageSize } from '../../components/pageSize';
import { useTableSort } from '../../components/tableSort';
import { usePageWithin } from '../../components/pageWithin';
import { shellUser } from '../../session/user';
import styles from './WorkspaceTasksPage.module.css';
import refreshIcon from '../../assets/refresh-cw.svg';
import { t, tf } from '../../i18n';
import { Select } from '../../components/Select';

export interface WorkspaceTasksPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/** How many agents to offer. More than a workspace has, in one page. */
const AGENTS = 200;

/** The states a task is finished in, the ones it can be deleted from. */
const OVER_STATES: TaskStatus[] = ['DONE', 'FAILED', 'STOPPED'];

/**
 * Tasks: an agent given a problem and left to work at it.
 *
 * The form is at the top rather than behind a button because starting one is
 * what this page is for, and a page whose purpose is one press away is a page
 * with a list on it.
 */
export function WorkspaceTasksPage({ session, onSignOut }: WorkspaceTasksPageProps) {
  const { workspaceId = '' } = useParams();
  const navigate = useNavigate();

  const [tasks, setTasks] = useState<TaskPage | null>(null);
  const [page, setPage] = usePageWithin(workspaceId);
  const [pageSize, setPageSize] = usePageSize('tasks');
  /* Newest first, and the two counted columns read highest first when pressed. */
  const [order, ascending, sortBy] = useTableSort<TaskOrder>('tasks', 'STARTED', false, ['STARTED', 'TURNS']);
  const [typed, setTyped, asked] = useSearch();

  // A new search is a new list, so it starts at its first page.
  useEffect(() => setPage(1), [asked]);
  /*
   * The state filter lives in the address, so going into a task and back - or reloading,
   * or sharing the link - keeps it: held in the page's own state, it was reset every time
   * the list was left.
   */
  const [searchParams, setSearchParams] = useSearchParams();
  const status = (searchParams.get('status') ?? '') as TaskStatus | '';
  /* Who is doing it, kept in the address beside the state for the same reason. */
  const doer = searchParams.get('agent') ?? '';
  const setDoer = useCallback((picked: string) => {
    setSearchParams((was) => {
      const next = new URLSearchParams(was);
      if (picked === '') next.delete('agent'); else next.set('agent', picked);
      return next;
    }, { replace: true });
  }, [setSearchParams]);
  const setStatus = useCallback((picked: TaskStatus | '') => {
    setSearchParams((was) => {
      const next = new URLSearchParams(was);
      if (picked === '') next.delete('status'); else next.set('status', picked);
      return next;
    }, { replace: true });
  }, [setSearchParams]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [agents, setAgents] = useState<Agent[] | null>(null);
  /* Every agent, switched off ones too: the filter asks who did a task, not who could start one. */
  const [everyAgent, setEveryAgent] = useState<Agent[]>([]);
  const [prompt, setPrompt] = useState('');
  const [worker, setWorker] = useState('');
  /* Whose levels are offered beside the agent; a workspace whose models cannot be read offers none. */
  const [models, setModels] = useState<Model[]>([]);
  const [level, setLevel] = useState('');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  /** The task whose Delete was pressed, asked about before anything goes. */
  const [deleting, setDeleting] = useState<Task | null>(null);

  useEffect(() => setPage(1), [status, doer]);

  const load = useCallback(() => {
    if (workspaceId === '') return;
    setLoading(true);
    setError(null);
    fetchTasks(workspaceId, {
      status: status === '' ? undefined : status,
      page: page - 1,
      size: pageSize,
      search: asked,
      order,
      ascending,
      agentId: doer === '' ? undefined : doer,
    })
      .then((found) => {
        setTasks(found);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        setTasks(null);
        setError(cause instanceof Error ? cause.message : t('Could not load the tasks.'));
        setLoading(false);
      });
  }, [workspaceId, status, doer, page, pageSize, asked, order, ascending]);

  useEffect(load, [load]);

  useEffect(() => {
    if (workspaceId === '') return;
    let current = true;
    /*
     * Only agents that could actually work: switched on, and with a model
     * chosen. The models list used to be fetched beside this one and offered as
     * the other half of the choice - see the label below for why it is not.
     *
     * Null on failure rather than an empty list, and null until it arrives. It
     * used to end `.catch(() => undefined)`, which left the list empty - and
     * empty now means "add an agent", so a server that had gone away would send
     * somebody off to build an agent they already have. Neither the note nor the
     * disabled select is drawn while the answer is unknown.
     */
    void fetchWorkspaceAgents(workspaceId, 0, AGENTS)
      .then((found) => {
        if (!current) return;
        setAgents(found.content.filter((one) => one.enabled && one.modelId !== null));
        setEveryAgent(found.content);
      })
      .catch(() => undefined);
    void fetchModels(workspaceId)
      .then((found) => {
        if (current) setModels(found);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [workspaceId]);

  const working = agents?.find((one) => one.id === worker);
  const thinksWith = models.find((one) => one.id === working?.modelId);

  async function start() {
    const said = prompt.trim();
    if (said === '' || worker === '' || starting) return;
    setStarting(true);
    setStartError(null);
    try {
      const made = await startTask({
        workspaceId,
        prompt: said,
        agentId: worker,
        reasoningEffort: thinksWith?.reasoningEfforts.includes(level) ? level : '',
      });
      setPrompt('');
      navigate(`/workspace/${workspaceId}/tasks/${made.id}`, { state: { listSearch: searchParams.toString() } });
    } catch (cause: unknown) {
      setStartError(cause instanceof Error ? cause.message : t('Could not start the task.'));
      setStarting(false);
    }
  }

  return (
    <AppShell
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
    >
      <header className={styles.titleHeader}>
        <h1 className={styles.title}>{t('Tasks')}</h1>
        <p className={styles.subtitle}>
          {t('An agent given a problem, working at it until it is done')}
        </p>
      </header>

      {/* The issue's own layout: the prompt, then who is to do it. */}
      <section className={styles.starter}>
        <label className={styles.label} htmlFor="task-prompt">
          <span className={styles.labelWithHint}>
            {t('Prompt')}
            <FieldHint label={t('Prompt')}>
              {t('What you want done, in your own words. The agent works on its own from here: it uses the tools it has been granted, writes down what it is doing as it goes, and stops when it says it is finished. If it needs something it was not given, or the prompt does not say how the result should reach you, it stops and asks — and you are told. Say where the result should end up and you save it a question.')}
            </FieldHint>
          </span>
        </label>
        <textarea
          id="task-prompt"
          className={styles.prompt}
          rows={4}
          placeholder={t('Write a report of last week\'s failed runs and put it in the shared drive.')}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
        />

        <div className={styles.starterRow}>
          <label className={styles.label} htmlFor="task-worker">
            <span className={styles.labelWithHint}>
              {t('Agent')}
              <FieldHint label={t('Agent')}>
                {t('An agent brings its own instructions, skills and grants, and those grants are the whole of what the task may reach.')}
              </FieldHint>
            </span>
          </label>
          <span className={styles.selectWrapper}>
            <Select
              id="task-worker"
              className={styles.select}
              value={worker}
              onChange={(picked) => setWorker(picked)}
              disabled={agents !== null && agents.length === 0}
              chevron={false}
            >
              <option value="">{t('Choose…')}</option>
              {(agents ?? []).map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </Select>
            <img src={chevronDown12Icon} alt="" width={12} height={12} />
          </span>

          {thinksWith !== undefined && thinksWith.reasoningEfforts.length > 0 && (
            <span className={styles.levelPair} data-testid="task-level">
              <label className={styles.label} htmlFor="task-reasoning-effort">
                <span className={styles.labelWithHint}>
                  {t('Reasoning effort')}
                  <FieldHint label={t('Reasoning effort')}>
                    {t('How long its model thinks, for the whole task: it does not change once the task runs. More is slower, and worth it for the hardest work. Default is the agent’s own level.')}
                  </FieldHint>
                </span>
              </label>
              <span className={styles.selectWrapper}>
                <ReasoningLevel
                  id="task-reasoning-effort"
                  className={styles.select}
                  levels={thinksWith.reasoningEfforts}
                  own={working?.reasoningEffort ?? thinksWith.reasoningEffort}
                  value={level}
                  onChange={setLevel}
                  label={t('Reasoning effort')}
                />
                <img src={chevronDown12Icon} alt="" width={12} height={12} />
              </span>
            </span>
          )}

          <button
            type="button"
            className={styles.start}
            onClick={() => void start()}
            disabled={prompt.trim() === '' || worker === '' || starting}
          >
            {starting ? 'Starting…' : 'Start'}
          </button>
        </div>

        {/*
          A workspace with no agent is a workspace where nothing can be started,
          which is a state this page did not have before issue #295: a bare model
          used to fill the gap. So it says what is missing and offers the way,
          rather than leaving an empty dropdown to be puzzled over.
        */}
        {agents !== null && agents.length === 0 && (
          <p className={styles.startError}>
            {t('This workspace has no agent that can work yet.')}{' '}
            <Link to={`/workspace/${workspaceId}/agents`}>{t('Add an agent')}</Link>
          </p>
        )}

        {startError !== null && (
          <p className={styles.startError} role="alert">
            {startError}
          </p>
        )}
      </section>

      <div className={styles.filterBar}>
        {/*
          On the filter bar, with the other control that narrows this list.

          It was under the title, which put it above the box somebody types a
          prompt into - so the page read as "search, then write a task", and
          the two controls that decide which rows are shown were a section
          apart from each other.
        */}
        <SearchBox
          value={typed}
          onChange={setTyped}
          placeholder={t('Search tasks...')}
        />
        <div className={styles.sortRow}>
          <label className={styles.sortLabel} htmlFor="task-status">{t('State')}</label>
          <span className={styles.selectWrapper}>
            <Select
              id="task-status"
              className={styles.sortSelect}
              value={status}
              onChange={(picked) => setStatus(picked as TaskStatus | '')}
              chevron={false}
            >
              <option value="">{t('All')}</option>
              {TASK_STATUSES.map((one) => (
                <option key={one} value={one}>
                  {TASK_STATUS_LABEL[one]}
                </option>
              ))}
            </Select>
            <img src={chevronDown12Icon} alt="" width={12} height={12} />
          </span>
        </div>
        <div className={styles.sortRow}>
          <label className={styles.sortLabel} htmlFor="task-agent">{t('Doing it')}</label>
          <span className={styles.selectWrapper}>
            <Select
              id="task-agent"
              className={`${styles.sortSelect} ${styles.agentFilter}`}
              value={doer}
              onChange={(picked) => setDoer(String(picked))}
              chevron={false}
            >
              <option value="">{t('Any agent')}</option>
              {everyAgent.map((one) => (
                <option key={one.id} value={String(one.id)}>
                  {one.name}
                </option>
              ))}
            </Select>
            <img src={chevronDown12Icon} alt="" width={12} height={12} />
          </span>
        </div>
        {/* A task changes without anybody touching the page, so the list is out
            of date the moment it is drawn. */}
        {/* On by default: a task list is watched while agents work. */}
        <span className={styles.refreshing}>
          <AutoRefresh onRefresh={load} busy={loading} defaultSeconds={5} />
          {/* And by hand, as the Sessions and Runs lists offer: a label that never changes. */}
          <button type="button" className={styles.refresh} onClick={() => void load()} disabled={loading} data-testid="tasks-refresh">
            <img src={refreshIcon} alt="" width={14} height={14} />
            {t('Refresh')}
          </button>
        </span>
      </div>

      <section className={styles.card}>
        <div className={styles.tableHeader}>
          {/* Progress is derived from the latest estimate; the other columns are sortable. */}
          <ColumnHeader
            label={t('Task')}
            order="TASK"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colTitle}
          />
          <ColumnHeader
            label={t('Doing it')}
            order="DOING"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colWorker}
          />
          <ColumnHeader
            label={t('State')}
            order="STATE"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colState}
          />
          <span className={styles.colProgress}>{t('Progress')}</span>
          <ColumnHeader
            label={t('Turns')}
            order="TURNS"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colTurns}
          />
          <ColumnHeader
            label={t('Started')}
            order="STARTED"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colWhen}
          />
          {/* The Delete column's room, held on every row so the columns line up whether a row can be deleted or not. */}
          <span className={styles.colDelete} aria-hidden="true" />
        </div>

        {loading && tasks === null && (
          <p className={styles.notice}>
            <Loader />
          </p>
        )}
        {error !== null && (
          <p className={`${styles.notice} ${styles.noticeError}`} role="alert">
            {error}
          </p>
        )}

        {!loading && error === null && tasks?.content.length === 0 && (
          <div className={styles.empty}>
            <p className={styles.emptyTitle}>
              <span className={styles.labelWithHint}>
                {t('No tasks yet.')}
                <FieldHint label={t('No tasks yet')}>
                  {t('A task is an agent working on its own: it is given a problem, it uses its tools until it decides it is done, and everything it does is written down as it happens. Type what you want into the box above and choose who is to do it. Tasks also start from elsewhere in the product, and those appear on this list too.')}
                </FieldHint>
              </span>
            </p>
          </div>
        )}

        {tasks?.content.map((one) => {
          const waiting = openRequest(one);
          // What it is doing now, under the two numbers that only move when a turn ends. #42.
          const inTurn = turnInProgress(one);
          const stepped = lastStep(one);
          return (
            <Link
              key={one.id}
              className={styles.row}
              to={`/workspace/${workspaceId}/tasks/${one.id}`}
              // The filters go along, so the task page's "← Tasks" comes back to this list and not to All.
              state={{ listSearch: searchParams.toString() }}
              data-task-status={one.status}
            >
              <span className={styles.colTitle}>
                <span className={styles.titleStack}>
                  <span className={styles.name}>
                    {one.title}
                    {waiting !== null && <span className={styles.needs}>{t('needs you')}</span>}
                  </span>
                  {/* Why a Queued task has no turn yet, and where it stands. Issue #41. */}
                  {queuedLine(one) !== null && (
                    <span className={styles.queuedWhy} data-testid="task-queued-why" title={queuedLine(one) ?? undefined}>
                      {queuedLine(one)}
                    </span>
                  )}
                </span>
              </span>
              <span className={`${styles.colWorker} ${styles.muted}`}>
                {one.agentName ?? <span className={styles.nothing}>{t('a model')}</span>}
                {/* The level it was started at, so two runs of the same work can be told apart. #149. */}
                {one.reasoningEffort !== null && one.reasoningEffort !== 'default' && (
                  <span
                    className={styles.level}
                    data-testid="task-row-level"
                    title={tf('Reasoning effort: {level}', { level: effortLabel(one.reasoningEffort) })}
                  >
                    {effortLabel(one.reasoningEffort)}
                  </span>
                )}
              </span>
              <span className={styles.colState}>
                <span className={styles.state} data-state={taskState(one)} data-testid="task-row-state">
                  {taskStateLabel(one)}
                </span>
                {/*
                  Why it is not moving, under the state it explains: an agent
                  switched off, a model out of reach. Issue #40 - the row read
                  Working, and nothing on it said the work had stopped.
                */}
                {(one.paused ?? null) !== null && !['DONE', 'FAILED', 'STOPPED'].includes(one.status) && (
                  <span className={styles.pausedWhy} data-testid="task-row-paused" title={one.paused?.reason}>
                    {one.paused?.reason}
                  </span>
                )}
              </span>
              <span className={styles.colProgress}><TaskProgress task={one} /></span>
              <span className={`${styles.colTurns} ${styles.muted}`}>
                {one.turnsSpent}/{one.turnsAllowed}
                {inTurn !== null && (
                  <span className={styles.now} data-testid="task-row-turn">
                    {inTurn}
                  </span>
                )}
              </span>
              <span className={`${styles.colWhen} ${styles.muted}`}>
                {one.startedAt === null ? (
                  <span className={styles.nothing}>{t('not yet')}</span>
                ) : (
                  timeAgo(one.startedAt)
                )}
                {/* How long it worked, which the two moments it started and ended at do not say. Issue #147. */}
                {stepped === null && workedInAll(one) !== null && (
                  <span className={styles.now} data-testid="task-row-worked">
                    {workedInAll(one)}
                  </span>
                )}
                {stepped !== null && (
                  <span className={styles.now} data-testid="task-row-last-step">
                    {stepped}
                  </span>
                )}
              </span>
              {/*
                Only a task that has ended can be deleted. The control sits
                inside the row's link, so it stops the click going on to open
                the task.
              */}
              <span className={styles.colDelete}>
                {OVER_STATES.includes(one.status) && (
                  <button
                    type="button"
                    className={styles.rowDelete}
                    data-testid="task-row-delete"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setDeleting(one);
                    }}
                  >
                    {t('Delete')}
                  </button>
                )}
              </span>
            </Link>
          );
        })}

        {tasks !== null && tasks.totalElements > 0 && (
          <CompactPagination
            page={page}
            pageSize={pageSize}
            totalItems={tasks.totalElements}
            unit="tasks"
            onPageChange={setPage}
            pageSizes={PAGE_SIZES}
            onPageSizeChange={(chosen) => {
              setPageSize(chosen);
              // Which page somebody is on means something else at another size.
              setPage(1);
            }}
          />
        )}
      </section>
      <DeleteTaskDialog
        task={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          setDeleting(null);
          load();
        }}
      />
    </AppShell>
  );
}
