import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { acceptSlackLinkOffer, fetchSlackLinkOffer } from '../../api/slackLinks';
import type { SlackLink, SlackLinkOffer } from '../../api/slackLinks';
import { Attribution } from '../../components/Attribution';
import { OrknuxMark } from '../../components/OrknuxMark';
import type { SessionUser } from '../../api/session';
import { LoginSky } from '../login/LoginSky';
import styles from '../login/LoginPage.module.css';
import { t } from '../../i18n';
import { Mention, filled } from './slackMention';

/**
 * Where a Link button in a Slack direct message lands. The link is made for
 * the Slack user it was posted to and travels after the `#`, so it never
 * reaches a server log; the page says whom it would link to whom and waits
 * for a press - somebody could hand a person a link made for their own Slack
 * account, and that press, on a page naming them, is what stops it.
 */
export function SlackLinkAcceptPage({ session }: { session: SessionUser; onSignOut: () => void }) {
  const token = decodeURIComponent(window.location.hash.replace(/^#/, ''));
  const [offer, setOffer] = useState<SlackLinkOffer | null | undefined>(undefined);
  const [linked, setLinked] = useState<SlackLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (token === '') {
      setOffer(null);
      return;
    }
    fetchSlackLinkOffer(token)
      .then(setOffer)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not read the link.')));
  }, [token]);

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const done = await acceptSlackLinkOffer(token);
      if (done === null) setOffer(null);
      else setLinked(done);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : t('Could not link the account.'));
    } finally {
      setBusy(false);
    }
  }

  const me = session.username;
  const slackName = offer ? `@${offer.slackName ?? offer.slackUserId}` : '';

  return (
    <main className={styles.page}>
      <LoginSky />
      <div className={styles.card} data-testid="slack-link-accept">
        <header className={styles.header}>
          <div className={styles.logomark}>
            <span className={styles.logoIcon}>
              <OrknuxMark />
            </span>
            <p className={styles.wordmark}>orknux</p>
          </div>
          <div className={styles.headings}>
            <h1 className={styles.title} data-testid={linked !== null ? 'slack-link-done-title' : undefined}>
              {linked !== null ? t('Slack account linked') : t('Link your Slack account')}
            </h1>
          </div>
        </header>

        {error !== null && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {linked !== null ? (
          <p className={styles.subtitle} data-testid="slack-link-accept-done">
            {filled(t('Linked as {name}. Go back to Slack: the bot has said so there too.'), { name: <Mention name={`@${linked.slackName ?? linked.slackUserId}`} /> })}
          </p>
        ) : offer === null ? (
          <p className={styles.subtitle} data-testid="slack-link-accept-gone">
            {t('This link has run out or was used already. Send link to the Orknux bot in Slack for a new one.')}
          </p>
        ) : offer !== undefined ? (
          <>
            <p className={styles.subtitle} data-testid="slack-link-accept-ask">
              {filled(t('Link the Slack user {slack} to your Orknux account {me}?'), { slack: <Mention name={slackName} />, me: <strong>{me}</strong> })}
            </p>
            <p className={styles.subtitle}>
              {filled(t('What {slack} writes to the Orknux bot in a direct message will then be yours: your private memories, your own MCP servers and your browser. Link it only if {slack} is you.'), { slack: <Mention name={slackName} /> })}
            </p>
            {offer.linkedTo !== null && offer.linkedTo !== me && (
              <p className={styles.subtitle} data-testid="slack-link-accept-moves">
                {t('It is linked to {other} now; linking moves it to you.').replace('{other}', offer.linkedTo)}
              </p>
            )}
            <div className={styles.actions}>
              <button type="button" className={styles.submit} onClick={() => void accept()} disabled={busy} data-testid="slack-link-accept-confirm">
                {t('Link my account')}
              </button>
            </div>
          </>
        ) : null}

        <div className={styles.actions}>
          <Link className={styles.resetLink} to="/preferences#slack">
            {t('Your linked Slack accounts')}
          </Link>
        </div>
        <Attribution />
      </div>
    </main>
  );
}
