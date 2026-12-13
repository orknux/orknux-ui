import { useLocation } from 'react-router-dom';
import { useLayoutEffect, useRef, type RefObject } from 'react';

import podcastIcon from '../assets/podcast.svg';
import { t } from '../i18n';
import { AudioControls, clock } from './AudioControls';
import styles from './PodcastDock.module.css';
import {
  BACK_SECONDS,
  FORWARD_SECONDS,
  PODCAST_RATES,
  close,
  seek,
  setRate,
  skip,
  toggle,
  usePodcast,
} from './podcastPlayer';
import { Select } from './Select';

/**
 * The podcast episode playing, docked along the bottom of every page: its
 * artwork and title, and the same controls the text read aloud has, with a
 * speed beside them. Drawn by the shell, so it is there while somebody reads
 * other entries or goes to another page; the audio itself is
 * `podcastPlayer`'s, which outlives any one page.
 */
export function PodcastDock() {
  const now = usePodcast();
  const { pathname } = useLocation();
  /*
   * On Feeds it stays, playing or not: that is where episodes are picked. Anywhere else only while it is
   * sounding - a paused episode, or one remembered from the last visit, was a bar over every page that
   * nobody had asked for there.
   */
  const shown = now.episode !== null && (now.playing || /\/explore\/feeds(\/|$)/.test(pathname));
  const episode = shown ? now.episode : null;
  const box = useRef<HTMLElement>(null);
  useReach(box, episode !== null);
  if (episode === null) return null;
  const total = now.duration > 0 ? now.duration : (episode.duration ?? 0);
  const time = now.problem ?? (now.loading && now.position === 0 ? t('Getting ready…') : `${clock(now.position)} / ${total > 0 ? clock(total) : '–'}`);
  return (
    <section
      ref={box}
      className={styles.dock}
      aria-label={t('Podcast player')}
      data-testid="podcast-dock"
      data-state={now.problem !== null ? 'failed' : now.playing ? 'playing' : 'paused'}
      data-item-id={episode.itemId}
    >
      {episode.artwork !== null ? (
        <img className={styles.artwork} src={episode.artwork} alt="" referrerPolicy="no-referrer" data-keeps-colour data-testid="podcast-dock-artwork" />
      ) : (
        <span className={styles.artworkNone} aria-hidden="true">
          <img src={podcastIcon} alt="" width={18} height={18} />
        </span>
      )}
      <div className={styles.what}>
        <span className={styles.title} title={episode.title} data-testid="podcast-dock-title">
          {episode.title}
        </span>
        <span className={styles.show}>{episode.show}</span>
      </div>
      <div className={styles.controls}>
        <AudioControls
          testId="podcast-dock"
          playing={now.playing}
          canPlay
          ready={total > 0}
          position={now.position}
          total={total}
          time={time}
          backSeconds={BACK_SECONDS}
          forwardSeconds={FORWARD_SECONDS}
          onToggle={toggle}
          onSkip={skip}
          onSeek={seek}
          timelineLabel={t('Where it is in the episode')}
          timelineClass={styles.timeline}
          timeClass={styles.time}
          extra={
            <Select
              value={now.rate}
              onChange={(value) => setRate(Number(value))}
              className={styles.rate}
              aria-label={t('Playback speed')}
              title={t('Playback speed')}
              data-testid="podcast-dock-rate"
            >
              {PODCAST_RATES.map((rate) => (
                <option key={rate} value={rate}>
                  {`${rate}×`}
                </option>
              ))}
            </Select>
          }
          onClose={close}
          closeLabel={t('Close the player')}
        />
      </div>
    </section>
  );
}

/**
 * How far from the bottom of the window the dock's top edge is, written on the
 * document as `--podcast-dock-reach` for as long as the dock is drawn: what a
 * page that lays something over the whole window - the feeds' article on a
 * phone - stops short of, so the player stays in reach under it.
 */
function useReach(box: RefObject<HTMLElement | null>, shown: boolean) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const element = box.current;
    if (!shown || element === null) {
      root.style.removeProperty('--podcast-dock-reach');
      return;
    }
    const measure = () => root.style.setProperty('--podcast-dock-reach', `${Math.max(0, window.innerHeight - element.getBoundingClientRect().top)}px`);
    measure();
    // Its own height, and what is under it: the attribution line grows a row when what it says arrives and wraps.
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    for (let below = element.nextElementSibling; below !== null; below = below.nextElementSibling) watcher.observe(below);
    window.addEventListener('resize', measure);
    return () => {
      watcher.disconnect();
      window.removeEventListener('resize', measure);
      root.style.removeProperty('--podcast-dock-reach');
    };
  }, [box, shown]);
}
