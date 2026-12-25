import { useEffect, useRef, useState } from 'react';

/**
 * Whether this tab is being looked at, for what holds a connection open.
 *
 * A browser keeps six connections to one host over plain HTTP, and every tab
 * of an editor, a chat or a task held one for as long as it was open - its
 * live stream. Past six tabs every other request queued inside the browser:
 * the server was idle, and Orknux read as frozen. So a tab out of sight lets
 * go of its stream, and takes it up again when it is looked at.
 *
 * Out of sight for a while first, so a glance at another tab and back does not
 * close a stream and open it again - and does not mark a person away in an
 * editor somebody else has open. How long is the installation's, under Admin ›
 * Settings › Limits; [AWAY_AFTER_MS] until the server has said.
 *
 * Across multiple Orknux tabs in the same browser, a `BroadcastChannel`
 * coordinates live streams so hidden tabs yield immediately when another
 * Orknux tab opens or focuses, and even when many windows/tabs are visible at
 * once, at most [MAX_LIVE_STREAMS] most-recently-active tabs hold open streams
 * — leaving free HTTP/1.1 connection slots for every other request (#89).
 */
export const AWAY_AFTER_MS = 30_000;

/**
 * Maximum number of tabs in one browser profile that hold live SSE streams at
 * the same time, leaving at least 3 of HTTP/1.1's 6 per-origin slots free for
 * page loads, GraphQL queries, and assets (#89).
 */
const MAX_LIVE_STREAMS = 3;

let awayAfter = AWAY_AFTER_MS;

const STREAM_CHANNEL = 'orknux:live-streams';
const TAB_ID = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

type BusMessage =
  | { type: 'hello'; tabId: string; at: number; count: number }
  | { type: 'holding'; tabId: string; at: number; count: number }
  | { type: 'released'; tabId: string };

interface LocalWatcher {
  yieldNow: () => void;
  wakeUp: () => void;
  isActive: () => boolean;
}

let streamBus: BroadcastChannel | null = null;
let busInstalled = false;
let lastActiveAt = Date.now();
const peerHolders = new Map<string, { at: number; count: number }>();
const localWatchers = new Set<LocalWatcher>();

function activeLocalCount(): number {
  let count = 0;
  for (const w of localWatchers) {
    if (w.isActive()) count += 1;
  }
  return count;
}

function hasActiveLocalStream(): boolean {
  return activeLocalCount() > 0;
}

function postBus(msg: BusMessage): void {
  try {
    ensureBus()?.postMessage(msg);
  } catch {
    // A browser that refuses BroadcastChannel still falls back to the grace timer.
  }
}

function yieldAllLocal(): void {
  let yielded = false;
  for (const w of localWatchers) {
    if (w.isActive()) {
      w.yieldNow();
      yielded = true;
    }
  }
  if (yielded) postBus({ type: 'released', tabId: TAB_ID });
}

function evictIfOverLimit(): void {
  const localCount = activeLocalCount();
  if (localCount === 0) return;
  let newerStreams = 0;
  for (const [id, peer] of peerHolders) {
    if (peer.at > lastActiveAt || (peer.at === lastActiveAt && id > TAB_ID)) {
      newerStreams += peer.count;
    }
  }
  const excess = newerStreams + localCount - MAX_LIVE_STREAMS;
  if (excess <= 0) return;
  // Evict oldest local watchers first (insertion order in Set) until within MAX_LIVE_STREAMS.
  let remaining = excess;
  for (const w of localWatchers) {
    if (remaining <= 0) break;
    if (w.isActive()) {
      w.yieldNow();
      remaining -= 1;
    }
  }
  const after = activeLocalCount();
  if (after === 0) postBus({ type: 'released', tabId: TAB_ID });
  else postBus({ type: 'holding', tabId: TAB_ID, at: lastActiveAt, count: after });
}

function markActive(): void {
  if (hidden()) return;
  lastActiveAt = Math.max(Date.now(), lastActiveAt + 1);
  for (const w of localWatchers) w.wakeUp();
  postBus({ type: 'hello', tabId: TAB_ID, at: lastActiveAt, count: activeLocalCount() });
  evictIfOverLimit();
}

function ensureBus(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (streamBus === null) streamBus = new BroadcastChannel(STREAM_CHANNEL);
  if (!busInstalled) {
    busInstalled = true;
    streamBus.addEventListener('message', (event: MessageEvent<BusMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object' || msg.tabId === TAB_ID) return;
      if (msg.type === 'hello') {
        if (msg.count > 0) peerHolders.set(msg.tabId, { at: msg.at, count: msg.count });
        else peerHolders.delete(msg.tabId);
        const localCount = activeLocalCount();
        if (localCount > 0) {
          if (hidden()) {
            yieldAllLocal();
          } else {
            postBus({ type: 'holding', tabId: TAB_ID, at: lastActiveAt, count: localCount });
            evictIfOverLimit();
          }
        }
      } else if (msg.type === 'holding') {
        if (msg.count > 0) peerHolders.set(msg.tabId, { at: msg.at, count: msg.count });
        else peerHolders.delete(msg.tabId);
        evictIfOverLimit();
      } else if (msg.type === 'released') {
        peerHolders.delete(msg.tabId);
      }
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!hidden()) markActive();
      });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', markActive);
      window.addEventListener('pointerdown', () => {
        if (!hasActiveLocalStream() && localWatchers.size > 0) markActive();
      });
      window.addEventListener('pagehide', () => {
        postBus({ type: 'released', tabId: TAB_ID });
      });
    }
  }
  return streamBus;
}

/**
 * Announces this tab to other Orknux tabs in the same browser so hidden tabs
 * release their live streams immediately and excess visible tabs respect
 * [MAX_LIVE_STREAMS]. Issue #89.
 */
export function yieldHiddenStreams(): void {
  ensureBus();
  if (hidden()) return;
  lastActiveAt = Math.max(Date.now(), lastActiveAt + 1);
  postBus({ type: 'hello', tabId: TAB_ID, at: lastActiveAt, count: activeLocalCount() });
}

/** The installation's number, in seconds, as soon as the shell has it. A tab already away keeps the wait it began. */
export function setAwayAfterSeconds(seconds: number): void {
  if (Number.isFinite(seconds) && seconds > 0) awayAfter = seconds * 1000;
}

/** Whether the page is hidden now; a browser without the API is always looking. */
function hidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

/**
 * Calls [onAway] once the page has been out of sight for [AWAY_AFTER_MS] (or
 * immediately if opened hidden, yielded by another Orknux tab, or evicted by
 * [MAX_LIVE_STREAMS]), and [onBack] when it is looked at or focused again.
 * [holds] says whether the caller has a stream open at all; one that has not
 * takes no place in the limit. Returns the way to stop.
 */
export function whileLookedAt(onAway: () => void, onBack: () => void, after?: number, holds: () => boolean = () => true): () => void {
  ensureBus();
  let timer: number | null = null;
  let away = false;

  const goAwayNow = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    if (!away) {
      away = true;
      onAway();
    }
  };

  const wakeUp = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    if (away) {
      away = false;
      onBack();
    }
  };

  const changed = () => {
    if (hidden()) {
      if (timer === null && !away) {
        timer = window.setTimeout(() => {
          timer = null;
          away = true;
          onAway();
          if (!hasActiveLocalStream()) postBus({ type: 'released', tabId: TAB_ID });
        }, after ?? awayAfter);
      }
    } else {
      wakeUp();
    }
  };

  const watcher: LocalWatcher = {
    yieldNow: goAwayNow,
    wakeUp,
    isActive: () => !away && holds(),
  };
  localWatchers.add(watcher);
  document.addEventListener('visibilitychange', changed);

  if (hidden()) {
    goAwayNow();
  } else {
    lastActiveAt = Math.max(Date.now(), lastActiveAt + 1);
    postBus({ type: 'hello', tabId: TAB_ID, at: lastActiveAt, count: activeLocalCount() });
    evictIfOverLimit();
  }

  return () => {
    localWatchers.delete(watcher);
    document.removeEventListener('visibilitychange', changed);
    if (timer !== null) window.clearTimeout(timer);
    const remaining = activeLocalCount();
    if (remaining === 0) postBus({ type: 'released', tabId: TAB_ID });
    else postBus({ type: 'holding', tabId: TAB_ID, at: lastActiveAt, count: remaining });
  };
}

/**
 * The same as state: false once the page has been out of sight long enough (or yielded) to let go of its streams.
 *
 * [holding] is whether this page has a stream open now. A channel is drawn inside the chat page, which holds
 * none for it; counted all the same, one channel window took two of the three places, and a second window
 * stopped the first from hearing anything while both were in plain sight.
 */
export function useLookedAt(holding = true): boolean {
  const [looked, setLooked] = useState(() => !hidden());
  const holds = useRef(holding);
  holds.current = holding;
  useEffect(() => whileLookedAt(() => setLooked(false), () => setLooked(true), undefined, () => holds.current), []);
  const announced = useRef(holding);
  useEffect(() => {
    if (announced.current === holding) return;
    announced.current = holding;
    // A stream opened or let go of on a page already here: the other windows count it from now on.
    if (holding) markActive();
    else if (!hasActiveLocalStream()) postBus({ type: 'released', tabId: TAB_ID });
  }, [holding]);
  return looked;
}
