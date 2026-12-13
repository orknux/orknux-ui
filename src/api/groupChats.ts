import { graphql } from './client';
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
  /** A direct conversation between two people, listed among Chats; its title is then the other person's name. */
  direct: boolean;
}

export interface GroupChatMessage {
  index: number;
  content: string;
  username: string | null;
  agentId: string | null;
  authorName: string;
  at: string | null;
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
  'id workspaceId title createdBy createdAt lastMessageAt unreadCount mayDelete direct members { id kind username agentId name replies mention }';
const MESSAGE_FIELDS = 'index content username agentId authorName at';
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
  return data.groupChatMessages;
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

export async function sendGroupChatMessage(id: string, text: string): Promise<GroupChatMessage> {
  const data = await graphql<{ sendGroupChatMessage: GroupChatMessage }>(
    `mutation SendGroupChatMessage($id: ID!, $text: String!) { sendGroupChatMessage(id: $id, text: $text) { ${MESSAGE_FIELDS} } }`,
    { id, text },
  );
  return data.sendGroupChatMessage;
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

/** The server refused to let this reader follow the group chat; following again would be refused too. */
export class FollowRefused extends Error {}

export interface GroupChatStreamHandlers {
  onState: (working: GroupWorking[]) => void;
  onMessage: (message: GroupChatMessage) => void;
  /** Something happened - somebody added, removed or leaving, a rename - said in the conversation. */
  onNotice: (notice: GroupChatNotice) => void;
  onWorking: (working: GroupWorking) => void;
  onWork: (frame: GroupWorkFrame) => void;
  onIdle: (agentId: string) => void;
  /** Something said about an agent that is not a message: passed, stopped, failed, or held back by the allowance. */
  onNote: (kind: 'passed' | 'stopped' | 'failed' | 'held', agentId: string, name: string | null, reason: string | null) => void;
  /** Who is in it, or what it is called, changed: read it again. */
  onMembers: () => void;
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
        break;
      case 'message':
        handlers.onMessage(payload as unknown as GroupChatMessage);
        break;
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
      case 'passed':
      case 'stopped':
      case 'failed':
      case 'held':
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
