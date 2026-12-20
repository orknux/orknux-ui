import { useState } from 'react';
import { t, tf } from '../i18n';
import { FieldHint } from './FieldHint';
import { RevealToggle } from './RevealToggle';
import styles from './Dialog.module.css';
import own from './CopyWorkspaceDialog.module.css';

export interface SealPasswordProps {
  password: string;
  again: string;
  onPassword: (value: string) => void;
  onAgain: (value: string) => void;
  /** Why the two cannot be used yet, said under them once something is typed; null when they can. */
  problem: string | null;
  /** What the password seals, for the hint: "the API key", "every key, token and secret variable". */
  seals: string;
}

/**
 * The password an export is sealed with, typed twice: what it is - one chosen
 * for this file, and nothing else - in its (?), and an eye to see what was typed.
 */
export function SealPassword({ password, again, onPassword, onAgain, problem, seals }: SealPasswordProps) {
  const [shown, setShown] = useState(false);
  return (
    <div className={own.passwords}>
      <span className={own.sealLabel}>
        <span>{t('Password for this file')}</span>
        <FieldHint label={t('Password for this file')}>
          {t('A password you make up now, for this file only - not your Orknux password, and not the provider\'s key.')}{' '}
          {tf('It encrypts {what} inside the file, so whoever gets hold of the file cannot read it without the password.', { what: seals })}{' '}
          {t('Importing the file asks for it. Orknux keeps no copy, so a forgotten password cannot be recovered.')}
        </FieldHint>
      </span>
      <div className={styles.inputWrapper}>
        <input
          type={shown ? 'text' : 'password'}
          className={styles.input}
          autoComplete="new-password"
          placeholder={t('Password')}
          value={password}
          onChange={(event) => onPassword(event.target.value)}
          aria-label={t('Password')}
          data-export-password=""
        />
        <RevealToggle shown={shown} label={t('password')} onToggle={() => setShown((on) => !on)} />
      </div>
      <div className={styles.inputWrapper}>
        <input
          type={shown ? 'text' : 'password'}
          className={styles.input}
          autoComplete="new-password"
          placeholder={t('Password again')}
          value={again}
          onChange={(event) => onAgain(event.target.value)}
          aria-label={t('Password again')}
          data-export-password-again=""
        />
      </div>
      {problem !== null && (password !== '' || again !== '') && <span className={own.hint}>{problem}</span>}
    </div>
  );
}
