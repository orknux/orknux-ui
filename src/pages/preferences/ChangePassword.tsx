import { useState } from 'react';
import { changeMyPassword } from '../../api/users';
import { MissingFields, needed } from '../../components/MissingFields';
import { t } from '../../i18n';
import styles from './PreferencesPage.module.css';

/** What the server refuses below; said here so the button can say it before anybody presses. */
const SHORTEST = 12;

/**
 * Somebody changing their own password, on Preferences.
 *
 * The server has always had the door - `changeMyPassword` - and nothing opened
 * it: a person given a password by an administrator had no way to replace it
 * with one only they know. Only drawn for somebody who signs in with a password
 * this installation holds; a directory's user changes theirs at the directory.
 *
 * The current password is asked for, as the server asks, and the new one twice,
 * because a typo in a field that hides what it holds is a lock-out. Saved on its
 * own button rather than the page's Save: it is not a preference, and it ends
 * every other session the person has, which is worth a deliberate press.
 */
export function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const missing = needed([
    [current === '', t('your current password')],
    [next.length < SHORTEST, t('a new password of at least 12 characters')],
    [next.length >= SHORTEST && again !== next, t('the new password typed the same twice')],
  ]);

  function edited<T>(set: (value: T) => void) {
    return (value: T) => {
      set(value);
      setSaid(null);
      setError(null);
    };
  }

  async function change() {
    if (busy || missing.length > 0) return;
    setBusy(true);
    setError(null);
    try {
      await changeMyPassword(current, next);
      setCurrent('');
      setNext('');
      setAgain('');
      setSaid(t('Password changed. You stay signed in here; your other sessions were signed out.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not change the password.'));
    } finally {
      setBusy(false);
    }
  }

  const field = (id: string, label: string, value: string, set: (value: string) => void, complete: string) => (
    <div className={styles.setting}>
      <label className={styles.settingLabel} htmlFor={id}>
        {label}
      </label>
      <div className={styles.row}>
        <input
          id={id}
          className={styles.input}
          type="password"
          value={value}
          autoComplete={complete}
          onChange={(event) => edited(set)(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void change();
          }}
        />
      </div>
    </div>
  );

  return (
    <>
      {field('password-current', t('Current password'), current, setCurrent, 'current-password')}
      {field('password-new', t('New password'), next, setNext, 'new-password')}
      {field('password-again', t('New password again'), again, setAgain, 'new-password')}
      <div className={styles.row}>
        <MissingFields missing={missing}>
          <button type="button" className={styles.save} disabled={busy || missing.length > 0} onClick={() => void change()}>
            {busy ? t('Changing…') : t('Change Password')}
          </button>
        </MissingFields>
      </div>
      {said !== null && <p className={styles.done}>{said}</p>}
      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </>
  );
}
