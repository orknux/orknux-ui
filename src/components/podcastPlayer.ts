import { useSyncExternalStore } from 'react';

import { saveFeedEpisodePosition, type FeedItem } from '../api/feeds';
import { t } from '../i18n';

/**
 * The podcast episode playing, for the whole application.
 *
 * One `<audio>` element, made here rather than in a component, so it keeps
 * playing while somebody opens other entries or leaves Feeds for another
 * page: every page's shell draws the dock over the same element, and a page
 * changing only swaps the dock in front of it. The audio comes straight from
 * the show's own address - the browser fetches it, nothing passes through
 * the server - which is why the interface's policy allows `media-src https:`.
 *
 * Where each person stopped is kept on the server, on their read state for
 * the item (`saveFeedEpisodePosition`), so the episode resumes there on their
 * phone as well as here; the browser keeps only which episode was last in the
 * dock and the speed, which belong to this screen. Played to the end, the
 * episode is marked read and has nowhere to resume from.
 */

export interface Episode {
  itemId: string;
  title: string;
  /** The show: the feed source's name. */
  show: string;
  artwork: string | null;
  url: string;
  /** What the feed says, until the audio says better. */
  duration: number | null;
}

export interface PodcastState {
  episode: Episode | null;
  playing: boolean;
  /** Playing was asked for and the audio is not sounding yet. */
  loading: boolean;
  position: number;
  duration: number;
  rate: number;
  problem: string | null;
}

/** How far the two skip buttons go - back a little to hear again, forward further past an advertisement. */
export const BACK_SECONDS = 15;
export const FORWARD_SECONDS = 30;

/** The speeds offered. */
export const PODCAST_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/**
 * How often, while playing, where it is is sent to the server: a page closed
 * or a phone gone flat loses at most this much. Pausing, seeking, closing and
 * leaving the page send it at once.
 */
const SAVE_EVERY_MS = 15_000;

/** Within this many seconds of the end, an episode reopened starts again rather than resuming at its last breath. */
const NEAR_THE_END = 10;

const RATE_KEY = 'orknux.podcast.rate';
const NOW_KEY = 'orknux.podcast.now';

let audio: HTMLAudioElement | null = null;
/** The episode the element's `src` is, which differs from the state's only before the first play after a reload. */
let loaded: string | null = null;
/** Where to put the playhead once the element knows how long the audio is. */
let startAt = 0;
let lastSaved = 0;
let lastPositionState = 0;

let state: PodcastState = restored();
const listeners = new Set<() => void>();
const saved = new Set<(item: FeedItem) => void>();

function restored(): PodcastState {
  let rate = 1;
  let episode: Episode | null = null;
  let position = 0;
  try {
    const held = Number(window.localStorage.getItem(RATE_KEY));
    if ((PODCAST_RATES as readonly number[]).includes(held)) rate = held;
    const now = window.localStorage.getItem(NOW_KEY);
    if (now !== null) {
      const parsed = JSON.parse(now) as { episode?: Episode; position?: number };
      if (parsed.episode?.url !== undefined && parsed.episode.itemId !== undefined) {
        episode = parsed.episode;
        position = typeof parsed.position === 'number' ? parsed.position : 0;
      }
    }
  } catch {
    // Nothing remembered: an empty dock and the ordinary speed.
  }
  return { episode, playing: false, loading: false, position, duration: episode?.duration ?? 0, rate, problem: null };
}

function set(next: Partial<PodcastState>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

function remember() {
  try {
    if (state.episode === null) window.localStorage.removeItem(NOW_KEY);
    else window.localStorage.setItem(NOW_KEY, JSON.stringify({ episode: state.episode, position: state.position }));
  } catch {
    // Remembered for as long as the page is open.
  }
}

/** Sends where it is to the server, and tells whoever listens what the item is now. */
function persist(finished = false) {
  const episode = state.episode;
  if (episode === null) return;
  lastSaved = Date.now();
  remember();
  // Nothing heard yet is nothing to resume.
  if (!finished && state.position < 1) return;
  saveFeedEpisodePosition(episode.itemId, finished ? state.duration : state.position, finished)
    .then((item) => saved.forEach((listener) => listener(item)))
    .catch(() => {
      // The next save says it again; a place lost is a few seconds to find.
    });
}

function element(): HTMLAudioElement {
  if (audio !== null) return audio;
  const made = new Audio();
  made.preload = 'metadata';
  made.addEventListener('loadedmetadata', () => {
    if (startAt > 0 && Number.isFinite(made.duration) && startAt < made.duration - NEAR_THE_END) made.currentTime = startAt;
    startAt = 0;
    set({ duration: Number.isFinite(made.duration) ? made.duration : state.duration });
  });
  made.addEventListener('durationchange', () => {
    if (Number.isFinite(made.duration) && made.duration > 0) set({ duration: made.duration });
  });
  made.addEventListener('timeupdate', () => {
    if (loaded === null) return;
    set({ position: made.currentTime });
    if (!made.paused && Date.now() - lastSaved > SAVE_EVERY_MS) persist();
    if (Date.now() - lastPositionState > 1000) {
      lastPositionState = Date.now();
      positionState();
    }
  });
  made.addEventListener('playing', () => set({ playing: true, loading: false, problem: null }));
  made.addEventListener('waiting', () => set({ loading: true }));
  made.addEventListener('play', () => {
    set({ playing: true });
    session('playing');
  });
  made.addEventListener('pause', () => {
    set({ playing: false, loading: false });
    session('paused');
    if (!made.ended) persist();
  });
  made.addEventListener('ended', () => {
    set({ playing: false, loading: false, position: state.duration });
    persist(true);
  });
  made.addEventListener('ratechange', () => set({ rate: made.playbackRate }));
  made.addEventListener('error', () => {
    if (loaded === null) return;
    set({ playing: false, loading: false, problem: t('The episode could not be played.') });
  });
  audio = made;
  return made;
}

/** Plays [episode] - from where this person stopped, where [from] says so - or carries on with the one in the dock. */
export function playEpisode(episode: Episode, from?: number | null) {
  const player = element();
  if (loaded !== episode.url) {
    if (state.episode !== null && state.episode.itemId !== episode.itemId && loaded !== null) persist();
    const resumeAt = from ?? (state.episode?.itemId === episode.itemId ? state.position : 0);
    const near = episode.duration !== null && resumeAt >= episode.duration - NEAR_THE_END;
    startAt = near ? 0 : resumeAt;
    loaded = episode.url;
    player.src = episode.url;
    player.defaultPlaybackRate = state.rate;
    player.playbackRate = state.rate;
    set({ episode, position: startAt, duration: episode.duration ?? 0, problem: null, loading: true });
    metadata(episode);
    remember();
  } else if (player.ended) {
    player.currentTime = 0;
  }
  set({ loading: true });
  player.play().catch((cause: unknown) => {
    // Refused by the browser - no gesture yet - or no audio there at all; either way it is not playing.
    if (cause instanceof DOMException && cause.name === 'AbortError') return;
    set({ playing: false, loading: false, problem: cause instanceof DOMException && cause.name === 'NotAllowedError' ? null : t('The episode could not be played.') });
  });
}

export function pause() {
  audio?.pause();
}

/** Plays or pauses the episode in the dock. */
export function toggle() {
  if (state.episode === null) return;
  if (state.playing) pause();
  else playEpisode(state.episode);
}

export function seek(seconds: number) {
  const target = Math.max(0, Math.min(seconds, state.duration || seconds));
  if (audio === null || loaded === null) {
    // Restored after a reload and not yet loaded: the place is where it will start.
    set({ position: target });
    remember();
    return;
  }
  audio.currentTime = target;
  set({ position: target });
  persist();
}

export function skip(seconds: number) {
  seek(state.position + seconds);
}

export function setRate(rate: number) {
  set({ rate });
  if (audio !== null) {
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;
  }
  try {
    window.localStorage.setItem(RATE_KEY, String(rate));
  } catch {
    // This page's speed only.
  }
}

/** Stops and empties the dock, keeping where it stopped. */
export function close() {
  if (audio !== null && loaded !== null) {
    // Said now: the element's own pause event arrives after the dock is empty and would have nothing to say.
    if (!audio.ended) persist();
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
  loaded = null;
  set({ episode: null, playing: false, loading: false, position: 0, duration: 0, problem: null });
  remember();
  session('none');
}

export function podcastState(): PodcastState {
  return state;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Told the item as the server has it after every save: its place, and whether it is read now. */
export function onEpisodeSaved(listener: (item: FeedItem) => void): () => void {
  saved.add(listener);
  return () => saved.delete(listener);
}

export function usePodcast(): PodcastState {
  return useSyncExternalStore(subscribe, podcastState, podcastState);
}

/** An entry as an episode for the player; null where it carries no audio. */
export function episodeOf(item: FeedItem): Episode | null {
  if (item.media === null) return null;
  return {
    itemId: item.id,
    title: item.title,
    show: item.sourceName,
    artwork: item.imageUrl,
    url: item.media.url,
    duration: item.media.durationSeconds,
  };
}

// ---- The lock screen, a headset's buttons, a car: the Media Session API ----

function metadata(episode: Episode) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: episode.title,
      artist: episode.show,
      album: episode.show,
      artwork: episode.artwork === null ? [] : [{ src: episode.artwork, sizes: '512x512' }],
    });
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => toggle()],
      ['pause', () => pause()],
      ['stop', () => close()],
      ['seekbackward', (details) => skip(-(details.seekOffset ?? BACK_SECONDS))],
      ['seekforward', (details) => skip(details.seekOffset ?? FORWARD_SECONDS)],
      ['seekto', (details) => details.seekTime !== undefined && seek(details.seekTime)],
    ];
    handlers.forEach(([action, handler]) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // An action this browser does not know.
      }
    });
  } catch {
    // No lock-screen controls here; the dock still plays.
  }
}

function session(playback: MediaSessionPlaybackState) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = playback;
    if (playback === 'none') navigator.mediaSession.metadata = null;
  } catch {
    // As above.
  }
}

function positionState() {
  if (!('mediaSession' in navigator) || !(state.duration > 0)) return;
  try {
    navigator.mediaSession.setPositionState({ duration: state.duration, playbackRate: state.rate, position: Math.min(state.position, state.duration) });
  } catch {
    // A browser that has the session and not this.
  }
}

// Leaving the page or putting the phone away says where it was, rather than up to fifteen seconds before.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.playing) persist();
  });
}
