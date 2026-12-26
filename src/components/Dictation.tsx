import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { dictateLive } from './liveDictation';
import type { LiveDictation } from './liveDictation';
import micIcon from '../assets/mic.svg';
import { t, tf } from '../i18n';
import chat from '../pages/chat/ChatPage.module.css';
import { matches, microphoneShortcut, useMicrophoneShortcut } from '../session/shortcut';
import { VoiceMeter } from './VoiceMeter';

export interface DictationProps {
  /** Whose transcription model hears it. */
  workspaceId: string;
  /** What is in the box beside it. Emptied while this listens, it was sent or cleared, and the microphone closes. */
  value: string;
  /** The box with what was said in it: never sent, only written. */
  onChange: (value: string) => void;
  /** The textarea beside this button, scrolled to keep newly dictated words visible when it overflows (#146). */
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  /** The person is done and the last words are in the box. */
  onDone?: () => void;
  /** Why nothing came of it, and null as a new recording starts. */
  onError: (reason: string | null) => void;
  testId?: string;
}

/**
 * [box] with a phrase's words in place of what was written for it [before], or after everything else where it is new.
 * Null where the phrase is not there any more as it was written: the person has put it right, and theirs stays.
 */
export function dictatedInto(box: string, before: string, words: string): string | null {
  if (before === '') return box.trim() === '' ? words : `${box.trimEnd()} ${words}`;
  const at = box.lastIndexOf(before);
  return at < 0 ? null : box.slice(0, at) + words + box.slice(at + before.length);
}

/** A message box's microphone, as the shortcut reaches it. */
interface Microphone {
  /** The box it writes into, where the page gave it. */
  box: () => HTMLTextAreaElement | null;
  button: () => HTMLButtonElement | null;
  recording: () => boolean;
  press: () => void;
}

/** Every microphone on the page: a channel and its thread, and each pane of a split, have their own. */
const microphones = new Set<Microphone>();

/** The one whose box had the caret last, or whose button was pressed last. */
let lastUsed: Microphone | null = null;

/**
 * Which microphone the shortcut means: one that is open is stopped wherever the caret is; otherwise the box with
 * the caret, then the last one used, then the first one in view.
 */
function meant(): Microphone | null {
  const inView = [...microphones].filter((one) => one.button()?.checkVisibility() === true);
  return (
    inView.find((one) => one.recording()) ??
    inView.find((one) => one.box() !== null && one.box() === document.activeElement) ??
    inView.find((one) => one === lastUsed) ??
    inView[0] ??
    null
  );
}

function onShortcut(event: KeyboardEvent) {
  if (event.repeat || !matches(event, microphoneShortcut())) return;
  // A dialog is in front: the box behind it is not what the person is at.
  if (document.querySelector('dialog[open]') !== null) return;
  const one = meant();
  if (one === null) return;
  event.preventDefault();
  one.press();
}

function onFocus(event: FocusEvent) {
  lastUsed = [...microphones].find((one) => one.box() === event.target) ?? lastUsed;
}

/** One pair of listeners for all of them, so that a press reaches one microphone and not each. */
function join(one: Microphone): () => void {
  if (microphones.size === 0) {
    window.addEventListener('keydown', onShortcut);
    window.addEventListener('focusin', onFocus);
  }
  microphones.add(one);
  if (one.box() !== null && one.box() === document.activeElement) lastUsed = one;
  return () => {
    microphones.delete(one);
    if (lastUsed === one) lastUsed = null;
    if (microphones.size > 0) return;
    window.removeEventListener('keydown', onShortcut);
    window.removeEventListener('focusin', onFocus);
  };
}

/**
 * The microphone that writes into a message box, in a chat, a channel and a thread.
 *
 * The words appear while they are being said, and are put right as more of the
 * sentence is heard; see liveDictation. It fills the box rather than sending:
 * speech is how the message was typed, not a decision to send it, and anything
 * misheard is fixed before anybody else sees it. Drawn only where the workspace
 * has a transcription model - a button that fails every time it is pressed is
 * worse than one that is not offered - which the page knows and this does not
 * ask.
 *
 * Give it a key naming the conversation: moving to another one then closes the
 * microphone, and what was being said does not land in a box it was not meant for.
 */
export function Dictation({ workspaceId, value, onChange, inputRef, onDone, onError, testId }: DictationProps) {
  const live = useRef<LiveDictation | null>(null);
  /** The open microphone, for the meter to draw from while it is open. */
  const [listening, setListening] = useState<MediaStream | null>(null);
  /** The microphone is closed and the last words are on their way. */
  const [transcribing, setTranscribing] = useState(false);
  /** True once this is on its way out, so nothing lands in the box afterwards. */
  const leaving = useRef(false);
  /** The browser is asking whether it may: a second press meanwhile would open a second microphone nothing closes. */
  const opening = useRef(false);
  /** Whether anything has been written since the microphone opened: an empty box before that is only an empty box. */
  const wrote = useRef(false);
  /** The box as this last left it, to tell its own writing from the person's. */
  const written = useRef(value);
  /** Whether a dictation auto-scroll animation frame is already queued. */
  const pendingScroll = useRef(false);
  const scrollFrame = useRef<number | null>(null);
  const programmaticScroll = useRef(false);
  const lastScrollTop = useRef(0);

  // What it is heard by then is what the box is now, not what it was as the recording started.
  const latest = useRef({ value, onChange, inputRef, onDone, onError });
  latest.current = { value, onChange, inputRef, onDone, onError };

  const cancelScroll = useCallback(() => {
    if (scrollFrame.current !== null) {
      window.cancelAnimationFrame(scrollFrame.current);
      scrollFrame.current = null;
    }
    pendingScroll.current = false;
  }, []);

  const drop = useCallback(() => {
    live.current?.discard();
    live.current = null;
    cancelScroll();
    setListening(null);
    setTranscribing(false);
  }, [cancelScroll]);

  // Somebody who walks away mid-sentence never presses stop: without this the device stays open until a reload.
  useEffect(() => {
    leaving.current = false;
    return () => {
      leaving.current = true;
      drop();
    };
  }, [drop]);

  // Sent with the microphone still open, or cleared to start over: what was being said belongs to that message.
  useEffect(() => {
    if (value === '' && wrote.current && live.current !== null) drop();
    // Changed by hand: what is said from here on is written after that, and not lost with the words it changed.
    else if (value !== written.current) live.current?.settle();
    written.current = value;
  }, [value, drop]);

  // Keep the passive scroll listener attached across recording, final transcription after Stop, and any pending
  // scroll frame so a user scrolling up between a final transcript update and its queued frame cancels auto-scroll (#146).
  // Require scrollTop to actually decrease so layout re-wraps (e.g. VoiceMeter narrowing the box) do not cancel a queued follow.
  useEffect(() => {
    const el = inputRef?.current ?? null;
    if (el === null) return;
    lastScrollTop.current = el.scrollTop;
    const onScroll = () => {
      const currentTop = el.scrollTop;
      const scrolledUp = currentTop < lastScrollTop.current;
      lastScrollTop.current = currentTop;
      if (programmaticScroll.current || !pendingScroll.current) return;
      if (scrolledUp && el.scrollHeight - el.clientHeight - currentTop > 24) cancelScroll();
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [inputRef, listening, transcribing, cancelScroll]);

  // Scroll after React commits `value` or mounts VoiceMeter (which can narrow and re-wrap the textarea) (#146).
  useEffect(() => {
    if (!pendingScroll.current) return;
    if (scrollFrame.current !== null) window.cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current = window.requestAnimationFrame(() => {
      scrollFrame.current = null;
      if (!pendingScroll.current) return;
      pendingScroll.current = false;
      const target = latest.current.inputRef?.current;
      if (!target) return;
      const editingEarlier =
        document.activeElement === target &&
        target.scrollHeight > target.clientHeight &&
        target.selectionStart < latest.current.value.length;
      if (editingEarlier) return;
      programmaticScroll.current = true;
      target.scrollTop = target.scrollHeight;
      lastScrollTop.current = target.scrollTop;
      programmaticScroll.current = false;
    });
  }, [value, listening]);

  /** The microphone closes, and the last words follow. */
  function finish() {
    if (live.current === null) return;
    setListening(null);
    setTranscribing(true);
    live.current.stop();
  }

  async function press() {
    if (listening !== null) {
      finish();
      return;
    }
    if (opening.current || transcribing) return;
    onError(null);
    if (navigator.mediaDevices === undefined) {
      onError(t('The browser only opens the microphone on an https address or on this computer. The Orknux desktop app has no such limit.'));
      return;
    }
    opening.current = true;
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (leaving.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      wrote.current = false;
      /** What is in the box for each phrase, and null once the person has changed it themselves. */
      const said = new Map<number, string | null>();
      live.current = dictateLive(workspaceId, stream, {
        onWords: (phrase, words) => {
          const before = said.get(phrase);
          if (before === null) return;
          const beforeBox = latest.current.value;
          const box = dictatedInto(beforeBox, before ?? '', words);
          said.set(phrase, box === null ? null : words);
          if (box === null) return;
          wrote.current = true;
          const el = latest.current.inputRef?.current ?? null;
          const editingEarlier =
            el !== null &&
            document.activeElement === el &&
            el.scrollHeight > el.clientHeight &&
            el.selectionStart < beforeBox.length;
          const shouldFollow =
            el !== null &&
            !editingEarlier &&
            (pendingScroll.current || el.scrollHeight - el.clientHeight - el.scrollTop <= 24);
          if (shouldFollow) pendingScroll.current = true;
          else cancelScroll();
          latest.current.value = box;
          written.current = box;
          latest.current.onChange(box);
        },
        onEnd: (failed) => {
          live.current = null;
          setListening(null);
          setTranscribing(false);
          if (failed !== null) {
            latest.current.onError(failed instanceof Error && failed.message !== '' ? failed.message : t('That could not be transcribed.'));
          } else if (wrote.current) {
            latest.current.onDone?.();
          }
        },
      });
      const elBeforeStart = latest.current.inputRef?.current ?? null;
      if (elBeforeStart !== null && elBeforeStart.scrollHeight - elBeforeStart.clientHeight - elBeforeStart.scrollTop <= 24) {
        pendingScroll.current = true;
      }
      setListening(stream);
      // The microphone was unplugged or taken away: what was said until then still counts.
      stream.getAudioTracks()[0]?.addEventListener('ended', finish);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (!leaving.current) onError(t('The microphone could not be opened. The browser may have refused it.'));
    } finally {
      opening.current = false;
    }
  }

  const recording = listening !== null;
  const shortcut = useMicrophoneShortcut();
  const button = useRef<HTMLButtonElement>(null);
  const now = useRef({ press, recording });
  now.current = { press, recording };
  /** This one, as the shortcut knows it: made once, and read through refs so it is never stale. */
  const self = useRef<Microphone>({
    box: () => latest.current.inputRef?.current ?? null,
    button: () => button.current,
    recording: () => now.current.recording,
    press: () => void now.current.press(),
  });
  useEffect(() => join(self.current), []);

  const says = tf('{action} ({shortcut})', { action: recording ? t('Stop recording') : t('Record a message'), shortcut });

  return (
    <>
      {/* What the microphone is hearing, while it hears it. */}
      {listening !== null && <VoiceMeter stream={listening} />}
      <button
        ref={button}
        type="button"
        className={recording ? `${chat.micButton} ${chat.micRecording}` : chat.micButton}
        onClick={() => {
          lastUsed = self.current;
          void press();
        }}
        disabled={transcribing}
        aria-pressed={recording}
        aria-label={recording ? t('Stop recording') : t('Record a message')}
        title={transcribing ? t('Transcribing…') : says}
        data-testid={testId}
      >
        <img src={micIcon} alt="" width={16} height={16} />
      </button>
    </>
  );
}
