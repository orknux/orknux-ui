/**
 * Behavioral checks for `src/components/voiceTurnDetector.ts` (#164).
 *
 * Pure Node check — runs with `node scripts/voice-turn-detector-check.mjs`
 * (Node 22+ native TypeScript stripping, no browser or server needed).
 */
import assert from 'node:assert/strict';

import { SILENT_ROLL_MS, createVoiceTurnDetector } from '../src/components/voiceTurnDetector.ts';

const DEFAULTS = {
  pauseMs: 2_500,
  overRoom: 2.5,
  unattendedMs: 600_000,
  bargeMs: 1_000,
};

const FRAME_MS = 20;

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

/**
 * 1. Long monologue (5 minutes) with loud peaks followed by softer phrases
 *    below SPEECH_LEVEL (0.02) must NOT drift the noise floor up or cut off
 *    mid-sentence.
 */
check('long monologue preserves softer phrases without floor drift', () => {
  const det = createVoiceTurnDetector(0);
  let now = 0;

  // 1 second of quiet room (0.003) establishes the room noise floor.
  for (let i = 0; i < 50; i += 1) {
    now += FRAME_MS;
    const res = det.step({ now, loudness: 0.003, muted: false, interruptible: false, settings: DEFAULTS });
    assert.equal(res.aVoice, false);
    assert.equal(res.shouldStop, false);
  }

  // 4 minutes of loud continuous speech (alternating 0.08 peaks and 0.025 valleys
  // with occasional 0.004 breath dips every ~600 ms).
  for (let i = 0; i < (4 * 60_000) / FRAME_MS; i += 1) {
    now += FRAME_MS;
    const phase = i % 30;
    const loudness = phase < 2 ? 0.004 : phase % 2 === 0 ? 0.08 : 0.03;
    const res = det.step({ now, loudness, muted: false, interruptible: false, settings: DEFAULTS });
    assert.equal(res.shouldStop, false, `cut off early during loud part at ${now}ms`);
  }

  // Now 1 minute of softer speech (0.015 — below SPEECH_LEVEL=0.02, above 0.003*2.5=0.0075)
  // with natural syllable modulation (0.015 / 0.004).
  for (let i = 0; i < 60_000 / FRAME_MS; i += 1) {
    now += FRAME_MS;
    const phase = i % 20;
    const loudness = phase < 3 ? 0.004 : 0.015;
    const res = det.step({ now, loudness, muted: false, interruptible: false, settings: DEFAULTS });
    assert.equal(res.shouldStop, false, `cut off mid-sentence during softer phrase at ${now}ms (floor=${res.floor})`);
  }

  // Finally, 2.6 seconds of silence ends the turn cleanly.
  let stopped = false;
  for (let i = 0; i < 140; i += 1) {
    now += FRAME_MS;
    const res = det.step({ now, loudness: 0.003, muted: false, interruptible: false, settings: DEFAULTS });
    if (res.shouldStop) {
      stopped = true;
      assert.equal(res.anythingSaid, true);
      break;
    }
  }
  assert.equal(stopped, true, 'turn should end after pauseMs of silence');
});

/**
 * 2. Quiet room (0.003) that suddenly becomes steadily noisy (0.015 fan/AC)
 *    during AI playback must recover the floor before bargeInMs (1000 ms),
 *    never interrupt playback, and never hold a turn open indefinitely.
 */
check('quiet room becoming steadily noisy neither triggers bargeIn nor holds a turn open', () => {
  const det = createVoiceTurnDetector(0);
  let now = 0;

  // Quiet room (0.003) for 1 second while AI is speaking.
  for (let i = 0; i < 50; i += 1) {
    now += FRAME_MS;
    const res = det.step({ now, loudness: 0.003, muted: false, interruptible: true, settings: DEFAULTS });
    assert.equal(res.bargeIn, false);
    assert.equal(res.shouldStop, false);
  }

  // Sudden steady background noise (0.015 +/- 0.0005) while AI is still speaking.
  let stoppedAt = null;
  for (let i = 0; i < 400; i += 1) {
    now += FRAME_MS;
    const loudness = 0.015 + (i % 2 === 0 ? 0.0004 : -0.0004);
    const res = det.step({ now, loudness, muted: false, interruptible: true, settings: DEFAULTS });
    assert.equal(res.bargeIn, false, `steady ambient noise triggered bargeIn at ${now}ms`);
    if (res.shouldStop) {
      stoppedAt = now;
      break;
    }
  }
  assert.notEqual(stoppedAt, null, 'turn was held open indefinitely by steady ambient noise');
  assert.ok(stoppedAt < 5_000, `steady ambient noise should settle quickly, stopped at ${stoppedAt}ms`);

  // After the recorder restarts in the now-noisy room (floor starts at SPEECH_LEVEL=0.02,
  // drops to 0.015), steady 0.015 noise must not open a new turn or trigger bargeIn.
  const next = createVoiceTurnDetector(stoppedAt);
  let t = stoppedAt;
  for (let i = 0; i < 200; i += 1) {
    t += FRAME_MS;
    const loudness = 0.015 + (i % 2 === 0 ? 0.0004 : -0.0004);
    const res = next.step({ now: t, loudness, muted: false, interruptible: true, settings: DEFAULTS });
    assert.equal(res.aVoice, false, `steady noise in settled room should not count as voice at ${t}ms`);
    assert.equal(res.bargeIn, false);
  }
});

/**
 * 3. Pre-speech silence rolls over every SILENT_ROLL_MS with anythingSaid=false,
 *    and unattendedMs is measured from first speech rather than recorder start.
 */
check('silent buffer rolls over and unattendedMs starts from first speech', () => {
  // Silent rollover at SILENT_ROLL_MS.
  const silent = createVoiceTurnDetector(0);
  let rolled = false;
  for (let now = FRAME_MS; now <= SILENT_ROLL_MS + 100; now += FRAME_MS) {
    const res = silent.step({ now, loudness: 0.002, muted: false, interruptible: false, settings: DEFAULTS });
    if (res.shouldStop) {
      rolled = true;
      assert.equal(res.anythingSaid, false);
      assert.ok(now >= SILENT_ROLL_MS, `rolled too early at ${now}ms`);
      break;
    }
  }
  assert.equal(rolled, true, 'silent recorder should roll over at SILENT_ROLL_MS');

  // Speech starting at 50 s into a recording gets the full unattendedMs from firstSpokeAt.
  const settings = { ...DEFAULTS, unattendedMs: 300_000 };
  const det = createVoiceTurnDetector(0);
  for (let now = FRAME_MS; now <= 50_000; now += FRAME_MS) {
    const res = det.step({ now, loudness: 0.002, muted: false, interruptible: false, settings });
    assert.equal(res.shouldStop, false);
  }
  // Speak continuously for 290 s (total wall time 340 s > 300 s, but speech time 290 s < 300 s).
  for (let now = 50_000 + FRAME_MS; now <= 340_000; now += FRAME_MS) {
    const res = det.step({ now, loudness: 0.05, muted: false, interruptible: false, settings });
    assert.equal(res.shouldStop, false, `cut off before unattendedMs of actual speech at ${now}ms`);
  }
  // Continuing past 300 s of speech triggers the hard fuse.
  let hitFuse = false;
  for (let now = 340_000 + FRAME_MS; now <= 355_000; now += FRAME_MS) {
    const res = det.step({ now, loudness: 0.05, muted: false, interruptible: false, settings });
    if (res.shouldStop) {
      hitFuse = true;
      assert.equal(res.anythingSaid, true);
      break;
    }
  }
  assert.equal(hitFuse, true, 'unattendedMs fuse should still fire after full duration of speech');
});

/**
 * 4. Real modulated speech over AI playback still triggers bargeIn at bargeMs.
 */
check('modulated speech over AI playback triggers bargeIn', () => {
  const det = createVoiceTurnDetector(0);
  let now = 0;

  for (let i = 0; i < 50; i += 1) {
    now += FRAME_MS;
    det.step({ now, loudness: 0.003, muted: false, interruptible: true, settings: DEFAULTS });
  }

  let barged = false;
  for (let i = 0; i < 100; i += 1) {
    now += FRAME_MS;
    // Soft-to-medium modulated speech (0.014 to 0.035 with syllable dips).
    const phase = i % 15;
    const loudness = phase < 2 ? 0.004 : phase % 2 === 0 ? 0.035 : 0.015;
    const res = det.step({ now, loudness, muted: false, interruptible: true, settings: DEFAULTS });
    if (res.bargeIn) {
      barged = true;
      break;
    }
  }
  assert.equal(barged, true, 'real speech over AI playback should trigger bargeIn');
});

console.log(`ALL PASS (${passed} checks)`);
