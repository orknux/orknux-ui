import { useSyncExternalStore } from 'react';

/**
 * The width below which the interface is laid out for a phone or a small tablet.
 *
 * The same number the stylesheets use in their `@media (max-width: 900px)`
 * rules, which cannot read a variable - so it is written there and here, and
 * this is the one place in the script that knows it. Above it nothing about the
 * desktop layout changes; below it the section links and the page's menu move
 * into the drawer the top bar's menu button opens, and a column collapsed on a
 * desktop is drawn open, because a drawer has no narrow state to be in.
 *
 * 900 rather than 768 so a tablet held upright gets the drawer too, and not
 * 1024, so a desktop window put on half of a 1920 screen keeps its menu beside
 * the page as it always has.
 */
export const NARROW_QUERY = '(max-width: 900px)';

function media(): MediaQueryList | null {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function' ? null : window.matchMedia(NARROW_QUERY);
}

function subscribe(listener: () => void): () => void {
  const list = media();
  if (list === null) return () => undefined;
  list.addEventListener('change', listener);
  return () => list.removeEventListener('change', listener);
}

function narrowNow(): boolean {
  return media()?.matches ?? false;
}

/** Whether the window is narrow enough for the phone layout, following the window as it is resized. */
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribe, narrowNow, () => false);
}
