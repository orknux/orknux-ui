import { graphql } from './client';
import type { PageOf } from './client';
import type { SpeechChunking } from '../components/readAloud';
import { saveJson } from './transfer';
import { t } from '../i18n';

export interface Workspace {
  id: string;
  name: string;
  description: string | null;
  /** The roles that open this workspace. Empty means administrators only. */
  roles: WorkspaceRole[];
  /**
   * The roles that also administer it - its name and description, observers on its
   * issues, and moving an issue in or out. A subset of `roles`; empty means
   * installation administrators only.
   */
  adminRoles: WorkspaceRole[];
  /**
   * Whether the signed-in caller administers this workspace. True for an
   * installation administrator everywhere, and it can differ between two
   * workspaces for the same person - which is what the role is for.
   */
  administered: boolean;
  /** Whether the caller may read this workspace's secrets back: administering it, or a role that reads secrets here. */
  readsSecrets: boolean;
  /** Whether this is an admin workspace, whose agents may read other workspaces. Only administrators see one. */
  adminWorkspace: boolean;
  /**
   * The model used for the workspace's own small jobs — naming a chat from what
   * was said. Null means those jobs do not happen.
   */
  companionModelId: string | null;
  /**
   * The model the microphone in a chat speaks to. Null means it is not offered,
   * which is right where there is nothing to transcribe with.
   */
  transcriptionModelId: string | null;
  /**
   * The model that reads an answer aloud. Null means the speaker under one is
   * not offered, which is right where there is nothing to read it with.
   */
  speechModelId: string | null;
  /**
   * The model that draws a picture for the picture button in a chat. Null means
   * the button is not offered, which is right where there is nothing to draw
   * with.
   */
  imageModelId: string | null;
  /** The Jira connection diagrams' Jira shapes read through; null is the Jira plugin's own. */
  diagramJiraConnectionId?: string | null;
  /** How many minutes such a shape's copy is kept before it is read again; null is sixty. */
  diagramFetchMinutes?: number | null;
  /**
   * Above how many tokens a chat here is summarised; null is off, which is
   * where every workspace starts.
   *
   * A conversation that outgrows its model fails on the next turn, naming a
   * limit rather than what to do about it. Above this, everything but the last
   * few turns becomes one summary of itself — and those messages are gone,
   * which is what compacting means.
   */
  compactAfterTokens: number | null;
  /** How long that summary may be, in tokens. */
  compactionSummaryTokens: number | null;
  /** Which model writes it; null uses the one the chat is held with. */
  compactionModelId: string | null;
  /**
   * The model behind the quick chat beside the page. Null means the button is
   * not offered.
   */
  quickChatModelId: string | null;
  /** Whether no model of its own means any chat model the workspace has, rather than none. */
  quickChatModelAny: boolean;
  /** Whether Ask AI is offered here, by the workspace's own model or any chat model. */
  quickChatAvailable: boolean;
  /**
   * The model that suggests how a sentence typed in a chat goes on. Null means
   * nothing is suggested. Issue #649.
   */
  completionModelId: string | null;
  /** Whether having none of its own means the installation's, rather than none. */
  completionModelDefault: boolean;
  /** Whether anything will be suggested here, by its own model or the installation's. */
  completionAvailable: boolean;
  /** How long a chat waits after the last keystroke before asking for a suggestion; the installation's. */
  completionPauseMillis: number;
  /**
   * Whether the quick chat may start things, or only look them up. False by
   * default, including for a workspace that has already chosen a model.
   */
  quickChatMayWrite: boolean;
  /**
   * What agents here are given when they set no share of their own, as a
   * percentage of their model's context window.
   *
   * The middle step of three — an agent's own share, then this, then the
   * built-in allowance. Null means the workspace has decided nothing, which is
   * what every workspace does until somebody sets it, and leaves those agents
   * exactly where they were. An agent with a share of its own never consults it.
   *
   * A percentage rather than a count of tokens because a workspace runs several
   * models at once whose windows differ by an order of magnitude: a share is
   * the only unit that can be stated once here and mean something against all
   * of them. Which is also why it means a different number of tokens on each,
   * and why the form setting it previews against one model at a time.
   */
  defaultMemoryShare: number | null;
  /**
   * How many times a task started here may ask its model before it is stopped.
   *
   * Null means the workspace has decided nothing and the installation's own
   * number is used. Read when a task is created and copied onto it, so this
   * decides what the next task gets.
   */
  taskMaxTurns: number | null;
  /** What a task here gets when the field above is null, so the box can show it. */
  taskMaxTurnsDefault: number;
  /**
   * How many other agents one agent here may ask in one conversation.
   *
   * Null means the workspace has decided nothing and the installation's number
   * applies; zero takes the tool off the table here. Issue #380.
   */
  agentMaxSubagents: number | null;
  maxToolCallsAtOnce: number | null;
  sessionCompactAfterTokens: number | null;
  sessionCompactionKeepTurns: number | null;
  sessionCompactionSummaryTokens: number | null;
  sessionCompactionAttempts: number | null;
  sessionCompactionModelId: string | null;
  /**
   * Whether an agent here may have a built-in tool hidden from it. False, and
   * the agent's Tools list draws those rows fixed while it is. Issue #482.
   */
  unsafeBuiltInTools: boolean;
  /** What an agent here gets when the field above is null, so the box can show it. */
  agentMaxSubagentsDefault: number;
  /** Tool rounds an agent here gets when it has no number of its own; null is the installation's. */
  chatMaxRounds: number | null;
  /** The installation's number, which an empty `chatMaxRounds` falls back to. */
  chatMaxRoundsDefault: number;
  /** How many asked agents an agent may have working at once when it has no number of its own. */
  agentMaxSubagentsAtOnceDefault: number;
  /** Rounds of review a reviewed research here gets; null is the installation's. */
  researchReviewRounds: number | null;
  researchReviewRoundsDefault: number;
  /** Follow-up questions a finished research here suggests; null is the installation's. */
  researchFollowUps: number | null;
  researchFollowUpsDefault: number;
  maxToolCallsAtOnceDefault: number;
  sessionCompactAfterTokensDefault: number;
  sessionCompactionKeepTurnsDefault: number;
  sessionCompactionSummaryTokensDefault: number;
  sessionCompactionAttemptsDefault: number;
  /**
   * What marks a command in a message that starts a run here - `!review`.
   * Orknux's own syntax, because Slack polices `/`. One to three characters,
   * none a letter or a digit. Issue #381.
   */
  /** Null follows the installation's; a workspace may carry its own. Issue #402. */
  commandMarker: string | null;
  /** What marks a command here when the workspace has said nothing: the installation's. */
  commandMarkerDefault: string;
  /**
   * How many seconds one run of a tool or function here may hold its thread,
   * where the tool or function has no timeout of its own.
   *
   * Null means the workspace has decided nothing and the installation's own
   * number is used.
   */
  /**
   * How long one run of this workspace's functions may hold its thread, in
   * seconds. A workflow's step, a condition, a webhook answering - every place
   * a function runs with nobody in particular waiting on it.
   *
   * Null means the workspace has decided nothing and the installation's bound
   * is used. A tool an agent called is bounded by `toolTimeoutSeconds`.
   */
  functionTimeoutSeconds: number | null;
  /** What a run here gets when the field above is null, so the box can show it. */
  functionTimeoutSecondsDefault: number;
  /**
   * And how long a tool an agent called may run for.
   *
   * Its own setting because the wait belongs to somebody: a model is stopped
   * mid-turn until the tool answers and, in a chat, a person is watching it
   * happen.
   */
  toolTimeoutSeconds: number | null;
  toolTimeoutSecondsDefault: number;
  /**
   * How long a pause has to run, after somebody has been talking, before voice
   * mode decides they have finished and sends what it heard.
   *
   * Null means the workspace has decided nothing, which is where every
   * workspace starts, and voice mode uses its own pause. The server holds no
   * default of its own on purpose: what a workspace that has decided nothing
   * gets belongs to `VoiceMode`, which is the half that can judge it, and a
   * second copy of that number on the server would be the two drifting apart.
   */
  voicePauseEndsTurnMs: number | null;
  /**
   * How far above the room's own noise a sound has to stand to count as a
   * voice, as a percentage — 300 is three times the room.
   *
   * Lower is more sensitive. Null means the workspace has decided nothing.
   */
  voiceSpeechOverRoomPercent: number | null;
  /**
   * How long an open microphone stays open when nothing else has ended the
   * turn.
   *
   * A fuse rather than a limit on how much anybody may say: the pause above is
   * what ends a turn. Null means the workspace has decided nothing.
   */
  voiceUnattendedMicrophoneMs: number | null;
  /**
   * How long somebody keeps talking over the answer before it stops; 0 is off.
   *
   * Issue #342. Null means the workspace has decided nothing and voice mode
   * uses its own number.
   */
  voiceBargeInMs: number | null;
  /** Whether talking while the model thinks stops it too; null is the default, on. */
  voiceBargeInWhileThinking: boolean | null;
  /**
   * Where an answer is cut before it is handed to the speech model.
   *
   * A value rather than a null, unlike the three above: those store a departure
   * from a number this half owns, and this stores one of three named things to
   * ask for. 'SENTENCE' unless somebody says otherwise, and `readAloud` is what
   * each of them means.
   */
  voiceSpeechChunking: SpeechChunking;
  /** Whether this workspace's chats show when each message was sent. */
  chatShowTimestamps: boolean;
  /** Whether this workspace's chats hide the voice mode button. */
  voiceButtonHidden: boolean;
  /** Whether a chat timer sounds when it ends, unless the agent chose otherwise for it. */
  widgetTimerSound: boolean;
  /** Whether a session page shows what the session has cost. */
  sessionCostShown: boolean;
}

const WORKSPACE_FIELDS =
  'id name description roles { id name } adminRoles { id name } administered readsSecrets adminWorkspace ' +
  'companionModelId transcriptionModelId speechModelId imageModelId diagramJiraConnectionId diagramFetchMinutes quickChatModelId quickChatModelAny quickChatAvailable quickChatMayWrite ' +
  'completionModelId completionModelDefault completionAvailable completionPauseMillis ' +
  'compactAfterTokens compactionSummaryTokens compactionModelId ' +
  'defaultMemoryShare taskMaxTurns taskMaxTurnsDefault agentMaxSubagents agentMaxSubagentsDefault agentMaxSubagentsAtOnceDefault chatMaxRounds chatMaxRoundsDefault researchReviewRounds researchReviewRoundsDefault researchFollowUps researchFollowUpsDefault maxToolCallsAtOnce maxToolCallsAtOnceDefault sessionCompactAfterTokens sessionCompactAfterTokensDefault sessionCompactionKeepTurns sessionCompactionKeepTurnsDefault sessionCompactionSummaryTokens sessionCompactionSummaryTokensDefault sessionCompactionAttempts sessionCompactionAttemptsDefault sessionCompactionModelId unsafeBuiltInTools commandMarker commandMarkerDefault ' +
  'functionTimeoutSeconds functionTimeoutSecondsDefault toolTimeoutSeconds toolTimeoutSecondsDefault ' +
  'voicePauseEndsTurnMs voiceSpeechOverRoomPercent voiceUnattendedMicrophoneMs voiceBargeInMs voiceBargeInWhileThinking ' +
  'voiceSpeechChunking chatShowTimestamps voiceButtonHidden widgetTimerSound sessionCostShown';

/** Just enough of a role to name it where a workspace lists what opens it. */
export interface WorkspaceRole {
  id: string;
  name: string;
}

export async function fetchWorkspace(id: string): Promise<Workspace | null> {
  const data = await graphql<{ workspace: Workspace | null }>(
    `query Workspace($id: ID!) { workspace(id: $id) { ${WORKSPACE_FIELDS} } }`,
    { id },
  );
  return data.workspace;
}

/**
 * Whether this workspace's agents may have a built-in tool hidden. Issue #482.
 *
 * Off is what almost everybody should keep: the tools Orknux brings are what
 * the product is built on, and an agent missing one behaves in ways this
 * product cannot stand behind. What this opens is the ability to switch those
 * rows, never the switching itself.
 */
export async function setWorkspaceUnsafeBuiltInTools(workspaceId: string, allowed: boolean): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceUnsafeBuiltInTools: Workspace }>(
    `mutation ($workspaceId: ID!, $allowed: Boolean!) {
       setWorkspaceUnsafeBuiltInTools(workspaceId: $workspaceId, allowed: $allowed) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, allowed },
  );
  return data.setWorkspaceUnsafeBuiltInTools;
}

/** Null clears it, which switches those jobs off rather than falling back. */
export async function setWorkspaceCompanionModel(workspaceId: string, modelId: string | null): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceCompanionModel: Workspace }>(
    `mutation SetWorkspaceCompanionModel($workspaceId: ID!, $modelId: ID) {
       setWorkspaceCompanionModel(workspaceId: $workspaceId, modelId: $modelId) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, modelId },
  );
  return data.setWorkspaceCompanionModel;
}

/** Chooses the model the workspace hears with; null takes the microphone away. */
export async function setWorkspaceTranscriptionModel(
  workspaceId: string,
  modelId: string | null,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceTranscriptionModel: Workspace }>(
    `mutation SetWorkspaceTranscriptionModel($workspaceId: ID!, $modelId: ID) {
       setWorkspaceTranscriptionModel(workspaceId: $workspaceId, modelId: $modelId) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, modelId },
  );
  return data.setWorkspaceTranscriptionModel;
}

/** Chooses the model the workspace speaks with; null takes the speaker away. */
export async function setWorkspaceSpeechModel(
  workspaceId: string,
  modelId: string | null,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceSpeechModel: Workspace }>(
    `mutation SetWorkspaceSpeechModel($workspaceId: ID!, $modelId: ID) {
       setWorkspaceSpeechModel(workspaceId: $workspaceId, modelId: $modelId) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, modelId },
  );
  return data.setWorkspaceSpeechModel;
}

/**
 * When a chat is summarised, how short the summary has to be, and what writes
 * it.
 *
 * One call for the three because they are one decision: a threshold with no
 * summariser does nothing, and a summariser with no threshold is never called.
 * A null `afterTokens` turns compaction off.
 */
export async function setWorkspaceCompaction(
  workspaceId: string,
  afterTokens: number | null,
  summaryTokens: number | null,
  modelId: string | null,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceCompaction: Workspace }>(
    `mutation SetWorkspaceCompaction(
       $workspaceId: ID!, $afterTokens: Int, $summaryTokens: Int, $modelId: ID
     ) {
       setWorkspaceCompaction(
         workspaceId: $workspaceId, afterTokens: $afterTokens,
         summaryTokens: $summaryTokens, modelId: $modelId
       ) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, afterTokens, summaryTokens, modelId },
  );
  return data.setWorkspaceCompaction;
}

/** Chooses the model the workspace draws with; null takes the picture button away. */
export async function setWorkspaceImageModel(
  workspaceId: string,
  modelId: string | null,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceImageModel: Workspace }>(
    `mutation SetWorkspaceImageModel($workspaceId: ID!, $modelId: ID) {
       setWorkspaceImageModel(workspaceId: $workspaceId, modelId: $modelId) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, modelId },
  );
  return data.setWorkspaceImageModel;
}

/** Chooses what diagrams' code and Jira shapes read through, and how long a copy is kept; null minutes is sixty. */
export async function setWorkspaceDiagramSources(workspaceId: string, jiraConnectionId: string | null, fetchMinutes: number | null): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceDiagramSources: Workspace }>(
    `mutation SetWorkspaceDiagramSources($workspaceId: ID!, $jiraConnectionId: ID, $fetchMinutes: Int) {
       setWorkspaceDiagramSources(workspaceId: $workspaceId, jiraConnectionId: $jiraConnectionId, fetchMinutes: $fetchMinutes) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, jiraConnectionId, fetchMinutes },
  );
  return data.setWorkspaceDiagramSources;
}

/** Chooses the model behind the quick chat; null takes the button away, and useAny hands it to any chat model. */
export async function setWorkspaceQuickChatModel(
  workspaceId: string,
  modelId: string | null,
  useAny = false,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceQuickChatModel: Workspace }>(
    `mutation SetWorkspaceQuickChatModel($workspaceId: ID!, $modelId: ID, $useAny: Boolean) {
       setWorkspaceQuickChatModel(workspaceId: $workspaceId, modelId: $modelId, useAny: $useAny) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, modelId, useAny },
  );
  return data.setWorkspaceQuickChatModel;
}

/** Chooses the model that suggests how a sentence typed in a chat goes on; null turns suggestions off. */
export async function setWorkspaceCompletionModel(
  workspaceId: string,
  modelId: string | null,
  useDefault = false,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceCompletionModel: Workspace }>(
    `mutation SetWorkspaceCompletionModel($workspaceId: ID!, $modelId: ID, $useDefault: Boolean) {
       setWorkspaceCompletionModel(workspaceId: $workspaceId, modelId: $modelId, useDefault: $useDefault) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, modelId, useDefault },
  );
  return data.setWorkspaceCompletionModel;
}

/** Whether the quick chat may start things, or only look them up. */
/**
 * Whether this workspace's chats show when each message was sent.
 *
 * A display choice, per workspace rather than per person, so a chat two people
 * open reads the same. Issue #323.
 */
export async function setWorkspaceChatTimestamps(
  workspaceId: string,
  shown: boolean,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceChatTimestamps: Workspace }>(
    `mutation SetWorkspaceChatTimestamps($workspaceId: ID!, $shown: Boolean!) {
       setWorkspaceChatTimestamps(workspaceId: $workspaceId, shown: $shown) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, shown },
  );
  return data.setWorkspaceChatTimestamps;
}

/** Whether this workspace's chats hide the voice mode button. */
export async function setWorkspaceVoiceButtonHidden(workspaceId: string, hidden: boolean): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceVoiceButtonHidden: Workspace }>(
    `mutation SetWorkspaceVoiceButtonHidden($workspaceId: ID!, $hidden: Boolean!) {
       setWorkspaceVoiceButtonHidden(workspaceId: $workspaceId, hidden: $hidden) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, hidden },
  );
  return data.setWorkspaceVoiceButtonHidden;
}

/** Whether this workspace's session pages show what a session has cost. */
export async function setWorkspaceSessionCostShown(workspaceId: string, shown: boolean): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceSessionCostShown: Workspace }>(
    `mutation SetWorkspaceSessionCostShown($workspaceId: ID!, $shown: Boolean!) {
       setWorkspaceSessionCostShown(workspaceId: $workspaceId, shown: $shown) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, shown },
  );
  return data.setWorkspaceSessionCostShown;
}

/** Whether this workspace's chat timers sound when they end. */
export async function setWorkspaceWidgetTimerSound(workspaceId: string, sound: boolean): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceWidgetTimerSound: Workspace }>(
    `mutation SetWorkspaceWidgetTimerSound($workspaceId: ID!, $sound: Boolean!) {
       setWorkspaceWidgetTimerSound(workspaceId: $workspaceId, sound: $sound) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, sound },
  );
  return data.setWorkspaceWidgetTimerSound;
}

export async function setWorkspaceQuickChatWrites(
  workspaceId: string,
  allowed: boolean,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceQuickChatWrites: Workspace }>(
    `mutation SetWorkspaceQuickChatWrites($workspaceId: ID!, $allowed: Boolean!) {
       setWorkspaceQuickChatWrites(workspaceId: $workspaceId, allowed: $allowed) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, allowed },
  );
  return data.setWorkspaceQuickChatWrites;
}

/**
 * What agents here fall back to when they set no share of their own.
 *
 * Null clears it, which puts every agent that sets nothing back on the built-in
 * allowance rather than leaving them on the last value — the same rule the
 * agent's own share follows, and what lets a slider offer the default as a
 * position to drag back to.
 *
 * Only the bounds refuse it, and they refuse it in the same sentence the agent
 * form is refused with, from the same calculation on the server. Nothing that
 * needs a model is checked, because a default is tied to none: refusing one
 * because the smallest model in the workspace could not give it would refuse a
 * setting that is right for every other model in it.
 */
export async function setWorkspaceDefaultMemoryShare(
  workspaceId: string,
  share: number | null,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceDefaultMemoryShare: Workspace }>(
    `mutation SetWorkspaceDefaultMemoryShare($workspaceId: ID!, $share: Int) {
       setWorkspaceDefaultMemoryShare(workspaceId: $workspaceId, share: $share) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, share },
  );
  return data.setWorkspaceDefaultMemoryShare;
}

/** Null clears it, which puts the workspace back on the installation's number. */
export async function setWorkspaceTaskMaxTurns(
  workspaceId: string,
  turns: number | null,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceTaskMaxTurns: Workspace }>(
    `mutation SetWorkspaceTaskMaxTurns($workspaceId: ID!, $turns: Int) {
       setWorkspaceTaskMaxTurns(workspaceId: $workspaceId, turns: $turns) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, turns },
  );
  return data.setWorkspaceTaskMaxTurns;
}

/** Null clears it, which puts the workspace back on the installation's number. Issue #380. */
export async function setWorkspaceSessionCompaction(
  workspaceId: string,
  afterTokens: number | null,
  keepTurns: number | null,
  summaryTokens: number | null,
  attempts: number | null,
  modelId: string | null,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceSessionCompaction: Workspace }>(
    `mutation SetWorkspaceSessionCompaction($workspaceId: ID!, $afterTokens: Int, $keepTurns: Int,
                                           $summaryTokens: Int, $attempts: Int, $modelId: ID) {
       setWorkspaceSessionCompaction(workspaceId: $workspaceId, afterTokens: $afterTokens,
                                     keepTurns: $keepTurns, summaryTokens: $summaryTokens,
                                     attempts: $attempts, modelId: $modelId) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, afterTokens, keepTurns, summaryTokens, attempts, modelId },
  );
  return data.setWorkspaceSessionCompaction;
}

export async function setWorkspaceMaxToolCallsAtOnce(
  workspaceId: string,
  count: number | null,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceMaxToolCallsAtOnce: Workspace }>(
    `mutation SetWorkspaceMaxToolCallsAtOnce($workspaceId: ID!, $count: Int) {
       setWorkspaceMaxToolCallsAtOnce(workspaceId: $workspaceId, count: $count) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, count },
  );
  return data.setWorkspaceMaxToolCallsAtOnce;
}

export async function setWorkspaceChatMaxRounds(workspaceId: string, count: number | null): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceChatMaxRounds: Workspace }>(
    `mutation SetWorkspaceChatMaxRounds($workspaceId: ID!, $count: Int) {
       setWorkspaceChatMaxRounds(workspaceId: $workspaceId, count: $count) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, count },
  );
  return data.setWorkspaceChatMaxRounds;
}

export async function setWorkspaceResearchReviewRounds(workspaceId: string, count: number | null): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceResearchReviewRounds: Workspace }>(
    `mutation SetWorkspaceResearchReviewRounds($workspaceId: ID!, $count: Int) {
       setWorkspaceResearchReviewRounds(workspaceId: $workspaceId, count: $count) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, count },
  );
  return data.setWorkspaceResearchReviewRounds;
}

export async function setWorkspaceResearchFollowUps(workspaceId: string, count: number | null): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceResearchFollowUps: Workspace }>(
    `mutation SetWorkspaceResearchFollowUps($workspaceId: ID!, $count: Int) {
       setWorkspaceResearchFollowUps(workspaceId: $workspaceId, count: $count) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, count },
  );
  return data.setWorkspaceResearchFollowUps;
}

export async function setWorkspaceAgentMaxSubagents(
  workspaceId: string,
  count: number | null,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceAgentMaxSubagents: Workspace }>(
    `mutation SetWorkspaceAgentMaxSubagents($workspaceId: ID!, $count: Int) {
       setWorkspaceAgentMaxSubagents(workspaceId: $workspaceId, count: $count) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, count },
  );
  return data.setWorkspaceAgentMaxSubagents;
}

/** One to three characters, none a letter, a digit or a space; refused otherwise. Issue #381. */
/** Null (or empty) clears it, so the workspace follows the installation's. Issue #402. */
export async function setWorkspaceCommandMarker(workspaceId: string, marker: string | null): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceCommandMarker: Workspace }>(
    `mutation SetWorkspaceCommandMarker($workspaceId: ID!, $marker: String) {
       setWorkspaceCommandMarker(workspaceId: $workspaceId, marker: $marker) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, marker },
  );
  return data.setWorkspaceCommandMarker;
}

/** Null clears it, which puts the workspace back on the installation's number. */
export async function setWorkspaceFunctionTimeout(
  workspaceId: string,
  seconds: number | null,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceFunctionTimeout: Workspace }>(
    `mutation SetFunctionTimeout($workspaceId: ID!, $seconds: Int) {
       setWorkspaceFunctionTimeout(workspaceId: $workspaceId, seconds: $seconds) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, seconds },
  );
  return data.setWorkspaceFunctionTimeout;
}

/** The same, for a tool an agent called - a different wait, and its own number. */
export async function setWorkspaceToolTimeout(
  workspaceId: string,
  seconds: number | null,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceToolTimeout: Workspace }>(
    `mutation SetToolTimeout($workspaceId: ID!, $seconds: Int) {
       setWorkspaceToolTimeout(workspaceId: $workspaceId, seconds: $seconds) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, seconds },
  );
  return data.setWorkspaceToolTimeout;
}

/**
 * How voice mode decides somebody has finished talking, here.
 *
 * All three are stated on every call and null clears one, which puts it back on
 * voice mode's own value rather than leaving it on whatever was set last — the
 * same rule `setWorkspaceDefaultMemoryShare` follows, and what lets a form
 * offer "the default" as a thing to choose rather than a thing to remember.
 *
 * The units are the interface's own — milliseconds and a percentage — because
 * nothing converts at the boundary. Seconds and minutes are what a person
 * setting this is thinking in, and that translation happens on the one form
 * that shows them; see `WorkspaceSettingsPage`.
 *
 * Each is refused outside its bounds with a sentence naming what is allowed.
 * Those bounds live on the server and nowhere else: a copy here would be a
 * second opinion about what may be saved, and the refusal is what this form
 * prints either way.
 */
export async function setWorkspaceVoiceTurnTaking(
  workspaceId: string,
  pauseEndsTurnMs: number | null,
  speechOverRoomPercent: number | null,
  unattendedMicrophoneMs: number | null,
  /** How long somebody talks over the answer before it stops; 0 is off. #342. */
  bargeInMs: number | null,
  /** Whether talking while the model thinks stops it too; null is the default, on. */
  bargeInWhileThinking: boolean | null,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceVoiceTurnTaking: Workspace }>(
    `mutation SetWorkspaceVoiceTurnTaking(
       $workspaceId: ID!
       $pauseEndsTurnMs: Int
       $speechOverRoomPercent: Int
       $unattendedMicrophoneMs: Int
       $bargeInMs: Int
       $bargeInWhileThinking: Boolean
     ) {
       setWorkspaceVoiceTurnTaking(
         workspaceId: $workspaceId
         pauseEndsTurnMs: $pauseEndsTurnMs
         speechOverRoomPercent: $speechOverRoomPercent
         unattendedMicrophoneMs: $unattendedMicrophoneMs
         bargeInMs: $bargeInMs
         bargeInWhileThinking: $bargeInWhileThinking
       ) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, pauseEndsTurnMs, speechOverRoomPercent, unattendedMicrophoneMs, bargeInMs, bargeInWhileThinking },
  );
  return data.setWorkspaceVoiceTurnTaking;
}

/**
 * Where an answer is cut for the speech model here.
 *
 * Its own call rather than a fourth argument above, although the Voice card
 * draws both and saves them with one press: turn-taking is three numbers that
 * are one decision about the half of a turn somebody else is talking, and this
 * is about the half the model is. Nothing to clear - one of the three is always
 * chosen, and the one that is chosen by default is on the list by name.
 */
export async function setWorkspaceVoiceSpeechChunking(
  workspaceId: string,
  chunking: SpeechChunking,
): Promise<Workspace> {
  const data = await graphql<{ setWorkspaceVoiceSpeechChunking: Workspace }>(
    `mutation SetWorkspaceVoiceSpeechChunking($workspaceId: ID!, $chunking: SpeechChunking!) {
       setWorkspaceVoiceSpeechChunking(workspaceId: $workspaceId, chunking: $chunking) { ${WORKSPACE_FIELDS} }
     }`,
    { workspaceId, chunking },
  );
  return data.setWorkspaceVoiceSpeechChunking;
}

export type WorkspaceOperationType = 'ADD' | 'REMOVE' | 'RENAME';

export type ActivityCategory = 'WORKSPACE' | 'WORKFLOW' | 'AGENT' | 'INTEGRATION';

export interface WorkspaceAuditEntry {
  id: string;
  workspaceId: string;
  category: ActivityCategory;
  /** Ready to show: "Workspace backend created". */
  message: string;
  oldWorkspaceName: string | null;
  newWorkspaceName: string | null;
  operationType: WorkspaceOperationType;
  /** ISO-8601 offset date-time. */
  date: string;
  userId: string;
}

const WORKSPACES_QUERY = `
  query Workspaces($page: Int!, $size: Int!, $order: String, $ascending: Boolean) {
    workspaces(page: $page, size: $size, order: $order, ascending: $ascending) {
      content { ${WORKSPACE_FIELDS} }
      page
      size
      totalElements
      totalPages
    }
  }
`;

const AUDIT_QUERY = `
  query WorkspaceAudit(
    $page: Int!
    $size: Int!
    $search: String
    $category: WorkspaceAuditCategory
    $userId: String
    $days: Int
    $order: String
    $ascending: Boolean
  ) {
    workspaceAudit(
      page: $page
      size: $size
      search: $search
      category: $category
      userId: $userId
      days: $days
      order: $order
      ascending: $ascending
    ) {
      content { id workspaceId category message oldWorkspaceName newWorkspaceName operationType date userId }
      page
      size
      totalElements
      totalPages
    }
  }
`;

const CREATE_WORKSPACE_MUTATION = `
  mutation CreateWorkspace($input: CreateWorkspaceInput!) {
    createWorkspace(input: $input) {
      id
      name
      description
    }
  }
`;

export interface NewWorkspace {
  name: string;
  description?: string;
}

/**
 * What copying a workspace came to. Issue #408.
 *
 * Said in full rather than as a count: a copy that quietly lost three agents
 * would be worse than one that refused, so what could not be carried is named
 * and so is every variable somebody has to go and set.
 */
export interface WorkspaceCopy {
  workspace: Workspace;
  carried: { kind: string; count: number }[];
  variablesToSet: string[];
  /** Connections, model providers and MCP servers that came without their credentials. */
  credentialsToSet: string[];
  problems: string[];
}

/** One moment of a copy: the kind under way, how far into it, and overall. Issue #572. */
export interface WorkspaceCopyProgress {
  kind: string;
  done: number;
  total: number;
  overallDone: number;
  overallTotal: number;
}

/** How far a copy started under this key has got, or null where none is running. Issue #572. */
export async function fetchWorkspaceCopyProgress(key: string): Promise<WorkspaceCopyProgress | null> {
  const data = await graphql<{ workspaceCopyProgress: WorkspaceCopyProgress | null }>(
    `query WorkspaceCopyProgress($key: String!) {
       workspaceCopyProgress(key: $key) { kind done total overallDone overallTotal }
     }`,
    { key },
  );
  return data.workspaceCopyProgress;
}

/**
 * Copies a whole workspace into a new one. Issue #408.
 *
 * `progressKey` is made up by the caller, which reads how far the copy has got
 * under it with [fetchWorkspaceCopyProgress] while this is still waiting. #572.
 */
/** What a workspace copy may carry, each a switch in the copy dialog. */
export type WorkspaceCopyPart =
  | 'CONNECTIONS'
  | 'MCP_SERVERS'
  | 'MODELS'
  | 'VARIABLES'
  | 'MEMORIES'
  | 'OBJECTS'
  | 'FUNCTIONS'
  | 'CONDITIONS'
  | 'TOOLS'
  | 'SKILLS'
  | 'ACTIONS'
  | 'AGENTS'
  | 'TRIGGERS'
  | 'WORKFLOWS'
  | 'FEEDS'
  | 'CHATS';

/** Copies a workspace; `parts` left out copies everything. */
export async function duplicateWorkspace(
  id: string,
  name: string | null,
  progressKey?: string,
  parts?: WorkspaceCopyPart[],
): Promise<WorkspaceCopy> {
  const data = await graphql<{ duplicateWorkspace: WorkspaceCopy }>(
    `mutation DuplicateWorkspace($id: ID!, $name: String, $progressKey: String, $parts: [WorkspaceCopyPart!]) {
       duplicateWorkspace(id: $id, name: $name, progressKey: $progressKey, parts: $parts) {
         workspace { id name description }
         carried { kind count }
         variablesToSet
         credentialsToSet
         problems
       }
     }`,
    { id, name, progressKey: progressKey ?? null, parts: parts ?? null },
  );
  return data.duplicateWorkspace;
}

/**
 * Downloads a whole workspace as one file. Issue #590.
 *
 * Fetched rather than linked, so a refusal is said on the page instead of
 * being saved as a file of its own; the name is the one the server gave it.
 */
export async function downloadWorkspaceExport(id: string, parts?: WorkspaceCopyPart[], password?: string): Promise<void> {
  // Left out, the server writes what an export held before it could be chosen.
  const query = parts === undefined ? '' : `?parts=${parts.join(',')}`;
  // With a password the credentials come too, sealed with it - asked for in a body, never in the address.
  const answer =
    password === undefined
      ? await fetch(`/api/workspaces/${id}/export${query}`, { credentials: 'include' })
      : await fetch(`/api/workspaces/${id}/export`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ parts: parts ?? null, password }),
        });
  if (!answer.ok) {
    const said = (await answer.json().catch(() => null)) as { error?: string } | null;
    throw new Error(said?.error ?? t('That workspace could not be exported.'));
  }
  const disposition = answer.headers.get('Content-Disposition') ?? '';
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename="([^"]+)"/i.exec(disposition)?.[1];
  const fileName = encoded !== undefined ? decodeURIComponent(encoded) : plain ?? `workspace-${id}.orkx-workspace.json`;
  saveJson(fileName, await answer.text());
}

/**
 * Brings a workspace file in as a new workspace. Issue #590.
 *
 * Answers what a duplicate answers, and reports its progress under
 * `progressKey` the same way.
 */
export async function importWorkspace(content: string, name: string | null, progressKey?: string, password?: string): Promise<WorkspaceCopy> {
  const data = await graphql<{ importWorkspace: WorkspaceCopy }>(
    `mutation ImportWorkspace($content: String!, $name: String, $progressKey: String, $password: String) {
       importWorkspace(content: $content, name: $name, progressKey: $progressKey, password: $password) {
         workspace { id name description }
         carried { kind count }
         variablesToSet
         credentialsToSet
         problems
       }
     }`,
    { content, name, progressKey: progressKey ?? null, password: password ?? null },
  );
  return data.importWorkspace;
}

export async function createWorkspace(input: NewWorkspace): Promise<Workspace> {
  const data = await graphql<{ createWorkspace: Workspace }>(CREATE_WORKSPACE_MUTATION, { input });
  return data.createWorkspace;
}

const UPDATE_WORKSPACE_MUTATION = `
  mutation UpdateWorkspace($id: ID!, $input: UpdateWorkspaceInput!) {
    updateWorkspace(id: $id, input: $input) { ${WORKSPACE_FIELDS} }
  }
`;

export interface WorkspaceSettings {
  name: string;
  description?: string;
  /** The roles that open it. Omitted leaves them alone; empty means administrators only. */
  roleIds?: string[];
  /**
   * Which of those also administer it. Omitted leaves them alone; empty means
   * installation administrators only. Only an installation administrator may
   * change either list, so the workspace-side form omits both.
   */
  adminRoleIds?: string[];
}

export async function updateWorkspace(id: string, input: WorkspaceSettings): Promise<Workspace> {
  const data = await graphql<{ updateWorkspace: Workspace }>(UPDATE_WORKSPACE_MUTATION, { id, input });
  return data.updateWorkspace;
}

const DELETE_WORKSPACE_MUTATION = `
  mutation DeleteWorkspace($id: ID!) {
    deleteWorkspace(id: $id)
  }
`;

/** Resolves to false when the workspace was already gone. */
export async function deleteWorkspace(id: string): Promise<boolean> {
  const data = await graphql<{ deleteWorkspace: boolean }>(DELETE_WORKSPACE_MUTATION, { id });
  return data.deleteWorkspace;
}

/** `page` is 0-based, matching the server. */
/** What the admin list can be put in the order of; see `WORKSPACE_ORDERS` on the server. */
export type WorkspaceOrder = 'NAME' | 'DESCRIPTION';

export async function fetchWorkspaces(
  page: number,
  size: number,
  order: WorkspaceOrder = 'NAME',
  ascending = true,
): Promise<PageOf<Workspace>> {
  const data = await graphql<{ workspaces: PageOf<Workspace> }>(WORKSPACES_QUERY, {
    page,
    size,
    order,
    ascending,
  });
  return data.workspaces;
}

export interface AuditFilters {
  search?: string;
  category?: ActivityCategory;
  userId?: string;
  /** Only entries from the last N days; omit for all time. */
  days?: number;
  /** Which column the feed is in the order of; the same three the workspace's own has. */
  order?: 'ACTION' | 'USER' | 'AT';
  ascending?: boolean;
}

export async function fetchWorkspaceAudit(
  page: number,
  size: number,
  filters: AuditFilters = {},
): Promise<PageOf<WorkspaceAuditEntry>> {
  const data = await graphql<{ workspaceAudit: PageOf<WorkspaceAuditEntry> }>(AUDIT_QUERY, {
    page,
    size,
    search: filters.search ?? null,
    category: filters.category ?? null,
    userId: filters.userId ?? null,
    days: filters.days ?? null,
    order: filters.order ?? 'AT',
    // Newest first unless somebody asked otherwise, which is what a log is.
    ascending: filters.ascending ?? false,
  });
  return data.workspaceAudit;
}

const AUDIT_USERS_QUERY = `
  query AuditUsers {
    auditUsers
  }
`;

export async function fetchAuditUsers(): Promise<string[]> {
  const data = await graphql<{ auditUsers: string[] }>(AUDIT_USERS_QUERY, {});
  return data.auditUsers;
}

/** What somebody may do in one workspace: work in it, or also change its settings. */
export type WorkspaceMemberRole = 'USER' | 'ADMIN';

export interface WorkspaceMember {
  username: string;
  displayName: string;
  userType: string;
  /** The roles that open this workspace for them, by name. */
  through: string[];
  role: WorkspaceMemberRole;
  /** An installation administrator: administers everywhere, and is not changed here. */
  fixed: boolean;
  /** Removed from this workspace although a role of theirs opens it; their roles and other workspaces are untouched. */
  excluded: boolean;
}

const MEMBER_FIELDS = 'username displayName userType through role fixed excluded';

export async function fetchWorkspaceMembers(workspaceId: string): Promise<WorkspaceMember[]> {
  const data = await graphql<{ workspaceMembers: WorkspaceMember[] }>(
    `query WorkspaceMembers($workspaceId: ID!) { workspaceMembers(workspaceId: $workspaceId) { ${MEMBER_FIELDS} } }`,
    { workspaceId },
  );
  return data.workspaceMembers;
}

export async function setWorkspaceMemberRole(
  workspaceId: string,
  username: string,
  role: WorkspaceMemberRole,
): Promise<WorkspaceMember> {
  const data = await graphql<{ setWorkspaceMemberRole: WorkspaceMember }>(
    `mutation SetWorkspaceMemberRole($workspaceId: ID!, $username: String!, $role: WorkspaceRole!) {
       setWorkspaceMemberRole(workspaceId: $workspaceId, username: $username, role: $role) { ${MEMBER_FIELDS} }
     }`,
    { workspaceId, username, role },
  );
  return data.setWorkspaceMemberRole;
}

/** Removes a member from this workspace only: their roles, and every other workspace those open, stay. */
export async function excludeWorkspaceMember(workspaceId: string, username: string): Promise<WorkspaceMember> {
  const data = await graphql<{ excludeWorkspaceMember: WorkspaceMember }>(
    `mutation ExcludeWorkspaceMember($workspaceId: ID!, $username: String!) {
       excludeWorkspaceMember(workspaceId: $workspaceId, username: $username) { ${MEMBER_FIELDS} }
     }`,
    { workspaceId, username },
  );
  return data.excludeWorkspaceMember;
}

/** Lets a removed member back in, as an ordinary member. */
export async function allowWorkspaceMember(workspaceId: string, username: string): Promise<WorkspaceMember> {
  const data = await graphql<{ allowWorkspaceMember: WorkspaceMember }>(
    `mutation AllowWorkspaceMember($workspaceId: ID!, $username: String!) {
       allowWorkspaceMember(workspaceId: $workspaceId, username: $username) { ${MEMBER_FIELDS} }
     }`,
    { workspaceId, username },
  );
  return data.allowWorkspaceMember;
}
