import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatAt, moment } from '../../session/timeZone';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';

import {
  addGroupChatAgent,
  addGroupChatPerson,
  deleteGroupChat,
  fetchGroupChat,
  fetchGroupChatCandidates,
  fetchGroupChatMessages,
  fetchGroupChatNotices,
  FollowRefused,
  followGroupChat,
  leaveGroupChat,
  markGroupChatRead,
  removeGroupChatMember,
  renameGroupChat,
  sendGroupChatMessage,
  stopGroupChatAgent,
} from '../../api/groupChats';
import type {
  GroupChat,
  GroupChatCandidates,
  GroupChatMember,
  GroupChatMessage,
  GroupChatNotice,
  GroupChatReplies,
  GroupWorkFrame,
  GroupWorking,
} from '../../api/groupChats';
import type { ItemLink } from '../../api/chat';
import { givenUp } from '../../api/sse';
import { CallLine } from '../../components/CallLine';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Loader } from '../../components/Loader';
import { Markdown } from '../../components/Markdown';
import { Select } from '../../components/Select';
import { Thinking } from '../../components/Thinking';
import { t, tf } from '../../i18n';
import { currentLanguage } from '../../session/language';
import styles from './GroupChatView.module.css';
import chat from './ChatPage.module.css';
import cpuIcon from '../../assets/cpu.svg';
import userIcon from '../../assets/user.svg';
import usersIcon from '../../assets/users.svg';

export interface GroupChatViewProps {
  groupId: string;
  /** The signed-in person's username: what marks their own lines and @-mentions of them. */
  me: string;
  /** Something about the group chat changed that the sidebar shows - its name, its unread count. */
  onChanged: () => void;
  /** It is gone for this reader: deleted, left, or they were taken out. */
  onGone: () => void;
}

/** How long a page waits before following again after the stream ended. */
const FOLLOW_AGAIN_MS = 1500;
const FOLLOW_MOST_MS = 30_000;

/** How long a note about an agent - it passed, it was stopped - stays under the messages. */
const NOTE_MS = 6000;

/** One thing a click on "is working" shows: a thought, a call with what came back, or a remark between calls. */
type WorkLine =
  | { kind: 'thinking'; text: string; millis: number | null; live: boolean }
  | { kind: 'call'; at: number; tool: string; arguments: string; result: string | null; failed: boolean; link: ItemLink | null }
  | { kind: 'said'; text: string };

/** The frames of one turn, folded into the lines the chat itself draws for a turn. */
export function workLines(frames: GroupWorkFrame[]): WorkLine[] {
  const lines: WorkLine[] = [];
  const seen = new Set<number>();
  for (const frame of [...frames].sort((a, b) => a.n - b.n)) {
    if (seen.has(frame.n)) continue;
    seen.add(frame.n);
    const payload = frame.payload;
    const last = lines[lines.length - 1];
    switch (frame.event) {
      case 'thinking':
        if (last?.kind === 'thinking' && last.live) last.text += String(payload.text ?? '');
        else lines.push({ kind: 'thinking', text: String(payload.text ?? ''), millis: null, live: true });
        break;
      case 'thought':
        if (last?.kind === 'thinking' && last.live) {
          last.text = String(payload.text ?? last.text);
          last.millis = typeof payload.millis === 'number' ? payload.millis : null;
          last.live = false;
        } else {
          lines.push({ kind: 'thinking', text: String(payload.text ?? ''), millis: typeof payload.millis === 'number' ? payload.millis : null, live: false });
        }
        break;
      case 'call':
        lines.push({
          kind: 'call',
          at: Number(payload.at),
          tool: String(payload.tool ?? ''),
          arguments: String(payload.arguments ?? ''),
          result: null,
          failed: false,
          link: null,
        });
        break;
      case 'called': {
        const call = lines.find((line): line is Extract<WorkLine, { kind: 'call' }> => line.kind === 'call' && line.at === Number(payload.at));
        if (call !== undefined) {
          call.result = String(payload.result ?? '');
          call.failed = payload.failed === true;
          call.link = (payload.link as ItemLink | null | undefined) ?? null;
        }
        break;
      }
      case 'said':
        lines.push({ kind: 'said', text: String(payload.text ?? '') });
        break;
      default:
        break;
    }
  }
  return lines;
}

/** The @-token being typed just before the caret, and where it starts; null where the caret is not in one. */
function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([^\s@]*)$/.exec(before);
  if (match === null) return null;
  return { start: before.length - match[2].length - 1, query: match[2] };
}

/**
 * What @ offers: somebody already in the group chat, or somebody of the workspace who is not
 * yet - choosing one of those invites them first and names them once they are in.
 */
type Offer =
  | { kind: 'member'; member: GroupChatMember }
  | { kind: 'person'; username: string; name: string }
  | { kind: 'agent'; agentId: string; name: string };

function offerKey(offer: Offer): string {
  return offer.kind === 'member' ? `m:${offer.member.id}` : offer.kind === 'person' ? `p:${offer.username}` : `a:${offer.agentId}`;
}

/** Person or Agent, as an icon and a word: who is a model and who is somebody typing is never left to a name. */
export function KindTag({ agent }: { agent: boolean }) {
  return (
    <span className={agent ? styles.kindTagAgent : styles.kindTag} data-kind-tag={agent ? 'AGENT' : 'PERSON'}>
      <img src={agent ? cpuIcon : userIcon} alt="" width={12} height={12} />
      {agent ? t('Agent') : t('Person')}
    </span>
  );
}

/** "2 people", in the plural form the language in force wants for the number. */
export function peopleCount(count: number): string {
  const form = new Intl.PluralRules(currentLanguage()).select(count);
  return count === 1 ? tf('{count} person', { count }, form) : tf('{count} people', { count }, form);
}

/** "1 agent", in the plural form the language in force wants for the number. */
export function agentCount(count: number): string {
  const form = new Intl.PluralRules(currentLanguage()).select(count);
  return count === 1 ? tf('{count} agent', { count }, form) : tf('{count} agents', { count }, form);
}

/**
 * A notice as a sentence in the reader's language, built from its parts rather than read off the server's
 * English, which is the agents'. Several names are joined as the language joins a list.
 */
export function noticeSentence(notice: GroupChatNotice): string {
  const actor = notice.actorName;
  const who = new Intl.ListFormat(currentLanguage(), { type: 'conjunction' }).format([
    ...notice.people,
    ...notice.agents.map((name) => tf('the agent {name}', { name })),
  ]);
  switch (notice.kind) {
    case 'STARTED':
      return tf('{actor} started the channel', { actor });
    case 'ADDED':
      return tf('{actor} added {who}', { actor, who });
    case 'REMOVED':
      return tf('{actor} removed {who}', { actor, who });
    case 'LEFT':
      return tf('{actor} left', { actor });
    case 'RENAMED':
      return tf('{actor} renamed the channel to {title}', { actor, title: notice.detail ?? '' });
    case 'REPLIES':
      return notice.detail === 'JUDGES'
        ? tf('{actor} set the agent {name} to reply when it judges it should', { actor, name: notice.agents[0] ?? '' })
        : tf('{actor} set the agent {name} to reply only when named', { actor, name: notice.agents[0] ?? '' });
    default:
      return notice.text;
  }
}

/** Notices in the order they are drawn: by where they fall in the thread, then as they were made. */
function inOrder(notices: GroupChatNotice[]): GroupChatNotice[] {
  return [...notices].sort((a, b) => a.index - b.index || Number(a.id) - Number(b.id));
}

/** One notice, drawn quietly between the messages. */
function NoticeLine({ notice }: { notice: GroupChatNotice }) {
  const when = formatAt(new Date(notice.at), { hour: '2-digit', minute: '2-digit' });
  return (
    <p className={styles.notice} data-testid="group-chat-notice" data-kind={notice.kind} title={moment(notice.at)}>
      {noticeSentence(notice)}
      <span className={styles.noticeTime}>{when}</span>
    </p>
  );
}

/** Whether [text] names [mention] with @, whole and case-blind - the server's own reading of a mention. */
function names(text: string, mention: string): boolean {
  const escaped = mention.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\w@])@${escaped}(?![\\w-])`, 'i').test(text);
}

/**
 * One group chat: what was said, who is working, and the box to say more in.
 *
 * Followed live from the moment it opens. A line anybody writes arrives on
 * every page open on it, and an agent's turn is drawn as "<Agent> is working…"
 * above the composer - clicked, it opens what the agent is doing, the same
 * thoughts and calls a chat draws for its own turn; right-clicked, it offers
 * the agent's session and Stop.
 */
export function GroupChatView({ groupId, me, onChanged, onGone }: GroupChatViewProps) {
  const [group, setGroup] = useState<GroupChat | null>(null);
  const [messages, setMessages] = useState<GroupChatMessage[] | null>(null);
  /** What happened in it - who was added, who left, a rename - drawn between the messages where it happened. */
  const [happened, setHappened] = useState<GroupChatNotice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<GroupWorking[]>([]);
  const [notes, setNotes] = useState<{ id: number; text: string }[]>([]);
  /**
   * An agent that could not answer, drawn in its own row as a one-to-one chat draws a failed turn: under
   * the line it was answering ([after], that line's index), with its name and the reason. Kept until the
   * page is left, as the failed turn of a one-to-one chat is, rather than fading like a note.
   */
  const [failures, setFailures] = useState<{ id: number; agentId: string; name: string; reason: string; after: number | null }[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  /** The agent whose work is open in the panel over the composer, by id. */
  const [watching, setWatching] = useState<string | null>(null);
  /** The right-click menu on a working agent, and where it was opened. */
  const [menu, setMenu] = useState<{ agentId: string; x: number; y: number } | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [suggest, setSuggest] = useState<{ start: number; query: string; at: number } | null>(null);
  const [confirming, setConfirming] = useState<'delete' | 'leave' | 'hide' | null>(null);
  /** Somebody chosen from @ who is not in the channel yet, waiting for a yes before they are added. */
  const [inviting, setInviting] = useState<{ offer: Exclude<Offer, { kind: 'member' }>; start: number; query: string } | null>(null);
  /** The workspace's people and agents, for @ to invite whoever is not in it yet. */
  const [candidates, setCandidates] = useState<GroupChatCandidates | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  /** Where the caret goes once the text a mention was put into is drawn. */
  const caretAfter = useRef<number | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const noteId = useRef(0);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;
  const onGoneRef = useRef(onGone);
  onGoneRef.current = onGone;
  /** Read by the stream's handlers, which outlive any one render: who is in it, and the newest line said. */
  const groupRef = useRef<GroupChat | null>(null);
  groupRef.current = group;
  const messagesRef = useRef<GroupChatMessage[] | null>(null);
  messagesRef.current = messages;

  const note = useCallback((text: string) => {
    const id = ++noteId.current;
    setNotes((held) => [...held, { id, text }]);
    window.setTimeout(() => setNotes((held) => held.filter((one) => one.id !== id)), NOTE_MS);
  }, []);

  const loadGroup = useCallback(async () => {
    const held = await fetchGroupChat(groupId);
    if (held === null) {
      onGoneRef.current();
      return;
    }
    setGroup(held);
  }, [groupId]);

  // The group chat and its thread, read when it opens.
  useEffect(() => {
    setGroup(null);
    setMessages(null);
    setHappened([]);
    setWorking([]);
    setFailures([]);
    setError(null);
    setWatching(null);
    setMenu(null);
    setMembersOpen(false);
    let live = true;
    Promise.all([fetchGroupChat(groupId), fetchGroupChatMessages(groupId), fetchGroupChatNotices(groupId)])
      .then(([held, said, notices]) => {
        if (!live) return;
        if (held === null) {
          onGoneRef.current();
          return;
        }
        setGroup(held);
        // A message the stream brought before this answer did is kept, not lost.
        setMessages((early) => {
          const extra = (early ?? []).filter((one) => !said.some((had) => had.index === one.index));
          return extra.length === 0 ? said : [...said, ...extra].sort((a, b) => a.index - b.index);
        });
        setHappened((early) => inOrder([...notices, ...early.filter((one) => !notices.some((had) => had.id === one.id))]));
        void markGroupChatRead(groupId).then(() => onChangedRef.current()).catch(() => undefined);
      })
      .catch((cause: unknown) => {
        if (live) setError(cause instanceof Error ? cause.message : t('Could not load the channel.'));
      });
    return () => {
      live = false;
    };
  }, [groupId]);

  // Followed for as long as it is open, and followed again whenever the stream ends.
  useEffect(() => {
    const stop = new AbortController();
    let first = true;
    let failures = 0;
    const follow = async () => {
      while (!stop.signal.aborted) {
        let gone = false;
        try {
          if (!first) {
            // What was said while this page was not listening.
            const [said, notices] = await Promise.all([fetchGroupChatMessages(groupId), fetchGroupChatNotices(groupId)]);
            if (stop.signal.aborted) return;
            setMessages(said);
            setHappened(inOrder(notices));
          }
          first = false;
          await followGroupChat(
            groupId,
            {
              onState: (now) => setWorking(now),
              onMessage: (message) => {
                setMessages((held) => {
                  if (held === null) return [message];
                  if (held.some((one) => one.index === message.index)) return held;
                  return [...held, message].sort((a, b) => a.index - b.index);
                });
                if (document.visibilityState === 'visible') void markGroupChatRead(groupId).catch(() => undefined);
                onChangedRef.current();
              },
              onNotice: (notice) => setHappened((held) => (held.some((one) => one.id === notice.id) ? held : inOrder([...held, notice]))),
              onWorking: (one) => setWorking((held) => [...held.filter((other) => other.agentId !== one.agentId), one]),
              onWork: (frame) =>
                setWorking((held) =>
                  held.map((one) =>
                    one.agentId === frame.agentId && !one.frames.some((had) => had.n === frame.n) ? { ...one, frames: [...one.frames, frame] } : one,
                  ),
                ),
              onIdle: (agentId) => {
                setWorking((held) => held.filter((one) => one.agentId !== agentId));
                setMenu((open) => (open?.agentId === agentId ? null : open));
              },
              onNote: (kind, agentId, name, reason) => {
                const who = name ?? t('An agent');
                if (kind === 'passed') note(tf('{name} had nothing to add', { name: who }));
                else if (kind === 'stopped') note(tf('{name} was stopped', { name: who }));
                else if (kind === 'held') note(tf('{name} was named by an agent and not woken: agents have answered each other enough until somebody writes', { name: who }));
                else {
                  const said = messagesRef.current ?? [];
                  const failed = {
                    id: ++noteId.current,
                    agentId,
                    name: name ?? groupRef.current?.members.find((one) => one.agentId === agentId)?.name ?? t('An agent'),
                    reason: reason ?? t('An agent could not answer'),
                    after: said.length === 0 ? null : said[said.length - 1].index,
                  };
                  setFailures((held) => [...held, failed]);
                }
              },
              onMembers: () => {
                void loadGroup().catch(() => undefined);
                onChangedRef.current();
              },
              onGone: () => {
                gone = true;
                onGoneRef.current();
              },
            },
            stop.signal,
          );
          failures = 0;
        } catch (cause) {
          if (givenUp(cause) || stop.signal.aborted) return;
          if (cause instanceof FollowRefused) {
            setError(cause.message);
            return;
          }
          failures += 1;
        }
        if (gone) return;
        // Longer each time it fails in a row, so a server that is down is not asked twice a second.
        const wait = Math.min(FOLLOW_AGAIN_MS * 2 ** failures, FOLLOW_MOST_MS);
        await new Promise((resolve) => window.setTimeout(resolve, wait));
      }
    };
    void follow();
    return () => stop.abort();
  }, [groupId, loadGroup, note]);

  // What arrived while the tab was hidden is read once it is looked at.
  useEffect(() => {
    const seen = () => {
      if (document.visibilityState !== 'visible') return;
      void markGroupChatRead(groupId).then(() => onChangedRef.current()).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [groupId]);

  // The newest line in view as lines arrive.
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages?.length, working.length, happened.length]);

  // A click anywhere closes the right-click menu.
  useEffect(() => {
    if (menu === null) return undefined;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', close);
    };
  }, [menu]);

  const workspaceId = group?.workspaceId ?? null;
  useEffect(() => {
    if (workspaceId === null) return;
    fetchGroupChatCandidates(workspaceId).then(setCandidates).catch(() => setCandidates({ people: [], agents: [] }));
  }, [workspaceId]);

  const members = group?.members ?? [];
  const options = useMemo((): Offer[] => {
    if (suggest === null) return [];
    const query = suggest.query.toLowerCase();
    const fits = (mention: string, name: string) => mention.toLowerCase().startsWith(query) || name.toLowerCase().includes(query);
    const inIt: Offer[] = members
      .filter((one) => one.username !== me)
      .filter((one) => fits(one.mention, one.name))
      .map((member) => ({ kind: 'member', member }));
    // Nobody is brought into a direct conversation; an agent may be.
    const people: Offer[] = (group?.direct ? [] : candidates?.people ?? [])
      .filter((one) => one.username !== me && !members.some((member) => member.username === one.username))
      .filter((one) => fits(one.username, one.displayName))
      .map((one) => ({ kind: 'person', username: one.username, name: one.displayName }));
    const agents: Offer[] = (candidates?.agents ?? [])
      .filter((one) => one.usable && !members.some((member) => member.agentId === one.id))
      .filter((one) => fits(one.name, one.name))
      .map((one) => ({ kind: 'agent', agentId: one.id, name: one.name }));
    return [...inIt, ...people, ...agents].slice(0, 8);
  }, [suggest, members, me, candidates, group?.direct]);

  function readSuggest(text: string, caret: number) {
    const found = mentionAt(text, caret);
    setSuggest(found === null ? null : { ...found, at: 0 });
  }

  function choose(offer: Offer) {
    if (suggest === null) return;
    if (offer.kind !== 'member') {
      // Adding somebody lets them read the whole channel, so it is asked first rather than done by a keystroke.
      setInviting({ offer, start: suggest.start, query: suggest.query });
      setSuggest(null);
      return;
    }
    const member = offer.member;
    const caret = composer.current?.selectionStart ?? draft.length;
    const next = `${draft.slice(0, suggest.start)}@${member.mention} ${draft.slice(caret)}`;
    setDraft(next);
    setSuggest(null);
    // Placed as the new text is committed, not a frame later: keys typed in between went in where the caret
    // had been put back from, and "are you there?" arrived as "there?are you".
    caretAfter.current = suggest.start + member.mention.length + 2;
  }

  /**
   * Adds somebody who is not in it yet - an agent answering when mentioned - and names them once they
   * are in. Refused, the reason is shown and nothing is put in the box: a name of somebody who will
   * never read it is worse than none.
   */
  async function invite(offer: Exclude<Offer, { kind: 'member' }>, start: number, query: string) {
    setError(null);
    // Refused, it throws, and the confirmation says why.
    const next: GroupChat =
      offer.kind === 'person' ? await addGroupChatPerson(groupId, offer.username) : await addGroupChatAgent(groupId, offer.agentId, 'MENTIONED');
    setGroup(next);
    onChangedRef.current();
    const joined = next.members.find((one) => (offer.kind === 'person' ? one.username === offer.username : one.agentId === offer.agentId));
    const mention = joined?.mention ?? (offer.kind === 'person' ? offer.username : offer.name);
    setDraft((now) => {
      // The token typed may have moved on while the change went; it is replaced only where it still is.
      const token = `@${query}`;
      const end = now.slice(start, start + token.length) === token ? start + token.length : start;
      return `${now.slice(0, start)}@${mention} ${now.slice(end)}`;
    });
    caretAfter.current = start + mention.length + 2;
  }

  // The field grows a line at a time, as the one-to-one composer does, up to a third of the window.
  useLayoutEffect(() => {
    const field = composer.current;
    if (field === null) return;
    field.style.height = '20px';
    const most = Math.max(60, Math.round(window.innerHeight / 3));
    field.style.height = `${Math.min(field.scrollHeight, most)}px`;
    field.style.overflowY = field.scrollHeight > most ? 'auto' : 'hidden';
  }, [draft]);

  useLayoutEffect(() => {
    const place = caretAfter.current;
    if (place === null) return;
    caretAfter.current = null;
    composer.current?.focus();
    composer.current?.setSelectionRange(place, place);
  }, [draft]);

  async function send() {
    const text = draft.trim();
    if (text === '' || sending) return;
    setSending(true);
    setError(null);
    try {
      const said = await sendGroupChatMessage(groupId, text);
      // Whatever was typed while it went is the next message, not something to throw away.
      setDraft((now) => (now.trim() === text ? '' : now));
      setMessages((held) => (held === null || held.some((one) => one.index === said.index) ? held : [...held, said].sort((a, b) => a.index - b.index)));
      onChangedRef.current();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not send that.'));
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (suggest !== null && options.length > 0) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setSuggest({ ...suggest, at: (suggest.at + step + options.length) % options.length });
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        choose(options[Math.min(suggest.at, options.length - 1)]);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setSuggest(null);
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  function openMenu(event: ReactMouseEvent, agentId: string) {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ agentId, x: event.clientX, y: event.clientY });
  }

  async function stop(agentId: string) {
    setMenu(null);
    try {
      await stopGroupChatAgent(groupId, agentId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not stop it.'));
    }
  }

  const watched = working.find((one) => one.agentId === watching) ?? null;
  const menuFor = menu === null ? null : (working.find((one) => one.agentId === menu.agentId) ?? null);

  if (error !== null && group === null) {
    return (
      <div className={styles.page}>
        <p className={styles.error} role="alert">{error}</p>
      </div>
    );
  }
  if (group === null || messages === null) {
    return (
      <div className={styles.page}>
        <Loader />
      </div>
    );
  }

  const people = members.filter((one) => one.kind === 'PERSON');
  const agentsIn = members.filter((one) => one.kind === 'AGENT');

  return (
    /* The same two boxes a direct message is drawn in, so the bar, the column and the composer land where they do there. */
    <div className={chat.chatRow}>
    <div className={`${chat.chat} ${styles.page}`} data-testid="group-chat">
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <h2 className={styles.title} data-testid="group-chat-title" data-direct={group.direct ? 'true' : undefined}>{group.title}</h2>
          <span className={styles.subtitle}>
            {/* A direct conversation is with a person, and says so where a channel counts its people. */}
            {group.direct
              ? agentsIn.length === 0
                ? t('Direct conversation')
                : tf('Direct conversation, {agents}', { agents: agentCount(agentsIn.length) })
              : `${peopleCount(people.length)}, ${agentCount(agentsIn.length)}`}
          </span>
        </div>
        <div className={styles.headerRight}>
          {/* Who is in it, at a glance: the first few, then how many more. */}
          <span className={styles.faces} aria-hidden="true" data-testid="group-chat-faces">
            {/* Yourself is left out of a direct conversation's faces: the face there is who it is with. */}
            {members.filter((one) => !group.direct || one.username !== me).slice(0, 5).map((one) => (
              <span key={`${one.kind}:${one.id}`} className={one.kind === 'AGENT' ? styles.faceAgent : styles.face} title={one.name}>
                {initialsOf(one.name)}
              </span>
            ))}
            {members.length > 5 && <span className={styles.faceMore}>+{members.length - 5}</span>}
          </span>
          <button
            type="button"
            className={membersOpen ? styles.membersButtonOpen : styles.membersButton}
            onClick={() => setMembersOpen(!membersOpen)}
            aria-expanded={membersOpen}
            data-testid="group-chat-members-toggle"
          >
            <img src={usersIcon} alt="" width={14} height={14} />
            {t('Members')}
          </button>
        </div>
      </header>

      {membersOpen && (
        <MembersPanel
          group={group}
          me={me}
          onChanged={(next) => {
            setGroup(next);
            onChangedRef.current();
          }}
          onRename={async (title) => {
            setGroup(await renameGroupChat(groupId, title));
            onChangedRef.current();
          }}
          onLeave={() => setConfirming(group.direct ? 'hide' : 'leave')}
          onDelete={() => setConfirming('delete')}
        />
      )}

      <div className={chat.log} data-testid="group-chat-messages">
        {/* A channel opens on the line saying who started it; one older than notices says it has nothing yet. */}
        {messages.length === 0 && !group.direct && happened.length === 0 && (
          <p className={styles.empty}>{t('Nothing has been said yet. Name an agent with @ to have it answer.')}</p>
        )}
        {messages.length === 0 && group.direct && (
          <p className={styles.empty}>{tf('Nothing has been said yet. Whatever you write here only {name} reads.', { name: group.title })}</p>
        )}
        {messages.map((message) => {
          const before = happened.filter((one) => one.index === message.index);
          const mine = message.username === me;
          const forMe = !mine && names(message.content, me);
          const when = message.at === null ? null : formatAt(new Date(message.at), { hour: '2-digit', minute: '2-digit' });
          return (
            <FragmentWithFailures key={message.index} failures={failures.filter((one) => one.after === message.index)} before={before}>
            {/* Drawn as a one-to-one chat draws its lines: your own as a bubble on the right, everybody else's - people and agents - on the left under their name. */}
            <div
              className={`${mine ? chat.userRow : chat.assistantRow} ${forMe ? styles.forMe : ''}`}
              data-testid="group-chat-message"
              data-author={message.username ?? `agent:${message.agentId ?? ''}`}
              data-for-me={forMe ? 'true' : undefined}
            >
              {mine ? (
                <div className={chat.userBody}>
                  {when !== null && <span className={chat.sentAt}>{when}</span>}
                  <div className={chat.userLine}>
                    <span className={chat.userAvatar} aria-hidden="true">{initialsOf(message.authorName)}</span>
                    <div className={chat.userBubble}>{message.content}</div>
                  </div>
                </div>
              ) : (
                <>
                  <span className={chat.assistantAvatar} aria-hidden="true">
                    {message.agentId !== null ? <img src={cpuIcon} alt="" width={16} height={16} /> : <span className={styles.personInitials}>{initialsOf(message.authorName)}</span>}
                  </span>
                  <div className={chat.assistantBody}>
                    <span className={chat.assistantName}>
                      {message.authorName}
                      {when !== null && <span className={`${chat.sentAt} ${styles.inlineTime}`}>{when}</span>}
                    </span>
                    <div className={chat.assistantText}>
                      <Markdown>{message.content}</Markdown>
                    </div>
                  </div>
                </>
              )}
            </div>
            </FragmentWithFailures>
          );
        })}
        {/* What happened after the last thing said - or everything that happened, in a channel nothing has been said in. */}
        {happened
          .filter((one) => !messages.some((message) => message.index === one.index))
          .map((one) => (
            <NoticeLine key={`notice:${one.id}`} notice={one} />
          ))}
        {messages.length === 0 && !group.direct && happened.length > 0 && <p className={styles.hint}>{t('Name an agent with @ to have it answer.')}</p>}
        {failures
          .filter((one) => one.after === null || !messages.some((message) => message.index === one.after))
          .map((one) => (
            <FailureRow key={one.id} failure={one} />
          ))}
        {notes.map((one) => (
          <p key={one.id} className={styles.note} data-testid="group-chat-note">{one.text}</p>
        ))}
        <div ref={bottom} />
      </div>

      {watched !== null && (
        <section className={styles.workPanel} data-testid="group-chat-work" aria-label={tf('What {name} is doing', { name: watched.name })}>
          <header className={styles.workHeader}>
            <span>{tf('What {name} is doing', { name: watched.name })}</span>
            <button type="button" className={styles.linkButton} onClick={() => setWatching(null)}>{t('Close')}</button>
          </header>
          <div className={styles.workBody}>
            {workLines(watched.frames).length === 0 && <p className={styles.empty}>{t('Reading the conversation…')}</p>}
            {workLines(watched.frames).map((line, at) =>
              line.kind === 'thinking' ? (
                <Thinking key={at} text={line.text} live={line.live} millis={line.millis} startOpen />
              ) : line.kind === 'call' ? (
                <CallLine
                  key={at}
                  actor={line.tool}
                  content={line.arguments}
                  result={line.result}
                  failed={line.failed}
                  link={line.link}
                  folded
                />
              ) : (
                <p key={at} className={styles.workSaid}>{line.text}</p>
              ),
            )}
          </div>
        </section>
      )}

      {working.length > 0 && (
        <div className={styles.workingBar} data-testid="group-chat-working">
          {working.map((one) => (
            <button
              key={one.agentId}
              type="button"
              className={styles.workingButton}
              onClick={() => setWatching(watching === one.agentId ? null : one.agentId)}
              onContextMenu={(event) => openMenu(event, one.agentId)}
              title={t('Click to see what it is doing; right-click for more')}
              data-testid="group-chat-working-agent"
              data-agent-id={one.agentId}
            >
              <span className={styles.dots} aria-hidden="true"><span /><span /><span /></span>
              {tf('{name} is working…', { name: one.name })}
            </button>
          ))}
        </div>
      )}

      {menu !== null && menuFor !== null && (
        <div
          className={styles.contextMenu}
          style={{ left: menu.x, top: menu.y }}
          role="menu"
          data-testid="group-chat-working-menu"
          onClick={(event) => event.stopPropagation()}
        >
          {menuFor.sessionId !== null && (
            <Link
              role="menuitem"
              className={styles.menuItem}
              to={`/workspace/${group.workspaceId}/sessions/${menuFor.sessionId}`}
              onClick={() => setMenu(null)}
              data-testid="group-chat-open-session"
            >{t('Open session')}</Link>
          )}
          <button
            type="button"
            role="menuitem"
            className={styles.menuItem}
            onClick={() => void stop(menuFor.agentId)}
            data-testid="group-chat-stop-agent"
          >{t('Stop')}</button>
        </div>
      )}

      {error !== null && <p className={chat.error} role="alert">{error}</p>}

      <form
        className={chat.composer}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <div
          className={`${chat.composerBox} ${styles.composerHeight}`}
          onMouseDown={(event) => {
            if (event.target !== event.currentTarget) return;
            event.preventDefault();
            composer.current?.focus();
          }}
        >
        {suggest !== null && options.length > 0 && (
          <ul className={styles.suggestions} role="listbox" data-testid="group-chat-mentions">
            {options.map((one, at) => {
              const agent = one.kind === 'member' ? one.member.kind === 'AGENT' : one.kind === 'agent';
              const name = one.kind === 'member' ? one.member.name : one.name;
              const mention = one.kind === 'member' ? one.member.mention : one.kind === 'person' ? one.username : one.name;
              return (
                <li key={offerKey(one)} role="option" aria-selected={at === suggest.at}>
                  <button
                    type="button"
                    className={at === suggest.at ? styles.suggestionCurrent : styles.suggestion}
                    data-testid="group-chat-mention"
                    data-invite={one.kind === 'member' ? undefined : 'true'}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      choose(one);
                    }}
                  >
                    <span className={styles.suggestionName}>@{mention}</span>
                    {!agent && name !== mention && <span className={styles.suggestionHint}>{name}</span>}
                    <span className={styles.suggestionTags}>
                      {one.kind !== 'member' && (
                        <span className={styles.inviteTag} title={t('Not in this chat yet: choosing adds them')}>{t('invite')}</span>
                      )}
                      <KindTag agent={agent} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <textarea
          ref={composer}
          className={chat.composerInput}
          value={draft}
          rows={1}
          placeholder={group.direct ? tf('Write to {name}', { name: group.title }) : t('Write to the channel - @ names somebody')}
          aria-label={t('Message')}
          data-testid="group-chat-input"
          onChange={(event) => {
            setDraft(event.target.value);
            readSuggest(event.target.value, event.target.selectionStart ?? event.target.value.length);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => window.setTimeout(() => setSuggest(null), 150)}
        />
        <button
          type="submit"
          className={chat.sendButton}
          disabled={sending || draft.trim() === ''}
          data-testid="group-chat-send"
        >{t('Send')}</button>
        </div>
      </form>

      <ConfirmDialog
        subject={inviting === null ? null : inviting.offer.name}
        kind="inviteToGroupChat"
        onClose={() => {
          setInviting(null);
          composer.current?.focus();
        }}
        onConfirm={async () => {
          if (inviting === null) return;
          await invite(inviting.offer, inviting.start, inviting.query);
          setInviting(null);
        }}
      />
      <ConfirmDialog
        subject={confirming === null ? null : group.title}
        kind={confirming === 'delete' ? 'deleteGroupChat' : confirming === 'hide' ? 'hideDirectChat' : 'leaveGroupChat'}
        onClose={() => setConfirming(null)}
        onConfirm={async () => {
          if (confirming === 'delete') await deleteGroupChat(groupId);
          else await leaveGroupChat(groupId);
          setConfirming(null);
          onGoneRef.current();
        }}
      />
    </div>
    </div>
  );
}

interface MembersPanelProps {
  group: GroupChat;
  me: string;
  onChanged: (group: GroupChat) => void;
  onRename: (title: string) => Promise<void>;
  onLeave: () => void;
  onDelete: () => void;
}

/** Who is in the group chat, and the controls to change that. Every member may; each change is an audit line. */
function MembersPanel({ group, me, onChanged, onRename, onLeave, onDelete }: MembersPanelProps) {
  const [candidates, setCandidates] = useState<GroupChatCandidates | null>(null);
  /** What is typed into "Add people or agents", and whether its list is open. */
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState(group.title);
  const [error, setError] = useState<string | null>(null);

  // A rename made by somebody else shows up here too.
  useEffect(() => setTitle(group.title), [group.title]);

  useEffect(() => {
    fetchGroupChatCandidates(group.workspaceId).then(setCandidates).catch(() => setCandidates({ people: [], agents: [] }));
  }, [group.workspaceId]);

  /** Applies [change]; true if it was, so a picker is cleared only once what it chose is in. */
  async function act(change: () => Promise<GroupChat>): Promise<boolean> {
    setError(null);
    try {
      onChanged(await change());
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not apply the change.'));
      return false;
    }
  }

  const wanted = query.trim().toLowerCase();
  const fits = (...said: string[]) => wanted === '' || said.some((one) => one.toLowerCase().includes(wanted));
  const peopleOut = (group.direct ? [] : candidates?.people ?? []).filter(
    (one) => !group.members.some((member) => member.username === one.username) && fits(one.displayName, one.username),
  );
  const agentsOut = (candidates?.agents ?? []).filter((one) => one.usable && !group.members.some((member) => member.agentId === one.id) && fits(one.name));

  /** Adds one row's person or agent - an agent answering when mentioned, which its member row can change - and clears the search. */
  async function add(change: () => Promise<GroupChat>) {
    if (await act(change)) setQuery('');
  }

  return (
    <section className={styles.membersPanel} data-testid="group-chat-members">
      {/* A direct conversation is named after the other person, for each of the two: there is nothing to rename. */}
      {!group.direct && (
      <div className={styles.renameRow}>
        <input
          className={styles.field}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          aria-label={t('Channel name')}
        />
        <button
          type="button"
          className={styles.smallButton}
          disabled={title.trim() === '' || title.trim() === group.title}
          onClick={() => void onRename(title.trim()).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not apply the change.')))}
        >{t('Rename')}</button>
      </div>
      )}
      <ul className={styles.memberList}>
        {group.members.map((member) => (
          <li key={member.id} className={styles.memberRow} data-testid="group-chat-member">
            <span className={styles.memberName}>
              {member.name}
              {member.kind === 'PERSON' && <span className={styles.memberHint}>@{member.mention}</span>}
              <KindTag agent={member.kind === 'AGENT'} />
            </span>
            {member.kind === 'AGENT' && member.agentId !== null && (
              <Select
                className={styles.pick}
                value={member.replies ?? 'MENTIONED'}
                aria-label={tf('When {name} replies', { name: member.name })}
                onChange={(value) => void act(() => addGroupChatAgent(group.id, member.agentId as string, value as GroupChatReplies))}
              >
                <option value="MENTIONED">{t('When mentioned')}</option>
                <option value="JUDGES">{t('When it judges it should')}</option>
              </Select>
            )}
            {member.username !== me && !(group.direct && member.kind === 'PERSON') && (
              <button type="button" className={styles.linkButton} onClick={() => void act(() => removeGroupChatMember(group.id, member.id))}>
                {t('Remove')}
              </button>
            )}
          </li>
        ))}
      </ul>
      {/* One field for both: what is typed narrows the workspace's people and agents who are not in it yet, and a click adds one. */}
      <div className={styles.addSearch}>
        <input
          className={styles.field}
          value={query}
          placeholder={group.direct ? t('Add agents…') : t('Add people or agents…')}
          aria-label={group.direct ? t('Add agents') : t('Add people or agents')}
          aria-expanded={adding}
          data-testid="group-chat-add-search"
          onChange={(event) => {
            setQuery(event.target.value);
            setAdding(true);
          }}
          onFocus={() => setAdding(true)}
          onBlur={() => window.setTimeout(() => setAdding(false), 150)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setAdding(false);
          }}
        />
        {adding && (
          <ul className={styles.candidateList} role="listbox" data-testid="group-chat-candidates">
            {candidates === null && <li className={styles.candidateEmpty}>{t('Loading…')}</li>}
            {candidates !== null && peopleOut.length === 0 && agentsOut.length === 0 && (
              <li className={styles.candidateEmpty}>{wanted === '' ? t('Everybody is in it already.') : t('Nobody matches.')}</li>
            )}
            {peopleOut.map((one) => (
              <li key={`p:${one.username}`} role="option" aria-selected={false}>
                <button
                  type="button"
                  className={styles.candidate}
                  data-testid="group-chat-candidate"
                  data-kind="PERSON"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void add(() => addGroupChatPerson(group.id, one.username))}
                >
                  <span className={styles.candidateName}>{one.displayName}</span>
                  <span className={styles.memberHint}>@{one.username}</span>
                  <KindTag agent={false} />
                </button>
              </li>
            ))}
            {agentsOut.map((one) => (
              <li key={`a:${one.id}`} role="option" aria-selected={false}>
                <button
                  type="button"
                  className={styles.candidate}
                  data-testid="group-chat-candidate"
                  data-kind="AGENT"
                  title={t('Joins answering when mentioned; change that on its row')}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void add(() => addGroupChatAgent(group.id, one.id, 'MENTIONED'))}
                >
                  <span className={styles.candidateName}>{one.name}</span>
                  <span className={styles.memberHint}>{t('answers when mentioned')}</span>
                  <KindTag agent />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error !== null && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.dangerRow}>
        <button type="button" className={styles.linkButton} onClick={onLeave} data-testid="group-chat-leave">
          {group.direct ? t('Hide conversation') : t('Leave channel')}
        </button>
        {group.mayDelete && (
          <button type="button" className={styles.dangerButton} onClick={onDelete}>{t('Delete channel')}</button>
        )}
      </div>
    </section>
  );
}

/** A line, then any agent that could not answer it, in the order they happened. */
function FragmentWithFailures({
  failures,
  before = [],
  children,
}: {
  failures: { id: number; agentId: string; name: string; reason: string }[];
  /** What happened just before this line was said. */
  before?: GroupChatNotice[];
  children: ReactNode;
}) {
  return (
    <>
      {before.map((one) => (
        <NoticeLine key={`notice:${one.id}`} notice={one} />
      ))}
      {children}
      {failures.map((one) => (
        <FailureRow key={one.id} failure={one} />
      ))}
    </>
  );
}

/** An agent that could not answer, in its own row - its avatar and name on the left, as its answer would have been - said as an error. */
function FailureRow({ failure }: { failure: { agentId: string; name: string; reason: string } }) {
  return (
    <div className={chat.assistantRow} data-testid="group-chat-failure" data-author={`agent:${failure.agentId}`}>
      <span className={chat.assistantAvatar} aria-hidden="true">
        <img src={cpuIcon} alt="" width={16} height={16} />
      </span>
      <div className={chat.assistantBody}>
        <span className={chat.assistantName}>{failure.name}</span>
        <p className={styles.failure} role="alert">
          {tf('{name} could not answer: {reason}', { name: failure.name, reason: failure.reason })}
        </p>
      </div>
    </div>
  );
}

/** One or two letters for a member's face in the header: the first of each of the first two words. */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter((one) => one !== '');
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
}
