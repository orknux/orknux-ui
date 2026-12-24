import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { fetchDirectChats, fetchGroupChats } from '../api/groupChats';
import { readRelation } from '../api/issues';
import { fetchNotificationCount, fetchNotifications, NOTIFICATIONS_READ, readNotifications } from '../api/notifications';
import type { Notification } from '../api/notifications';
import { timeAgo } from '../api/tools';
import bellIcon from '../assets/bell.svg';
import { useLastWorkspaceId } from '../session/lastWorkspace';
import {
  countBellNotifications,
  isDefaultBadgePrefs,
  NOTIFICATION_BADGE_PREFS_CHANGED,
  readBadgePrefs,
} from '../session/notificationBadgePrefs';
import { FieldHint } from './FieldHint';
import styles from './NotificationBell.module.css';
import { t } from '../i18n';

/**
 * How often the count is asked for while somebody has the page open. The
 * chat list asks for its unread counts on the same beat, so the two corners
 * that say "something new" never disagree for long.
 */
export const ASK_EVERY_MS = 60_000;

/** What each kind reads as, in the words somebody would use about it; each a literal `t`, so the catalogue check can find it. */
export const SAYS: Record<Notification['kind'], string> = {
  OPENED: t('new issue'),
  ASSIGNED: t('assigned to you'),
  STATUS: t('changed state'),
  COMMENT: t('new comment'),
  MENTIONED: t('mentioned you'),
  OBSERVING: t('you are now an observer'),
  LINKED: t('linked'),
  TASK_WAITING: t('a task needs you'),
  TASK_FINISHED: t('a task finished'),
  NOTE: t('a note for you'),
};

/**
 * What has happened that concerns whoever is signed in.
 *
 * It reads the same feed an assistant reads over MCP, deliberately: two records
 * of what happened on an issue would eventually disagree, and the one nobody is
 * looking at would be the one that was right.
 *
 * The count is asked for on a timer rather than pushed. A socket held open for
 * a number that changes a few times a day is a socket to reconnect, authorise
 * and reason about; a minute of staleness on a bell is not something anybody
 * notices, and coming back to the window asks again anyway.
 */
export function NotificationBell({ username }: { username?: string } = {}) {
  const [waiting, setWaiting] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[] | null>(null);
  /** Whether the list could not be read - said as that, never as an empty list. */
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const lastWorkspaceId = useLastWorkspaceId();

  useEffect(() => {
    let current = true;
    async function ask() {
      const prefs = readBadgePrefs(username);
      try {
        if (isDefaultBadgePrefs(prefs)) {
          const count = await fetchNotificationCount();
          if (current) setWaiting(count);
          return;
        }
        const [notes, channelUnread] = await Promise.all([
          prefs.mentions || prefs.issuesAndTasks ? fetchNotifications(50) : Promise.resolve<Notification[]>([]),
          prefs.anyMessage && lastWorkspaceId
            ? Promise.all([
                fetchGroupChats(lastWorkspaceId).catch(() => []),
                fetchDirectChats(lastWorkspaceId).catch(() => []),
              ]).then(([groups, directs]) =>
                groups.reduce((s, c) => s + (c.unreadCount || 0), 0) +
                directs.reduce((s, c) => s + (c.unreadCount || 0), 0),
              )
            : Promise.resolve(0),
        ]);
        if (current) setWaiting(countBellNotifications(notes, prefs, channelUnread));
      } catch {
        // A bell that cannot be counted is a bell that shows nothing, not an
        // error over the page: whatever is wrong, it is not this person's
        // problem to read about here. Nothing, too, rather than the last
        // number - a count kept from before the failure is a count of nothing.
        if (current) setWaiting(0);
      }
    }

    void ask();
    const timer = window.setInterval(() => void ask(), ASK_EVERY_MS);
    const onRefresh = () => void ask();
    window.addEventListener('focus', onRefresh);
    window.addEventListener(NOTIFICATIONS_READ, onRefresh);
    window.addEventListener(NOTIFICATION_BADGE_PREFS_CHANGED, onRefresh);
    return () => {
      current = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onRefresh);
      window.removeEventListener(NOTIFICATIONS_READ, onRefresh);
      window.removeEventListener(NOTIFICATION_BADGE_PREFS_CHANGED, onRefresh);
    };
  }, [username, lastWorkspaceId]);

  /* Clicking anywhere else closes it, which is what a panel like this must do. */
  useEffect(() => {
    if (!open) return;
    function onDown(event: MouseEvent) {
      if (box.current !== null && !box.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function show() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setItems(null);
    setFailed(false);
    try {
      const found = await fetchNotifications();
      setItems(found);
      /*
       * Opening the panel is what says they have been seen, and the count goes
       * to nothing there and then rather than after the server answers -
       * somebody who has just read them should not watch a number linger.
       */
      const prefs = readBadgePrefs(username);
      if (found.some((item) => item.unread)) {
        if (!prefs.anyMessage) setWaiting(0);
        await readNotifications();
      }
    } catch {
      /*
       * Said as a failure. It used to be drawn as an empty list - "Nothing
       * yet." under a bell still showing 9+ - while the server was restarting.
       * Opening the bell again asks again.
       */
      setFailed(true);
      setItems([]);
    }
  }

  return (
    <div className={styles.bell} ref={box}>
      <button
        type="button"
        className={styles.button}
        onClick={() => void show()}
        aria-label={waiting === 0 ? 'Notifications' : `Notifications, ${waiting} waiting`}
        aria-expanded={open}
        title={t('What has happened that concerns you')}
      >
        <img src={bellIcon} alt="" width={16} height={16} />
        {waiting > 0 && <span className={styles.count} data-testid="notification-bell-count">{waiting > 9 ? '9+' : waiting}</span>}
      </button>

      {open && (
        <div className={styles.panel} role="dialog" aria-label={t('Notifications')}>
          {items === null && <p className={styles.notice}>{t('Looking…')}</p>}
          {/*
            Split the way the rules split a status line. "Nothing yet." stops
            being true the moment there is a notification; "anything on your
            issues will appear here" is true of a full panel as well, so it is
            what the panel is *for* rather than what it is showing. Moved, not
            dropped - it is the only sentence anywhere that says what fills this.
          */}
          {failed && (
            <p className={styles.notice} role="alert" data-testid="notifications-failed">
              {t('Notifications could not be loaded. Open the bell again to retry.')}
            </p>
          )}
          {!failed && items !== null && items.length === 0 && (
            <p className={styles.notice}>
              <span className={styles.labelWithHint}>
                {t('Nothing yet.')}
                <FieldHint label={t('Nothing yet')}>
                  {t('Anything on your issues will appear here — a comment, an assignment, a change of status on something you reported or are watching.')}
                </FieldHint>
              </span>
            </p>
          )}
          {items?.map((item) => (
            <Link
              key={item.id}
              /*
                The unread ones are marked rather than being the only ones
                shown. The panel is what happened; the number on the bell is
                what is new (issue #114).
              */
              className={item.unread ? `${styles.item} ${styles.itemUnread}` : styles.item}
              /* Whichever of the two subjects this one is about. */
              to={
                item.kind === 'NOTE'
                  ? (item.link ?? '/chat')
                  : item.taskId !== null
                    ? `/workspace/${item.workspaceId}/tasks/${item.taskId}`
                    : `/workspace/${item.workspaceId}/issues/${item.issueNumber}`
              }
              onClick={() => setOpen(false)}
            >
              <span className={styles.itemHead}>
                <span className={styles.kind}>{SAYS[item.kind]}</span>
                <span className={styles.when}>{timeAgo(item.at)}</span>
              </span>
              <span className={styles.title}>
                {/* A note is what an agent wrote: its message is the title. */}
                {item.kind === 'NOTE'
                  ? (item.says ?? '').slice(0, 140)
                  : item.taskId !== null ? item.taskTitle : `#${item.issueNumber} ${item.issueTitle}`}
              </span>
              <span className={styles.by}>
                {item.actor}
                {/* What a parked task is waiting for, which is the whole of why
                    somebody would get up and look at it. */}
                {item.kind === 'TASK_WAITING' && item.says !== null
                  ? `: ${item.says.slice(0, 90)}`
                  : ''}
                {/*
                  The words themselves, for the two kinds that have any - and
                  for a link, the relation, which is the whole of what happened:
                  "linked" alone says nothing anybody can act on.
                */}
                {item.says !== null && (item.kind === 'COMMENT' || item.kind === 'MENTIONED')
                  ? `: ${item.says.slice(0, 90)}`
                  : ''}
                {item.kind === 'LINKED' ? `: this ${readRelation(item.says) ?? 'was linked'}` : ''}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
