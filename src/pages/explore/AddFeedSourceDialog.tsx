import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { addFeedSource, createFeedWorkflow, fetchFeedWorkflows, importFeedOpml } from '../../api/feeds';
import type { FeedRedditListing, FeedSource, FeedWorkflow } from '../../api/feeds';
import rssIcon from '../../assets/rss.svg';
import globeIcon from '../../assets/globe.svg';
import messageIcon from '../../assets/message-circle.svg';
import workflowIcon from '../../assets/workflow.svg';
import dialog from '../../components/Dialog.module.css';
import { Select } from '../../components/Select';
import { t, tf } from '../../i18n';
import { FeedDiscover } from './FeedDiscover';
import { FeedOpmlImport } from './FeedOpmlImport';
import { FeedRedditFields, NO_REDDIT } from './FeedRedditSource';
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
}

type Kind = 'RSS' | 'WORKFLOW' | 'SEARCH' | 'REDDIT';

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
 * Beside the address, Discover offers a directory of known feeds and Import
 * reads another reader's OPML file; both are wider than an address needs, so
 * the dialog widens while one of them is chosen.
 */
export function AddFeedSourceDialog({ open, recommended = false, workspaceId, sources, onClose, onAdded, onDiscovered, onImported }: AddFeedSourceDialogProps) {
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
  const [reddit, setReddit] = useState<FeedRedditListing>(NO_REDDIT);
  const [redditReady, setRedditReady] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      setReddit(NO_REDDIT);
      setError(null);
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
      } else if (kind === 'REDDIT') {
        const made = await addFeedSource({
          workspaceId,
          kind,
          name: name.trim() || null,
          redditTarget: reddit.target?.trim() || null,
          redditQuery: reddit.query?.trim() || null,
          redditSort: reddit.sort,
          redditTime: reddit.sort === 'TOP' ? reddit.time : null,
          redditNsfw: reddit.nsfw === true,
          connectionId: reddit.connectionId || null,
        });
        await onAdded(made, false);
      } else if (kind === 'SEARCH') {
        const made = await addFeedSource({ workspaceId, kind, query: query.trim(), news, name: name.trim() || null });
        await onAdded(made, false);
      } else if (kind === 'RSS') {
        const made = await addFeedSource({ workspaceId, kind, url: preview?.url ?? url.trim(), name: name.trim() || null });
        await onAdded(made, false);
      } else if (fromTemplate) {
        const made = await createFeedWorkflow(workspaceId, name.trim() || t('News'), topic.trim() || null);
        await onAdded(made, true);
      } else {
        const made = await addFeedSource({ workspaceId, kind, workflowId, name: name.trim() || null });
        await onAdded(made, false);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That did not work.'));
      setBusy(false);
    }
  }

  const ready =
    kind === 'REDDIT'
      ? redditReady && (reddit.connectionId ?? '') !== '' && ((reddit.target?.trim() ?? '') !== '' || (reddit.query?.trim() ?? '') !== '')
      : kind === 'SEARCH'
      ? searchReady && query.trim() !== ''
      : kind === 'WORKFLOW'
        ? fromTemplate || workflowId !== ''
        : way === 'ADDRESS'
          ? url.trim() !== ''
          : way === 'OPML'
            ? opml.text !== null && opml.urls.length > 0
            : false;
  // Three kinds side by side need the room, and so do Discover's list and an OPML file's.
  const wide = true;

  return (
    <dialog ref={ref} className={wide ? `${dialog.dialog} ${dialog.dialogWider}` : dialog.dialog} onCancel={onClose} onClose={onClose} data-testid="feed-add-dialog">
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
            aria-checked={kind === 'REDDIT'}
            className={kind === 'REDDIT' ? styles.kindChosen : styles.kind}
            onClick={() => setKind('REDDIT')}
            data-testid="feed-kind-reddit"
          >
            <img src={messageIcon} alt="" width={16} height={16} />
            <span className={styles.kindName}>{t('Reddit')}</span>
            <span className={styles.kindHint}>{t('A subreddit, a user’s posts, or a search, read with one of the workspace’s Reddit connections.')}</span>
          </button>
        </div>

        {kind === 'REDDIT' && <FeedRedditFields workspaceId={workspaceId} listing={reddit} onListing={setReddit} onConfigured={setRedditReady} />}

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

        {kind === 'RSS' && way === 'DISCOVER' && <FeedDiscover workspaceId={workspaceId} sources={sources} onAdded={onDiscovered} recommendedFirst={onRecommended} />}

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

        {(kind !== 'RSS' || way === 'ADDRESS') && (kind !== 'SEARCH' || searchReady) && (kind !== 'REDDIT' || redditReady) && (
          <div className={dialog.field}>
            <label className={dialog.label} htmlFor="feed-name">
              {t('Name')}
              <span className={dialog.optional}> {kind === 'RSS' ? t('(the feed\'s own title when empty)') : kind === 'SEARCH' ? t('(the query when empty)') : kind === 'REDDIT' ? t('(r/name, u/name or the search when empty)') : t('(the workflow\'s name when empty)')}</span>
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
            onAdded={(source) => onDiscovered(source)}
            onMore={() => {
              setOnRecommended(true);
              setWay('DISCOVER');
            }}
          />
        )}

        {error !== null && (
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
