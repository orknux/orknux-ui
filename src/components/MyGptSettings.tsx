import { useEffect, useState } from 'react';

import { startClientPairing } from '../api/clients';
import { myGpt, saidBy } from '../session/myGpt';
import type { MyGptBridge, MyGptRule, MyGptState } from '../session/myGpt';
import { linkOf } from './ClientPairing';
import { FieldHint } from './FieldHint';
import { SelectField } from './SelectField';
import styles from './MyGptSettings.module.css';
import { t, tf } from '../i18n';

/** Whether the pattern is a regular expression at all; the app decides the same again. */
function reads(pattern: string): boolean {
  try {
    return pattern.trim() !== '' && new RegExp(pattern) !== null;
  } catch {
    return false;
  }
}

/** A ChatGPT plan as OpenAI calls it: "plus" is Plus. */
function planName(plan: string): string {
  return plan.charAt(0).toUpperCase() + plan.slice(1);
}

/**
 * My GPT in the desktop app: the Codex on this computer, which Orknux it is
 * connected to, where it works and what it may do. All of it is kept by the
 * app on this computer, so a change here holds at once and is not part of the
 * page's Save. Drawn only where the app offers it.
 */
export function MyGptSettings() {
  const app = myGpt();
  return app === null ? null : <Settings app={app} />;
}

function Settings({ app }: { app: MyGptBridge }) {
  const [state, setState] = useState<MyGptState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const leave = app.onState((now) => live && setState(now));
    app.state().then((now) => live && setState(now), (cause: unknown) => live && setError(saidBy(cause)));
    return () => {
      live = false;
      leave();
    };
  }, [app]);

  async function run(work: () => Promise<MyGptState>) {
    setBusy(true);
    setError(null);
    try {
      setState(await work());
    } catch (cause) {
      setError(saidBy(cause));
    } finally {
      setBusy(false);
    }
  }

  if (state === null) return error === null ? null : <p className={styles.error} role="alert">{error}</p>;
  const { account } = state;
  const wrong = error ?? state.error;
  return (
    <div className={styles.rules} data-testid="my-gpt" data-connected={state.connected ? 'true' : 'false'}>
      <div className={styles.rows}>
        <div className={styles.row}>
          <span className={styles.name}>
            {t('Codex')}
            <FieldHint label={t('My GPT')}>
              {t('Your messages to My GPT go to Codex on this computer, signed in with your own ChatGPT account. Orknux never sees that sign-in, and only you reach it.')}
            </FieldHint>
          </span>
          <span className={styles.value} data-my-gpt="connection">
            <span className={state.connected ? `${styles.light} ${styles.on}` : styles.light} aria-hidden="true" />
            {state.installed === false
              ? t('Not installed on this computer')
              : state.connected
                ? t('Connected')
                : state.paired
                  ? t('Not connected now')
                  : t('Not connected to this Orknux')}
          </span>
          {state.installed === false ? (
            <a className={styles.button} href="https://developers.openai.com/codex/cli" target="_blank" rel="noopener noreferrer">{t('Get Codex')}</a>
          ) : state.paired ? (
            <button type="button" className={styles.button} disabled={busy} onClick={() => void run(() => app.disconnect())}>{t('Disconnect')}</button>
          ) : (
            <button
              type="button"
              className={styles.button}
              disabled={busy}
              onClick={() => void run(async () => app.connect(linkOf((await startClientPairing()).code)))}
              data-my-gpt-connect=""
            >
              {t('Connect')}
            </button>
          )}
        </div>
        {state.installed !== false && (
          <div className={styles.row}>
            <span className={styles.name}>{t('ChatGPT account')}</span>
            <span className={styles.value} data-my-gpt="account">
              {account === null
                ? t('Checking…')
                : !account.signedIn
                  ? t('Not signed in')
                  : account.email === null
                    ? t('Signed in')
                    : account.plan === null
                      ? account.email
                      : tf('{email}, {plan} plan', { email: account.email, plan: planName(account.plan) })}
            </span>
            {account === null ? <span /> : account.signedIn ? (
              <button type="button" className={styles.button} disabled={busy} onClick={() => void run(() => app.signOut())}>{t('Sign out')}</button>
            ) : (
              <button type="button" className={styles.button} disabled={busy} onClick={() => void run(() => app.signIn())}>{t('Sign in with ChatGPT')}</button>
            )}
          </div>
        )}
        {state.paired && (
          <>
            <div className={styles.row}>
              <span className={styles.name}>{t('Works in')}</span>
              <span className={`${styles.value} ${styles.path}`}>{state.folder}</span>
              <button type="button" className={styles.button} disabled={busy} onClick={() => void run(() => app.chooseFolder())}>{t('Choose folder')}</button>
            </div>
            <div className={styles.row}>
              <span className={styles.name}>
                {t('Without asking')}
                <FieldHint label={t('Without asking')}>
                  {t('What Codex may do by itself. Anything beyond it, such as writing elsewhere or using the network, needs an approval first.')}
                </FieldHint>
              </span>
              <SelectField
                className={styles.choice}
                ariaLabel={t('Without asking')}
                value={state.may}
                options={[
                  { value: 'read', label: t('Read files') },
                  { value: 'write', label: t('Read files, and change those in its folder') },
                ]}
                onChange={(may) => void run(() => app.set({ may: may as MyGptState['may'] }))}
              />
            </div>
            <div className={styles.row}>
              <span className={styles.name}>
                {t('Who approves')}
                <FieldHint label={t('Who approves')}>
                  {t('Ask me puts each request in the chat with its command. Automatic review lets a second OpenAI model decide, and shows what it decided in the chat; your rules are not used then, because Codex does not ask Orknux.')}
                </FieldHint>
              </span>
              <SelectField
                className={styles.choice}
                ariaLabel={t('Who approves')}
                value={state.approves}
                options={[
                  { value: 'ask', label: t('Ask me') },
                  { value: 'auto', label: t('Automatic review') },
                ]}
                onChange={(approves) => void run(() => app.set({ approves: approves as MyGptState['approves'] }))}
              />
            </div>
          </>
        )}
      </div>
      {state.paired && <Rules key={JSON.stringify(state.rules)} rules={state.rules} unused={state.approves === 'auto'} busy={busy} onSave={(rules) => run(() => app.set({ rules }))} />}
      {wrong !== null && <p className={styles.error} role="alert">{wrong}</p>}
    </div>
  );
}

/** The person's rules, edited here and kept by the app on Save rules: half a pattern must not start allowing things as it is typed. */
function Rules({ rules, unused, busy, onSave }: { rules: MyGptRule[]; unused: boolean; busy: boolean; onSave: (rules: MyGptRule[]) => void }) {
  const [draft, setDraft] = useState(rules);
  const changed = JSON.stringify(draft) !== JSON.stringify(rules);
  const change = (at: number, now: Partial<MyGptRule>) => setDraft((held) => held.map((one, index) => (index === at ? { ...one, ...now } : one)));
  return (
    <div className={styles.rules} data-testid="my-gpt-rules">
      <span className={styles.name}>
        {t('Rules for commands')}
        <FieldHint label={t('Rules for commands')}>
          {t('A regular expression that has to match the whole command. In a command joined from several, each one has to be allowed. Always ask me wins over Allow, and a command whose parts cannot be read for certain is always asked about.')}
        </FieldHint>
      </span>
      {unused && <p className={styles.note} data-my-gpt-unused="">{t('Not used while Automatic review approves.')}</p>}
      {draft.map((rule, index) => (
        <div key={index} className={styles.rule} data-my-gpt-rule="">
          <input
            className={styles.pattern}
            value={rule.pattern}
            onChange={(event) => change(index, { pattern: event.target.value })}
            aria-label={t('Command pattern')}
            aria-invalid={rule.pattern !== '' && !reads(rule.pattern)}
            placeholder="git (status|diff|log).*"
            spellCheck={false}
            autoComplete="off"
          />
          <SelectField
            ariaLabel={t('What happens')}
            value={rule.then}
            options={[
              { value: 'allow', label: t('Allow') },
              { value: 'ask', label: t('Always ask me') },
            ]}
            onChange={(then) => change(index, { then: then as MyGptRule['then'] })}
          />
          <button type="button" className={styles.button} onClick={() => setDraft((held) => held.filter((_, at) => at !== index))}>{t('Remove')}</button>
        </div>
      ))}
      <span>
        <button type="button" className={styles.button} onClick={() => setDraft((held) => [...held, { pattern: '', then: 'allow' }])} data-my-gpt-add-rule="">
          {t('Add a rule')}
        </button>{' '}
        {changed && (
          <button type="button" className={styles.button} disabled={busy || !draft.every((one) => reads(one.pattern))} onClick={() => onSave(draft)} data-my-gpt-save-rules="">
            {t('Save rules')}
          </button>
        )}
      </span>
    </div>
  );
}
