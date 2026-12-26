import type { ProviderType } from './models';
import type { ChatWidget } from './widgets';
import type { Attachment } from './attachments';
import { graphql } from './client';
import { payloadOf, readEventStream } from './sse';
import { t, tf } from '../i18n';

/**
 * One conversation.
 *
 * The messages are not on it: they live in Spring AI's chat memory store on the
 * server, keyed by a conversation id, which is what lets a workflow run key one
 * the same way and share a single thread between its agents.
 */
export interface ChatSession {
  id: string;
  workspaceId: string;
  title: string;
  pinned: boolean;
  modelId: string | null;
  modelName: string | null;
  /** The kind of provider that model is on, drawn as the answerer's face; absent from a server before it. */
  providerType?: ProviderType | null;
  createdAt: string;
  lastMessageAt: string | null;
  /** Answers that arrived since its owner last had it open; nought where there are none. */
  unreadCount: number;
  /** CLAUDE_CODE where the person's own Claude Code answers ("My Claude Code"), CODEX for their own Codex ("My GPT"); null for a model or an agent. */
  answeredBy?: string | null;
  /** Set when an agent is answering rather than a bare model. */
  agentId: string | null;
  /** What that agent is called, or null once it has been deleted. */
  agentName: string | null;
  /** The LLM session this chat is continuing, or null for one continuing none. */
  llmSessionId: string | null;
  /** Whether that session is one it was continued from, read by the whole workspace - not its own private one. */
  sharedSession: boolean;
  /**
   * What this whole chat has read and written, kept on the server and added to
   * as each turn lands.
   *
   * Not the last answer's, which is `ChatSpend` and is gone the moment the page
   * is left. This survives, which is the point of it: somebody coming back to a
   * conversation a week later can still see what it has cost them.
   *
   * Every round of every turn, an agent's lookups included, and a regenerated
   * answer counts on top of the one it replaced - both were paid for. Tokens
   * rather than money because prices belong to the model and models are
   * repriced; the per-answer line keeps the money, where the model that
   * answered and its prices are both in front of you.
   *
   * Zero means nothing was recorded rather than that nothing was spent, and the
   * screen draws nothing for it.
   */
  spentInputTokens: number;
  spentOutputTokens: number;
  /** How many of [spentInputTokens] the provider reused from its cache; 0 where it did not say. */
  spentCachedInputTokens: number;
  /**
   * How many pictures were drawn in this chat.
   *
   * Counted rather than costed in tokens: an image model charges per picture
   * and reports no counts at all, so a drawing folded into the totals above
   * would add nothing and read as free.
   */
  spentPictures: number;
  /** How the agent works in this chat, switched from the composer; DEFAULT where nobody switched it. */
  mode: ChatMode;
}

/** Default is how chats always worked; Plan only looks and ends in a plan to approve; Auto does not stop to ask. */
export type ChatMode = 'DEFAULT' | 'PLAN' | 'AUTO';

/**
 * One line of a chat, as it is read.
 *
 * Role is user, assistant, system or tool. A `tool` line is not a turn: it is a
 * call the agent made in the session this chat continues, drawn between the
 * turns it was made between so that an answer is not read as something the
 * agent simply knew. `content` is the arguments as the model sent them.
 *
 * The model is never shown one. What is sent is what was said, which is why
 * these arrive from the query rather than being anything the chat can produce.
 */
export interface ChatMessage {
  /**
   * What the turn that wrote this answer took, on the answer just given only. Kept
   * on the message rather than beside the page, where the next turn's answer
   * showed the last one's time until its own came.
   */
  spend?: ChatSpend;
  role: string;
  content: string;
  /**
   * The files this message came with: what the person sent with it, or what
   * the agent's side filed during the turn this answer ends. Drawn under the
   * message; left out on a line the page made up itself.
   */
  attachments?: Attachment[];
  /** For a call, the page of the item it named - a run it started, an issue it filed; see `ItemLink`. */
  link?: ItemLink | null;
  /** For a call read back from history, what it got back as the session recorded it; null where nothing was. */
  result?: string | null;
  /**
   * Who said it, for a line carried into this chat from the session it
   * continues - the agent, the tool or the person, as the session recorded it.
   *
   * Null for everything the chat said itself. So it is also the boundary: lines
   * with a name were already there when the chat opened, turns without were
   * said in it.
   */
  actor: string | null;
  /**
   * What this answer said the earlier times it was given, oldest first.
   *
   * Empty for an answer nobody has asked again for, and for every other kind of
   * line. Asking again takes the model's last turn off the thread before it is
   * asked - a conversation holding two answers to one question was never had -
   * so these are the turns that came off, kept so the button cannot lose the
   * answer somebody was about to keep.
   */
  takes: string[];
  /**
   * What the model thought on its way to this answer, or null where it thought
   * nothing anybody kept.
   *
   * Null rather than empty, and the difference is drawn: a message with none
   * gets no container at all, rather than an empty one asserting there was
   * thinking to see.
   *
   * Never part of `content`. That is the whole arrangement rather than a
   * detail - the copy control, the speech model and the next turn all read the
   * content, and they are right because the string they read does not hold
   * this, not because each of them remembers to strip it.
   */
  thinking: string | null;
  /**
   * How long that thinking went on for, or null where nobody measured it.
   *
   * Never the turn's own time standing in. The turn is already reported under
   * the answer, and two numbers on one screen that look like the same
   * measurement and are not is worse than one number missing.
   */
  thinkingMillis: number | null;
  /**
   * When it was sent, ISO-8601, or null for a line carried in from the LLM
   * session this chat continues - said before the chat existed. Drawn only
   * where the workspace has turned message times on.
   */
  at: string | null;
  /**
   * When this line is the note a compaction left rather than a turn, the
   * summary it carries and how many turns it replaced - so the chat can show
   * the summary collapsed rather than only saying how many went. Absent on
   * every ordinary message. Issue #332.
   */
  compaction?: { replaced: number; summary: string } | null;
}

/** The role a call reads under, which is not a turn anybody took. */
export const CALL_ROLE = 'tool';

/**
 * A page of this installation a tool call named, read off what it returned:
 * its path, and what the answer called the item. Issue #660.
 */
export interface ItemLink {
  url: string;
  name: string | null;
}

/**
 * The role one round's thinking reads under on a reloaded chat: a line of its
 * own among the calls, its text in `thinking`, where the round thought it. The
 * answer it led to then carries no `thinking` of its own, so nothing is drawn
 * twice. A model that thought once and looked nothing up keeps it on its answer.
 */
export const THOUGHT_ROLE = 'thought';

/**
 * What one turn took and what it cost.
 *
 * The turn and not the last call in it: an agent that looked something up
 * before it answered paid for two rounds, and the server adds them up the same
 * way it has always added up `millis`. The screen says so in as many words,
 * because a number about money that quietly means "some of it" is worse than no
 * number.
 */
export interface ChatSpend {
  /**
   * How long the model spent thinking, where it thinks and where it streamed.
   *
   * Beside `millis` rather than folded into it: `millis` is the whole turn and
   * is what the answer's disclosure reports. This is the part of it the
   * reasoning took, and the two are labelled as different things because they
   * are.
   */
  thinkingMillis?: number;
  /** How long the model took, shown as what it thought for. */
  millis: number;
  /**
   * What the provider said it charged for. Zero means it reported nothing, not
   * that nothing was spent - so zero is drawn as nothing at all.
   */
  inputTokens: number;
  outputTokens: number;
  /**
   * What those tokens cost at the prices recorded on the model, or null when it
   * carries none. Worked out by the server: the prices are the model's, and two
   * places rounding money is one too many.
   */
  cost: number | null;
}

export interface ChatAnswer extends ChatSpend {
  session: ChatSession;
  answer: ChatMessage;
}

const SESSION_FIELDS =
  'id workspaceId title pinned modelId modelName providerType createdAt lastMessageAt unreadCount agentId agentName llmSessionId sharedSession ' +
  'spentInputTokens spentOutputTokens spentCachedInputTokens spentPictures mode answeredBy';

export async function fetchChatSessions(workspaceId: string): Promise<ChatSession[]> {
  const data = await graphql<{ chatSessions: ChatSession[] }>(
    `query ChatSessions($workspaceId: ID!) { chatSessions(workspaceId: $workspaceId) { ${SESSION_FIELDS} } }`,
    { workspaceId },
  );
  return data.chatSessions;
}

/**
 * Which of the caller's chats in the workspace have a turn being answered now -
 * a model or an agent writing, My Claude Code being waited on, a turn the server
 * woke by itself. Asked every few seconds for the list's working mark, so it is
 * a query of its own rather than a field on the list. Empty from a server older
 * than it, which answers the query with an error: that list has no working
 * marks, as it never had.
 */
export async function fetchChatsAnswering(workspaceId: string): Promise<string[]> {
  try {
    const data = await graphql<{ chatsAnswering: string[] }>(
      'query ChatsAnswering($workspaceId: ID!) { chatsAnswering(workspaceId: $workspaceId) }',
      { workspaceId },
    );
    return data.chatsAnswering;
  } catch {
    return [];
  }
}

/**
 * One chat, asked for by its own id.
 *
 * The list is fetched per workspace, which is no use to a page that has been
 * handed a chat and does not yet know which workspace it is about - and that is
 * every arrival at `/chat/:id` from a link, a bookmark or a reload. Null where
 * there is no such chat, or none this account may see.
 */
export async function fetchChatSession(id: string): Promise<ChatSession | null> {
  const data = await graphql<{ chatSession: ChatSession | null }>(
    `query ChatSession($id: ID!) { chatSession(id: $id) { ${SESSION_FIELDS} } }`,
    { id },
  );
  return data.chatSession;
}

/**
 * Which chats said this, for the search that looks inside them rather than at
 * their names. Asked of the server: the sidebar holds the chats, not what was
 * said in them.
 */
export async function fetchChatsMentioning(workspaceId: string, text: string): Promise<string[]> {
  const data = await graphql<{ chatsMentioning: string[] }>(
    'query ChatsMentioning($workspaceId: ID!, $text: String!) { chatsMentioning(workspaceId: $workspaceId, text: $text) }',
    { workspaceId, text },
  );
  return data.chatsMentioning;
}

/**
 * How the sentence being typed in a chat might go on: only the words that
 * would follow `text`, or null where there is nothing to suggest. Issue #649.
 * Nothing is written into the chat.
 */
export async function fetchChatCompletion(chatId: string, text: string, signal?: AbortSignal): Promise<string | null> {
  const data = await graphql<{ chatCompletion: string | null }>(
    'query ChatCompletion($chatId: ID!, $text: String!) { chatCompletion(chatId: $chatId, text: $text) }',
    { chatId, text },
    signal,
  );
  return data.chatCompletion;
}

/**
 * Replies the person might send next to the answer the chat ends on, from the
 * workspace's Completion model: plain text, one line each, none where there is
 * nothing to suggest. The server keeps them for that answer, so asking again
 * after a reload does not ask the model again. Nothing is written into the chat.
 */
export async function fetchChatReplySuggestions(chatId: string, signal?: AbortSignal): Promise<string[]> {
  const data = await graphql<{ chatReplySuggestions: string[] }>(
    'query ChatReplySuggestions($chatId: ID!) { chatReplySuggestions(chatId: $chatId) }',
    { chatId },
    signal,
  );
  return data.chatReplySuggestions;
}

/** Why a chat's last question went unanswered: the failure's own words, and when. */
export interface ChatFailure {
  reason: string;
  at: string;
}

/** Why the chat's last question has no answer, or null where it has one or nothing failed. Null on a server too old to say. */
export async function fetchChatFailure(id: string): Promise<ChatFailure | null> {
  try {
    const data = await graphql<{ chatFailure: ChatFailure | null }>(
      'query ChatFailure($id: ID!) { chatFailure(id: $id) { reason at } }',
      { id },
    );
    return data.chatFailure;
  } catch {
    return null;
  }
}

export async function fetchChatMessages(id: string): Promise<ChatMessage[]> {
  const data = await graphql<{ chatMessages: ChatMessage[] }>(
    'query ChatMessages($id: ID!) { chatMessages(id: $id) { role content actor takes thinking thinkingMillis at attachments { id filename contentType sizeBytes } link { url name } result } }',
    { id },
  );
  return data.chatMessages;
}

/**
 * Opens a chat, on an agent.
 *
 * `agentId` is where a `modelId` used to be. Left out - which is what the
 * sidebar's "+ New" sends - the server opens it on whichever agent this person
 * last talked to in this workspace, or on the workspace's first usable agent
 * where they have talked to none. A workspace with no agent at all refuses with
 * `ChatAgentMissing`, and the screen says to add one.
 *
 * `llmSessionId` is the session it continues, when it was opened from one: what
 * was already said there comes back as the chat's first messages, and what is
 * said from here on is written into it. Left out - every chat started from the
 * sidebar - it continues nothing.
 */
export async function startChat(
  workspaceId: string,
  title?: string,
  agentId?: string,
  llmSessionId?: string,
  /** A chat model to talk to directly, in place of an agent: the chat answers on the model alone. */
  modelId?: string,
): Promise<ChatSession> {
  const data = await graphql<{ startChat: ChatSession }>(
    `mutation StartChat($input: StartChatInput!) { startChat(input: $input) { ${SESSION_FIELDS} } }`,
    // modelId only where one is named: a server older than it refuses the field.
    { input: { workspaceId, title, agentId, llmSessionId, ...(modelId === undefined ? {} : { modelId }) } },
  );
  return data.startChat;
}

export async function renameChat(id: string, title: string): Promise<ChatSession> {
  const data = await graphql<{ renameChat: ChatSession }>(
    `mutation RenameChat($id: ID!, $title: String!) { renameChat(id: $id, title: $title) { ${SESSION_FIELDS} } }`,
    { id, title },
  );
  return data.renameChat;
}

export async function setChatPinned(id: string, pinned: boolean): Promise<ChatSession> {
  const data = await graphql<{ setChatPinned: ChatSession }>(
    `mutation SetChatPinned($id: ID!, $pinned: Boolean!) {
       setChatPinned(id: $id, pinned: $pinned) { ${SESSION_FIELDS} }
     }`,
    { id, pinned },
  );
  return data.setChatPinned;
}

/** Switches how the agent works in this chat, from its next turn on. */
export async function setChatMode(id: string, mode: ChatMode): Promise<ChatSession> {
  const data = await graphql<{ setChatMode: ChatSession }>(
    `mutation SetChatMode($id: ID!, $mode: ChatMode!) {
       setChatMode(id: $id, mode: $mode) { ${SESSION_FIELDS} }
     }`,
    { id, mode },
  );
  return data.setChatMode;
}

/**
 * A chat's own reasoning effort, and the words its model takes. Issue #654.
 *
 * Asked for apart from the chat's other fields because `reasoningEfforts` is
 * read off the answering model's provider, and the sidebar's list of chats has
 * no use for that. `reasoningEffort` null is the model's own setting;
 * `reasoningEfforts` empty is a model that takes none, and the composer draws
 * no control for it.
 */
export interface ChatEffort {
  reasoningEffort: string | null;
  reasoningEfforts: string[];
}

export async function fetchChatEffort(id: string): Promise<ChatEffort | null> {
  const data = await graphql<{ chatSession: ChatEffort | null }>(
    'query ChatEffort($id: ID!) { chatSession(id: $id) { reasoningEffort reasoningEfforts } }',
    { id },
  );
  return data.chatSession;
}

/**
 * What a chat has cost in money: its session's spend and every agent it asked,
 * priced at each model's prices when the calls were made. Null where nothing
 * was recorded. Asked for the open chat alone, like the efforts above: the
 * sidebar's list has no use for it, and it walks the chat's sessions.
 */
export interface ChatSpentCost {
  amount: string | null;
  partlyUnpriced: boolean;
}

export async function fetchChatSpentCost(id: string): Promise<ChatSpentCost | null> {
  const data = await graphql<{ chatSession: { spentCost: ChatSpentCost | null } | null }>(
    'query ChatSpentCost($id: ID!) { chatSession(id: $id) { spentCost { amount partlyUnpriced } } }',
    { id },
  );
  return data.chatSession?.spentCost ?? null;
}

/** Sets the effort this chat's next turns ask for; null goes back to the model's own. */
export async function setChatReasoningEffort(id: string, effort: string | null): Promise<ChatEffort> {
  const data = await graphql<{ setChatReasoningEffort: ChatEffort }>(
    `mutation SetChatReasoningEffort($id: ID!, $effort: String) {
       setChatReasoningEffort(id: $id, effort: $effort) { reasoningEffort reasoningEfforts }
     }`,
    { id, effort },
  );
  return data.setChatReasoningEffort;
}

/**
 * Hands the chat to one of the workspace's agents.
 *
 * One way only, and there is no `chooseChatModel` beside it any more. Both used
 * to take the agent off and leave the model, which is a chat on a bare model
 * made in one press - and a chat on a bare model is no longer something this
 * product makes. The ones that already exist still open, still render and still
 * answer, and this is how one of them stops being one.
 */
export async function chooseChatAgent(id: string, agentId: string): Promise<ChatSession> {
  const data = await graphql<{ chooseChatAgent: ChatSession }>(
    `mutation ChooseChatAgent($id: ID!, $agentId: ID!) {
       chooseChatAgent(id: $id, agentId: $agentId) { ${SESSION_FIELDS} }
     }`,
    { id, agentId },
  );
  return data.chooseChatAgent;
}

/**
 * Hands the chat to one of the workspace's chat models, to talk to directly:
 * no agent, no tools, no instructions - what the model says and nothing else.
 */
export async function chooseChatModel(id: string, modelId: string): Promise<ChatSession> {
  const data = await graphql<{ chooseChatModel: ChatSession }>(
    `mutation ChooseChatModel($id: ID!, $modelId: ID!) {
       chooseChatModel(id: $id, modelId: $modelId) { ${SESSION_FIELDS} }
     }`,
    { id, modelId },
  );
  return data.chooseChatModel;
}

/** Whether My Claude Code is offered here, and whether the caller's Claude Code is connected now. */
export interface ClaudeCodeChatStatus {
  available: boolean;
  reason: string | null;
  connected: boolean;
  /**
   * Whether the plugin connected now downloads a message's files. False for an
   * older plugin: a message with files to it is refused, as it always was.
   */
  files: boolean;
}

/**
 * An editor's assistant answered by the person's own Claude Code: the newest
 * question goes with the page it was asked on, and Claude Code changes the item
 * through the Orknux tools its plugin brings. The caller reloads the item.
 */
export async function askClaudeCode(
  workspaceId: string,
  page: { label: string; path: string },
  messages: { role: string; content: string }[],
): Promise<string> {
  const data = await graphql<{ askClaudeCode: { answer: string } }>(
    `mutation AskClaudeCode($workspaceId: ID!, $label: String, $path: String, $messages: [ClaudeCodeTurnInput!]!) {
       askClaudeCode(workspaceId: $workspaceId, label: $label, path: $path, messages: $messages) { answer }
     }`,
    { workspaceId, label: page.label, path: page.path, messages: messages.map(({ role, content }) => ({ role, content })) },
  );
  return data.askClaudeCode.answer;
}

export async function fetchClaudeCodeChat(): Promise<ClaudeCodeChatStatus> {
  const data = await graphql<{ claudeCodeChat: ClaudeCodeChatStatus }>('query { claudeCodeChat { available reason connected files } }');
  return data.claudeCodeChat;
}

/** The same of My GPT: whether it is offered, and whether the caller's Codex is connected now. */
export async function fetchCodexChat(): Promise<ClaudeCodeChatStatus> {
  const data = await graphql<{ codexChat: ClaudeCodeChatStatus }>('query { codexChat { available reason connected files } }');
  return data.codexChat;
}

/** Hands the chat to the person's own Codex, "My GPT". */
export async function chooseChatCodex(id: string): Promise<ChatSession> {
  const data = await graphql<{ chooseChatCodex: ChatSession }>(
    `mutation ChooseChatCodex($id: ID!) { chooseChatCodex(id: $id) { ${SESSION_FIELDS} } }`,
    { id },
  );
  return data.chooseChatCodex;
}

/**
 * Hands the chat to the person's own Claude Code, reached through the Orknux
 * channel plugin. Offered only in the local editions; the server refuses it
 * anywhere else.
 */
export async function chooseChatClaudeCode(id: string): Promise<ChatSession> {
  const data = await graphql<{ chooseChatClaudeCode: ChatSession }>(
    `mutation ChooseChatClaudeCode($id: ID!) { chooseChatClaudeCode(id: $id) { ${SESSION_FIELDS} } }`,
    { id },
  );
  return data.chooseChatClaudeCode;
}

/** Reads the chat up to now, which clears the count beside its name. */
export async function markChatRead(id: string): Promise<void> {
  await graphql<{ markChatRead: { id: string } }>('mutation MarkChatRead($id: ID!) { markChatRead(id: $id) { id } }', { id });
}

export async function deleteChat(id: string): Promise<boolean> {
  const data = await graphql<{ deleteChat: boolean }>(
    'mutation DeleteChat($id: ID!) { deleteChat(id: $id) }',
    { id },
  );
  return data.deleteChat;
}

export async function sendChatMessage(id: string, text: string): Promise<ChatAnswer> {
  const data = await graphql<{ sendChatMessage: ChatAnswer }>(
    `mutation SendChatMessage($id: ID!, $text: String!) {
       sendChatMessage(id: $id, text: $text) {
         session { ${SESSION_FIELDS} }
         answer { role content actor takes thinking thinkingMillis at }
         millis inputTokens outputTokens cost
       }
     }`,
    { id, text },
  );
  return data.sendChatMessage;
}

/**
 * One lookup an agent made while answering, as it is watched.
 *
 * `at` is where the call came in the round, counted from nought across every
 * round the answer took, and it is what pairs a result with the call it belongs
 * to. Not the provider's own call id, which the model chooses and which more
 * than one OpenAI-compatible server has sent as an empty string, and not the
 * transcript line's id, which does not exist for a round nobody is recording.
 */
export interface ChatCall {
  at: number;
  tool: string;
  arguments: string;
  /** What came back. Null while the tool has not answered yet. */
  result: string | null;
  /** The page of the item the call named, once it has answered. */
  link?: ItemLink | null;
  /** Whether the tool could not be run at all. Meaningless while running. */
  failed: boolean;
  /**
   * Set on a line that is no call at all: what the agent wrote beside the calls
   * it asked for - its progress - drawn in order among them.
   */
  said?: string;
  /**
   * Set on a line that is no call either: what the model thought after a call,
   * drawn where it thought it rather than added to the section above the calls.
   */
  thought?: string;
  /** How long that round thought, as the server measured it, once the round has ended. */
  thoughtMillis?: number;
  /** Set on a line that is no call either: what the person wrote while the agent was working. */
  person?: string;
  /** Whether the agent has read [person] yet: until then it waits in the inbox for the agent's next step. */
  personRead?: boolean;
  /** What came with [person]: drawn under it in the turn, as a sent message's files are under it. */
  personFiles?: Attachment[];
  /**
   * Set on a line that is a picture a tool drew, as its markdown: drawn where
   * it was drawn among the calls, so a message the person wrote later in the
   * turn is not drawn above a picture that came before it.
   */
  drew?: string;
  /** When the page heard of it, so a question asked during the turn can be put among the calls. */
  seenAt?: number;
}

/** What a streaming send reports as it goes. */
export interface ChatStreamHandlers {
  onChunk: (text: string) => void;
  /**
   * A piece of what the model thought, where it is a model that thinks.
   *
   * Separate from `onChunk` all the way down rather than sorted out here: the
   * server reads it out of a field of its own, or out of the `<think>` block a
   * local server leaves in the content, and hands the two halves over already
   * apart. A screen that had to split them would be a second place to get it
   * wrong, and getting it wrong means the thinking is read aloud.
   */
  onThinking: (text: string) => void;
  /**
   * A round's thinking is over: all of it, and how long the round thought as
   * the server measured it. Sent before whatever the round went on to do, and
   * never for a round that thought nothing.
   */
  onThought?: (text: string, millis: number) => void;
  /** A lookup, the moment the agent makes it and before its tool has run. */
  /**
   * A picture the round drew, as the markdown that shows it.
   *
   * Its own frame rather than part of the answer: the picture is written into
   * the thread the moment it is drawn, and the model is told not to repeat the
   * link - so without this the chat showed a round that talked about a picture
   * and did not show one until the page was reloaded.
   */
  onDrew: (markdown: string) => void;
  /** A file the agent's side put on the chat during this turn; it goes under the answer. */
  onFiled?: (file: Attachment) => void;
  /**
   * A sound the agent is playing to the person, in a voice turn: `audio_play`
   * asked for it, and only the voice panel has speakers queued to put it in.
   */
  onPlay?: (sound: { url: string; filename: string; contentType: string }) => void;
  /** The chat's widgets after the agent changed one, all of them. */
  onWidgets?: (widgets: ChatWidget[]) => void;
  /** What the agent wrote beside the calls it is about to make - how it reports progress. */
  onSaid?: (text: string) => void;
  /** The session the turn is recorded in, as soon as the turn has one. */
  onSession?: (id: string) => void;
  /** The agent has read something the person wrote while it was working. */
  onPersonRead?: (text: string) => void;
  /**
   * My Claude Code has not picked the message up yet (true) - busy elsewhere, or
   * no longer listening - and then that it has (false). Older servers send neither.
   */
  onClaudeCodeUnread?: (unread: boolean) => void;
  /** A question was put in the chat - My Claude Code's `ask` - so its questions are read again. Older servers never send it. */
  onRequested?: () => void;
  /** The chat could not be named by its model, and why - said for a moment, it is not part of the answer. */
  onTitleFailed?: (reason: string) => void;
  /** The chat's model is being asked for a title, which takes a moment after the answer. */
  onTitling?: () => void;
  /** A stream that said it was naming the chat ended without saying the name: nothing is naming it now. */
  onTitlingAbandoned?: () => void;
  /** The chat is named, and what it is called. */
  onTitled?: (title: string) => void;
  /**
   * How far the model has got writing: the tool whose call it is spelling out,
   * or null for its answer, and how many characters have arrived. About once a
   * second, from the moment writing starts until the call is made.
   */
  onWriting?: (writing: Writing) => void;
  /**
   * The turn is waiting out a provider's rate limit before asking again - or,
   * with null, has stopped waiting because something else arrived. Without it
   * a chat sat for minutes showing nothing but the question.
   */
  onWaiting?: (waiting: Waiting | null) => void;
  /** Characters the model has just produced, of any kind: what the live speed is worked out from. */
  onProduced?: (chars: number) => void;
  /** The speed the provider itself measured, heard just before `onDone`; null where it said none. */
  onMeasured?: (perSecond: number | null, promptPerSecond: number | null) => void;
  /** How many tokens of the prompt the server has read so far: what the live eval speed is worked out from. */
  onPromptRead?: (processed: number) => void;
  onCall: (call: { at: number; tool: string; arguments: string }) => void;
  /** And what that lookup gave back. */
  onCalled: (answer: { at: number; result: string; failed: boolean; link: ItemLink | null }) => void;
  /**
   * The chat is being summarised before this turn is sent.
   *
   * A long conversation goes quiet for as long as a model takes to read forty
   * turns, and until this there was nothing on screen to say why — somebody
   * pressed Send and watched nothing happen.
   */
  onCompacting?: () => void;
  /**
   * And what that came to: how many turns were replaced by the summary.
   *
   * Said out loud because compaction *throws messages away*. Doing that
   * silently is the behaviour people remember as the product having lost their
   * conversation.
   */
  onCompacted?: (held: { replaced: number; kept: number; tokens: number; summary: string }) => void;
  /**
   * The answer is complete and saved. Naming the chat may still hold `onDone`
   * back by a model call, so whoever is waiting on the words waits on this.
   * Older servers do not send it.
   */
  onAnswered?: () => void;
  onDone: (spend: ChatSpend) => void;
  onError: (reason: string) => void;
  /**
   * Following a chat found an answer being written, and what follows is it,
   * from its first frame. Only `followChat` hears this. `woken` numbers a turn
   * the server started by itself, for the next wait to start after; an older
   * server says nothing.
   */
  onFollowing?: (woken?: number, turn?: string) => boolean | void;
  /** Which turn this stream carries: the server's id for it, before anything of it is drawn. Older servers never say. */
  onTurn?: (id: string) => void;
}

/**
 * Sends, and reads the answer as the model writes it.
 *
 * Server-sent events over a POST, so `fetch` rather than `EventSource` — which
 * only does GET, and there is a message to send. The session cookie rides along
 * as it does on every other call.
 */
export async function streamChatMessage(
  id: string,
  text: string,
  handlers: ChatStreamHandlers,
  /**
   * What was attached to this message.
   *
   * Sent with it rather than linked afterwards: the model is called during the
   * send, and a picture that arrives after the answer is one the answer could
   * not have seen.
   */
  attachmentIds: string[] = [],
  /**
   * How this turn is given up on part way through.
   *
   * Handed to `fetch` rather than merely watched by the caller, because
   * ignoring an answer is not the same as stopping it: the model goes on
   * writing, the tokens go on being charged for, and the next thing said races
   * a turn that is still in flight. Aborting closes the connection, and the
   * server has been taught to read that as nobody being left to answer — see
   * `ReaderWatch` on the other side of it. Issue #299.
   */
  signal?: AbortSignal,
  /**
   * Whether leaving stops the answer.
   *
   * A voice turn is spoken and gone, so walking away means stop it - the
   * behaviour issue #299 gave voice mode. A text turn is a record kept whether
   * anybody is still reading or not, so leaving no longer loses it (#335); it
   * is written to the history and read back the next time the chat is opened.
   * Pressing Stop stops it either way, through `interruptChat`.
   */
  voice = false,
): Promise<boolean> {
  const response = await fetch(`/api/chats/${id}/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ text, attachmentIds, voice }),
    signal,
  });
  return readToTheEnd(id, response, handlers, signal);
}

/**
 * Stops the answer being written on a chat, when Stop is pressed.
 *
 * A text chat no longer stops just because its reader left - the answer is
 * wanted when the person comes back (#335) - so an intentional stop is a call
 * of its own rather than the side effect of closing the connection. The stream
 * the browser is reading closes on its own once the server puts the interrupted
 * turn back.
 */
/**
 * Writes into the turn being answered, for the agent to read at its next round.
 * False where no turn is running any more - it ended between the press and this
 * arriving - and the message is then to be sent as a turn of its own.
 */
export async function postChatMessageDuringTurn(id: string, text: string, attachmentIds: string[] = []): Promise<boolean> {
  // The files only where there are some, so a message of text alone is the request it always was.
  const data = await graphql<{ postChatMessageDuringTurn: boolean }>(
    attachmentIds.length === 0
      ? `mutation ($id: ID!, $text: String!) { postChatMessageDuringTurn(id: $id, text: $text) }`
      : `mutation ($id: ID!, $text: String!, $files: [ID!]) { postChatMessageDuringTurn(id: $id, text: $text, attachmentIds: $files) }`,
    attachmentIds.length === 0 ? { id, text } : { id, text, files: attachmentIds },
  );
  return data.postChatMessageDuringTurn;
}

/**
 * Send now: takes back what this person wrote into the running turn and the
 * agent has not read yet, answering how many messages went - nought where the
 * agent already has them. Taken back before Stop, so the server does not wake
 * the chat to answer them after the page has sent them as a turn of its own.
 */
export async function takeBackChatMessages(id: string): Promise<number> {
  const data = await graphql<{ takeBackChatMessages: number }>(`mutation ($id: ID!) { takeBackChatMessages(id: $id) }`, { id });
  return data.takeBackChatMessages;
}

export async function interruptChat(id: string): Promise<void> {
  await fetch(`/api/chats/${id}/interrupt`, { method: 'POST', credentials: 'same-origin' });
}

/**
 * Picks up the answer being written on a chat, for a page that has come back
 * to it.
 *
 * Issue #201. A text turn goes on being answered when its page is left (#335),
 * but a page opened while the answer was still being written read the history
 * once, found only the question, and never heard of the answer at all. This
 * asks the server for the answer in flight: where there is one it says
 * `following` and then sends every frame from the first, in the vocabulary a
 * send uses, so the same handlers draw it; where there is none it says `idle`
 * and ends. Resolves to whether there was one.
 *
 * Aborting it only stops reading. Leaving a followed answer never stops it -
 * that is Stop, through `interruptChat`.
 */
export async function followChat(
  id: string,
  handlers: ChatStreamHandlers,
  signal?: AbortSignal,
  /**
   * Wait for the server to start a turn on this chat by itself - a watcher
   * firing, a reminder coming due - rather than answering idle at once.
   */
  wait = false,
  /**
   * With `wait`: the `woken` of the turn followed last, so one the server
   * started and finished between this wait and the last - a reply and a
   * question My Claude Code sent one after the other - is not missed.
   */
  after?: number,
): Promise<boolean> {
  const query = wait ? `?wait=true${after === undefined ? '' : `&after=${after}`}` : '';
  const response = await fetch(`/api/chats/${id}/follow${query}`, { credentials: 'same-origin', signal });
  let following = false;
  await readToTheEnd(id, response, {
    ...handlers,
    onFollowing: (woken, turn) => {
      following = true;
      return handlers.onFollowing?.(woken, turn);
    },
  }, signal, () => following);
  return following;
}

/**
 * Asks for the last answer again, and reads the new one as it is written.
 *
 * No body: nothing is being said. The server takes the answer off the thread,
 * keeps what it said as a take and asks whatever the chat says answers it —
 * which is the model or agent that produced it, unless the picker has been
 * moved since.
 */
export async function regenerateChatAnswer(
  id: string,
  handlers: ChatStreamHandlers,
  /** The same handle a send takes, and stopping this stops the model too. */
  signal?: AbortSignal,
  /** Whether leaving stops it; see `streamChatMessage`. A voice again sets it. */
  voice = false,
): Promise<boolean> {
  const response = await fetch(`/api/chats/${id}/regenerate?voice=${voice}`, {
    method: 'POST',
    credentials: 'same-origin',
    signal,
  });
  return readToTheEnd(id, response, handlers, signal);
}

/**
 * How many times a stream that ended without its last frame is picked up again
 * before the page gives up and reads the history instead.
 */
const REATTACH_ATTEMPTS = 5;

/** The pause before the first attempt; each one after waits that much longer. */
const REATTACH_AFTER_MS = 1_000;

/** Where a reading of one answer has got to, across the streams that carried it. */
interface Heard {
  /** How many of the answer's frames this stream has carried so far. */
  position: number;
  /** How many from the start were already handed on by an earlier stream. */
  skip: number;
  /** Whether `done` or `error` arrived. */
  ended: boolean;
  /** Whether the server said nothing is being written. */
  idle: boolean;
  /**
   * Which turn the first stream said it was carrying. A server started again
   * after a restart answers a cut-off turn afresh, under another id, and its
   * frames are not a replay of the ones drawn - so a re-attach that finds
   * another turn stops here, and the page's wait for a turn the server started
   * by itself picks it up as a new one.
   */
  turn?: string;
  /** Whether a re-attach found a turn other than [turn]. */
  other?: boolean;
}

/** The frames a reader is told about the stream rather than the answer. */
const CONTROL_FRAMES = new Set(['following', 'idle', 'waiting', 'turn']);

/**
 * Reads an answer to its last frame, picking it up again where the stream
 * carrying it was cut.
 *
 * A turn's stream can end before the turn does: a proxy that closes a quiet
 * connection, a network that drops, and - until the server stopped it - the
 * container's own timeout for async requests, which closed every answer that
 * took longer than five and a half minutes. Nothing failed, the reader saw the
 * stream end, and the page went on showing the question until somebody
 * reloaded it. The turn was still being written on the server all along.
 *
 * So a stream that ends without `done` or `error`, or breaks off, is picked up
 * with `/follow`, which replays the answer in flight from its first frame. The
 * frames this reader already handed on are skipped by position - the follow
 * sends them in the same order, from the same list - so no line is drawn twice,
 * and `following` is not passed on again because the page has already drawn
 * the turn it announces. Where the server says `idle`, the turn ended while
 * nobody was reading, and the history is the only place left that holds how.
 *
 * @returns whether the end of the turn was heard. False means it was not - the
 *   server is idle, or the attempts ran out - and the caller should read the
 *   history back rather than trust what is on screen.
 */
async function readToTheEnd(
  id: string,
  first: Response,
  handlers: ChatStreamHandlers,
  signal?: AbortSignal,
  /**
   * Whether a turn was being read when the stream ended. A follow that found
   * nothing - idle, or a wait that ended before anything woke - has nothing to
   * pick up, and whoever opened it decides whether to wait again.
   */
  reading: () => boolean = () => true,
): Promise<boolean> {
  // A refusal is said before the first frame and is not a cut stream.
  if (!first.ok) {
    await read(first, handlers);
    return false;
  }
  /*
   * Naming said and its outcome never heard - a voice stream cut between the
   * two - left "Naming this chat…" on the chat until the page was reloaded.
   */
  let titling = false;
  const given = handlers;
  const outer: ChatStreamHandlers = {
    ...given,
    onTitling: () => {
      titling = true;
      given.onTitling?.();
    },
    onTitled: (title) => {
      titling = false;
      given.onTitled?.(title);
    },
    onTitleFailed: (reason) => {
      titling = false;
      given.onTitleFailed?.(reason);
    },
  };
  try {
    return await readFollowing(id, first, outer, signal, reading);
  } finally {
    if (titling) given.onTitlingAbandoned?.();
  }
}

async function readFollowing(
  id: string,
  first: Response,
  handlers: ChatStreamHandlers,
  signal: AbortSignal | undefined,
  reading: () => boolean,
): Promise<boolean> {
  // Carried across attempts, and kept even where a read breaks off part way.
  const heard: Heard = { position: 0, skip: 0, ended: false, idle: false };
  let response: Response | null = first;
  let quiet = { ...handlers };
  for (let attempt = 0; ; attempt++) {
    if (response !== null) {
      try {
        await read(response, quiet, heard);
        if (heard.ended) return true;
        if (heard.idle || heard.other) return false;
      } catch (cause) {
        if (givenUpOn(cause, signal)) throw cause;
      }
    }
    if (!reading()) return false;
    if (attempt >= REATTACH_ATTEMPTS) return false;
    // Already announced: a re-attach is the same turn, not a new one.
    quiet = { ...handlers, onFollowing: undefined };
    // The follow replays from the first frame; everything up to here is drawn.
    // A replay cut short before it caught up has drawn nothing new.
    heard.skip = Math.max(heard.skip, heard.position);
    heard.position = 0;
    await pause(REATTACH_AFTER_MS * (attempt + 1), signal);
    response = await fetch(`/api/chats/${id}/follow`, { credentials: 'same-origin', signal })
      .then((answer) => (answer.ok ? answer : null))
      .catch((cause: unknown) => {
        if (givenUpOn(cause, signal)) throw cause;
        return null;
      });
  }
}

function givenUpOn(cause: unknown, signal?: AbortSignal): boolean {
  return signal?.aborted === true || (cause instanceof DOMException && cause.name === 'AbortError');
}

/** Waits, and stops waiting the moment the reader is stopped. */
function pause(millis: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Stopped', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, millis);
    function stop() {
      window.clearTimeout(timer);
      reject(new DOMException('Stopped', 'AbortError'));
    }
    signal?.addEventListener('abort', stop, { once: true });
  });
}

/**
 * The answer coming back, frame by frame.
 *
 * Shared by both doors because they differ only in what was sent: what comes
 * back is the same six events either way. The buffering underneath is
 * `readEventStream`'s and is shared further still — the task page follows a
 * running agent through the same reader, and a second copy of that loop is a
 * second place for half a frame to be parsed as a whole one.
 *
 * The vocabulary is the chat's own and is not the task stream's, which says
 * `step` about the same underlying facts. That is deliberate and is written out
 * on the server's `ServerSentEvents`: a task's page follows a durable log it can
 * rejoin at any point, and this follows one answer being composed inside one
 * request. Folding the two sets of names together would mean a reader having to
 * know which endpoint it was talking to in order to know what a frame meant.
 */
async function read(
  response: Response,
  handlers: ChatStreamHandlers,
  heard: Heard = { position: 0, skip: 0, ended: false, idle: false },
): Promise<void> {
  let writingSoFar = 0;
  /** Whether a `waiting` frame is the last thing heard, so the next frame of any other kind ends it. */
  let waitingShown = false;
  await readEventStream(response, (frame) => {
    if (heard.other) return;
    if (frame.event === 'turn') {
      const turn = payloadOf<{ id?: string }>(frame)?.id;
      if (turn === undefined) return;
      if (heard.turn === undefined) {
        heard.turn = turn;
        handlers.onTurn?.(turn);
      }
      else if (heard.turn !== turn) heard.other = true;
      return;
    }
    if (frame.event === 'idle') heard.idle = true;
    if (!CONTROL_FRAMES.has(frame.event)) {
      // Counted before anything else, so a frame drawn before a cut is
      // skipped on the replay whatever it was.
      heard.position++;
      if (heard.position <= heard.skip) return;
      if (frame.event === 'done' || frame.event === 'error') heard.ended = true;
    }
    const payload = payloadOf<{
      text?: string;
      at?: number;
      tool?: string;
      arguments?: string;
      result?: string;
      failed?: boolean;
      /** A `called` frame: the page the call named, or null. */
      link?: ItemLink | null;
      millis?: number;
      thinkingMillis?: number;
      inputTokens?: number;
      outputTokens?: number;
      generatedPerSecond?: number;
      promptPerSecond?: number;
      cost?: number | null;
      reason?: string;
      title?: string;
      markdown?: string;
      url?: string;
      id?: string;
      filename?: string;
      contentType?: string;
      sizeBytes?: number;
      replaced?: number;
      kept?: number;
      tokens?: number;
      summary?: string;
      chars?: number;
      /** A `waiting` frame: the provider's words, how long, and which attempt of how many. */
      why?: string;
      seconds?: number;
      attempt?: number;
      of?: number;
      total?: number;
      cached?: number;
      processed?: number;
      /** A `widgets` frame: the chat's widgets as they now stand. */
      widgets?: ChatWidget[];
      /** A `claudeCodeUnread` frame: whether My Claude Code has yet to pick the message up. */
      unread?: boolean;
      /** A `following` frame for a turn the server started by itself: its number. */
      woken?: number;
      /** A `following` frame: which turn it is, by the id its own `turn` frame says. */
      turn?: string;
    }>(frame);
    if (payload === null) return;

    if (frame.event === 'waiting') {
      waitingShown = true;
      handlers.onWaiting?.({
        why: payload.why ?? '',
        seconds: payload.seconds ?? 0,
        attempt: payload.attempt ?? 1,
        of: payload.of ?? 1,
      });
      return;
    }
    if (waitingShown) {
      waitingShown = false;
      handlers.onWaiting?.(null);
    }

    if (frame.event === 'following') {
      // Turned down: not one more frame of it is handed on, whatever came with this one.
      if (handlers.onFollowing?.(payload.woken, payload.turn) === false) heard.other = true;
    } else if (frame.event === 'chunk' && payload.text !== undefined) {
      handlers.onProduced?.(payload.text.length);
      handlers.onChunk(payload.text);
    } else if (frame.event === 'thinking' && payload.text !== undefined) {
      handlers.onProduced?.(payload.text.length);
      handlers.onThinking(payload.text);
    }
    else if (frame.event === 'thought' && payload.text !== undefined) handlers.onThought?.(payload.text, Number(payload.millis ?? 0));
    else if (frame.event === 'drew' && payload.markdown !== undefined) handlers.onDrew(payload.markdown);
    else if (frame.event === 'play' && payload.url !== undefined) {
      handlers.onPlay?.({ url: payload.url, filename: payload.filename ?? '', contentType: payload.contentType ?? '' });
    }
    else if (frame.event === 'widgets' && Array.isArray(payload.widgets)) {
      handlers.onWidgets?.(payload.widgets.map((one) => ({ ...one, id: String(one.id) })));
    } else if (frame.event === 'filed' && payload.id !== undefined) {
      handlers.onFiled?.({
        id: String(payload.id),
        filename: payload.filename ?? '',
        contentType: payload.contentType ?? 'application/octet-stream',
        sizeBytes: payload.sizeBytes ?? 0,
      });
    }
    else if (frame.event === 'compacting') handlers.onCompacting?.();
    else if (frame.event === 'compacted' && payload.replaced !== undefined) {
      handlers.onCompacted?.({
        replaced: payload.replaced,
        kept: payload.kept ?? 0,
        tokens: payload.tokens ?? 0,
        summary: payload.summary ?? '',
      });
    }
    else if (frame.event === 'said' && payload.text !== undefined) handlers.onSaid?.(payload.text);
    else if (frame.event === 'personRead' && payload.text !== undefined) handlers.onPersonRead?.(payload.text);
    else if (frame.event === 'claudeCodeUnread' && typeof payload.unread === 'boolean') handlers.onClaudeCodeUnread?.(payload.unread);
    else if (frame.event === 'requested') handlers.onRequested?.();
    else if (frame.event === 'titleFailed' && payload.reason !== undefined) handlers.onTitleFailed?.(String(payload.reason));
    else if (frame.event === 'answered') handlers.onAnswered?.();
    else if (frame.event === 'titling') handlers.onTitling?.();
    else if (frame.event === 'titled' && payload.title !== undefined) handlers.onTitled?.(String(payload.title));
    else if (frame.event === 'session' && payload.id !== undefined) handlers.onSession?.(String(payload.id));
    else if (frame.event === 'reading' && payload.total !== undefined) {
      handlers.onPromptRead?.(payload.processed ?? 0);
      handlers.onWriting?.({
        tool: null,
        chars: 0,
        promptTotal: payload.total,
        promptCached: payload.cached ?? 0,
        promptProcessed: payload.processed ?? 0,
      });
    } else if (frame.event === 'writing' && payload.chars !== undefined) {
      // Counted from the start of each call, so a smaller number is a new call rather than a step back.
      handlers.onProduced?.(payload.chars >= writingSoFar ? payload.chars - writingSoFar : payload.chars);
      writingSoFar = payload.chars;
      handlers.onWriting?.({ tool: payload.tool ?? null, chars: payload.chars });
    }
    else if (frame.event === 'call' && payload.at !== undefined) {
      handlers.onCall({
        at: payload.at,
        tool: payload.tool ?? '',
        arguments: payload.arguments ?? '',
      });
    } else if (frame.event === 'called' && payload.at !== undefined) {
      handlers.onCalled({
        at: payload.at,
        result: payload.result ?? '',
        failed: payload.failed === true,
        link: payload.link ?? null,
      });
    } else if (frame.event === 'done') {
      handlers.onMeasured?.(payload.generatedPerSecond ?? null, payload.promptPerSecond ?? null);
      handlers.onDone({
        millis: payload.millis ?? 0,
        thinkingMillis: payload.thinkingMillis ?? 0,
        inputTokens: payload.inputTokens ?? 0,
        outputTokens: payload.outputTokens ?? 0,
        cost: payload.cost ?? null,
      });
    } else if (frame.event === 'error') {
      handlers.onError(payload.reason ?? t('The model could not answer.'));
    }
  });
}

/** 2400 -> "2 seconds", 800 -> "0.8 seconds": what the model thought for. */
export function thinkingTime(millis: number): string {
  if (millis < 1000) return `${(millis / 1000).toFixed(1)} seconds`;
  const seconds = Math.round(millis / 1000);
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  /* Past a minute, "637 seconds" is a sum to do; "10 min 37 s" is a length of time. */
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${seconds % 60} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/**
 * Whether there is anything to say about what a turn cost.
 *
 * Both counts at nought is a provider that reported none - a local server that
 * sends no usage object at all - and printing "0 tokens" under such an answer
 * would be this installation asserting something it does not know. The line is
 * left out instead, which is also what every message loaded from the history
 * gets: the counts belong to the answer as it was given and are not written
 * down.
 *
 * A price with no counts behind it is the exception, and it is a drawn picture.
 * An image model reports no tokens and is billed per picture, so tokens alone
 * left a drawing that cost four cents saying nothing at all about money - the
 * same mistake as printing $0.00, made quietly.
 */
export function spendKnown(spend: ChatSpend): boolean {
  return spend.inputTokens > 0 || spend.outputTokens > 0 || spend.cost !== null;
}

/**
 * "Show all 74,883 characters (~18,721 tokens)": what a folded text holds.
 *
 * Characters alone hid what mattered about a long thought - whether it came near
 * the model's output limit, which is counted in tokens. Estimated, at the four
 * characters to a token the rest of the product budgets with.
 */
export function showAllLabel(text: string): string {
  return `Show all ${text.length.toLocaleString('en-US')} characters (~${tokenCount(Math.round(text.length / 4))} tokens)`;
}

/** What a model is writing right now: a tool's call, or its answer where `tool` is null. */
/** A rate limit being waited out: the provider's words, the wait in seconds, and which attempt of how many. */
export interface Waiting {
  why: string;
  seconds: number;
  attempt: number;
  of: number;
}

export interface Writing {
  tool: string | null;
  chars: number;
  /**
   * Set while the server is still reading the prompt, before anything is
   * written: its length in tokens, how many came from its cache, and how many
   * it has read. Only a llama.cpp provider reports it. Issue #627.
   */
  promptTotal?: number | null;
  promptCached?: number | null;
  promptProcessed?: number | null;
}

/**
 * "Writing orkbox_write… 12,345 chars (~3,086 tokens)".
 *
 * A model putting a file into one call writes for minutes after its thinking
 * ends and before the call exists, and a screen with nothing moving on it in
 * that time reads as a model that has stopped.
 */
export function writingLabel(writing: Writing): string {
  /*
   * "Reading the prompt… 42,610 / 208,324 tokens · 38,000 cached", with "20%" beside it. A long
   * session whose cached prefix no longer matched is read for minutes before a
   * word is written, and this is the only thing that says so.
   */
  if (writing.promptTotal != null && writing.promptProcessed != null) {
    // The percentage is drawn apart, at the right of the card: see readingShare.
    const total = writing.promptTotal;
    const read = tf('Reading the prompt… {read} / {total} tokens', {
      read: tokenCount(writing.promptProcessed),
      total: tokenCount(total),
    });
    return writing.promptCached ? `${read} · ${tf('{cached} cached', { cached: tokenCount(writing.promptCached) })}` : read;
  }
  const what = writing.tool === null ? t('Writing the answer…') : tf('Writing {tool}…', { tool: writing.tool });
  return `${what} ${tokenCount(writing.chars)} chars (~${tokenCount(Math.round(writing.chars / 4))} tokens)`;
}

/**
 * The card's label as its lead - "Reading the prompt…", drawn brighter - and
 * the rest. The lead is empty for anything but reading.
 */
export function writingParts(writing: Writing): { lead: string; rest: string } {
  const whole = writingLabel(writing);
  const lead = t('Reading the prompt…');
  return readingShare(writing) !== null && whole.startsWith(lead)
    ? { lead, rest: whole.slice(lead.length) }
    : { lead: '', rest: whole };
}

/**
 * How far through the prompt llama.cpp is, as a whole percent - drawn at the
 * right end of the card, apart from the counts. Null while nothing is being read.
 */
export function readingShare(writing: Writing): number | null {
  if (writing.promptTotal == null || writing.promptProcessed == null) return null;
  return writing.promptTotal > 0 ? Math.floor((writing.promptProcessed / writing.promptTotal) * 100) : 0;
}

/** 1620 -> "1,620". Grouped, because these run to five figures on a long thread. */
export function tokenCount(tokens: number): string {
  return tokens.toLocaleString('en-US');
}

/**
 * "19,383,678 tokens (16,299,530 cached)", or null on nought - the chat's line
 * and a task's header say what was spent in the same words. Null rather than
 * "0 tokens", because nought also covers a provider that reported no counts.
 */
export function tokensSpent(tokens: number, cached: number): string | null {
  if (tokens === 0) return null;
  return cached > 0
    ? tf('{tokens} tokens ({cached} cached)', { tokens: tokenCount(tokens), cached: tokenCount(cached) })
    : `${tokenCount(tokens)} ${t('tokens')}`;
}

/**
 * 0.00214 -> "$0.0021", and anything under the fourth place said in words.
 *
 * Four places rather than the two the metrics card uses: one answer at ordinary
 * prices is a fraction of a cent, and rounded to cents every line would read
 * $0.00. Below what four places can show it says so rather than printing a zero,
 * which is the same rule as `spendKnown` - the number is small, not nothing.
 */
export function costAmount(cost: number): string {
  if (cost > 0 && cost < 0.0001) return 'under $0.0001';
  /*
   * Cents from a dollar up. Four places are for what one call costs, where
   * $0.00 would hide it; on a total, "$1.5647" was read as fifteen hundred.
   */
  if (cost >= 1) return `$${cost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `$${cost.toFixed(4)}`;
}

/**
 * One thing that can be typed instead of said.
 *
 * Issue #343. The catalogue is the server's rather than this file's, because
 * the chat is not the only place people type: Slack's own slash commands arrive
 * at the server with nothing of the browser about them, and a list written here
 * could be reached from one of the two places it belongs. What the chat adds on
 * top is its own - a new chat, the find box - since a Slack message cannot ask
 * for either.
 */
export interface ChatCommand {
  /** What is typed after the slash. */
  name: string;
  /** One line, as the menu lists it. */
  summary: string;
  /** What to type after it, in words; null where it takes nothing. */
  argument: string | null;
  /** What is worth knowing before pressing it, where anything is. */
  warning: string | null;
}

export async function fetchChatCommands(workspaceId: string): Promise<ChatCommand[]> {
  const data = await graphql<{ chatCommands: ChatCommand[] }>(
    `query ChatCommands($workspaceId: ID!) {
       chatCommands(workspaceId: $workspaceId) { name summary argument warning }
     }`,
    { workspaceId },
  );
  return data.chatCommands;
}

/**
 * Runs one, as the person who typed it.
 *
 * It really does it: `/workflow` starts the workflow, and if that workflow
 * messages somebody it messages them. What comes back is what the underlying
 * tool said, as JSON - this surface decides how to show it.
 */
export async function runChatCommand(
  workspaceId: string,
  name: string,
  argument: string | null,
): Promise<string> {
  const data = await graphql<{ runChatCommand: string }>(
    `mutation RunChatCommand($workspaceId: ID!, $name: String!, $argument: String) {
       runChatCommand(workspaceId: $workspaceId, name: $name, argument: $argument)
     }`,
    { workspaceId, name, argument },
  );
  return data.runChatCommand;
}

/** Where a chat's goal stands. */
export type ChatGoalStatus = 'RUNNING' | 'MET' | 'STOPPED' | 'EXHAUSTED';

/**
 * A chat's goal: its agent works turn after turn until a reviewer judges the
 * condition met. `/goal` in the composer sets, shows and stops it.
 */
export interface ChatGoal {
  id: string;
  goal: string;
  condition: string;
  /** The turn being worked on, or the last one judged. */
  iteration: number;
  maxIterations: number;
  status: ChatGoalStatus;
  /** What the reviewer said last, met or not. */
  lastFeedback: string | null;
  reviewerModelId: string;
}

const GOAL_FIELDS = 'id goal condition iteration maxIterations status lastFeedback reviewerModelId';

/** The chat's newest goal, whatever became of it; null where it never had one. */
export async function fetchChatGoal(chatId: string): Promise<ChatGoal | null> {
  const data = await graphql<{ chatGoal: ChatGoal | null }>(
    `query ChatGoal($chatId: ID!) { chatGoal(chatId: $chatId) { ${GOAL_FIELDS} } }`,
    { chatId },
  );
  return data.chatGoal;
}

/** Sets a goal on the chat, stopping one still running, and wakes it for the first turn. */
export async function startChatGoal(
  chatId: string,
  input: { goal: string; condition: string; maxIterations?: number | null; reviewerModelId?: string | null },
): Promise<ChatGoal> {
  const data = await graphql<{ startChatGoal: ChatGoal }>(
    `mutation StartChatGoal($chatId: ID!, $input: StartChatGoalInput!) {
       startChatGoal(chatId: $chatId, input: $input) { ${GOAL_FIELDS} }
     }`,
    { chatId, input },
  );
  return data.startChatGoal;
}

/** Puts the chat's finished goal away, so its card is no longer drawn; refused while it runs. */
export async function dismissChatGoal(chatId: string): Promise<boolean> {
  const data = await graphql<{ dismissChatGoal: boolean }>(
    `mutation DismissChatGoal($chatId: ID!) { dismissChatGoal(chatId: $chatId) }`,
    { chatId },
  );
  return data.dismissChatGoal;
}

/** Stops the chat's running goal; answers it as it now stands, or null where there was none. */
export async function stopChatGoal(chatId: string): Promise<ChatGoal | null> {
  const data = await graphql<{ stopChatGoal: ChatGoal | null }>(
    `mutation StopChatGoal($chatId: ID!) { stopChatGoal(chatId: $chatId) { ${GOAL_FIELDS} } }`,
    { chatId },
  );
  return data.stopChatGoal;
}

/** Which Claude export format a file held. */
export type ClaudeChatImportFormat = 'CLAUDE_AI' | 'CLAUDE_CODE';

/** Summary of one conversation found inside a Claude export. */
export interface ClaudeChatImportPreview {
  id: string;
  title: string;
  format: ClaudeChatImportFormat;
  messageCount: number;
  updatedAt: string | null;
}

export interface ImportClaudeChatInput {
  workspaceId: string;
  content: string;
  filename?: string;
  conversationIds?: string[];
  agentId?: string;
  modelId?: string;
  claudeCode?: boolean;
}

/** Reads a Claude export (claude.ai JSON/ZIP or Claude Code JSONL) without saving anything. */
export async function previewClaudeChatImport(
  workspaceId: string,
  content: string,
  filename?: string,
): Promise<ClaudeChatImportPreview[]> {
  const data = await graphql<{ claudeChatImportPreview: ClaudeChatImportPreview[] }>(
    `query ClaudeChatImportPreview($workspaceId: ID!, $content: String!, $filename: String) {
       claudeChatImportPreview(workspaceId: $workspaceId, content: $content, filename: $filename) {
         id title format messageCount updatedAt
       }
     }`,
    { workspaceId, content, filename },
  );
  return data.claudeChatImportPreview;
}

/** Imports one or more conversations from a Claude export as new chats owned by the caller. */
export async function importClaudeChats(input: ImportClaudeChatInput): Promise<ChatSession[]> {
  const data = await graphql<{ importClaudeChats: ChatSession[] }>(
    `mutation ImportClaudeChats($input: ImportClaudeChatInput!) {
       importClaudeChats(input: $input) { ${SESSION_FIELDS} }
     }`,
    { input },
  );
  return data.importClaudeChats;
}
