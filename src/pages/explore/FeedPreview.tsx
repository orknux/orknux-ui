import { useEffect, useState } from 'react';

import { previewFeed } from '../../api/feeds';
import type { FeedPreview } from '../../api/feeds';
import dialog from '../../components/Dialog.module.css';
import { siteOf } from './FeedRecommended';
import { t } from '../../i18n';
import styles from './FeedsPage.module.css';

/** How long typing an address waits before the feed is looked at, so a pasted address is one request. */
const LOOK_PAUSE_MS = 600;

/**
 * Worth asking the server about: an http(s) address, or one typed without its
 * scheme - `huggingface.co/blog/feed.xml` - as people type them into a browser,
 * which the server reads as https first. A dot in the host or a port, and no
 * spaces, so a word half typed is not sent.
 */
const LOOKS_LIKE_AN_ADDRESS = /^(https?:\/\/)?[^\s/:]+(\.[^\s/:]+)+(:\d+)?(\/\S*)?$|^(https?:\/\/)?[^\s/:]+:\d+(\/\S*)?$/i;

export interface FeedLook {
  preview: FeedPreview | null;
  looking: boolean;
  lookError: string | null;
}

/**
 * What an address holds as a feed, read as it is typed or chosen: the feed's
 * title and first few items, so somebody knows what they are adding before they
 * add it. One hook for the address box and for Discover's rows, so a feed picked
 * from the list is shown exactly as one pasted would be.
 */
export function useFeedLook(workspaceId: string, url: string, enabled: boolean, pause: number = LOOK_PAUSE_MS): FeedLook {
  const [preview, setPreview] = useState<FeedPreview | null>(null);
  const [looking, setLooking] = useState(false);
  const [lookError, setLookError] = useState<string | null>(null);

  useEffect(() => {
    setPreview(null);
    setLookError(null);
    setLooking(false);
    const wanted = url.trim();
    if (!enabled || !LOOKS_LIKE_AN_ADDRESS.test(wanted)) return;
    let left = false;
    const timer = window.setTimeout(() => {
      setLooking(true);
      previewFeed(workspaceId, wanted)
        .then((found) => {
          if (!left) setPreview(found);
        })
        .catch((cause) => {
          if (!left) setLookError(cause instanceof Error ? cause.message : t('That address could not be read as a feed.'));
        })
        .finally(() => {
          if (!left) setLooking(false);
        });
    }, pause);
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
  }, [url, enabled, workspaceId, pause]);

  return { preview, looking, lookError };
}

/**
 * The look drawn: a line while reading, the reason it could not be read, or the
 * feed's title and items. The address is always drawn, as a link, even where
 * it is what was typed: in Discover nothing was typed, and an address nobody
 * could open was a dead end. [asked] is kept for the callers that pass it.
 */
export function FeedLookBox({ look }: { look: FeedLook; asked?: string }) {
  const { preview, looking, lookError } = look;
  return (
    <>
      {looking && <p className={dialog.fieldHint}>{t('Reading the feed…')}</p>}
      {lookError !== null && (
        <p className={dialog.error} role="alert">
          {lookError}
        </p>
      )}
      {preview !== null && (
        <div className={styles.preview} data-testid="feed-preview">
          {/* Both are links: the title to the site the feed belongs to, the address to the feed itself. */}
          <p className={styles.previewTitle} data-testid="feed-preview-title">
            {(preview.siteUrl ?? siteOf(preview.url)?.href ?? null) === null ? (preview.title ?? preview.url) : (
              <a className={styles.previewLink} href={preview.siteUrl ?? siteOf(preview.url)?.href} target="_blank" rel="noreferrer noopener">
                {preview.title ?? preview.url}
              </a>
            )}
          </p>
          <p className={styles.previewUrl}>
            <a className={styles.previewLink} href={preview.url} target="_blank" rel="noreferrer noopener" data-testid="feed-preview-url">
              {preview.url}
            </a>
          </p>
          <ul className={styles.previewItems}>
            {preview.titles.map((title, index) => (
              <li key={index}>{title}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
