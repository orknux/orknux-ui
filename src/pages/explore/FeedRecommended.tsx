import { useEffect, useState } from 'react';

import { addFeedSource, fetchFeedRecommendations, sameFeedAddress } from '../../api/feeds';
import type { FeedRecommendation, FeedSource } from '../../api/feeds';
import plusIcon from '../../assets/plus.svg';
import rssIcon from '../../assets/rss.svg';
import { t, tf } from '../../i18n';
import rail from '../workspace/WorkspaceMemoryPage.module.css';
import styles from './FeedsPage.module.css';

/** How many the rail shows; the rest are in Discover. */
const SHOWN = 5;

export interface FeedRecommendedProps {
  workspaceId: string;
  /** The workspace's sources: asked again when they change, and never suggested. */
  sources: FeedSource[];
  /** After one is added from here. */
  onAdded: (source: FeedSource) => Promise<void> | void;
  /** Opens Discover on the whole list. */
  onMore: () => void;
  /** The person's list it goes in; left out, their default list. */
  listId?: string | null;
}

/** "Because you read A and B", or "A, B and 2 more". */
export function becauseSaid(because: string[]): string {
  if (because.length === 0) return '';
  if (because.length === 1) return tf('Because you read {name}', { name: because[0] });
  if (because.length === 2) return tf('Because you read {first} and {second}', { first: because[0], second: because[1] });
  return tf('Because you read {first}, {second} and {count} more', { first: because[0], second: because[1], count: because.length - 2 });
}

/**
 * The website a feed belongs to, from its address alone: the directory keeps
 * only the feed's, and the feed's own XML is no page to look at before
 * deciding. Null for anything that is not http(s).
 */
export function siteOf(feedUrl: string): { href: string; host: string } | null {
  try {
    const address = new URL(feedUrl);
    if (address.protocol !== 'https:' && address.protocol !== 'http:') return null;
    return { href: `${address.origin}/`, host: address.hostname.replace(/^www\./, '') };
  } catch {
    return null;
  }
}

/**
 * Feeds to follow next, under the sources: the directory's other feeds of the
 * topics and countries the workspace's own are filed under, each saying which
 * of them led there, and added in one click.
 *
 * Nothing is drawn where there is nothing to suggest - no RSS source yet, no
 * directory to be had - because an empty heading is a question the reader
 * cannot do anything about.
 */
export function FeedRecommended({ workspaceId, sources, onAdded, onMore, listId = null }: FeedRecommendedProps) {
  const [found, setFound] = useState<FeedRecommendation[]>([]);
  const [adding, setAdding] = useState<string | null>(null);
  const [refused, setRefused] = useState<Record<string, string>>({});
  /** Asked again only when the set of followed addresses changes, not on every unread count. */
  const followed = sources
    .flatMap((source) => (source.url === null ? [] : [sameFeedAddress(source.url)]))
    .sort()
    .join(' ');

  useEffect(() => {
    let left = false;
    fetchFeedRecommendations(workspaceId)
      .then((answered) => {
        if (!left) setFound(answered);
      })
      .catch(() => {
        if (!left) setFound([]);
      });
    return () => {
      left = true;
    };
  }, [workspaceId, followed]);

  const held = new Set(followed.split(' '));
  const shown = found.filter((one) => !held.has(sameFeedAddress(one.url))).slice(0, SHOWN);
  if (shown.length === 0) return null;

  async function add(one: FeedRecommendation) {
    setAdding(one.url);
    setRefused(({ [one.url]: _, ...rest }) => rest);
    try {
      await onAdded(await addFeedSource({ workspaceId, kind: 'RSS', url: one.url, name: null, listId }));
    } catch (cause) {
      setRefused((was) => ({ ...was, [one.url]: cause instanceof Error ? cause.message : t('That did not work.') }));
    } finally {
      setAdding(null);
    }
  }

  return (
    <section className={styles.recommended} aria-label={t('Recommended feeds')} data-testid="feed-recommended">
      <p className={rail.catalogsTitle}>{t('RECOMMENDED')}</p>
      {/* The rows scroll in a box of their own, so More in Discover and the dialog's Add stay in view. */}
      <div className={styles.recommendedList} data-testid="feed-recommended-list">
      {shown.map((one) => {
        const site = siteOf(one.url);
        return (
        <div key={one.url} className={styles.recommendedRow} data-testid="feed-recommended-row" data-url={one.url}>
          <img src={rssIcon} alt="" width={14} height={14} />
          <span
            className={styles.recommendedText}
            title={[one.title, one.category, one.description, one.url].filter((part) => part !== null && part !== '').join('\n')}
          >
            <span className={styles.recommendedTitle}>
              {site === null ? (
                one.title
              ) : (
                <a
                  className={styles.recommendedLink}
                  href={site.href}
                  target="_blank"
                  rel="noreferrer"
                  title={tf('Open {site}', { site: site.host })}
                  data-testid="feed-recommended-link"
                >
                  {one.title}
                </a>
              )}
              {site !== null && <span className={styles.recommendedSite}> · {site.host}</span>}
            </span>
            <span className={styles.recommendedWhy} data-testid="feed-recommended-why">
              {becauseSaid(one.because)}
            </span>
            {refused[one.url] !== undefined && (
              <span className={styles.discoverRefused} role="alert" data-testid="feed-recommended-refused">
                {refused[one.url]}
              </span>
            )}
          </span>
          <button
            type="button"
            className={rail.newCatalog}
            onClick={() => void add(one)}
            disabled={adding !== null}
            aria-label={tf('Add {name}', { name: one.title })}
            title={tf('Add {name}', { name: one.title })}
            data-testid="feed-recommended-add"
          >
            <img src={plusIcon} alt="" width={10} height={10} />
          </button>
        </div>
        );
      })}
      </div>
      <button type="button" className={styles.linkButton} onClick={onMore} data-testid="feed-recommended-more">
        {t('More in Discover')}
      </button>
    </section>
  );
}
