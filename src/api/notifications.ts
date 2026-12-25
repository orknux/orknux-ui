import { graphql } from './client';

/**
 * What kind of thing happened.
 *
 * Nearly all of them are about an issue. The last two are about a task, which is
 * why the subject on a notification is two nullable pairs rather than one: a
 * task that stops for permission has to reach somebody, and there is one desk in
 * this product where an event becomes news.
 */
export type NotificationKind =
  | 'OPENED'
  | 'ASSIGNED'
  | 'STATUS'
  | 'COMMENT'
  | 'MENTIONED'
  | 'OBSERVING'
  | 'LINKED'
  | 'TASK_WAITING'
  | 'TASK_FINISHED'
  | 'NOTE';

/**
 * One thing that happened, as the bell shows it.
 *
 * The same feed an assistant reads over MCP: one record of what happened, read
 * two ways, rather than two records that can disagree.
 */
export interface Notification {
  id: string;
  workspaceId: string;
  /** The issue it is about, and null when it is about a task. */
  issueNumber: number | null;
  issueTitle: string | null;
  /** The task it is about, and null when it is about an issue. */
  taskId: string | null;
  taskTitle: string | null;
  kind: NotificationKind;
  /** Whoever did it; never the person reading, since your own doing is not news. */
  actor: string;
  /** What was said, the status it moved to, or the link that was made as "BLOCKS #4". */
  says: string | null;
  /** Where a NOTE opens - its conversation, as a path; absent from a server older than notes. */
  link?: string | null;
  at: string;
  /** Still unread when it was asked for. The bell counts these; the panel shows everything. */
  unread: boolean;
}

const FIELDS = 'id workspaceId issueNumber issueTitle taskId taskTitle kind actor says at unread link';

export async function fetchNotifications(limit?: number): Promise<Notification[]> {
  const data = await graphql<{ myNotifications: Notification[] }>(
    `query ($limit: Int) { myNotifications(limit: $limit) { ${FIELDS} } }`,
    { limit: limit ?? null },
  );
  return data.myNotifications;
}

/** Just the number, which is all the bell itself needs and is asked for often. */
export async function fetchNotificationCount(): Promise<number> {
  const data = await graphql<{ myNotificationCount: number }>(`query { myNotificationCount }`);
  return data.myNotificationCount;
}

export interface NotificationCounts {
  total: number;
  chatMentions: number;
  chatMessages: number;
  chatMessagesOrMentions: number;
  issuesAndTasks: number;
}

/** Authoritative unread counts by category across all visible workspaces, without the 50-item feed cap (#96). */
export async function fetchNotificationCounts(): Promise<NotificationCounts> {
  const data = await graphql<{ myNotificationCounts: NotificationCounts }>(
    `query { myNotificationCounts { total chatMentions chatMessages chatMessagesOrMentions issuesAndTasks } }`,
  );
  // An answer without them is a failed count, which every caller has words or zeros for; drawn as it came, it blanked the page.
  if (!data.myNotificationCounts) throw new Error('The server answered without the notification counts.');
  return data.myNotificationCounts;
}

/** Said on the window once they are read, wherever that was done: the bell and the chat page's list each hold a copy. Its detail is the one that was, or none for all of them. */
export const NOTIFICATIONS_READ = 'orknux:notifications-read';

/** Says one has been opened, which leaves the rest waiting. A server older than this has no such thing, and it stays unread there. */
export async function readNotification(id: string): Promise<void> {
  await graphql<{ readMyNotification: boolean }>(`mutation ($id: ID!) { readMyNotification(id: $id) }`, { id });
  window.dispatchEvent(new CustomEvent(NOTIFICATIONS_READ, { detail: id }));
}

/** Says they have been seen. Separate from reading them, or the count would never show. */
export async function readNotifications(): Promise<number> {
  const data = await graphql<{ readMyNotifications: number }>(`mutation { readMyNotifications }`);
  window.dispatchEvent(new Event(NOTIFICATIONS_READ));
  return data.readMyNotifications;
}
