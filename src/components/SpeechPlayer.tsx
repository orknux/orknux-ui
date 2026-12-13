import { useEffect, useRef, useState } from 'react';

import pauseIcon from '../assets/pause.svg';
import playIcon from '../assets/play.svg';
import backIcon from '../assets/rotate-left.svg';
import forwardIcon from '../assets/rotate-right.svg';
import closeIcon from '../assets/x.svg';
import { t, tf } from '../i18n';
import type { SpeechChunking } from './readAloud';
import styles from './SpeechPlayer.module.css';
import { playlist, type Playlist, type PlaylistState } from './speechPlaylist';

/** How far back and forward the two skip buttons go. */
const SKIP_SECONDS = 15;

export interface SpeechPlayerProps {
  workspaceId: string;
  chunking: SpeechChunking;
  /** What it reads, or the promise of it where it has to be written first. */
  words: string | (() => Promise<string>);
  /** What is being read - "Article", "Bulletin" - said beside the controls. */
  label: string;
  /** Said while [words] is still being written. */
  writing?: string;
  /** Where it is: being got ready, or sounding (playing or paused). */
  onState?: (state: 'preparing' | 'playing') => void;
  onFailure: (reason: string) => void;
  onClose: () => void;
  testId: string;
}

function clock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * A player for a text read aloud: play and pause, back and forward, and a
 * timeline to drag. It starts playing by itself, and everything it made goes
 * when it is closed or its page is left.
 */
export function SpeechPlayer({ workspaceId, chunking, words, label, writing, onState, onFailure, onClose, testId }: SpeechPlayerProps) {
  const list = useRef<Playlist | null>(null);
  const [seen, setSeen] = useState<PlaylistState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const handlers = useRef({ onState, onFailure });
  handlers.current = { onState, onFailure };

  useEffect(() => {
    let live = true;
    handlers.current.onState?.('preparing');
    const start = (text: string) => {
      if (!live) return;
      if (text.trim() === '') {
        setProblem(t('There is nothing to read.'));
        return;
      }
      const made = playlist(
        workspaceId,
        text,
        chunking,
        () => {
          if (!live) return;
          const now = made.state();
          setSeen(now);
          if (!now.starting) handlers.current.onState?.('playing');
        },
        (reason) => {
          if (live) handlers.current.onFailure(reason);
        },
      );
      list.current = made;
      made.play();
    };
    if (typeof words === 'string') start(words);
    else
      words().then(start, (cause: unknown) => {
        if (!live) return;
        const said = cause instanceof Error ? cause.message : t('That could not be read aloud.');
        setProblem(said);
        handlers.current.onFailure(said);
      });
    return () => {
      live = false;
      list.current?.destroy();
      list.current = null;
    };
    // One player reads one text; another text is another player (keyed by its caller).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ready = seen !== null && !seen.starting;
  const playing = seen?.playing ?? false;
  const total = seen?.total ?? 0;
  const position = seen?.position ?? 0;
  const status =
    problem ?? (seen === null ? (writing ?? t('Getting ready…')) : seen.waiting || seen.starting ? t('Getting ready…') : null);

  return (
    <div className={styles.player} data-testid={testId} data-state={seen === null ? 'preparing' : playing ? 'playing' : 'paused'}>
      <button
        type="button"
        className={styles.button}
        onClick={() => (playing ? list.current?.pause() : list.current?.play())}
        disabled={list.current === null}
        aria-label={playing ? t('Pause') : t('Play')}
        title={playing ? t('Pause') : t('Play')}
        data-testid={`${testId}-play`}
      >
        <img src={playing ? pauseIcon : playIcon} alt="" width={14} height={14} />
      </button>
      <button
        type="button"
        className={styles.button}
        onClick={() => list.current?.skip(-SKIP_SECONDS)}
        disabled={!ready}
        aria-label={tf('Back {seconds} seconds', { seconds: SKIP_SECONDS })}
        title={tf('Back {seconds} seconds', { seconds: SKIP_SECONDS })}
        data-testid={`${testId}-back`}
      >
        <img src={backIcon} alt="" width={14} height={14} />
      </button>
      <button
        type="button"
        className={styles.button}
        onClick={() => list.current?.skip(SKIP_SECONDS)}
        disabled={!ready}
        aria-label={tf('Forward {seconds} seconds', { seconds: SKIP_SECONDS })}
        title={tf('Forward {seconds} seconds', { seconds: SKIP_SECONDS })}
        data-testid={`${testId}-forward`}
      >
        <img src={forwardIcon} alt="" width={14} height={14} />
      </button>
      <span className={styles.label}>{label}</span>
      <input
        type="range"
        className={styles.timeline}
        min={0}
        max={Math.max(total, 0.1)}
        step={0.1}
        value={Math.min(position, total)}
        onChange={(event) => list.current?.seek(Number(event.target.value))}
        disabled={!ready}
        aria-label={t('Where it is in the reading')}
        data-testid={`${testId}-timeline`}
      />
      <span className={styles.time} data-testid={`${testId}-time`}>
        {status ?? `${clock(position)} / ${seen?.exact ? '' : '~'}${clock(total)}`}
      </span>
      <button type="button" className={styles.button} onClick={onClose} aria-label={t('Stop reading')} title={t('Stop reading')} data-testid={`${testId}-close`}>
        <img src={closeIcon} alt="" width={14} height={14} />
      </button>
    </div>
  );
}
