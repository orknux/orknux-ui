import { useEffect, useRef } from 'react';

/**
 * A test somebody may give up on.
 *
 * Every Test and Check button waits on the server, and the server waits on
 * whatever is being tested: a host that drops packets holds the button at
 * "Testing…" until a timeout nobody on the page chose, with the form locked
 * behind it. So while one runs the same button stops it - pressed again, the
 * request is abandoned and the form is the person's again.
 *
 * Stopping is the browser giving up on the answer, not the server stopping:
 * what the server started runs on to its own limit and its answer is thrown
 * away. That is enough for what a test is - a question whose answer nobody
 * wants any more - and nothing a test does is left half-done by it.
 *
 * `begin()` hands out the signal for the request and abandons any earlier one;
 * `stop()` abandons the current one; `stopped(signal)` tells a handler, in its
 * `catch`, that the failure is the person's press rather than the test's, so it
 * says nothing. A page left mid-test abandons it too.
 */
export function useInterruptible(): {
  begin: () => AbortSignal;
  stop: () => void;
  stopped: (signal: AbortSignal) => boolean;
  current: (signal: AbortSignal) => boolean;
} {
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  return {
    begin: () => {
      running.current?.abort();
      const controller = new AbortController();
      running.current = controller;
      return controller.signal;
    },
    stop: () => running.current?.abort(),
    stopped: (signal) => signal.aborted,
    // An answer for a test that was stopped or replaced must not land on the page.
    current: (signal) => running.current?.signal === signal && !signal.aborted,
  };
}
