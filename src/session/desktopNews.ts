import { ownAssistant } from './ownAssistants';
import { graphql } from '../api/client';
import { currentSession } from '../api/session';
import { fetchFocusedChannels, fetchNotifications } from '../api/notifications';
import type { Notification } from '../api/notifications';
import { readRelation } from '../api/issues';
import { SAYS } from '../components/NotificationBell';
import { cachedWorkspaces, loadWorkspaces } from './workspaces';
import { desktopCanNotify, notifyDesktop } from './desktop';
import type { DesktopNotice } from './desktop';
import { t, tf } from '../i18n';

/**
 * What the desktop app says as the system's own notifications: what the bell
 * has that is new, an answer in one of the person's chats, and an agent in one
 * of them waiting on a question - each once, and never for the page in front of
 * them.
 *
 * Decided here rather than in the app because this is the side that knows what
 * is new. The app keeps "never twice" across every tab and window, which each
 * page sending its own copy needs, gathers a burst into one, and holds the
 * tray's Mute; this keeps the switch on Preferences and the rule about the page
 * in front of somebody, which only a page can know.
 */

const KEY = 'orknux.desktopNotifications';

/**
 * How often to look. Faster than the bell's minute, because a notification is
 * how somebody who has gone to another window hears that the answer they are
 * waiting for has come, and a minute of that is a minute of somebody waiting.
 */
export const DESKTOP_NEWS_EVERY_MS = 15_000;
/** How many workspaces' chats are looked through, in one request. */
const WORKSPACES_WATCHED = 20;
/** How recently a chat must have moved for a question in it to be looked for, and how many such chats. */
const ASKING_WITHIN_MS = 6 * 60 * 60 * 1000;
const ASKING_CHATS = 5;

/**
 * Whether this person has desktop notifications on: on until switched off.
 *
 * Kept in this browser - this app's window - rather than on the server, as the
 * tab keys are: it is about this machine's notifications, and a person with the
 * app on two machines may want them on one. Per person, because one app may be
 * signed into by more than one.
 */
export function desktopNotificationsOn(username: string): boolean {
  try {
    return window.localStorage.getItem(`${KEY}.${username}`) !== 'false';
  } catch {
    return true;
  }
}

export function setDesktopNotifications(username: string, on: boolean): void {
  try {
    window.localStorage.setItem(`${KEY}.${username}`, String(on));
  } catch {
    // Storage refused: the switch stays as it was, which is on.
  }
}

/** The page a path names, normalized so a channel message anchor (`?message=N`) still matches that channel (#85). */
function pageOf(url: string): string {
  const parsed = new URL(url, window.location.origin);
  const path = parsed.pathname.replace(/\/+$/, '') || '/';
  // A channel/DM notification links to `/chat/group/:id?message=N`, while the open channel URL is `/chat/group/:id`.
  if (/^\/chat\/group\/\d+$/.test(path)) return path;
  // Issue and task pages match regardless of anchor/tab query parameters.
  if (/^\/workspace\/\d+\/(issues|tasks)\/\d+$/.test(path)) return path;
  return `${path}${parsed.search}`;
}

/** Whether `url` is the page in front of somebody right now: this window focused, and on it. */
export function inFront(url: string | null): boolean {
  if (url === null || !document.hasFocus()) return false;
  return pageOf(url) === pageOf(window.location.pathname + window.location.search);
}

/** One bell item as a notification: what it is about, and who did what. */
export function noticeOfNews(item: Notification): DesktopNotice {
  const isNote = item.kind === 'NOTE' || (item.taskId === null && item.issueNumber === null);
  if (isNote) {
    const text = (item.says ?? '').trim();
    return {
      id: `news:${item.id}`,
      title: text !== '' ? text.slice(0, 140) : SAYS[item.kind],
      body: `${item.actor} · ${SAYS[item.kind]}`,
      url: item.link ?? '/chat',
    };
  }
  const onTask = item.taskId !== null;
  const words =
    item.kind === 'LINKED'
      ? tf('this {relation}', { relation: readRelation(item.says) ?? t('was linked') })
      : item.says !== null && ['COMMENT', 'MENTIONED', 'TASK_WAITING'].includes(item.kind)
        ? item.says.slice(0, 140)
        : null;
  return {
    id: `news:${item.id}`,
    title: onTask ? (item.taskTitle ?? SAYS[item.kind]) : `#${item.issueNumber} ${item.issueTitle ?? ''}`.trim(),
    body: `${item.actor} · ${SAYS[item.kind]}${words === null ? '' : `: ${words}`}`,
    url: onTask ? `/workspace/${item.workspaceId}/tasks/${item.taskId}` : `/workspace/${item.workspaceId}/issues/${item.issueNumber}`,
  };
}

interface WatchedChat {
  id: string;
  title: string;
  unreadCount: number;
  agentName: string | null;
  modelName: string | null;
  answeredBy?: string | null;
  lastMessageAt: string | null;
  llmSessionId: string | null;
}

interface OpenQuestion {
  id: string;
  askedBy: string | null;
  question: string;
  chosen: string | null;
}

/** Who answers in a chat, as a person would name them. */
function answererOf(chat: WatchedChat): string {
  if (chat.agentName !== null) return chat.agentName;
  const own = ownAssistant(chat.answeredBy);
  if (own !== null) return own.program;
  return chat.modelName ?? 'Orknux';
}

/** Every chat of the person's in the workspaces they can see, in one request rather than one per workspace. */
async function chatsOf(workspaceIds: string[]): Promise<WatchedChat[]> {
  if (workspaceIds.length === 0) return [];
  const fields = 'id title unreadCount agentName modelName answeredBy lastMessageAt llmSessionId';
  const params = workspaceIds.map((_, i) => `$w${i}: ID!`).join(', ');
  const asks = workspaceIds.map((_, i) => `w${i}: chatSessions(workspaceId: $w${i}) { ${fields} }`).join(' ');
  const variables = Object.fromEntries(workspaceIds.map((id, i) => [`w${i}`, id]));
  const data = await graphql<Record<string, WatchedChat[]>>(`query DesktopChats(${params}) { ${asks} }`, variables);
  return Object.values(data).flat();
}

/** The questions put in a few chats' sessions, by chat, in one request. */
async function questionsOf(chats: WatchedChat[]): Promise<Map<WatchedChat, OpenQuestion[]>> {
  const found = new Map<WatchedChat, OpenQuestion[]>();
  if (chats.length === 0) return found;
  const params = chats.map((_, i) => `$s${i}: ID!`).join(', ');
  const asks = chats.map((_, i) => `s${i}: sessionRequests(sessionId: $s${i}) { id askedBy question chosen }`).join(' ');
  const variables = Object.fromEntries(chats.map((chat, i) => [`s${i}`, chat.llmSessionId]));
  const data = await graphql<Record<string, OpenQuestion[]>>(`query DesktopQuestions(${params}) { ${asks} }`, variables);
  chats.forEach((chat, i) => found.set(chat, data[`s${i}`] ?? []));
  return found;
}

/** The one watch of this page, once started; see startDesktopNews. */
let watching: (() => void) | null = null;

/**
 * Starts the watch once for the life of the page, from the signed-in shell.
 * Not with the shell: every page draws its own, and a watch begun again on each
 * would take a new first look on each, and an answer that came between the last
 * look and a move to another page would be counted as already there.
 */
export function startDesktopNews(): void {
  if (watching === null) watching = watchDesktopNews();
}

/**
 * Starts watching, in the desktop app only, and hands back the way to stop.
 *
 * The first look at each thing is where it stands, not news: what was already
 * there when the page opened is what the bell and the chat list show, and a
 * start that announced all of it would be a column of notifications for things
 * somebody has seen. So is anything that happens while the switch is off - it
 * is not said when the switch comes back on.
 */
export function watchDesktopNews(): () => void {
  if (!desktopCanNotify()) return () => undefined;
  let stopped = false;
  let busy = false;
  let username: string | null = null;
  const sent = new Set<string>();
  let news: Set<string> | null = null;
  let counts: Map<string, number> | null = null;
  let questions: Set<string> | null = null;

  const on = () => username !== null && desktopNotificationsOn(username);
  const say = (notice: DesktopNotice) => {
    if (stopped || sent.has(notice.id) || !on() || inFront(notice.url)) return;
    sent.add(notice.id);
    notifyDesktop(notice);
  };

  async function lookAtNews() {
    const [items, focusedIds] = await Promise.all([
      fetchNotifications(10),
      fetchFocusedChannels().catch(() => [] as string[]),
    ]);
    const focusedPaths = new Set(focusedIds.map((id) => `/chat/group/${id}`));
    const known = news;
    news = new Set([...(known ?? []), ...items.map((item) => item.id)]);
    if (known === null) return;
    items
      .filter((item) => item.unread && !known.has(item.id))
      .forEach((item) => {
        const notice = noticeOfNews(item);
        if (notice.url !== null && focusedPaths.has(pageOf(notice.url))) return;
        say(notice);
      });
  }

  async function lookAtChats() {
    const workspaces = cachedWorkspaces() ?? (await loadWorkspaces(50));
    const chats = await chatsOf(workspaces.slice(0, WORKSPACES_WATCHED).map((workspace) => workspace.id));
    const before = counts;
    counts = new Map(chats.map((chat) => [chat.id, chat.unreadCount]));
    if (before !== null) {
      chats
        .filter((chat) => chat.unreadCount > (before.get(chat.id) ?? 0))
        .forEach((chat) =>
          say({
            id: `chat:${chat.id}:${chat.unreadCount}:${chat.lastMessageAt ?? ''}`,
            title: tf('{agent} answered in {chat}', { agent: answererOf(chat), chat: chat.title }),
            body: t('Open the chat to read the answer.'),
            url: `/chat/${chat.id}`,
          }),
        );
    }

    // A question is put during a turn, so it is looked for only in chats that moved lately.
    const lately = Date.now() - ASKING_WITHIN_MS;
    const moving = chats
      .filter((chat) => chat.llmSessionId !== null && chat.lastMessageAt !== null && Date.parse(chat.lastMessageAt) > lately)
      .sort((a, b) => Date.parse(b.lastMessageAt ?? '') - Date.parse(a.lastMessageAt ?? ''))
      .slice(0, ASKING_CHATS);
    const asked = await questionsOf(moving);
    const known = questions;
    questions = new Set(known ?? []);
    asked.forEach((list, chat) =>
      list
        .filter((question) => question.chosen === null)
        .forEach((question) => {
          questions?.add(question.id);
          if (known === null || known.has(question.id)) return;
          say({
            id: `ask:${question.id}`,
            title: tf('{agent} is waiting for your answer in {chat}', { agent: question.askedBy ?? answererOf(chat), chat: chat.title }),
            body: question.question.slice(0, 200),
            url: `/chat/${chat.id}`,
          });
        }),
    );
  }

  async function look() {
    if (stopped || busy) return;
    busy = true;
    try {
      if (username === null) username = (await currentSession())?.username ?? null;
      if (username === null) return;
      // Each on its own: a chat list that cannot be read is no reason to stay quiet about the bell.
      await lookAtNews().catch(() => {
        // Signed out, perhaps, or somebody else signed in: whose switch it is is asked again.
        username = null;
      });
      await lookAtChats().catch(() => undefined);
    } catch {
      // Not signed in, or the server away for a moment: the next look asks again.
    } finally {
      busy = false;
    }
  }

  void look();
  const timer = window.setInterval(() => void look(), DESKTOP_NEWS_EVERY_MS);
  // Leaving the window is when news starts to matter, so look then too.
  const left = () => void look();
  window.addEventListener('blur', left);
  return () => {
    stopped = true;
    window.clearInterval(timer);
    window.removeEventListener('blur', left);
  };
}
