import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { fetchFeedSearchConfigured, previewFeedSearch } from '../../api/feeds';
import type { FeedSearchResult } from '../../api/feeds';
import dialog from '../../components/Dialog.module.css';
import { t } from '../../i18n';
import styles from './FeedsPage.module.css';

/** How long typing a query waits before it is searched, so a typed query is one search and not one per letter. */
const SEARCH_PAUSE_MS = 900;

export interface FeedSearchFieldsProps {
  workspaceId: string;
  query: string;
  news: boolean;
  onQuery: (query: string) => void;
  onNews: (news: boolean) => void;
  /** Told whether the workspace can search at all, so the dialog can refuse to save. */
  onConfigured?: (configured: boolean) => void;
}

/**
 * A web search source's query, and what it finds now.
 *
 * The workspace's own web search runs it - the engine and key on its settings
 * page - so a workspace without one is told so here, with the way there,
 * rather than at Add. The results are searched as the query is typed, a
 * pause after the last letter, and drawn as the rows the source would start
 * with: what somebody is adding, before it is added.
 */
export function FeedSearchFields({ workspaceId, query, news, onQuery, onNews, onConfigured }: FeedSearchFieldsProps) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [results, setResults] = useState<FeedSearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let left = false;
    fetchFeedSearchConfigured(workspaceId)
      .then((found) => {
        if (left) return;
        setConfigured(found);
        onConfigured?.(found);
      })
      .catch(() => {
        if (!left) setConfigured(null);
      });
    return () => {
      left = true;
    };
  }, [workspaceId, onConfigured]);

  useEffect(() => {
    setResults(null);
    setProblem(null);
    const asked = query.trim();
    if (configured !== true || asked.length < 2) return;
    let left = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      previewFeedSearch(workspaceId, asked, news)
        .then((found) => {
          if (!left) setResults(found);
        })
        .catch((cause) => {
          if (!left) setProblem(cause instanceof Error ? cause.message : t('That did not work.'));
        })
        .finally(() => {
          if (!left) setSearching(false);
        });
    }, SEARCH_PAUSE_MS);
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
  }, [workspaceId, query, news, configured]);

  if (configured === false) {
    return (
      <div className={styles.discoverUnavailable} data-testid="feed-search-unconfigured">
        <p className={dialog.error} role="alert">
          {t('This workspace has no web search set up yet.')}
        </p>
        <p className={dialog.fieldHint}>
          {t('Choose an engine and its key in the workspace settings, under Search, and a web search source can be added.')}{' '}
          <Link to={`/workspace/${workspaceId}/settings#search`} data-testid="feed-search-settings-link">
            {t('Open Search settings')}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <>
      <div className={dialog.field}>
        <label className={dialog.label} htmlFor="feed-search-query">
          {t('Search for')}
        </label>
        <div className={dialog.inputWrapper}>
          <input
            id="feed-search-query"
            className={dialog.input}
            type="text"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder={t('e.g. AI research, the local council')}
            autoFocus
            data-testid="feed-search-query"
          />
        </div>
        <label className={dialog.checkboxField}>
          <input type="checkbox" checked={news} onChange={(event) => onNews(event.target.checked)} data-testid="feed-search-news" />
          {t('News only, from the past week')}
        </label>
        {searching && <p className={dialog.fieldHint}>{t('Searching…')}</p>}
        {problem !== null && (
          <p className={dialog.error} role="alert" data-testid="feed-search-problem">
            {problem}
          </p>
        )}
        {results !== null && (
          <div className={styles.preview} data-testid="feed-search-preview">
            {results.length === 0 ? (
              <p className={dialog.fieldHint}>{t('Nothing found for that yet.')}</p>
            ) : (
              <ul className={styles.previewItems}>
                {results.map((one) => (
                  <li key={one.url} data-testid="feed-search-result">
                    {one.title}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </>
  );
}
