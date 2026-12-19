import { useSyncExternalStore } from 'react';

const KEY = 'orknux.pinnedAnswerers';

/**
 * The agents and models this browser pinned to the top of the chat picker: the
 * picker's own entry ids (an agent's id, `model:<id>`, or Claude Code's), in the
 * order they were pinned.
 *
 * **Kept in the browser, for the same reasons `recentlyOpened` is.** Which few of
 * thirty agents somebody talks to is a habit of the person at this machine, not
 * a fact about the workspace - pinning must never reorder the list under a
 * colleague - and it is not worth a column and a mutation for a convenience a
 * person can redo in two clicks on another device. Nothing else is stored: not
 * the name, which would go stale, only the id, which the picker resolves against
 * the agents and models it has fetched. An id whose agent was deleted since
 * simply matches nothing and is never drawn.
 */
function read(): string[] {
  try {
    const held = window.localStorage.getItem(KEY);
    if (held === null) return [];
    const parsed: unknown = JSON.parse(held);
    if (!Array.isArray(parsed)) return [];
    // Filtered rather than trusted: a person can edit this value.
    return parsed.filter((one): one is string => typeof one === 'string');
  } catch {
    // A browser that refuses storage, or a value somebody broke: nothing is pinned.
    return [];
  }
}

let held: string[] = read();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function write(next: string[]): void {
  held = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Not remembered is not broken: the pins hold until the tab is closed.
  }
  listeners.forEach((listener) => listener());
}

/** Pins [id], or unpins it where it is pinned. */
export function togglePinnedAnswerer(id: string): void {
  write(held.includes(id) ? held.filter((one) => one !== id) : [...held, id]);
}

export function pinnedAnswerers(): readonly string[] {
  return held;
}

/** Re-renders whatever reads it as soon as something is pinned or unpinned. */
export function usePinnedAnswerers(): readonly string[] {
  return useSyncExternalStore(subscribe, pinnedAnswerers, pinnedAnswerers);
}
