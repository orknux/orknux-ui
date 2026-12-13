import { useEffect, useState } from 'react';

import { ApiError } from '../../api/client';
import { previewFeedLemmy, previewFeedMastodon, previewFeedPeertube, previewFeedPiefed, previewFeedPixelfed } from '../../api/feeds';
import type { FeedLemmyListing, FeedLemmyReads, FeedLemmySort, FeedMastodonListing, FeedMastodonTimeline, FeedPeertubeListing, FeedPeertubeListingKind, FeedPixelfedListing, FeedSearchResult } from '../../api/feeds';
import dialog from '../../components/Dialog.module.css';
import { Select } from '../../components/Select';
import { t } from '../../i18n';
import styles from './FeedsPage.module.css';
import { FeedSuggestField } from './FeedSuggestField';

/** How long typing waits before the server is asked, so a hashtag typed is one request and not one per letter. */
const ASK_PAUSE_MS = 900;

/**
 * What a Mastodon source starts as in the dialog: the flagship server filled
 * in - not only suggested by a placeholder - so its hashtags are offered at
 * once, and a hashtag. Each kind keeps its own listing, so a server somebody
 * typed stays while they look at another kind and come back.
 */
export const NO_MASTODON: FeedMastodonListing = { instance: 'mastodon.social', timeline: 'TAG', target: '' };

/** What a Lemmy source starts as in the dialog: the biggest server filled in, as Mastodon's is, and the hot posts. */
export const NO_LEMMY: FeedLemmyListing = { instance: 'lemmy.world', community: '', sort: 'HOT', reads: 'COMMUNITY', sensitive: false };

/** What a PieFed source starts as in the dialog: the flagship server suggested, the hot posts. */
export const NO_PIEFED: FeedLemmyListing = { instance: 'piefed.social', community: '', sort: 'HOT', reads: 'COMMUNITY', sensitive: false };

/** Whether a Lemmy or PieFed listing takes a name: a community's, a feed's or a topic's. A whole listing of the server takes none. */
function lemmyNamed(listing: FeedLemmyListing): boolean {
  return listing.reads === 'COMMUNITY' || listing.reads === 'FEED' || listing.reads === 'TOPIC';
}

/**
 * Whether a hashtag, account, community or channel says anything yet: `#`,
 * `@` or `!` alone is the start of one being typed, and a preview of it would
 * only say it is not one - a red sentence under a field somebody is still
 * typing in. Add still sends it, and is refused there in words.
 */
function saysSomething(target: string | null | undefined): boolean {
  return (target ?? '').trim().replace(/^[#@!]+/, '').trim() !== '';
}

/** What a Pixelfed source starts as in the dialog: the flagship server suggested, a hashtag. */
export const NO_PIXELFED: FeedPixelfedListing = { instance: 'pixelfed.social', timeline: 'TAG', target: '' };

/** What a PeerTube source starts as in the dialog: Framasoft's server suggested, its own videos. */
export const NO_PEERTUBE: FeedPeertubeListing = { instance: 'framatube.org', listing: 'LOCAL', target: '' };

/** Whether a PeerTube listing takes a channel, an account or a tag. */
function peertubeNeeds(listing: FeedPeertubeListing): boolean {
  return listing.listing === 'CHANNEL' || listing.listing === 'ACCOUNT' || listing.listing === 'TAG';
}

/** Whether a Pixelfed listing says enough to be read: a server, and its hashtag or account. */
export function pixelfedReady(listing: FeedPixelfedListing): boolean {
  return listing.instance.trim() !== '' && (listing.target?.trim() ?? '') !== '';
}

export function pixelfedSent(listing: FeedPixelfedListing): FeedPixelfedListing {
  return { instance: listing.instance.trim(), timeline: listing.timeline, target: listing.target?.trim() || null };
}

/** Whether a PeerTube listing says enough to be read: a server, and the channel, account or tag where it takes one. */
export function peertubeReady(listing: FeedPeertubeListing): boolean {
  return listing.instance.trim() !== '' && (!peertubeNeeds(listing) || (listing.target?.trim() ?? '') !== '');
}

export function peertubeSent(listing: FeedPeertubeListing): FeedPeertubeListing {
  return { instance: listing.instance.trim(), listing: listing.listing, target: peertubeNeeds(listing) ? listing.target?.trim() || null : null };
}

/** Whether a Mastodon listing says enough to be read: a server, and the hashtag or account its timeline needs. */
export function mastodonReady(listing: FeedMastodonListing): boolean {
  const needs = listing.timeline === 'TAG' || listing.timeline === 'ACCOUNT';
  return listing.instance.trim() !== '' && (!needs || (listing.target?.trim() ?? '') !== '');
}

/** Whether a Lemmy listing says enough to be read: a server, and the community, feed or topic where it takes one. */
export function lemmyReady(listing: FeedLemmyListing): boolean {
  return listing.instance.trim() !== '' && (!lemmyNamed(listing) || listing.community.trim() !== '');
}

/** The listing as it is sent: trimmed, and no target on a timeline that takes none. */
export function mastodonSent(listing: FeedMastodonListing): FeedMastodonListing {
  const needs = listing.timeline === 'TAG' || listing.timeline === 'ACCOUNT';
  return { instance: listing.instance.trim(), timeline: listing.timeline, target: needs ? listing.target?.trim() || null : null };
}

export function lemmySent(listing: FeedLemmyListing): FeedLemmyListing {
  // A source from before the choice answers neither; what it read was a community, and nothing marked.
  return {
    instance: listing.instance.trim(),
    community: lemmyNamed(listing) ? listing.community.trim() : '',
    sort: listing.sort,
    reads: listing.reads ?? 'COMMUNITY',
    sensitive: listing.sensitive ?? false,
  };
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
function Found({
  results,
  asking,
  problem,
  detail,
  testid,
  typing = false,
}: {
  results: FeedSearchResult[] | null;
  asking: boolean;
  problem: string | null;
  detail: string | null;
  testid: string;
  /** While a name is still being typed into its field, finding nothing is no news: it is said once the field is left. */
  typing?: boolean;
}) {
  return (
    <>
      {asking && <p className={dialog.fieldHint}>{t('Asking the server…')}</p>}
      {problem !== null && (
        <p className={dialog.error} role="alert" title={detail ?? undefined} data-testid={`${testid}-problem`}>
          {problem}
        </p>
      )}
      {results !== null && !(typing && results.length === 0) && (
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
  // Not asked while a name is being picked from the list: half typed, it only says it does not exist.
  const [picking, setPicking] = useState(false);
  const [typing, setTyping] = useState(false);
  const needsTarget = listing.timeline === 'TAG' || listing.timeline === 'ACCOUNT';
  const ready = mastodonReady(listing) && listing.instance.trim().length >= 4 && (!needsTarget || saysSomething(listing.target)) && !picking;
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
            onPicking={setPicking}
            onTyping={setTyping}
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
      <Found {...found} typing={needs && typing} testid="feed-mastodon" />
    </div>
  );
}

export interface FeedLemmyFieldsProps {
  workspaceId: string;
  listing: FeedLemmyListing;
  onListing: (next: FeedLemmyListing) => void;
  /** As on the Mastodon fields. */
  onProblem?: (problem: string | null) => void;
  /** PIEFED for a PieFed source, whose server is asked through its own, Lemmy-shaped API; Lemmy where left out. */
  kind?: 'LEMMY' | 'PIEFED';
}

/**
 * A Lemmy source's fields, and what they find now: the server it is read
 * from, what on it - a community (`technology`, or `technology@lemmy.ml` for
 * one another server holds, or its pasted address), everything posted on the
 * server, or everything it knows of - the order of its posts, and whether
 * posts the server marks NSFW are read too. Read through the server's public
 * API without an account.
 *
 * A PieFed source is the same form: PieFed is a link aggregator of its own
 * whose public API is Lemmy's, its communities written and federated the same
 * way. It also has a Popular listing, and feeds and topics that each gather
 * communities under a name, which only it is offered.
 */
export function FeedLemmyFields({ workspaceId, listing, onListing, onProblem, kind = 'LEMMY' }: FeedLemmyFieldsProps) {
  // Not asked while a name is being picked from the list: half typed, it only says it does not exist.
  const [picking, setPicking] = useState(false);
  const [typing, setTyping] = useState(false);
  const reads: FeedLemmyReads = listing.reads ?? 'COMMUNITY';
  const named = lemmyNamed({ ...listing, reads });
  const ready = lemmyReady({ ...listing, reads }) && listing.instance.trim().length >= 4 && (!named || (saysSomething(listing.community) && listing.community.trim().length >= 2)) && !picking;
  const sent = lemmySent(listing);
  const piefed = kind === 'PIEFED';
  const at = piefed ? 'feed-piefed' : 'feed-lemmy';
  const found = usePreview(
    workspaceId,
    sent,
    ready,
    `${sent.instance}|${sent.reads}|${sent.community}|${sent.sort}|${sent.sensitive}`,
    piefed ? previewFeedPiefed : previewFeedLemmy,
    onProblem,
  );
  const nameLabel = reads === 'FEED' ? t('Feed') : reads === 'TOPIC' ? t('Topic') : piefed ? t('PieFed community') : t('Lemmy community');
  return (
    <div className={dialog.field}>
      <div className={styles.fediverseGrid}>
        <div>
          <label className={dialog.label} htmlFor={`${at}-instance`}>
            {t('Server')}
          </label>
          <div className={dialog.inputWrapper}>
            <input
              id={`${at}-instance`}
              className={dialog.input}
              type="text"
              inputMode="url"
              value={listing.instance}
              onChange={(event) => onListing({ ...listing, instance: event.target.value })}
              placeholder={piefed ? 'piefed.social' : 'lemmy.world'}
              spellCheck={false}
              autoFocus={!piefed}
              data-testid={`${at}-instance`}
            />
          </div>
        </div>
        <div>
          <label className={dialog.label} htmlFor={`${at}-reads`}>
            {t('Reads')}
          </label>
          <Select
            id={`${at}-reads`}
            value={reads}
            onChange={(value) => onListing({ ...listing, reads: value as FeedLemmyReads, community: '' })}
            className={styles.discoverPicker}
            data-testid={`${at}-reads`}
          >
            <option value="COMMUNITY">{t('A community')}</option>
            {piefed && <option value="FEED">{t('A feed of communities')}</option>}
            {piefed && <option value="TOPIC">{t('A topic')}</option>}
            {piefed && <option value="POPULAR">{t('What is popular on the server')}</option>}
            <option value="LOCAL">{t('Everything posted on the server')}</option>
            <option value="ALL">{t('Everything the server knows of')}</option>
          </Select>
        </div>
      </div>
      {named && (
        <div className={dialog.field}>
          <label className={dialog.label} htmlFor={`${at}-community`}>
            {nameLabel}
          </label>
          {/* Keyed on what is read: a community's list is not a feed's, and must not linger as one. */}
          <FeedSuggestField
            key={reads}
            onPicking={setPicking}
            onTyping={setTyping}
            id={`${at}-community`}
            workspaceId={workspaceId}
            instance={listing.instance}
            what={reads === 'FEED' ? 'FEED' : reads === 'TOPIC' ? 'TOPIC' : 'COMMUNITY'}
            kind={piefed ? 'PIEFED' : null}
            sensitive={listing.sensitive ?? false}
            value={listing.community}
            onChange={(community) => onListing({ ...listing, community })}
            placeholder={reads === 'FEED' ? 'games' : reads === 'TOPIC' ? 'comics' : 'technology'}
            testid={`${at}-community`}
          />
        </div>
      )}
      <div className={styles.fediverseGrid}>
        <Select value={listing.sort} onChange={(value) => onListing({ ...listing, sort: value as FeedLemmySort })} className={styles.discoverPicker} aria-label={t('Sort')} data-testid={`${at}-sort`}>
          <option value="HOT">{t('Hot')}</option>
          <option value="ACTIVE">{t('Active')}</option>
          <option value="SCALED">{t('Scaled')}</option>
          <option value="NEW">{t('New')}</option>
          <option value="TOP_HOUR">{t('Top in the last hour')}</option>
          <option value="TOP_SIX_HOUR">{t('Top in the last six hours')}</option>
          <option value="TOP_TWELVE_HOUR">{t('Top in the last twelve hours')}</option>
          <option value="TOP_DAY">{t('Top today')}</option>
          <option value="TOP_WEEK">{t('Top this week')}</option>
          <option value="TOP_MONTH">{t('Top this month')}</option>
          <option value="TOP_YEAR">{t('Top this year')}</option>
          <option value="TOP_ALL">{t('Top of all time')}</option>
        </Select>
        <label className={styles.sensitiveToggle}>
          <input
            type="checkbox"
            checked={listing.sensitive ?? false}
            onChange={(event) => onListing({ ...listing, sensitive: event.target.checked })}
            data-testid={`${at}-sensitive`}
          />
          {t('Include posts marked sensitive')}
        </label>
      </div>
      {(listing.sensitive ?? false) && (
        <p className={dialog.fieldHint} data-testid={`${at}-sensitive-hint`}>
          {t('Posts the server marks NSFW are read too, and their pictures stay hidden until clicked.')}
        </p>
      )}
      <Found {...found} typing={named && typing} testid={at} />
    </div>
  );
}

export interface FeedPixelfedFieldsProps {
  workspaceId: string;
  listing: FeedPixelfedListing;
  onListing: (next: FeedPixelfedListing) => void;
  /** As on the Mastodon fields. */
  onProblem?: (problem: string | null) => void;
}

/**
 * A Pixelfed source's fields, and what they find now: the server, a hashtag
 * or an account, and which. Pixelfed's API is Mastodon's, but a server shows
 * its timelines - everything posted on it, or known to it - only to accounts
 * signed in to it, so they are not offered, and the form says why rather than
 * leaving somebody to look for them. A server that keeps its hashtags to its
 * members too says so under the form, suggesting an account instead.
 */
export function FeedPixelfedFields({ workspaceId, listing, onListing, onProblem }: FeedPixelfedFieldsProps) {
  // Not asked while a name is being picked from the list: half typed, it only says it does not exist.
  const [picking, setPicking] = useState(false);
  const [typing, setTyping] = useState(false);
  const ready = pixelfedReady(listing) && listing.instance.trim().length >= 4 && saysSomething(listing.target) && !picking;
  const sent = pixelfedSent(listing);
  const found = usePreview(workspaceId, sent, ready, `${sent.instance}|${sent.timeline}|${sent.target ?? ''}`, previewFeedPixelfed, onProblem);
  const tag = listing.timeline === 'TAG';
  return (
    <div className={dialog.field}>
      <div className={styles.fediverseGrid}>
        <div>
          <label className={dialog.label} htmlFor="feed-pixelfed-instance">
            {t('Server')}
          </label>
          <div className={dialog.inputWrapper}>
            <input
              id="feed-pixelfed-instance"
              className={dialog.input}
              type="text"
              inputMode="url"
              value={listing.instance}
              onChange={(event) => onListing({ ...listing, instance: event.target.value })}
              placeholder="pixelfed.social"
              spellCheck={false}
              data-testid="feed-pixelfed-instance"
            />
          </div>
        </div>
        <div>
          <label className={dialog.label} htmlFor="feed-pixelfed-timeline">
            {t('Reads')}
          </label>
          <Select
            id="feed-pixelfed-timeline"
            value={listing.timeline}
            onChange={(value) => onListing({ ...listing, timeline: value as FeedMastodonTimeline, target: '' })}
            className={styles.discoverPicker}
            data-testid="feed-pixelfed-timeline"
          >
            <option value="TAG">{t('A hashtag')}</option>
            <option value="ACCOUNT">{t('An account’s posts')}</option>
          </Select>
        </div>
      </div>
      <p className={dialog.fieldHint} data-testid="feed-pixelfed-signed-in">
        {t('A Pixelfed server shows its timelines only to accounts signed in to it, so a hashtag or an account’s photos are what can be read here.')}
      </p>
      <div className={dialog.field}>
        <label className={dialog.label} htmlFor="feed-pixelfed-target">
          {tag ? t('Hashtag') : t('Account')}
        </label>
        <FeedSuggestField
          onPicking={setPicking}
          onTyping={setTyping}
          key={listing.timeline}
          id="feed-pixelfed-target"
          workspaceId={workspaceId}
          instance={listing.instance}
          what={tag ? 'HASHTAG' : 'ACCOUNT'}
          kind="PIXELFED"
          value={listing.target ?? ''}
          onChange={(target) => onListing({ ...listing, target })}
          placeholder={tag ? '#photography' : '@dansup@pixelfed.social'}
          testid="feed-pixelfed-target"
        />
        <p className={dialog.fieldHint} data-testid="feed-pixelfed-suggests">
          {tag
            ? t('Pixelfed searches only for its members, so hashtags are suggested from the server’s own hashtag pages and trending posts, and from a larger server’s search where it says where.')
            : t('Pixelfed suggests an account once its whole name is typed: it searches only for its members.')}
        </p>
      </div>
      <Found {...found} typing={typing} testid="feed-pixelfed" />
    </div>
  );
}

export interface FeedPeertubeFieldsProps {
  workspaceId: string;
  listing: FeedPeertubeListing;
  onListing: (next: FeedPeertubeListing) => void;
  /** As on the Mastodon fields. */
  onProblem?: (problem: string | null) => void;
}

/**
 * A PeerTube source's fields, and what they find now: the server, what on it
 * - a channel's videos, an account's, a tag's, or the server's own or
 * trending ones - and the channel (`name@server`), account or tag where that
 * needs one. Read through the server's public API without an account.
 */
export function FeedPeertubeFields({ workspaceId, listing, onListing, onProblem }: FeedPeertubeFieldsProps) {
  // Not asked while a name is being picked from the list: half typed, it only says it does not exist.
  const [picking, setPicking] = useState(false);
  const [typing, setTyping] = useState(false);
  const ready = peertubeReady(listing) && listing.instance.trim().length >= 4 && (!peertubeNeeds(listing) || saysSomething(listing.target)) && !picking;
  const sent = peertubeSent(listing);
  const found = usePreview(workspaceId, sent, ready, `${sent.instance}|${sent.listing}|${sent.target ?? ''}`, previewFeedPeertube, onProblem);
  const needs = peertubeNeeds(listing);
  return (
    <div className={dialog.field}>
      <div className={styles.fediverseGrid}>
        <div>
          <label className={dialog.label} htmlFor="feed-peertube-instance">
            {t('Server')}
          </label>
          <div className={dialog.inputWrapper}>
            <input
              id="feed-peertube-instance"
              className={dialog.input}
              type="text"
              inputMode="url"
              value={listing.instance}
              onChange={(event) => onListing({ ...listing, instance: event.target.value })}
              placeholder="framatube.org"
              spellCheck={false}
              data-testid="feed-peertube-instance"
            />
          </div>
        </div>
        <div>
          <label className={dialog.label} htmlFor="feed-peertube-listing">
            {t('Reads')}
          </label>
          <Select
            id="feed-peertube-listing"
            value={listing.listing}
            onChange={(value) => onListing({ ...listing, listing: value as FeedPeertubeListingKind, target: '' })}
            className={styles.discoverPicker}
            data-testid="feed-peertube-listing"
          >
            <option value="LOCAL">{t('The server’s own videos')}</option>
            <option value="TRENDING">{t('Trending videos')}</option>
            <option value="CHANNEL">{t('A channel')}</option>
            <option value="ACCOUNT">{t('An account’s videos')}</option>
            <option value="TAG">{t('A tag')}</option>
          </Select>
        </div>
      </div>
      {needs && (
        <div className={dialog.field}>
          <label className={dialog.label} htmlFor="feed-peertube-target">
            {listing.listing === 'CHANNEL' ? t('Channel') : listing.listing === 'ACCOUNT' ? t('Account') : t('Tag')}
          </label>
          <FeedSuggestField
            onPicking={setPicking}
            onTyping={setTyping}
            key={listing.listing}
            id="feed-peertube-target"
            workspaceId={workspaceId}
            instance={listing.instance}
            what={listing.listing === 'CHANNEL' ? 'CHANNEL' : listing.listing === 'ACCOUNT' ? 'ACCOUNT' : 'HASHTAG'}
            kind="PEERTUBE"
            value={listing.target ?? ''}
            onChange={(target) => onListing({ ...listing, target })}
            placeholder={listing.listing === 'CHANNEL' ? 'name@framatube.org' : listing.listing === 'ACCOUNT' ? '@framasoft@framatube.org' : '#linux'}
            testid="feed-peertube-target"
          />
        </div>
      )}
      <Found {...found} typing={needs && typing} testid="feed-peertube" />
    </div>
  );
}
