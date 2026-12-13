import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

import { fetchPagePins, pinPage, unpinPage } from '../api/pins';
import type { PagePin } from '../api/pins';
import { sectionAt } from '../navigation';
import { pageSubject } from './pageSubject';

/**
 * The person's pinned pages, held once for the whole interface.
 *
 * Three places read them - the footer's "Pinned" section, the top bar's pin
 * toggle and the row in Quick actions - and a pin made in one has to show in
 * the other two at once, so they share this rather than each asking the server.
 * Kept between pages as well: every page draws its own shell, and a row that
 * emptied and refilled on each navigation would flicker under the cursor of
 * somebody reaching for it.
 */
interface PinsState {
  pins: PagePin[] | null;
  /** The last thing that went wrong pinning, unpinning or moving, until the next try. */
  problem: string | null;
}

let state: PinsState = { pins: null, problem: null };
const listeners = new Set<(next: PinsState) => void>();

function set(next: PinsState) {
  state = next;
  listeners.forEach((listener) => listener(next));
}

/** The pins and the last problem, asked again quietly on every mount: another device may have pinned something since. */
export function usePagePins(): PinsState {
  const [held, setHeld] = useState(state);
  useEffect(() => {
    listeners.add(setHeld);
    fetchPagePins()
      .then((pins) => set({ ...state, pins }))
      .catch(() => undefined);
    return () => {
      listeners.delete(setHeld);
    };
  }, []);
  return held;
}

/** Does one change to the row and keeps the row the server answers with, or what went wrong. */
export function changePins(doing: Promise<PagePin[]>): Promise<void> {
  set({ ...state, problem: null });
  return doing.then(
    (pins) => set({ pins, problem: null }),
    (cause: unknown) => set({ ...state, problem: cause instanceof Error ? cause.message : String(cause) }),
  );
}

/** Puts the problem away once it has been read. */
export function dismissPinProblem() {
  set({ ...state, problem: null });
}

/** An address without its fragment: what decides whether a pin is the page open now. */
export function withoutFragment(address: string): string {
  return address.replace(/#.*$/, '');
}

/** The longest name a new pin is given; renaming can say more, up to the server's 120. */
const TITLE_SEED = 60;

/**
 * What a new pin is called: what the page has open - the name the browser tab
 * shows (a document's, a workflow's), or else what the page told Quick Chat it
 * has open (an article, a feed source) - and otherwise the page's own name in
 * the navigation.
 */
export function pinTitle(pathname: string, title: string | undefined): string {
  const named = title ?? pageSubject()?.title ?? sectionAt(pathname)?.goTo.label ?? 'Orknux';
  const trimmed = named.trim() === '' ? 'Orknux' : named.trim();
  return trimmed.length > TITLE_SEED ? `${trimmed.slice(0, TITLE_SEED - 1)}…` : trimmed;
}

/** The page open now, as the top bar's toggle and Quick actions offer it: whether it is pinned, and the one switch. */
export interface PinHere {
  /** The pin for this page, or null where it has none. */
  current: PagePin | null;
  /** Pins this page, or unpins it where it is pinned. */
  toggle: () => void;
}

export function usePinHere(title: string | undefined): PinHere {
  const { pins } = usePagePins();
  const { pathname, search, hash } = useLocation();
  const here = `${pathname}${search}`;
  const current = pins?.find((pin) => withoutFragment(pin.address) === here) ?? null;
  const toggle = () => {
    if (current !== null) void changePins(unpinPage(current.id));
    else void changePins(pinPage(`${pathname}${search}${hash}`, pinTitle(pathname, title)));
  };
  return { current, toggle };
}
