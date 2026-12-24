import type { Notification } from '../api/notifications';

/**
 * User-configurable preferences for what counts toward the unread badge in the
 * top-bar NotificationBell and the Chat/Channels Notifications tab (#96).
 *
 * Stored per user in localStorage (mirroring desktopNews.ts).
 */
export interface NotificationBadgePrefs {
  /** Count @-mentions and quoted replies from chats/channels (bell NOTE/chat notifications). */
  mentions: boolean;
  /** Count any unread message in channels and direct chats (sum of GroupChat.unreadCount). */
  anyMessage: boolean;
  /** Count issue comments, assignments, status changes, and task notifications in the bell. */
  issuesAndTasks: boolean;
}

export const DEFAULT_BADGE_PREFS: NotificationBadgePrefs = {
  mentions: true,
  anyMessage: false,
  issuesAndTasks: true,
};

export const NOTIFICATION_BADGE_PREFS_CHANGED = 'orknux:notification-badge-prefs-changed';

function storageKey(username: string): string {
  return `orknux.notificationBadgePrefs.${username.toLowerCase()}`;
}

export function readBadgePrefs(username: string | null | undefined): NotificationBadgePrefs {
  if (!username) return { ...DEFAULT_BADGE_PREFS };
  try {
    const raw = window.localStorage.getItem(storageKey(username));
    if (!raw) return { ...DEFAULT_BADGE_PREFS };
    const parsed = JSON.parse(raw) as Partial<NotificationBadgePrefs>;
    return {
      mentions: typeof parsed.mentions === 'boolean' ? parsed.mentions : DEFAULT_BADGE_PREFS.mentions,
      anyMessage: typeof parsed.anyMessage === 'boolean' ? parsed.anyMessage : DEFAULT_BADGE_PREFS.anyMessage,
      issuesAndTasks: typeof parsed.issuesAndTasks === 'boolean' ? parsed.issuesAndTasks : DEFAULT_BADGE_PREFS.issuesAndTasks,
    };
  } catch {
    return { ...DEFAULT_BADGE_PREFS };
  }
}

export function saveBadgePrefs(username: string, prefs: NotificationBadgePrefs): void {
  try {
    window.localStorage.setItem(storageKey(username), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
  window.dispatchEvent(new Event(NOTIFICATION_BADGE_PREFS_CHANGED));
}

export function isDefaultBadgePrefs(prefs: NotificationBadgePrefs): boolean {
  return (
    prefs.mentions === DEFAULT_BADGE_PREFS.mentions &&
    prefs.anyMessage === DEFAULT_BADGE_PREFS.anyMessage &&
    prefs.issuesAndTasks === DEFAULT_BADGE_PREFS.issuesAndTasks
  );
}

export function isChatNotification(note: Pick<Notification, 'link' | 'kind'>): boolean {
  return (note.link?.startsWith('/chat') ?? false) || note.kind === 'NOTE';
}

export function countBellNotifications(
  notifications: Notification[],
  prefs: NotificationBadgePrefs,
  channelUnreadTotal: number,
): number {
  let total = 0;
  for (const note of notifications) {
    if (!note.unread) continue;
    const chat = isChatNotification(note);
    if (chat && prefs.mentions) total += 1;
    else if (!chat && prefs.issuesAndTasks) total += 1;
  }
  if (prefs.anyMessage) total += Math.max(0, channelUnreadTotal);
  return total;
}

export function countChatTabNotifications(
  notifications: Notification[],
  prefs: NotificationBadgePrefs,
  channelUnreadTotal: number,
): number {
  let total = 0;
  if (prefs.mentions) {
    for (const note of notifications) {
      if (note.unread && isChatNotification(note)) total += 1;
    }
  }
  if (prefs.anyMessage) total += Math.max(0, channelUnreadTotal);
  return total;
}
