import type { ProviderType } from '../api/models';
import cpuIcon from '../assets/cpu.svg';
import { ownAssistant } from '../session/ownAssistants';
import type { OwnAssistantKey } from '../session/ownAssistants';
import { nodeIconUrl } from './nodeIcons';
import { ProviderLogo } from './ProviderLogo';
import styles from './AgentAvatar.module.css';

/** What an agent's face is drawn from; every part may be missing, and the chip is what is left. */
export interface AgentFace {
  /**
   * The agent's node icon - which icon a workflow node drawn from it starts with. Nearly every agent has
   * one (the robot is the default), so it says little about who answers; it is drawn only where no
   * provider is known.
   */
  icon?: string | null;
  /** The kind of provider its model is on, drawn as that provider's badge - which wins wherever it is known. */
  providerType?: ProviderType | null;
  /** The person's own Claude Code or Codex, which keeps its own mark whatever model is behind it. */
  own?: OwnAssistantKey;
}

/** Which of the three a face comes to, for a check to read off `data-agent-avatar`. */
function faceOf({ icon, providerType, own }: AgentFace): 'claude' | 'codex' | 'icon' | 'provider' | 'chip' {
  if (own !== undefined) return own === 'CODEX' ? 'codex' : 'claude';
  // The provider first: the node icon is the robot on most agents, and an agent on Anthropic drawn as
  // the robot beside a model of the same provider drawn as Anthropic's badge read as two different things.
  if (providerType) return 'provider';
  if (icon !== null && icon !== undefined && icon !== '' && nodeIconUrl(icon) !== '') return 'icon';
  return 'chip';
}

/**
 * An agent, a model talked to directly or an asked agent, drawn as who it is:
 * the mark of the provider its model is on wherever that is known, otherwise
 * its node icon, otherwise the chip every agent used to be. The person's own
 * Claude Code or Codex keeps its own mark whatever model is behind it. One component for every
 * place an agent has a face, so a chat, a channel and the side panel cannot
 * draw the same agent three ways. People keep their initials; this is not for them.
 *
 * `className` hands the frame to the page - its own size and placement - and
 * this then only colours the mark; without it the face frames itself at `size`.
 */
export function AgentAvatar({
  size = 32,
  className,
  title,
  testId,
  ...face
}: AgentFace & { size?: number; className?: string; title?: string; testId?: string }) {
  return (
    <span
      className={className === undefined ? styles.frame : `${className} ${styles.ink}`}
      style={className === undefined ? { width: size, height: size } : undefined}
      aria-hidden="true"
      title={title}
      data-testid={testId}
      data-agent-avatar={faceOf(face)}
    >
      <AgentMark size={Math.max(10, Math.round(size / 2))} {...face} />
    </span>
  );
}

/** The mark alone, for a face a page frames itself - the chat list's small overlapping faces. */
export function AgentMark({ size, ...face }: AgentFace & { size: number }) {
  const kind = faceOf(face);
  const own = ownAssistant(face.own);
  return own !== null ? (
    <img src={own.mark} alt="" width={size} height={size} />
  ) : kind === 'icon' ? (
    <img src={nodeIconUrl(face.icon ?? '')} alt="" width={size} height={size} />
  ) : kind === 'provider' ? (
    <ProviderLogo type={face.providerType} size={size} />
  ) : (
    <img src={cpuIcon} alt="" width={size} height={size} />
  );
}
