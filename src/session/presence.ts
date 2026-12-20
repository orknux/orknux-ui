import { sayWorkspacePresent } from '../api/presence';

/**
 * Tells the server this tab is looking at a workspace, so a person counts as online there for `@online` in a
 * channel (issue #46).
 *
 * Once on arrival and then every half minute, and only while the tab is in view: a tab in the background is not
 * somebody looking at the workspace, and the server lets a person lapse after a minute and a half of silence. A
 * tab brought back to the front says so at once rather than waiting for the next beat. The beat is the page's, not
 * a chat's, so somebody reading an issue is online as well as somebody in the channel.
 *
 * A failure is not shown: being thought offline is the worst it does, and the next beat tries again.
 */
export const PRESENCE_BEAT_MS = 30_000;

/** The least between two beats for one workspace, since every page mounts its own shell and says it on arrival. */
const LEAST_BETWEEN_MS = 5_000;

const sentAt = new Map<string, number>();

function look(workspaceId: string): void {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  const now = Date.now();
  if (now - (sentAt.get(workspaceId) ?? 0) < LEAST_BETWEEN_MS) return;
  sentAt.set(workspaceId, now);
  void sayWorkspacePresent(workspaceId).catch(() => undefined);
}

/** Starts the heartbeat for [workspaceId]; returns the way to stop it. */
export function startWorkspacePresence(workspaceId: string): () => void {
  look(workspaceId);
  const timer = window.setInterval(() => look(workspaceId), PRESENCE_BEAT_MS);
  const back = () => look(workspaceId);
  document.addEventListener('visibilitychange', back);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', back);
  };
}
