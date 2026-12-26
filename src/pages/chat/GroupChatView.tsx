import { createContext, Fragment, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { formatAt, moment } from '../../session/timeZone';
import { useLookedAt } from '../../session/visibility';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode, RefObject } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { isPageActive, readNotificationsFor, reportChannelFocus } from '../../api/notifications';

import {
  addGroupChatAgent,
  addGroupChatPerson,
  deleteGroupChat,
  deleteGroupChatMessage,
  editGroupChatMessage,
  fetchGroupChat,
  fetchGroupChatCandidates,
  fetchGroupChatCompletion,
  fetchGroupChatMessages,
  fetchGroupChatNotices,
  fetchGroupChatReads,
  searchGroupChatMessages,
  FollowRefused,
  followGroupChat,
  leaveGroupChat,
  linkGroupChatToTracker,
  markGroupChatRead,
  markGroupChatThreadRead,
  fetchGroupChatThreadReads,
  fetchGroupChatThreadSeen,
  reactToGroupChatMessage,
  removeGroupChatMember,
  renameGroupChat,
  discardGroupChatAttachment,
  sendGroupChatMessage,
  setGroupChatGroupMentionsAskAgents,
  setGroupChatRepliesWakeAgents,
  setGroupChatThreadReceipts,
  stopGroupChatAgent,
  uploadGroupChatAttachments,
} from '../../api/groupChats';
import type {
  GroupAgentRef,
  GroupHeld,
  GroupChat,
  GroupChatRead,
  GroupThreadReads,
  GroupThreadSeen,
  GroupChatCandidates,
  GroupChatGroupMention,
  GroupChatMember,
  GroupChatMessage,
  GroupChatNotice,
  GroupChatQuote,
  GroupChatReaction,
  GroupChatReactionChange,
  GroupChatReplies,
  GroupMention,
  GroupWorkFrame,
  GroupWorking,
} from '../../api/groupChats';
import type { ChatCommand, ItemLink } from '../../api/chat';
import { fetchChatCommands, runChatCommand } from '../../api/chat';
import { fetchWorkspaceAgents } from '../../api/agents';
import { attachmentUrl, formatSize, isAudible, isMidi, isPlayable, isShowable } from '../../api/attachments';
import type { Attachment } from '../../api/attachments';
import { fetchInstallationSettings } from '../../api/installation';
import { AttachmentSound } from '../../components/AttachmentSound';
import { AttachmentViewer } from '../../components/AttachmentViewer';
import type { Agent } from '../../api/agents';
import { fetchSkillOffers, reachableSkills } from '../../api/skills';
import type { SkillOffer } from '../../api/skills';
import { fetchWorkspace } from '../../api/workspaces';
import { givenUp } from '../../api/sse';
import { AgentAvatar, type AgentFace } from '../../components/AgentAvatar';
import { CallLine } from '../../components/CallLine';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import drag from '../../components/DragSize.module.css';
import { useInlineCompletion } from '../../components/inlineCompletion';
import { Loader } from '../../components/Loader';
import { Markdown } from '../../components/Markdown';
import { keepComposerFocus } from '../../components/keepComposerFocus';
import { splitMentions } from '../../components/mentionMarks';
import type { MentionMarks } from '../../components/mentionMarks';
import { typeOver } from '../../components/typeOver';
import { Dictation } from '../../components/Dictation';
import { CodeBoxes, useCodeBoxes } from '../../components/CodeBoxes';
import type { CodePart } from '../../components/codeParts';
import { commandAnswer } from './commandAnswer';
import { Select } from '../../components/Select';
import { Thinking } from '../../components/Thinking';
import { t, tf } from '../../i18n';
import { currentLanguage } from '../../session/language';
import styles from './GroupChatView.module.css';
import chat from './ChatPage.module.css';
import cpuIcon from '../../assets/cpu.svg';
import userIcon from '../../assets/user.svg';
import usersIcon from '../../assets/users.svg';
import searchIcon from '../../assets/search.svg';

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

/** How long the message a quote was followed to stays flashed. */
const FLASH_MS = 1600;

/**
 * The files under one message, as a one-to-one chat draws them - the same classes, so they look the same: a
 * picture as a thumbnail that opens in the viewer, a video or a sound playing where it is, anything else as a
 * chip that downloads.
 */
function MessageFiles({ files, side, onOpen }: { files: Attachment[]; side: 'user' | 'assistant'; onOpen: (id: string) => void }) {
  if (files.length === 0) return null;
  return (
    <div
      className={side === 'user' ? `${chat.messageFiles} ${chat.messageFilesUser}` : chat.messageFiles}
      data-testid="group-chat-files"
      data-message-files=""
    >
      {files.map((file) =>
        isShowable(file.contentType) ? (
          <button
            key={file.id}
            type="button"
            className={chat.chatImage}
            onClick={() => onOpen(file.id)}
            title={`Open ${file.filename}`}
            data-testid="group-chat-picture"
            data-message-file={file.id}
          >
            <img className={chat.thumb} src={attachmentUrl(file.id)} alt={file.filename} />
          </button>
        ) : isPlayable(file.contentType) ? (
          <video
            key={file.id}
            className={chat.chatVideo}
            src={attachmentUrl(file.id)}
            controls
            preload="metadata"
            title={file.filename}
            data-message-file={file.id}
          />
        ) : isAudible(file.contentType) || isMidi(file.contentType) ? (
          <AttachmentSound key={file.id} file={file} />
        ) : (
          <a
            key={file.id}
            className={chat.chatFile}
            href={attachmentUrl(file.id)}
            download={file.filename}
            title={`Download ${file.filename}`}
            data-testid="group-chat-file"
            data-message-file={file.id}
          >
            <span className={chat.attachmentName}>{file.filename}</span>
            <span className={chat.attachmentSize}>{formatSize(file.sizeBytes)}</span>
          </a>
        ),
      )}
    </div>
  );
}

/** A file on its way to the store, for the row above a box. */
interface UploadingFile {
  key: string;
  name: string;
  size: number;
  sent: number;
}

interface PendingFilesProps {
  /** What the row's test ids start with: the channel's box and the thread's draw the same row. */
  name: string;
  attached: Attachment[];
  uploading: UploadingFile[];
  onOpen: (id: string) => void;
  onRemove: (file: Attachment) => void;
}

/** What is going with a message being written, above the box it is going from: each removable before it is sent. */
function PendingFiles({ name, attached, uploading, onOpen, onRemove }: PendingFilesProps) {
  if (attached.length === 0 && uploading.length === 0) return null;
  return (
    <div className={chat.attachments} data-testid={`${name}-attachments`}>
      {uploading.map((file) => {
        const percent = file.size === 0 ? 100 : Math.floor((file.sent / file.size) * 100);
        return (
          <span
            key={file.key}
            className={`${chat.attachment} ${chat.attachmentUploading}`}
            data-testid={`${name}-upload`}
            aria-busy="true"
            title={tf('Uploading {name}', { name: file.name })}
          >
            <span className={chat.uploadSpinner} aria-hidden="true" />
            <span className={chat.attachmentName}>{file.name}</span>
            <span className={chat.attachmentSize}>
              {percent >= 100 ? t('Saving…') : `${percent}%`} · {formatSize(file.size)}
            </span>
          </span>
        );
      })}
      {attached.map((file) => (
        <span key={file.id} className={chat.attachment} data-testid={`${name}-attached`} data-attached={file.id}>
          {isShowable(file.contentType) && (
            <button type="button" className={chat.thumbButton} onClick={() => onOpen(file.id)} title={`Open ${file.filename}`}>
              <img className={chat.thumbSmall} src={attachmentUrl(file.id)} alt="" data-testid={`${name}-attached-thumb`} />
            </button>
          )}
          <span className={chat.attachmentName}>{file.filename}</span>
          <span className={chat.attachmentSize}>{formatSize(file.sizeBytes)}</span>
          <button
            type="button"
            className={chat.attachmentRemove}
            onClick={() => onRemove(file)}
            aria-label={`Remove ${file.filename}`}
            title={t('Remove')}
            data-testid={`${name}-attached-remove`}
          >
            ×
          </button>
        </span>
      ))}
    </div>
  );
}

/**
 * The message a reply answers, drawn as a card: a coloured bar on its left, the author's name and the time,
 * and what was said cut to a few lines - Teams' way. In a sent message a click goes to the original ([onOpen])
 * and flashes it; where the original was deleted the card says so and goes nowhere. Above the box, with
 * [onCancel], it carries a cross instead.
 */
function QuoteCard({
  quote,
  me,
  onOpen,
  onCancel,
  inBubble = false,
}: {
  quote: GroupChatQuote;
  me: string;
  onOpen?: (index: number) => void;
  onCancel?: () => void;
  /** Drawn on the reader's own bubble, which is the accent's colour: the card is a shade of it. */
  inBubble?: boolean;
}) {
  const when = quote.at === null ? null : formatAt(new Date(quote.at), { hour: '2-digit', minute: '2-digit' });
  const name = quote.username === me ? t('You') : quote.authorName;
  const body = (
    <>
      <span className={styles.quoteHead}>
        <span className={styles.quoteName} data-testid="group-chat-quote-name">{name}</span>
        {when !== null && <span className={styles.quoteTime}>{when}</span>}
      </span>
      <span className={quote.deleted ? styles.quoteGone : styles.quoteText} data-testid="group-chat-quote-text">
        {quote.deleted ? t('This message was deleted') : (quote.text ?? '')}
      </span>
    </>
  );
  return (
    <div
      className={`${inBubble ? styles.quoteCardInBubble : styles.quoteCard} ${onCancel !== undefined ? styles.quoteCardOpen : ''}`}
      data-testid="group-chat-quote"
      data-quote-index={quote.index}
      data-deleted={quote.deleted ? 'true' : undefined}
    >
      {onOpen !== undefined && !quote.deleted ? (
        <button type="button" className={styles.quoteBody} title={t('Go to the message')} data-testid="group-chat-quote-open" onClick={() => onOpen(quote.index)}>
          {body}
        </button>
      ) : (
        <span className={styles.quoteBody}>{body}</span>
      )}
      {onCancel !== undefined && (
        <button type="button" className={styles.quoteCancel} aria-label={t('Cancel reply')} title={t('Cancel reply')} data-testid="group-chat-reply-cancel" onClick={onCancel}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  );
}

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
  | { kind: 'agent'; agentId: string; name: string }
  | { kind: 'group'; reach: GroupChatGroupMention };

/** What choosing adds somebody for: the offers that are not already in the channel, and not a group. */
type Invitable = Exclude<Offer, { kind: 'member' } | { kind: 'group' }>;

function offerKey(offer: Offer): string {
  if (offer.kind === 'group') return `g:${offer.reach.mention}`;
  return offer.kind === 'member' ? `m:${offer.member.id}` : offer.kind === 'person' ? `p:${offer.username}` : `a:${offer.agentId}`;
}

/**
 * The two group mentions, as the words that follow @. `@all` is everybody in the channel but the author; `@online`
 * those of them online now. Read the way the server reads them (`GroupChats.groupMentionsIn`): whole and
 * case-blind. They are what a message says to notify people, and name nobody in particular.
 */
const GROUP_WORDS: Record<GroupMention, string> = { ALL: 'all', ONLINE: 'online' };
const GROUP_MENTION_WORDS: readonly string[] = Object.values(GROUP_WORDS);

/** Whether [message] reached the reader with a group mention: told as a mention tells, so drawn "for me". */
function reachedMe(message: GroupChatMessage, me: string): boolean {
  return (message.reached ?? []).some((one) => one.username !== null && one.username.toLowerCase() === me.toLowerCase());
}

/**
 * The line the @ menu says beside a group mention: who it reaches now - "everybody here (5)", "online now (2)" - and
 * whether the agents among them answer in this channel, which the channel's setting decides.
 */
function groupHint(reach: GroupChatGroupMention, asksAgents: boolean): string {
  const count = reach.people + reach.agents;
  const who = reach.mention === 'ALL' ? tf('everybody here ({count})', { count }) : tf('online now ({count})', { count });
  return `${who} - ${asksAgents ? t('agents answer') : t('agents do not answer')}`;
}

/** The line under a message that made a group mention, saying who it reached when it was said. */
function reachedSentence(message: GroupChatMessage): string | null {
  const reached = message.reached ?? [];
  if (message.groupMention == null) return null;
  const word = `@${GROUP_WORDS[message.groupMention]}`;
  if (reached.length === 0) return tf('{mention} reached nobody', { mention: word });
  const shown = reached.slice(0, 3).map((one) => one.name).join(', ');
  return reached.length > 3
    ? tf('{mention} reached {names} and {count} more', { mention: word, names: shown, count: reached.length - 3 })
    : tf('{mention} reached {names}', { mention: word, names: shown });
}

/**
 * Each agent member's face, by agent id: its own icon, or its model's provider. Read where a line, a
 * failure or a receipt names an agent, so all of them draw it as the members list knows it; an agent
 * no longer in the group chat is drawn as the chip.
 */
const MemberFaces = createContext<ReadonlyMap<string, AgentFace>>(new Map());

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

/** "3 new replies", for whoever hears the number beside "5 replies" rather than sees its colour. */
function newRepliesText(count: number): string {
  const form = new Intl.PluralRules(currentLanguage()).select(count);
  return count === 1 ? tf('{count} new reply', { count }, form) : tf('{count} new replies', { count }, form);
}

/** The reader has read the thread of the message at [root] up to [index]. Only ever forward; null where a server keeps no such thing. */
function withThreadRead(held: GroupThreadReads | null, root: number, index: number): GroupThreadReads | null {
  if (held === null || (held.through[root] ?? -1) >= index) return held;
  return { ...held, through: { ...held.through, [root]: index } };
}

/** [one]'s reading of a thread, in place of what was held for them there; a frame that came late moves nothing back. */
function withThreadSeen(held: GroupThreadSeen[], one: GroupThreadSeen): GroupThreadSeen[] {
  const was = held.find((had) => had.memberId === one.memberId && had.parentIndex === one.parentIndex);
  if (was !== undefined && was.index >= one.index) return held;
  return [...held.filter((had) => had !== was), one];
}

/** How many replies are new to [me] in each thread that has any, by the index of the message that opened it. */
function newRepliesIn(messages: GroupChatMessage[] | null, reads: GroupThreadReads | null, me: string): Map<number, number> {
  const counted = new Map<number, number>();
  if (messages === null || reads === null) return counted;
  for (const { parentIndex, index, username, deleted } of messages) {
    if (parentIndex === null || deleted || username === me) continue;
    if (index >= reads.from && index > (reads.through[parentIndex] ?? -1)) counted.set(parentIndex, (counted.get(parentIndex) ?? 0) + 1);
  }
  return counted;
}

/** "3 replies", in the plural form the language in force wants for the number. */
export function replyCountText(count: number): string {
  const form = new Intl.PluralRules(currentLanguage()).select(count);
  return count === 1 ? tf('{count} reply', { count }, form) : tf('{count} replies', { count }, form);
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
function withRead(held: GroupChatRead[], one: GroupChatRead): GroupChatRead[] {
  const had = held.find((other) => other.memberId === one.memberId);
  // Only ever forward, as on the server: a frame that arrives after a fresher read moves nothing back.
  if (had !== undefined && had.index > one.index) return held;
  return [...held.filter((other) => other.memberId !== one.memberId), one];
}

/** Whether [one] is the reader on this page: drawn as "You", after everybody else. */
function isMe(one: GroupChatRead, me: string): boolean {
  return one.kind === 'PERSON' && one.username === me;
}

/**
 * Each read receipt under the message it is drawn at, by that message's index: the newest message the
 * member has read that somebody else wrote - among those drawn. Nobody has "seen" their own message, so a
 * member whose newest read is their own line is drawn under the newest one before it by somebody else -
 * they read that before they wrote. Agents among them: an agent that wrote after another agent read that
 * agent's message first, and is drawn under it. The reader is drawn too, as "You", after the others - an
 * agent's line used to have no eye at all, because the only one who had read it was the person looking.
 */
function seenAt(reads: GroupChatRead[], messages: GroupChatMessage[], me: string): Map<number, GroupChatRead[]> {
  const placed = new Map<number, GroupChatRead[]>();
  const others = reads.filter((one) => !isMe(one, me));
  [...others, ...reads.filter((one) => isMe(one, me))].forEach((one) => {
    let at: GroupChatMessage | undefined;
    for (const message of messages) {
      if (message.index > one.index) break;
      const own = one.kind === 'PERSON' ? message.username === one.username : message.agentId === one.agentId;
      if (!own) at = message;
    }
    if (at === undefined) return;
    placed.set(at.index, [...(placed.get(at.index) ?? []), one]);
  });
  return placed;
}

/** Why an agent named by an agent did not answer: who named it, and how many answers the agents had. */
function heldText(one: GroupHeld): string {
  const name = one.name ?? t('An agent');
  if (one.by === null || one.allowance === null) {
    return tf('{name} was named by an agent and not woken: agents have answered each other enough until somebody writes', { name });
  }
  return tf(
    '{name} was named by {by} but not woken: agents have answered each other {count} times since a person last wrote. Write again to let them go on.',
    { name, by: one.by, count: one.allowance },
  );
}

function inOrder(notices: GroupChatNotice[]): GroupChatNotice[] {
  return [...notices].sort((a, b) => a.index - b.index || Number(a.id) - Number(b.id));
}

/** One notice, drawn quietly between the messages. */
function NoticeLine({ notice }: { notice: GroupChatNotice }) {
  const when = formatAt(new Date(notice.at), { hour: '2-digit', minute: '2-digit' });
  return (
    <p className={styles.notice} data-testid="group-chat-notice" data-kind={notice.kind} title={moment(notice.at)}>
      <svg className={styles.noticeMark} viewBox="0 0 16 16" aria-hidden="true" data-notice-mark="">
        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <path d="M8 7.2v4M8 4.9v.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <span>{noticeSentence(notice)}</span>
      <span className={styles.noticeTime}>{when}</span>
    </p>
  );
}

/** Whether [text] names [mention] with @, whole and case-blind - the server's own reading of a mention. */
function names(text: string, mention: string): boolean {
  const escaped = mention.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\w@])@${escaped}(?![\\w-])`, 'i').test(text);
}

/** The reactions a picker offers first: what most acknowledgements are. */
const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '👀', '✅', '🙏', '🔥'];

/** And the rest, behind "more": a short page of the common ones rather than a library of thousands. */
const MORE_REACTIONS = [
  '😀', '😃', '😄', '😁', '😅', '🤣', '😊', '🙂', '😉', '😍', '🥰', '😘',
  '😎', '🤩', '🥳', '🤔', '🤨', '😐', '😶', '🙄', '😏', '😬', '😮', '😯',
  '😲', '😳', '🥺', '😢', '😭', '😤', '😡', '🤯', '😱', '😴', '🤒', '🤗',
  '👏', '🙌', '👌', '✌️', '🤞', '💪', '👋', '👎', '🤝', '✍️', '🫡', '🤷',
  '💯', '⭐', '✨', '⚡', '💡', '🚀', '🎯', '🏆', '📌', '📎', '📝', '🔧',
  '🐛', '⚠️', '❌', '❓', '❗', '➕', '🆗', '🔁', '⏳', '⏰', '☕', '🍕',
  '💙', '💚', '💛', '🧡', '💜', '🖤', '💔', '🌟', '🌈', '☀️', '🌧️', '❄️',
];

/** Whether [one] is the same member's reaction as [other], with the same emoji. */
function sameReaction(one: GroupChatReaction, other: GroupChatReaction): boolean {
  return one.emoji === other.emoji && one.kind === other.kind && (one.kind === 'PERSON' ? one.username === other.username : one.agentId === other.agentId);
}

/**
 * A message as it arrives - from the stream or from the answer to a send, whichever is first - put in its place.
 * One already held is left alone, so the two cannot count a reply twice; a reply is counted on the message that
 * opened its thread.
 */
function withMessage(held: GroupChatMessage[] | null, message: GroupChatMessage): GroupChatMessage[] {
  if (held === null) return [message];
  if (held.some((one) => one.index === message.index)) return held;
  const counted = message.parentIndex === null ? held : held.map((one) => (one.index === message.parentIndex ? { ...one, replyCount: one.replyCount + 1 } : one));
  return [...counted, message].sort((a, b) => a.index - b.index);
}

/** Updates an edited message in place; tombstones (on the message itself or its quoted target) are terminal (#126). */
function applyEditedMessage(held: GroupChatMessage[] | null, updated: GroupChatMessage): GroupChatMessage[] | null {
  if (held === null) return null;
  return held.map((one) => {
    if (one.index !== updated.index) return one;
    if (one.deleted) return one;
    const quotedGone =
      updated.quote != null &&
      (one.quote?.deleted === true || held.some((m) => m.index === updated.quote!.index && m.deleted === true));
    const quote = quotedGone && updated.quote != null ? { ...updated.quote, deleted: true, text: null } : updated.quote;
    return { ...updated, quote, replyCount: one.replyCount };
  });
}

/** Replaces a deleted message with its tombstone, tombstones quotes pointing to it, and decrements thread replyCount once. */
function applyDeletedMessage(held: GroupChatMessage[] | null, removed: GroupChatMessage): GroupChatMessage[] | null {
  if (held === null) return null;
  const prior = held.find((one) => one.index === removed.index);
  const wasAlive = prior !== undefined && !prior.deleted;
  return held.map((one) => {
    if (one.index === removed.index) {
      return { ...removed, replyCount: one.replyCount };
    }
    let next = one;
    if (next.quote != null && next.quote.index === removed.index && !next.quote.deleted) {
      next = { ...next, quote: { ...next.quote, deleted: true, text: null } };
    }
    if (wasAlive && removed.parentIndex !== null && next.index === removed.parentIndex) {
      next = { ...next, replyCount: Math.max(0, next.replyCount - 1) };
    }
    return next;
  });
}

/** The messages with one reaction put on or taken back, as a `reaction` frame says; nothing moves for one already applied. */
function withReaction(messages: GroupChatMessage[] | null, change: GroupChatReactionChange): GroupChatMessage[] | null {
  if (messages === null) return messages;
  return messages.map((message) => {
    if (message.index !== change.index) return message;
    const held = message.reactions.some((one) => sameReaction(one, change));
    if (change.on === held) return message;
    const reaction: GroupChatReaction = { emoji: change.emoji, kind: change.kind, username: change.username, agentId: change.agentId, name: change.name, at: change.at };
    return {
      ...message,
      reactions: change.on ? [...message.reactions, reaction] : message.reactions.filter((one) => !sameReaction(one, change)),
    };
  });
}

/** The skill command being typed at [caret] - a word starting with the workspace's [marker] - or null where there is none. */
function skillWordAt(draft: string, caret: number, marker: string | null): { start: number; end: number; prefix: string } | null {
  if (marker === null || marker === '') return null;
  const at = Math.min(caret, draft.length);
  const start = draft.slice(0, at).search(/\S*$/);
  const rest = draft.slice(at).search(/\s|$/);
  const typed = draft.slice(start, at);
  if (!typed.startsWith(marker)) return null;
  const prefix = typed.slice(marker.length);
  if (!/^[A-Za-z_-]*$/.test(prefix)) return null;
  return { start, end: at + rest, prefix: prefix.toLowerCase() };
}

/*
 * How much of a long channel is drawn. Every message is held - searching, threads and jumping need them - but drawing
 * two thousand of them took two seconds before the first could be read (#136). So it opens on the newest, and older
 * ones are drawn as the reader nears them.
 */
const DRAWN_AT_FIRST = 60;
const DRAWN_MORE = 60;
/** How near the top of what is drawn, in pixels, before more is. */
const DRAW_AHEAD_PX = 1500;

/** The index the channel's own messages are drawn from, so that the newest [count] of those before [end] are; 0 draws all. */
function drawnBack(messages: GroupChatMessage[], count: number, end = Infinity): number {
  const before = messages.filter((one) => one.parentIndex === null && one.index < end);
  return before.length <= count ? 0 : before[before.length - count].index;
}

/** Whether a turn's newest activity is drawn first; each person's choice, kept in the browser. Newest first until changed (#122). */
const WORK_ORDER_KEY = 'orknux.groupChat.workOrder';

function readNewestFirst(username: string): boolean {
  try {
    return window.localStorage.getItem(`${WORK_ORDER_KEY}.${username}`) !== 'oldest';
  } catch {
    return true;
  }
}

function keepNewestFirst(username: string, newestFirst: boolean): void {
  try {
    window.localStorage.setItem(`${WORK_ORDER_KEY}.${username}`, newestFirst ? 'newest' : 'oldest');
  } catch {
    // Not kept: the order is this one until the page is reloaded.
  }
}

/**
 * Follow the selected conversation or turn until the reader scrolls back.
 *
 * [newest] is the end new lines arrive at: the bottom, as a conversation is read, or the top, for a list
 * drawn newest first. A reader away from the top is kept on their line by the browser's own scroll anchoring.
 */
function useFollowingLog(id: string | null, newest: 'top' | 'bottom' = 'bottom') {
  /** Lets go of the end of the conversation so a scroll to an older message is not undone; set while it is drawn. */
  const unpinFromEnd = useRef<() => void>(() => undefined);
  const log = useRef<HTMLDivElement>(null);
  const pinToEnd = useRef<() => void>(() => undefined);
  /** Keeps the end in view only while the reader is there: what somebody else says must not pull them down. */
  const stayAtEnd = useRef<() => void>(() => undefined);
  /*
   * The log opens at its very end and is kept there while what is drawn grows after
   * it - read receipts, a picture loading, a long answer's Markdown laid out - until the reader
   * scrolls up themselves.
   *
   * The log is the element that scrolls, so its own box never changes size as lines grow in it:
   * the observer used to watch it, and never fired. What is watched now is every line in it,
   * and the log itself for the window or the composer changing its height. And only a scroll the
   * reader made - wheel, touch, a key, the scrollbar - decides whether it is still pinned: a
   * scroll event arriving while the thread is still being laid out said "scrolled up" and let go
   * of it, with the newest line's eye below the fold. Pinned is scrollTop at scrollHeight, the
   * column's padding included - a zero-height marker scrolled into view left that padding unseen.
   */
  useLayoutEffect(() => {
    const scroller = log.current;
    if (id === null || scroller === null) return undefined;
    let stuck = true;
    let gestureUntil = 0;
    const pin = () => {
      if (stuck) scroller.scrollTop = newest === 'top' ? 0 : scroller.scrollHeight;
    };
    pinToEnd.current = () => {
      stuck = true;
      pin();
    };
    stayAtEnd.current = pin;
    unpinFromEnd.current = () => {
      stuck = false;
    };
    const gesture = () => {
      gestureUntil = performance.now() + 1000;
    };
    const keyed = (event: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) gesture();
    };
    const onScroll = () => {
      if (performance.now() > gestureUntil) return;
      stuck = (newest === 'top' ? scroller.scrollTop : scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight) < 48;
    };
    const follow = new ResizeObserver(pin);
    follow.observe(scroller);
    [...scroller.children].forEach((line) => follow.observe(line));
    const arrivals = new MutationObserver((changes) => {
      changes.forEach((change) => change.addedNodes.forEach((line) => line instanceof Element && follow.observe(line)));
      pin();
    });
    arrivals.observe(scroller, { childList: true });
    scroller.addEventListener('scroll', onScroll, { passive: true });
    scroller.addEventListener('wheel', gesture, { passive: true });
    scroller.addEventListener('touchmove', gesture, { passive: true });
    scroller.addEventListener('pointerdown', gesture, { passive: true });
    window.addEventListener('keydown', keyed);
    pin();
    return () => {
      pinToEnd.current = () => undefined;
      stayAtEnd.current = () => undefined;
      unpinFromEnd.current = () => undefined;
      follow.disconnect();
      arrivals.disconnect();
      scroller.removeEventListener('scroll', onScroll);
      scroller.removeEventListener('wheel', gesture);
      scroller.removeEventListener('touchmove', gesture);
      scroller.removeEventListener('pointerdown', gesture);
      window.removeEventListener('keydown', keyed);
    };
  }, [id, newest]);
  return { log, pinToEnd, stayAtEnd, unpinFromEnd };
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
  /** The thread open beside the channel, by the place of the message that opened it; a channel's only. */
  const [thread, setThread] = useState<number | null>(null);
  const threadInput = useRef<HTMLTextAreaElement | null>(null);
  /** What is going with the reply being written in the thread: its own, beside the channel's (alice #905). */
  const [threadAttached, setThreadAttached] = useState<Attachment[]>([]);
  const [threadUploading, setThreadUploading] = useState<UploadingFile[]>([]);
  const threadFilesRef = useRef<HTMLInputElement>(null);
  /** The message the next thread reply answers by quoting it: shown above the thread's box, and sent with it - its own, beside the channel's (alice #905). */
  const [threadReplyingTo, setThreadReplyingTo] = useState<GroupChatMessage | null>(null);
  /** Read in sendThreadReply so its callback keeps to [groupId] and the memo'd composer does not re-render on a quote. */
  const threadReplyingToRef = useRef<GroupChatMessage | null>(null);
  useEffect(() => {
    threadReplyingToRef.current = threadReplyingTo;
  }, [threadReplyingTo]);
  /** What happened in it - who was added, who left, a rename - drawn between the messages where it happened. */
  const [happened, setHappened] = useState<GroupChatNotice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<GroupWorking[]>([]);
  /** An agent deciding whether a person's message is for it, before it writes or passes: "is reading…". */
  const [reading, setReading] = useState<GroupAgentRef | null>(null);
  /** The agents waiting to answer behind the one working, in the order they will. */
  const [queued, setQueued] = useState<GroupAgentRef[]>([]);
  /** Where each member - people and agents - has read up to: the receipts under the messages. */
  const [reads, setReads] = useState<GroupChatRead[]>([]);
  /** How far the reader has read each thread; null until it is known, and from a server that does not keep it. */
  const [threadReads, setThreadReads] = useState<GroupThreadReads | null>(null);
  /** Who has read which thread, how far: held only where the channel shows it. */
  const [threadSeen, setThreadSeen] = useState<GroupThreadSeen[]>([]);
  const threadReceipts = group?.threadReceipts === true;
  useEffect(() => {
    if (!threadReceipts) {
      setThreadSeen([]);
      return;
    }
    let live = true;
    // What the stream brought before this answer did is kept where it is further on.
    fetchGroupChatThreadSeen(groupId)
      .then((held) => { if (live) setThreadSeen((early) => early.reduce(withThreadSeen, held)); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [groupId, threadReceipts]);
  const [notes, setNotes] = useState<{ id: number; text: string }[]>([]);
  /**
   * Agents named by an agent and not woken, the allowance spent. Kept, not a note that fades: a mention drawn as
   * a chip that wakes nobody looks broken, and the person who looks away for six seconds never learns why. Gone
   * once a person writes, which is what lets the agents answer each other again.
   */
  const [held, setHeld] = useState<GroupHeld[]>([]);
  /**
   * An agent that could not answer, drawn in its own row as a one-to-one chat draws a failed turn: under
   * the line it was answering ([after], that line's index), with its name and the reason. Kept until the
   * page is left, as the failed turn of a one-to-one chat is, rather than fading like a note.
   */
  const [failures, setFailures] = useState<{ id: number; agentId: string; name: string; reason: string; after: number | null }[]>([]);
  const place = useLocation();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  /** What is going with the message being written: uploaded to this channel already, and not yet sent. */
  const [attached, setAttached] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState<UploadingFile[]>([]);
  /** Whether this installation allows files at all; the + button is absent when not, as a chat's is. */
  const [attachmentsAllowed, setAttachmentsAllowed] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [dropping, setDropping] = useState(false);
  /** The picture the viewer is showing, by id, or null when it is closed. */
  const [previewId, setPreviewId] = useState<string | null>(null);
  const filesRef = useRef<HTMLInputElement>(null);
  /** The agent whose work is open in the panel over the composer, by id. */
  const [watching, setWatching] = useState<string | null>(null);
  /** The right-click menu on a working agent, and where it was opened. */
  const [menu, setMenu] = useState<{ agentId: string; x: number; y: number } | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GroupChatMessage[] | null>(null);
  const [searching, setSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSearchOpen(false);
    setSearchQuery('');
    setSearchResults(null);
  }, [groupId]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setMembersOpen(false);
        setSearchOpen(true);
        window.setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 0);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    if (q === '') {
      setSearchResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchGroupChatMessages(groupId, q, 50)
        .then((hits) => { if (!cancelled) setSearchResults(hits); })
        .catch(() => { if (!cancelled) setSearchResults([]); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [groupId, searchOpen, searchQuery]);
  const [suggest, setSuggest] = useState<{ start: number; query: string; at: number } | null>(null);
  const [confirming, setConfirming] = useState<'delete' | 'leave' | 'hide' | null>(null);
  /** Inline message edit state (#126); each session gets a monotonic id so late responses cannot clobber a newer session on the same message. */
  const editSessionRef = useRef(0);
  const [editing, setEditing] = useState<{ id: number; index: number; text: string; saving: boolean } | null>(null);
  /** Message index awaiting delete confirmation (#126). */
  const [deletingMessage, setDeletingMessage] = useState<number | null>(null);
  /** Somebody chosen from @ who is not in the channel yet, waiting for a yes before they are added. */
  const [inviting, setInviting] = useState<{ offer: Invitable; start: number; query: string } | null>(null);
  /** The workspace's people and agents, for @ to invite whoever is not in it yet. */
  const [candidates, setCandidates] = useState<GroupChatCandidates | null>(null);
  /** The message whose reaction picker is open, by its index, and whether it shows the fuller grid. */
  const [picking, setPicking] = useState<{ index: number; more: boolean } | null>(null);
  /** The message whose "more" menu is open, by its index. */
  const [moreOn, setMoreOn] = useState<number | null>(null);
  /** The message the next one answers by quoting it: shown above the box, and sent with the text. */
  const [replyingTo, setReplyingTo] = useState<GroupChatMessage | null>(null);
  /** The message a click on a quote scrolled to, flashed for a moment so the eye finds it. */
  const [flashing, setFlashing] = useState<number | null>(null);
  /** The channel's messages are drawn from this index on; older ones wait until the reader nears them. */
  const [drawnFrom, setDrawnFrom] = useState(0);
  const drawnFromRef = useRef(drawnFrom);
  drawnFromRef.current = drawnFrom;
  /** Until when a jump is on its way: its own scrolling is not the reader nearing the top. */
  const jumpingUntil = useRef(0);
  const flashTimer = useRef<number | null>(null);
  /** A `?message=` the page was opened with has been scrolled to. */
  const openedAt = useRef<string | null>(null);
  /** What a slash at the start of the box offers: the server's commands, run as the person and answered to them alone. */
  const [commands, setCommands] = useState<ChatCommand[]>([]);
  const [commandAt, setCommandAt] = useState(-1);
  /** The workspace's skills, of which a word starting with the marker offers those the channel's agents reach. */
  const [skillOffers, setSkillOffers] = useState<SkillOffer[]>([]);
  const [skillAt, setSkillAt] = useState(-1);
  /** The workspace's agents, read for the skills each of the channel's agents reaches. */
  const [workspaceAgents, setWorkspaceAgents] = useState<Agent[]>([]);
  /** The workspace's command marker, and how long a pause in the typing asks for a completion (null: never). */
  const [marker, setMarker] = useState<string | null>(null);
  const [completionPause, setCompletionPause] = useState<number | null>(null);
  /** Whether the workspace has a transcription model, which is what puts a microphone in the message boxes (#92). */
  const [hears, setHears] = useState(false);
  /** A menu put away with Escape stays away until something more is typed. */
  const [commandsShut, setCommandsShut] = useState(false);
  const [caret, setCaret] = useState(0);
  /** A command's answer: said to the person who ran it, in their page, and to nobody else. */
  const [answers, setAnswers] = useState<{ id: number; said: string; answer: string }[]>([]);
  /** The grey copy of the box a suggested completion is drawn in. */
  const ghostRef = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  /** The code blocks of the message being written; each box holds what comes after its own. Issue #9. */
  const codeBoxes = useCodeBoxes(draft, setDraft, composer);
  /** Unsent thread reply text and code blocks held in a ref so closing/reopening a thread keeps the draft without re-rendering the channel (#113, #114). */
  const threadDraftCache = useRef<{ groupId: string; draft: string; parts: CodePart[] }>({ groupId: '', draft: '', parts: [] });
  /** In-flight thread send state held in the parent so closing/reopening while sending blocks duplicate submits and clears the sent draft on completion. */
  const [threadSending, setThreadSending] = useState(false);
  const threadSendingRef = useRef(false);
  /** Bumped when an in-flight thread send clears the cached draft, so a mounted/reopened ThreadComposer syncs its state. */
  const [threadDraftVersion, setThreadDraftVersion] = useState(0);
  /** Where the caret goes once the text a mention was put into is drawn. */
  const caretAfter = useRef<number | null>(null);
  /** The name of somebody just added through @, to be written over the token typed for them. */
  const inviteName = useRef<{ start: number; token: string; text: string } | null>(null);
  /**
   * The stop that looks again for a placement held back behind the invite's
   * dialog, should its close never arrive.
   */
  const caretRetry = useRef<number | null>(null);
  const [tick, setTick] = useState(0);
  /**
   * Longer than the invite's server call has ever taken, so a close that goes
   * missing cannot leave a placement pending for good - the close is what
   * re-arms the look, the stop is for a close that never arrives.
   */
  const RETRY_MS = 10_000;

  /*
   * A channel opened puts the cursor in its composer once it has drawn one, as a
   * chat does, so the first thing typed goes to the channel. Once per channel,
   * and never taken from a box somebody is already typing in.
   */
  const focusedFor = useRef<string | null>(null);
  useEffect(() => {
    if (focusedFor.current === groupId) return;
    const box = composer.current;
    if (box === null || box.disabled) return;
    focusedFor.current = groupId;
    const holding = document.activeElement;
    const elsewhere = holding !== null && holding !== document.body && holding !== box &&
      (holding instanceof HTMLInputElement || holding instanceof HTMLTextAreaElement || holding instanceof HTMLSelectElement ||
        (holding instanceof HTMLElement && holding.isContentEditable));
    if (!elsewhere) box.focus();
  });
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

  useEffect(() => {
    fetchInstallationSettings()
      .then((held) => setAttachmentsAllowed(held.attachmentsEnabled))
      .catch(() => setAttachmentsAllowed(false));
  }, []);

  // What was being written belongs to the channel it was written in: nothing follows a person into another.
  useEffect(() => {
    setAttached([]);
    setUploading([]);
    setThreadAttached([]);
    setThreadUploading([]);
    setThreadReplyingTo(null);
    setPreviewId(null);
  }, [groupId]);

  // Two changes in a row read the channel twice, and the first answer coming last put back what the second had changed.
  const loadsRef = useRef(0);
  const loadGroup = useCallback(async () => {
    const mine = ++loadsRef.current;
    const held = await fetchGroupChat(groupId);
    if (mine !== loadsRef.current) return;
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
    setReading(null);
    setQueued([]);
    setReads([]);
    setThreadReads(null);
    setThreadSeen([]);
    setFailures([]);
    setHeld([]);
    setError(null);
    setWatching(null);
    setMenu(null);
    setMembersOpen(false);
    setPicking(null);
    setMoreOn(null);
    setReplyingTo(null);
    setThreadReplyingTo(null);
    setEditing(null);
    setDeletingMessage(null);
    setFlashing(null);
    setAnswers([]);
    setThread(null);
    setDrawnFrom(0);
    codeBoxes.clear();
    threadDraftCache.current = { groupId, draft: '', parts: [] };
    threadSendingRef.current = false;
    setThreadSending(false);
    let live = true;
    syncedEpochRef.current = 0;
    const snapEpoch = 0;
    Promise.all([fetchGroupChat(groupId), fetchGroupChatMessages(groupId), fetchGroupChatNotices(groupId)])
      .then(([held, said, notices]) => {
        if (!live) return;
        if (held === null) {
          onGoneRef.current();
          return;
        }
        setGroup(held);
        setDrawnFrom(drawnBack(said, DRAWN_AT_FIRST));
        // A message the stream brought before this answer did is kept, not lost —
        // unless a newer reconnect catch-up has already completed, which is authoritative
        // over this initial snapshot so edits/deletions are never overwritten (#89).
        if (syncedEpochRef.current === snapEpoch) {
          setMessages((early) => {
            const extra = (early ?? []).filter((one) => !said.some((had) => had.index === one.index));
            return extra.length === 0 ? said : [...said, ...extra].sort((a, b) => a.index - b.index);
          });
        }
        setHappened((early) => inOrder([...notices, ...early.filter((one) => !notices.some((had) => had.id === one.id))]));
        if (isPageActive() && lookedRef.current && !pendingCatchupRef.current) {
          void markGroupChatRead(groupId).then(() => onChangedRef.current()).catch(() => undefined);
        }
        void fetchGroupChatThreadReads(groupId).then((held) => {
          if (live) setThreadReads(held);
        });
        // A receipt the stream brought before this answer did is kept where it is further on.
        void fetchGroupChatReads(groupId)
          .then((held) => {
            if (live) setReads((early) => early.reduce(withRead, held));
          })
          .catch(() => undefined);
      })
      .catch((cause: unknown) => {
        if (live) setError(cause instanceof Error ? cause.message : t('Could not load the channel.'));
      });
    return () => {
      live = false;
    };
  }, [groupId]);

  // Out of sight, the channel lets go of its live stream so background tabs do not
  // exhaust the browser's six HTTP/1.1 connections to this server, and catches up
  // when looked at again (see session/visibility, #89).
  const looked = useLookedAt();
  const lookedRef = useRef(looked);
  lookedRef.current = looked;
  const hadFollow = useRef(false);
  /** Incremented whenever a reconnect catch-up succeeds so a delayed initial snapshot cannot overwrite it (#89). */
  const syncedEpochRef = useRef(0);
  /** True while a catch-up fetch is owed or in flight/retrying; suppresses premature markGroupChatRead (#89). */
  const pendingCatchupRef = useRef(false);
  useEffect(() => {
    hadFollow.current = false;
    pendingCatchupRef.current = false;
  }, [groupId]);

  // Followed while looked at, and followed again whenever the stream ends.
  useEffect(() => {
    if (!looked) {
      // Opened hidden (or went away before following): force a catch-up fetch on first focus
      // so messages sent between the initial snapshot and first focus are never missed (#89).
      hadFollow.current = true;
      pendingCatchupRef.current = true;
      return;
    }
    const stop = new AbortController();
    let first = !hadFollow.current;
    hadFollow.current = true;
    if (!first) pendingCatchupRef.current = true;
    let failures = 0;
    const follow = async () => {
      while (!stop.signal.aborted) {
        let gone = false;
        let catchupFailed = false;
        const attempt = new AbortController();
        const abortAttempt = () => attempt.abort();
        stop.signal.addEventListener('abort', abortAttempt, { once: true });
        try {
          const needsCatchup = !first;
          first = false;
          let catchupStarted = false;
          const liveDuringCatchup: GroupChatMessage[] = [];
          const editedDuringCatchup: GroupChatMessage[] = [];
          const deletedDuringCatchup: GroupChatMessage[] = [];
          const reactionsDuringCatchup: GroupChatReactionChange[] = [];
          if (needsCatchup) pendingCatchupRef.current = true;

          const startCatchup = () => {
            if (!needsCatchup || catchupStarted) return;
            catchupStarted = true;
            void Promise.all([fetchGroupChatMessages(groupId), fetchGroupChatNotices(groupId)])
              .then(([said, notices]) => {
                if (attempt.signal.aborted || stop.signal.aborted) return;
                // Merge any live events that arrived after subscription was established
                // while this snapshot was in flight so no message or reaction can fall in the gap (#89).
                let merged: GroupChatMessage[] | null = liveDuringCatchup.reduce(withMessage, said);
                merged = editedDuringCatchup.reduce(applyEditedMessage, merged);
                merged = deletedDuringCatchup.reduce(applyDeletedMessage, merged);
                merged = reactionsDuringCatchup.reduce(withReaction, merged);
                syncedEpochRef.current += 1;
                setMessages(merged ?? said);
                setHappened((early) =>
                  inOrder([...notices, ...early.filter((one) => !notices.some((had) => had.id === one.id))]),
                );
                pendingCatchupRef.current = false;
                if (isPageActive()) {
                  void markGroupChatRead(groupId).then(() => onChangedRef.current()).catch(() => undefined);
                }
                void fetchGroupChatReads(groupId).then((held) => setReads((early) => early.reduce(withRead, held))).catch(() => undefined);
                void fetchGroupChatThreadReads(groupId).then((held) => {
                  if (!stop.signal.aborted) setThreadReads(held);
                });
                void fetchGroupChatThreadSeen(groupId).then((held) => {
                  if (!stop.signal.aborted) setThreadSeen((early) => early.reduce(withThreadSeen, held));
                }).catch(() => undefined);
                void loadGroup().catch(() => undefined);
              })
              .catch(() => {
                // Keep pendingCatchupRef true and abort this attempt so the loop retries with backoff.
                catchupFailed = true;
                attempt.abort();
              });
          };

          await followGroupChat(
            groupId,
            {
              onState: (now) => {
                setWorking(now);
                // The server emits `state` right after registering this subscription; start catch-up now
                // so every message sent after the snapshot is guaranteed to arrive on this stream (#89).
                startCatchup();
              },
              onMessage: (message) => {
                if (pendingCatchupRef.current) liveDuringCatchup.push(message);
                setMessages((held) => withMessage(held, message));
                if (document.visibilityState === 'visible' && document.hasFocus() && !pendingCatchupRef.current) {
                  void markGroupChatRead(groupId).catch(() => undefined);
                }
                // A person writing fills the agents' allowance again: what was held back is not any more.
                if (message.username !== null) setHeld([]);
                onChangedRef.current();
              },
              onMessageEdited: (updated) => {
                if (pendingCatchupRef.current) editedDuringCatchup.push(updated);
                setMessages((held) => applyEditedMessage(held, updated));
                setReplyingTo((held) => (held?.index === updated.index ? { ...updated, replyCount: held.replyCount } : held));
                setThreadReplyingTo((held) => (held?.index === updated.index ? { ...updated, replyCount: held.replyCount } : held));
              },
              onMessageDeleted: (removed) => {
                if (pendingCatchupRef.current) deletedDuringCatchup.push(removed);
                setMessages((held) => applyDeletedMessage(held, removed));
                setReplyingTo((held) => (held?.index === removed.index ? null : held));
                setThreadReplyingTo((held) => (held?.index === removed.index ? null : held));
                setEditing((held) => (held?.index === removed.index ? null : held));
              },
              onHeld: (one) => setHeld((now) => [...now.filter((other) => other.agentId !== one.agentId), one]),
              onNotice: (notice) => setHappened((held) => (held.some((one) => one.id === notice.id) ? held : inOrder([...held, notice]))),
              onWorking: (one) => {
                setWorking((held) => [...held.filter((other) => other.agentId !== one.agentId), one]);
                setReading((now) => (now?.agentId === one.agentId ? null : now));
              },
              onReading: setReading,
              onQueued: setQueued,
              onRead: (one) => setReads((held) => withRead(held, one)),
              onThreadSeen: (one) => setThreadSeen((held) => withThreadSeen(held, one)),
              onThreadRead: (root, index) => setThreadReads((held) => withThreadRead(held, root, index)),
              onReaction: (change) => {
                if (pendingCatchupRef.current) reactionsDuringCatchup.push(change);
                setMessages((held) => withReaction(held, change));
              },
              onWork: (frame) =>
                setWorking((held) =>
                  held.map((one) =>
                    one.agentId === frame.agentId && !one.frames.some((had) => had.n === frame.n) ? { ...one, frames: [...one.frames, frame] } : one,
                  ),
                ),
              onIdle: (agentId) => {
                setWorking((held) => held.filter((one) => one.agentId !== agentId));
                setReading((now) => (now?.agentId === agentId ? null : now));
                setMenu((open) => (open?.agentId === agentId ? null : open));
              },
              onNote: (kind, agentId, name, reason) => {
                const who = name ?? t('An agent');
                // Whatever it decided, it is not reading any more.
                setReading((now) => (now?.agentId === agentId ? null : now));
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
            attempt.signal,
          );
          failures = catchupFailed ? failures + 1 : 0;
        } catch (cause) {
          if (stop.signal.aborted) return;
          if (catchupFailed) {
            failures += 1;
          } else if (givenUp(cause)) {
            return;
          } else if (cause instanceof FollowRefused) {
            setError(cause.message);
            return;
          } else {
            failures += 1;
          }
        } finally {
          attempt.abort();
          stop.signal.removeEventListener('abort', abortAttempt);
        }
        if (gone) return;
        // Stream disconnected: suppress visibility read receipts until the next catch-up fetch succeeds (#89).
        pendingCatchupRef.current = true;
        // Longer each time it fails in a row, so a server that is down is not asked twice a second.
        const wait = Math.min(FOLLOW_AGAIN_MS * 2 ** failures, FOLLOW_MOST_MS);
        await new Promise((resolve) => window.setTimeout(resolve, wait));
      }
    };
    void follow();
    return () => stop.abort();
  }, [groupId, loadGroup, note, looked]);

  const newReplies = useMemo(() => newRepliesIn(messages, threadReads, me), [messages, threadReads, me]);
  // The thread that is open and in front of the reader is read as far as it goes, and further with every reply that comes.
  const unreadInOpen = thread === null ? 0 : (newReplies.get(thread) ?? 0);
  useEffect(() => {
    if (thread === null || unreadInOpen === 0 || !looked) return;
    const through = Math.max(...(messages ?? []).filter((one) => one.parentIndex === thread).map((one) => one.index));
    setThreadReads((held) => withThreadRead(held, thread, through));
    void markGroupChatThreadRead(groupId, thread, through).catch(() => undefined);
  }, [groupId, thread, unreadInOpen, looked, messages]);

  // What arrived while the tab was hidden is read once it is looked at — only when the
  // live stream stayed connected and no catch-up is pending; otherwise catch-up marks read
  // after fetching messages (#89).
  useEffect(() => {
    const seen = () => {
      if (document.visibilityState !== 'visible' || !lookedRef.current || pendingCatchupRef.current) return;
      void markGroupChatRead(groupId).then(() => onChangedRef.current()).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [groupId]);

  const ready = group !== null && messages !== null;
  const { log, pinToEnd, stayAtEnd, unpinFromEnd } = useFollowingLog(ready ? groupId : null);
  /** The open thread's list, which keeps to its end as the channel's does (alice #1151). */
  const { log: threadLog, pinToEnd: pinThreadToEnd, unpinFromEnd: unpinThread } = useFollowingLog(ready && thread !== null ? `${groupId}:${thread}` : null);

  /*
   * The newest line in view as lines arrive - for a reader at the end. One who has scrolled up to read
   * older messages stays where they are: this used to pin the log back to its end on every arrival, so
   * a message from anybody pulled them down mid-sentence (alice, rc.13).
   */
  useEffect(() => {
    stayAtEnd.current();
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

  /*
   * What the composer offers besides @, read once per workspace as the one-to-one chat reads it: the slash
   * commands, the skills a marked word can name, the agents whose skills those are, and whether - and after
   * how long a pause - a completion is asked for. Any of them failing leaves its menu out rather than the box.
   */
  useEffect(() => {
    setCommands([]);
    setSkillOffers([]);
    setWorkspaceAgents([]);
    setMarker(null);
    setCompletionPause(null);
    setHears(false);
    if (workspaceId === null) return undefined;
    let abandoned = false;
    fetchChatCommands(workspaceId).then((held) => !abandoned && setCommands(held)).catch(() => undefined);
    fetchSkillOffers(workspaceId).then((held) => !abandoned && setSkillOffers(held)).catch(() => undefined);
    fetchWorkspaceAgents(workspaceId, 0, 200).then((held) => !abandoned && setWorkspaceAgents(held.content)).catch(() => undefined);
    fetchWorkspace(workspaceId)
      .then((held) => {
        if (abandoned || held === null) return;
        setMarker(held.commandMarker ?? held.commandMarkerDefault);
        setCompletionPause(held.completionAvailable ? held.completionPauseMillis : null);
        setHears(held.transcriptionModelId != null);
      })
      .catch(() => undefined);
    return () => {
      abandoned = true;
    };
  }, [workspaceId]);

  // The reaction picker closes on a click anywhere else, and on Escape.
  useEffect(() => {
    if (picking === null) return undefined;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      if (event.target instanceof Element && event.target.closest('[data-reaction-picker]') !== null) return;
      setPicking(null);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
    };
  }, [picking]);

  // The "more" menu closes the same ways: a click elsewhere, Escape.
  useEffect(() => {
    if (moreOn === null) return undefined;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      if (event.target instanceof Element && event.target.closest('[data-more-menu]') !== null) return;
      setMoreOn(null);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
    };
  }, [moreOn]);

  // The "+" menu as well: left open it covered the files waiting to go and the line saying who is working.
  useEffect(() => {
    if (!addOpen) return undefined;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        // Escape from anywhere, the + itself included: it keeps the focus once it has been pressed.
        if (event.key === 'Escape') setAddOpen(false);
        return;
      }
      if (event.target instanceof Element && event.target.closest('[data-add-menu]') !== null) return;
      setAddOpen(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
    };
  }, [addOpen]);

  /** Draws older messages when the reader is near the first one drawn, and keeps what they are reading where it is. */
  const drawOlder = useCallback(() => {
    const scroller = log.current;
    if (scroller === null || drawnFromRef.current === 0 || scroller.scrollTop > DRAW_AHEAD_PX || performance.now() < jumpingUntil.current) return;
    const fromEnd = scroller.scrollHeight - scroller.scrollTop;
    flushSync(() => setDrawnFrom((from) => drawnBack(messagesRef.current ?? [], DRAWN_MORE, from)));
    scroller.scrollTop = scroller.scrollHeight - fromEnd;
  }, [log]);

  /** Scrolls to the message at [index] and flashes it; nothing where it is not on the page. A reply in a thread opens its thread at it. */
  const jumpTo = useCallback((index: number) => {
    const parent = messagesRef.current?.find((one) => one.index === index)?.parentIndex ?? null;
    if (parent !== null) {
      setThread(parent);
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
      setFlashing(index);
      flashTimer.current = window.setTimeout(() => setFlashing(null), FLASH_MS);
      // Once the panel is drawn.
      window.setTimeout(() => {
        unpinThread.current();
        document.querySelector<HTMLElement>(`[data-testid="group-chat-thread-message"][data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
      }, 50);
      return;
    }
    // One older than what is drawn is drawn first, with some of what was said before it.
    const far = index < drawnFromRef.current;
    if (far) {
      unpinFromEnd.current();
      flushSync(() => setDrawnFrom(drawnBack(messagesRef.current ?? [], DRAWN_MORE, index)));
    }
    const row = log.current?.querySelector<HTMLElement>(`[data-testid="group-chat-message"][data-index="${index}"]`);
    if (row === null || row === undefined) return;
    jumpingUntil.current = performance.now() + 1000;
    // Left alone, the conversation would put itself back at its end the moment what is drawn changes.
    unpinFromEnd.current();
    row.scrollIntoView({ block: 'center', behavior: far || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    setFlashing(index);
    flashTimer.current = window.setTimeout(() => setFlashing(null), FLASH_MS);
  }, []);

  useEffect(
    () => () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    },
    [],
  );

  /** A quote inside the open thread: the quoted message is looked for in the thread first, then in the channel. */
  const jumpInThread = useCallback(
    (index: number) => {
      const inPanel = threadLog.current?.querySelector<HTMLElement>(`[data-testid="group-chat-thread-message"][data-index="${index}"]`);
      if (inPanel !== null && inPanel !== undefined) {
        unpinThread.current();
        inPanel.scrollIntoView({ block: 'nearest' });
        if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
        setFlashing(index);
        flashTimer.current = window.setTimeout(() => setFlashing(null), FLASH_MS);
        return;
      }
      jumpTo(index);
    },
    [jumpTo],
  );

  // Opened at a message - from the bell, or a link - it is scrolled to once, as soon as it is drawn.
  useEffect(() => {
    if (!ready) return;
    const wanted = new URLSearchParams(place.search).get('message');
    // Each time it is asked for, not each message once: the channel may be open already, and the reader scrolled away since.
    const key = `${groupId}:${wanted ?? ''}:${place.key}`;
    if (wanted === null || openedAt.current === key || !/^\d+$/.test(wanted)) return;
    openedAt.current = key;
    const timer = window.setTimeout(() => jumpTo(Number(wanted)), 50);
    return () => window.clearTimeout(timer);
  }, [ready, groupId, jumpTo, place.search, place.key]);

  // Clear any pending thread quote whenever the open thread changes or closes (including via jumpTo). While drawing
  // and not in an effect, which would draw the new thread's box once with the old thread's quote above it.
  const [quotedIn, setQuotedIn] = useState(thread);
  if (quotedIn !== thread) {
    setQuotedIn(thread);
    setThreadReplyingTo(null);
  }

  /** Opens the thread of the message at [index] beside the channel, with the caret in its box. */
  function openThread(index: number) {
    setThread(index);
    setThreadReplyingTo(null);
    setMoreOn(null);
    setPicking(null);
    window.setTimeout(() => threadInput.current?.focus(), 0);
  }

  /** Makes the next reply in the open thread an answer to [message]: it is quoted above the thread's box, and the caret goes there. */
  function startThreadReply(message: GroupChatMessage) {
    setThreadReplyingTo(message);
    setMoreOn(null);
    setPicking(null);
    threadInput.current?.focus();
  }

  /** Makes the next message an answer to [message]: it is quoted above the box, and the caret goes there. */
  function startReply(message: GroupChatMessage) {
    setReplyingTo(message);
    setMoreOn(null);
    setPicking(null);
    composer.current?.focus();
  }

  /** Puts [emoji] on the message at [index] for the reader, or takes theirs back; the answer is the message's reactions now. */
  async function react(index: number, emoji: string, on: boolean) {
    setPicking(null);
    try {
      const now = await reactToGroupChatMessage(groupId, index, emoji, on);
      setMessages((held) => held?.map((one) => (one.index === index ? { ...one, reactions: now.map((r) => ({ ...r, agentId: r.agentId === null ? null : String(r.agentId) })) } : one)) ?? held);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not react to that.'));
    }
  }

  const members = group?.members ?? [];
  const facesKey = members.map((one) => `${one.agentId ?? ''}:${one.icon ?? ''}:${one.providerType ?? ''}`).join('\n');
  const faces = useMemo(
    () => new Map(members.filter((one) => one.agentId !== null).map((one) => [one.agentId as string, { icon: one.icon, providerType: one.providerType }])),
    // By what they are, not by the list's identity, which is new on every read of the group chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [facesKey],
  );
  const options = useMemo((): Offer[] => {
    if (suggest === null) return [];
    const query = suggest.query.toLowerCase();
    const fits = (mention: string, name: string) => mention.toLowerCase().startsWith(query) || name.toLowerCase().includes(query);
    // @all and @online come first: a message to everybody is the one most often reached for. A conversation of two has none.
    const groups: Offer[] = (group?.direct ? [] : group?.groupMentions ?? [])
      .filter((one) => GROUP_WORDS[one.mention].startsWith(query))
      .map((reach) => ({ kind: 'group', reach }));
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
    return [...groups, ...inIt, ...people, ...agents].slice(0, 8);
  }, [suggest, members, me, candidates, group?.direct, group?.groupMentions]);

  /*
   * The slash commands the draft asks for, as a one-to-one chat offers them: only at the very start of the
   * box, since mid-sentence a slash is a path or "and/or". The server's own commands - start a workflow,
   * file an issue, the recent runs, what is scheduled - which act in the workspace as the person typing and
   * answer only them. `/goal` is a one-to-one chat's own and is not offered: a channel has no goal.
   */
  const offered =
    !commandsShut && draft.startsWith('/') && !draft.slice(1).includes(' ')
      ? commands.filter((one) => one.name.startsWith(draft.slice(1).toLowerCase()))
      : [];
  const chosen = offered.length === 0 ? null : offered[Math.max(0, Math.min(commandAt, offered.length - 1))];

  /*
   * The skills a word starting with the workspace's marker can name: every skill some agent of the channel
   * reaches, once each. The agent that answers reads the command as it reads one in a one-to-one chat, its
   * briefing telling it to load the skill. Not the progress commands: those are read by the one-to-one
   * chat's turn and by a workflow's, and nothing in a channel's turn reads them.
   */
  const mentionKey = members.map((one) => `${one.kind}:${one.agentId ?? ''}:${one.mention}`).join('\n');
  const reachable = useMemo(() => {
    const seen = new Set<string>();
    const found: SkillOffer[] = [];
    members
      .filter((one) => one.kind === 'AGENT')
      .map((one) => workspaceAgents.find((agent) => agent.id === one.agentId))
      .filter((agent): agent is Agent => agent !== undefined)
      .forEach((agent) =>
        reachableSkills(skillOffers, agent).forEach((offer) => {
          if (seen.has(offer.key.toLowerCase())) return;
          seen.add(offer.key.toLowerCase());
          found.push(offer);
        }),
      );
    return found;
    // members by what they are, not by the list's identity, which is new on every read of the group chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mentionKey, workspaceAgents, skillOffers]);
  const skillWord = commandsShut || offered.length > 0 ? null : skillWordAt(draft, caret, marker);
  const skillsOffered = skillWord === null ? [] : reachable.filter((one) => one.key.toLowerCase().startsWith(skillWord.prefix));
  const skillChosen = skillsOffered.length === 0 ? null : skillsOffered[Math.max(0, Math.min(skillAt, skillsOffered.length - 1))];
  /** The @ menu, while neither of the others is open: one menu at a time, and the keys go to it. */
  const mentionsOpen = suggest !== null && options.length > 0 && offered.length === 0 && skillsOffered.length === 0;
  const menuOpen = offered.length > 0 || skillsOffered.length > 0 || mentionsOpen;

  /*
   * Sentence completion, as the one-to-one composer has it: asked after a pause, only with the caret at the
   * end of what is typed and no menu open, and drawn grey after it for Tab to take and Escape to put away.
   */
  const { setSuggestion, rest: stillSuggested } = useInlineCompletion({
    pause: completionPause,
    text: draft,
    ready: !sending && !menuOpen && caret === draft.length,
    scope: groupId,
    ask: (asked, signal) => fetchGroupChatCompletion(groupId, asked, signal),
  });
  const ghost = caret === draft.length && !menuOpen && !sending ? stillSuggested(draft) : null;
  /** The draft cut at the members it names, so the overlay can tint each @mention as the box is typed in. */
  const draftPieces = useMemo(() => splitMentions(draft, [...members.map((one) => one.mention), ...GROUP_MENTION_WORDS]), [draft, mentionKey]);
  const draftNames = draftPieces.some((one) => one.mention !== null);
  /** The copy over the box is drawn for a suggestion to finish the sentence, or for a mention to tint. */
  const overlaid = ghost !== null || draftNames;

  /** The members' names set apart where a message says them with @, the reader's own more strongly. */
  const marks = useMemo<MentionMarks>(
    () => ({ names: [...members.map((one) => one.mention), ...GROUP_MENTION_WORDS], mine: [me], className: styles.mention, mineClassName: styles.mentionMine }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mentionKey, me],
  );

  /** Writes the word under the caret as the skill's command, and leaves the caret after it. */
  function completeSkill(skill: SkillOffer) {
    if (skillWord === null || marker === null) return;
    const word = `${marker}${skill.key} `;
    const after = draft.slice(skillWord.end).replace(/^[ \t]/, '');
    if (!typeOver(composer.current, skillWord.start, draft.length - after.length, word)) setDraft(draft.slice(0, skillWord.start) + word + after);
    caretAfter.current = skillWord.start + word.length;
    setCaret(caretAfter.current);
    setSkillAt(-1);
  }

  /** Fills the box with the command, to be read and then sent: one that acts acts on the second Enter. */
  function completeCommand(command: ChatCommand) {
    const next = `/${command.name}${command.argument === null ? '' : ' '}`;
    if (!typeOver(composer.current, 0, draft.length, next)) setDraft(next);
    caretAfter.current = next.length;
    setCaret(next.length);
    setCommandAt(-1);
  }

  /**
   * Runs what was typed where it is one of the server's commands, as the person typing, and shows the
   * answer to them alone - it is not said in the channel, which reads only what people and agents say.
   */
  async function runCommand(line: string): Promise<boolean> {
    if (!line.startsWith('/') || group === null) return false;
    const [head, ...rest] = line.slice(1).split(' ');
    if (!commands.some((one) => one.name.toLowerCase() === head.toLowerCase())) return false;
    setDraft('');
    setCommandAt(-1);
    const answer = await runChatCommand(group.workspaceId, head, rest.join(' ').trim() || null).then(
      (said) => commandAnswer(head, said),
      (cause: unknown) => (cause instanceof Error ? cause.message : t('The command could not be run.')),
    );
    setAnswers((held) => [...held, { id: ++noteId.current, said: line, answer }]);
    // The sender's own answer, asked for just now: brought into view wherever they were reading.
    pinToEnd.current();
    return true;
  }

  /** Who @online reaches changes as people come and go, so the menu's counts are read again when it opens. */
  const menuWasOpen = useRef(false);
  useEffect(() => {
    const open = suggest !== null;
    if (open && !menuWasOpen.current && !(group?.direct ?? true)) void loadGroup().catch(() => undefined);
    menuWasOpen.current = open;
    // Only the opening of the menu asks, not each letter typed into it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggest === null]);

  function readSuggest(text: string, caret: number) {
    const found = mentionAt(text, caret);
    setSuggest(found === null ? null : { ...found, at: 0 });
  }

  function choose(offer: Offer) {
    if (suggest === null) return;
    if (offer.kind === 'group') {
      // A group names nobody to add: it is written as it is, and the server reads it.
      const word = GROUP_WORDS[offer.reach.mention];
      const caret = composer.current?.selectionStart ?? draft.length;
      if (!typeOver(composer.current, suggest.start, caret, `@${word} `)) setDraft(`${draft.slice(0, suggest.start)}@${word} ${draft.slice(caret)}`);
      setSuggest(null);
      caretAfter.current = suggest.start + word.length + 2;
      return;
    }
    if (offer.kind !== 'member') {
      // Adding somebody lets them read the whole channel, so it is asked first rather than done by a keystroke.
      setInviting({ offer, start: suggest.start, query: suggest.query });
      setSuggest(null);
      return;
    }
    const member = offer.member;
    const caret = composer.current?.selectionStart ?? draft.length;
    if (!typeOver(composer.current, suggest.start, caret, `@${member.mention} `)) {
      setDraft(`${draft.slice(0, suggest.start)}@${member.mention} ${draft.slice(caret)}`);
    }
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
  async function invite(offer: Invitable, start: number, query: string) {
    setError(null);
    // Refused, it throws, and the confirmation says why.
    const next: GroupChat =
      offer.kind === 'person' ? await addGroupChatPerson(groupId, offer.username) : await addGroupChatAgent(groupId, offer.agentId, 'MENTIONED');
    setGroup(next);
    onChangedRef.current();
    const joined = next.members.find((one) => (offer.kind === 'person' ? one.username === offer.username : one.agentId === offer.agentId));
    const mention = joined?.mention ?? (offer.kind === 'person' ? offer.username : offer.name);
    // Written once the dialog has closed and the box can be typed in again: see where the caret is placed.
    inviteName.current = { start, token: `@${query}`, text: `@${mention} ` };
    caretAfter.current = start + mention.length + 2;
    setTick((tick) => tick + 1);
  }

  const seenNotifiedRef = useRef<Set<number>>(new Set());
  useEffect(() => {
    seenNotifiedRef.current = new Set();
  }, [groupId]);

  // Report focused channel presence to the server so other clients of this user suppress duplicate desktop toasts (#85).
  useEffect(() => {
    let active = isPageActive();
    const sync = (next: boolean) => {
      active = next;
      void reportChannelFocus(groupId, next).catch(() => undefined);
    };
    if (active) sync(true);
    const onFocus = () => sync(isPageActive());
    const onBlur = () => {
      if (active) sync(false);
    };
    const heartbeat = window.setInterval(() => {
      if (isPageActive()) void reportChannelFocus(groupId, true).catch(() => undefined);
    }, 15_000);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onFocus);
      if (active) void reportChannelFocus(groupId, false).catch(() => undefined);
    };
  }, [groupId]);

  // Clear bell notifications ONLY for messages actually visible in the viewport (and open thread) while focused (#85, #128).
  const flushVisibleNotifications = useCallback(() => {
    if (!isPageActive() || group === null) return;
    const newlySeen: number[] = [];
    const scan = (container: HTMLElement | null, selector: string) => {
      if (container === null) return;
      const bounds = container.getBoundingClientRect();
      if (bounds.height <= 0) return;
      for (const node of container.querySelectorAll<HTMLElement>(selector)) {
        const raw = node.dataset.index;
        if (raw === undefined) continue;
        const idx = Number(raw);
        if (!Number.isInteger(idx) || seenNotifiedRef.current.has(idx)) continue;
        const rect = node.getBoundingClientRect();
        if (rect.height > 0 && rect.bottom > bounds.top + 4 && rect.top < bounds.bottom - 4) {
          seenNotifiedRef.current.add(idx);
          newlySeen.push(idx);
        }
      }
    };
    scan(log.current, '[data-testid="group-chat-message"][data-index]');
    if (thread !== null) {
      scan(threadLog.current, '[data-testid="group-chat-thread-message"][data-index]');
    }
    if (newlySeen.length > 0) {
      void readNotificationsFor({
        workspaceId: group.workspaceId,
        groupChatId: groupId,
        messageIndices: newlySeen,
      }).catch(() => {
        newlySeen.forEach((idx) => seenNotifiedRef.current.delete(idx));
      });
    }
  }, [group, groupId, log, thread, threadLog]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => flushVisibleNotifications());
    const onFocus = () => {
      if (isPageActive()) {
        // Not before what was missed has been fetched: the catch-up marks it read once it has it (#89).
        if (!pendingCatchupRef.current) void markGroupChatRead(groupId).catch(() => undefined);
        flushVisibleNotifications();
      }
    };
    const mainEl = log.current;
    const threadEl = threadLog.current;
    let scrollTimer: number | null = null;
    const onScroll = () => {
      if (scrollTimer !== null) window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => flushVisibleNotifications(), 120);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    mainEl?.addEventListener('scroll', onScroll, { passive: true });
    threadEl?.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.cancelAnimationFrame(raf);
      if (scrollTimer !== null) window.clearTimeout(scrollTimer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      mainEl?.removeEventListener('scroll', onScroll);
      threadEl?.removeEventListener('scroll', onScroll);
    };
  }, [groupId, flushVisibleNotifications, log, threadLog, messages?.length, thread]);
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
    /*
     * One placement, one effect run: the next draft change moves the caret its
     * own way, and a second run here would drag it back under what is typed.
     */
    caretAfter.current = null;
    const box = composer.current;
    if (box === null) return;
    /*
     * Adding a member through @ goes by the invite's confirm dialog, which is a
     * native modal one: while it is up the composer is inert, focus() fails
     * silently and setSelectionRange is refused - the run this takes part in is
     * the same one that drew the mention, and the dialog closes only in the
     * next. Held inert, the placement is kept for the run after the close, when
     * the browser has given focus back: put there instead, it would land the
     * caret at 0 (#119). A stop after the close makes a missed close harmless.
     */
    if (box.disabled) return;
    const dialog = box.closest('dialog') ?? document.querySelector('dialog[open]');
    if (dialog !== null && !dialog.contains(box)) {
      caretAfter.current = place;
      window.clearTimeout(caretRetry.current ?? undefined);
      /* The dialog's own close is what gives focus back, so it is what re-arms the look - the native event, not the state around it. */
      dialog.addEventListener('close', () => setTick((tick) => tick + 1), { once: true });
      caretRetry.current = window.setTimeout(() => {
        caretRetry.current = null;
        setTick((tick) => tick + 1);
      }, RETRY_MS);
      return;
    }
    const named = inviteName.current;
    inviteName.current = null;
    if (named !== null) {
      // The token typed may have moved on while the change went; it is replaced only where it still is.
      const { start, token, text } = named;
      const end = box.value.slice(start, start + token.length) === token ? start + token.length : start;
      if (!typeOver(box, start, end, text)) {
        setDraft(`${box.value.slice(0, start)}${text}${box.value.slice(end)}`);
        caretAfter.current = place;
        return;
      }
      // Typing the @name again opened the list for it, and it is chosen already.
      setSuggest(null);
    }
    composer.current?.focus();
    composer.current?.setSelectionRange(place, place);
    /*
     * The stop is taken down once the placement is placed; one left armed after
     * a held placement was dropped another way would only wake an effect that
     * then finds nothing to do, but it has no reason to keep running.
     */
    if (caretRetry.current !== null) {
      window.clearTimeout(caretRetry.current);
      caretRetry.current = null;
    }
  }, [draft, tick]);

  /*
   * The grey copy laid exactly over the box, so a suggestion starts where the typed text ends. After the
   * box has grown to what is typed, since a suggestion longer than that grows it further, within the room
   * the box may take.
   */
  useLayoutEffect(() => {
    const box = composer.current;
    const over = ghostRef.current;
    if (box === null) return;
    if (over === null) {
      // The suggestion is gone: back to the height of what is typed.
      box.style.height = '20px';
      box.style.height = `${Math.min(box.scrollHeight, Math.max(60, Math.round(window.innerHeight / 3)))}px`;
      return;
    }
    over.style.left = `${box.offsetLeft}px`;
    over.style.top = `${box.offsetTop}px`;
    over.style.width = `${box.clientWidth}px`;
    over.style.height = 'auto';
    const most = Math.max(60, Math.round(window.innerHeight / 3));
    if (over.scrollHeight > box.clientHeight) box.style.height = `${Math.min(over.scrollHeight, most)}px`;
    over.style.height = `${box.clientHeight}px`;
    over.scrollTop = box.scrollTop;
  }, [ghost, draft, overlaid, codeBoxes.parts]);

  /**
   * Uploads what was picked, pasted or dropped and keeps it beside the message being written - as a chat's
   * composer does: now, so a large file is on its way while the sentence is still being typed.
   */
  async function handleFiles(files: FileList | File[] | null, inThread = false) {
    const going = inThread ? setThreadUploading : setUploading;
    if (files === null || files.length === 0) return;
    const picked = Array.from(files);
    const keys = new Map(picked.map((file, at) => [file, `${Date.now()}-${at}-${file.name}`]));
    going(picked.map((file) => ({ key: keys.get(file) ?? file.name, name: file.name, size: file.size, sent: 0 })));
    setError(null);
    try {
      const held = await uploadGroupChatAttachments(groupId, picked, (file, sent) => {
        const key = keys.get(file);
        going((held) => held.map((one) => (one.key === key ? { ...one, sent } : one)));
      });
      (inThread ? setThreadAttached : setAttached)((now) => [...now, ...held]);
      (inThread ? threadInput : composer).current?.focus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Those files could not be uploaded.'));
    } finally {
      going([]);
      // Cleared so the same file can be picked twice in a row.
      const picker = (inThread ? threadFilesRef : filesRef).current;
      if (picker !== null) picker.value = '';
    }
  }

  /** Takes a file off the message being written, and back from the channel's store: it was never said. */
  function unattach(file: Attachment) {
    setAttached((now) => now.filter((one) => one.id !== file.id));
    setThreadAttached((now) => now.filter((one) => one.id !== file.id));
    void discardGroupChatAttachment(groupId, file.id).catch(() => undefined);
  }

  async function saveEdit() {
    if (editing === null || editing.saving) return;
    const target = editing;
    setEditing({ ...target, saving: true });
    setError(null);
    try {
      const updated = await editGroupChatMessage(groupId, target.index, target.text);
      setMessages((held) => applyEditedMessage(held, updated));
      setReplyingTo((held) => (held?.index === updated.index ? { ...updated, replyCount: held.replyCount } : held));
      setEditing((held) => (held?.id === target.id ? null : held));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save that edit.'));
      setEditing((held) => (held?.id === target.id ? { ...held, saving: false } : held));
    }
  }

  async function send() {
    const typed = draft.trim();
    const text = codeBoxes.compose(draft).trim();
    if ((text === '' && attached.length === 0) || sending) return;
    setSending(true);
    setError(null);
    try {
      // A command is carried out, not said: nobody in the channel is told, and the answer is the sender's.
      if (attached.length === 0 && (await runCommand(text))) {
        codeBoxes.clear();
        return;
      }
      /*
       * A word after a slash that is no command is said to be none, as a one-to-one chat says it, rather than
       * sent to everybody as a typo. A path - a second slash in the first word - is a message, and so is a
       * skill command where this workspace's marker is the slash.
       */
      const slashed = attached.length > 0 ? null : /^\/([A-Za-z][\w-]*)(\s|$)/.exec(text);
      if (slashed !== null && commands.length > 0 && !(marker === '/' && reachable.some((one) => one.key.toLowerCase() === slashed[1].toLowerCase()))) {
        setDraft('');
        codeBoxes.clear();
        setAnswers((held) => [
          ...held,
          { id: ++noteId.current, said: text, answer: tf('There is no /{name}. Try: {commands}', { name: slashed[1], commands: commands.map((one) => `/${one.name}`).join(', ') }) },
        ]);
        pinToEnd.current();
        return;
      }
      const answered = replyingTo;
      const going = attached;
      const said = await sendGroupChatMessage(groupId, text, answered?.index ?? null, going.map((one) => one.id));
      // Whatever was typed while it went is the next message, not something to throw away.
      setDraft((now) => (now.trim() === typed ? '' : now));
      codeBoxes.clear();
      setAttached((now) => now.filter((one) => !going.some((sent) => sent.id === one.id)));
      setReplyingTo((now) => (now === answered ? null : now));
      setMessages((held) => (held === null || held.some((one) => one.index === said.index) ? held : [...held, said].sort((a, b) => a.index - b.index)));
      // What one says oneself is followed to the end, from wherever one was reading.
      pinToEnd.current();
      onChangedRef.current();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not send that.'));
    } finally {
      setSending(false);
    }
  }

  const sendThreadReply = useCallback(
    async (text: string, typed: string, sentParts: CodePart[], going: Attachment[], targetThread: number) => {
      if (threadSendingRef.current) return;
      const targetGroupId = groupId;
      const answered = threadReplyingToRef.current;
      threadSendingRef.current = true;
      setThreadSending(true);
      setError(null);
      try {
        const sentIds = going.map((one) => one.id);
        const said = await sendGroupChatMessage(targetGroupId, text, answered?.index ?? null, sentIds, targetThread);
        const cached = threadDraftCache.current;
        if (cached.groupId === targetGroupId) {
          const nextDraft = cached.draft.trim() === typed ? '' : cached.draft;
          const nextParts = cached.parts === sentParts ? [] : cached.parts;
          if (nextDraft !== cached.draft || nextParts !== cached.parts) {
            threadDraftCache.current = { groupId: targetGroupId, draft: nextDraft, parts: nextParts };
            setThreadDraftVersion((v) => v + 1);
          }
        }
        if (sentIds.length > 0) {
          setThreadAttached((now) => now.filter((one) => !sentIds.includes(one.id)));
        }
        setThreadReplyingTo((now) => (now === answered ? null : now));
        pinThreadToEnd.current();
        setMessages((held) => withMessage(held, said));
        onChangedRef.current();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('Could not send that.'));
      } finally {
        threadSendingRef.current = false;
        setThreadSending(false);
      }
    },
    [groupId],
  );

  function onKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (codeBoxes.key(event)) return;
    /*
     * One menu is open at a time - the slash commands, the skills, or @ - and while one is, the arrows,
     * Enter, Tab and Escape are its. Escape puts the slash and skill menus away until something more is
     * typed, without clearing the line; it closes @ until the next @.
     */
    if (offered.length > 0) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setCommandAt((at) => (Math.max(at, 0) + step + offered.length) % offered.length);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setCommandAt(-1);
        setCommandsShut(true);
        return;
      }
      // Typed in full, Enter is the second Enter and runs it; the first only completes it.
      const typedInFull = event.key === 'Enter' && chosen !== null && chosen.argument === null && draft.slice(1).toLowerCase() === chosen.name.toLowerCase();
      if ((event.key === 'Enter' || event.key === 'Tab') && chosen !== null && !typedInFull) {
        event.preventDefault();
        completeCommand(chosen);
        return;
      }
    }
    if (skillsOffered.length > 0) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setSkillAt((at) => (Math.max(at, 0) + step + skillsOffered.length) % skillsOffered.length);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setSkillAt(-1);
        setCommandsShut(true);
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && skillChosen !== null) {
        event.preventDefault();
        completeSkill(skillChosen);
        return;
      }
    }
    // A suggestion is taken with Tab and put away with Escape, as the menus complete and close.
    if (ghost !== null && event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      const taken = draft + ghost;
      setDraft(taken);
      caretAfter.current = taken.length;
      setCaret(taken.length);
      setSuggestion(null);
      return;
    }
    if (ghost !== null && event.key === 'Escape') {
      event.preventDefault();
      setSuggestion(null);
      return;
    }
    if (mentionsOpen && suggest !== null) {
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
    // With nothing else to put away, Escape puts the reply away: the message goes as itself.
    if (event.key === 'Escape' && replyingTo !== null) {
      event.preventDefault();
      setReplyingTo(null);
      return;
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

  const [newestFirst, setNewestFirst] = useState(() => readNewestFirst(me));
  const turnWorkOrder = () => {
    keepNewestFirst(me, !newestFirst);
    setNewestFirst(!newestFirst);
  };
  const watched = working.find((one) => one.agentId === watching) ?? null;
  const { log: workLog } = useFollowingLog(ready && watched !== null ? watched.agentId : null, newestFirst ? 'top' : 'bottom');
  // Each line keeps the number it has in the turn, whichever way they are drawn: a line is not made anew when one arrives above it.
  const watchedLines = watched === null ? [] : workLines(watched.frames).map((line, at) => ({ line, at }));
  if (newestFirst) watchedLines.reverse();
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
  // The channel's own messages: a reply in a thread is drawn in its panel, and receipts and notices are placed among these.
  const channelMessages = messages.filter((one) => one.parentIndex === null);
  const undrawn = channelMessages.filter((one) => one.index < drawnFrom).length;
  const seen = seenAt(reads, channelMessages, me);
  // Under the replies of the open thread and not under the message it is about, which has the channel's.
  const seenInThread = threadReceipts && thread !== null
    ? seenAt(threadSeen.filter((one) => one.parentIndex === thread), messages.filter((one) => one.parentIndex === thread), me)
    : null;
  /*
   * What the viewer steps through: the pictures of what is being written when one of those is open, and
   * otherwise the pictures of the whole channel - arrowing out of one row into the other would be a surprise.
   */
  const composerPictures = attached.filter((file) => isShowable(file.contentType));
  const channelPictures = messages.flatMap((message) => message.attachments ?? []).filter((file) => isShowable(file.contentType));
  const threadPictures = threadAttached.filter((file) => isShowable(file.contentType));
  const viewable = [composerPictures, threadPictures].find((row) => row.some((file) => file.id === previewId)) ?? channelPictures;

  return (
    <MemberFaces.Provider value={faces}>
    {/* The same two boxes a direct message is drawn in, so the bar, the column and the composer land where they do there. */}
    <div className={`${chat.chatRow} ${styles.threadRow}`}>
    <div
      className={`${chat.chat} ${styles.page}`}
      data-testid="group-chat"
      /* Files dropped anywhere on the channel are attached, as on a one-to-one chat: otherwise the browser opens them in place of the page. */
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = attachmentsAllowed ? 'copy' : 'none';
        if (attachmentsAllowed) setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDropping(false);
        if (attachmentsAllowed) void handleFiles(Array.from(event.dataTransfer.files));
      }}
    >
      {dropping && (
        <div className={chat.dropZone} data-testid="group-chat-drop-zone" aria-hidden="true">
          {t('Drop to attach')}
        </div>
      )}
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
              one.kind === 'AGENT' && one.agentId !== null ? (
                <AgentAvatar key={`${one.kind}:${one.id}`} className={styles.faceAgent} title={one.name} {...(faces.get(one.agentId) ?? {})} />
              ) : (
                <span key={`${one.kind}:${one.id}`} className={one.kind === 'AGENT' ? styles.faceAgent : styles.face} title={one.name}>
                  {initialsOf(one.name)}
                </span>
              )
            ))}
            {members.length > 5 && <span className={styles.faceMore}>+{members.length - 5}</span>}
          </span>
          <button
            type="button"
            className={searchOpen ? styles.membersButtonOpen : styles.membersButton}
            onClick={() => {
              const next = !searchOpen;
              setSearchOpen(next);
              if (next) {
                setMembersOpen(false);
                window.setTimeout(() => searchInputRef.current?.focus(), 0);
              }
            }}
            aria-expanded={searchOpen}
            title={t('Search in channel (Ctrl+F)')}
            data-testid="group-chat-search-toggle"
          >
            <img src={searchIcon} alt="" width={14} height={14} />
            {t('Search')}
          </button>
          <button
            type="button"
            className={membersOpen ? styles.membersButtonOpen : styles.membersButton}
            onClick={() => {
              const next = !membersOpen;
              setMembersOpen(next);
              if (next) setSearchOpen(false);
            }}
            aria-expanded={membersOpen}
            data-testid="group-chat-members-toggle"
          >
            <img src={usersIcon} alt="" width={14} height={14} />
            {t('Members')}
          </button>
        </div>
      </header>

      {searchOpen && (
        <div className={styles.searchPanel} data-testid="group-chat-search-panel">
          <div className={styles.searchRow}>
            <input
              ref={searchInputRef}
              type="search"
              className={styles.searchInput}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setSearchOpen(false);
              }}
              placeholder={t('Search messages or author...')}
              data-testid="group-chat-search-input"
            />
            <button
              type="button"
              className={styles.membersButton}
              onClick={() => { setSearchOpen(false); setSearchQuery(''); setSearchResults(null); }}
              data-testid="group-chat-search-close"
            >
              {t('Close')}
            </button>
          </div>
          {searching && <p className={styles.searchMeta}>{t('Searching...')}</p>}
          {!searching && searchResults !== null && searchResults.length === 0 && (
            <p className={styles.searchMeta} data-testid="group-chat-search-empty">{t('No matching messages.')}</p>
          )}
          {!searching && searchResults !== null && searchResults.length > 0 && (
            <ul className={styles.searchResults} data-testid="group-chat-search-results">
              {searchResults.map((hit) => (
                <li key={hit.index}>
                  <button
                    type="button"
                    className={styles.searchHit}
                    data-testid="group-chat-search-hit"
                    onClick={() => jumpTo(hit.index)}
                  >
                    <span className={styles.searchHitHead}>
                      <strong>{hit.authorName}</strong>
                      <span className={styles.searchHitMeta}>
                        {hit.parentIndex !== null ? t('Thread reply') : `#${hit.index}`}
                        {hit.at ? ` · ${moment(hit.at)}` : ''}
                      </span>
                    </span>
                    <span className={styles.searchHitText}>{hit.content}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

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

      {/* A reaction, a chip or a button pressed in the conversation leaves the caret in the message box. */}
      <div ref={log} className={chat.log} data-testid="group-chat-messages" onMouseDown={keepComposerFocus} onScroll={drawOlder}>
        {/* A channel opens on the line saying who started it; one older than notices says it has nothing yet. */}
        {messages.length === 0 && !group.direct && happened.length === 0 && (
          <p className={styles.empty}>{t('Nothing has been said yet. Name an agent with @ to have it answer.')}</p>
        )}
        {messages.length === 0 && group.direct && (
          <p className={styles.empty}>{tf('Nothing has been said yet. Whatever you write here only {name} reads.', { name: group.title })}</p>
        )}
        {/* A reply is drawn in its thread's panel, not among the channel's own messages. */}
        {channelMessages.slice(undrawn).map((message, drawnAt) => {
          const at = undrawn + drawnAt;
          // A notice placed at a reply's place is drawn before the next message of the channel, not lost with the reply.
          const previous = at === 0 ? -1 : channelMessages[at - 1].index;
          const before = happened.filter((one) => one.index > previous && one.index <= message.index);
          const mine = message.username === me;
          const forMe = !mine && (names(message.content, me) || reachedMe(message, me));
          const reachedLine = reachedSentence(message);
          const when = message.at === null ? null : formatAt(new Date(message.at), { hour: '2-digit', minute: '2-digit' });
          // Threads are a channel's: a direct conversation is one line of talk and draws no way into one. One's own message has it too.
          // Only where there is no thread yet: one that has replies is opened from its "N replies" link (alice #873).
          const threadButton = group.direct || message.replyCount > 0 ? null : (
            <button
              type="button"
              className={thread === message.index ? styles.reactButtonOpen : styles.reactButton}
              aria-label={t('Reply in thread')}
              title={t('Reply in thread')}
              data-testid="group-chat-thread-reply"
              onClick={() => openThread(message.index)}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
                <path d="M5 6h6M5 8.2h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              </svg>
            </button>
          );
          // Quote it in a reply: on anybody's message, one's own included (alice, rc.18: "replying to own message is no longer possible").
          const replyButton = (
            <button
              type="button"
              className={styles.reactButton}
              aria-label={t('Reply')}
              title={`${t('Reply')} (R)`}
              data-testid="group-chat-reply"
              onClick={() => startReply(message)}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M6.5 3.2 2.2 7.2l4.3 4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M2.5 7.2h6.2c2.6 0 4.8 1.9 4.8 4.6v1" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
            </button>
          );
          // The reaction menu, under the text at its right edge - on other people's messages only: nobody reacts to their own (alice, #60).
          const reactAnchor = (
          <div className={mine ? styles.reactAnchorMine : styles.reactAnchor} data-reaction-picker="" data-more-menu="">
            {replyButton}
            {threadButton}
            <button
              type="button"
              className={picking?.index === message.index ? styles.reactButtonOpen : styles.reactButton}
              aria-label={t('Add a reaction')}
              title={t('Add a reaction')}
              aria-expanded={picking?.index === message.index}
              data-testid="group-chat-react"
              onClick={() => {
                setMoreOn(null);
                setPicking(picking?.index === message.index ? null : { index: message.index, more: false });
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <circle cx="7" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
                <path d="M4.9 9.9c.5.8 1.2 1.2 2.1 1.2s1.6-.4 2.1-1.2" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                <circle cx="5.2" cy="7" r=".8" fill="currentColor" />
                <circle cx="8.8" cy="7" r=".8" fill="currentColor" />
                <path d="M13 1.5v4M11 3.5h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
            </button>
            {picking?.index === message.index && (
              <ReactionPicker
                more={picking.more}
                onMore={() => setPicking({ index: message.index, more: true })}
                onPick={(emoji) => {
                  const held = message.reactions.some((one) => one.emoji === emoji && one.kind === 'PERSON' && one.username === me);
                  void react(message.index, emoji, !held);
                }}
              />
            )}
            <button
              type="button"
              className={moreOn === message.index ? styles.reactButtonOpen : styles.reactButton}
              aria-label={t('More')}
              title={t('More')}
              aria-expanded={moreOn === message.index}
              aria-haspopup="menu"
              data-testid="group-chat-more"
              onClick={() => {
                setPicking(null);
                setMoreOn(moreOn === message.index ? null : message.index);
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <circle cx="3.5" cy="8" r="1.2" fill="currentColor" />
                <circle cx="8" cy="8" r="1.2" fill="currentColor" />
                <circle cx="12.5" cy="8" r="1.2" fill="currentColor" />
              </svg>
            </button>
            {moreOn === message.index && (
              <div className={styles.moreMenu} role="menu" data-testid="group-chat-more-menu">
                <button type="button" role="menuitem" className={styles.menuItem} data-testid="group-chat-more-reply" onClick={() => startReply(message)}>
                  {t('Reply')}
                </button>
                {!group.direct && (
                  <button type="button" role="menuitem" className={styles.menuItem} data-testid="group-chat-more-thread" onClick={() => openThread(message.index)}>
                    {t('Reply in thread')}
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className={styles.menuItem}
                  data-testid="group-chat-more-copy"
                  onClick={() => {
                    setMoreOn(null);
                    void navigator.clipboard?.writeText(message.content).catch(() => undefined);
                  }}
                >
                  {t('Copy')}
                </button>
                {group.mayModerate && (
                  <button
                    type="button"
                    role="menuitem"
                    className={`${styles.menuItem} ${styles.menuItemDanger}`}
                    data-testid="group-chat-more-delete"
                    onClick={() => {
                      setMoreOn(null);
                      setDeletingMessage(message.index);
                    }}
                  >
                    {t('Delete')}
                  </button>
                )}
              </div>
            )}
          </div>
          );
          const editButton = mine && !message.deleted ? (
            <button
              type="button"
              className={styles.reactButton}
              aria-label={t('Edit message')}
              title={t('Edit')}
              data-testid="group-chat-edit"
              onClick={() => {
                setMoreOn(null);
                setPicking(null);
                setEditing({ id: ++editSessionRef.current, index: message.index, text: message.content, saving: false });
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M11.3 2.7a1.5 1.5 0 0 1 2.1 2.1L5.6 12.6 2.5 13.5l.9-3.1z" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
              </svg>
            </button>
          ) : null;
          const deleteButton = mine && !message.deleted ? (
            <button
              type="button"
              className={styles.reactButton}
              aria-label={t('Delete message')}
              title={t('Delete')}
              data-testid="group-chat-delete"
              onClick={() => {
                setMoreOn(null);
                setPicking(null);
                setDeletingMessage(message.index);
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M3 4.5h10M6 4.5V3.2c0-.4.3-.7.7-.7h2.6c.4 0 .7.3.7.7v1.3M5 4.5l.5 8.2c0 .4.4.8.8.8h3.4c.4 0 .8-.4.8-.8L11 4.5" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          ) : null;
          const inlineEditor = editing?.index === message.index ? (
            <div className={styles.editBox} data-testid="group-chat-edit-box" onMouseDown={(event) => event.stopPropagation()}>
              <textarea
                className={styles.editInput}
                data-testid="group-chat-edit-input"
                aria-label={t('Edit message')}
                value={editing.text}
                autoFocus
                disabled={editing.saving}
                onChange={(event) => setEditing((held) => (held === null ? null : { ...held, text: event.target.value }))}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    setEditing(null);
                  } else if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void saveEdit();
                  }
                }}
              />
              <div className={styles.editActions}>
                <button
                  type="button"
                  className={styles.editCancel}
                  data-testid="group-chat-edit-cancel"
                  disabled={editing.saving}
                  onClick={() => setEditing(null)}
                >
                  {t('Cancel')}
                </button>
                <button
                  type="button"
                  className={styles.editSave}
                  data-testid="group-chat-edit-save"
                  disabled={editing.saving || (editing.text.trim() === '' && (message.attachments?.length ?? 0) === 0)}
                  onClick={() => void saveEdit()}
                >
                  {editing.saving ? t('Saving…') : t('Save')}
                </button>
              </div>
            </div>
          ) : null;
          return (
            <FragmentWithFailures key={message.index} failures={failures.filter((one) => one.after === message.index)} before={before}>
            {/* Drawn as a one-to-one chat draws its lines: your own as a bubble on the right, everybody else's - people and agents - on the left under their name. */}
            <div
              className={`${mine ? chat.userRow : chat.assistantRow} ${styles.reactable} ${forMe ? styles.forMe : ''} ${flashing === message.index ? styles.flash : ''}`}
              data-testid="group-chat-message"
              data-flash={flashing === message.index ? 'true' : undefined}
              /* Focused with Tab, R answers it: the keyboard's way to the Reply button. */
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
                if (event.key !== 'r' && event.key !== 'R') return;
                event.preventDefault();
                startReply(message);
              }}
              data-author={message.username ?? `agent:${message.agentId ?? ''}`}
              data-index={message.index}
              data-for-me={forMe ? 'true' : undefined}
            >
              {mine ? (
                <div className={`${chat.userBody} ${styles.ownBody}`}>
                  {when !== null && (
                    <div className={styles.ownMetaRow}>
                      <span className={chat.sentAt}>{when}</span>
                      {message.editedAt != null && !message.deleted && (
                        <span className={styles.editedTag} data-testid="group-chat-edited">({t('edited')})</span>
                      )}
                    </div>
                  )}
                  <div className={chat.userLine}>
                    <span className={chat.userAvatar} aria-hidden="true">{initialsOf(message.authorName)}</span>
                    {/* What was said above what came with it, as everybody else is shown it: side by side, a caption was squeezed to a few words a line on a phone. */}
                    <div className={styles.ownStack} data-testid="group-chat-own-stack">
                    {message.deleted ? (
                      <div className={styles.deletedMessage} data-testid="group-chat-deleted">{t('This message was deleted')}</div>
                    ) : inlineEditor !== null ? (
                      inlineEditor
                    ) : (
                      <>
                        {/* No bubble for a picture sent alone: an empty one was drawn beside it (#65). */}
                        {(message.content !== '' || message.quote != null) && (
                          <div className={chat.userBubble} data-testid="group-chat-text">
                            {message.quote != null && <QuoteCard quote={message.quote} me={me} onOpen={jumpTo} inBubble />}
                            {/* The same Markdown everybody else reads it in: drawn as typed, a fenced block showed its backticks to its author alone. */}
                            {message.content !== '' && (
                              <div className={styles.ownMarkdown} data-testid={message.quote != null ? 'group-chat-words' : undefined}>
                                <Markdown mentions={marks}>{message.content}</Markdown>
                              </div>
                            )}
                          </div>
                        )}
                        <MessageFiles files={message.attachments ?? []} side="user" onOpen={setPreviewId} />
                      </>
                    )}
                    </div>
                  </div>
                  {/*
                    Reply in thread below one's own message, at its right edge (alice #873): inside the message and
                    drawn over the gap under it, so it adds no row of its own to the log (alice, rc.18: padding).
                  */}
                  {!message.deleted && inlineEditor === null && (
                    <div
                      className={`${styles.ownThreadBelow} ${message.replyCount > 0 ? styles.ownThreadBelowWithReplies : ''}`}
                      data-thread-for={message.index}
                    >
                      {editButton}
                      {deleteButton}
                      {replyButton}
                      {threadButton}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {message.agentId !== null ? (
                    <AgentAvatar className={chat.assistantAvatar} {...(faces.get(message.agentId) ?? {})} />
                  ) : (
                    <span className={chat.assistantAvatar} aria-hidden="true">
                      <span className={styles.personInitials}>{initialsOf(message.authorName)}</span>
                    </span>
                  )}
                  <div className={`${chat.assistantBody} ${styles.bodyFit}`}>
                    <span className={chat.assistantName}>
                      {message.authorName}
                      {when !== null && <span className={`${chat.sentAt} ${styles.inlineTime}`}>{when}</span>}
                      {message.editedAt != null && !message.deleted && (
                        <span className={styles.editedTag} data-testid="group-chat-edited">({t('edited')})</span>
                      )}
                    </span>
                    {message.deleted ? (
                      <div className={styles.deletedMessage} data-testid="group-chat-deleted">{t('This message was deleted')}</div>
                    ) : (
                      <>
                        {message.quote != null && <QuoteCard quote={message.quote} me={me} onOpen={jumpTo} />}
                        {message.content !== '' && (
                          <div className={`${chat.assistantText} ${styles.markdownText}`} data-testid="group-chat-text">
                            {/* Markdown with the members' @-names set apart, outside code: `@Helper` in backticks stays code. */}
                            <Markdown mentions={marks}>{message.content}</Markdown>
                          </div>
                        )}
                        <MessageFiles files={message.attachments ?? []} side="assistant" onOpen={setPreviewId} />
                        {reactAnchor}
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
            {reachedLine !== null && (
              <p className={mine ? styles.reachedLineMine : styles.reachedLine} data-testid="group-chat-reached" data-mention={message.groupMention ?? undefined}>
                {reachedLine}
              </p>
            )}
            <ReactionChips reactions={message.reactions} mine={mine} me={me} onToggle={(emoji, on) => void react(message.index, emoji, on)} />
            {!group.direct && message.replyCount > 0 && (
              <button
                type="button"
                className={mine ? styles.threadLinkMine : styles.threadLink}
                data-testid="group-chat-thread-link"
                data-index={message.index}
                onClick={() => openThread(message.index)}
              >
                <span className={styles.threadLinkWords}>{replyCountText(message.replyCount)}</span>
                {(newReplies.get(message.index) ?? 0) > 0 && (
                  <span className={styles.newReplies} data-testid="group-chat-thread-new" aria-label={newRepliesText(newReplies.get(message.index) ?? 0)}>
                    {newReplies.get(message.index)}
                  </span>
                )}
              </button>
            )}
            <SeenBy reads={seen.get(message.index) ?? []} mine={mine} me={me} />
            </FragmentWithFailures>
          );
        })}
        {/* What happened after the last thing said - or everything that happened, in a channel nothing has been said in. */}
        {happened
          .filter((one) => one.index > (channelMessages[channelMessages.length - 1]?.index ?? -1))
          .map((one) => (
            <NoticeLine key={`notice:${one.id}`} notice={one} />
          ))}
        {messages.length === 0 && !group.direct && happened.length > 0 && <p className={styles.hint}>{t('Name an agent with @ to have it answer.')}</p>}
        {failures
          .filter((one) => one.after === null || !channelMessages.some((message) => message.index === one.after))
          .map((one) => (
            <FailureRow key={one.id} failure={one} />
          ))}
        {/* A command's answer, for the person who ran it alone: nobody else in the channel sees it. */}
        {answers.map((one) => (
          <section key={`answer:${one.id}`} className={styles.commandAnswer} data-testid="group-chat-command-answer">
            <header className={styles.commandAnswerHead}>
              <span>{t('Only you can see this')}</span>
              <code className={styles.commandAnswerSaid}>{one.said}</code>
              <button type="button" className={styles.linkButton} onClick={() => setAnswers((held) => held.filter((other) => other.id !== one.id))}>
                {t('Dismiss')}
              </button>
            </header>
            <div className={styles.markdownText}>
              <Markdown>{one.answer}</Markdown>
            </div>
          </section>
        ))}
        {held.map((one) => (
          <p key={`held-${one.agentId}`} className={styles.note} data-testid="group-chat-held" data-agent={one.agentId}>
            {heldText(one)}
          </p>
        ))}
        {notes.map((one) => (
          <p key={one.id} className={styles.note} data-testid="group-chat-note">{one.text}</p>
        ))}
      </div>

      {watched !== null && (
        <section className={styles.workPanel} data-testid="group-chat-work" aria-label={tf('What {name} is doing', { name: watched.name })}>
          <header className={styles.workHeader}>
            <span>{tf('What {name} is doing', { name: watched.name })}</span>
            <span className={styles.workActions}>
              <button
                type="button"
                className={styles.linkButton}
                onClick={turnWorkOrder}
                title={newestFirst ? t('Newest first - press for oldest first') : t('Oldest first - press for newest first')}
                data-testid="group-chat-work-order"
              >
                {newestFirst ? t('Newest first') : t('Oldest first')}
              </button>
              <button type="button" className={styles.linkButton} onClick={() => setWatching(null)}>{t('Close')}</button>
            </span>
          </header>
          <div ref={workLog} className={styles.workBody}>
            {watchedLines.length === 0 && <p className={styles.empty}>{t('Reading the conversation…')}</p>}
            {watchedLines.map(({ line, at }) =>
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

      {(working.length > 0 || reading !== null || queued.length > 0) && (
        <div className={styles.workingBar} data-testid="group-chat-working">
          {/* Deciding whether a message is for it, before it writes or passes. */}
          {reading !== null && !working.some((one) => one.agentId === reading.agentId) && (
            <span className={styles.readingAgent} data-testid="group-chat-reading-agent" data-agent-id={reading.agentId}>
              <span className={styles.dots} aria-hidden="true"><span /><span /><span /></span>
              {tf('{name} is reading…', { name: reading.name })}
            </span>
          )}
          {working.map((one) => (
            <span key={one.agentId} className={styles.workingItem}>
            <button
              type="button"
              className={styles.workingButton}
              onClick={() => setWatching(watching === one.agentId ? null : one.agentId)}
              onContextMenu={(event) => openMenu(event, one.agentId)}
              title={t('Click to see what it is doing; right-click for more')}
              data-testid="group-chat-working-agent"
              data-agent-id={one.agentId}
            >
              <span className={styles.dots} aria-hidden="true"><span /><span /><span /></span>
              <span className={styles.workingName}>{tf('{name} is working…', { name: one.name })}</span>
            </button>
            {/* Stop in plain sight: behind a right-click nobody found it (#61). It stops this channel's reply, not the agent's tasks. */}
            <button
              type="button"
              className={styles.workingStop}
              onClick={() => void stop(one.agentId)}
              title={tf("Stop {name}'s reply in this channel (its tasks go on)", { name: one.name })}
              aria-label={tf('Stop {name}', { name: one.name })}
              data-testid="group-chat-working-stop"
              data-agent-id={one.agentId}
            >
              <span className={styles.stopSquare} aria-hidden="true" />
              {t('Stop')}
            </button>
            </span>
          ))}
          {/* Named or woken with others, behind whoever is working: they answer one at a time. */}
          {queued
            .filter((one) => !working.some((other) => other.agentId === one.agentId))
            .map((one) => (
              <span key={`queued:${one.agentId}`} className={styles.waitingAgent} data-testid="group-chat-waiting-agent" data-agent-id={one.agentId}>
                {tf('{name} is waiting to answer', { name: one.name })}
              </span>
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
        {/* What the next message answers: its author, time and first lines, with a cross to leave it unquoted. */}
        {replyingTo !== null && (
          <div className={styles.replyingTo} role="group" aria-label={tf('Replying to {name}', { name: replyingTo.authorName })} data-testid="group-chat-replying">
            <QuoteCard
              quote={{
                index: replyingTo.index,
                username: replyingTo.username,
                agentId: replyingTo.agentId,
                authorName: replyingTo.authorName,
                text: replyingTo.content,
                at: replyingTo.at,
                deleted: false,
              }}
              me={me}
              onCancel={() => {
                setReplyingTo(null);
                composer.current?.focus();
              }}
            />
          </div>
        )}
        {/* What is going with the message, above the box it is going from: each removable before it is sent. */}
        <PendingFiles name="group-chat" attached={attached} uploading={uploading} onOpen={setPreviewId} onRemove={unattach} />
        <div
          className={`${chat.composerBox} ${styles.composerHeight}`}
          data-composer-box=""
          onMouseDown={(event) => {
            if (event.target !== event.currentTarget) return;
            event.preventDefault();
            composer.current?.focus();
          }}
        >
        <CodeBoxes boxes={codeBoxes} />
        {/* One button and one menu, as the one-to-one composer has: a file is picked here, pasted or dropped. */}
        {attachmentsAllowed && (
          <div className={chat.addWrapper} data-add-menu="">
            <button
              type="button"
              className={chat.addButton}
              onClick={() => setAddOpen((open) => !open)}
              disabled={uploading.length > 0}
              aria-haspopup="menu"
              aria-expanded={addOpen}
              aria-label={t('Add to this message')}
              title={uploading.length > 0 ? t('Uploading…') : t('Add to this message')}
              data-testid="group-chat-add"
            >
              +
            </button>
            {addOpen && (
              <div className={chat.addMenu} role="menu" data-testid="group-chat-add-menu">
                <button
                  type="button"
                  className={chat.addMenuItem}
                  role="menuitem"
                  data-testid="group-chat-upload-files"
                  onClick={() => {
                    setAddOpen(false);
                    filesRef.current?.click();
                  }}
                >
                  {t('Upload files')}
                </button>
              </div>
            )}
            <input
              ref={filesRef}
              className={chat.hiddenAnchor}
              type="file"
              multiple
              data-testid="group-chat-file-input"
              onChange={(event) => void handleFiles(event.target.files)}
              aria-hidden="true"
              tabIndex={-1}
            />
          </div>
        )}
        {/* The server's commands, at the start of the box: drawn as the one-to-one chat draws them. */}
        {offered.length > 0 && (
          <div className={chat.commandMenu} role="listbox" aria-label={t('Commands')} data-testid="group-chat-commands">
            {offered.map((one, at) => (
              <button
                key={one.name}
                type="button"
                role="option"
                aria-selected={one.name === chosen?.name}
                className={one.name === chosen?.name ? chat.commandOn : chat.command}
                data-testid="group-chat-command"
                onMouseEnter={() => setCommandAt(at)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  completeCommand(one);
                  composer.current?.focus();
                }}
              >
                <span className={chat.commandName}>/{one.name}</span>
                <span className={chat.commandSummary}>{one.summary}</span>
                {one.argument !== null && <span className={chat.commandArgument}>{one.argument}</span>}
                {one.warning !== null && <span className={chat.commandWarning}>{one.warning}</span>}
              </button>
            ))}
          </div>
        )}
        {/* The skills a word starting with the marker can name: those the channel's agents reach. */}
        {skillsOffered.length > 0 && (
          <div className={chat.commandMenu} role="listbox" aria-label={t('Skills')} data-testid="group-chat-skills">
            {skillsOffered.map((one, at) => (
              <button
                key={one.key}
                type="button"
                role="option"
                aria-selected={one.key === skillChosen?.key}
                className={one.key === skillChosen?.key ? chat.commandOn : chat.command}
                data-testid="group-chat-skill"
                onMouseEnter={() => setSkillAt(at)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  completeSkill(one);
                  composer.current?.focus();
                }}
              >
                <span className={chat.commandName}>
                  {marker}
                  {one.key}
                </span>
                <span className={chat.commandSummary}>{one.name}</span>
                {one.description !== null && <span className={chat.commandDetail}>{one.description}</span>}
              </button>
            ))}
          </div>
        )}
        {overlaid && (
          <div ref={ghostRef} className={chat.composerGhost} aria-hidden="true" data-testid={ghost !== null ? 'group-chat-ghost' : 'group-chat-marks'}>
            <span className={chat.composerGhostTyped}>
              {/* The typed words, invisible so the box's own are what is read; a mention gets the tint a command gets in a chat. */}
              {draftPieces.map((piece, index) =>
                piece.mention === null ? (
                  <Fragment key={index}>{piece.text}</Fragment>
                ) : (
                  <span key={index} className={chat.composerCommand} data-composer-mention="">
                    {piece.text}
                  </span>
                ),
              )}
            </span>
            {ghost !== null && <span className={chat.composerGhostWords} data-testid="group-chat-suggestion">{ghost}</span>}
          </div>
        )}
        {mentionsOpen && suggest !== null && (
          <ul className={styles.suggestions} role="listbox" data-testid="group-chat-mentions">
            {options.map((one, at) => {
              if (one.kind === 'group') {
                const word = GROUP_WORDS[one.reach.mention];
                return (
                  <li key={offerKey(one)} role="option" aria-selected={at === suggest.at}>
                    <button
                      type="button"
                      className={at === suggest.at ? styles.suggestionCurrent : styles.suggestion}
                      data-testid="group-chat-mention"
                      data-group={word}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        choose(one);
                      }}
                    >
                      <span className={styles.suggestionName}>@{word}</span>
                      <span className={styles.suggestionHint} data-testid="group-chat-mention-hint">
                        {groupHint(one.reach, group.groupMentionsAskAgents === true)}
                      </span>
                    </button>
                  </li>
                );
              }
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
          placeholder={codeBoxes.hint(group.direct ? tf('Write to {name}', { name: group.title }) : t('Write to the channel - @ names somebody'))}
          aria-label={t('Message')}
          data-testid="group-chat-input"
          onChange={(event) => {
            if (codeBoxes.typed(event)) return;
            setDraft(event.target.value);
            setCaret(event.target.selectionStart ?? event.target.value.length);
            setSkillAt(-1);
            // Typing is somebody starting again, so a menu put away for the last word does not stay away for this one.
            setCommandsShut(false);
            readSuggest(event.target.value, event.target.selectionStart ?? event.target.value.length);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? draft.length)}
          onKeyDown={onKeyDown}
          /*
            A pasted picture is attached the way an uploaded one is. Text is left to the box: only a paste that
            carries files and no text is taken over, so copying a cell from a spreadsheet - which carries both -
            still pastes the words.
          */
          onPaste={(event) => {
            if (codeBoxes.pasted(event)) return;
            if (!attachmentsAllowed) return;
            const pasted = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'));
            if (pasted.length === 0 || event.clipboardData.getData('text/plain') !== '') return;
            event.preventDefault();
            void handleFiles(pasted);
          }}
          onBlur={() => window.setTimeout(() => setSuggest(null), 150)}
        />
        {/* Dictation, as in a one-to-one chat: into the box, and Send is still pressed (#92). */}
        {hears && (
          <Dictation
            key={groupId}
            workspaceId={group.workspaceId}
            value={draft}
            onChange={setDraft}
            inputRef={composer}
            // Without the scroll to the caret: somebody who has scrolled up to read is left where they are (#146).
            onDone={() => composer.current?.focus({ preventScroll: true })}
            onError={setError}
            testId="group-chat-dictate"
          />
        )}
        <button
          type="submit"
          className={chat.sendButton}
          disabled={sending || uploading.length > 0 || (draft.trim() === '' && !codeBoxes.filled && attached.length === 0)}
          data-testid="group-chat-send"
        >{t('Send')}</button>
        </div>
      </form>

      <AttachmentViewer
        images={viewable}
        openId={previewId}
        onClose={() => setPreviewId(null)}
        onOpen={setPreviewId}
      />
      <ConfirmDialog
        subject={inviting === null ? null : inviting.offer.name}
        kind="inviteToGroupChat"
        onClose={() => {
          if (caretAfter.current === null) {
            caretAfter.current = composer.current?.selectionStart ?? draft.length;
            setTick((t) => t + 1);
          }
          setInviting(null);
        }}
        onConfirm={async () => {
          if (inviting === null) return;
          await invite(inviting.offer, inviting.start, inviting.query);
          setInviting(null);
        }}
      />
      <ConfirmDialog
        subject={deletingMessage === null ? null : `#${deletingMessage}`}
        kind="deleteGroupChatMessage"
        onClose={() => setDeletingMessage(null)}
        onConfirm={async () => {
          if (deletingMessage === null) return;
          const idx = deletingMessage;
          const removed = await deleteGroupChatMessage(groupId, idx);
          setMessages((held) => applyDeletedMessage(held, removed));
          setReplyingTo((held) => (held?.index === idx ? null : held));
          setEditing((held) => (held?.index === idx ? null : held));
          setDeletingMessage(null);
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
    {thread !== null && !group.direct && (
      <aside
        className={styles.threadPanel}
        data-testid="group-chat-thread"
        aria-label={t('Thread')}
        // Dropped on the thread, a file goes with the reply, not with the channel's message.
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = attachmentsAllowed ? 'copy' : 'none';
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          if (attachmentsAllowed) void handleFiles(Array.from(event.dataTransfer.files), true);
        }}
      >
        <header className={styles.threadHeader}>
          <h3 className={styles.threadTitle}>{t('Thread')}</h3>
          <span className={styles.threadWhere}>{group.title}</span>
          <button type="button" className={styles.threadClose} aria-label={t('Close thread')} title={t('Close thread')} data-testid="group-chat-thread-close" onClick={() => setThread(null)}>&times;</button>
        </header>
        <div ref={threadLog} className={styles.threadLog} data-testid="group-chat-thread-messages">
          {messages.filter((one) => one.index === thread || one.parentIndex === thread).map((one) => {
            const forMe = one.username !== me && (names(one.content, me) || reachedMe(one, me));
            return (
              <div
                key={one.index}
                className={`${styles.threadMessage} ${one.index === thread ? styles.threadRoot : ''} ${forMe ? styles.forMe : ''} ${flashing === one.index ? styles.flash : ''}`}
                data-testid="group-chat-thread-message"
                data-flash={flashing === one.index ? 'true' : undefined}
                data-index={one.index}
                data-root={one.index === thread ? 'true' : undefined}
              >
                <div className={styles.threadByline}>
                  {one.agentId !== null ? (
                    <AgentAvatar className={styles.threadAvatar} {...(faces.get(one.agentId) ?? {})} />
                  ) : (
                    <span className={styles.threadAvatar} aria-hidden="true">{initialsOf(one.authorName)}</span>
                  )}
                  <span className={styles.threadAuthor}>{one.authorName}</span>
                  {one.at !== null && <span className={styles.threadTime}>{formatAt(new Date(one.at), { hour: '2-digit', minute: '2-digit' })}</span>}
                  {one.editedAt != null && !one.deleted && (
                    <span className={styles.editedTag} data-testid="group-chat-edited">({t('edited')})</span>
                  )}
                  {!one.deleted && editing?.index !== one.index && one.username === me && (
                    <span className={styles.threadReactAnchor}>
                      <button
                        type="button"
                        className={styles.reactButton}
                        aria-label={t('Reply')}
                        title={t('Reply')}
                        data-testid="group-chat-thread-quote"
                        onClick={() => startThreadReply(one)}
                      >
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                          <path d="M6.5 3.2 2.2 7.2l4.3 4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                          <path d="M2.5 7.2h6.2c2.6 0 4.8 1.9 4.8 4.6v1" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className={styles.reactButton}
                        aria-label={t('Edit message')}
                        title={t('Edit')}
                        data-testid="group-chat-thread-edit"
                        onClick={() => setEditing({ id: ++editSessionRef.current, index: one.index, text: one.content, saving: false })}
                      >
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                          <path d="M11.3 2.7a1.5 1.5 0 0 1 2.1 2.1L5.6 12.6 2.5 13.5l.9-3.1z" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className={styles.reactButton}
                        aria-label={t('Delete message')}
                        title={t('Delete')}
                        data-testid="group-chat-thread-delete"
                        onClick={() => setDeletingMessage(one.index)}
                      >
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                          <path d="M3 4.5h10M6 4.5V3.2c0-.4.3-.7.7-.7h2.6c.4 0 .7.3.7.7v1.3M5 4.5l.5 8.2c0 .4.4.8.8.8h3.4c.4 0 .8-.4.8-.8L11 4.5" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </button>
                    </span>
                  )}
                  {!one.deleted && editing?.index !== one.index && one.username !== me && (
                    <span className={styles.threadReactAnchor} data-reaction-picker="">
                      <button
                        type="button"
                        className={styles.reactButton}
                        aria-label={t('Reply')}
                        title={t('Reply')}
                        data-testid="group-chat-thread-quote"
                        onClick={() => startThreadReply(one)}
                      >
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                          <path d="M6.5 3.2 2.2 7.2l4.3 4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                          <path d="M2.5 7.2h6.2c2.6 0 4.8 1.9 4.8 4.6v1" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className={picking?.index === one.index ? styles.reactButtonOpen : styles.reactButton}
                        aria-label={t('Add a reaction')}
                        title={t('Add a reaction')}
                        aria-expanded={picking?.index === one.index}
                        data-testid="group-chat-thread-react"
                        onClick={() => {
                          setMoreOn(null);
                          setPicking(picking?.index === one.index ? null : { index: one.index, more: false });
                        }}
                      >
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                          <circle cx="7" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
                          <path d="M4.9 9.9c.5.8 1.2 1.2 2.1 1.2s1.6-.4 2.1-1.2" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                          <circle cx="5.2" cy="7" r=".8" fill="currentColor" />
                          <circle cx="8.8" cy="7" r=".8" fill="currentColor" />
                          <path d="M13 1.5v4M11 3.5h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                        </svg>
                      </button>
                      {group.mayModerate && (
                        <button
                          type="button"
                          className={styles.reactButton}
                          aria-label={t('Delete message')}
                          title={t('Delete')}
                          data-testid="group-chat-thread-delete"
                          onClick={() => setDeletingMessage(one.index)}
                        >
                          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                            <path d="M3 4.5h10M6 4.5V3.2c0-.4.3-.7.7-.7h2.6c.4 0 .7.3.7.7v1.3M5 4.5l.5 8.2c0 .4.4.8.8.8h3.4c.4 0 .8-.4.8-.8L11 4.5" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                      )}
                      {picking?.index === one.index && (
                        <ReactionPicker
                          more={picking.more}
                          onMore={() => setPicking({ index: one.index, more: true })}
                          onPick={(emoji) => {
                            const held = one.reactions.some((r) => r.emoji === emoji && r.kind === 'PERSON' && r.username === me);
                            void react(one.index, emoji, !held);
                          }}
                        />
                      )}
                    </span>
                  )}
                </div>
                {one.deleted ? (
                  <div className={styles.deletedMessage} data-testid="group-chat-deleted">{t('This message was deleted')}</div>
                ) : editing?.index === one.index ? (
                  <div className={styles.editBox} data-testid="group-chat-edit-box" onMouseDown={(event) => event.stopPropagation()}>
                    <textarea
                      className={styles.editInput}
                      data-testid="group-chat-edit-input"
                      aria-label={t('Edit message')}
                      value={editing.text}
                      autoFocus
                      disabled={editing.saving}
                      onChange={(event) => setEditing((held) => (held === null ? null : { ...held, text: event.target.value }))}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          event.preventDefault();
                          setEditing(null);
                        } else if (event.key === 'Enter' && !event.shiftKey) {
                          event.preventDefault();
                          void saveEdit();
                        }
                      }}
                    />
                    <div className={styles.editActions}>
                      <button
                        type="button"
                        className={styles.editCancel}
                        data-testid="group-chat-edit-cancel"
                        disabled={editing.saving}
                        onClick={() => setEditing(null)}
                      >
                        {t('Cancel')}
                      </button>
                      <button
                        type="button"
                        className={styles.editSave}
                        data-testid="group-chat-edit-save"
                        disabled={editing.saving || (editing.text.trim() === '' && (one.attachments?.length ?? 0) === 0)}
                        onClick={() => void saveEdit()}
                      >
                        {editing.saving ? t('Saving…') : t('Save')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {one.quote != null && <QuoteCard quote={one.quote} me={me} onOpen={jumpInThread} />}
                    {one.content !== '' && (
                      <div className={`${styles.markdownText} ${styles.threadText}`}><Markdown mentions={marks}>{one.content}</Markdown></div>
                    )}
                    <MessageFiles files={one.attachments ?? []} side="assistant" onOpen={setPreviewId} />
                    {one.reactions.length > 0 && (
                      <div className={styles.threadFooter}>
                        <ReactionChips reactions={one.reactions} mine={one.username === me} me={me} onToggle={(emoji, on) => void react(one.index, emoji, on)} />
                      </div>
                    )}
                  </>
                )}
                {seenInThread?.has(one.index) === true && (
                  <div className={styles.threadSeen}><SeenBy reads={seenInThread.get(one.index) ?? []} mine={false} me={me} /></div>
                )}
              </div>
            );
          })}
        </div>
        {/* Isolated composer so typing/deleting in a thread does not re-render the channel or thread logs (#113, #114). */}
        <ThreadComposer
          key={group.id}
          groupId={groupId}
          group={group}
          thread={thread}
          me={me}
          members={members}
          mentionKey={mentionKey}
          attachmentsAllowed={attachmentsAllowed}
          attached={threadAttached}
          uploading={threadUploading}
          sending={threadSending}
          draftCache={threadDraftCache}
          draftVersion={threadDraftVersion}
          inputRef={threadInput}
          filesRef={threadFilesRef}
          onPreview={setPreviewId}
          onRemoveAttachment={unattach}
          onFiles={(files) => void handleFiles(files, true)}
          onSend={sendThreadReply}
          replyingTo={threadReplyingTo}
          onCancelReply={() => {
            setThreadReplyingTo(null);
            threadInput.current?.focus();
          }}
          onClose={() => setThread(null)}
          hears={hears}
          onError={setError}
        />
      </aside>
    )}
    </div>
    </MemberFaces.Provider>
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
  /** What is typed into "Add people or agents", whether its list is open, and which row the arrows sit on. */
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [activeCandidate, setActiveCandidate] = useState(0);
  const candidateListRef = useRef<HTMLUListElement>(null);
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
    if (await act(change)) {
      setQuery('');
      setActiveCandidate(0);
    }
  }

  const candidateCount = peopleOut.length + agentsOut.length;
  const safeCandidateIndex = candidateCount > 0 ? Math.min(activeCandidate, candidateCount - 1) : -1;

  useEffect(() => {
    if (!adding || safeCandidateIndex < 0) return;
    const list = candidateListRef.current;
    const active = list?.querySelector<HTMLElement>(`#group-chat-candidate-${safeCandidateIndex}`);
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [adding, safeCandidateIndex]);

  function pickCandidate(index: number) {
    if (index < 0) return;
    if (index < peopleOut.length) {
      const person = peopleOut[index];
      void add(() => addGroupChatPerson(group.id, person.username));
    } else {
      const agent = agentsOut[index - peopleOut.length];
      if (agent !== undefined) void add(() => addGroupChatAgent(group.id, agent.id, 'MENTIONED'));
    }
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
      {!group.direct && (
        <label className={styles.trackerLink} data-testid="group-chat-tracker-link">
          <input
            type="checkbox"
            checked={group.trackerLinked === true}
            onChange={(event) => void act(() => linkGroupChatToTracker(group.id, event.target.checked))}
          />
          {t('Post the tracker here: a claim, a filing and a status change')}
        </label>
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
      {/* A channel's own setting: @all and @online are for notifying people, and ask the agents to answer only where this is on. */}
      {!group.direct && (
        <label className={styles.settingRow} title={t('@all and @online are for notifying people; with this on, the agents they reach answer as well')}>
          <input
            type="checkbox"
            checked={group.groupMentionsAskAgents === true}
            data-testid="group-chat-mentions-ask-agents"
            onChange={(event) => void act(() => setGroupChatGroupMentionsAskAgents(group.id, event.target.checked))}
          />
          <span>{t('@all and @online also ask the agents here to answer')}</span>
        </label>
      )}
      {!group.direct && (
        <label className={styles.settingRow} title={t('With this off, an agent answers a reply only where the reply names it with @')}>
          <input
            type="checkbox"
            checked={group.repliesWakeAgents !== false}
            data-testid="group-chat-replies-wake-agents"
            onChange={(event) => void act(() => setGroupChatRepliesWakeAgents(group.id, event.target.checked))}
          />
          <span>{t("Replying to an agent's message asks it to answer")}</span>
        </label>
      )}
      {!group.direct && (
        <label className={styles.settingRow} title={t('With this off, nobody in the channel sees who has read the replies in its threads')}>
          <input
            type="checkbox"
            checked={group.threadReceipts === true}
            data-testid="group-chat-thread-receipts"
            onChange={(event) => void act(() => setGroupChatThreadReceipts(group.id, event.target.checked))}
          />
          <span>{t('Show who has seen the replies in threads')}</span>
        </label>
      )}
      {/* One field for both: what is typed narrows the workspace's people and agents who are not in it yet, and a click adds one. */}
      <div className={styles.addSearch}>
        <input
          className={styles.field}
          value={query}
          placeholder={group.direct ? t('Add agents…') : t('Add people or agents…')}
          aria-label={group.direct ? t('Add agents') : t('Add people or agents')}
          aria-expanded={adding}
          aria-controls={adding ? 'group-chat-candidates' : undefined}
          aria-activedescendant={adding && safeCandidateIndex >= 0 ? `group-chat-candidate-${safeCandidateIndex}` : undefined}
          data-testid="group-chat-add-search"
          onChange={(event) => {
            setQuery(event.target.value);
            setAdding(true);
            setActiveCandidate(0);
          }}
          onFocus={() => setAdding(true)}
          onBlur={() => window.setTimeout(() => setAdding(false), 150)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setAdding(false);
              return;
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              if (!adding) {
                setAdding(true);
                setActiveCandidate(event.key === 'ArrowDown' ? 0 : Math.max(candidateCount - 1, 0));
                return;
              }
              if (candidateCount === 0) return;
              const step = event.key === 'ArrowDown' ? 1 : -1;
              setActiveCandidate((current) => (Math.min(current, candidateCount - 1) + step + candidateCount) % candidateCount);
              return;
            }
            if (event.key === 'Enter' && adding && safeCandidateIndex >= 0) {
              event.preventDefault();
              pickCandidate(safeCandidateIndex);
            }
          }}
        />
        {adding && (
          <ul ref={candidateListRef} id="group-chat-candidates" className={styles.candidateList} role="listbox" data-testid="group-chat-candidates">
            {candidates === null && <li className={styles.candidateEmpty}>{t('Loading…')}</li>}
            {candidates !== null && peopleOut.length === 0 && agentsOut.length === 0 && (
              <li className={styles.candidateEmpty}>{wanted === '' ? t('Everybody is in it already.') : t('Nobody matches.')}</li>
            )}
            {peopleOut.map((one, index) => {
              const active = index === safeCandidateIndex;
              return (
              <li key={`p:${one.username}`} id={`group-chat-candidate-${index}`} role="option" aria-selected={active}>
                <button
                  type="button"
                  className={active ? `${styles.candidate} ${styles.candidateActive}` : styles.candidate}
                  data-testid="group-chat-candidate"
                  data-kind="PERSON"
                  data-active={active ? 'true' : undefined}
                  onMouseEnter={() => setActiveCandidate(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void add(() => addGroupChatPerson(group.id, one.username))}
                >
                  <span className={styles.candidateName}>{one.displayName}</span>
                  <span className={styles.memberHint}>@{one.username}</span>
                  <KindTag agent={false} />
                </button>
              </li>
              );
            })}
            {agentsOut.map((one, offset) => {
              const index = peopleOut.length + offset;
              const active = index === safeCandidateIndex;
              return (
              <li key={`a:${one.id}`} id={`group-chat-candidate-${index}`} role="option" aria-selected={active}>
                <button
                  type="button"
                  className={active ? `${styles.candidate} ${styles.candidateActive}` : styles.candidate}
                  data-testid="group-chat-candidate"
                  data-kind="AGENT"
                  data-active={active ? 'true' : undefined}
                  title={t('Joins answering when mentioned; change that on its row')}
                  onMouseEnter={() => setActiveCandidate(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void add(() => addGroupChatAgent(group.id, one.id, 'MENTIONED'))}
                >
                  <span className={styles.candidateName}>{one.name}</span>
                  <span className={styles.memberHint}>{t('answers when mentioned')}</span>
                  <KindTag agent />
                </button>
              </li>
              );
            })}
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
  const face = useContext(MemberFaces).get(failure.agentId);
  return (
    <div className={chat.assistantRow} data-testid="group-chat-failure" data-author={`agent:${failure.agentId}`}>
      <AgentAvatar className={chat.assistantAvatar} {...(face ?? {})} />
      <div className={chat.assistantBody}>
        <span className={chat.assistantName}>{failure.name}</span>
        <p className={styles.failure} role="alert">
          {tf('{name} could not answer: {reason}', { name: failure.name, reason: failure.reason })}
        </p>
      </div>
    </div>
  );
}

/**
 * Who has read up to a message: one quiet eye under it - with how many, where more than one has - for
 * every member whose newest read is this message, so each is counted once, at the furthest they have got.
 * Who they are is a popover the eye opens: on hover, on keyboard focus, and on a tap where there is no
 * hover - every reader, with their face, their name and when they read it; the reader themselves last, as "You".
 */
function SeenBy({ reads, mine, me }: { reads: GroupChatRead[]; mine: boolean; me: string }) {
  const faces = useContext(MemberFaces);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLSpanElement>(null);
  /** How the last press came: a mouse click must not close what its own hover opened. */
  const pressedBy = useRef<string>('mouse');

  // A tap opened it, so a tap anywhere else closes it - there is no pointer leaving to do that.
  useEffect(() => {
    if (!pinned) return;
    const away = (event: PointerEvent) => {
      if (holder.current !== null && !holder.current.contains(event.target as Node)) setPinned(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [pinned]);

  const open = hovered || focused || pinned;
  // Under the last message there is no room for it: the log scrolls just enough to show the whole list.
  useLayoutEffect(() => {
    if (open) popover.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);

  if (reads.length === 0) return null;
  const said = tf('Seen by {count}', { count: reads.length });
  return (
    <div ref={holder} className={mine ? styles.seenMine : styles.seen} data-testid="group-chat-seen">
      {/* Hover is the holder's, so the pointer can go from the eye onto the list it opened and keep it. */}
      <span
        className={styles.seenHolder}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') setHovered(true);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') setHovered(false);
        }}
      >
        <button
          type="button"
          className={styles.seenEye}
          aria-label={said}
          aria-expanded={open}
          data-testid="group-chat-seen-eye"
          data-count={reads.length}
          data-members={reads.map((one) => (one.kind === 'AGENT' ? `agent:${one.agentId ?? ''}` : (one.username ?? ''))).join(' ')}
          onPointerDown={(event) => {
            pressedBy.current = event.pointerType;
          }}
          onFocus={(event) => setFocused(event.currentTarget.matches(':focus-visible'))}
          onBlur={() => setFocused(false)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !open) return;
            event.stopPropagation();
            setFocused(false);
            setPinned(false);
          }}
          onClick={(event) => {
            // A key press (detail 0) or a tap toggles it; a mouse has its hover for that.
            if (event.detail === 0 || pressedBy.current !== 'mouse') setPinned(!pinned);
          }}
        >
          <svg className={styles.seenEyeMark} viewBox="0 0 16 16" width={14} height={14} aria-hidden="true">
            <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
            <circle cx="8" cy="8" r="2" fill="currentColor" />
          </svg>
          {reads.length > 1 && <span className={styles.seenCount}>{reads.length}</span>}
        </button>
        {open && (
          <span ref={popover} className={mine ? styles.seenPopoverMine : styles.seenPopover} role="tooltip" data-testid="group-chat-seen-popover">
            <span className={styles.seenHeading}>{t('Seen by')}</span>
            {/* The list scrolls, not the popover: the popover's hover bridge above it would make it scroll by itself. */}
            <span className={styles.seenList}>
            {reads.map((one) => (
              <span
                key={one.memberId}
                className={styles.seenReader}
                data-testid="group-chat-seen-reader"
                data-member={one.kind === 'AGENT' ? `agent:${one.agentId ?? ''}` : (one.username ?? '')}
                data-self={isMe(one, me) ? 'true' : undefined}
              >
                {one.kind === 'AGENT' ? (
                  <AgentAvatar className={styles.seenAgent} size={22} testId="group-chat-seen-face" {...(faces.get(one.agentId ?? '') ?? {})} />
                ) : (
                  <span className={styles.seenFace} data-testid="group-chat-seen-face" aria-hidden="true">
                    {initialsOf(one.name)}
                  </span>
                )}
                <span className={styles.seenName}>{isMe(one, me) ? t('You') : one.name}</span>
                {one.at !== null && (
                  <span className={styles.seenTime} title={moment(one.at)}>
                    {formatAt(new Date(one.at), { hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
              </span>
            ))}
            </span>
          </span>
        )}
      </span>
    </div>
  );
}

/**
 * The reactions under a message as chips, one per emoji in the order it was first put on - "👍 2" - each
 * naming who in its title. The reader's own are marked, and a click puts theirs on or takes it back.
 */
function ReactionChips({
  reactions,
  mine,
  me,
  onToggle,
}: {
  reactions: GroupChatReaction[];
  /** Under the reader's own message, which is drawn on the right. */
  mine: boolean;
  me: string;
  onToggle: (emoji: string, on: boolean) => void;
}) {
  if (reactions.length === 0) return null;
  const grouped = new Map<string, GroupChatReaction[]>();
  reactions.forEach((one) => grouped.set(one.emoji, [...(grouped.get(one.emoji) ?? []), one]));
  return (
    <div className={mine ? styles.reactionsMine : styles.reactions} data-testid="group-chat-reactions">
      {[...grouped.entries()].map(([emoji, who]) => {
        const held = who.some((one) => one.kind === 'PERSON' && one.username === me);
        const names = who.map((one) => one.name).join(', ');
        const said = tf('{names} reacted with {emoji}', { names, emoji });
        return (
          <button
            key={emoji}
            type="button"
            className={held ? styles.reactionChipMine : styles.reactionChip}
            title={said}
            aria-label={said}
            aria-pressed={held}
            data-testid="group-chat-reaction"
            data-emoji={emoji}
            data-count={who.length}
            data-mine={held ? 'true' : undefined}
            onClick={() => onToggle(emoji, !held)}
          >
            <span className={styles.reactionEmoji}>{emoji}</span>
            <span className={styles.reactionCount}>{who.length}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The short row of reactions, and "more" opening a page of the common ones; choosing one closes it. */
function ReactionPicker({ more, onMore, onPick }: { more: boolean; onMore: () => void; onPick: (emoji: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  // Hung from the message's right edge, a narrow message on a phone pushed the first reactions off the left of
  // the screen (x=-47 at 390 px): moved back inside the conversation, and the screen, whatever it hangs from.
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const margin = 8;
    const rect = element.getBoundingClientRect();
    const left = rect.left - shift;
    const right = rect.right - shift;
    // The list it is drawn in: the channel's, or the thread's beside it, whose edge cut it off (alice #1138).
    const area = element.closest('[data-testid="group-chat-messages"], [data-testid="group-chat-thread-messages"]')?.getBoundingClientRect();
    const low = Math.max(margin, (area?.left ?? 0) + margin);
    const high = Math.min(window.innerWidth - margin, (area?.right ?? window.innerWidth) - margin);
    const next = left < low ? low - left : right > high ? Math.max(high - right, low - left) : 0;
    if (Math.round(next) !== Math.round(shift)) setShift(next);
  }, [more, shift]);
  // Under the last message there may be no room for it: the list scrolls just enough to show all of it.
  useLayoutEffect(() => {
    const element = box.current;
    const list = element?.closest('[data-testid="group-chat-messages"], [data-testid="group-chat-thread-messages"]');
    if (element == null || list == null) return;
    // Only downwards: sideways is the shift's, above.
    const over = element.getBoundingClientRect().bottom + 8 - list.getBoundingClientRect().bottom;
    if (over > 0) list.scrollTop += over;
  }, [more]);
  return (
    <div
      ref={box}
      className={more ? styles.reactionPickerMore : styles.reactionPicker}
      style={shift === 0 ? undefined : { transform: `translateX(${shift}px)` }}
      role="dialog"
      aria-label={t('Add a reaction')}
      data-testid="group-chat-reaction-picker"
    >
      <div className={styles.reactionQuick}>
        {QUICK_REACTIONS.map((emoji) => (
          <button key={emoji} type="button" className={styles.reactionOption} onClick={() => onPick(emoji)} data-testid="group-chat-reaction-option" data-emoji={emoji} title={emoji}>
            {emoji}
          </button>
        ))}
        {!more && (
          <button type="button" className={styles.reactionMoreButton} onClick={onMore} data-testid="group-chat-reaction-more" title={t('More reactions')} aria-label={t('More reactions')}>
            …
          </button>
        )}
      </div>
      {more && (
        <div className={styles.reactionGrid} data-testid="group-chat-reaction-grid">
          {MORE_REACTIONS.map((emoji) => (
            <button key={emoji} type="button" className={styles.reactionOption} onClick={() => onPick(emoji)} data-testid="group-chat-reaction-option" data-emoji={emoji} title={emoji}>
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Isolated composer for the thread panel (#113, #114).
 *
 * Keeping draft state, @-mention suggestions, and code-box state local to this
 * component means typing or deleting in a long thread reply never re-renders
 * the channel or thread message lists, and height/overlay updates run in a
 * single layout pass instead of forcing synchronous reflow inside `onChange`.
 */
const ThreadComposer = memo(function ThreadComposer({
  groupId,
  group,
  thread,
  me,
  members,
  mentionKey,
  attachmentsAllowed,
  attached,
  uploading,
  sending,
  draftCache,
  draftVersion,
  inputRef,
  filesRef,
  onPreview,
  onRemoveAttachment,
  onFiles,
  onSend,
  replyingTo,
  onCancelReply,
  onClose,
  hears,
  onError,
}: {
  groupId: string;
  group: GroupChat;
  thread: number;
  me: string;
  members: GroupChatMember[];
  mentionKey: string;
  attachmentsAllowed: boolean;
  attached: Attachment[];
  uploading: UploadingFile[];
  sending: boolean;
  draftCache: RefObject<{ groupId: string; draft: string; parts: CodePart[] }>;
  draftVersion: number;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  filesRef: RefObject<HTMLInputElement | null>;
  onPreview: (id: string) => void;
  onRemoveAttachment: (file: Attachment) => void;
  onFiles: (files: FileList | File[] | null) => void;
  onSend: (text: string, typed: string, sentParts: CodePart[], going: Attachment[], targetThread: number) => Promise<void>;
  /** The message the next reply answers by quoting it, or null. */
  replyingTo: GroupChatMessage | null;
  onCancelReply: () => void;
  onClose: () => void;
  /** Whether there is a model to dictate to. */
  hears: boolean;
  onError: (reason: string | null) => void;
}) {
  const [draft, setDraft] = useState(() => (draftCache.current.groupId === groupId ? draftCache.current.draft : ''));
  const [suggest, setSuggest] = useState<{ start: number; query: string; at: number } | null>(null);
  /** Manual height set by dragging the thread composer's top resize handle; null = auto-grow (#127). */
  const [manualHeight, setManualHeight] = useState<number | null>(null);
  const [resizing, setResizing] = useState(false);
  const caretAfter = useRef<number | null>(null);
  const marksRef = useRef<HTMLDivElement | null>(null);
  const prevLenRef = useRef(0);
  const clampedRef = useRef(false);
  const boxes = useCodeBoxes(
    draft,
    setDraft,
    inputRef,
    draftCache.current.groupId === groupId ? draftCache.current.parts : [],
  );
  const lastDraftVersion = useRef(draftVersion);

  useEffect(() => {
    if (lastDraftVersion.current === draftVersion) return;
    lastDraftVersion.current = draftVersion;
    if (draftCache.current.groupId === groupId) {
      setDraft(draftCache.current.draft);
      boxes.replace(draftCache.current.parts);
      if (draftCache.current.draft === '') {
        clampedRef.current = false;
        if (inputRef.current !== null) inputRef.current.style.height = '';
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftVersion, groupId]);

  useEffect(() => {
    draftCache.current = { groupId, draft, parts: boxes.parts };
  }, [draftCache, groupId, draft, boxes.parts]);

  const options = useMemo((): Offer[] => {
    if (suggest === null) return [];
    const query = suggest.query.toLowerCase();
    const groups: Offer[] = (group.direct ? [] : group.groupMentions ?? [])
      .filter((one) => GROUP_WORDS[one.mention].startsWith(query))
      .map((reach) => ({ kind: 'group', reach }));
    const inIt: Offer[] = members
      .filter((one) => one.username !== me)
      .filter((one) => one.mention.toLowerCase().startsWith(query) || one.name.toLowerCase().includes(query))
      .map((member) => ({ kind: 'member', member }));
    return [...groups, ...inIt].slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggest, mentionKey, me, group.direct, group.groupMentions]);
  const mentionsOpen = suggest !== null && options.length > 0;
  const pieces = useMemo(
    () => splitMentions(draft, [...members.map((one) => one.mention), ...GROUP_MENTION_WORDS]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, mentionKey],
  );
  const hasNames = pieces.some((one) => one.mention !== null);

  function readSuggest(text: string, caret: number) {
    const found = mentionAt(text, caret);
    setSuggest(found === null ? null : { ...found, at: 0 });
  }

  function choose(offer: Offer) {
    if (suggest === null) return;
    const word = offer.kind === 'group' ? GROUP_WORDS[offer.reach.mention] : offer.kind === 'member' ? offer.member.mention : null;
    if (word === null) return;
    const caret = inputRef.current?.selectionStart ?? draft.length;
    if (!typeOver(inputRef.current, suggest.start, caret, `@${word} `)) setDraft(`${draft.slice(0, suggest.start)}@${word} ${draft.slice(caret)}`);
    caretAfter.current = suggest.start + word.length + 2;
    setSuggest(null);
  }

  useLayoutEffect(() => {
    const box = inputRef.current;
    if (box !== null) {
      const place = caretAfter.current;
      if (place !== null) {
        caretAfter.current = null;
        box.focus();
        box.setSelectionRange(place, place);
      }
      const prevLen = prevLenRef.current;
      prevLenRef.current = draft.length;
      if (manualHeight !== null) {
        box.style.height = `${manualHeight}px`;
        box.style.overflowY = 'auto';
        clampedRef.current = false;
      } else {
        const most = Math.max(160, Math.round(window.innerHeight / 3));
        if (draft === '') {
          box.style.height = '20px';
          box.style.overflowY = 'hidden';
          clampedRef.current = false;
        } else if (!(clampedRef.current && draft.length > prevLen)) {
          // Resize in one layout pass; skip forced reflow while growing an already-clamped reply (#114, #127).
          box.style.height = '20px';
          const h = box.scrollHeight;
          box.style.height = `${Math.min(h, most)}px`;
          box.style.overflowY = h > most ? 'auto' : 'hidden';
          clampedRef.current = h >= most;
        }
      }
      const over = marksRef.current;
      if (over !== null) {
        over.style.left = `${box.offsetLeft}px`;
        over.style.top = `${box.offsetTop}px`;
        over.style.width = `${box.clientWidth}px`;
        over.style.height = `${box.clientHeight}px`;
        over.scrollTop = box.scrollTop;
      }
    }
  }, [draft, hasNames, thread, boxes.parts, inputRef, manualHeight]);

  async function send() {
    const typed = draft.trim();
    const text = boxes.compose(draft).trim();
    if ((text === '' && attached.length === 0) || sending || uploading.length > 0) return;
    await onSend(text, typed, boxes.parts, attached, thread);
  }

  return (
    <>
      <button
        type="button"
        role="separator"
        aria-orientation="horizontal"
        aria-label={t('Resize reply box')}
        title={t('Drag to resize reply box (double-click to reset)')}
        className={`${drag.handle} ${drag.horizontal} ${resizing ? drag.dragging : ''}`}
        data-testid="group-chat-thread-resize"
        onDoubleClick={() => setManualHeight(null)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          const cur = manualHeight ?? inputRef.current?.getBoundingClientRect().height ?? 20;
          const maxH = Math.max(240, Math.round(window.innerHeight * 0.65));
          const delta = event.key === 'ArrowUp' ? 24 : -24;
          setManualHeight(Math.max(20, Math.min(maxH, Math.round(cur + delta))));
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          const startY = event.clientY;
          const startH = inputRef.current?.getBoundingClientRect().height ?? 20;
          const maxH = Math.max(240, Math.round(window.innerHeight * 0.65));
          setResizing(true);
          const onMove = (move: PointerEvent) => {
            const next = Math.max(20, Math.min(maxH, Math.round(startH + (startY - move.clientY))));
            setManualHeight(next);
          };
          const onUp = () => {
            setResizing(false);
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
          window.addEventListener('pointercancel', onUp);
        }}
      />
      <form
        className={`${chat.composer} ${styles.threadComposer}`}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <PendingFiles name="group-chat-thread" attached={attached} uploading={uploading} onOpen={onPreview} onRemove={onRemoveAttachment} />
      {/* What the next reply answers: its author, time and first lines, with a cross to leave it unquoted - the channel composer's bar, in the thread. */}
      {replyingTo !== null && (
        <div className={styles.replyingTo} role="group" aria-label={tf('Replying to {name}', { name: replyingTo.authorName })} data-testid="group-chat-thread-replying">
          <QuoteCard
            quote={{
              index: replyingTo.index,
              username: replyingTo.username,
              agentId: replyingTo.agentId,
              authorName: replyingTo.authorName,
              text: replyingTo.content,
              at: replyingTo.at,
              deleted: false,
            }}
            me={me}
            onCancel={onCancelReply}
          />
        </div>
      )}
      <div className={chat.composerBox} data-composer-box="">
        <CodeBoxes boxes={boxes} />
        {attachmentsAllowed && (
          <div className={chat.addWrapper}>
            <button
              type="button"
              className={chat.addButton}
              onClick={() => filesRef.current?.click()}
              disabled={uploading.length > 0}
              aria-label={t('Upload files')}
              title={uploading.length > 0 ? t('Uploading…') : t('Upload files')}
              data-testid="group-chat-thread-add"
            >
              +
            </button>
            <input
              ref={filesRef}
              className={chat.hiddenAnchor}
              type="file"
              multiple
              data-testid="group-chat-thread-file-input"
              onChange={(event) => onFiles(event.target.files)}
              aria-hidden="true"
              tabIndex={-1}
            />
          </div>
        )}
        {hasNames && (
          <div ref={marksRef} className={chat.composerGhost} aria-hidden="true" data-testid="group-chat-thread-marks">
            <span className={chat.composerGhostTyped}>
              {pieces.map((piece, index) =>
                piece.mention === null ? (
                  <Fragment key={index}>{piece.text}</Fragment>
                ) : (
                  <span key={index} className={chat.composerCommand} data-composer-mention="">
                    {piece.text}
                  </span>
                ),
              )}
            </span>
          </div>
        )}
        {mentionsOpen && suggest !== null && (
          <ul className={styles.suggestions} role="listbox" data-testid="group-chat-thread-mentions">
            {options.map((one, at) => {
              const word = one.kind === 'group' ? GROUP_WORDS[one.reach.mention] : one.kind === 'member' ? one.member.mention : '';
              const name = one.kind === 'member' ? one.member.name : null;
              const agent = one.kind === 'member' && one.member.kind === 'AGENT';
              return (
                <li key={offerKey(one)} role="option" aria-selected={at === suggest.at}>
                  <button
                    type="button"
                    className={at === suggest.at ? styles.suggestionCurrent : styles.suggestion}
                    data-testid="group-chat-thread-mention"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      choose(one);
                    }}
                  >
                    <span className={styles.suggestionName}>@{word}</span>
                    {one.kind === 'group' ? (
                      <span className={styles.suggestionHint}>{groupHint(one.reach, group.groupMentionsAskAgents === true)}</span>
                    ) : (
                      <>
                        {!agent && name !== null && name !== word && <span className={styles.suggestionHint}>{name}</span>}
                        <span className={styles.suggestionTags}>
                          <KindTag agent={agent} />
                        </span>
                      </>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <textarea
          ref={inputRef}
          className={`${chat.composerInput} ${styles.threadInput}`}
          value={draft}
          rows={1}
          placeholder={boxes.hint(t('Reply in thread'))}
          aria-label={t('Reply in thread')}
          data-testid="group-chat-thread-input"
          onChange={(event) => {
            if (boxes.typed(event)) {
              event.target.style.height = '';
              clampedRef.current = false;
              return;
            }
            setDraft(event.target.value);
            readSuggest(event.target.value, event.target.selectionStart);
          }}
          onSelect={(event) => {
            if (suggest !== null) readSuggest(event.currentTarget.value, event.currentTarget.selectionStart);
          }}
          onScroll={(event) => {
            if (marksRef.current !== null) marksRef.current.scrollTop = event.currentTarget.scrollTop;
          }}
          onPaste={(event) => {
            if (boxes.pasted(event)) {
              event.currentTarget.style.height = '';
              clampedRef.current = false;
              return;
            }
            if (!attachmentsAllowed) return;
            const pasted = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'));
            if (pasted.length === 0 || event.clipboardData.getData('text/plain') !== '') return;
            event.preventDefault();
            onFiles(pasted);
          }}
          onBlur={() => setSuggest(null)}
          onKeyDown={(event) => {
            if (boxes.key(event)) return;
            if (mentionsOpen && suggest !== null) {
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
            if (event.key === 'Escape') {
              event.preventDefault();
              // With a quote up, Escape puts the quote away first, and only then the thread (as the channel's box puts a reply away).
              if (replyingTo !== null) {
                onCancelReply();
                return;
              }
              onClose();
            } else if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        {hears && (
          <Dictation
            key={thread}
            workspaceId={group.workspaceId}
            value={draft}
            onChange={setDraft}
            inputRef={inputRef}
            onDone={() => inputRef.current?.focus({ preventScroll: true })}
            onError={onError}
            testId="group-chat-thread-dictate"
          />
        )}
        <button type="submit" className={chat.sendButton} disabled={sending || uploading.length > 0 || (draft.trim() === '' && !boxes.filled && attached.length === 0)} data-testid="group-chat-thread-send">{t('Send')}</button>
      </div>
    </form>
    </>
  );
});

/** One or two letters for a member's face in the header: the first of each of the first two words. */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter((one) => one !== '');
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
}
