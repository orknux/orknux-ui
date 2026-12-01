import { useState } from 'react';
import { changeMyPassword } from '../../api/users';
import { missingText, needed } from '../../components/MissingFields';
import { t } from '../../i18n';
import styles from './PreferencesPage.module.css';

/** What the server refuses below; said here so the card can say it before anybody saves. */
const SHORTEST = 12;

/**
 * A password change waiting for the page's Save.
 *
 * It had a button of its own, and the page's Save went past it: three filled
 * fields counted as nothing unsaved, so Save stayed off, or saved everything
 * else and left the password as it was. Now it is one more unsaved setting,
 * held by the page as Sharing is on Workspace Settings - typing in any field
 * is a change, Save makes it, and Discard (which draws the page again) clears
 * it. Half a change is refused at Save in words, never dropped. Its own
 * Change Password button stays, for changing it alone, as Share does there.
 */
export interface PasswordDraft {
  current: string;
  next: string;
  again: string;
  set: (field: 'current' | 'next' | 'again', value: string) => void;
  /** Something typed: an unsaved change. */
  started: boolean;
  /** What is still lacking, a phrase each. */
  missing: string[];
  said: string | null;
  error: string | null;
  busy: boolean;
  /** Changes it, or says why not. True when there was nothing to do or it changed. */
  save: () => Promise<boolean>;
}

export function usePasswordDraft(): PasswordDraft {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const started = current !== '' || next !== '' || again !== '';
  const missing = needed([
    [current === '', t('your current password')],
    [next.length < SHORTEST, t('a new password of at least 12 characters')],
    [next.length >= SHORTEST && again !== next, t('the new password typed the same twice')],
  ]);

  function set(field: 'current' | 'next' | 'again', value: string) {
    ({ current: setCurrent, next: setNext, again: setAgain })[field](value);
    setSaid(null);
    setError(null);
  }

  async function save(): Promise<boolean> {
    if (!started) return true;
    if (missing.length > 0) {
      setError(`${t('Password not changed.')} ${missingText(missing)}`);
      return false;
    }
    setError(null);
    setBusy(true);
    try {
      await changeMyPassword(current, next);
      setCurrent('');
      setNext('');
      setAgain('');
      setSaid(t('Password changed. You stay signed in here; your other sessions were signed out.'));
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not change the password.'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { current, next, again, set, started, missing, said, error, busy, save };
}

/**
 * Somebody changing their own password, on Preferences, saved by the page's Save.
 *
 * Only drawn for somebody who signs in with a password this installation holds;
 * a directory's user changes theirs at the directory. The current password is
 * asked for, as the server asks, and the new one twice, because a typo in a
 * field that hides what it holds is a lock-out. What is still lacking is said
 * beside the fields once somebody has started, not only when Save is pressed.
 */
export function ChangePassword({ draft }: { draft: PasswordDraft }) {
  const field = (id: string, label: string, key: 'current' | 'next' | 'again', complete: string) => (
    <div className={styles.setting}>
      <label className={styles.settingLabel} htmlFor={id}>
        {label}
      </label>
      <div className={styles.row}>
        <input
          id={id}
          className={styles.input}
          type="password"
          value={draft[key]}
          autoComplete={complete}
          onChange={(event) => draft.set(key, event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void draft.save();
          }}
        />
      </div>
    </div>
  );

  return (
    <>
      {field('password-current', t('Current password'), 'current', 'current-password')}
      {field('password-new', t('New password'), 'next', 'new-password')}
      {field('password-again', t('New password again'), 'again', 'new-password')}
      <div className={styles.row}>
        <button
          type="button"
          className={styles.save}
          disabled={draft.busy || !draft.started || draft.missing.length > 0}
          onClick={() => void draft.save()}
        >
          {draft.busy ? t('Changing…') : t('Change Password')}
        </button>
      </div>
      {draft.error !== null ? (
        <p className={styles.error} role="alert">
          {draft.error}
        </p>
      ) : (
        draft.started &&
        draft.missing.length > 0 && (
          <p className={styles.error} data-testid="password-waiting" data-missing-fields={missingText(draft.missing)}>
            {missingText(draft.missing)}
          </p>
        )
      )}
      {draft.said !== null && <p className={styles.done}>{draft.said}</p>}
    </>
  );
}
