import { useEffect, useRef } from 'react';

/**
 * Something saved, said to every open page of this browser - this tab and the
 * others - so a list read earlier is read again when what it lists changes.
 *
 * An agent's settings read the workspace's connections once, as the page
 * opened: a connection switched from SMTP to an IMAP inbox in another tab
 * stayed SMTP there until the settings were opened again, and the mail tools
 * stayed greyed out with it. The change is announced where it is made - by the
 * GraphQL client, after a mutation that changes connections succeeds (see
 * `TOPIC_OF` in api/client.ts) - and a list that shows them listens.
 *
 * A BroadcastChannel reaches the other tabs; the page that made the change
 * hears it through a window event, since a channel does not deliver to itself.
 * A browser without the channel still hears its own changes.
 */
export type ChangeTopic = 'connections';

const CHANNEL = 'orknux.changes';
const EVENT = 'orknux:changed';

let channel: BroadcastChannel | null = null;
function open(): BroadcastChannel | null {
  if (channel === null && typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(CHANNEL);
  return channel;
}

export function announceChange(topic: ChangeTopic): void {
  open()?.postMessage(topic);
  window.dispatchEvent(new CustomEvent<ChangeTopic>(EVENT, { detail: topic }));
}

/** Calls `then` whenever `topic` changes, in this tab or another. */
export function useChanged(topic: ChangeTopic, then: () => void): void {
  const latest = useRef(then);
  latest.current = then;
  useEffect(() => {
    const heard = (said: unknown) => {
      if (said === topic) latest.current();
    };
    const fromOthers = (event: MessageEvent) => heard(event.data);
    const fromHere = (event: Event) => heard((event as CustomEvent<ChangeTopic>).detail);
    const listening = open();
    listening?.addEventListener('message', fromOthers);
    window.addEventListener(EVENT, fromHere);
    return () => {
      listening?.removeEventListener('message', fromOthers);
      window.removeEventListener(EVENT, fromHere);
    };
  }, [topic]);
}
