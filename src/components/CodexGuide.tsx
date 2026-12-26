import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';

import { inDesktopApp } from '../session/desktop';
import { myGpt } from '../session/myGpt';
import { ClientPairingButton } from './ClientPairing';
import dialog from './Dialog.module.css';
import styles from './McpConnect.module.css';
import { t } from '../i18n';

/**
 * How to connect My GPT: in the desktop app, its own section on Preferences;
 * in a browser, one command on the computer Codex runs on, with the pairing
 * link already in it. Drawn in the guide the chat's header opens, and under
 * the answer that says Codex is not connected.
 */
export function CodexSteps() {
  if (myGpt() !== null) {
    return (
      <div className={styles.steps} data-testid="codex-steps" data-where="desktop">
        <span className={styles.note}>
          {t('This app can connect it: choose the folder Codex works in, and sign in with ChatGPT if Codex has not already.')}
        </span>
        <Link className={styles.inlineLink} to="/preferences#my-gpt" data-testid="codex-steps-preferences">
          {t('Connect it on Preferences')}
        </Link>
      </div>
    );
  }
  return (
    <div className={styles.steps} data-testid="codex-steps" data-where="browser">
      {inDesktopApp() && (
        <span className={styles.note}>{t('A newer version of this app connects My GPT by itself. Until then, or on another computer:')}</span>
      )}
      <section className={styles.part}>
        <span className={styles.step}>{t('1. Install Codex and sign in')}</span>
        <span className={styles.note}>
          {t('On the computer it should work on, with Node.js installed. Sign in with your own ChatGPT account: Orknux never sees that sign-in.')}
        </span>
        <pre className={styles.code}>{'npm install -g @openai/codex\ncodex login'}</pre>
      </section>
      <section className={styles.part}>
        <span className={styles.step}>{t('2. Connect it')}</span>
        <span className={styles.note}>
          {t('Run this in the folder Codex should work in. It stays connected while it runs, and starts again without the link.')}
        </span>
        <ClientPairingButton forCodex startLabel={t('Make the command')} />
      </section>
    </div>
  );
}

/** The same in a dialog, from the light in the chat's header. */
export function CodexGuide({ open, onClose, connected }: { open: boolean; onClose: () => void; connected: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`${dialog.dialog} ${styles.dialog}`}
      onCancel={onClose}
      onClose={onClose}
      aria-labelledby="codex-guide-title"
      data-testid="codex-guide"
    >
      {open && (
        <div className={dialog.body}>
          <header className={dialog.header}>
            <h2 className={dialog.title} id="codex-guide-title">{t('Connect My GPT')}</h2>
          </header>
          <p className={styles.lead}>
            {connected
              ? t('Your Codex is connected. Pick My GPT in a chat to talk to it.')
              : t('My GPT is your own Codex, on your computer, signed in with your ChatGPT account. Codex does the work there; Orknux only carries the messages, and only you reach it.')}
          </p>
          <CodexSteps />
          <div className={dialog.actions}>
            <button type="button" className={dialog.ghost} onClick={onClose} autoFocus>{t('Close')}</button>
          </div>
        </div>
      )}
    </dialog>
  );
}
