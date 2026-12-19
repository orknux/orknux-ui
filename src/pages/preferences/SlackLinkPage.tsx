import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchMySlackLinks, startSlackLink } from '../../api/slackLinks';
import type { SlackLink, SlackLinkCode } from '../../api/slackLinks';
import type { SessionUser } from '../../api/session';
import { Attribution } from '../../components/Attribution';
import { CopyButton } from '../../components/CopyButton';
import { OrknuxMark } from '../../components/OrknuxMark';
import pairing from '../../components/ClientPairing.module.css';
import { LoginSky } from '../login/LoginSky';
import { Mention, filled } from './slackMention';
import styles from '../login/LoginPage.module.css';
import { t } from '../../i18n';

/**
 * Where the link an agent sends from a Slack direct message lands: the code is
 * made the moment the page opens, and the whole line to send back is shown
 * with a Copy button - the person copies it, pastes it to the bot in Slack,
 * and that is all. The page then notices the new link and says so.
 *
 * Signed-in, like any page of somebody's own; opened signed out, the sign-in
 * page brings them back here.
 */
export function SlackLinkPage({ session }: { session: SessionUser; onSignOut: () => void }) {
  const [code, setCode] = useState<SlackLinkCode | null>(null);
  const [linked, setLinked] = useState<SlackLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const before = useRef<Set<string> | null>(null);

  const fresh = useCallback(async () => {
    setError(null);
    setLinked(null);
    before.current = new Set((await fetchMySlackLinks()).map((one) => `${one.id}:${one.linkedAt}`));
    setCode(await startSlackLink());
  }, []);

  useEffect(() => {
    fresh().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not make a code.')));
  }, [fresh]);

  // Watches for the link arriving from Slack, and counts the code down.
  useEffect(() => {
    if (code === null || linked !== null) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    const poll = window.setInterval(() => {
      fetchMySlackLinks()
        .then((all) => {
          const arrived = all.find((one) => !before.current?.has(`${one.id}:${one.linkedAt}`));
          if (arrived !== undefined) setLinked(arrived);
        })
        .catch(() => undefined);
    }, 3000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(poll);
    };
  }, [code, linked]);

  const left = code === null ? 0 : Math.max(0, Math.round((Date.parse(code.expiresAt) - now) / 1000));
  const expired = code !== null && left === 0;

  return (
    <main className={styles.page}>
      <LoginSky />
      <div className={styles.card} data-testid="slack-link-page">
        <header className={styles.header}>
          <div className={styles.logomark}>
            <span className={styles.logoIcon}>
              <OrknuxMark />
            </span>
            <p className={styles.wordmark}>orknux</p>
          </div>
          {/* Linked, the page says that and nothing else: no code to copy, nothing to link again. */}
          {linked !== null ? (
            <div className={styles.headings}>
              <h1 className={styles.title} data-testid="slack-link-done-title">{t('Slack account linked')}</h1>
              <p className={styles.subtitle} data-testid="slack-link-done">
                {filled(t('{slack} in Slack is now linked to your Orknux account {account}.'), {
                  slack: <Mention name={`@${linked.slackName ?? linked.slackUserId}`} />,
                  account: <strong>{session.username}</strong>,
                })}
              </p>
              <p className={styles.subtitle}>{t('Go back to Slack and ask again.')}</p>
            </div>
          ) : (
            <div className={styles.headings}>
              <h1 className={styles.title}>{t('Link your Slack account')}</h1>
              <p className={styles.subtitle}>
                {t('So an agent you message in Slack can use your Chrome extension. Copy this line and paste it to the Orknux bot in your Slack direct message.')}
              </p>
            </div>
          )}
        </header>

        {error !== null && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {linked !== null ? null : code !== null && !expired ? (
          <>
            <span className={pairing.issued}>
              <code className={pairing.link} data-testid="slack-link-message">
                {code.message}
              </code>
              <CopyButton text={code.message} label={t('Copy')} testId="slack-link-copy" />
            </span>
            <p className={styles.subtitle} data-testid="slack-link-expiry">
              {t('It works once, for {minutes}:{seconds} more.')
                .replace('{minutes}', String(Math.floor(left / 60)))
                .replace('{seconds}', String(left % 60).padStart(2, '0'))}
            </p>
          </>
        ) : code !== null ? (
          <p className={styles.subtitle}>{t('This code has run out.')}</p>
        ) : null}

        <div className={styles.actions}>
          {expired && linked === null && (
            <button type="button" className={styles.submit} onClick={() => void fresh()} data-testid="slack-link-again">
              {t('New code')}
            </button>
          )}
          <Link className={styles.resetLink} to="/preferences#slack">
            {t('Your linked Slack accounts')}
          </Link>
        </div>
        <Attribution />
      </div>
    </main>
  );
}
