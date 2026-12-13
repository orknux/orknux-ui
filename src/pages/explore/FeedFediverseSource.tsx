import { useEffect, useState } from 'react';

import { ApiError } from '../../api/client';
import { previewFeedLemmy, previewFeedMastodon } from '../../api/feeds';
import type { FeedLemmyListing, FeedLemmySort, FeedMastodonListing, FeedMastodonTimeline, FeedSearchResult } from '../../api/feeds';
import dialog from '../../components/Dialog.module.css';
import { Select } from '../../components/Select';
import { t } from '../../i18n';
import styles from './FeedsPage.module.css';
import { FeedSuggestField } from './FeedSuggestField';

/** How long typing waits before the server is asked, so a hashtag typed is one request and not one per letter. */
const ASK_PAUSE_MS = 900;

/** What a Mastodon source starts as in the dialog: nothing chosen, a hashtag. */
export const NO_MASTODON: FeedMastodonListing = { instance: '', timeline: 'TAG', target: '' };

/** What a Lemmy source starts as in the dialog: nothing chosen, the hot posts. */
export const NO_LEMMY: FeedLemmyListing = { instance: '', community: '', sort: 'HOT' };

/** Whether a Mastodon listing says enough to be read: a server, and the hashtag or account its timeline needs. */
export function mastodonReady(listing: FeedMastodonListing): boolean {
  const needs = listing.timeline === 'TAG' || listing.timeline === 'ACCOUNT';
  return listing.instance.trim() !== '' && (!needs || (listing.target?.trim() ?? '') !== '');
}

/** Whether a Lemmy listing says enough to be read: a server and a community. */
export function lemmyReady(listing: FeedLemmyListing): boolean {
  return listing.instance.trim() !== '' && listing.community.trim() !== '';
}

/** The listing as it is sent: trimmed, and no target on a timeline that takes none. */
export function mastodonSent(listing: FeedMastodonListing): FeedMastodonListing {
  const needs = listing.timeline === 'TAG' || listing.timeline === 'ACCOUNT';
  return { instance: listing.instance.trim(), timeline: listing.timeline, target: needs ? listing.target?.trim() || null : null };
}

export function lemmySent(listing: FeedLemmyListing): FeedLemmyListing {
  return { instance: listing.instance.trim(), community: listing.community.trim(), sort: listing.sort };
}

/**
 * What a listing finds now, asked a pause after the last change - the rows the
 * source would start with, so somebody knows what they are adding before they
 * add it - or the server's refusal, in words.
 */
function usePreview<T>(
  workspaceId: string,
  listing: T,
  ready: boolean,
  key: string,
  ask: (workspaceId: string, listing: T) => Promise<FeedSearchResult[]>,
  onProblem: ((problem: string | null) => void) | undefined,
) {
  const [results, setResults] = useState<FeedSearchResult[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The server's own words behind a refusal said plainly, where it sent them: a tooltip, not the sentence. */
  const [detail, setDetail] = useState<string | null>(null);
  // Told to the dialog, which says nothing of its own when Add is refused for the same reason.
  useEffect(() => {
    onProblem?.(problem);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem]);
  useEffect(() => {
    setResults(null);
    setProblem(null);
    setDetail(null);
    // Whatever was being asked about is no longer the question.
    setAsking(false);
    if (!ready) return;
    let left = false;
    const timer = window.setTimeout(() => {
      setAsking(true);
      ask(workspaceId, listing)
        .then((found) => {
          if (!left) setResults(found);
        })
        .catch((cause) => {
          if (left) return;
          setProblem(cause instanceof Error ? cause.message : t('That did not work.'));
          const said = cause instanceof ApiError ? cause.arguments_?.detail : undefined;
          setDetail(typeof said === 'string' ? said : null);
        })
        .finally(() => {
          if (!left) setAsking(false);
        });
    }, ASK_PAUSE_MS);
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
    // The key is the listing's parts; the object itself is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, ready, key]);
  return { results, asking, problem, detail };
}

/** The preview's rows, or why there are none. */
function Found({ results, asking, problem, detail, testid }: { results: FeedSearchResult[] | null; asking: boolean; problem: string | null; detail: string | null; testid: string }) {
  return (
    <>
      {asking && <p className={dialog.fieldHint}>{t('Asking the server…')}</p>}
      {problem !== null && (
        <p className={dialog.error} role="alert" title={detail ?? undefined} data-testid={`${testid}-problem`}>
          {problem}
        </p>
      )}
      {results !== null && (
        <div className={styles.preview} data-testid={`${testid}-preview`}>
          {results.length === 0 ? (
            <p className={dialog.fieldHint}>{t('Nothing found for that yet.')}</p>
          ) : (
            <ul className={styles.previewItems}>
              {results.map((one, index) => (
                <li key={`${one.url}-${index}`} data-testid={`${testid}-result`}>
                  {one.title}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

export interface FeedMastodonFieldsProps {
  workspaceId: string;
  listing: FeedMastodonListing;
  onListing: (next: FeedMastodonListing) => void;
  /** What the preview was refused with, or null: a dialog shows a refused Add only where it says something else. */
  onProblem?: (problem: string | null) => void;
}

/**
 * A Mastodon source's fields, and what they find now: the server, what on it -
 * a hashtag, an account's posts, or everything posted on the server or known
 * to it - and the hashtag (`#rust`) or account (`@name@server`, or its
 * profile's address) where that needs one. Read through the server's public
 * API without an account, so there is nothing to set up first; a server that
 * keeps a timeline to its own members says so here.
 */
export function FeedMastodonFields({ workspaceId, listing, onListing, onProblem }: FeedMastodonFieldsProps) {
  const ready = mastodonReady(listing) && listing.instance.trim().length >= 4;
  const sent = mastodonSent(listing);
  const found = usePreview(workspaceId, sent, ready, `${sent.instance}|${sent.timeline}|${sent.target ?? ''}`, previewFeedMastodon, onProblem);
  const needs = listing.timeline === 'TAG' || listing.timeline === 'ACCOUNT';
  return (
    <div className={dialog.field}>
      <div className={styles.fediverseGrid}>
        <div>
          <label className={dialog.label} htmlFor="feed-mastodon-instance">
            {t('Server')}
          </label>
          <div className={dialog.inputWrapper}>
            <input
              id="feed-mastodon-instance"
              className={dialog.input}
              type="text"
              inputMode="url"
              value={listing.instance}
              onChange={(event) => onListing({ ...listing, instance: event.target.value })}
              placeholder="mastodon.social"
              spellCheck={false}
              autoFocus
              data-testid="feed-mastodon-instance"
            />
          </div>
        </div>
        <div>
          <label className={dialog.label} htmlFor="feed-mastodon-timeline">
            {t('Reads')}
          </label>
          <Select
            id="feed-mastodon-timeline"
            value={listing.timeline}
            onChange={(value) => onListing({ ...listing, timeline: value as FeedMastodonTimeline })}
            className={styles.discoverPicker}
            data-testid="feed-mastodon-timeline"
          >
            <option value="TAG">{t('A hashtag')}</option>
            <option value="ACCOUNT">{t('An account’s posts')}</option>
            <option value="LOCAL">{t('Everything posted on the server')}</option>
            <option value="PUBLIC">{t('Everything the server knows of')}</option>
          </Select>
        </div>
      </div>
      {needs && (
        <div className={dialog.field}>
          <label className={dialog.label} htmlFor="feed-mastodon-target">
            {listing.timeline === 'TAG' ? t('Hashtag') : t('Account')}
          </label>
          {/* Keyed on the timeline: a hashtag's list is not an account's, and must not linger as one. */}
          <FeedSuggestField
            key={listing.timeline}
            id="feed-mastodon-target"
            workspaceId={workspaceId}
            instance={listing.instance}
            what={listing.timeline === 'TAG' ? 'HASHTAG' : 'ACCOUNT'}
            value={listing.target ?? ''}
            onChange={(target) => onListing({ ...listing, target })}
            placeholder={listing.timeline === 'TAG' ? '#rust' : '@Gargron@mastodon.social'}
            testid="feed-mastodon-target"
          />
        </div>
      )}
      <Found {...found} testid="feed-mastodon" />
    </div>
  );
}

export interface FeedLemmyFieldsProps {
  workspaceId: string;
  listing: FeedLemmyListing;
  onListing: (next: FeedLemmyListing) => void;
  /** As on the Mastodon fields. */
  onProblem?: (problem: string | null) => void;
}

/**
 * A Lemmy source's fields, and what they find now: the server it is read
 * from, the community - `technology`, or `technology@lemmy.ml` for one
 * another server holds, or its pasted address - and the order of its posts.
 * Read through the server's public API without an account.
 */
export function FeedLemmyFields({ workspaceId, listing, onListing, onProblem }: FeedLemmyFieldsProps) {
  const ready = lemmyReady(listing) && listing.instance.trim().length >= 4 && listing.community.trim().length >= 2;
  const sent = lemmySent(listing);
  const found = usePreview(workspaceId, sent, ready, `${sent.instance}|${sent.community}|${sent.sort}`, previewFeedLemmy, onProblem);
  return (
    <div className={dialog.field}>
      <div className={styles.fediverseGrid}>
        <div>
          <label className={dialog.label} htmlFor="feed-lemmy-instance">
            {t('Server')}
          </label>
          <div className={dialog.inputWrapper}>
            <input
              id="feed-lemmy-instance"
              className={dialog.input}
              type="text"
              inputMode="url"
              value={listing.instance}
              onChange={(event) => onListing({ ...listing, instance: event.target.value })}
              placeholder="lemmy.world"
              spellCheck={false}
              autoFocus
              data-testid="feed-lemmy-instance"
            />
          </div>
        </div>
        <div>
          <label className={dialog.label} htmlFor="feed-lemmy-community">
            {t('Lemmy community')}
          </label>
          <FeedSuggestField
            id="feed-lemmy-community"
            workspaceId={workspaceId}
            instance={listing.instance}
            what="COMMUNITY"
            value={listing.community}
            onChange={(community) => onListing({ ...listing, community })}
            placeholder="technology"
            testid="feed-lemmy-community"
          />
        </div>
      </div>
      <Select value={listing.sort} onChange={(value) => onListing({ ...listing, sort: value as FeedLemmySort })} className={styles.discoverPicker} aria-label={t('Sort')} data-testid="feed-lemmy-sort">
        <option value="HOT">{t('Hot')}</option>
        <option value="NEW">{t('New')}</option>
        <option value="TOP_DAY">{t('Top today')}</option>
      </Select>
      <Found {...found} testid="feed-lemmy" />
    </div>
  );
}
