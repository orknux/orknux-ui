/**
 * Frame-by-frame turn-taking and noise-floor state machine for `VoiceMode`.
 *
 * Kept pure (no DOM, no `AudioContext`, no `MediaRecorder`) so the audio
 * thresholds, ambient-noise recovery, barge-in hold, silent-buffer rollover,
 * and unattended-microphone fuse can be verified behaviorally in Node tests
 * without faking real-time audio clocks (#164).
 */

/**
 * Loud enough to be somebody talking rather than a room being quiet.
 *
 * Sits just above the level the circle treats as a room rather than a voice.
 */
export const SPEECH_LEVEL = 0.02;

/** Below this, the circle is still: a room's own noise is not a voice. */
export const VISIBLE_LEVEL = 0.01;

/**
 * How long a silent recorder runs before rolling over and discarding its buffer.
 *
 * The microphone stays open between turns, including while the model thinks and
 * reads its answer aloud. Without rolling silent buffers, minutes of pre-speech
 * silence pile up in the recording — inflating the WAV sent to whisper and
 * eating into `unattendedMs` before the person has even started speaking (#164).
 */
export const SILENT_ROLL_MS = 60_000;

/**
 * How long a flat, unmodulated signal below `SPEECH_LEVEL` must persist before
 * it is treated as the room's new ambient noise floor.
 *
 * Chosen well under the default 1000 ms barge-in hold so a sudden fan or AC
 * turning on in a quiet room adapts the floor before it can trigger `bargeIn`
 * or hold a turn open indefinitely.
 */
const STEADY_NOISE_MS = 600;

/**
 * Maximum max/min ratio within a steady-noise run.
 *
 * Steady ambient noise (fan, hum, AC) stays nearly flat over 600 ms; human
 * speech is amplitude-modulated across syllables and words, so it breaks this
 * ratio and leaves the room floor alone.
 */
const STEADY_NOISE_RATIO = 1.35;

/**
 * How long audio must remain at or above `SPEECH_LEVEL` to confirm genuine
 * loud speech rather than a single-frame click (e.g. a switch turning a fan on).
 */
const LOUD_SPEECH_MS = 100;

/**
 * Minimum voiced duration before a subsequent quiet dip counts as syllable
 * modulation rather than a single-frame click followed by silence.
 */
const MIN_SYLLABLE_MS = 100;

export interface VoiceTurnSettings {
  pauseMs: number;
  overRoom: number;
  unattendedMs: number;
  bargeMs: number;
}

export interface VoiceFrameInput {
  now: number;
  loudness: number;
  muted: boolean;
  interruptible: boolean;
  settings: VoiceTurnSettings;
}

export interface VoiceFrameResult {
  aVoice: boolean;
  bargeIn: boolean;
  shouldStop: boolean;
  /** True when at least one voice frame has been heard in this recording. */
  anythingSaid: boolean;
  /** Current room noise floor estimate. */
  floor: number;
}

export interface VoiceTurnDetector {
  step: (input: VoiceFrameInput) => VoiceFrameResult;
  anythingSaid: () => boolean;
}

export function createVoiceTurnDetector(startedAt: number): VoiceTurnDetector {
  let firstSpokeAt: number | null = null;
  let spokeAt: number | null = null;
  let confirmedSpeech = false;
  let hasQualifiedUtterance = false;
  let floor = SPEECH_LEVEL;

  let steadySince: number | null = null;
  let steadyMin = 0;
  let steadyMax = 0;
  let loudSince: number | null = null;

  let voiceRunStart: number | null = null;
  let syllableQualified = false;
  let lastVoiceAt: number | null = null;
  let lastVoiceLoudness = 0;
  let modulatedDipAt: number | null = null;

  let overAnswerSince: number | null = null;
  let overAnswerLast = 0;

  return {
    step({ now, loudness, muted, interruptible, settings }: VoiceFrameInput): VoiceFrameResult {
      const { pauseMs, overRoom, unattendedMs, bargeMs } = settings;

      const aVoice =
        !muted &&
        (loudness > Math.max(floor * overRoom, VISIBLE_LEVEL) || loudness > SPEECH_LEVEL);

      if (aVoice) {
        if (firstSpokeAt === null) firstSpokeAt = now;
        spokeAt = now;
        if (voiceRunStart === null) voiceRunStart = now;
        if (now - voiceRunStart >= MIN_SYLLABLE_MS) {
          syllableQualified = true;
          hasQualifiedUtterance = true;
        }
        // Returning to voice after a recent quiet dip between syllables is
        // amplitude modulation, not steady ambient noise.
        if (modulatedDipAt !== null && now - modulatedDipAt <= 1_000) {
          confirmedSpeech = true;
          hasQualifiedUtterance = true;
        }
        lastVoiceAt = now;
        lastVoiceLoudness = loudness;
      } else {
        voiceRunStart = null;
        if (
          !muted &&
          syllableQualified &&
          lastVoiceAt !== null &&
          now - lastVoiceAt <= 500 &&
          loudness * STEADY_NOISE_RATIO < lastVoiceLoudness
        ) {
          modulatedDipAt = now;
          syllableQualified = false;
        } else if (lastVoiceAt !== null && now - lastVoiceAt > 500) {
          syllableQualified = false;
        }
      }

      /*
       * Track the room's noise floor without letting a long monologue drag it
       * up toward speaking loudness, while still recovering when a quiet room
       * suddenly becomes steadily noisy (#164).
       *
       * - Quieter frames pull `floor` down immediately.
       * - Non-voice frames let `floor` drift up slowly.
       * - A flat, unmodulated signal below `SPEECH_LEVEL` that persists for
       *   `steadyWindowMs` raises `floor` to match the new ambient level.
       *   Only shorten `steadyWindowMs` under `bargeMs` while `interruptible`
       *   is true (so playback cannot be interrupted by a fan even at the
       *   250 ms minimum); during normal listening keep the full 600 ms window
       *   so short soft syllables are never misclassified as steady noise.
       * - If no genuine (loud or modulated) speech preceded that steady noise,
       *   the tentative `spokeAt` is cleared so noise alone is never sent to
       *   transcription.
       */
      const steadyWindowMs =
        !confirmedSpeech && interruptible && bargeMs > 0
          ? Math.min(STEADY_NOISE_MS, Math.max(120, Math.floor(bargeMs * 0.75)))
          : STEADY_NOISE_MS;

      if (loudness < floor) {
        floor = loudness;
        steadySince = null;
        loudSince = null;
      } else if (!aVoice) {
        floor = floor * 0.999 + loudness * 0.001;
        steadySince = null;
        loudSince = null;
      } else if (loudness < SPEECH_LEVEL) {
        loudSince = null;
        if (steadySince === null) {
          steadySince = now;
          steadyMin = loudness;
          steadyMax = loudness;
        } else {
          const nextMin = Math.min(steadyMin, loudness);
          const nextMax = Math.max(steadyMax, loudness);
          if (nextMax <= nextMin * STEADY_NOISE_RATIO) {
            steadyMin = nextMin;
            steadyMax = nextMax;
            if (now - steadySince >= steadyWindowMs) {
              floor = Math.max(floor, steadyMin);
              steadySince = null;
              if (!confirmedSpeech) {
                firstSpokeAt = null;
                spokeAt = null;
                hasQualifiedUtterance = false;
                overAnswerSince = null;
              }
            }
          } else {
            if (syllableQualified) confirmedSpeech = true;
            steadySince = now;
            steadyMin = loudness;
            steadyMax = loudness;
          }
        }
      } else {
        steadySince = null;
        if (loudSince === null) loudSince = now;
        else if (now - loudSince >= LOUD_SPEECH_MS) confirmedSpeech = true;
      }

      let bargeIn = false;
      if (!interruptible || bargeMs <= 0) {
        overAnswerSince = null;
      } else if (aVoice) {
        if (overAnswerSince === null || now - overAnswerLast > bargeMs / 2) overAnswerSince = now;
        overAnswerLast = now;
        if (confirmedSpeech && now - overAnswerSince >= bargeMs) {
          overAnswerSince = null;
          bargeIn = true;
        }
      }

      const quietLongEnough = spokeAt !== null && now - spokeAt > pauseMs;
      const idleRoll = spokeAt === null && now - startedAt > Math.min(SILENT_ROLL_MS, unattendedMs);
      const goneOnTooLong = firstSpokeAt !== null && now - firstSpokeAt > unattendedMs;

      return {
        aVoice,
        bargeIn,
        shouldStop: quietLongEnough || idleRoll || goneOnTooLong,
        anythingSaid: spokeAt !== null && hasQualifiedUtterance,
        floor,
      };
    },
    anythingSaid: () => spokeAt !== null && hasQualifiedUtterance,
  };
}
