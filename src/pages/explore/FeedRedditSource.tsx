import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { previewFeedReddit } from '../../api/feeds';
import type { FeedRedditListing, FeedRedditSort, FeedRedditTime, FeedSearchResult } from '../../api/feeds';
import { fetchWorkspaceReddit } from '../../api/reddit';
import dialog from '../../components/Dialog.module.css';
import { Select } from '../../components/Select';
import { t } from '../../i18n';
import styles from './FeedsPage.module.css';

/** How long typing waits before Reddit is asked, so a subreddit typed is one request and not one per letter. */
const ASK_PAUSE_MS = 900;

/** What a Reddit source starts as in the dialog: nothing chosen, the hot posts, NSFW left out. */
export const NO_REDDIT: FeedRedditListing = { target: '', query: '', sort: 'HOT', time: 'WEEK', nsfw: false };

export interface FeedRedditFieldsProps {
  workspaceId: string;
  listing: FeedRedditListing;
  onListing: (next: FeedRedditListing) => void;
  /** Told whether the workspace has a Reddit app, so the dialog can refuse to save without one. */
  onConfigured?: (configured: boolean) => void;
}

/**
 * A Reddit source's fields, and what they find now: a subreddit or a user -
 * typed as r/name or u/name, or pasted as its reddit.com address - or a search,
 * of all of Reddit or within the subreddit; how the posts are sorted; and
 * whether NSFW posts are kept.
 *
 * Reddit is read with the workspace's own Reddit app, set on its settings page,
 * so a workspace without one is told so here with the way there and how to make
 * one, rather than at Add.
 */
export function FeedRedditFields({ workspaceId, listing, onListing, onConfigured }: FeedRedditFieldsProps) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [results, setResults] = useState<FeedSearchResult[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let left = false;
    fetchWorkspaceReddit(workspaceId)
      .then((found) => {
        if (left) return;
        setConfigured(found.ready);
        onConfigured?.(found.ready);
      })
      .catch(() => {
        if (!left) setConfigured(null);
      });
    return () => {
      left = true;
    };
  }, [workspaceId, onConfigured]);

  const target = listing.target?.trim() ?? '';
  const query = listing.query?.trim() ?? '';
  useEffect(() => {
    setResults(null);
    setProblem(null);
    if (configured !== true || (target.length < 3 && query.length < 2)) return;
    let left = false;
    const timer = window.setTimeout(() => {
      setAsking(true);
      previewFeedReddit(workspaceId, { ...listing, target: target || null, query: query || null })
        .then((found) => {
          if (!left) setResults(found);
        })
        .catch((cause) => {
          if (!left) setProblem(cause instanceof Error ? cause.message : t('That did not work.'));
        })
        .finally(() => {
          if (!left) setAsking(false);
        });
    }, ASK_PAUSE_MS);
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
    // The listing's parts are what is waited on; the object itself is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, configured, target, query, listing.sort, listing.time, listing.nsfw]);

  if (configured === false) {
    return (
      <div className={styles.discoverUnavailable} data-testid="feed-reddit-unconfigured">
        <p className={dialog.error} role="alert">
          {t('This workspace has no Reddit app set up yet.')}
        </p>
        <p className={dialog.fieldHint}>
          {t('Make a "script" app at reddit.com/prefs/apps, then put its client id and secret in the workspace settings, under Reddit.')}{' '}
          <Link to={`/workspace/${workspaceId}/settings#reddit`} data-testid="feed-reddit-settings-link">
            {t('Open Reddit settings')}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className={dialog.field}>
      <div className={styles.redditGrid}>
        <div>
          <label className={dialog.label} htmlFor="feed-reddit-target">
            {t('Subreddit or user')}
          </label>
          <div className={dialog.inputWrapper}>
            <input
              id="feed-reddit-target"
              className={dialog.input}
              type="text"
              value={listing.target ?? ''}
              onChange={(event) => onListing({ ...listing, target: event.target.value })}
              placeholder="r/LocalLLaMA"
              spellCheck={false}
              autoFocus
              data-testid="feed-reddit-target"
            />
          </div>
        </div>
        <div>
          <label className={dialog.label} htmlFor="feed-reddit-query">
            {t('Search for')}
            <span className={dialog.optional}> {t('(optional)')}</span>
          </label>
          <div className={dialog.inputWrapper}>
            <input
              id="feed-reddit-query"
              className={dialog.input}
              type="text"
              value={listing.query ?? ''}
              onChange={(event) => onListing({ ...listing, query: event.target.value })}
              placeholder={t('within the subreddit, or all of Reddit')}
              data-testid="feed-reddit-query"
            />
          </div>
        </div>
      </div>
      <div className={styles.redditGrid}>
        <Select value={listing.sort ?? 'HOT'} onChange={(value) => onListing({ ...listing, sort: value as FeedRedditSort })} className={styles.discoverPicker} aria-label={t('Sort')} data-testid="feed-reddit-sort">
          <option value="HOT">{t('Hot')}</option>
          <option value="NEW">{t('New')}</option>
          <option value="TOP">{t('Top')}</option>
        </Select>
        {listing.sort === 'TOP' && (
          <Select value={listing.time ?? 'WEEK'} onChange={(value) => onListing({ ...listing, time: value as FeedRedditTime })} className={styles.discoverPicker} aria-label={t('Over')} data-testid="feed-reddit-time">
            <option value="DAY">{t('Today')}</option>
            <option value="WEEK">{t('This week')}</option>
            <option value="MONTH">{t('This month')}</option>
            <option value="YEAR">{t('This year')}</option>
            <option value="ALL">{t('All time')}</option>
          </Select>
        )}
      </div>
      <label className={dialog.checkboxField}>
        <input type="checkbox" checked={listing.nsfw === true} onChange={(event) => onListing({ ...listing, nsfw: event.target.checked })} data-testid="feed-reddit-nsfw" />
        {t('Keep posts marked NSFW')}
      </label>
      {asking && <p className={dialog.fieldHint}>{t('Asking Reddit…')}</p>}
      {problem !== null && (
        <p className={dialog.error} role="alert" data-testid="feed-reddit-problem">
          {problem}
        </p>
      )}
      {results !== null && (
        <div className={styles.preview} data-testid="feed-reddit-preview">
          {results.length === 0 ? (
            <p className={dialog.fieldHint}>{t('Nothing found for that yet.')}</p>
          ) : (
            <ul className={styles.previewItems}>
              {results.map((one) => (
                <li key={one.url} data-testid="feed-reddit-result">
                  {one.title}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
