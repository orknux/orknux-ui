import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { addFeedSource, createFeedWorkflow, fetchFeedWorkflows, importFeedOpml } from '../../api/feeds';
import type { FeedLemmyListing, FeedMastodonListing, FeedPeertubeListing, FeedPixelfedListing, FeedSource, FeedWorkflow } from '../../api/feeds';
import rssIcon from '../../assets/rss.svg';
import globeIcon from '../../assets/globe.svg';
import atIcon from '../../assets/at-sign.svg';
import usersIcon from '../../assets/users.svg';
import cameraIcon from '../../assets/camera.svg';
import videoIcon from '../../assets/video.svg';
import pieIcon from '../../assets/chart-pie.svg';
import workflowIcon from '../../assets/workflow.svg';
import dialog from '../../components/Dialog.module.css';
import { Select } from '../../components/Select';
import { t, tf } from '../../i18n';
import { FeedDiscover } from './FeedDiscover';
import { FeedOpmlImport } from './FeedOpmlImport';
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
import { FeedRecommended } from './FeedRecommended';
import styles from './FeedsPage.module.css';

export interface AddFeedSourceDialogProps {
  open: boolean;
  /** Opens on Discover, showing the feeds recommended from the workspace's own. */
  recommended?: boolean;
  workspaceId: string;
  /** The workspace's sources, so Discover and an OPML file can say which feeds are already read. */
  sources: FeedSource[];
  onClose: () => void;
  /** A feed added from Discover, which leaves the dialog open for the next one. */
  onDiscovered: (source: FeedSource) => Promise<void> | void;
  /** The sources an OPML file added, none of them read yet. */
  onImported: (added: FeedSource[]) => Promise<void> | void;
  /** After a source is added; [edit] when the workflow it reads was just drawn and is to be opened in the editor. */
  onAdded: (source: FeedSource, edit: boolean) => Promise<void> | void;
  /** The person's list being read, which a source added now goes in; null, their default list. */
  listId?: string | null;
  /** The list it lands in - [listId]'s, or the default - named, and whether it is shared, which decides who sees the source. */
  into?: { name: string; shared: boolean } | null;
}

type Kind = 'RSS' | 'WORKFLOW' | 'SEARCH' | 'MASTODON' | 'LEMMY' | 'PIXELFED' | 'PEERTUBE' | 'PIEFED';

/** How an RSS source is found: its address typed, picked from the directory, or read from another reader's OPML file. */
type Way = 'ADDRESS' | 'DISCOVER' | 'OPML';

/**
 * Adds a source, of either kind.
 *
 * An RSS source is an address - the feed's, or a site's that names one - and
 * the dialog reads it as it is typed, showing the feed's title and first few
 * items, so somebody knows what they are adding before they add it. A workflow
 * source is one of the workspace's workflows, those whose graph marks an output
 * offered first; or a new one from the template, opened in the editor so its
 * prompt and agent can be set.
 *
 * A web search source is a query the workspace's own web search runs on the
 * source's schedule; the dialog shows what it finds now, or - where the
 * workspace has no search set up - says so, with the way to its settings.
 *
 * A Mastodon source is a hashtag, an account or a timeline on a server, and a
 * Lemmy source a community, a Pixelfed source a hashtag's or an account's
 * photos, and a PeerTube source a server's videos - a channel's, an account's,
 * a tag's, or its own or trending ones; all are read without an account, and
 * the dialog shows what they list now. Pixelfed and PeerTube start on a server
 * that answers, so a hashtag typed is all a first source needs.
 *
 * Beside the address, Discover offers a directory of known feeds and Import
 * reads another reader's OPML file; both are wider than an address needs, so
 * the dialog widens while one of them is chosen.
 */
export function AddFeedSourceDialog({ open, recommended = false, workspaceId, sources, onClose, onAdded, onDiscovered, onImported, listId = null, into = null }: AddFeedSourceDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<Kind>('RSS');
  const [way, setWay] = useState<Way>('ADDRESS');
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [opml, setOpml] = useState<{ text: string | null; urls: string[] }>({ text: null, urls: [] });
  const [workflows, setWorkflows] = useState<FeedWorkflow[] | null>(null);
  const [workflowId, setWorkflowId] = useState('');
  const [fromTemplate, setFromTemplate] = useState(false);
  const [topic, setTopic] = useState('');
  const [query, setQuery] = useState('');
  const [news, setNews] = useState(false);
  const [searchReady, setSearchReady] = useState(true);
  const [mastodon, setMastodon] = useState<FeedMastodonListing>(NO_MASTODON);
  const [lemmy, setLemmy] = useState<FeedLemmyListing>(NO_LEMMY);
  const [piefed, setPiefed] = useState<FeedLemmyListing>(NO_PIEFED);
  const [pixelfed, setPixelfed] = useState<FeedPixelfedListing>(NO_PIXELFED);
  const [peertube, setPeertube] = useState<FeedPeertubeListing>(NO_PEERTUBE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * What the Mastodon or Lemmy preview was refused with. Add is refused for
   * the same reason, in the same words, and saying it twice - under the server
   * and again at the foot of the form - read as two problems.
   */
  const [previewProblem, setPreviewProblem] = useState<string | null>(null);
  /** Whether Discover opens on the feeds recommended from the workspace's own. */
  const [onRecommended, setOnRecommended] = useState(recommended);

  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    if (open && !element.open) {
      setKind('RSS');
      setWay(recommended ? 'DISCOVER' : 'ADDRESS');
      setOnRecommended(recommended);
      setUrl('');
      setName('');
      setOpml({ text: null, urls: [] });
      setWorkflowId('');
      setWorkflows(null);
      setFromTemplate(false);
      setTopic('');
      setQuery('');
      setNews(false);
      setMastodon(NO_MASTODON);
      setLemmy(NO_LEMMY);
      setPiefed(NO_PIEFED);
      setPixelfed(NO_PIXELFED);
      setPeertube(NO_PEERTUBE);
      setError(null);
      setPreviewProblem(null);
      setBusy(false);
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open, recommended]);

  useEffect(() => {
    if (!open || kind !== 'WORKFLOW' || workflows !== null) return;
    fetchFeedWorkflows(workspaceId)
      .then((found) => {
        setWorkflows(found);
        // No workflow returns anything yet: the template is the suggestion.
        if (!found.some((one) => one.returnsOutput)) setFromTemplate(true);
      })
      .catch(() => setWorkflows([]));
  }, [open, kind, workspaceId, workflows]);

  // The feed, read as the address is typed.
  const look = useFeedLook(workspaceId, url, open && kind === 'RSS' && way === 'ADDRESS');
  const preview = look.preview;
  const onOpml = useCallback((text: string | null, urls: string[]) => setOpml({ text, urls }), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (kind === 'RSS' && way === 'OPML') {
        if (opml.text === null) return;
        const result = await importFeedOpml(workspaceId, opml.text, opml.urls);
        await onImported(result.added);
      } else if (kind === 'MASTODON') {
        const made = await addFeedSource({ workspaceId, kind, listId, name: name.trim() || null, mastodon: mastodonSent(mastodon) });
        await onAdded(made, false);
      } else if (kind === 'LEMMY') {
        const made = await addFeedSource({ workspaceId, kind, listId, name: name.trim() || null, lemmy: lemmySent(lemmy) });
        await onAdded(made, false);
      } else if (kind === 'PIEFED') {
        const made = await addFeedSource({ workspaceId, kind, listId, name: name.trim() || null, piefed: lemmySent(piefed) });
        await onAdded(made, false);
      } else if (kind === 'PIXELFED') {
        const made = await addFeedSource({ workspaceId, kind, listId, name: name.trim() || null, pixelfed: pixelfedSent(pixelfed) });
        await onAdded(made, false);
      } else if (kind === 'PEERTUBE') {
        const made = await addFeedSource({ workspaceId, kind, listId, name: name.trim() || null, peertube: peertubeSent(peertube) });
        await onAdded(made, false);
      } else if (kind === 'SEARCH') {
        const made = await addFeedSource({ workspaceId, kind, listId, query: query.trim(), news, name: name.trim() || null });
        await onAdded(made, false);
      } else if (kind === 'RSS') {
        const made = await addFeedSource({ workspaceId, kind, listId, url: preview?.url ?? url.trim(), name: name.trim() || null });
        await onAdded(made, false);
      } else if (fromTemplate) {
        const made = await createFeedWorkflow(workspaceId, name.trim() || t('News'), topic.trim() || null);
        await onAdded(made, true);
      } else {
        const made = await addFeedSource({ workspaceId, kind, listId, workflowId, name: name.trim() || null });
        await onAdded(made, false);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That did not work.'));
      setBusy(false);
    }
  }

  const ready =
    kind === 'MASTODON'
      ? mastodonReady(mastodon)
      : kind === 'LEMMY'
      ? lemmyReady(lemmy)
      : kind === 'PIEFED'
      ? lemmyReady(piefed)
      : kind === 'PIXELFED'
      ? pixelfedReady(pixelfed)
      : kind === 'PEERTUBE'
      ? peertubeReady(peertube)
      : kind === 'SEARCH'
      ? searchReady && query.trim() !== ''
      : kind === 'WORKFLOW'
        ? fromTemplate || workflowId !== ''
        : way === 'ADDRESS'
          ? url.trim() !== ''
          : way === 'OPML'
            ? opml.text !== null && opml.urls.length > 0
            : false;
  // Eight kinds side by side need the room, and so do Discover's list and an OPML file's.
  const wide = true;

  return (
    <dialog ref={ref} className={wide ? `${dialog.dialog} ${dialog.dialogWider} ${styles.addDialog}` : dialog.dialog} onCancel={onClose} onClose={onClose} data-testid="feed-add-dialog">
      <form className={dialog.body} onSubmit={submit}>
        <header className={dialog.header}>
          <h2 className={dialog.title}>{t('Add a source')}</h2>
        </header>

        <div className={styles.kinds} role="radiogroup" aria-label={t('Kind of source')}>
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'RSS'}
            className={kind === 'RSS' ? styles.kindChosen : styles.kind}
            onClick={() => setKind('RSS')}
            data-testid="feed-kind-rss"
          >
            <img src={rssIcon} alt="" width={16} height={16} />
            <span className={styles.kindName}>{t('RSS feed')}</span>
            <span className={styles.kindHint}>{t('An RSS or Atom address, or a site that names one.')}</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'WORKFLOW'}
            className={kind === 'WORKFLOW' ? styles.kindChosen : styles.kind}
            onClick={() => setKind('WORKFLOW')}
            data-testid="feed-kind-workflow"
          >
            <img src={workflowIcon} alt="" width={16} height={16} />
            <span className={styles.kindName}>{t('Workflow')}</span>
            <span className={styles.kindHint}>{t('A workflow whose output is a list of items.')}</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'SEARCH'}
            className={kind === 'SEARCH' ? styles.kindChosen : styles.kind}
            onClick={() => setKind('SEARCH')}
            data-testid="feed-kind-search"
          >
            <img src={globeIcon} alt="" width={16} height={16} />
            <span className={styles.kindName}>{t('Web search')}</span>
            <span className={styles.kindHint}>{t('A search run on a schedule; what it finds becomes items.')}</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'MASTODON'}
            className={kind === 'MASTODON' ? styles.kindChosen : styles.kind}
            onClick={() => setKind('MASTODON')}
            data-testid="feed-kind-mastodon"
          >
            <img src={atIcon} alt="" width={16} height={16} />
            <span className={styles.kindName}>Mastodon</span>
            <span className={styles.kindHint}>{t('A hashtag, an account’s posts, or a server’s timeline, read without an account.')}</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'LEMMY'}
            className={kind === 'LEMMY' ? styles.kindChosen : styles.kind}
            onClick={() => setKind('LEMMY')}
            data-testid="feed-kind-lemmy"
          >
            <img src={usersIcon} alt="" width={16} height={16} />
            <span className={styles.kindName}>Lemmy</span>
            <span className={styles.kindHint}>{t('A community’s posts, with their score and comments, read without an account.')}</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'PIXELFED'}
            className={kind === 'PIXELFED' ? styles.kindChosen : styles.kind}
            onClick={() => setKind('PIXELFED')}
            data-testid="feed-kind-pixelfed"
          >
            <img src={cameraIcon} alt="" width={16} height={16} />
            <span className={styles.kindName}>Pixelfed</span>
            <span className={styles.kindHint}>{t('A hashtag’s or an account’s photos, with their likes, read without an account.')}</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'PEERTUBE'}
            className={kind === 'PEERTUBE' ? styles.kindChosen : styles.kind}
            onClick={() => setKind('PEERTUBE')}
            data-testid="feed-kind-peertube"
          >
            <img src={videoIcon} alt="" width={16} height={16} />
            <span className={styles.kindName}>PeerTube</span>
            <span className={styles.kindHint}>{t('A channel’s, an account’s or a tag’s videos, or a server’s own, read without an account.')}</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'PIEFED'}
            className={kind === 'PIEFED' ? styles.kindChosen : styles.kind}
            onClick={() => setKind('PIEFED')}
            data-testid="feed-kind-piefed"
          >
            <img src={pieIcon} alt="" width={16} height={16} />
            <span className={styles.kindName}>PieFed</span>
            <span className={styles.kindHint}>{t('A PieFed community’s posts, with their score and comments, read without an account.')}</span>
          </button>
        </div>

        {kind === 'MASTODON' && <FeedMastodonFields workspaceId={workspaceId} listing={mastodon} onListing={setMastodon} onProblem={setPreviewProblem} />}

        {kind === 'LEMMY' && <FeedLemmyFields workspaceId={workspaceId} listing={lemmy} onListing={setLemmy} onProblem={setPreviewProblem} />}

        {kind === 'PIEFED' && <FeedLemmyFields kind="PIEFED" workspaceId={workspaceId} listing={piefed} onListing={setPiefed} onProblem={setPreviewProblem} />}

        {kind === 'PIXELFED' && <FeedPixelfedFields workspaceId={workspaceId} listing={pixelfed} onListing={setPixelfed} onProblem={setPreviewProblem} />}

        {kind === 'PEERTUBE' && <FeedPeertubeFields workspaceId={workspaceId} listing={peertube} onListing={setPeertube} onProblem={setPreviewProblem} />}

        {kind === 'SEARCH' && (
          <FeedSearchFields workspaceId={workspaceId} query={query} news={news} onQuery={setQuery} onNews={setNews} onConfigured={setSearchReady} />
        )}

        {kind === 'RSS' && (
          <div className={styles.ways} role="tablist" aria-label={t('How to find the feed')}>
            {(
              [
                ['ADDRESS', t('Address')],
                ['DISCOVER', t('Discover')],
                ['OPML', t('Import OPML')],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={way === value}
                className={way === value ? styles.wayChosen : styles.way}
                onClick={() => setWay(value)}
                data-testid={`feed-way-${value.toLowerCase()}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {kind === 'RSS' && way === 'ADDRESS' && (
          <div className={dialog.field}>
            <label className={dialog.label} htmlFor="feed-url">
              {t('Address')}
            </label>
            <div className={dialog.inputWrapper}>
              <input
                id="feed-url"
                className={dialog.input}
                /*
                 * Text, not url: a url input refuses an address without its
                 * scheme, and the browser then stops the form with nothing
                 * drawn in this dialog - Add looked as if it did nothing. The
                 * server reads a bare address as https first.
                 */
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://example.com/feed.xml"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                autoFocus
                data-testid="feed-url"
              />
            </div>
            <FeedLookBox look={look} asked={url} />
          </div>
        )}

        {kind === 'RSS' && way === 'DISCOVER' && <FeedDiscover workspaceId={workspaceId} sources={sources} onAdded={onDiscovered} recommendedFirst={onRecommended} listId={listId} />}

        {kind === 'RSS' && way === 'OPML' && <FeedOpmlImport workspaceId={workspaceId} onChange={onOpml} />}

        {kind === 'WORKFLOW' && (
          <>
            <div className={dialog.field}>
              <label className={dialog.checkboxField}>
                <input type="radio" name="feed-workflow-from" checked={!fromTemplate} onChange={() => setFromTemplate(false)} data-testid="feed-workflow-existing" />
                {t('A workflow of this workspace')}
              </label>
              {!fromTemplate && (
                <Select value={workflowId} onChange={setWorkflowId} className={dialog.select} aria-label={t('Workflow')}>
                  <option value="">{t('Choose a workflow')}</option>
                  {(workflows ?? []).map((one) => (
                    <option key={one.workflowId} value={one.workflowId} data-hint={one.returnsOutput ? undefined : t('Marks no node as its output yet')}>
                      {one.name}
                    </option>
                  ))}
                </Select>
              )}
              <label className={dialog.checkboxField}>
                <input type="radio" name="feed-workflow-from" checked={fromTemplate} onChange={() => setFromTemplate(true)} data-testid="feed-workflow-template" />
                {t('A new workflow from the template')}
              </label>
              {fromTemplate && (
                <p className={dialog.fieldHint}>
                  {t('A schedule every morning, an agent asked for the items as JSON, and its answer marked as the workflow\'s output. It opens in the editor to set the prompt and the agent; the schedule runs it once it is published.')}
                </p>
              )}
            </div>
            {fromTemplate && (
              <div className={dialog.field}>
                <label className={dialog.label} htmlFor="feed-topic">
                  {t('What it is about')}
                </label>
                <div className={dialog.inputWrapper}>
                  <input id="feed-topic" className={dialog.input} type="text" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder={t('e.g. AI research, the local council')} />
                </div>
              </div>
            )}
          </>
        )}

        {(kind !== 'RSS' || way === 'ADDRESS') && (kind !== 'SEARCH' || searchReady) && (
          <div className={dialog.field}>
            <label className={dialog.label} htmlFor="feed-name">
              {t('Name')}
              <span className={dialog.optional}> {kind === 'RSS' ? t('(the feed\'s own title when empty)') : kind === 'SEARCH' ? t('(the query when empty)') : kind === 'MASTODON' ? t('(the hashtag, account or timeline when empty)') : kind === 'LEMMY' || kind === 'PIEFED' ? t('(the community when empty)') : kind === 'PIXELFED' ? t('(the hashtag or account when empty)') : kind === 'PEERTUBE' ? t('(the channel, account, tag or server when empty)') : t('(the workflow\'s name when empty)')}</span>
            </label>
            <div className={dialog.inputWrapper}>
              <input id="feed-name" className={dialog.input} type="text" value={name} onChange={(event) => setName(event.target.value)} data-testid="feed-name" />
            </div>
          </div>
        )}

        {/*
          What to follow next, where somebody has come to add a source: the
          directory's feeds beside the ones already followed, each added in a
          click. More opens Discover on the whole list.
        */}
        {kind === 'RSS' && way === 'ADDRESS' && (
          <FeedRecommended
            workspaceId={workspaceId}
            sources={sources}
            listId={listId}
            onAdded={(source) => onDiscovered(source)}
            onMore={() => {
              setOnRecommended(true);
              setWay('DISCOVER');
            }}
          />
        )}

        {/* Who sees it is the list's to say: the line names the list it lands in and whether that is shared. */}
        {into !== null && (
          <p className={dialog.fieldHint} data-testid="feed-add-into">
            {t('Goes into')} <strong>{into.name}</strong> · {into.shared ? t('Shared with the workspace') : t('Private')}
          </p>
        )}

        {error !== null && error !== previewProblem && (
          <p className={dialog.error} role="alert" data-testid="feed-add-error">
            {error}
          </p>
        )}

        <div className={`${dialog.actions} ${styles.addActions}`} data-testid="feed-add-actions">
          <button type="button" className={dialog.ghost} onClick={onClose} disabled={busy} data-testid="feed-add-close">
            {kind === 'RSS' && way === 'DISCOVER' ? t('Done') : t('Cancel')}
          </button>
          {!(kind === 'RSS' && way === 'DISCOVER') && (
            <button type="submit" className={dialog.filled} disabled={!ready || busy} data-testid="feed-add-submit">
              {busy
                ? t('Adding…')
                : kind === 'WORKFLOW' && fromTemplate
                  ? t('Create and open')
                  : kind === 'RSS' && way === 'OPML'
                    ? opml.urls.length === 1
                      ? t('Import 1 feed')
                      : tf('Import {count} feeds', { count: opml.urls.length })
                    : t('Add')}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
