import { useEffect, useState } from 'react';

import { fetchModulesSwitchedOff } from '../api/modules';
import type { ModulesOff } from '../navigation';

/**
 * Which modules are switched off (Orknux Modular; Admin -> Settings ->
 * Modules), kept for as long as the tab lives - the same bargain as
 * `installation.ts`: one request a session, in memory, refetched when an
 * administrator presses a switch.
 *
 * Asked before a page's code is fetched as well as before it is drawn: a
 * switched-off page's chunk is never downloaded for somebody it is off for,
 * which is the point of switching it off as much as hiding it is.
 */
let cached: ModulesOff | null = null;
let pending: Promise<ModulesOff> | null = null;
const listeners = new Set<(off: ModulesOff) => void>();

function load(): Promise<ModulesOff> {
  if (pending !== null) return pending;
  pending = fetchModulesSwitchedOff()
    .then((ids) => {
      const off: ModulesOff = new Set(ids);
      cached = off;
      listeners.forEach((listener) => listener(off));
      return off;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** The switched-off ids, or null until the server has said. */
export function useModulesOff(): ModulesOff | null {
  const [off, setOff] = useState(cached);
  useEffect(() => {
    listeners.add(setOff);
    if (cached === null) void load().catch(() => undefined);
    return () => {
      listeners.delete(setOff);
    };
  }, []);
  return off;
}

/** The switched-off ids for code outside a component; rejects when nobody is signed in. */
export function modulesOffNow(): Promise<ModulesOff> {
  return cached !== null ? Promise.resolve(cached) : load();
}

/** Drops the cache and asks again, for when a switch has just been pressed or somebody has just signed in. */
export function forgetModules(): void {
  cached = null;
  void load().catch(() => undefined);
}
