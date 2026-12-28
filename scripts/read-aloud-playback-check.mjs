/**
 * Behavioral checks for `src/components/audioPlayback.ts` (#163).
 *
 * Pure Node check — runs with `node scripts/read-aloud-playback-check.mjs`
 * (Node 22+ native TypeScript stripping, no browser or server needed).
 */
import assert from 'node:assert/strict';

import { startAudioPlayback } from '../src/components/audioPlayback.ts';

function fakeClock() {
  let time = 0;
  let nextId = 1;
  const intervals = new Map();
  return {
    clock: {
      now: () => time,
      setInterval: (fn, ms) => {
        const id = nextId++;
        intervals.set(id, { fn, ms, nextAt: time + ms });
        return id;
      },
      clearInterval: (id) => {
        intervals.delete(id);
      },
    },
    advance(ms) {
      const target = time + ms;
      while (time < target) {
        let nextTick = target;
        for (const entry of intervals.values()) {
          if (entry.nextAt < nextTick) nextTick = entry.nextAt;
        }
        time = nextTick;
        for (const entry of [...intervals.values()]) {
          if (entry.nextAt <= time) {
            entry.nextAt += entry.ms;
            entry.fn();
          }
        }
      }
    },
    activeTimers: () => intervals.size,
  };
}

function fakeAudio(duration = 3.0) {
  const listeners = new Map();
  const audio = {
    currentTime: 0,
    duration,
    ended: false,
    paused: false,
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add({ fn, once: Boolean(opts?.once) });
    },
    removeEventListener(type, fn) {
      const set = listeners.get(type);
      if (!set) return;
      for (const item of [...set]) {
        if (item.fn === fn) set.delete(item);
      }
    },
    emit(type) {
      const set = listeners.get(type);
      if (!set) return;
      for (const item of [...set]) {
        if (item.once) set.delete(item);
        item.fn();
      }
    },
    listenerCount() {
      let total = 0;
      for (const set of listeners.values()) total += set.size;
      return total;
    },
    play: () => Promise.resolve(),
  };
  return audio;
}

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

await check('normal playback resolves on ended and cleans up timers/listeners', async () => {
  const { clock, advance, activeTimers } = fakeClock();
  const audio = fakeAudio(2.0);
  let played = false;
  let resolved = false;

  const { finished } = startAudioPlayback(audio, {
    clock,
    onPlaying: () => { played = true; },
  });
  void finished.then(() => { resolved = true; });

  audio.emit('playing');
  assert.equal(played, true);

  for (let t = 0.25; t < 2.0; t += 0.25) {
    audio.currentTime = t;
    audio.emit('timeupdate');
    advance(250);
    await Promise.resolve();
    assert.equal(resolved, false, `cut off early at t=${t}`);
  }

  audio.currentTime = 2.0;
  audio.ended = true;
  audio.emit('ended');
  await finished;
  assert.equal(resolved, true);
  assert.equal(activeTimers(), 0);
  assert.equal(audio.listenerCount(), 0);
});

await check('missed ended event at duration resolves after endGraceMs', async () => {
  const { clock, advance, activeTimers } = fakeClock();
  const audio = fakeAudio(2.0);
  let resolved = false;

  const { finished } = startAudioPlayback(audio, { clock });
  void finished.then(() => { resolved = true; });

  audio.emit('playing');
  audio.currentTime = 1.97;
  audio.emit('timeupdate');

  advance(250);
  await Promise.resolve();
  assert.equal(resolved, false, 'should wait for endGraceMs before resolving');

  advance(250);
  await finished;
  assert.equal(resolved, true);
  assert.equal(activeTimers(), 0);
  assert.equal(audio.listenerCount(), 0);
});

await check('pause fired at end of clip without ended resolves immediately', async () => {
  const { clock, activeTimers } = fakeClock();
  const audio = fakeAudio(2.0);

  const { finished } = startAudioPlayback(audio, { clock });
  audio.emit('playing');
  audio.currentTime = 1.98;
  audio.paused = true;
  audio.emit('pause');

  await finished;
  assert.equal(activeTimers(), 0);
  assert.equal(audio.listenerCount(), 0);
});

await check('stalled playback mid-clip resolves after stallTimeoutMs without hanging forever', async () => {
  const { clock, advance, activeTimers } = fakeClock();
  const audio = fakeAudio(10.0);
  let resolved = false;

  const { finished } = startAudioPlayback(audio, { clock });
  void finished.then(() => { resolved = true; });

  audio.emit('playing');
  audio.currentTime = 1.0;
  audio.emit('timeupdate');

  // Still making progress for 5 seconds -> never cut off.
  for (let i = 0; i < 10; i += 1) {
    advance(500);
    audio.currentTime += 0.25;
    audio.emit('timeupdate');
    await Promise.resolve();
    assert.equal(resolved, false, 'live advancing playback must not be cut off');
  }

  // Now audio freezes mid-clip (no ended, no error, currentTime stuck).
  advance(2_250);
  await Promise.resolve();
  assert.equal(resolved, false);

  advance(500);
  await finished;
  assert.equal(resolved, true);
  assert.equal(activeTimers(), 0);
});

await check('repeated playing events at a frozen position still resolve after stallTimeoutMs', async () => {
  const { clock, advance, activeTimers } = fakeClock();
  const audio = fakeAudio(10.0);
  let resolved = false;

  const { finished } = startAudioPlayback(audio, { clock });
  void finished.then(() => { resolved = true; });

  audio.emit('playing');
  audio.currentTime = 1.5;
  audio.emit('timeupdate');

  // Re-emit playing every 1 s at the frozen position; must not defeat the 2.5 s watchdog.
  advance(1_000);
  audio.emit('playing');
  await Promise.resolve();
  assert.equal(resolved, false);

  advance(1_000);
  audio.emit('playing');
  await Promise.resolve();
  assert.equal(resolved, false);

  advance(500);
  await finished;
  assert.equal(resolved, true);
  assert.equal(activeTimers(), 0);
  assert.equal(audio.listenerCount(), 0);
});

await check('abort and emptied events resolve immediately', async () => {
  for (const event of ['abort', 'emptied']) {
    const { clock, activeTimers } = fakeClock();
    const audio = fakeAudio(3.0);
    const { finished } = startAudioPlayback(audio, { clock });
    audio.emit(event);
    await finished;
    assert.equal(activeTimers(), 0);
    assert.equal(audio.listenerCount(), 0);
  }
});

await check('never-starting blob resolves after startTimeoutMs', async () => {
  const { clock, advance, activeTimers } = fakeClock();
  const audio = fakeAudio(NaN);
  audio.play = () => new Promise(() => {});
  let resolved = false;

  const { finished } = startAudioPlayback(audio, { clock });
  void finished.then(() => { resolved = true; });

  advance(4_750);
  await Promise.resolve();
  assert.equal(resolved, false);

  advance(500);
  await finished;
  assert.equal(resolved, true);
  assert.equal(activeTimers(), 0);
});

console.log(`ALL PASS (${passed} checks)`);
