/**
 * Plays a single in-memory `HTMLAudioElement` (`blob:` URL) and resolves when
 * playback finishes — even if the browser fails to emit `ended` (#163).
 *
 * Kept decoupled from DOM globals via a minimal structural interface so pure
 * Node behavioral checks can exercise missed `ended`, `pause` at end, `abort` /
 * `emptied`, mid-clip stalls, and slow-speed playback without a browser.
 */

export interface PlayableAudio {
  readonly currentTime: number;
  readonly duration: number;
  readonly ended: boolean;
  readonly paused: boolean;
  addEventListener: (
    type: string,
    listener: () => void,
    options?: { once?: boolean },
  ) => void;
  removeEventListener: (type: string, listener: () => void) => void;
  play: () => Promise<unknown>;
}

export interface PlaybackClock {
  now: () => number;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
}

export interface PlaybackOptions {
  onPlaying?: () => void;
  onTimeUpdate?: () => void;
  isStopped?: () => boolean;
  clock?: PlaybackClock;
  /** How often the watchdog polls `currentTime` / `ended`. */
  pollMs?: number;
  /** Grace period after reaching `duration - 0.05` if `ended` never fires. */
  endGraceMs?: number;
  /** Maximum time with zero `currentTime` progress after playback started. */
  stallTimeoutMs?: number;
  /** Maximum time waiting for an in-memory blob to begin playing. */
  startTimeoutMs?: number;
}

const DEFAULT_POLL_MS = 250;
const DEFAULT_END_GRACE_MS = 400;
const DEFAULT_STALL_TIMEOUT_MS = 2_500;
const DEFAULT_START_TIMEOUT_MS = 5_000;
const END_EPSILON_SECONDS = 0.05;

const DEFAULT_CLOCK: PlaybackClock = {
  now: () => Date.now(),
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (id) => globalThis.clearInterval(id as ReturnType<typeof setInterval>),
};

function nearEnd(element: PlayableAudio): boolean {
  return (
    element.ended ||
    (Number.isFinite(element.duration) &&
      element.duration > 0 &&
      element.currentTime >= element.duration - END_EPSILON_SECONDS)
  );
}

/**
 * Starts [element] and returns a promise that settles when playback ends,
 * fails, or stalls, along with an idempotent `cancel` hook for external stop.
 */
export function startAudioPlayback(
  element: PlayableAudio,
  options: PlaybackOptions = {},
): { finished: Promise<void>; cancel: () => void } {
  const clock = options.clock ?? DEFAULT_CLOCK;
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
  const endGraceMs = options.endGraceMs ?? DEFAULT_END_GRACE_MS;
  const stallTimeoutMs = options.stallTimeoutMs ?? DEFAULT_STALL_TIMEOUT_MS;
  const startTimeoutMs = options.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS;

  let settle!: () => void;
  const finished = new Promise<void>((resolve) => {
    settle = resolve;
  });

  let settled = false;
  let started = false;
  const openedAt = clock.now();
  let lastTime = element.currentTime;
  let lastProgressAt = openedAt;
  let reachedEndAt: number | null = null;
  let timer: unknown = null;

  const cleanup = () => {
    if (timer !== null) {
      clock.clearInterval(timer);
      timer = null;
    }
    element.removeEventListener('playing', onPlaying);
    element.removeEventListener('timeupdate', onTimeUpdate);
    element.removeEventListener('ended', onEnded);
    element.removeEventListener('error', onEnded);
    element.removeEventListener('abort', onEnded);
    element.removeEventListener('emptied', onEnded);
    element.removeEventListener('pause', onPause);
  };

  const done = () => {
    if (settled) return;
    settled = true;
    cleanup();
    settle();
  };

  const onPlaying = () => {
    if (settled) return;
    if (!started) {
      started = true;
      lastTime = element.currentTime;
      lastProgressAt = clock.now();
    } else if (element.currentTime > lastTime) {
      lastTime = element.currentTime;
      lastProgressAt = clock.now();
    }
    options.onPlaying?.();
  };

  const onTimeUpdate = () => {
    if (settled) return;
    const now = clock.now();
    if (element.currentTime > lastTime) {
      lastTime = element.currentTime;
      lastProgressAt = now;
    }
    options.onTimeUpdate?.();
    if (element.ended) {
      done();
      return;
    }
    if (nearEnd(element) && reachedEndAt === null) {
      reachedEndAt = now;
    }
  };

  const onEnded = () => done();

  const onPause = () => {
    if (settled) return;
    if (options.isStopped?.()) {
      done();
      return;
    }
    if (nearEnd(element)) {
      done();
    }
  };

  if (options.isStopped?.()) {
    done();
    return { finished, cancel: done };
  }

  element.addEventListener('playing', onPlaying);
  element.addEventListener('timeupdate', onTimeUpdate);
  element.addEventListener('ended', onEnded, { once: true });
  element.addEventListener('error', onEnded, { once: true });
  element.addEventListener('abort', onEnded, { once: true });
  element.addEventListener('emptied', onEnded, { once: true });
  element.addEventListener('pause', onPause);

  timer = clock.setInterval(() => {
    if (settled) return;
    if (options.isStopped?.() || element.ended) {
      done();
      return;
    }
    const now = clock.now();
    if (element.currentTime > lastTime) {
      lastTime = element.currentTime;
      lastProgressAt = now;
      started = true;
    }
    if (nearEnd(element)) {
      if (reachedEndAt === null) reachedEndAt = now;
      if (now - reachedEndAt >= endGraceMs) {
        done();
        return;
      }
    } else {
      reachedEndAt = null;
    }
    if (started && now - lastProgressAt >= stallTimeoutMs) {
      done();
      return;
    }
    if (!started && now - openedAt >= startTimeoutMs) {
      done();
    }
  }, pollMs);

  void element.play().catch(() => done());

  return { finished, cancel: done };
}
