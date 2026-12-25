import { Link } from 'react-router-dom';
import { timeAgo } from '../api/tools';
import { asked, openRequest, pausedLine, taskStateLabel, workedTime } from '../api/tasks';
import type { Task } from '../api/tasks';
import { t } from '../i18n';
import { AgentAvatar } from './AgentAvatar';
import type { IssueFaces } from './IssueFaces';
import styles from './IssueTasks.module.css';

/** The first line of a text, or '' when there is none. */
function firstLine(text: string): string {
  return text.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';
}

/**
 * What a working task is doing now, in one line: the tool it is calling, or the
 * last thing it said. Null when it has written nothing yet.
 */
export function doingNow(task: Task): string | null {
  const last = task.lastActivity;
  // Absent from a server older than it.
  if (last == null) return null;
  if (last.kind === 'TOOL') return `${t('Running')} ${last.actor}`;
  if (last.kind === 'THINKING') return t('Thinking');
  const line = firstLine(last.text ?? '');
  return line === '' ? null : line;
}

/**
 * The tasks an issue has started, in the issue's side panel.
 *
 * Newest first. The newest is open and the rest are one line each, unless the
 * person opened one. Each row is the task's page: a click on the row goes
 * there, and a task that is waiting for somebody says what it is waiting on.
 */
export function IssueTasks({
  workspaceId,
  tasks,
  faces,
  open,
  onToggle,
}: {
  workspaceId: string;
  tasks: Task[];
  faces: IssueFaces;
  /** Which rows the person has opened or closed, by task id; absent means the default. */
  open: Record<string, boolean>;
  onToggle: (id: string, now: boolean) => void;
}) {
  return (
    <div className={styles.list} data-testid="issue-tasks">
      <span className={styles.label}>{t('Tasks')}</span>
      {tasks.map((task, index) => {
        const isOpen = open[task.id] ?? index === 0;
        const agent = task.agentName === null ? undefined : faces.agentNamed(task.agentName);
        const request = openRequest(task);
        const doing = task.status === 'RUNNING' ? doingNow(task) : null;
        const to = `/workspace/${workspaceId}/tasks/${task.id}`;
        return (
          <div key={task.id} className={styles.row} data-testid="issue-task-row" data-task-status={task.status}>
            <div className={styles.head}>
              <Link className={styles.open} data-testid="issue-task-link" to={to}>
                <AgentAvatar size={20} providerType={agent?.providerType} icon={agent?.icon} />
                <span className={styles.name}>{task.agentName ?? task.title}</span>
                {/* A paused task says why (#40): its agent or model is off or out of reach. */}
                <span className={styles.state} data-state={task.paused ? 'PAUSED' : task.status} data-testid="issue-task-state">
                  {pausedLine(task) ?? taskStateLabel(task)}
                </span>
              </Link>
              <button
                type="button"
                className={styles.toggle}
                aria-expanded={isOpen}
                aria-label={isOpen ? t('Close this task') : t('Open this task')}
                onClick={() => onToggle(task.id, !isOpen)}
              >
                {isOpen ? '▾' : '▸'}
              </button>
            </div>
            {!isOpen && doing !== null && <span className={styles.doing}>{doing}</span>}
            {isOpen && (
              <div className={styles.body}>
                <span className={styles.meta}>
                  {t('Turns')} {task.turnsSpent}/{task.turnsAllowed} · {t('worked')} {workedTime(task.workedSecondsInAll ?? task.workedSeconds)} ·{' '}
                  {timeAgo(task.startedAt ?? task.createdAt)}
                </span>
                {doing !== null && (
                  <span className={styles.doing} data-testid="issue-task-doing">
                    {doing}
                  </span>
                )}
                {task.status === 'RUNNING' && doing === null && (
                  <span className={styles.doing}>{t('Starting…')}</span>
                )}
                {request !== null && (
                  <span className={styles.waiting} data-testid="issue-task-waiting">
                    {asked(request)}: {firstLine(request.asks)}{' '}
                    <Link to={to}>{t('Answer')}</Link>
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
