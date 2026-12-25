import type { Notification, NotificationCounts } from '../api/notifications';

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

export function isChatNotification(note: Pick<Notification, 'link' | 'kind'>): boolean {
  return (note.link?.startsWith('/chat') ?? false) || note.kind === 'NOTE';
}

/**
 * Computes the unified unread badge count used by BOTH the top-bar NotificationBell
 * and the Chat/Channels Notifications tab (#96).
 *
 * Uses the server's authoritative cross-workspace distinct union `chatMessagesOrMentions`
 * only when BOTH `anyMessage` and `mentions` are enabled; uses standalone `chatMessages`
 * when only `anyMessage` is enabled, and `chatMentions` when only `mentions` is enabled.
 */
export function countBadgeNotifications(
  counts: NotificationCounts,
  prefs: NotificationBadgePrefs,
): number {
  const chatPart =
    prefs.anyMessage && prefs.mentions
      ? Math.max(0, counts.chatMessagesOrMentions)
      : prefs.anyMessage
        ? Math.max(0, counts.chatMessages)
        : prefs.mentions
          ? Math.max(0, counts.chatMentions)
          : 0;
  const issuesPart = prefs.issuesAndTasks ? Math.max(0, counts.issuesAndTasks) : 0;
  return chatPart + issuesPart;
}
