import { useState } from 'react';

import { answerRequest, answerRequestWith } from '../api/interactions';
import type { InteractionRequest } from '../api/interactions';
import { FieldHint } from './FieldHint';
import styles from './InteractionCard.module.css';
import { t, tf } from '../i18n';

/** What the person's Codex may not do without them, put in their My GPT chat. */
export const CODEX_APPROVAL_KIND = 'codex.approval';
/** The option that keeps a rule; its description is the rule the bridge suggests. */
const ALWAYS = 'allow-always';

/** The bridge's fixed sentences, which are English on the wire, as the person reads them; anything else as it came. */
function said(words: string): string {
  switch (words) {
    case 'Codex wants to run a command': return t('Codex wants to run a command');
    case 'Codex wants to change files': return t('Codex wants to change files');
    case 'Codex wants to use the network': return t('Codex wants to use the network');
    case 'Codex wants more access': return t('Codex wants more access');
    case 'Allow': return t('Allow');
    case 'Allow in this chat': return t('Allow in this chat');
    case 'Always allow commands like this': return t('Always allow commands like this…');
    case 'Refuse': return t('Refuse');
    case 'Allowed': return t('Allowed');
    case 'Allowed in this chat': return t('Allowed in this chat');
    case 'Refused': return t('Refused');
    case 'Stopped': return t('Stopped');
    case 'No longer needed': return t('No longer needed');
    case 'Codex stopped': return t('Codex stopped');
    case 'Codex was disconnected': return t('Codex was disconnected');
    default: {
      const kept = /^Always allowed: ([\s\S]+)$/.exec(words);
      return kept === null ? words : tf('Always allowed: {rule}', { rule: kept[1] });
    }
  }
}

/**
 * An approval of Codex's: the command, whole, and Allow, Allow in this chat,
 * Always allow commands like this, Refuse. Always allow opens the rule it
 * would keep, to be read and changed before it is one; the rule is kept on the
 * computer Codex runs on, and nothing here loosens anything by itself.
 */
export function CodexApprovalCard({ request, onAnswered }: { request: InteractionRequest; onAnswered?: (request: InteractionRequest) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suggested = request.options.find((option) => option.id === ALWAYS)?.description ?? '';
  const [rule, setRule] = useState<string | null>(null);
  const open = request.chosen === null;
  const subject = request.items[0];

  async function send(answering: () => Promise<InteractionRequest>) {
    setBusy(true);
    setError(null);
    try {
      onAnswered?.(await answering());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not send the answer.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={open ? `${styles.card} ${styles.open}` : styles.card}
      data-interaction={request.id}
      data-interaction-kind={request.kind}
      data-interaction-open={open ? 'true' : 'false'}
    >
      <span className={styles.badge}>{t('Approval')}</span>
      <p className={styles.question}>{said(request.question)}</p>
      {subject !== undefined && (
        <>
          <pre className={styles.command} data-approval-subject="">{subject.name}</pre>
          {subject.description !== null && subject.description !== '' && <p className={styles.reason}>{subject.description}</p>}
        </>
      )}
      {open && rule === null && (
        <div className={styles.options}>
          {request.options.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`${styles.option} ${option.style === 'primary' ? styles.primary : ''}`}
              disabled={busy}
              onClick={() => (option.id === ALWAYS ? setRule(suggested) : void send(() => answerRequest(request.id, option.id)))}
              data-interaction-option={option.id}
            >
              {said(option.label)}
            </button>
          ))}
        </div>
      )}
      {open && rule !== null && (
        <form
          className={styles.menu}
          onSubmit={(event) => {
            event.preventDefault();
            void send(() => answerRequestWith(request.id, [ALWAYS], rule.trim()));
          }}
        >
          <span className={styles.ruleLabel}>
            <label htmlFor={`rule-${request.id}`}>{t('Always allow commands matching')}</label>
            <FieldHint label={t('Always allow commands matching')}>
              {t('A regular expression that has to match the whole command. In a command joined from several, each one has to match a rule. It is kept on the computer Codex runs on, for all your My GPT chats.')}
            </FieldHint>
          </span>
          <div className={styles.answerRow}>
            <input
              id={`rule-${request.id}`}
              className={`${styles.words} ${styles.pattern}`}
              value={rule}
              onChange={(event) => setRule(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              autoFocus
              disabled={busy}
              data-approval-rule=""
            />
          </div>
          <div className={styles.options}>
            <button type="submit" className={`${styles.option} ${styles.primary}`} disabled={busy || rule.trim() === ''} data-approval-keep="">
              {t('Save rule and allow')}
            </button>
            <button type="button" className={styles.option} disabled={busy} onClick={() => setRule(null)}>
              {t('Back')}
            </button>
          </div>
        </form>
      )}
      {!open && (
        <p className={styles.outcome} data-interaction-outcome="">
          {said(request.outcome ?? request.chosen ?? '')}
          {request.chosenBy !== null && request.chosenBy !== 'Codex' && <span className={styles.by}> · {request.chosenBy}</span>}
        </p>
      )}
      {error !== null && <p className={styles.error} role="alert">{error}</p>}
    </div>
  );
}
