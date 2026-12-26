import type { ProviderType } from './models';
import { graphql } from './client';
import type { Attachment } from './attachments';
import { refuseOversized, sendUpload } from './uploads';
import { t } from '../i18n';
import { payloadOf, readEventStream } from './sse';

/**
 * Group chats: one conversation held by several people and several agents.
 *
 * Only the people in one may read it. Its agents answer when a message names
 * them with @, or - for one set to judge - when it decides a person's message
 * is for it. Everything said, and every agent's working, reaches every page
 * open on it through `followGroupChat`.
 */
export type GroupChatReplies = 'MENTIONED' | 'JUDGES';

export interface GroupChatMember {
  id: string;
  kind: 'PERSON' | 'AGENT';
  username: string | null;
  agentId: string | null;
  name: string;
  replies: GroupChatReplies | null;
  /** What follows @ to name them: a person's username, an agent's name. */
  mention: string;
  /** An agent's model's kind of provider, drawn as its face; null for a person, absent from a server before it. */
  providerType?: ProviderType | null;
  /** An agent's own icon, which wins over the provider's mark; null for a person or where none was chosen. */
  icon?: string | null;
}

export interface GroupChat {
  id: string;
  workspaceId: string;
  title: string;
  createdBy: string;
  createdAt: string;
  lastMessageAt: string | null;
  unreadCount: number;
  members: GroupChatMember[];
  mayDelete: boolean;
  /** Whether the caller may delete other members' messages in this channel. */
  mayModerate?: boolean;
  /** A direct conversation between two people, listed among Chats; its title is then the other person's name. */
  direct: boolean;
  /** Whether @all and @online also ask the channel's agents to answer; off unless the channel says so. Absent from a server before group mentions. */
  groupMentionsAskAgents?: boolean;
  /** Whether a reply to an agent's message asks it to answer, as an @mention does; on unless the channel says otherwise. */
  repliesWakeAgents?: boolean;
  /** Whether its threads show who has seen their replies. */
  threadReceipts?: boolean;
  /** What @all and @online reach in it now, the caller not counted; empty for a direct conversation, absent from a server before group mentions. */
  groupMentions?: GroupChatGroupMention[];
  /** Whether the tracker posts a line here for a claim, a filing and a status change; absent from a server before it. */
  trackerLinked?: boolean;
}

/** The two group mentions of a channel: everybody in it, and those of them online now. */
export type GroupMention = 'ALL' | 'ONLINE';

/** What one group mention reaches in a channel now. */
export interface GroupChatGroupMention {
  mention: GroupMention;
  people: number;
  agents: number;
}

/** One member a group mention reached when the message was said, by the name they had then. */
export interface GroupChatReached {
  kind: 'PERSON' | 'AGENT';
  username: string | null;
  agentId: string | null;
  name: string;
}

export interface GroupChatMessage {
  index: number;
  content: string;
  username: string | null;
  agentId: string | null;
  authorName: string;
  at: string | null;
  /** The emoji put on it, in the order they were put on: one per member per emoji. */
  reactions: GroupChatReaction[];
  /** The message it answers, where it is a reply that quotes one; absent from a server before replies. */
  quote?: GroupChatQuote | null;
  /** The pictures and files it came with, oldest first; absent from a server before channels took attachments. */
  attachments?: Attachment[];
  /** The group mention it made - @all or @online - or null; absent from a server before group mentions. */
  groupMention?: GroupMention | null;
  /** Who that mention reached when it was said; empty where it made none. */
  reached?: GroupChatReached[];
  /** Where it is a reply in a thread: the place of the message that opened it. Null on a message of the channel itself. */
  parentIndex: number | null;
  /** How many replies the thread this message opened holds; nought on a reply. */
  replyCount: number;
  /** When this message was last edited, or null if never edited. Issue #126. */
  editedAt?: string | null;
  /** Whether this message has been deleted (tombstoned with words wiped). Issue #126. */
  deleted?: boolean;
}

/**
 * The message a reply answers, as the card above it draws it: who said it, when, and what - as it was when
 * it was answered, so an original edited afterwards does not rewrite what was answered. [index] is where the
 * original sits in the thread, which a click on the card scrolls to. [deleted]: the original is gone, and the
 * card says so; [text] is then null.
 */
export interface GroupChatQuote {
  index: number;
  username: string | null;
  agentId: string | null;
  authorName: string;
  text: string | null;
  at: string | null;
  deleted: boolean;
}

/** One emoji one member - a person or an agent - put on a message. */
export interface GroupChatReaction {
  emoji: string;
  kind: 'PERSON' | 'AGENT';
  username: string | null;
  agentId: string | null;
  /** What they were called when they reacted. */
  name: string;
  at: string;
}

/** A reaction put on ([on]) or taken back, as the `reaction` frame tells it, with the message's place. */
export interface GroupChatReactionChange extends GroupChatReaction {
  index: number;
  on: boolean;
}

export type GroupChatNoticeKind = 'STARTED' | 'ADDED' | 'REMOVED' | 'LEFT' | 'RENAMED' | 'REPLIES';

/**
 * Something that happened in a group chat, said in its conversation: who was added, removed or left, what
 * it is called now. Not a message - it is never unread and wakes no agent - and drawn between the messages,
 * before the one whose index is [index].
 */
export interface GroupChatNotice {
  id: string;
  index: number;
  kind: GroupChatNoticeKind;
  actorUsername: string;
  actorName: string;
  /** The people it is about, by the names they had then. */
  people: string[];
  /** The agents it is about, by the names they had then. */
  agents: string[];
  /** The new name for RENAMED, the new reply setting for REPLIES. */
  detail: string | null;
  at: string;
  /** The English sentence an agent reads; the page says its own, translated. */
  text: string;
}

export interface GroupChatCandidates {
  people: { username: string; displayName: string }[];
  agents: { id: string; name: string; usable: boolean }[];
}

const GROUP_FIELDS =
  'id workspaceId title createdBy createdAt lastMessageAt unreadCount mayDelete mayModerate direct trackerLinked members { id kind username agentId name replies mention providerType icon } groupMentionsAskAgents repliesWakeAgents threadReceipts groupMentions { mention people agents }';
const REACTION_FIELDS = 'emoji kind username agentId name at';
const QUOTE_FIELDS = 'index username agentId authorName text at deleted';
const ATTACHMENT_FIELDS = 'id filename contentType sizeBytes';
const MESSAGE_FIELDS = `index content username agentId authorName at reactions { ${REACTION_FIELDS} } quote { ${QUOTE_FIELDS} } attachments { ${ATTACHMENT_FIELDS} } groupMention reached { kind username agentId name } parentIndex replyCount editedAt deleted`;

/** A message as this page holds it: one from a frame or an older answer may come without its reactions. */
function withReactions(message: GroupChatMessage): GroupChatMessage {
  return {
    ...message,
    // Absent from a frame of a server before threads: a message of the channel, with no replies yet.
    parentIndex: message.parentIndex ?? null,
    replyCount: message.replyCount ?? 0,
    editedAt: message.editedAt ?? null,
    deleted: Boolean(message.deleted),
    reactions: (message.reactions ?? []).map((one) => ({ ...one, agentId: one.agentId === null ? null : String(one.agentId) })),
    // A frame carries ids as numbers and an answer as strings; the page holds them as strings, as a chat's files are.
    attachments: (message.attachments ?? []).map((one) => ({ ...one, id: String(one.id) })),
    reached: (message.reached ?? []).map((one) => ({ ...one, agentId: one.agentId === null || one.agentId === undefined ? null : String(one.agentId) })),
  };
}
const NOTICE_FIELDS = 'id index kind actorUsername actorName people agents detail at text';

export async function fetchGroupChats(workspaceId: string): Promise<GroupChat[]> {
  const data = await graphql<{ groupChats: GroupChat[] }>(
    `query GroupChats($workspaceId: ID!) { groupChats(workspaceId: $workspaceId) { ${GROUP_FIELDS} } }`,
    { workspaceId },
  );
  return data.groupChats;
}

/** The caller's direct conversations - one other person each - less those they hid. */
export async function fetchDirectChats(workspaceId: string): Promise<GroupChat[]> {
  const data = await graphql<{ directChats: GroupChat[] }>(
    `query DirectChats($workspaceId: ID!) { directChats(workspaceId: $workspaceId) { ${GROUP_FIELDS} } }`,
    { workspaceId },
  );
  return data.directChats;
}

/** Starts a direct conversation with one person, or reopens the one already there. */
export async function startDirectChat(workspaceId: string, username: string): Promise<GroupChat> {
  const data = await graphql<{ startDirectChat: GroupChat }>(
    `mutation StartDirectChat($workspaceId: ID!, $username: String!) { startDirectChat(workspaceId: $workspaceId, username: $username) { ${GROUP_FIELDS} } }`,
    { workspaceId, username },
  );
  return data.startDirectChat;
}

export async function fetchGroupChat(id: string): Promise<GroupChat | null> {
  const data = await graphql<{ groupChat: GroupChat | null }>(`query GroupChat($id: ID!) { groupChat(id: $id) { ${GROUP_FIELDS} } }`, { id });
  return data.groupChat;
}

export async function fetchGroupChatMessages(id: string): Promise<GroupChatMessage[]> {
  const data = await graphql<{ groupChatMessages: GroupChatMessage[] }>(
    `query GroupChatMessages($id: ID!) { groupChatMessages(id: $id) { ${MESSAGE_FIELDS} } }`,
    { id },
  );
  return data.groupChatMessages.map(withReactions);
}

/** Searches a channel's messages (text or author name, case-insensitive), newest first. */
export async function searchGroupChatMessages(id: string, query: string, limit = 50): Promise<GroupChatMessage[]> {
  const data = await graphql<{ searchGroupChatMessages: GroupChatMessage[] }>(
    `query SearchGroupChatMessages($id: ID!, $query: String!, $limit: Int) {
       searchGroupChatMessages(id: $id, query: $query, limit: $limit) { ${MESSAGE_FIELDS} }
     }`,
    { id, query, limit },
  );
  return data.searchGroupChatMessages.map(withReactions);
}

/**
 * Puts [emoji] on the message at [index], or with [on] false takes the caller's own back; the message's
 * reactions as they now are. Every page following the group chat hears it as a `reaction` frame.
 */
export async function reactToGroupChatMessage(groupChatId: string, index: number, emoji: string, on: boolean): Promise<GroupChatReaction[]> {
  const data = await graphql<{ reactToGroupChatMessage: GroupChatReaction[] }>(
    `mutation ReactToGroupChatMessage($groupChatId: ID!, $index: Int!, $emoji: String!, $on: Boolean!) {
       reactToGroupChatMessage(groupChatId: $groupChatId, messageIndex: $index, emoji: $emoji, on: $on) { ${REACTION_FIELDS} }
     }`,
    { groupChatId, index, emoji, on },
  );
  return data.reactToGroupChatMessage;
}

/** Edits a message the caller wrote in a channel or direct chat. Issue #126. */
export async function editGroupChatMessage(id: string, index: number, text: string): Promise<GroupChatMessage> {
  const data = await graphql<{ editGroupChatMessage: GroupChatMessage }>(
    `mutation EditGroupChatMessage($id: ID!, $index: Int!, $text: String!) {
       editGroupChatMessage(id: $id, index: $index, text: $text) { ${MESSAGE_FIELDS} }
     }`,
    { id, index, text },
  );
  return withReactions(data.editGroupChatMessage);
}

/** Deletes a message in a channel or direct chat (soft-delete tombstone). Issue #126. */
export async function deleteGroupChatMessage(id: string, index: number): Promise<GroupChatMessage> {
  const data = await graphql<{ deleteGroupChatMessage: GroupChatMessage }>(
    `mutation DeleteGroupChatMessage($id: ID!, $index: Int!) {
       deleteGroupChatMessage(id: $id, index: $index) { ${MESSAGE_FIELDS} }
     }`,
    { id, index },
  );
  return withReactions(data.deleteGroupChatMessage);
}

/**
 * How the sentence being typed in a group chat might go on: only the words that would follow [text], or
 * null where there is nothing to suggest. The group chat's sentence completion, as a chat's is; nothing is
 * written into it.
 */
export async function fetchGroupChatCompletion(id: string, text: string, signal?: AbortSignal): Promise<string | null> {
  const data = await graphql<{ groupChatCompletion: string | null }>(
    'query GroupChatCompletion($id: ID!, $text: String!) { groupChatCompletion(id: $id, text: $text) }',
    { id, text },
    signal,
  );
  return data.groupChatCompletion;
}

/**
 * How far one member - a person or an agent - has read: the newest message's index, and when they got
 * there. An agent has read a message once its turn took it in, whether it answered, passed or judged it
 * was not for it.
 */
export interface GroupChatRead {
  memberId: string;
  kind: 'PERSON' | 'AGENT';
  username: string | null;
  agentId: string | null;
  name: string;
  index: number;
  at: string | null;
}

/** Where every member of a group chat has read up to: one entry per member who has read anything. */
export async function fetchGroupChatReads(id: string): Promise<GroupChatRead[]> {
  const data = await graphql<{ groupChatReads: GroupChatRead[] }>(
    `query GroupChatReads($id: ID!) { groupChatReads(id: $id) { memberId kind username agentId name index at } }`,
    { id },
  );
  return data.groupChatReads;
}

/**
 * How far the reader has read a channel's threads. A reply is new to them where its index is [from] or more and past
 * what they read of its thread, which is [through] by the index of the message that opened it.
 */
export interface GroupThreadReads {
  from: number;
  through: Record<number, number>;
}

/** The reader's own reading of a channel's threads, or null from a server that keeps none. */
export async function fetchGroupChatThreadReads(id: string): Promise<GroupThreadReads | null> {
  try {
    const data = await graphql<{ groupChatThreadReads: { from: number; threads: { parentIndex: number; index: number }[] } }>(
      `query GroupChatThreadReads($id: ID!) { groupChatThreadReads(id: $id) { from threads { parentIndex index } } }`,
      { id },
    );
    const { from, threads } = data.groupChatThreadReads;
    return { from, through: Object.fromEntries(threads.map((one) => [one.parentIndex, one.index])) };
  } catch {
    return null;
  }
}

/** How far one member - a person or an agent - has read one thread of a channel. */
export interface GroupThreadSeen extends GroupChatRead {
  parentIndex: number;
}

/** Who has read a channel's threads, and how far; none where the channel does not show it. */
export async function fetchGroupChatThreadSeen(id: string): Promise<GroupThreadSeen[]> {
  return (await graphql<{ groupChatThreadSeen: GroupThreadSeen[] }>(
    `query GroupChatThreadSeen($id: ID!) { groupChatThreadSeen(id: $id) { parentIndex memberId kind username agentId name index at } }`,
    { id },
  )).groupChatThreadSeen;
}

/** The thread of the message at [parentIndex] read, up to the message at [through]. */
export async function markGroupChatThreadRead(id: string, parentIndex: number, through: number): Promise<void> {
  await graphql(
    `mutation MarkGroupChatThreadRead($id: ID!, $parentIndex: Int!, $through: Int!) { markGroupChatThreadRead(id: $id, parentIndex: $parentIndex, through: $through) }`,
    { id, parentIndex, through },
  );
}

/** What happened in a group chat, in order, each placed among the messages by its index. */
export async function fetchGroupChatNotices(id: string): Promise<GroupChatNotice[]> {
  const data = await graphql<{ groupChatNotices: GroupChatNotice[] }>(
    `query GroupChatNotices($id: ID!) { groupChatNotices(id: $id) { ${NOTICE_FIELDS} } }`,
    { id },
  );
  return data.groupChatNotices;
}

export async function fetchGroupChatCandidates(workspaceId: string): Promise<GroupChatCandidates> {
  const data = await graphql<{ groupChatCandidates: GroupChatCandidates }>(
    `query GroupChatCandidates($workspaceId: ID!) { groupChatCandidates(workspaceId: $workspaceId) { people { username displayName } agents { id name usable } } }`,
    { workspaceId },
  );
  return data.groupChatCandidates;
}

export async function createGroupChat(input: {
  workspaceId: string;
  title: string;
  people: string[];
  agents: { agentId: string; replies: GroupChatReplies }[];
}): Promise<GroupChat> {
  const data = await graphql<{ createGroupChat: GroupChat }>(
    `mutation CreateGroupChat($input: CreateGroupChatInput!) { createGroupChat(input: $input) { ${GROUP_FIELDS} } }`,
    { input },
  );
  return data.createGroupChat;
}

export async function renameGroupChat(id: string, title: string): Promise<GroupChat> {
  const data = await graphql<{ renameGroupChat: GroupChat }>(
    `mutation RenameGroupChat($id: ID!, $title: String!) { renameGroupChat(id: $id, title: $title) { ${GROUP_FIELDS} } }`,
    { id, title },
  );
  return data.renameGroupChat;
}

/**
 * Sets whether @all and @online also ask the channel's agents to answer. Off by default: the two are for notifying
 * people. Any member may change it.
 */
export async function setGroupChatGroupMentionsAskAgents(id: string, on: boolean): Promise<GroupChat> {
  const data = await graphql<{ setGroupChatGroupMentionsAskAgents: GroupChat }>(
    `mutation SetGroupChatGroupMentionsAskAgents($id: ID!, $on: Boolean!) { setGroupChatGroupMentionsAskAgents(id: $id, on: $on) { ${GROUP_FIELDS} } }`,
    { id, on },
  );
  return data.setGroupChatGroupMentionsAskAgents;
}

/** Sets whether a reply to an agent's message asks it to answer; off, only an @mention does. Any member may change it. */
export async function setGroupChatRepliesWakeAgents(id: string, on: boolean): Promise<GroupChat> {
  const data = await graphql<{ setGroupChatRepliesWakeAgents: GroupChat }>(
    `mutation SetGroupChatRepliesWakeAgents($id: ID!, $on: Boolean!) { setGroupChatRepliesWakeAgents(id: $id, on: $on) { ${GROUP_FIELDS} } }`,
    { id, on },
  );
  return data.setGroupChatRepliesWakeAgents;
}

/** Sets whether the channel's threads show who has seen their replies. Any member may change it. */
export async function setGroupChatThreadReceipts(id: string, on: boolean): Promise<GroupChat> {
  const data = await graphql<{ setGroupChatThreadReceipts: GroupChat }>(
    `mutation SetGroupChatThreadReceipts($id: ID!, $on: Boolean!) { setGroupChatThreadReceipts(id: $id, on: $on) { ${GROUP_FIELDS} } }`,
    { id, on },
  );
  return data.setGroupChatThreadReceipts;
}

/** Links the channel to the tracker, or takes the link away; every member may. */
export async function linkGroupChatToTracker(id: string, linked: boolean): Promise<GroupChat> {
  const data = await graphql<{ linkGroupChatToTracker: GroupChat }>(
    `mutation LinkGroupChatToTracker($id: ID!, $linked: Boolean!) { linkGroupChatToTracker(id: $id, linked: $linked) { ${GROUP_FIELDS} } }`,
    { id, linked },
  );
  return data.linkGroupChatToTracker;
}

export async function deleteGroupChat(id: string): Promise<void> {
  await graphql(`mutation DeleteGroupChat($id: ID!) { deleteGroupChat(id: $id) }`, { id });
}

export async function leaveGroupChat(id: string): Promise<void> {
  await graphql(`mutation LeaveGroupChat($id: ID!) { leaveGroupChat(id: $id) }`, { id });
}

export async function addGroupChatPerson(id: string, username: string): Promise<GroupChat> {
  const data = await graphql<{ addGroupChatPerson: GroupChat }>(
    `mutation AddGroupChatPerson($id: ID!, $username: String!) { addGroupChatPerson(id: $id, username: $username) { ${GROUP_FIELDS} } }`,
    { id, username },
  );
  return data.addGroupChatPerson;
}

export async function addGroupChatAgent(id: string, agentId: string, replies: GroupChatReplies): Promise<GroupChat> {
  const data = await graphql<{ addGroupChatAgent: GroupChat }>(
    `mutation AddGroupChatAgent($id: ID!, $agentId: ID!, $replies: GroupChatReplies!) { addGroupChatAgent(id: $id, agentId: $agentId, replies: $replies) { ${GROUP_FIELDS} } }`,
    { id, agentId, replies },
  );
  return data.addGroupChatAgent;
}

export async function removeGroupChatMember(id: string, memberId: string): Promise<GroupChat> {
  const data = await graphql<{ removeGroupChatMember: GroupChat }>(
    `mutation RemoveGroupChatMember($id: ID!, $memberId: ID!) { removeGroupChatMember(id: $id, memberId: $memberId) { ${GROUP_FIELDS} } }`,
    { id, memberId },
  );
  return data.removeGroupChatMember;
}

/**
 * Says something in a group chat. With [replyTo] - the index of one of its messages - it answers that message by
 * quoting it: the server keeps the reference and a snapshot of its words, and tells its author as a mention does.
 */
export async function sendGroupChatMessage(
  id: string,
  text: string,
  replyTo: number | null = null,
  /** Files uploaded to this channel with [uploadGroupChatAttachments]; they go with the message, which may then have no words. */
  attachmentIds: string[] = [],
  /** A message of the channel whose thread this is a reply in - a channel's only. Not [replyTo], which quotes. */
  parentIndex: number | null = null,
): Promise<GroupChatMessage> {
  // parentIndex is sent only when there is one, so a plain message is the same request it always was.
  const threaded = parentIndex !== null;
  const data = await graphql<{ sendGroupChatMessage: GroupChatMessage }>(
    `mutation SendGroupChatMessage($id: ID!, $text: String!, $replyTo: Int, $attachmentIds: [ID!]${threaded ? ', $parentIndex: Int' : ''}) { sendGroupChatMessage(id: $id, text: $text, replyTo: $replyTo, attachmentIds: $attachmentIds${threaded ? ', parentIndex: $parentIndex' : ''}) { ${MESSAGE_FIELDS} } }`,
    threaded ? { id, text, replyTo, attachmentIds, parentIndex } : { id, text, replyTo, attachmentIds },
  );
  return withReactions(data.sendGroupChatMessage);
}

/**
 * Puts files on the message being written in a channel: one request each, as a chat's upload is, checked
 * against the installation's limit first. They are the channel's once the message is sent; until then only the
 * uploader can open them.
 */
export async function uploadGroupChatAttachments(
  id: string,
  files: File[],
  onProgress?: (file: File, sent: number) => void,
): Promise<Attachment[]> {
  await refuseOversized(files);
  const kept: Attachment[] = [];
  for (const file of files) {
    const form = new FormData();
    form.append('files', file, file.name);
    const said = await sendUpload<{ attachments?: Attachment[] }>(
      `/api/group-chats/${id}/attachments`,
      form,
      t('Those files could not be uploaded.'),
      onProgress === undefined ? undefined : (sent, total) => onProgress(file, Math.min(file.size, Math.round((sent / total) * file.size))),
    );
    kept.push(...(said.attachments ?? []).map((one) => ({ ...one, id: String(one.id) })));
  }
  return kept;
}

/** Takes back a file uploaded to a channel and not sent: the × on the composer's preview. */
export async function discardGroupChatAttachment(id: string, attachmentId: string): Promise<void> {
  const answer = await fetch(`/api/group-chats/${id}/attachments/${attachmentId}`, { method: 'DELETE', credentials: 'include' }).catch(() => null);
  // Not found is as good as taken back: the composer's chip goes either way.
  if (answer !== null && !answer.ok && answer.status !== 404) throw new Error(t('That file could not be removed.'));
}

export async function markGroupChatRead(id: string): Promise<void> {
  await graphql(`mutation MarkGroupChatRead($id: ID!) { markGroupChatRead(id: $id) { id } }`, { id });
}

export async function stopGroupChatAgent(id: string, agentId: string): Promise<boolean> {
  const data = await graphql<{ stopGroupChatAgent: boolean }>(
    `mutation StopGroupChatAgent($id: ID!, $agentId: ID!) { stopGroupChatAgent(id: $id, agentId: $agentId) }`,
    { id, agentId },
  );
  return data.stopGroupChatAgent;
}

export async function setGroupChatsShown(count: number): Promise<number> {
  const data = await graphql<{ setGroupChatsShown: { groupChatsShown: number } }>(
    `mutation SetGroupChatsShown($count: Int!) { setGroupChatsShown(count: $count) { groupChatsShown } }`,
    { count },
  );
  return data.setGroupChatsShown.groupChatsShown;
}

/** One frame of an agent's round, in the chat's own vocabulary: thinking, thought, said, call, called. */
export interface GroupWorkFrame {
  agentId: string;
  /** Numbered from nought within the turn, so a frame heard twice - in the state and live - is drawn once. */
  n: number;
  event: string;
  payload: Record<string, unknown>;
}

/** An agent working now, with what its round has done so far. */
export interface GroupWorking {
  agentId: string;
  name: string;
  sessionId: string | null;
  frames: GroupWorkFrame[];
}

/** An agent named by its id and name: one reading a message, or one waiting to answer. */
export interface GroupAgentRef {
  agentId: string;
  name: string;
}

/**
 * An agent named by another agent and not woken, because the agents had spent the answers to each other a
 * person's message allows: who it was, who named it, and how many answers they had - null from a server
 * that did not say.
 */
export interface GroupHeld {
  agentId: string;
  name: string | null;
  by: string | null;
  allowance: number | null;
}

/** The server refused to let this reader follow the group chat; following again would be refused too. */
export class FollowRefused extends Error {}

export interface GroupChatStreamHandlers {
  onState: (working: GroupWorking[]) => void;
  onMessage: (message: GroupChatMessage) => void;
  /** A message was edited in place. Issue #126. */
  onMessageEdited?: (message: GroupChatMessage) => void;
  /** A message was deleted (tombstoned). Issue #126. */
  onMessageDeleted?: (message: GroupChatMessage) => void;
  /** Something happened - somebody added, removed or leaving, a rename - said in the conversation. */
  onNotice: (notice: GroupChatNotice) => void;
  onWorking: (working: GroupWorking) => void;
  onWork: (frame: GroupWorkFrame) => void;
  onIdle: (agentId: string) => void;
  /** Something said about an agent that is not a message: passed, stopped, failed, or held back by the allowance. */
  onNote: (kind: 'passed' | 'stopped' | 'failed' | 'held', agentId: string, name: string | null, reason: string | null) => void;
  /** An agent named by an agent and not woken; given to [onNote] as `held` where this is not handled. */
  onHeld?: (held: GroupHeld) => void;
  /** Who is in it, or what it is called, changed: read it again. */
  onMembers: () => void;
  /** An agent is deciding whether a person's message is for it (null: nobody is, now) - "is reading". */
  onReading?: (reading: GroupAgentRef | null) => void;
  /** The agents waiting to answer behind the one working, in order - the whole list each time it changes. */
  onQueued?: (queued: GroupAgentRef[]) => void;
  /** Somebody's read receipt moved. */
  onRead?: (read: GroupChatRead) => void;
  /** The reader read a thread further, here or in another window of theirs. */
  onThreadRead?: (parentIndex: number, index: number) => void;
  /** Somebody read a thread of a channel that shows it. */
  onThreadSeen?: (seen: GroupThreadSeen) => void;
  /** Somebody put an emoji on a message, or took one back. */
  onReaction?: (change: GroupChatReactionChange) => void;
  /** It was deleted, or the reader was taken out of it. */
  onGone: () => void;
}

/**
 * Follows a group chat until the server ends the stream or [signal] aborts it.
 * Resolves when the stream ends; the caller decides whether to follow again.
 */
export async function followGroupChat(id: string, handlers: GroupChatStreamHandlers, signal?: AbortSignal): Promise<void> {
  const response = await fetch(`/api/group-chats/${id}/follow`, { credentials: 'same-origin', signal });
  if (response.status >= 400 && response.status < 500) {
    // Refused - signed out, taken out of it, or it is gone: asking again will be refused again.
    let said = '';
    try {
      await readEventStream(response, () => undefined);
    } catch (cause) {
      said = cause instanceof Error ? cause.message : '';
    }
    throw new FollowRefused(said || `The server answered ${response.status}.`);
  }
  await readEventStream(response, (frame) => {
    const payload = payloadOf<Record<string, unknown>>(frame) ?? {};
    const text = (key: string) => (typeof payload[key] === 'string' ? (payload[key] as string) : null);
    switch (frame.event) {
      case 'state':
        handlers.onState(((payload.working as GroupWorking[] | undefined) ?? []).map((one) => ({ ...one, frames: one.frames ?? [] })));
        // A server older than read receipts sends neither list; nothing is reading or waiting there, as far as it says.
        handlers.onReading?.(((payload.reading as GroupAgentRef[] | undefined) ?? [])[0] ?? null);
        handlers.onQueued?.((payload.queued as GroupAgentRef[] | undefined) ?? []);
        break;
      case 'reading':
        handlers.onReading?.({ agentId: text('agentId') ?? '', name: text('name') ?? '' });
        break;
      case 'queued':
        handlers.onQueued?.(((payload.agents as GroupAgentRef[] | undefined) ?? []).map((one) => ({ agentId: String(one.agentId), name: one.name ?? '' })));
        break;
      case 'read':
        handlers.onRead?.(payload as unknown as GroupChatRead);
        break;
      case 'thread_read':
        if (typeof payload.parentIndex === 'number' && typeof payload.index === 'number') handlers.onThreadRead?.(payload.parentIndex, payload.index);
        break;
      case 'thread_seen':
        handlers.onThreadSeen?.(payload as unknown as GroupThreadSeen);
        break;
      case 'message':
        handlers.onMessage(withReactions(payload as unknown as GroupChatMessage));
        break;
      case 'message_edited':
        handlers.onMessageEdited?.(withReactions(payload as unknown as GroupChatMessage));
        break;
      case 'message_deleted':
        handlers.onMessageDeleted?.(withReactions(payload as unknown as GroupChatMessage));
        break;
      case 'reaction': {
        const change = payload as unknown as GroupChatReactionChange;
        handlers.onReaction?.({ ...change, agentId: change.agentId === null || change.agentId === undefined ? null : String(change.agentId) });
        break;
      }
      case 'notice': {
        const notice = payload as unknown as GroupChatNotice;
        handlers.onNotice({ ...notice, id: String(notice.id), people: notice.people ?? [], agents: notice.agents ?? [] });
        break;
      }
      case 'working':
        handlers.onWorking({ agentId: text('agentId') ?? '', name: text('name') ?? '', sessionId: text('sessionId'), frames: [] });
        break;
      case 'work':
        handlers.onWork(payload as unknown as GroupWorkFrame);
        break;
      case 'idle':
        handlers.onIdle(text('agentId') ?? '');
        break;
      case 'held':
        if (handlers.onHeld !== undefined) {
          handlers.onHeld({
            agentId: text('agentId') ?? '',
            name: text('name'),
            by: text('by'),
            allowance: typeof payload.allowance === 'number' ? payload.allowance : null,
          });
          break;
        }
        handlers.onNote(frame.event, text('agentId') ?? '', text('name'), text('reason'));
        break;
      case 'passed':
      case 'stopped':
      case 'failed':
        handlers.onNote(frame.event, text('agentId') ?? '', text('name'), text('reason'));
        break;
      case 'members':
        handlers.onMembers();
        break;
      case 'deleted':
      case 'removed':
        handlers.onGone();
        break;
      default:
        break;
    }
  });
}
