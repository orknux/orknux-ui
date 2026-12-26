import type { NotificationCounts } from '../api/notifications';

/**
 * User-configurable preferences for what counts toward the unread badge in the
 * top-bar NotificationBell and, of the two about chats, the Chat/Channels
 * Notifications tab (#96, #155).
 *
 * Stored per user in localStorage (mirroring desktopNews.ts).
 */
export interface NotificationBadgePrefs {
  /** Count @-mentions and quoted replies from chats/channels (bell NOTE/chat notifications). */
  mentions: boolean;
  /** Count any unread message in channels and direct chats (sum of GroupChat.unreadCount). */
  anyMessage: boolean;
  /** Count issue comments, assignments, status changes, and task notifications. */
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

/**
 * What is unread in chats and channels: the number on the chat page's Notifications tab, which is about nothing
 * else (#155), and the chat part of the bell's.
 *
 * Uses the server's authoritative cross-workspace distinct union `chatMessagesOrMentions`
 * only when BOTH `anyMessage` and `mentions` are enabled; uses standalone `chatMessages`
 * when only `anyMessage` is enabled, and `chatMentions` when only `mentions` is enabled.
 */
export function countChatNotifications(counts: NotificationCounts, prefs: NotificationBadgePrefs): number {
  if (prefs.anyMessage) return Math.max(0, prefs.mentions ? counts.chatMessagesOrMentions : counts.chatMessages);
  return prefs.mentions ? Math.max(0, counts.chatMentions) : 0;
}

/** What the top-bar bell shows: the chats' number, and the issues and tasks. */
export function countBadgeNotifications(counts: NotificationCounts, prefs: NotificationBadgePrefs): number {
  const issuesPart = prefs.issuesAndTasks ? Math.max(0, counts.issuesAndTasks) : 0;
  return countChatNotifications(counts, prefs) + issuesPart;
}
