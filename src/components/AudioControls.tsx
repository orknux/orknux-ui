import type { ReactNode } from 'react';

import pauseIcon from '../assets/pause.svg';
import playIcon from '../assets/play.svg';
import backIcon from '../assets/rotate-left.svg';
import forwardIcon from '../assets/rotate-right.svg';
import closeIcon from '../assets/x.svg';
import { t, tf } from '../i18n';
import styles from './SpeechPlayer.module.css';

/** `4:05`, or `1:02:03` past an hour. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

export interface AudioControlsProps {
  testId: string;
  playing: boolean;
  /** Whether play can be pressed at all. */
  canPlay: boolean;
  /** Whether there is a timeline yet to skip and seek along. */
  ready: boolean;
  position: number;
  total: number;
  /** What the time says: `1:02 / 4:05`, or why there is no time yet. */
  time: string;
  backSeconds: number;
  forwardSeconds: number;
  onToggle: () => void;
  onSkip: (seconds: number) => void;
  onSeek: (seconds: number) => void;
  /** Said between the skip buttons and the timeline, where there is room for it. */
  label?: ReactNode;
  timelineLabel: string;
  /** Drawn between the time and the close button: a speed, say. */
  extra?: ReactNode;
  onClose: () => void;
  closeLabel: string;
  /** Added to the timeline's and the time's own classes, for a box that lays them out differently - the dock on a phone. */
  timelineClass?: string;
  timeClass?: string;
}

/**
 * The controls every player here draws, in one order and one look: play or
 * pause, back, forward, the timeline and the time, and a cross. The text read
 * aloud and a podcast episode are two different things to play and one thing
 * to look at; drawn twice, they would drift into two players.
 *
 * Fragments rather than a box: the caller's box decides how they sit - in a
 * line in the reading pane, wrapped under the episode's title in the dock.
 */
export function AudioControls(props: AudioControlsProps) {
  const { testId, playing, canPlay, ready, position, total } = props;
  return (
    <>
      <button
        type="button"
        className={styles.button}
        onClick={props.onToggle}
        disabled={!canPlay}
        aria-label={playing ? t('Pause') : t('Play')}
        title={playing ? t('Pause') : t('Play')}
        data-testid={`${testId}-play`}
      >
        <img src={playing ? pauseIcon : playIcon} alt="" width={14} height={14} />
      </button>
      <button
        type="button"
        className={styles.button}
        onClick={() => props.onSkip(-props.backSeconds)}
        disabled={!ready}
        aria-label={tf('Back {seconds} seconds', { seconds: props.backSeconds })}
        title={tf('Back {seconds} seconds', { seconds: props.backSeconds })}
        data-testid={`${testId}-back`}
      >
        <img src={backIcon} alt="" width={14} height={14} />
      </button>
      <button
        type="button"
        className={styles.button}
        onClick={() => props.onSkip(props.forwardSeconds)}
        disabled={!ready}
        aria-label={tf('Forward {seconds} seconds', { seconds: props.forwardSeconds })}
        title={tf('Forward {seconds} seconds', { seconds: props.forwardSeconds })}
        data-testid={`${testId}-forward`}
      >
        <img src={forwardIcon} alt="" width={14} height={14} />
      </button>
      {props.label !== undefined && <span className={styles.label}>{props.label}</span>}
      <input
        type="range"
        className={props.timelineClass === undefined ? styles.timeline : `${styles.timeline} ${props.timelineClass}`}
        min={0}
        max={Math.max(total, 0.1)}
        step={0.1}
        value={Math.min(position, total)}
        onChange={(event) => props.onSeek(Number(event.target.value))}
        disabled={!ready}
        aria-label={props.timelineLabel}
        data-testid={`${testId}-timeline`}
      />
      <span className={props.timeClass === undefined ? styles.time : `${styles.time} ${props.timeClass}`} data-testid={`${testId}-time`}>
        {props.time}
      </span>
      {props.extra}
      <button type="button" className={styles.button} onClick={props.onClose} aria-label={props.closeLabel} title={props.closeLabel} data-testid={`${testId}-close`}>
        <img src={closeIcon} alt="" width={14} height={14} />
      </button>
    </>
  );
}
