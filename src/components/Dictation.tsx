import { useCallback, useEffect, useRef, useState } from 'react';

import { transcribe } from '../api/transcription';
import micIcon from '../assets/mic.svg';
import { t } from '../i18n';
import chat from '../pages/chat/ChatPage.module.css';
import { VoiceMeter } from './VoiceMeter';

export interface DictationProps {
  /** Whose transcription model hears it. */
  workspaceId: string;
  /** What was said, for the box beside it: never sent, only written. */
  onText: (text: string) => void;
  /** Why nothing came of it, and null as a new recording starts. */
  onError: (reason: string | null) => void;
  testId?: string;
}

/** What was dictated, after what is in the box already: speaking twice, or after typing, adds to it. */
export function dictatedAfter(held: string, said: string): string {
  return held.trim() === '' ? said : `${held.trim()} ${said}`;
}

/**
 * The microphone that writes into a message box, in a chat, a channel and a thread.
 *
 * It fills the box rather than sending: speech is how the message was typed, not
 * a decision to send it, and anything misheard is fixed before anybody else sees
 * it. Drawn only where the workspace has a transcription model - a button that
 * fails every time it is pressed is worse than one that is not offered - which
 * the page knows and this does not ask.
 *
 * Give it a key naming the conversation: moving to another one then closes the
 * microphone, and what was being said does not land in a box it was not meant for.
 */
export function Dictation({ workspaceId, onText, onError, testId }: DictationProps) {
  const recorder = useRef<MediaRecorder | null>(null);
  /** The open microphone, for the meter to draw from while it is open. */
  const [listening, setListening] = useState<MediaStream | null>(null);
  /** The same microphone in a ref: state read in a cleanup is whatever it was when that cleanup was made. */
  const microphone = useRef<MediaStream | null>(null);
  /** True once this is on its way out, so nothing lands in the box afterwards. */
  const leaving = useRef(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  /** The browser is asking whether it may: a second press meanwhile would open a second microphone nothing closes. */
  const opening = useRef(false);

  /**
   * Closes the microphone, wherever the closing came from: pressing stop, a
   * recording that ended by itself, or the page going away underneath it. The
   * light on the machine goes out when the tracks do, not when the recorder
   * stops. Safe to call twice, and when nothing is open.
   */
  const release = useCallback(() => {
    const held = recorder.current;
    recorder.current = null;
    if (held !== null && held.state !== 'inactive') held.stop();
    microphone.current?.getTracks().forEach((track) => track.stop());
    microphone.current = null;
    setRecording(false);
    setListening(null);
  }, []);

  // Somebody who walks away mid-sentence never presses stop: without this the device stays open until a reload.
  useEffect(() => {
    leaving.current = false;
    return () => {
      leaving.current = true;
      release();
    };
  }, [release]);

  // What it is heard by then is what the box is now, not what it was as the recording started.
  const heard = useRef(onText);
  heard.current = onText;

  async function press() {
    if (recording) {
      // Stopping the recorder is what produces the words.
      release();
      return;
    }
    if (opening.current) return;
    onError(null);
    if (navigator.mediaDevices === undefined) {
      onError(t('The browser only opens the microphone on an https address or on this computer. The Orknux desktop app has no such limit.'));
      return;
    }
    opening.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (leaving.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      microphone.current = stream;
      const held = new MediaRecorder(stream);
      const pieces: Blob[] = [];
      held.ondataavailable = (event) => {
        if (event.data.size > 0) pieces.push(event.data);
      };
      held.onstop = () => {
        release();
        if (leaving.current) return;
        const said = new Blob(pieces, { type: held.mimeType });
        if (said.size === 0) return;
        setTranscribing(true);
        transcribe(workspaceId, said)
          .then((text) => {
            if (text.trim() !== '' && !leaving.current) heard.current(text.trim());
          })
          .catch((cause: unknown) => {
            if (!leaving.current) onError(cause instanceof Error ? cause.message : t('That could not be transcribed.'));
          })
          .finally(() => setTranscribing(false));
      };
      recorder.current = held;
      setRecording(true);
      setListening(stream);
      held.start();
    } catch {
      release();
      if (!leaving.current) onError(t('The microphone could not be opened. The browser may have refused it.'));
    } finally {
      opening.current = false;
    }
  }

  return (
    <>
      {/* What the microphone is hearing, while it hears it. */}
      {listening !== null && <VoiceMeter stream={listening} />}
      <button
        type="button"
        className={recording ? `${chat.micButton} ${chat.micRecording}` : chat.micButton}
        onClick={() => void press()}
        disabled={transcribing}
        aria-pressed={recording}
        aria-label={recording ? t('Stop recording') : t('Record a message')}
        title={transcribing ? t('Transcribing…') : recording ? t('Stop and transcribe') : t('Record a message')}
        data-testid={testId}
      >
        <img src={micIcon} alt="" width={16} height={16} />
      </button>
    </>
  );
}
