import { useEffect, useState } from 'react';

import { fetchPluginPages, type PluginPage } from '../api/pluginPages';

/*
 * The plugins' pages, asked for once and shared by every menu that lists them -
 * the same arrangement as the modules switched off, for the same reason: a menu
 * drawn on every screen must not ask the server on every screen.
 */
let cached: PluginPage[] | null = null;
let pending: Promise<PluginPage[]> | null = null;
const listeners = new Set<(pages: PluginPage[]) => void>();

function load(): Promise<PluginPage[]> {
  if (pending !== null) return pending;
  pending = fetchPluginPages()
    .then((pages) => {
      cached = pages;
      listeners.forEach((listener) => listener(pages));
      return pages;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** Every plugin page this person may open; empty until known, and where the server could not say. */
export function usePluginPages(): PluginPage[] {
  const [pages, setPages] = useState(cached ?? []);
  useEffect(() => {
    listeners.add(setPages);
    if (cached === null) void load().catch(() => undefined);
    return () => {
      listeners.delete(setPages);
    };
  }, []);
  return pages;
}

/** Asks again: after a plugin is loaded, switched on or off, or removed. */
export function forgetPluginPages(): void {
  cached = null;
  void load().catch(() => undefined);
}
