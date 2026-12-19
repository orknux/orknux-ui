import type { ConnectionType } from '../api/integrations';
import inboxIcon from '../assets/inbox.svg';
import mailIcon from '../assets/mail.svg';
import messageIcon from '../assets/message-square.svg';
import botMessageIcon from '../assets/bot-message-square.svg';
import plugIcon from '../assets/plug.svg';
import rssIcon from '../assets/rss.svg';
import slackIcon from '../assets/slack.svg';
import styles from './ConnectionIcon.module.css';

const ICONS: Record<ConnectionType, string> = {
  SLACK: slackIcon,
  SMTP: mailIcon,
  IMAP: inboxIcon,
  // A text message to a phone.
  SMPP: messageIcon,
  // What a Reddit connection is for: the feeds it reads. No vendor's mark, as for every kind but Slack.
  REDDIT: rssIcon,
  // A bot people write to; no vendor's mark, as for every kind but Slack.
  TEAMS: botMessageIcon,
  HTTP: plugIcon,
};

export interface ConnectionIconProps {
  type: ConnectionType;
  /** The workspace table shows the glyph on its own, without the boxed surround. */
  bare?: boolean;
}

/** The service glyph for a connection, boxed as the admin table shows it. */
export function ConnectionIcon({ type, bare = false }: ConnectionIconProps) {
  const glyph = <img src={ICONS[type]} alt="" width={14} height={14} />;
  if (bare) return <span className={styles.bare}>{glyph}</span>;

  return (
    <span className={styles.box} aria-hidden="true">
      {glyph}
    </span>
  );
}
