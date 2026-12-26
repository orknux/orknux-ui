import claudeCodeMark from '../assets/claude-code-mark.svg';
import codexMark from '../assets/codex-mark.svg';
import { t } from '../i18n';

/** An assistant of the person's own, on their own computer, as `answeredBy` names it: "My Claude Code" and "My GPT". */
export type OwnAssistantKey = 'CLAUDE_CODE' | 'CODEX';

export interface OwnAssistant {
  key: OwnAssistantKey;
  /** Its entry in the chat's picker; never an agent's id, which are numbers. */
  entry: string;
  /** The program that answers: a product's own name, the same in every language. */
  program: string;
  /** Our mark for it, not its maker's logo. */
  mark: string;
  /** How the server's answer starts when it is not connected (`notConnected` in OwnAssistant.kt). */
  notConnected: string;
}

/** Both, in the order the picker lists them. */
export const OWN_ASSISTANTS: OwnAssistant[] = [
  { key: 'CLAUDE_CODE', entry: 'claude-code', program: 'Claude Code', mark: claudeCodeMark, notConnected: "Your Claude Code isn't connected" },
  { key: 'CODEX', entry: 'codex', program: 'Codex', mark: codexMark, notConnected: "Your Codex isn't connected" },
];

/** The person's own assistant answering a chat, or null for one an agent or a model answers. */
export function ownAssistant(answeredBy: string | null | undefined): OwnAssistant | null {
  return OWN_ASSISTANTS.find((one) => one.key === answeredBy) ?? null;
}

/** What the person calls it. */
export function ownAssistantName(assistant: OwnAssistant): string {
  return assistant.key === 'CODEX' ? t('My GPT') : t('My Claude Code');
}
