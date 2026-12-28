import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Ref } from 'react';

import { CHUNKING_DEFAULT, readAloud } from './readAloud';
import type { Reading, SpeechChunking } from './readAloud';
import { transcribe } from '../api/transcription';
import styles from './VoiceMode.module.css';
import { t, tf } from '../i18n';
import { matches, useVoiceMuteShortcut } from '../session/shortcut';
import { SPEECH_SPEEDS, setSpeechSpeed, useSpeechSpeed } from '../session/speechSpeed';

/**
 * Hands-free conversation: it listens, sends what it heard, and reads the
 * answer back — while going on listening.
 *
 * The loop is the feature. A microphone button that puts a transcript in the
 * box is a faster way to type; this is a way to talk to the thing without
 * touching it, which means nobody presses anything between turns — so the end
 * of a turn has to be noticed rather than declared. That is what the level
 * watching below is for: speech, then quiet for long enough to mean "your go".
 *
 * **The microphone does not close between turns.** It used to: it opened when
 * it was this person's turn and shut for as long as the model was thinking or
 * talking, so anything said in that gap — which is most of a conversation — was
 * said to nothing at all. It is held now and what changes is where the words
 * go: this turn if there is no turn in flight, and otherwise into the one thing
 * waiting to be sent, shown on the panel so that it is waiting visibly.
 *
 * The transcript stays on screen beside this, because a conversation you cannot
 * scroll back through is a conversation you have to remember. And typing is not
 * the other mode: a message typed into the composer while this is open is a
 * turn like any other, held and sent by exactly the same rules.
 */
export type VoicePhase = 'listening' | 'thinking' | 'speaking';

/**
 * What a workspace has decided about how a turn ends, in the units it states
 * them in. Any of the three may be null, which is what a workspace that has
 * decided nothing sends, and null takes the value below.
 */
export interface VoiceTurnTaking {
  pauseEndsTurnMs: number | null;
  speechOverRoomPercent: number | null;
  unattendedMicrophoneMs: number | null;
  /**
   * How long somebody keeps talking over the answer before it stops; 0 is off.
   *
   * Issue #342. The microphone is held open while the answer is read aloud, so
   * what is said over it was already being heard - what was missing is the
   * answer stopping, which is the one thing a person cannot do in a
   * conversation: say "no, not that" and be listened to.
   */
  bargeInMs: number | null;
  /**
   * Whether talking while the model is still thinking stops it too, after the
   * same hold. Null is the default, which is on: somebody who starts talking
   * before the answer has started has usually changed their mind about the
   * question, and waiting out an answer to the old one is the slow way round.
   */
  bargeInWhileThinking?: boolean | null;
}

export interface VoiceModeProps {
  workspaceId: string;
  /**
   * What this workspace has decided about turn-taking, or nothing.
   *
   * A workspace can move these because the numbers below are a judgement about
   * how people talk rather than a fact about audio, and getting one wrong ends
   * somebody's sentence for them. Whatever it has not decided stays on the
   * value defined here — which is why the server stores only a departure and
   * holds no default of its own.
   */
  turnTaking?: VoiceTurnTaking | null;
  /**
   * Where this workspace has said an answer may be cut for the speech model.
   *
   * Handed in rather than fetched for the reason `turnTaking` is: the page that
   * opens this panel has already asked the server about the workspace, and it
   * is the same answer. Omitted is the default, which is what a hands-free
   * conversation wants anyway - it is the shape that gets a first word out
   * soonest.
   */
  chunking?: SpeechChunking;
  /**
   * Sends what was heard and resolves with the answer, to be read back.
   *
   * `onProgress` is handed the answer so far, as often as the chat grows it.
   * Reading only starts on the whole answer means the pause between a question
   * and the first word is however long the model takes to finish - and a long
   * answer makes that pause longer, which is exactly backwards.
   *
   * `settled` says the text so far ends on a whole utterance with more still
   * to come - a line the agent wrote before its calls - so it is read at once.
   * `over` says the answer is complete, ahead of the promise, which also waits
   * for what follows an answer (naming the chat): the turn is over for the
   * panel from there, and what is left of the request is not its to stop.
   *
   * `signal` is this turn's, and it is aborted when the turn is cut short. It
   * has to reach the request rather than be checked around it: this panel used
   * to stop listening to an answer and leave the model writing it, which is a
   * turn still in flight when the next thing is said - and a bill for every
   * word of an answer nobody heard. Issue #299.
   */
  onSay: (text: string, onProgress: (soFar: string, settled?: boolean, over?: boolean) => void, signal: AbortSignal) => Promise<string>;
  /**
   * Asks the last question again and resolves with the second answer.
   *
   * The same contract as `onSay` minus the text, because there is no new text:
   * what is being asked for is another take on the question already in the
   * chat. Optional, so a panel opened somewhere with nothing to ask again is
   * simply never asked to.
   */
  onAgain?: (onProgress: (soFar: string, settled?: boolean, over?: boolean) => void, signal: AbortSignal) => Promise<string>;
  onClose: () => void;
  /**
   * Told whenever listening becomes thinking becomes speaking.
   *
   * The panel shows the phase in its own circle, but the button in the title
   * bar is what somebody is looking at when the panel is off to the side - and
   * a control that looks the same whether it is listening or talking is a
   * control that says nothing.
   */
  onPhase?: (phase: VoicePhase) => void;
  /**
   * Stops the turn in flight on the server, on purpose: the circle pressed, or
   * a voice talking over the answer. Issue #615. Closing the request is not a
   * stop any more - the server keeps a turn whose reader went, spoken or typed
   * - so cutting in says so, as the composer's Stop does.
   */
  onStop?: () => Promise<unknown> | void;
  /** Cuts the answer short and goes back to listening, from outside this panel. */
  ref?: Ref<VoiceModeHandle>;
}

export interface VoiceModeHandle {
  interrupt: () => void;
  /**
   * Takes a message that was typed rather than spoken.
   *
   * The composer stays live while this panel is open, and what is typed into it
   * has to arrive here rather than beside it: two senders on one chat means two
   * turns in flight, an answer nobody reads aloud, and a microphone still
   * listening for a turn that has already been taken.
   */
  say: (text: string) => void;
  /**
   * Asks for the last answer again, from outside this panel.
   *
   * Cuts in rather than queues, which is the difference between this and `say`:
   * somebody pressing *answer again* on the answer being read to them has
   * decided about that answer, and finishing the reading of the one they have
   * just rejected is not what the press asked for.
   */
  again: () => void;
  /**
   * Plays a sound at this address to the person now - what an agent's
   * `audio_play` sends - ahead of the answer being read, and stopped the way
   * the answer is.
   */
  play: (url: string) => void;
}

/**
 * Loud enough to be somebody talking rather than a room being quiet.
 *
 * This was 0.045, which is a good level for the middle of a word and a poor one
 * for the end of a phrase. A voice falls away as a sentence closes, and under
 * this line the silence clock starts - so somebody pausing between clauses was
 * cut off while they were still speaking, quietly. It sits just above the level
 * the circle already treats as a room rather than a voice.
 */
const SPEECH_LEVEL = 0.02;

/**
 * How far above the room's own noise counts as a voice.
 *
 * Speech is several times the level of the room it is spoken in, whatever that
 * room is - which is why this travels between microphones where a fixed level
 * does not.
 */
const SPEECH_OVER_ROOM = 2.5;

/**
 * Quiet for this long, after speech, ends the turn.
 *
 * 1.2 seconds is shorter than an ordinary pause. People stop to think in the
 * middle of a sentence, and every one of those stops was read as "your go" -
 * the turn ended, what had been said so far was sent, and the rest was spoken
 * to a microphone that was no longer listening.
 *
 * Two and a half seconds is long enough for a clause break and still short
 * enough to feel like a conversation. It is a judgement about how people talk
 * rather than a fact about audio, so it is the first number to move if this
 * still cuts somebody off - together with SPEECH_LEVEL above, since the two
 * decide the same thing between them.
 *
 * And because it is a judgement rather than a fact, a workspace may take it
 * somewhere else: this is what it starts from and falls back to, not the only
 * answer. See VOICE_TURN_TAKING_DEFAULTS below.
 */
const SILENCE_MS = 2_500;

/**
 * No single turn runs longer than this, however quiet it never gets.
 *
 * A backstop against a room that never falls silent, not a limit on how much
 * somebody may say.
 *
 * It has now cut somebody off twice. Thirty seconds is a short answer to a
 * question and a very short explanation; two minutes still stopped a person
 * mid-sentence while they were working through a thought out loud. Both were
 * this number being read as a limit when it is only a fuse.
 *
 * Ten minutes is past anything a person says in one breath and well short of a
 * microphone left open in an empty room until the tab is closed - which is the
 * only thing this is here to catch. The pause above is what actually ends a
 * turn, and it should be allowed to.
 */
const LONGEST_TURN_MS = 600_000;

/**
 * How long a silent recorder runs before rolling over and discarding its buffer.
 *
 * The microphone stays open between turns, including while the model thinks and
 * reads its answer aloud. Without rolling silent buffers, minutes of pre-speech
 * silence pile up in the recording — inflating the WAV sent to whisper and
 * eating into `unattendedMs` before the person has even started speaking (#164).
 */
const SILENT_ROLL_MS = 60_000;

/**
 * How long somebody keeps talking over the answer before it stops. Issue #342.
 *
 * A second, and it is a hold rather than a level on purpose. What has to be
 * kept out is not a quiet voice but a short noise - a cough, a door, or this
 * application's own voice getting past the echo cancellation - and all three are
 * brief where somebody interrupting keeps going. A level cannot tell them apart;
 * a duration can.
 *
 * Erring long. The cost of waiting a second is a second of the answer somebody
 * has already decided against; the cost of firing early is an answer that
 * stops at every noise in the room, which is loud, constant and in the middle
 * of every reply. It was half a second, and half a second still let a word
 * said to somebody else in the room through. A workspace can move it, and can
 * set it to zero where the room or the microphone makes even this unusable.
 */
const BARGE_IN_MS = 1000;

/**
 * The three above, in the units a workspace states a decision about them in.
 *
 * The one place anything outside this file may learn what "the default" is.
 * The settings form that offers these has to say what happens when nothing is
 * set, and the only honest way for it to say so is to read the numbers that
 * would really be used — a copy typed into that form would go on saying 2.5
 * seconds long after this file said something else, which is a form that lies
 * about the product it configures.
 *
 * `SPEECH_OVER_ROOM` is a ratio where it is used and a percentage here, because
 * the percentage is what a person reads and what the workspace stores; the
 * multiplication is the whole of the conversion and it lives here.
 *
 * `SPEECH_LEVEL` is deliberately not among them. It and the ratio decide the
 * same thing and are OR'd together, and the fixed level is only there so that a
 * silent room is not absurdly sensitive — every breath is three times nothing.
 * It is a guard against the ratio's failure mode rather than a knob, and
 * offering it would be offering the same question twice.
 */
export const VOICE_TURN_TAKING_DEFAULTS = {
  pauseEndsTurnMs: SILENCE_MS,
  speechOverRoomPercent: SPEECH_OVER_ROOM * 100,
  unattendedMicrophoneMs: LONGEST_TURN_MS,
  bargeInMs: BARGE_IN_MS,
  // Off by default: a thought is not cut short by a word said into the gap.
  bargeInWhileThinking: false,
} as const;

/** What is really in force: whatever the workspace decided, else the above. */
function inForce(chosen: VoiceTurnTaking | null | undefined) {
  return {
    pauseMs: chosen?.pauseEndsTurnMs ?? VOICE_TURN_TAKING_DEFAULTS.pauseEndsTurnMs,
    overRoom:
      (chosen?.speechOverRoomPercent ?? VOICE_TURN_TAKING_DEFAULTS.speechOverRoomPercent) / 100,
    unattendedMs:
      chosen?.unattendedMicrophoneMs ?? VOICE_TURN_TAKING_DEFAULTS.unattendedMicrophoneMs,
    // Zero is the workspace saying "leave the answer alone", which is a decision
    // and not an absence - so it has to survive the `??` that fills in a null.
    bargeMs: chosen?.bargeInMs ?? VOICE_TURN_TAKING_DEFAULTS.bargeInMs,
    bargeThinking: chosen?.bargeInWhileThinking ?? VOICE_TURN_TAKING_DEFAULTS.bargeInWhileThinking,
  };
}

/** Below this, the circle is still: a room's own noise is not a voice. */
const VISIBLE_LEVEL = 0.01;

/**
 * What the microphone is asked for, and why it is asked for by name.
 *
 * These are a browser's defaults for a bare `audio: true` and they are stated
 * anyway, because one of them is now load-bearing rather than a nicety. The
 * microphone stays open while the answer is being read aloud, so the room it is
 * listening to contains this application talking: without echo cancellation the
 * panel hears itself, transcribes itself, and sends its own last sentence back
 * as the next thing somebody said. A default that is relied upon is a default
 * worth writing down.
 */
const HEARING: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

/** The last thing sent, and whether it was said out loud or typed. */
interface Said {
  text: string;
  spoken: boolean;
  /**
   * The same question again rather than a new one.
   *
   * Nothing is sent for one of these: the question has not changed, so there is
   * no text to send and none to show. What runs is the asking-again the page
   * hands down, and everything after it — the reading, the phases, going back
   * to listening — is a turn like any other.
   */
  again?: boolean;
}

export function VoiceMode({
  workspaceId,
  turnTaking,
  chunking = CHUNKING_DEFAULT,
  onSay,
  onAgain,
  onClose,
  onPhase,
  onStop,
  ref,
}: VoiceModeProps) {
  const [phase, setPhase] = useState<VoicePhase>('listening');
  /** Words have gone to the speech model and no sound has come back yet: thinking, to the phase, but not to the person. */
  const [preparing, setPreparing] = useState(false);
  /*
   * The same thing the level watcher can read. Issue #342.
   *
   * `phase` is state and the watcher runs inside a closure made when the
   * recorder started, so by the time the answer is being read aloud the `phase`
   * that closure can see still says "listening". A ref is what crosses that,
   * and it is written where the state is so the two cannot disagree.
   */
  const speakingNow = useRef(false);
  /** The same for thinking, which talking can stop too where the workspace allows. */
  const thinkingNow = useRef(false);
  const [level, setLevel] = useState(0);
  const [said, setSaid] = useState<Said | null>(null);
  /** What was said into the gap and has not been sent yet, for the panel to show. */
  const [waiting, setWaiting] = useState<string | null>(null);
  /** How much of the answer being read has been heard, 0 to 1; null before any of it. */
  const [heard, setHeard] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  /*
   * Everything the loop has to be able to stop.
   *
   * In refs rather than state because the loop reads them from callbacks and
   * animation frames that were created several renders ago: state read there is
   * whatever it was when the closure was made, which for a recorder that must
   * be stopped is the wrong answer.
   */
  const live = useRef(true);
  /**
   * Which mount is asking, so an answer meant for an earlier one is refused.
   *
   * `live` on its own is not enough: it is a single flag shared by every mount
   * of this panel, and a mount that arrives while the last one's `getUserMedia`
   * is still in flight sets it back to true. The microphone then lands in a
   * panel that never asked for it, takes the place of the one it did ask for,
   * and is left with nobody to close it — which is a recording light that stays
   * on until the page is reloaded. A number that only goes up settles which
   * mount a stream belongs to.
   */
  const session = useRef(0);
  /*
   * The sender, held in a ref.
   *
   * The page it comes from re-renders on every chunk of every answer, so a new
   * function arrives constantly; depending on it directly would tear the loop
   * down and start it again mid-sentence. What it does never changes, so only
   * the latest one is kept.
   */
  const sender = useRef(onSay);
  useEffect(() => {
    sender.current = onSay;
  }, [onSay]);
  /** Asking again, held in a ref for the reason the sender above is. */
  const againSender = useRef(onAgain);
  useEffect(() => {
    againSender.current = onAgain;
  }, [onAgain]);
  /*
   * What the workspace decided, held in a ref for the reason the sender above
   * is.
   *
   * The frame that watches the level was made when the turn began, and the page
   * that hands these down re-renders on every chunk of every answer — so a
   * dependency on them would tear the loop down mid-sentence over a number that
   * has not changed. Read every frame rather than captured at the start of a
   * turn, which also means a setting saved in another tab reaches the turn
   * already running instead of the one after it.
   *
   * The three primitives are the effect's dependencies rather than the object
   * around them, because that object is built fresh on every one of those
   * renders and is a new object each time whatever it holds.
   */
  const pauseSetting = turnTaking?.pauseEndsTurnMs ?? null;
  const overRoomSetting = turnTaking?.speechOverRoomPercent ?? null;
  const unattendedSetting = turnTaking?.unattendedMicrophoneMs ?? null;
  const bargeSetting = turnTaking?.bargeInMs ?? null;
  const bargeThinkingSetting = turnTaking?.bargeInWhileThinking ?? null;
  const decided = useRef(inForce(turnTaking));
  useEffect(() => {
    decided.current = inForce({
      pauseEndsTurnMs: pauseSetting,
      speechOverRoomPercent: overRoomSetting,
      unattendedMicrophoneMs: unattendedSetting,
      bargeInMs: bargeSetting,
      bargeInWhileThinking: bargeThinkingSetting,
    });
  }, [pauseSetting, overRoomSetting, unattendedSetting, bargeSetting, bargeThinkingSetting]);
  const stream = useRef<MediaStream | null>(null);

  /*
   * Muted: the microphone stays open and its track is switched off, so the
   * level reads nothing, no turn starts and nothing is recorded or sent - while
   * the answer being read aloud goes on. Off rather than closed because closing
   * is what made the gaps between turns deaf, and unmuting should be instant.
   *
   * A ref beside the state because a microphone opened after the press - the
   * loop reopens one after every utterance - has to come up muted too, and the
   * callback that opens it is not rebuilt for a state change.
   */
  const [muted, setMuted] = useState(false);
  const mutedNow = useRef(false);
  const muteShortcut = useVoiceMuteShortcut();
  const speed = useSpeechSpeed();
  const toggleMute = useCallback(() => {
    const next = !mutedNow.current;
    mutedNow.current = next;
    stream.current?.getAudioTracks().forEach((track) => {
      track.enabled = !next;
    });
    setMuted(next);
  }, []);
  useEffect(() => {
    // Heard wherever the caret is, the composer included: it is a combination
    // with a modifier, which nobody types into a message.
    function onKey(event: KeyboardEvent) {
      if (!matches(event, muteShortcut)) return;
      event.preventDefault();
      toggleMute();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [muteShortcut, toggleMute]);
  const recorder = useRef<MediaRecorder | null>(null);
  const context = useRef<AudioContext | null>(null);
  const frame = useRef<number | null>(null);

  /**
   * The turn in flight, and which one it is.
   *
   * `busy` is what decides whether the next thing heard is this turn or the one
   * after it, and it has to be a ref because it is read from a recorder that
   * stopped several renders ago. `turn` only goes up, and everything a turn
   * starts — a chunk of answer, a clip, the end of a reading — checks that it
   * still belongs to the turn that is running before it does anything.
   */
  const busy = useRef(false);
  const turn = useRef(0);
  /** The reading of the current answer, and the only thing that can stop it. */
  const reading = useRef<Reading | null>(null);
  /**
   * The request this turn is being answered by, so cutting in can end it.
   *
   * Beside `reading` rather than folded into it, because the two stop different
   * halves of the same turn: one is the sound already being made and the other
   * is the answer still being written. Stopping only the first is what this
   * panel did, and it is why the model went on thinking for a question that had
   * been abandoned.
   */
  const asking = useRef<AbortController | null>(null);
  /** The one message waiting for its turn, in a ref for the reason `busy` is. */
  const queued = useRef<Said | null>(null);
  /**
   * Starting the next turn, held in a ref.
   *
   * A turn ends by starting the next one where something is waiting, which is a
   * circle the language will not let either side of close directly.
   */
  const nextTurn = useRef<() => void>(() => undefined);

  /**
   * Everything the microphone is holding open, closed in the order it was opened.
   *
   * The only place the microphone is given back, so every way out of voice mode
   * — the panel's own button, the cross beside the control, walking away from
   * the page mid-sentence — arrives here instead of carrying its own copy of
   * the stopping. The copy somebody forgets is a light that stays on.
   *
   * Safe to call twice, and safe to call on a turn that never started.
   */
  const release = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    const held = recorder.current;
    recorder.current = null;
    // A recorder still running is holding the stream it was handed; stopping
    // the tracks under it is not the same thing as stopping it.
    if (held !== null && held.state !== 'inactive') held.stop();
    // The light on the machine goes out when the tracks do — not when the
    // recorder stops, and not when the last reference to the stream is dropped.
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    // A separate resource from the stream, and one the browser counts too.
    void context.current?.close().catch(() => undefined);
    context.current = null;
    setLevel(0);
  }, []);

  /**
   * One turn: send it, and read the answer back as it is written.
   *
   * Nothing here waits for the microphone, because the microphone never
   * stopped. What the panel shows is the conversation's state and not the
   * device's: thinking while the model writes, speaking once sound is actually
   * coming out, and listening again when there is nothing left to play.
   */
  const begin = useCallback(
    (starting: Said) => {
      if (!live.current) return;
      const mine = (turn.current += 1);
      busy.current = true;
      // A second take is an answer to the question already showing, so what was
      // heard stays on screen rather than being replaced by an empty line.
      if (!starting.again) setSaid(starting);
      setError(null);
      setPhase('thinking');
      setPreparing(false);

      reading.current?.stop();
      // Whatever the last turn was still asking, in case it ended without
      // saying so. A turn is only ever answered by one request.
      asking.current?.abort();
      const asked = new AbortController();
      asking.current = asked;
      const say = readAloud(
        workspaceId,
        {
          onPreparing: () => {
            if (live.current && mine === turn.current) setPreparing(true);
          },
          onStart: () => {
            if (live.current && mine === turn.current) {
              setPreparing(false);
              setPhase('speaking');
            }
          },
          onProgress: (part) => {
            if (live.current && mine === turn.current) setHeard(part);
          },
          onEnd: () => {
            if (live.current && mine === turn.current) nextTurn.current();
          },
          // The agent said what it is doing and went back to doing it: thinking again until it next speaks.
          onPause: () => {
            if (live.current && mine === turn.current) {
              setPreparing(false);
              setPhase('thinking');
            }
          },
          onFailure: (reason) => {
            if (live.current && mine === turn.current) setError(reason);
          },
        },
        chunking,
      );
      reading.current = say;
      setHeard(null);

      void (async () => {
        let answered = false;
        try {
          // Handed over and returned at once: the reading queues and plays on its own, and never holds the turn back.
          const watch = (soFar: string, settled?: boolean, over?: boolean) => {
            if (!live.current || mine !== turn.current) return;
            if (over === true) {
              answered = true;
              // Nothing left to stop: cutting in from here stops the reading, and a next turn leaves the request to finish.
              if (asking.current === asked) asking.current = null;
            }
            say.push(soFar, over === true, settled === true);
          };
          /*
           * Asking again is the same turn with a different door into the model.
           * Everything either one resolves with is read, phased and followed by
           * the next turn identically, which is the point: a second take that
           * arrived in silence is the whole of issue #314.
           */
          const answer = starting.again
            ? await (againSender.current?.(watch, asked.signal) ?? Promise.resolve(''))
            : await sender.current(starting.text, watch, asked.signal);
          if (!live.current || mine !== turn.current || answered) return;
          // Whatever is left, punctuated or not: the end of an answer often is
          // not a sentence. An answer that was empty ends the turn here too.
          say.push(answer, true);
        } catch (cause: unknown) {
          if (!live.current || mine !== turn.current) return;
          // A turn somebody cut short did not fail, so nothing is said about
          // it. The panel is already listening again — that is what the press
          // asked for — and a red line under it would report the interruption
          // as a fault.
          // Nor did one whose answer was already whole, which only lost the news of what came after it.
          if (asked.signal.aborted || answered) return;
          setError(cause instanceof Error ? cause.message : t('That turn did not work.'));
          say.stop();
          // A turn that failed is not a reason to stop listening — the next one
          // may be fine, and the alternative is a panel that sits there dead.
          nextTurn.current();
        } finally {
          if (asking.current === asked) asking.current = null;
        }
      })();
    },
    [workspaceId, chunking],
  );

  /*
   * The turn is over: send what was waiting, or go back to listening.
   *
   * In an effect rather than beside `begin` because the two call each other,
   * and a ref is the seam that lets them.
   */
  useEffect(() => {
    nextTurn.current = () => {
      busy.current = false;
      const next = queued.current;
      if (next === null) {
        setPhase('listening');
        return;
      }
      queued.current = null;
      setWaiting(null);
      begin(next);
    };
  }, [begin]);

  /**
   * Where a finished message goes: into this turn, or into the one waiting.
   *
   * The decision is made when the words are complete rather than when they were
   * started, which is what makes cutting in work: somebody who interrupts is
   * already speaking, and the sentence they are in the middle of belongs to the
   * turn they have just taken rather than to the queue.
   *
   * A second message while one is already waiting is **added to it**, not put
   * behind it and not thrown away. Both were said into the same gap and to the
   * same turn, and holding a queue of them would answer a question somebody has
   * already rephrased. What does throw the waiting message away is cutting in
   * deliberately — see `interrupt`: pressing the circle means "listen to me
   * now", and sending what was said before that press would be answering
   * something the person has visibly moved on from.
   */
  const hand = useCallback(
    (next: Said) => {
      if (!busy.current) {
        begin(next);
        return;
      }
      const held = queued.current;
      queued.current =
        held === null
          ? next
          : { text: `${held.text} ${next.text}`, spoken: held.spoken || next.spoken };
      setWaiting(queued.current.text);
    },
    [begin],
  );

  /**
   * Listens for one utterance, and starts listening for the next as it ends.
   *
   * Recursive rather than a loop with awaits, because each step ends in an
   * event — the recorder stopping — and listening can be abandoned at any of
   * them by the panel being closed.
   */
  const listen = useCallback(async () => {
    if (!live.current) return;
    const mine = session.current;

    let opened: MediaStream;
    try {
      opened = await navigator.mediaDevices.getUserMedia({ audio: HEARING });
    } catch {
      setError(t('The microphone could not be opened. The browser may have refused it.'));
      return;
    }
    // Asked for by a panel that has since gone. Nobody is going to close this
    // one later, so it is closed here.
    if (!live.current || mine !== session.current) {
      opened.getTracks().forEach((track) => track.stop());
      return;
    }

    // Whatever the last utterance is still holding, in case it ended without
    // saying so: two open microphones means one of them has nobody.
    release();
    stream.current = opened;
    opened.getAudioTracks().forEach((track) => {
      track.enabled = !mutedNow.current;
    });
    const ears = new AudioContext();
    context.current = ears;
    const analyser = ears.createAnalyser();
    analyser.fftSize = 1024;
    ears.createMediaStreamSource(opened).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);

    const held = new MediaRecorder(opened);
    recorder.current = held;
    const pieces: Blob[] = [];
    held.ondataavailable = (event) => {
      if (event.data.size > 0) pieces.push(event.data);
    };

    const startedAt = performance.now();
    let firstSpokeAt: number | null = null;
    let spokeAt: number | null = null;

    /*
     * What this room sounds like with nobody talking.
     *
     * A fixed level cannot answer "is somebody speaking": it is a question about
     * a microphone, a room and a voice, and those differ by more than the
     * numbers between one person's setup and another's. Held at a fixed 0.045 it
     * cut people off in the middle of a sentence - not because they had stopped,
     * but because their voice had dropped under a line drawn for somebody else's
     * equipment.
     *
     * So the line is drawn from what is actually heard. The floor follows the
     * quiet parts quickly and the loud parts barely at all, which makes it the
     * room rather than the voice; speech is what stands well clear of it.
     */
    let floor = SPEECH_LEVEL;

    /**
     * When the run of talking-over-the-answer began, or null between them.
     *
     * Issue #342. A duration rather than a level, because what has to be kept
     * out is a short noise - a cough, a door, this application's own voice
     * getting past the echo cancellation - and all three are brief where
     * somebody interrupting keeps going.
     */
    let overAnswerSince: number | null = null;
    /** The last frame of that run that was a voice, which is what a gap is measured from. */
    let overAnswerLast = 0;

    const watch = () => {
      if (!live.current || recorder.current !== held) return;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += sample * sample;
      const loudness = Math.sqrt(sum / samples.length);
      setLevel(loudness < VISIBLE_LEVEL ? 0 : Math.min(1, loudness * 6));

      const now = performance.now();

      // Whatever is in force this frame: the workspace's, where it has decided
      // anything, and the constants above where it has not.
      const { pauseMs, overRoom, unattendedMs, bargeMs, bargeThinking } = decided.current;

      /*
       * Clear of the room, or loud in its own right.
       *
       * Two ways to count, because either alone fails somewhere. A ratio alone
       * makes a silent room absurdly sensitive - every breath is three times
       * nothing. A fixed level alone is what was here before. Whichever is
       * easier to satisfy wins, so a quiet voice in a quiet room passes on the
       * ratio and a normal voice in a noisy one passes on the level.
       */
      const aVoice =
        !mutedNow.current && (loudness > Math.max(floor * overRoom, VISIBLE_LEVEL) || loudness > SPEECH_LEVEL);
      if (aVoice) {
        if (firstSpokeAt === null) firstSpokeAt = now;
        spokeAt = now;
      }

      /*
       * Track the room's noise floor, not the speaker's own voice (#164).
       *
       * Raising `floor` during voice frames makes it climb toward speaking
       * loudness over a multi-minute monologue until `floor * overRoom` stops
       * matching and a softer phrase ends the turn mid-sentence.
       */
      if (loudness < floor) {
        floor = loudness;
      } else if (!aVoice) {
        floor = floor * 0.999 + loudness * 0.001;
      }

      /*
       * Talking over the answer, for long enough to mean it. Issue #342.
       *
       * The microphone was already open and what is said over an answer was
       * already heard and queued - what was missing is the answer stopping,
       * which is the one thing a person cannot do in a conversation: say "no,
       * not that" and be listened to. They had to reach for the panel and
       * press, in the one mode whose whole point is not touching anything.
       *
       * A run of talking, not a run of frames. This used to reset on the first
       * frame under the bar, and a frame is twenty milliseconds: speech dips
       * under any level between syllables several times a second, and further
       * still while the echo cancellation is ducking a voice that overlaps the
       * one it is cancelling. So the run never lasted half a second, nobody
       * could talk an answer down however long they kept at it, and the check
       * that shipped it never had a voice to find that out with.
       *
       * What ends a run now is a gap longer than half the hold. That bridges
       * the space between syllables and words, and still keeps out the short
       * noise this is for: a cough or a door is one burst followed by quiet,
       * and the quiet after it is longer than the bridge, so it starts over.
       * Half rather than a number of its own because it is the same judgement
       * the hold is - a workspace that asks for a longer, more deliberate
       * interruption gets a correspondingly patient one - and a second knob
       * for it would be a second answer to one question. The run is measured
       * between voiced frames, so it can only be completed by a voice.
       *
       * Zero is the workspace saying to leave the answer alone, which is what a
       * room with poor echo cancellation needs - there the panel hears itself
       * and would stop on its own voice, every time.
       */
      /*
       * And talking while the model is still thinking, by the same hold, unless
       * the workspace turned that off: somebody who starts talking before the
       * answer has is usually changing the question, and sitting through an
       * answer to the old one first is the slow way round.
       */
      const interruptible = speakingNow.current || (thinkingNow.current && bargeThinking);
      if (!interruptible || bargeMs <= 0) {
        overAnswerSince = null;
      } else if (aVoice) {
        if (overAnswerSince === null || now - overAnswerLast > bargeMs / 2) overAnswerSince = now;
        overAnswerLast = now;
        if (now - overAnswerSince >= bargeMs) {
          overAnswerSince = null;
          /*
           * Stopped and listening, which is what the circle does when it is
           * pressed mid-answer - the same act by the same rules, reached by
           * talking instead. What was said goes on being recorded: this turn is
           * still running, and the words that interrupted are the next thing
           * sent.
           */
          bargeIn();
        }
      }

      const quietLongEnough = spokeAt !== null && now - spokeAt > pauseMs;
      const idleRoll = spokeAt === null && now - startedAt > Math.min(SILENT_ROLL_MS, unattendedMs);
      const goneOnTooLong = firstSpokeAt !== null && now - firstSpokeAt > unattendedMs;
      if (quietLongEnough || idleRoll || goneOnTooLong) {
        // Nothing said at all is caught below rather than here: the recorder is
        // stopped either way, and only what it produced decides what happens
        // next.
        held.stop();
        return;
      }
      frame.current = requestAnimationFrame(watch);
    };

    held.onstop = () => {
      const heard = new Blob(pieces, { type: held.mimeType });
      const anythingSaid = spokeAt !== null;
      release();
      if (!live.current) return;

      /*
       * Straight back on the microphone, before anything is made of what it
       * just heard.
       *
       * The transcript takes a moment and the answer takes longer, and every
       * one of those moments used to be a closed microphone. Listening again
       * first is what makes the next sentence somebody says land somewhere,
       * whether it is their turn or not.
       */
      void listen();

      // Nobody spoke: round again, without troubling the transcriber.
      if (!anythingSaid || heard.size === 0) return;

      transcribe(workspaceId, heard)
        .then((text) => {
          if (!live.current) return;
          const words = text.trim();
          if (words === '') return;
          setError(null);
          hand({ text: words, spoken: true });
        })
        .catch((cause: unknown) => {
          if (!live.current) return;
          setError(cause instanceof Error ? cause.message : t('That could not be transcribed.'));
        });
    };

    held.start();
    frame.current = requestAnimationFrame(watch);
  }, [hand, release, workspaceId]);

  useEffect(() => {
    live.current = true;
    void listen();
    return () => {
      live.current = false;
      // Nothing that arrives after this belongs to anybody — including a
      // microphone this mount asked for and is no longer here to receive.
      turn.current += 1;
      session.current += 1;
      queued.current = null;
      reading.current?.stop();
      reading.current = null;
      // Leaving - another chat, another page - closes the request and stops
      // nothing: the answer is finished and kept, and the chat shows it when
      // somebody comes back. Issue #615; pressing the circle is what stops it.
      asking.current?.abort();
      asking.current = null;
      release();
    };
  }, [listen, release]);

  /**
   * The circle is a button, because the one thing somebody wants mid-sentence
   * is to interrupt: while it is talking, stop and listen; while it is
   * listening, take what has been said so far as the whole turn.
   */
  /*
   * The phase, told to whoever is showing it elsewhere.
   *
   * An effect rather than a call beside each setPhase: there are five places
   * the phase changes, and one of them forgetting to report would be a button
   * that quietly stops matching what is happening.
   */
  useEffect(() => {
    onPhase?.(phase);
    speakingNow.current = phase === 'speaking';
    thinkingNow.current = phase === 'thinking';
  }, [phase, onPhase]);

  useImperativeHandle(ref, () => ({ interrupt, again, say, play }));

  /**
   * Plays a sound the agent asked for, through the same queue the answer is
   * read from.
   *
   * It arrives while the turn is in flight - the agent plays it before it has
   * an answer to give - so it goes into that turn's reading: heard first, the
   * answer read when it ends, and stopped by exactly what stops the answer,
   * talking over it included. A sound with no turn to join gets a reading of
   * its own that ends back at listening.
   */
  function play(url: string) {
    if (!live.current) return;
    const held = reading.current;
    if (held !== null) {
      held.play(url);
      return;
    }
    const mine = turn.current;
    const alone = readAloud(
      workspaceId,
      {
        onStart: () => {
          if (live.current && mine === turn.current) setPhase('speaking');
        },
        onEnd: () => {
          if (live.current && mine === turn.current && reading.current === alone) {
            reading.current = null;
            setPhase('listening');
          }
        },
        onFailure: (reason) => {
          if (live.current && mine === turn.current) setError(reason);
        },
      },
      chunking,
    );
    reading.current = alone;
    alone.play(url);
    alone.push('', true);
  }

  /**
   * Lets go of everything the turn in flight is holding.
   *
   * The turn moves, so a clip already asked for and a chunk still arriving
   * belong to a turn nobody is listening to any more. The microphone is not
   * touched: it has been open the whole time, and restarting it here would cut
   * off the first words of whatever this was done in order to say.
   *
   * The answer still being written goes with it, which is the half that used to
   * survive this. Moving the turn stops this panel listening to it; it does
   * nothing whatever to the model, which went on composing an answer nobody
   * would hear and went on charging for it — and the next thing said then raced
   * a turn that had never ended. Issue #299.
   *
   * What happens next is the caller's: listening again, or another turn. What
   * it is handed is the stop reaching the server, for a caller about to send.
   */
  function drop(): Promise<unknown> {
    turn.current += 1;
    reading.current?.stop();
    reading.current = null;
    // Cutting in is a stop, said to the server: closing the request alone no longer is (#615).
    const stopped = asking.current !== null ? onStop?.() : undefined;
    asking.current?.abort();
    asking.current = null;
    queued.current = null;
    setWaiting(null);
    setPreparing(false);
    busy.current = false;
    return Promise.resolve(stopped);
  }

  /** Throws away what is waiting for the next turn, leaving the turn in flight alone. */
  function cancelWaiting() {
    queued.current = null;
    setWaiting(null);
  }

  /**
   * Sends what is waiting now, instead of when the turn in flight ends.
   *
   * That turn is stopped, as cutting in stops it, and only then is the next one
   * started: the server hangs up everything being answered on the chat when the
   * stop arrives, so a turn that overtook its own stop would be stopped by it.
   * Busy in between, so anything said in that moment waits behind this message.
   */
  function sendWaitingNow() {
    const next = queued.current;
    if (next === null) return;
    const stopped = drop();
    busy.current = true;
    const mine = turn.current;
    const go = () => {
      // Cut in on or closed in the meantime, and whoever did that has decided what comes next.
      if (!live.current || mine !== turn.current) return;
      begin(next);
    };
    stopped.then(go, go);
  }

  /**
   * Stops the answer because somebody talked over it. Issue #342.
   *
   * The speaking half of [interrupt] and nothing else: reached from the level
   * watcher, which cannot read `phase` and has already decided this is somebody
   * rather than a noise. Kept apart from `interrupt` so that pressing the circle
   * and talking over the answer cannot drift into two different acts - what they
   * share is `drop`, which is the part that matters.
   */
  function bargeIn() {
    drop();
    setPhase('listening');
  }

  function interrupt() {
    if (phase === 'speaking' || phase === 'thinking') {
      drop();
      setPhase('listening');
      return;
    }
    // Only a recorder that is actually running can be stopped; a second press
    // while the first one is still ending would otherwise throw.
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }

  /*
   * Cutting in on whatever is happening, rather than waiting behind it.
   *
   * A press of *answer again* is made on an answer somebody has just heard
   * enough of, so reading the rest of it first would be finishing the sentence
   * they pressed the button to stop. Nothing is queued for the same reason: it
   * is this answer they want replaced, not the one after it.
   */
  function again() {
    if (againSender.current === undefined) return;
    drop();
    begin({ text: '', spoken: false, again: true });
  }

  function say(text: string) {
    const typed = text.trim();
    if (typed === '') return;
    hand({ text: typed, spoken: false });
  }

  const caption =
    muted && phase === 'listening'
      ? t('Muted')
      : phase === 'listening'
        ? 'Listening'
        : phase === 'thinking'
          ? preparing
            ? t('Preparing speech')
            : 'Thinking'
          : 'Speaking';

  return (
    <aside className={styles.panel} aria-label={t('Voice mode')}>
      <header className={styles.head}>
        <h2 className={styles.title}>{t('Voice')}</h2>
        <span className={styles.actions}>
          {/* Taken up by the next piece read, so a change is heard within a sentence or two. */}
          <select
            className={styles.speed}
            value={speed === null ? '' : String(speed)}
            onChange={(event) => setSpeechSpeed(event.target.value === '' ? null : Number(event.target.value))}
            aria-label={t('Reading speed')}
            title={t('Reading speed')}
            data-voice-speed=""
          >
            <option value="">{t('Default speed')}</option>
            {SPEECH_SPEEDS.map((each) => (
              <option key={each} value={String(each)}>
                {`${each}×`}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={muted ? `${styles.close} ${styles.muted}` : styles.close}
            onClick={toggleMute}
            aria-pressed={muted}
            title={tf('{action} ({shortcut})', { action: muted ? t('Unmute') : t('Mute'), shortcut: muteShortcut })}
            data-voice-mute=""
          >
            {muted ? t('Unmute') : t('Mute')}
          </button>
          <button type="button" className={styles.close} onClick={onClose} aria-label={t('Leave voice mode')}>
            {t('Leave')}
          </button>
        </span>
      </header>

      <button
        type="button"
        className={`${styles.orb} ${styles[phase]}`}
        // The circle grows with what it hears, so the loudness is visible
        // before the transcript proves anything was heard at all.
        style={{ ['--level' as string]: level.toFixed(3) }}
        onClick={interrupt}
        aria-label={
          phase === 'listening' ? t('Finish speaking') : t('Stop this turn and listen')
        }
      >
        <span className={styles.ring} aria-hidden="true" />
        <span className={styles.core} aria-hidden="true" />
      </button>

      <p className={styles.caption} aria-live="polite">
        {caption}
      </p>

      {/* How much of the answer has been read, while it is being read. */}
      {phase === 'speaking' && heard !== null && (
        <span
          className={styles.heardBar}
          role="progressbar"
          aria-label={t('Read aloud so far')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(heard * 100)}
          data-read-progress=""
        >
          <span className={styles.heardFill} style={{ width: `${Math.round(heard * 100)}%` }} />
          <span className={styles.heardShare}>{Math.round(heard * 100)}%</span>
        </span>
      )}

      {/*
        A reading of what the thing is doing now and what to do about it, which
        changes every few seconds - not a note about a field. It stays printed
        for the same reason the caption above it does.
      */}
      <p className={styles.hint}>
        {muted
          ? tf('Muted — press {shortcut} to speak again.', { shortcut: muteShortcut })
          : phase === 'listening'
          ? t('Speak — it answers when you stop.')
          : phase === 'speaking'
            ? t('Tap the circle to cut in.')
            : preparing
              ? t('The answer is being turned into sound.')
              : t('Working out what to say.')}
      </p>

      <div className={styles.said}>
        {/*
          What is waiting, above what has been sent, because it is the half
          somebody can still do something about.
        */}
        {waiting !== null && (
          <p className={styles.waiting} aria-live="polite" data-voice-waiting="">
            <span className={styles.saidLabel}>{t('Waiting')}</span>
              {/*
                Taken back before it goes: something said to the room, or a
                thought abandoned while the answer was still coming. Only the
                waiting message - the turn in flight is the circle's to stop.
              */}
              <span className={styles.waitingActions}>
                {/* Stops the turn in flight, so the answer to this comes instead of after it. */}
                <button
                  type="button"
                  className={`${styles.cancelWaiting} ${styles.sendWaiting}`}
                  onClick={sendWaitingNow}
                  data-voice-send-waiting=""
                >
                  {t('Send now')}
                </button>
                <button
                  type="button"
                  className={styles.cancelWaiting}
                  onClick={cancelWaiting}
                  data-voice-cancel-waiting=""
                >
                  {t('Cancel')}
                </button>
              </span>
            {waiting}
          </p>
        )}

        {said !== null && (
          <p className={styles.heard}>
            <span className={styles.saidLabel}>{said.spoken ? 'Heard' : 'Typed'}</span>
            {said.text}
          </p>
        )}
      </div>

      {error !== null && <p className={styles.error}>{error}</p>}
    </aside>
  );
}
