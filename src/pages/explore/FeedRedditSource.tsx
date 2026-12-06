import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { previewFeedReddit } from '../../api/feeds';
import type { FeedRedditListing, FeedRedditSort, FeedRedditTime, FeedSearchResult } from '../../api/feeds';
import { fetchWorkspaceConnections } from '../../api/integrations';
import type { WorkspaceConnection } from '../../api/integrations';
import dialog from '../../components/Dialog.module.css';
import { Select } from '../../components/Select';
import { t } from '../../i18n';
import styles from './FeedsPage.module.css';

/** How long typing waits before Reddit is asked, so a subreddit typed is one request and not one per letter. */
const ASK_PAUSE_MS = 900;

/** What a Reddit source starts as in the dialog: nothing chosen, the hot posts, NSFW left out. */
export const NO_REDDIT: FeedRedditListing = { target: '', query: '', sort: 'HOT', time: 'WEEK', nsfw: false, connectionId: null };

export interface FeedRedditFieldsProps {
  workspaceId: string;
  listing: FeedRedditListing;
  onListing: (next: FeedRedditListing) => void;
  /** Told whether the workspace has a Reddit connection, so the dialog can refuse to save without one. */
  onConfigured?: (configured: boolean) => void;
}

/**
 * A Reddit source's fields, and what they find now: a subreddit or a user -
 * typed as r/name or u/name, or pasted as its reddit.com address - or a search,
 * of all of Reddit or within the subreddit; how the posts are sorted; and
 * whether NSFW posts are kept.
 *
 * Reddit is read with one of the workspace's Reddit connections - an app made
 * at reddit.com/prefs/apps, added under Integrations - chosen here, the first
 * preselected; a workspace without one is told so here with the way there and
 * how to make one, rather than at Add.
 */
export function FeedRedditFields({ workspaceId, listing, onListing, onConfigured }: FeedRedditFieldsProps) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  /** The workspace's Reddit connections, by name; null until read. */
  const [connections, setConnections] = useState<WorkspaceConnection[] | null>(null);
  const [results, setResults] = useState<FeedSearchResult[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let left = false;
    fetchWorkspaceConnections(workspaceId)
      .then((found) => {
        if (left) return;
        const reddits = found.filter((one) => one.type === 'REDDIT');
        setConnections(reddits);
        setConfigured(reddits.length > 0);
        onConfigured?.(reddits.length > 0);
      })
      .catch(() => {
        if (!left) setConfigured(null);
      });
    return () => {
      left = true;
    };
  }, [workspaceId, onConfigured]);

  /*
   * The first connection where none is chosen, or where the one chosen has
   * since been removed - which is what the server reads with too when it is
   * sent nothing, said here so the picker shows it.
   */
  const chosen = listing.connectionId ?? '';
  useEffect(() => {
    if (connections === null || connections.length === 0) return;
    if (!connections.some((one) => one.id === chosen)) onListing({ ...listing, connectionId: connections[0].id });
    // Only when the list arrives or the choice stops being on it; the listing is the parent's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connections, chosen]);

  const target = listing.target?.trim() ?? '';
  const query = listing.query?.trim() ?? '';
  useEffect(() => {
    setResults(null);
    setProblem(null);
    if (configured !== true || chosen === '' || (target.length < 3 && query.length < 2)) return;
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
  }, [workspaceId, configured, chosen, target, query, listing.sort, listing.time, listing.nsfw]);

  if (configured === false) {
    return (
      <div className={styles.discoverUnavailable} data-testid="feed-reddit-unconfigured">
        <p className={dialog.error} role="alert">
          {t('This workspace has no Reddit connection yet.')}
        </p>
        <p className={dialog.fieldHint}>
          {t('Make a "script" app at reddit.com/prefs/apps, then add it under Integrations as a Reddit connection, with its client id and secret.')}{' '}
          <Link to={`/workspace/${workspaceId}/integrations`} data-testid="feed-reddit-integrations-link">
            {t('Open Integrations')}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className={dialog.field}>
      {connections !== null && connections.length > 0 && (
        <div className={dialog.field}>
          <label className={dialog.label} htmlFor="feed-reddit-connection">
            {t('Reddit connection')}
          </label>
          <Select
            id="feed-reddit-connection"
            value={chosen}
            onChange={(value) => onListing({ ...listing, connectionId: value })}
            className={styles.discoverPicker}
            data-testid="feed-reddit-connection"
          >
            {connections.map((one) => (
              <option key={one.id} value={one.id}>
                {one.name}
              </option>
            ))}
          </Select>
        </div>
      )}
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
