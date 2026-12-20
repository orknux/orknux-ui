import { useEffect, useState } from 'react';
import type { Task } from '../api/tasks';
import { t, tf } from '../i18n';
import styles from './TaskProgress.module.css';

/** The same estimate on the list and the live task header. */
export function TaskProgress({ task }: { task: Task }) {
  const [now, setNow] = useState(Date.now);
  const working = task.status === 'RUNNING' || task.status === 'QUEUED';
  useEffect(() => {
    if (!working || task.expectedFinishAt == null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [working, task.expectedFinishAt]);

  if (task.progressPercent == null) return null;
  const end = task.expectedFinishAt == null ? NaN : Date.parse(task.expectedFinishAt);
  const minutes = Math.ceil((end - now) / 60_000);
  const left = !working || !Number.isFinite(minutes) ? null
    : minutes <= 0 ? t('overdue')
    : minutes < 60 ? tf('about {minutes} min left', { minutes })
    : tf('about {hours} hr left', { hours: Math.ceil(minutes / 60) });

  return (
    <span className={styles.progress} title={task.progressNote ?? undefined} data-testid="task-progress">
      <span className={styles.line}>
        <span className={styles.track} role="progressbar" aria-label={t('Progress')}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={task.progressPercent}>
          <span className={styles.fill} style={{ width: `${task.progressPercent}%` }} />
        </span>
        <span>{task.progressPercent}%</span>
      </span>
      {left !== null && <span className={styles.remaining}>{left}</span>}
    </span>
  );
}
