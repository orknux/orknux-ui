import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchMySlackLinks, unlinkSlack } from '../../api/slackLinks';
import type { SlackLink } from '../../api/slackLinks';
import { t } from '../../i18n';
import { formatAt } from '../../session/timeZone';
import own from './SlackLinks.module.css';

const DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };

/**
 * The person's linked Slack accounts, on Preferences: each with Unlink, and a
 * way to link another - the same page an agent sends from a Slack direct
 * message, which makes the code at once.
 */
export function SlackLinks({ buttonClassName }: { buttonClassName: string }) {
  const [links, setLinks] = useState<SlackLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => setLinks(await fetchMySlackLinks()), []);

  useEffect(() => {
    load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not load the Slack accounts.')));
  }, [load]);

  async function unlink(link: SlackLink) {
    if (!window.confirm(t('Unlink {name}? An agent answering it in Slack will no longer use your Chrome.').replace('{name}', link.slackName ?? link.slackUserId))) return;
    setError(null);
    try {
      await unlinkSlack(link.id);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not unlink it.'));
    }
  }

  return (
    <div className={own.list} data-testid="slack-links">
      {error !== null && (
        <p className={own.error} role="alert">
          {error}
        </p>
      )}
      {links?.length === 0 && <p className={own.note}>{t('No Slack account is linked.')}</p>}
      {/* A list of its own, each account a row: told apart from the label above and from the button below. */}
      {links !== null && links.length > 0 && (
        <ul className={own.accounts} data-testid="slack-link-list">
          {links.map((link) => {
            const name = link.slackName ?? link.slackUserId;
            return (
              <li className={own.account} key={link.id} data-slack-link={link.slackUserId}>
                <span className={own.avatar} aria-hidden="true">
                  {name.trim().charAt(0).toUpperCase() || '?'}
                </span>
                <span className={own.who}>
                  <span className={own.name}>{name}</span>
                  <span className={own.detail}>
                    {t('Slack user {id} · linked {date}')
                      .replace('{id}', link.slackUserId)
                      .replace('{date}', formatAt(new Date(link.linkedAt), DATE))}
                  </span>
                </span>
                <button type="button" className={own.unlink} onClick={() => void unlink(link)} data-slack-unlink={link.slackUserId}>
                  {t('Unlink')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Link className={buttonClassName} to="/link/slack" data-testid="slack-link-start">
        {t('Link a Slack account')}
      </Link>
    </div>
  );
}
