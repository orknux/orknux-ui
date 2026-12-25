import { transcribe } from '../api/transcription';

/**
 * Speech into words while it is being said, with a model that only takes whole recordings.
 *
 * What is said is kept in phrases, one recording each, of a few sentences: the
 * model makes out the language from the recording alone, and a phrase cut at
 * every pause had it guessed anew for three words - Polish in the middle of
 * English. A phrase ends in a pause once it is long enough, never in a word
 * unless nobody pauses at all.
 * The phrase being said is transcribed again and again as it grows, so its
 * words appear and are put right while the person goes on; once it has ended it
 * is transcribed once more, whole, and left alone. Transcribing everything said
 * so far each time would do the same for one sentence and get slower with every
 * further one.
 *
 * One question at a time, oldest phrase first: that keeps the phrases in order,
 * and makes a slow model answer less often rather than fall behind.
 */

/** Loud enough to be a voice on its own, clear of the room, and the least that may count: voice mode's numbers. */
const SPEECH_LEVEL = 0.02;
const SPEECH_OVER_ROOM = 2.5;
const LEAST_LEVEL = 0.01;
/** Quiet for this long ends a phrase that has lasted {@link ENOUGH_MS}. Not a turn: the microphone stays open and the next one goes on after it. */
const PAUSE_MS = 800;
const ENOUGH_MS = 15_000;
/** From here on the space between two words will do, and at the last it is cut wherever it is: Whisper reads 30 seconds at a time. */
const LONG_MS = 21_000;
const BREATH_MS = 240;
const LONGEST_PHRASE_MS = 28_000;
/** Somebody thinking: the phrase is over whatever its length, sooner where enough was said to tell the language by. */
const THINKING_MS = 4_000;
const LONG_THINKING_MS = 10_000;
const TELLING_MS = 5_000;
/** At least this long between two questions about the phrase being said. */
const ASK_AGAIN_MS = 500;
/** Less voice than this in a phrase is a click or a door. A model given only that makes words up. */
const LEAST_VOICE_MS = 150;
/** A silence before a phrase is dropped once it is this long: the model has no use for it. */
const SILENCE_KEPT_MS = 4_000;
const LOOK_MS = 40;
/** The recorder hands over a piece this often, and an answer heard a voice to its end only from later than that. */
const PIECE_MS = 200;
const HEARD_AFTER_MS = PIECE_MS + 200;

export interface LiveDictation {
  /** The person is done: the microphone closes, and [LiveDictationHandlers.onEnd] follows once the last words are in. */
  stop: () => void;
  /** What has been said so far is a phrase of its own: the person has changed it by hand, and what they say next goes after that. */
  settle: () => void;
  /** Closes the microphone and drops whatever has not been written yet. */
  discard: () => void;
}

export interface LiveDictationHandlers {
  /** [phrase]'s words as they are now heard; the same phrase is said again, longer or corrected, while it goes on. */
  onWords: (phrase: number, words: string) => void;
  /** Everything said is written, or [failed] says why not. */
  onEnd: (failed: unknown) => void;
}

interface Phrase {
  number: number;
  recorder: MediaRecorder;
  pieces: Blob[];
  startedAt: number;
  /** How long a voice was heard in it, and when last. */
  voiced: number;
  spokeAt: number;
  /** How far into it the last answer heard. */
  heardTo: number;
  askedAt: number;
  words: string;
  /** Resolves once the recorder has handed over its last piece. */
  whole: Promise<void>;
  closed: boolean;
}

/** The words of an answer: on one line, where a model breaks it as it would subtitles, and none for a remark in brackets, which is a recording with nobody in it. */
function spoken(answer: string): string {
  const words = answer.replace(/\s+/g, ' ').trim();
  return /^(\[[^\]]*\]|\([^)]*\))$/.test(words) ? '' : words;
}

export function dictateLive(workspaceId: string, stream: MediaStream, { onWords, onEnd }: LiveDictationHandlers): LiveDictation {
  const ears = new AudioContext();
  const analyser = ears.createAnalyser();
  analyser.fftSize = 2048;
  const source = ears.createMediaStreamSource(stream);
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);

  /** Oldest first; the last is the one being recorded until the person stops. */
  const phrases: Phrase[] = [];
  let count = 0;
  let floor = SPEECH_LEVEL;
  let everSpoke = false;
  let stopped = false;
  let gone = false;
  let asking = false;

  function begin() {
    const recorder = new MediaRecorder(stream);
    const pieces: Blob[] = [];
    let finished: () => void = () => undefined;
    const whole = new Promise<void>((resolve) => {
      finished = resolve;
    });
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) pieces.push(event.data);
    };
    recorder.onstop = () => finished();
    const now = performance.now();
    phrases.push({ number: count, recorder, pieces, startedAt: now, voiced: 0, spokeAt: now, heardTo: 0, askedAt: now, words: '', whole, closed: false });
    count += 1;
    // In small pieces, so that what has been said so far can be read before it ends.
    recorder.start(PIECE_MS);
  }

  function close(phrase: Phrase) {
    phrase.closed = true;
    if (phrase.recorder.state !== 'inactive') phrase.recorder.stop();
  }

  function shut() {
    window.clearInterval(looking);
    phrases.forEach(close);
    source.disconnect();
    void ears.close();
    stream.getTracks().forEach((track) => track.stop());
  }

  function ended(phrase: Phrase, lasted: number, quiet: number): boolean {
    if (lasted > LONGEST_PHRASE_MS || quiet > LONG_THINKING_MS) return true;
    if (quiet > THINKING_MS && phrase.voiced >= TELLING_MS) return true;
    return quiet > (lasted > LONG_MS ? BREATH_MS : PAUSE_MS) && lasted > ENOUGH_MS;
  }

  function look() {
    const phrase = phrases[phrases.length - 1];
    if (phrase === undefined || phrase.closed) return;
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    const loudness = Math.sqrt(sum / samples.length);
    floor = loudness < floor ? loudness : floor * 0.999 + loudness * 0.001;

    const now = performance.now();
    if (loudness > SPEECH_LEVEL || loudness > Math.max(floor * SPEECH_OVER_ROOM, LEAST_LEVEL)) {
      phrase.voiced += LOOK_MS;
      phrase.spokeAt = now;
    }
    const spoke = phrase.voiced >= LEAST_VOICE_MS;
    if (spoke) everSpoke = true;

    // Recorded from the start until somebody is heard: a microphone too quiet for this to notice is still transcribed.
    const lasted = now - phrase.startedAt;
    const over = spoke ? ended(phrase, lasted, now - phrase.spokeAt) : everSpoke && lasted > SILENCE_KEPT_MS;
    if (over) {
      begin();
      close(phrase);
      if (!spoke) phrases.splice(phrases.indexOf(phrase), 1);
    }
    void ask();
  }

  /** The next question, if there is one and none is out. */
  async function ask(): Promise<void> {
    if (asking || gone) return;
    const phrase = phrases[0];
    if (phrase === undefined) {
      if (stopped) onEnd(null);
      return;
    }
    const spoke = phrase.voiced >= LEAST_VOICE_MS;
    if (!phrase.closed && (!spoke || performance.now() - phrase.askedAt < ASK_AGAIN_MS || phrase.heardTo > phrase.spokeAt + HEARD_AFTER_MS)) return;

    const last = phrase.closed;
    asking = true;
    try {
      if (last) await phrase.whole;
      // The last answer already heard past the last voice in it: the same words would come back.
      const known = phrase.words !== '' && phrase.heardTo > phrase.spokeAt + HEARD_AFTER_MS;
      const nobody = !spoke && everSpoke;
      if (!(last && (known || nobody)) && phrase.pieces.length > 0) {
        const at = performance.now();
        const words = spoken(await transcribe(workspaceId, new Blob(phrase.pieces, { type: phrase.recorder.mimeType })));
        phrase.askedAt = performance.now();
        phrase.heardTo = at;
        if (gone) return;
        // Nothing heard the second time is a model that lost it, not a person who took it back.
        if (words !== '' && words !== phrase.words) {
          phrase.words = words;
          onWords(phrase.number, words);
        }
      }
    } catch (failure) {
      phrase.askedAt = performance.now();
      if (gone) return;
      // A phrase still being said is asked about again; one that is over is not, so this is where it is told.
      if (last) {
        gone = true;
        shut();
        onEnd(failure ?? new Error());
        return;
      }
    } finally {
      asking = false;
    }
    if (last) phrases.shift();
    if (last || phrase.closed) void ask();
  }

  begin();
  const looking = window.setInterval(look, LOOK_MS);

  return {
    stop: () => {
      if (stopped || gone) return;
      stopped = true;
      shut();
      void ask();
    },
    settle: () => {
      const phrase = phrases[phrases.length - 1];
      if (stopped || gone || phrase === undefined || phrase.closed || phrase.voiced < LEAST_VOICE_MS) return;
      begin();
      close(phrase);
    },
    discard: () => {
      if (gone) return;
      gone = true;
      if (!stopped) shut();
    },
  };
}
