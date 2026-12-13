import { useEffect, useMemo, useState } from 'react';

import { addFeedSource, fetchFeedCatalog, fetchFeedRecommendations, sameFeedAddress } from '../../api/feeds';
import type { FeedCatalog, FeedCatalogEntry, FeedRecommendation, FeedSource } from '../../api/feeds';
import searchIcon from '../../assets/search.svg';
import dialog from '../../components/Dialog.module.css';
import { Select } from '../../components/Select';
import { t, tf } from '../../i18n';
import rail from '../workspace/WorkspaceMemoryPage.module.css';
import { FeedLookBox, useFeedLook } from './FeedPreview';
import { becauseSaid } from './FeedRecommended';
import styles from './FeedsPage.module.css';

export interface FeedDiscoverProps {
  workspaceId: string;
  /** The workspace's sources, to mark the feeds it already reads. */
  sources: FeedSource[];
  /** After a feed is added from the list; the dialog stays open for the next. */
  onAdded: (source: FeedSource) => Promise<void> | void;
  /** Opens on the feeds recommended from the workspace's own, where there are any. */
  recommendedFirst?: boolean;
  /** The person's list it goes in; left out, their default list. */
  listId?: string | null;
}

interface Row extends FeedCatalogEntry {
  /** `group/category`, what the category picker filters on. */
  where: string;
  category: string;
  /** Which of the workspace's sources led to it, on a recommended row. */
  because?: string[];
}

/** The picker's value for the recommendations, which no group or category key can be. */
const RECOMMENDED = '@recommended';

/** Asked once per page load: the server keeps it for hours, and it does not change while a dialog is open. */
let held: Promise<FeedCatalog> | null = null;

/** The two groups the catalog has, said in the reader's language; another group shows its own name. */
function groupName(key: string, name: string): string {
  if (key === 'topics') return t('Topics');
  if (key === 'countries') return t('Countries');
  return name;
}

/**
 * Discover: the directory of known feeds, to browse by topic or country, search,
 * and add from in one click.
 *
 * A row is a feed; choosing it reads it below the list as a pasted address is
 * read, and Add keeps it through the same `addFeedSource` the address box uses -
 * so the feed is read on the server first and one that has gone away is refused
 * on its row, in words, rather than kept as a source that never fills. A feed the
 * workspace already reads says so instead of offering Add.
 */
export function FeedDiscover({ workspaceId, sources, onAdded, recommendedFirst = false, listId = null }: FeedDiscoverProps) {
  const [catalog, setCatalog] = useState<FeedCatalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [where, setWhere] = useState('');
  const [search, setSearch] = useState('');
  const [peek, setPeek] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [refused, setRefused] = useState<Record<string, string>>({});
  const look = useFeedLook(workspaceId, peek, peek !== '', 0);
  /** Bumped by Try again, to ask once more. */
  const [attempt, setAttempt] = useState(0);
  const [asking, setAsking] = useState(false);
  const [recommended, setRecommended] = useState<FeedRecommendation[]>([]);

  // Asked once per opening: what was added since is marked Added on its row rather than taken out.
  useEffect(() => {
    let left = false;
    fetchFeedRecommendations(workspaceId, 50)
      .then((found) => {
        if (left) return;
        setRecommended(found);
        if (recommendedFirst && found.length > 0) setWhere(RECOMMENDED);
      })
      .catch(() => undefined);
    return () => {
      left = true;
    };
  }, [workspaceId, recommendedFirst]);

  // Asked of the server, which asks orknux.ai and keeps only an answer: a failure is asked again here, never kept.
  useEffect(() => {
    let left = false;
    setLoadError(null);
    setAsking(true);
    held ??= fetchFeedCatalog(workspaceId);
    held
      .then((found) => {
        if (!left) setCatalog(found);
      })
      .catch((cause) => {
        held = null;
        if (!left) setLoadError(cause instanceof Error ? cause.message : t('That did not work.'));
      })
      .finally(() => {
        if (!left) setAsking(false);
      });
    return () => {
      left = true;
    };
  }, [workspaceId, attempt]);

  const rows = useMemo<Row[]>(
    () =>
      catalog?.groups.flatMap((group) =>
        group.categories.flatMap((category) => category.feeds.map((feed) => ({ ...feed, where: `${group.key}/${category.key}`, category: category.name }))),
      ) ?? [],
    [catalog],
  );

  const kept = useMemo(() => new Set([...sources.flatMap((source) => (source.url === null ? [] : [sameFeedAddress(source.url)])), ...added]), [sources, added]);

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter((word) => word !== '');
    const seen = new Set<string>();
    const from: Row[] =
      where === RECOMMENDED ? recommended.map((one) => ({ ...one, where: RECOMMENDED, because: one.because })) : rows;
    return from.filter((row) => {
      if (where !== '' && where !== RECOMMENDED && row.where !== where && !row.where.startsWith(`${where}/`)) return false;
      const text = `${row.title} ${row.description ?? ''} ${row.url}`.toLowerCase();
      if (!words.every((word) => text.includes(word))) return false;
      // A feed filed under two categories is one row when they are shown together.
      if (seen.has(row.url)) return false;
      seen.add(row.url);
      return true;
    });
  }, [rows, recommended, where, search]);

  async function add(row: Row) {
    setAdding(row.url);
    setRefused(({ [row.url]: _, ...rest }) => rest);
    try {
      const made = await addFeedSource({ workspaceId, kind: 'RSS', url: row.url, name: null, listId });
      setAdded((was) => new Set([...was, sameFeedAddress(row.url), ...(made.url === null ? [] : [sameFeedAddress(made.url)])]));
      await onAdded(made);
    } catch (cause) {
      setRefused((was) => ({ ...was, [row.url]: cause instanceof Error ? cause.message : t('That did not work.') }));
    } finally {
      setAdding(null);
    }
  }

  if (loadError !== null) {
    return (
      <div className={styles.discoverUnavailable} data-testid="feed-discover-unavailable">
        <p className={dialog.error} role="alert" data-testid="feed-discover-error">
          {loadError}
        </p>
        <p className={dialog.fieldHint}>{t('You can still add a feed by its address or import OPML.')}</p>
        <button type="button" className={dialog.ghost} onClick={() => setAttempt((was) => was + 1)} disabled={asking} data-testid="feed-discover-retry">
          {asking ? t('Asking…') : t('Try again')}
        </button>
      </div>
    );
  }
  if (catalog === null) return <p className={dialog.fieldHint}>{t('Loading…')}</p>;

  return (
    <div className={styles.discover} data-testid="feed-discover">
      <div className={styles.discoverFilters}>
        <Select value={where} onChange={setWhere} className={styles.discoverPicker} aria-label={t('Topic or country')} data-testid="feed-discover-category">
          {recommended.length > 0 && <option value={RECOMMENDED}>{t('Recommended for you')}</option>}
          <option value="">{t('Every topic and country')}</option>
          {catalog.groups.map((group) => (
            <optgroup key={group.key} label={groupName(group.key, group.name)}>
              <option value={group.key}>{t('All of them')}</option>
              {group.categories.map((category) => (
                <option key={category.key} value={`${group.key}/${category.key}`}>
                  {category.name}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        <div className={rail.railSearch}>
          <img src={searchIcon} alt="" width={14} height={14} />
          <input
            className={rail.searchInput}
            type="search"
            placeholder={t('Search feeds…')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label={t('Search feeds')}
            autoFocus
            data-testid="feed-discover-search"
          />
        </div>
      </div>

      <p className={styles.discoverCount} data-testid="feed-discover-count">
        {shown.length === 1 ? t('1 feed') : tf('{count} feeds', { count: shown.length })}
      </p>
      <ul className={styles.discoverList} data-testid="feed-discover-list">
        {shown.length === 0 && <li className={styles.discoverEmpty}>{t('No feed in the directory matches.')}</li>}
        {shown.map((row) => {
          const isKept = kept.has(sameFeedAddress(row.url));
          return (
            <li key={`${row.where} ${row.url}`} className={peek === row.url ? styles.discoverRowChosen : styles.discoverRow} data-testid="feed-discover-row" data-url={row.url}>
              <button type="button" className={styles.discoverPick} onClick={() => setPeek(row.url)} title={row.url} data-testid="feed-discover-pick">
                <span className={styles.discoverTitle}>{row.title}</span>
                <span className={styles.discoverMeta}>
                  <span className={styles.discoverHost}>{hostOf(row.url)}</span>
                  {where === '' || !where.includes('/') ? <span className={styles.discoverCategory}>{row.category}</span> : null}
                  {row.because !== undefined && (
                    <span className={styles.discoverCategory} data-testid="feed-discover-why">
                      {becauseSaid(row.because)}
                    </span>
                  )}
                  {row.description !== null && <span className={styles.discoverDescription}>{row.description}</span>}
                </span>
                {refused[row.url] !== undefined && (
                  <span className={styles.discoverRefused} role="alert" data-testid="feed-discover-refused">
                    {refused[row.url]}
                  </span>
                )}
              </button>
              {isKept ? (
                <span className={styles.discoverAdded} data-testid="feed-discover-added">
                  {t('Added')}
                </span>
              ) : (
                <button type="button" className={dialog.ghost} onClick={() => void add(row)} disabled={adding !== null} data-testid="feed-discover-add">
                  {adding === row.url ? t('Adding…') : t('Add')}
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {peek !== '' && <FeedLookBox look={look} asked={peek} />}
      <p className={styles.discoverAttribution} data-testid="feed-discover-attribution">
        {/* The licence is its own field, and the attribution need not repeat it. */}
        {catalog.attribution} ({catalog.license})
      </p>
    </div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}
