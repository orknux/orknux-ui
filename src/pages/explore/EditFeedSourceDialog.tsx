import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { minutesSaid, updateFeedSource } from '../../api/feeds';
import type { FeedLemmyListing, FeedMastodonListing, FeedPeertubeListing, FeedPixelfedListing, FeedSource, FeedUpdateEvery } from '../../api/feeds';
import dialog from '../../components/Dialog.module.css';
import { Select } from '../../components/Select';
import { t, tf } from '../../i18n';
import {
  FeedLemmyFields,
  FeedMastodonFields,
  FeedPeertubeFields,
  FeedPixelfedFields,
  lemmyReady,
  lemmySent,
  mastodonReady,
  mastodonSent,
  NO_LEMMY,
  NO_MASTODON,
  NO_PEERTUBE,
  NO_PIEFED,
  NO_PIXELFED,
  peertubeReady,
  peertubeSent,
  pixelfedReady,
  pixelfedSent,
} from './FeedFediverseSource';
import { FeedSearchFields } from './FeedSearchSource';
import { FeedLookBox, useFeedLook } from './FeedPreview';

export interface EditFeedSourceDialogProps {
  /** The source being edited; null while the dialog is closed. */
  source: FeedSource | null;
  onClose: () => void;
  onSaved: (source: FeedSource) => Promise<void> | void;
}

/**
 * Edit a source: its name, and an RSS source's address.
 *
 * A changed address is read as it is typed, exactly as Add reads one - an
 * address without its scheme too - and read again by the server before it is
 * kept, so one that is no feed, or that another source already reads, is
 * refused here in words. The items the source holds stay, with what anybody
 * read of them; the new feed's entries join them. A workflow source has no
 * address, so its dialog asks only for the name.
 *
 * A Mastodon, Lemmy, Pixelfed or PeerTube source changes what it reads here, whole, and keeps what
 * it read before. A Reddit source an older server left is no longer read: its
 * dialog says so, and offers only its name.
 *
 * How often the server reads an RSS source again is chosen here too, beside
 * when it last did - the page's own auto-update, beside Refresh, is a different
 * thing: how often this browser shows what the server already has.
 */
export function EditFeedSourceDialog({ source, onClose, onSaved }: EditFeedSourceDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [every, setEvery] = useState<FeedUpdateEvery>('DEFAULT');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * What the Mastodon or Lemmy preview was refused with. Add is refused for
   * the same reason, in the same words, and saying it twice - under the server
   * and again at the foot of the form - read as two problems.
   */
  const [previewProblem, setPreviewProblem] = useState<string | null>(null);
  const open = source !== null;
  const rss = source?.kind === 'RSS';
  const searching = source?.kind === 'SEARCH';
  const onMastodon = source?.kind === 'MASTODON';
  const onLemmy = source?.kind === 'LEMMY';
  const onPixelfed = source?.kind === 'PIXELFED';
  const onPeertube = source?.kind === 'PEERTUBE';
  const onPiefed = source?.kind === 'PIEFED';
  const retired = source?.kind === 'REDDIT';
  const [mastodon, setMastodon] = useState<FeedMastodonListing>(NO_MASTODON);
  const [lemmy, setLemmy] = useState<FeedLemmyListing>(NO_LEMMY);
  const [pixelfed, setPixelfed] = useState<FeedPixelfedListing>(NO_PIXELFED);
  const [peertube, setPeertube] = useState<FeedPeertubeListing>(NO_PEERTUBE);
  const [piefed, setPiefed] = useState<FeedLemmyListing>(NO_PIEFED);
  /** What the clock reads, and so what has an interval: an address, a query, a server. */
  const clocked = rss || searching || onMastodon || onLemmy || onPixelfed || onPeertube || onPiefed;
  const [query, setQuery] = useState('');
  const [news, setNews] = useState(false);
  const moved = rss && url.trim() !== '' && url.trim() !== (source?.url ?? '');
  const look = useFeedLook(source?.workspaceId ?? '', url, open && moved);

  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    if (open && !element.open) {
      setName(source.name);
      setUrl(source.url ?? '');
      setEvery(source.updateEvery);
      setQuery(source.query ?? '');
      setNews(source.news);
      setMastodon(source.mastodon ?? NO_MASTODON);
      setLemmy(source.lemmy ?? NO_LEMMY);
      setPixelfed(source.pixelfed ?? NO_PIXELFED);
      setPeertube(source.peertube ?? NO_PEERTUBE);
      setPiefed(source.piefed ?? NO_PIEFED);
      setError(null);
      setPreviewProblem(null);
      setBusy(false);
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open, source]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (source === null || busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await updateFeedSource(source.id, {
        name: name.trim() !== '' && name.trim() !== source.name ? name.trim() : null,
        url: moved ? (look.preview?.url ?? url.trim()) : null,
        updateEvery: clocked && every !== source.updateEvery ? every : null,
        query: searching && query.trim() !== '' && query.trim() !== source.query ? query.trim() : null,
        news: searching && news !== source.news ? news : null,
        mastodon: onMastodon ? mastodonSent(mastodon) : null,
        lemmy: onLemmy ? lemmySent(lemmy) : null,
        pixelfed: onPixelfed ? pixelfedSent(pixelfed) : null,
        peertube: onPeertube ? peertubeSent(peertube) : null,
        piefed: onPiefed ? lemmySent(piefed) : null,
      });
      await onSaved(saved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That did not work.'));
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className={dialog.dialog} onCancel={onClose} onClose={onClose} data-testid="feed-edit-dialog">
      <form className={dialog.body} onSubmit={submit}>
        <header className={dialog.header}>
          <h2 className={dialog.title}>{t('Edit the source')}</h2>
        </header>

        <div className={dialog.field}>
          <label className={dialog.label} htmlFor="feed-edit-name">
            {t('Name')}
          </label>
          <div className={dialog.inputWrapper}>
            <input id="feed-edit-name" className={dialog.input} type="text" value={name} onChange={(event) => setName(event.target.value)} autoFocus data-testid="feed-edit-name" />
          </div>
        </div>

        {rss && (
          <div className={dialog.field}>
            <label className={dialog.label} htmlFor="feed-edit-url">
              {t('Address')}
            </label>
            <div className={dialog.inputWrapper}>
              {/* Text, not url, for the reason Add's box is: a url input refuses an address without its scheme. */}
              <input
                id="feed-edit-url"
                className={dialog.input}
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                data-testid="feed-edit-url"
              />
            </div>
            {moved ? (
              <FeedLookBox look={look} asked={url} />
            ) : (
              <p className={dialog.fieldHint}>{t('A new address is read before it is kept; the items the source holds stay.')}</p>
            )}
          </div>
        )}

        {searching && source !== null && (
          <FeedSearchFields workspaceId={source.workspaceId} query={query} news={news} onQuery={setQuery} onNews={setNews} />
        )}

        {onMastodon && source !== null && <FeedMastodonFields workspaceId={source.workspaceId} listing={mastodon} onListing={setMastodon} onProblem={setPreviewProblem} />}

        {onLemmy && source !== null && <FeedLemmyFields workspaceId={source.workspaceId} listing={lemmy} onListing={setLemmy} onProblem={setPreviewProblem} />}

        {onPiefed && source !== null && <FeedLemmyFields kind="PIEFED" workspaceId={source.workspaceId} listing={piefed} onListing={setPiefed} onProblem={setPreviewProblem} />}

        {onPixelfed && source !== null && <FeedPixelfedFields workspaceId={source.workspaceId} listing={pixelfed} onListing={setPixelfed} onProblem={setPreviewProblem} />}

        {onPeertube && source !== null && <FeedPeertubeFields workspaceId={source.workspaceId} listing={peertube} onListing={setPeertube} onProblem={setPreviewProblem} />}

        {retired && (
          <p className={dialog.fieldHint} data-testid="feed-edit-retired">
            {t('Reddit is no longer read: it closed its pages and feeds to readers who do not sign in. The items this source read stay; remove it when they are no longer wanted.')}
          </p>
        )}

        {clocked && source !== null && (
          <div className={dialog.field}>
            <label className={dialog.label} htmlFor="feed-edit-every">
              {t('Server reads the feed')}
            </label>
            <Select id="feed-edit-every" value={every} onChange={(value) => setEvery(value as FeedUpdateEvery)} className={dialog.select} data-testid="feed-edit-every">
              <option value="DEFAULT">{tf('Default - every {interval}', { interval: minutesSaid(source.defaultUpdateMinutes) })}</option>
              <option value="MINUTES_15">{t('Every 15 minutes')}</option>
              <option value="MINUTES_30">{t('Every 30 minutes')}</option>
              <option value="HOUR">{t('Every hour')}</option>
              <option value="HOURS_6">{t('Every 6 hours')}</option>
              <option value="DAY">{t('Daily')}</option>
              <option value="OFF">{t('Off - only on Refresh')}</option>
            </Select>
            <p className={dialog.fieldHint} data-testid="feed-edit-updated">
              {updatedSaid(source.lastFetchedAt)}
            </p>
          </div>
        )}

        {error !== null && error !== previewProblem && (
          <p className={dialog.error} role="alert" data-testid="feed-edit-error">
            {error}
          </p>
        )}

        <div className={dialog.actions}>
          <button type="button" className={dialog.ghost} onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </button>
          <button type="submit" className={dialog.filled} disabled={busy || name.trim() === '' || (rss && url.trim() === '') || (searching && query.trim() === '') || (onMastodon && !mastodonReady(mastodon)) || (onLemmy && !lemmyReady(lemmy)) || (onPixelfed && !pixelfedReady(pixelfed)) || (onPeertube && !peertubeReady(peertube)) || (onPiefed && !lemmyReady(piefed))} data-testid="feed-edit-save">
            {busy ? t('Saving…') : t('Save')}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** When the server last read a source, as the Edit dialog and the source's tooltip say it: "Updated 5 min ago". */
export function updatedSaid(at: string | null, now: number = Date.now()): string {
  if (at === null) return t('Not read yet');
  const minutes = Math.max(0, Math.floor((now - new Date(at).getTime()) / 60_000));
  if (minutes < 1) return t('Updated just now');
  if (minutes < 60) return tf('Updated {count} min ago', { count: minutes });
  if (minutes < 1440) return tf('Updated {count} h ago', { count: Math.floor(minutes / 60) });
  return tf('Updated {count} d ago', { count: Math.floor(minutes / 1440) });
}
