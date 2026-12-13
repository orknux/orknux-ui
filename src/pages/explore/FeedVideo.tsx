import { useEffect, useRef, useState } from 'react';

import { fetchFeedVideo, type FeedVideoFile } from '../../api/feeds';
import maximizeIcon from '../../assets/maximize.svg';
import minimizeIcon from '../../assets/minimize.svg';
import playIcon from '../../assets/play.svg';
import { pause as pausePodcast } from '../../components/podcastPlayer';
import { Select } from '../../components/Select';
import { t } from '../../i18n';
import styles from './FeedsPage.module.css';

/** The tallest file chosen to start with: sharp in a pane, and not a phone's whole allowance in a minute. */
const START_HEIGHT = 720;

export interface FeedVideoProps {
  itemId: string;
  /** The picture shown before it plays: the video's large thumbnail. */
  poster: string | null;
  /** Start as soon as it can - the row's play button asked for it. */
  autoPlay: boolean;
  /** Told whether there is a video here, so the pane can hide the thumbnail the player now stands in for. */
  onFound: (found: boolean) => void;
}

/**
 * A feed entry's video, played in the reading pane: a PeerTube video from its
 * server's own files, or an RSS entry's video enclosure. A `<video>` element
 * with the browser's own controls - full screen, volume, picture-in-picture
 * come with them, which a podcast's audio has no use for - and, where the
 * server offers several sizes, a choice of which. Played straight from where
 * the video lives; the interface's policy allows `media-src https:` for it.
 * Not an embedded player: a frame from any server somebody names is what the
 * policy keeps out on purpose.
 */
export function FeedVideo({ itemId, poster, autoPlay, onFound }: FeedVideoProps) {
  const [files, setFiles] = useState<FeedVideoFile[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  /*
   * Full screen is the frame's, not the <video>'s: the browser's own full screen draws only its own controls, and
   * a page cannot add to its menu - so the quality had no place there. The frame carries the quality with it.
   */
  const frame = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const follow = () => setFull(document.fullscreenElement !== null && document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', follow);
    return () => document.removeEventListener('fullscreenchange', follow);
  }, []);

  function toggleFull() {
    if (document.fullscreenElement !== null) void document.exitFullscreen().catch(() => undefined);
    else void frame.current?.requestFullscreen().catch(() => undefined);
  }
  const told = useRef(onFound);
  told.current = onFound;

  useEffect(() => {
    let live = true;
    fetchFeedVideo(itemId)
      .then((found) => {
        if (!live) return;
        setFiles(found);
        const first = found.find((one) => one.height > 0 && one.height <= START_HEIGHT) ?? found[found.length - 1] ?? null;
        setChosen(first?.url ?? null);
        told.current(found.length > 0);
      })
      .catch(() => {
        if (live) told.current(false);
      });
    return () => {
      live = false;
    };
  }, [itemId]);

  useEffect(() => {
    if (autoPlay && chosen !== null) start();
    // Once, when the file is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen !== null]);

  function start() {
    const element = video.current;
    if (element === null) return;
    setStarted(true);
    element.play().catch(() => setStarted(false));
  }

  /** Another size, carrying on from the same moment. */
  function switchTo(url: string) {
    const element = video.current;
    const at = element?.currentTime ?? 0;
    const playing = element !== null && !element.paused;
    setChosen(url);
    requestAnimationFrame(() => {
      const next = video.current;
      if (next === null) return;
      next.currentTime = at;
      if (playing) void next.play().catch(() => undefined);
    });
  }

  if (files === null || files.length === 0 || chosen === null) return null;
  const file = files.find((one) => one.url === chosen) ?? files[0];
  return (
    <div className={styles.video} data-testid="feed-video">
      <div className={styles.videoFrame} ref={frame} data-full={full ? 'true' : 'false'}>
        <video
          ref={video}
          className={styles.videoElement}
          src={file.url}
          poster={poster ?? undefined}
          controls={started}
          // The browser's own full screen would leave the quality behind; the frame's button stands in for it.
          controlsList="nofullscreen"
          onDoubleClick={toggleFull}
          playsInline
          preload="metadata"
          onPlay={() => {
            setStarted(true);
            // One thing sounding at a time: the podcast in the dock waits.
            pausePodcast();
          }}
          data-testid="feed-video-element"
        />
        {started && (
          <div className={styles.videoCorner}>
            {files.length > 1 && (
              <Select value={file.url} onChange={switchTo} className={styles.videoQuality} aria-label={t('Video quality')} title={t('Video quality')} data-testid="feed-video-quality">
                {files.map((one) => (
                  <option key={one.url} value={one.url}>
                    {one.label}
                  </option>
                ))}
              </Select>
            )}
            <button
              type="button"
              className={styles.videoFull}
              onClick={toggleFull}
              aria-label={full ? t('Leave full screen') : t('Full screen')}
              title={full ? t('Leave full screen') : t('Full screen')}
              data-testid="feed-video-full"
            >
              <img src={full ? minimizeIcon : maximizeIcon} alt="" width={16} height={16} data-keeps-colour />
            </button>
          </div>
        )}
        {!started && (
          <button type="button" className={styles.videoStart} onClick={start} aria-label={t('Play the video')} title={t('Play the video')} data-testid="feed-video-play">
            <img src={playIcon} alt="" width={28} height={28} data-keeps-colour />
          </button>
        )}
      </div>
      {!started && files.length > 1 && (
        <Select value={file.url} onChange={switchTo} className={styles.videoQuality} aria-label={t('Video quality')} title={t('Video quality')} data-testid="feed-video-quality">
          {files.map((one) => (
            <option key={one.url} value={one.url}>
              {one.label}
            </option>
          ))}
        </Select>
      )}
    </div>
  );
}
