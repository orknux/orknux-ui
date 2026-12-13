import { speak } from '../api/speech';
import { speechSpeed, subscribe as onSpeechSpeed } from '../session/speechSpeed';
import { t } from '../i18n';
import { pieces, type SpeechChunking } from './readAloud';
import { spokenText } from './spokenText';

/**
 * A text read aloud as something to listen to rather than something said at
 * you: it can be paused, wound back or forward, and dragged to any point.
 *
 * `readAloud` speaks an answer while it is still being written, and a clip
 * there is gone once heard. A feed's article or bulletin is whole before it is
 * read, so every piece is kept: the pieces are asked for one after another from
 * the start, each kept with its length, and the timeline is their lengths laid
 * end to end. A piece not made yet counts by its characters at the pace of the
 * ones that are, so the timeline is an estimate until the last piece is in -
 * `exact` says when it no longer is. Seeking into a piece not made yet waits
 * for it.
 */
export interface Playlist {
  play: () => void;
  pause: () => void;
  /** To [seconds] from the start, clamped to the timeline. */
  seek: (seconds: number) => void;
  /** By [seconds], back when negative. */
  skip: (seconds: number) => void;
  /** Stops everything and lets go of what was made; the playlist is done with. */
  destroy: () => void;
  state: () => PlaylistState;
}

export interface PlaylistState {
  playing: boolean;
  /** Playing, but the piece it is at is still being made. */
  waiting: boolean;
  /** Seconds from the start. */
  position: number;
  /** Seconds in all, an estimate until `exact`. */
  total: number;
  exact: boolean;
  /** Nothing has sounded yet. */
  starting: boolean;
  ended: boolean;
}

interface Piece {
  text: string;
  url: string | null;
  duration: number | null;
  failed: boolean;
}

/** Seconds a character takes, before any piece has said how fast this voice is. */
const SECONDS_PER_CHAR = 0.065;

export function playlist(
  workspaceId: string,
  text: string,
  chunking: SpeechChunking,
  onChange: () => void,
  onFailure: (reason: string) => void,
): Playlist {
  const parts = pieces(spokenText(text), true, chunking).parts.map<Piece>((one) => ({ text: one, url: null, duration: null, failed: false }));
  const element = new Audio();
  element.preservesPitch = true;
  const pace = () => {
    element.playbackRate = speechSpeed() ?? 1;
  };
  pace();
  const unfollow = onSpeechSpeed(pace);

  let at = 0;
  /** Where in piece [at] to start once it is loaded. */
  let startAt = 0;
  let loaded = -1;
  let playing = false;
  let started = false;
  let ended = parts.length === 0;
  let gone = false;
  let complained = false;

  function rate(): number {
    let seconds = 0;
    let chars = 0;
    for (const one of parts) {
      if (one.duration !== null) {
        seconds += one.duration;
        chars += one.text.length;
      }
    }
    return chars > 0 ? seconds / chars : SECONDS_PER_CHAR;
  }

  function lengthOf(index: number, pace: number): number {
    const one = parts[index];
    if (one.duration !== null) return one.duration;
    return one.failed ? 0 : one.text.length * pace;
  }

  function offsetOf(index: number): number {
    const pace = rate();
    let sum = 0;
    for (let i = 0; i < index; i++) sum += lengthOf(i, pace);
    return sum;
  }

  function total(): number {
    const pace = rate();
    let sum = 0;
    for (let i = 0; i < parts.length; i++) sum += lengthOf(i, pace);
    return sum;
  }

  /** Puts piece [at] in the element if it is made, and plays it if playing. */
  function load() {
    if (gone || at >= parts.length) return;
    const one = parts[at];
    if (one.failed) {
      next();
      return;
    }
    if (one.url === null) {
      onChange();
      return;
    }
    if (loaded !== at) {
      loaded = at;
      element.src = one.url;
      pace();
    }
    const offset = startAt;
    startAt = 0;
    const go = () => {
      if (gone) return;
      if (offset > 0) element.currentTime = Math.min(offset, Number.isFinite(element.duration) ? element.duration : offset);
      if (playing) element.play().catch(() => undefined);
      onChange();
    };
    if (element.readyState >= 1) go();
    else element.addEventListener('loadedmetadata', go, { once: true });
  }

  function next() {
    if (at + 1 < parts.length) {
      at += 1;
      startAt = 0;
      load();
    } else {
      playing = false;
      ended = true;
      element.pause();
      onChange();
    }
  }

  element.addEventListener('playing', () => {
    started = true;
    onChange();
  });
  element.addEventListener('timeupdate', () => onChange());
  element.addEventListener('ended', () => next());
  element.addEventListener('error', () => {
    if (loaded === at && element.src !== '') next();
  });

  // Made one after another from the start; each is kept, and starts playing if it is the one being waited for.
  void (async () => {
    for (let index = 0; index < parts.length && !gone; index++) {
      const one = parts[index];
      try {
        const clip = await speak(workspaceId, one.text);
        if (gone) return;
        one.url = URL.createObjectURL(clip);
        one.duration = await new Promise<number | null>((done) => {
          const probe = new Audio();
          probe.preload = 'metadata';
          probe.addEventListener('loadedmetadata', () => done(Number.isFinite(probe.duration) ? probe.duration : null), { once: true });
          probe.addEventListener('error', () => done(null), { once: true });
          probe.src = one.url as string;
        });
      } catch (cause) {
        one.failed = true;
        if (!complained) {
          complained = true;
          onFailure(cause instanceof Error ? cause.message : t('That could not be read aloud.'));
        }
      }
      if (gone) return;
      if (index === at && loaded !== at) load();
      else onChange();
    }
  })();

  function position(): number {
    if (at >= parts.length) return total();
    const within = loaded === at && Number.isFinite(element.currentTime) ? element.currentTime : startAt;
    return offsetOf(at) + within;
  }

  function seek(seconds: number) {
    if (gone || parts.length === 0) return;
    const pace = rate();
    let left = Math.max(0, Math.min(seconds, total()));
    let index = 0;
    while (index < parts.length - 1 && left >= lengthOf(index, pace)) {
      left -= lengthOf(index, pace);
      index += 1;
    }
    ended = false;
    if (index === at && loaded === at) {
      element.currentTime = left;
      if (playing) element.play().catch(() => undefined);
      onChange();
      return;
    }
    element.pause();
    at = index;
    startAt = left;
    load();
    onChange();
  }

  return {
    play() {
      if (gone) return;
      if (ended) {
        ended = false;
        at = 0;
        startAt = 0;
        loaded = -1;
      }
      playing = true;
      if (loaded === at) element.play().catch(() => undefined);
      else load();
      onChange();
    },
    pause() {
      playing = false;
      element.pause();
      onChange();
    },
    seek,
    skip(seconds) {
      seek(position() + seconds);
    },
    destroy() {
      gone = true;
      playing = false;
      unfollow();
      element.pause();
      element.removeAttribute('src');
      for (const one of parts) if (one.url !== null) URL.revokeObjectURL(one.url);
    },
    state() {
      const whole = total();
      return {
        playing,
        waiting: playing && (at >= parts.length ? false : parts[at].url === null),
        position: Math.min(position(), whole),
        total: whole,
        exact: parts.every((one) => one.duration !== null || one.failed),
        starting: !started,
        ended,
      };
    },
  };
}
