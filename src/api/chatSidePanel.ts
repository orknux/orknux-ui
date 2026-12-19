import type { ProviderType } from './models';
import { graphql } from './client';

/**
 * The panel on the right of a chat: the agents its conversation asked and the
 * box sessions it worked in, read off what the conversation already recorded -
 * cheap enough to read again every few seconds while a turn runs.
 */
export type ChatSubagentStatus = 'WORKING' | 'WAITING' | 'DONE' | 'FAILED' | 'STOPPED';

export type ChatSubagentStepKind = 'TOOL' | 'ANSWER' | 'THINKING' | 'NOTE';

/** One line of an asked agent's session, as its row opened out lists it. */
export interface ChatSubagentStep {
  kind: ChatSubagentStepKind;
  /** The tool's name for TOOL; otherwise the kind's English word, translated by kind here. */
  title: string;
  summary: string | null;
  at: string;
  /** A call still waiting for its tool, or reasoning still going. */
  running: boolean;
}

export interface ChatSubagent {
  sessionId: string;
  /** What the asking agent called the task. */
  title: string;
  agentName: string | null;
  modelName: string | null;
  providerName: string | null;
  /** That model's kind of provider, drawn as the row's face; also known where the agent has gone. */
  providerType?: ProviderType | null;
  /** The asked agent's own icon, where it chose one and is still there. */
  icon?: string | null;
  status: ChatSubagentStatus;
  /**
   * One line of what it is doing now, or how it ended; null while it waits for
   * a slot or where there is nothing to say. For a TOOL it reads
   * `<tool> · <argument>`.
   */
  doing: string | null;
  doingKind: ChatSubagentStepKind | null;
  /** 1 for an agent the chat's agent asked, 2 for one that agent asked. */
  depth: number;
  startedAt: string;
  lastActivityAt: string | null;
  inputTokens: number;
  outputTokens: number;
  /** Its session page, relative. */
  url: string;
}

export interface ChatBoxSession {
  id: string;
  status: string;
  active: boolean;
  openedAt: string;
  lastUsedAt: string | null;
  openedBy: string | null;
  lastCommand: string | null;
  lastCommandAt: string | null;
  commandRunning: boolean;
  /** The chat's session page with this box session open, relative. */
  url: string;
}

export interface ChatBox {
  /** `local`, or the remote box's id. */
  id: string;
  name: string;
  label: string | null;
  /** The box's page, relative. */
  url: string;
  sessions: ChatBoxSession[];
}

export interface ChatSidePanel {
  subagents: ChatSubagent[];
  boxes: ChatBox[];
}

export async function fetchChatSidePanel(chatId: string): Promise<ChatSidePanel> {
  const data = await graphql<{ chatSidePanel: ChatSidePanel }>(
    `query ChatSidePanel($chatId: ID!) {
      chatSidePanel(chatId: $chatId) {
        subagents { sessionId title agentName modelName providerName providerType icon status doing doingKind depth startedAt lastActivityAt inputTokens outputTokens url }
        boxes { id name label url sessions { id status active openedAt lastUsedAt openedBy lastCommand lastCommandAt commandRunning url } }
      }
    }`,
    { chatId },
  );
  return data.chatSidePanel;
}

/** One asked agent's newest steps, oldest of them first - asked only for a row somebody opened out. */
export async function fetchChatSubagentSteps(chatId: string, sessionId: string, limit = 6): Promise<ChatSubagentStep[]> {
  const data = await graphql<{ chatSubagentSteps: ChatSubagentStep[] }>(
    `query ChatSubagentSteps($chatId: ID!, $sessionId: ID!, $limit: Int) {
      chatSubagentSteps(chatId: $chatId, sessionId: $sessionId, limit: $limit) { kind title summary at running }
    }`,
    { chatId, sessionId, limit },
  );
  return data.chatSubagentSteps;
}
