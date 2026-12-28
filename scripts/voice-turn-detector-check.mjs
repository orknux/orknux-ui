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
 *    during AI playback must recover the floor before bargeInMs — including at
 *    the server's 250 ms minimum — never interrupt playback, never hold a turn
 *    open, and never submit a noise-only recording to transcription.
 */
for (const bargeMs of [1_000, 250]) {
  check(`quiet room becoming steadily noisy (bargeMs=${bargeMs}) neither triggers bargeIn nor transcribes noise`, () => {
    const settings = { ...DEFAULTS, bargeMs };
    const det = createVoiceTurnDetector(0);
    let now = 0;

    // Quiet room (0.003) for 1 second while AI is speaking.
    for (let i = 0; i < 50; i += 1) {
      now += FRAME_MS;
      const res = det.step({ now, loudness: 0.003, muted: false, interruptible: true, settings });
      assert.equal(res.bargeIn, false);
      assert.equal(res.shouldStop, false);
    }

    // Sudden steady background noise (0.015 +/- 0.0004) while AI is still speaking.
    for (let i = 0; i < 400; i += 1) {
      now += FRAME_MS;
      const loudness = 0.015 + (i % 2 === 0 ? 0.0004 : -0.0004);
      const res = det.step({ now, loudness, muted: false, interruptible: true, settings });
      assert.equal(res.bargeIn, false, `steady ambient noise triggered bargeIn at ${now}ms`);
    }

    // After steady noise settles, nothing should be marked as spoken (no transcription),
    // and ongoing steady noise must stay non-voice.
    assert.equal(det.anythingSaid(), false, 'noise alone must not produce a transcription');
    const after = det.step({ now: now + FRAME_MS, loudness: 0.015, muted: false, interruptible: true, settings });
    assert.equal(after.aVoice, false, 'settled steady noise must not count as voice');
    assert.equal(after.bargeIn, false);
  });

  check(`steady noise (620 ms) + 20 ms quiet dip + steady noise (bargeMs=${bargeMs}) neither triggers bargeIn nor transcribes`, () => {
    const settings = { ...DEFAULTS, bargeMs };
    const det = createVoiceTurnDetector(0);
    let now = 0;

    for (let i = 0; i < 50; i += 1) {
      now += FRAME_MS;
      det.step({ now, loudness: 0.003, muted: false, interruptible: true, settings });
    }

    // 620 ms of steady noise at 0.015 (triggers recovery).
    for (let i = 0; i < 31; i += 1) {
      now += FRAME_MS;
      const res = det.step({ now, loudness: 0.015, muted: false, interruptible: true, settings });
      assert.equal(res.bargeIn, false);
    }

    // One 20 ms quiet frame at 0.003.
    now += FRAME_MS;
    det.step({ now, loudness: 0.003, muted: false, interruptible: true, settings });

    // Followed by ongoing steady noise at 0.015.
    for (let i = 0; i < 100; i += 1) {
      now += FRAME_MS;
      const res = det.step({ now, loudness: 0.015, muted: false, interruptible: true, settings });
      assert.equal(res.bargeIn, false, `post-recovery noise dip triggered bargeIn at ${now}ms`);
    }

    assert.equal(det.anythingSaid(), false, 'post-recovery noise dip must not produce a transcription');
  });
}

check('steady noise (620 ms) + 100 ms silence + 160 ms loud speech does not barge in early at bargeMs=250', () => {
  const settings = { ...DEFAULTS, bargeMs: 250 };
  const det = createVoiceTurnDetector(0);
  let now = 0;

  for (let i = 0; i < 50; i += 1) {
    now += FRAME_MS;
    det.step({ now, loudness: 0.003, muted: false, interruptible: true, settings });
  }

  // 620 ms of steady noise at 0.015 (triggers recovery on frame 31).
  for (let i = 0; i < 31; i += 1) {
    now += FRAME_MS;
    const res = det.step({ now, loudness: 0.015, muted: false, interruptible: true, settings });
    assert.equal(res.bargeIn, false);
  }

  // 100 ms of silence (within bargeMs / 2 = 125 ms bridge if recovery frame had armed overAnswerSince).
  for (let i = 0; i < 5; i += 1) {
    now += FRAME_MS;
    const res = det.step({ now, loudness: 0.003, muted: false, interruptible: true, settings });
    assert.equal(res.bargeIn, false);
  }

  // 160 ms (8 frames) of loud speech at 0.05 — still under bargeMs=250, must NOT barge in yet.
  for (let i = 0; i < 8; i += 1) {
    now += FRAME_MS;
    const res = det.step({ now, loudness: 0.05, muted: false, interruptible: true, settings });
    assert.equal(res.bargeIn, false, `loud speech barged in early at ${(i + 1) * FRAME_MS}ms`);
  }

  // Continuing loud speech past 250 ms DOES trigger bargeIn.
  let barged = false;
  for (let i = 0; i < 8; i += 1) {
    now += FRAME_MS;
    const res = det.step({ now, loudness: 0.05, muted: false, interruptible: true, settings });
    if (res.bargeIn) {
      barged = true;
      break;
    }
  }
  assert.equal(barged, true, 'loud speech should trigger bargeIn once it satisfies bargeMs=250');
});

/**
 * 2b. A brief transient (20 ms or 80 ms at 0.04, under LOUD_SPEECH_MS) followed
 *     by steady background noise (0.015) — immediately or after a 20 ms quiet
 *     frame — must neither interrupt playback (even at bargeMs=250) nor submit
 *     the noise-only recording.
 */
for (const bargeMs of [1_000, 250]) {
  for (const [clickFrames, quietGap] of [
    [1, false],
    [1, true],
    [4, false],
  ]) {
    const clickMs = clickFrames * FRAME_MS;
    check(
      `${clickMs} ms transient${quietGap ? ' + 20 ms quiet' : ''} + steady noise (bargeMs=${bargeMs}) neither triggers bargeIn nor transcribes`,
      () => {
        const settings = { ...DEFAULTS, bargeMs };
        const det = createVoiceTurnDetector(0);
        let now = 0;

        // Quiet room (0.003) for 1 second while AI is speaking.
        for (let i = 0; i < 50; i += 1) {
          now += FRAME_MS;
          det.step({ now, loudness: 0.003, muted: false, interruptible: true, settings });
        }

        // Brief transient at 0.04 (< LOUD_SPEECH_MS).
        for (let i = 0; i < clickFrames; i += 1) {
          now += FRAME_MS;
          const click = det.step({ now, loudness: 0.04, muted: false, interruptible: true, settings });
          assert.equal(click.bargeIn, false);
        }

        if (quietGap) {
          now += FRAME_MS;
          const gap = det.step({ now, loudness: 0.003, muted: false, interruptible: true, settings });
          assert.equal(gap.bargeIn, false);
        }

        // Followed by steady 0.015 background noise.
        for (let i = 0; i < 400; i += 1) {
          now += FRAME_MS;
          const loudness = 0.015 + (i % 2 === 0 ? 0.0004 : -0.0004);
          const res = det.step({ now, loudness, muted: false, interruptible: true, settings });
          assert.equal(res.bargeIn, false, `${clickMs} ms transient + steady noise triggered bargeIn at ${now}ms`);
        }

        assert.equal(det.anythingSaid(), false, `${clickMs} ms transient + steady noise must not produce a transcription`);
      },
    );
  }
}

/**
 * 2c. A brief 20 ms below-threshold transient (0.019) followed by steady noise
 *     (0.013) exceeds STEADY_NOISE_RATIO on frame 2, but must not confirm speech
 *     before MIN_SYLLABLE_MS, interrupt playback, or submit audio.
 */
for (const bargeMs of [1_000, 250]) {
  check(
    `20 ms sub-threshold spike (0.019) + steady noise (0.013) (bargeMs=${bargeMs}) neither triggers bargeIn nor transcribes`,
    () => {
      const settings = { ...DEFAULTS, bargeMs };
      const det = createVoiceTurnDetector(0);
      let now = 0;

      for (let i = 0; i < 50; i += 1) {
        now += FRAME_MS;
        det.step({ now, loudness: 0.003, muted: false, interruptible: true, settings });
      }

      // Single 20 ms frame at 0.019 (< SPEECH_LEVEL).
      now += FRAME_MS;
      const spike = det.step({ now, loudness: 0.019, muted: false, interruptible: true, settings });
      assert.equal(spike.bargeIn, false);

      // Followed immediately by steady 0.013 background noise (0.019 / 0.013 > 1.35).
      for (let i = 0; i < 400; i += 1) {
        now += FRAME_MS;
        const loudness = 0.013 + (i % 2 === 0 ? 0.0003 : -0.0003);
        const res = det.step({ now, loudness, muted: false, interruptible: true, settings });
        assert.equal(res.bargeIn, false, `sub-threshold spike + steady noise triggered bargeIn at ${now}ms`);
      }

      assert.equal(det.anythingSaid(), false, 'sub-threshold spike + steady noise must not produce a transcription');
    },
  );
}

/**
 * 2d. An isolated 20 ms click (0.04) followed by silence must be discarded
 *     without submitting a recording to transcription, whereas a genuine short
 *     soft utterance (200 ms at 0.015) followed by silence must be transcribed.
 */
check('isolated 20 ms click followed by silence does not transcribe', () => {
  const det = createVoiceTurnDetector(0);
  let now = 0;

  for (let i = 0; i < 50; i += 1) {
    now += FRAME_MS;
    det.step({ now, loudness: 0.003, muted: false, interruptible: false, settings: DEFAULTS });
  }

  // Single 20 ms click at 0.04.
  now += FRAME_MS;
  det.step({ now, loudness: 0.04, muted: false, interruptible: false, settings: DEFAULTS });

  // Followed by 3 seconds of silence.
  let stopped = false;
  for (let i = 0; i < 150; i += 1) {
    now += FRAME_MS;
    const res = det.step({ now, loudness: 0.003, muted: false, interruptible: false, settings: DEFAULTS });
    if (res.shouldStop) {
      stopped = true;
      assert.equal(res.anythingSaid, false, 'isolated click must not be transcribed');
      break;
    }
  }
  assert.equal(stopped, true);
  assert.equal(det.anythingSaid(), false, 'isolated click must leave anythingSaid() === false');
});

for (const [frames, interruptible, bargeMs] of [
  [5, false, 1_000],
  [10, false, 1_000],
  [17, true, 250],
]) {
  const ms = frames * FRAME_MS;
  check(
    `genuine short soft utterance (${ms} ms / ${frames} frames at 0.015, interruptible=${interruptible}, bargeMs=${bargeMs}) followed by silence is transcribed`,
    () => {
      const settings = { ...DEFAULTS, bargeMs };
      const det = createVoiceTurnDetector(0);
      let now = 0;

      for (let i = 0; i < 50; i += 1) {
        now += FRAME_MS;
        det.step({ now, loudness: 0.003, muted: false, interruptible, settings });
      }

      for (let i = 0; i < frames; i += 1) {
        now += FRAME_MS;
        det.step({ now, loudness: 0.015, muted: false, interruptible, settings });
      }

      // Followed by 2.6 seconds of silence.
      let stopped = false;
      for (let i = 0; i < 140; i += 1) {
        now += FRAME_MS;
        const res = det.step({ now, loudness: 0.003, muted: false, interruptible, settings });
        if (res.shouldStop) {
          stopped = true;
          assert.equal(res.anythingSaid, true, `${ms} ms soft utterance must be transcribed`);
          break;
        }
      }
      assert.equal(stopped, true);
      assert.equal(det.anythingSaid(), true, `${ms} ms soft utterance must leave anythingSaid() === true`);
    },
  );
}

/**
 * 3. Genuine speech followed by sudden steady ambient noise (0.015) must still
 *    end the turn after pauseMs and preserve anythingSaid=true for transcription.
 */
check('genuine speech followed by steady ambient noise is preserved for transcription', () => {
  const det = createVoiceTurnDetector(0);
  let now = 0;

  // Quiet room (0.003) for 1 second.
  for (let i = 0; i < 50; i += 1) {
    now += FRAME_MS;
    det.step({ now, loudness: 0.003, muted: false, interruptible: false, settings: DEFAULTS });
  }

  // Genuine speech for 1 second.
  for (let i = 0; i < 50; i += 1) {
    now += FRAME_MS;
    const loudness = i % 10 < 2 ? 0.004 : 0.04;
    const res = det.step({ now, loudness, muted: false, interruptible: false, settings: DEFAULTS });
    assert.equal(res.shouldStop, false);
  }

  // User stops speaking just as a steady 0.015 fan turns on.
  let stopped = false;
  for (let i = 0; i < 300; i += 1) {
    now += FRAME_MS;
    const loudness = 0.015 + (i % 2 === 0 ? 0.0004 : -0.0004);
    const res = det.step({ now, loudness, muted: false, interruptible: false, settings: DEFAULTS });
    if (res.shouldStop) {
      stopped = true;
      assert.equal(res.anythingSaid, true, 'genuine speech preceding steady noise must be transcribed');
      break;
    }
  }
  assert.equal(stopped, true, 'turn with genuine speech followed by steady noise should still end cleanly');
});

/**
 * 3b. Soft speech alone (340 ms at 0.015, 60 ms dip at 0.004, no preceding loud
 *     speech) at the minimum bargeMs=250 must reach transcription — both while
 *     listening (!interruptible) and when starting during playback (interruptible).
 */
for (const interruptible of [false, true]) {
  check(`soft speech alone at bargeMs=250 (interruptible=${interruptible}) reaches transcription`, () => {
    const settings = { ...DEFAULTS, bargeMs: 250 };
    const det = createVoiceTurnDetector(0);
    let now = 0;

    // 1 second of quiet room (0.003).
    for (let i = 0; i < 50; i += 1) {
      now += FRAME_MS;
      det.step({ now, loudness: 0.003, muted: false, interruptible, settings });
    }

    // 10 seconds of soft speech alone: 340 ms at 0.015 + 60 ms dip at 0.004.
    let barged = false;
    for (let i = 0; i < 10_000 / FRAME_MS; i += 1) {
      now += FRAME_MS;
      const phase = i % 20;
      const loudness = phase < 3 ? 0.004 : 0.015;
      const res = det.step({ now, loudness, muted: false, interruptible, settings });
      if (res.bargeIn) barged = true;
      assert.equal(res.shouldStop, false, `soft speech cut off early at ${now}ms`);
    }
    if (interruptible) {
      assert.equal(barged, true, 'soft speech alone at bargeMs=250 must interrupt playback');
    }

    // 2.6 seconds of silence ends the turn with anythingSaid=true.
    let stopped = false;
    for (let i = 0; i < 140; i += 1) {
      now += FRAME_MS;
      const res = det.step({ now, loudness: 0.003, muted: false, interruptible, settings });
      if (res.shouldStop) {
        stopped = true;
        assert.equal(res.anythingSaid, true, 'soft speech alone must be transcribed');
        break;
      }
    }
    assert.equal(stopped, true, 'soft speech turn should end cleanly after pauseMs');
  });
}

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
