import { useEffect, useRef, useState } from 'react';

import { closeIssueSprint, createIssueSprint, deleteIssueSprint, updateIssueSprint } from '../../api/sprints';
import type { IssueSprint, UnfinishedIssues } from '../../api/sprints';
import dialog from '../../components/Dialog.module.css';
import { FieldHint } from '../../components/FieldHint';
import { Select } from '../../components/Select';
import { t, tf } from '../../i18n';
import form from './ProjectForm.module.css';
import styles from './ProjectSprints.module.css';

/** Opens a native dialog as the component appears; it is drawn only while it is wanted. */
function useOpen() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current !== null && !ref.current.open) ref.current.showModal();
  }, []);
  return ref;
}

export interface SprintDialogProps {
  projectId: string;
  /** The sprint being changed, or null for a new one. */
  sprint: IssueSprint | null;
  onDone: () => void;
  onClose: () => void;
}

/** A sprint's name, goal and dates; and, for one that exists, the way to delete it. */
export function SprintDialog({ projectId, sprint, onDone, onClose }: SprintDialogProps) {
  const ref = useOpen();
  const [name, setName] = useState(sprint?.name ?? '');
  const [goal, setGoal] = useState(sprint?.goal ?? '');
  const [startsOn, setStartsOn] = useState(sprint?.startsOn ?? '');
  const [endsOn, setEndsOn] = useState(sprint?.endsOn ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The sprint could not be saved.'));
      setBusy(false);
    }
  }

  function save() {
    const input = { name: name.trim(), goal, startsOn, endsOn };
    void run(() => (sprint === null ? createIssueSprint(projectId, input) : updateIssueSprint(sprint.id, input)));
  }

  function remove() {
    if (sprint === null) return;
    if (!window.confirm(tf('Delete the sprint {name}? Its issues are kept and go to the Backlog.', { name: sprint.name }))) return;
    void run(() => deleteIssueSprint(sprint.id));
  }

  return (
    <dialog ref={ref} className={dialog.dialog} onCancel={onClose} onClose={onClose} data-testid="sprint-dialog">
      <form className={dialog.body} onSubmit={(event) => { event.preventDefault(); save(); }}>
        <header className={dialog.header}>
          <h2 className={dialog.title}>{sprint === null ? t('New sprint') : t('Edit sprint')}</h2>
        </header>
        <div className={form.field}>
          <label className={form.label} htmlFor="sprint-name">{t('Name')}</label>
          <input id="sprint-name" className={form.input} value={name} maxLength={120} autoFocus disabled={busy}
            onChange={(event) => setName(event.target.value)} data-testid="sprint-name" />
        </div>
        <div className={form.field}>
          <label className={form.label} htmlFor="sprint-goal">{t('Goal')}</label>
          <textarea id="sprint-goal" className={form.textarea} value={goal} rows={2} disabled={busy}
            onChange={(event) => setGoal(event.target.value)} data-testid="sprint-goal" />
        </div>
        <div className={form.row}>
          <div className={form.field}>
            <span className={form.labelWithHint}>
              <label className={form.label} htmlFor="sprint-starts">{t('Starts')}</label>
              <FieldHint label={t('Starts')}>
                {t('The dates are optional and only shown. A sprint starts and closes when somebody presses the button.')}
              </FieldHint>
            </span>
            <input id="sprint-starts" type="date" className={`${form.input} ${styles.date}`} value={startsOn} max={endsOn || undefined} disabled={busy}
              onChange={(event) => setStartsOn(event.target.value)} />
          </div>
          <div className={form.field}>
            <label className={form.label} htmlFor="sprint-ends">{t('Ends')}</label>
            <input id="sprint-ends" type="date" className={`${form.input} ${styles.date}`} value={endsOn} min={startsOn || undefined} disabled={busy}
              onChange={(event) => setEndsOn(event.target.value)} />
          </div>
        </div>
        {error !== null && <p className={dialog.error} role="alert">{error}</p>}
        <div className={dialog.actions}>
          {sprint !== null && (
            <button type="button" className={dialog.destructiveGhost} onClick={remove} disabled={busy} data-testid="sprint-delete">{t('Delete')}</button>
          )}
          <button type="button" className={dialog.ghost} onClick={onClose} disabled={busy}>{t('Cancel')}</button>
          <button type="submit" className={dialog.filled} disabled={busy || name.trim() === ''} data-testid="sprint-save">
            {sprint === null ? t('Create sprint') : t('Save')}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export interface CloseSprintDialogProps {
  sprint: IssueSprint;
  /** The project's other open sprints, which its unfinished issues can move to. */
  others: IssueSprint[];
  onDone: () => void;
  onClose: () => void;
}

/** Closing a sprint asks what happens to the issues that are not done; with none left it only asks to confirm. */
export function CloseSprintDialog({ sprint, others, onDone, onClose }: CloseSprintDialogProps) {
  const ref = useOpen();
  const left = sprint.issues - sprint.closedIssues;
  // The next planned one is where unfinished work most often goes.
  const [moveTo, setMoveTo] = useState((others.find((one) => one.state === 'PLANNED') ?? others[0])?.id ?? '');
  const [unfinished, setUnfinished] = useState<UnfinishedIssues>(others.length > 0 ? 'MOVE' : 'BACKLOG');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function close() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await closeIssueSprint(sprint.id, unfinished, unfinished === 'MOVE' ? moveTo : null);
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The sprint could not be closed.'));
      setBusy(false);
    }
  }

  const choice = (value: UnfinishedIssues, label: string) => (
    <label className={styles.choice}>
      <input type="radio" name="unfinished" checked={unfinished === value} onChange={() => setUnfinished(value)} disabled={busy} data-unfinished={value} />
      {label}
    </label>
  );

  return (
    <dialog ref={ref} className={dialog.dialog} onCancel={onClose} onClose={onClose} data-testid="sprint-close-dialog">
      <div className={dialog.body}>
        <header className={dialog.header}>
          <h2 className={dialog.title}>{tf('Close {name}?', { name: sprint.name })}</h2>
        </header>
        <p className={dialog.dialogMessage}>
          {left === 0
            ? tf('Issues done: {done}. None are left.', { done: sprint.closedIssues })
            : tf('Issues done: {done}. Not done: {left}. What happens to those?', { done: sprint.closedIssues, left })}
        </p>
        {left > 0 && (
          <div className={styles.choices} role="radiogroup" aria-label={t('Unfinished issues')}>
            {others.length > 0 && (
              <div className={styles.choiceRow}>
                {choice('MOVE', t('Move them to'))}
                <Select className={styles.pick} aria-label={t('Sprint to move them to')} value={moveTo} disabled={busy}
                  onChange={(picked) => { setMoveTo(picked); setUnfinished('MOVE'); }}>
                  {others.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
                </Select>
              </div>
            )}
            {choice('BACKLOG', t('Move them to the Backlog'))}
            {choice('KEEP', tf('Keep them in {name}', { name: sprint.name }))}
          </div>
        )}
        {error !== null && <p className={dialog.error} role="alert">{error}</p>}
        <div className={dialog.actions}>
          <button type="button" className={dialog.ghost} onClick={onClose} disabled={busy}>{t('Cancel')}</button>
          <button type="button" className={dialog.filled} onClick={() => void close()} disabled={busy} data-testid="sprint-close-confirm">{t('Close sprint')}</button>
        </div>
      </div>
    </dialog>
  );
}
