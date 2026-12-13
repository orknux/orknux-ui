import { ApiError } from '../../api/client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ResizeHandle, useDragSize, useRoom } from '../../components/DragSize';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { fetchWorkspaceAgents } from '../../api/agents';
import type { Agent } from '../../api/agents';
import {
  bookmarkFeedItem,
  createFeedList,
  deleteFeedList,
  deleteFeedSource,
  fetchFeedLists,
  moveFeedSource,
  updateFeedList,
  fetchFeedArticle,
  fetchFeedItems,
  fetchFeedSources,
  minutesSaid,
  fetchFeedSummary,
  markFeedItemRead,
  markFeedRead,
  exportFeedOpml,
  refreshFeedSource,
  refreshFeeds,
  shortAge,
  summarizeFeedItem,
  summarizeFeedItems,
} from '../../api/feeds';
import type { FeedArticle, FeedItem, FeedItemType, FeedList, FeedSource, FeedSourceBlock, FeedSummaryDepth } from '../../api/feeds';
import { FeedSourceLists, SHARED_GROUP, membersOf, placeOf } from './FeedSourceLists';
import { EditFeedListDialog } from './EditFeedListDialog';
import { fetchModels } from '../../api/models';
import type { Model } from '../../api/models';
import type { SessionUser } from '../../api/session';
import arrowLeftIcon from '../../assets/arrow-left.svg';
import arrowUpIcon from '../../assets/arrow-up.svg';
import bookmarkIcon from '../../assets/bookmark.svg';
import bookmarkFilledIcon from '../../assets/bookmark-filled.svg';
import downloadIcon from '../../assets/download.svg';
import externalLinkIcon from '../../assets/external-link.svg';
import globeIcon from '../../assets/globe.svg';
import messageIcon from '../../assets/message-circle.svg';
import atIcon from '../../assets/at-sign.svg';
import usersIcon from '../../assets/users.svg';
import cameraIcon from '../../assets/camera.svg';
import videoIcon from '../../assets/video.svg';
import pieIcon from '../../assets/chart-pie.svg';
import listChecksIcon from '../../assets/list-checks.svg';
import newspaperIcon from '../../assets/newspaper.svg';
import penIcon from '../../assets/pen.svg';
import plusIcon from '../../assets/plus.svg';
import refreshIcon from '../../assets/refresh-cw.svg';
import rssIcon from '../../assets/rss.svg';
import searchIcon from '../../assets/search.svg';
import sparklesIcon from '../../assets/sparkles.svg';
import trashIcon from '../../assets/trash-grey.svg';
import workflowIcon from '../../assets/workflow.svg';
import xIcon from '../../assets/x.svg';
import { AppShell } from '../../components/AppShell';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Loader } from '../../components/Loader';
import { Select } from '../../components/Select';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { t, tf } from '../../i18n';
import { fetchWorkspace } from '../../api/workspaces';
import { CHUNKING_DEFAULT, readAloud, type Reading, type SpeechChunking } from '../../components/readAloud';
import volumeIcon from '../../assets/volume-2.svg';
import radioIcon from '../../assets/audio-lines.svg';
import { currentLanguage } from '../../session/language';
import { shellUser } from '../../session/user';
import rail from '../workspace/WorkspaceMemoryPage.module.css';
import { AddFeedSourceDialog } from './AddFeedSourceDialog';
import { EditFeedSourceDialog, updatedSaid } from './EditFeedSourceDialog';
import { SummarizeControls, SummaryBox, SummaryPending } from './FeedSummaryParts';
import { SpeechPlayer } from '../../components/SpeechPlayer';
import { clock } from '../../components/AudioControls';
import { episodeOf, onEpisodeSaved, playEpisode, toggle as togglePodcast, usePodcast } from '../../components/podcastPlayer';
import podcastIcon from '../../assets/podcast.svg';
import headphonesIcon from '../../assets/headphones.svg';
import imageIcon from '../../assets/image.svg';
import { ImageZoom, type Picture } from '../../components/ImageZoom';
import { FeedVideo } from './FeedVideo';
import playIcon from '../../assets/play.svg';
import pauseIcon from '../../assets/pause.svg';
import styles from './FeedsPage.module.css';
import { usePageSubject } from '../../session/pageSubject';

export interface FeedsPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/** Rows asked for at a time; the next page is asked for as the last row scrolls into view. */
const PAGE_SIZE = 50;
/** How long the list's search waits after the last key before asking the server. */
const SEARCH_PAUSE_MS = 300;

/** What the page can read aloud. */
type Listened = 'article' | 'bulletin' | 'summary' | 'digest';

/** The menu's row for every source at once; not a source id. */
const ALL = 'all';

/**
 * Every podcast the person sees, as one entry under All: chosen like a list
 * (`?list=podcasts`), its sources the ones that read as podcasts. A filter
 * rather than a folder, so it works whichever lists somebody has filed their
 * shows in, and a show stays where they put it.
 */
const PODCASTS = 'podcasts';

/** Where the last choice of who summarizes is remembered, per browser: a convenience, not a setting. */
const ANSWERER_KEY = 'orknux.feeds.answeredBy';

/**
 * How long a summary is, chosen beside who writes it: the gist in a sentence
 * or two, a brief paragraph, or the few paragraphs a summary used to be. Brief
 * by default - a
 * long article summarized at length was a dozen paragraphs nobody wanted to
 * read instead of the article. Remembered per browser, as the answerer is.
 */
const DEPTH_KEY = 'orknux.feeds.summaryDepth';
const DEPTHS: readonly FeedSummaryDepth[] = ['GIST', 'BRIEF', 'DETAILED'];

/**
 * How often an open Feeds page shows what the server has read since, as the
 * picker beside Refresh offers it: minutes, 0 for never (only Refresh). Five by
 * default - the server reads a feed every half hour unless a source says
 * otherwise, so asking much more often finds nothing, and much less leaves a
 * page that looks stale. This is only the page catching up; how often the
 * server reads each feed is the source's own, in its Edit dialog.
 */
const PAGE_UPDATE_CHOICES = [0, 1, 5, 15, 30] as const;
const PAGE_UPDATE_DEFAULT = 5;

/** Where the person's choice of the above is remembered, per browser. */
const PAGE_UPDATE_KEY = 'orknux.feeds.pageUpdateMinutes';

/**
 * A browser check's override, in seconds, so it need not wait minutes: set in
 * localStorage by `feeds-auto-update-check`, it shortens whatever interval is
 * chosen, and Off stays off. Nobody sets it by hand.
 */
const PAGE_UPDATE_SECONDS_KEY = 'orknux.feeds.pageUpdateSeconds';

/** How far down the list counts as "reading further down": new entries then wait behind a pill rather than appear. */
const SCROLLED_PX = 40;

/** After Refresh on a workflow source, when to look for what its run returned: its items arrive when the run ends. */
const WORKFLOW_LOOKS_MS = [3_000, 10_000, 30_000];

function rememberedDepth(): FeedSummaryDepth {
  try {
    const held = window.localStorage.getItem(DEPTH_KEY);
    return DEPTHS.find((one) => one === held) ?? 'BRIEF';
  } catch {
    return 'BRIEF';
  }
}

function rememberDepth(value: FeedSummaryDepth) {
  try {
    window.localStorage.setItem(DEPTH_KEY, value);
  } catch {
    // A private window keeps nothing; the choice is still made for this visit.
  }
}

function rememberedAnswerer(): string {
  try {
    return window.localStorage.getItem(ANSWERER_KEY) ?? '';
  } catch {
    return '';
  }
}

function rememberAnswerer(value: string) {
  try {
    window.localStorage.setItem(ANSWERER_KEY, value);
  } catch {
    // A private window keeps nothing; the choice is still made for this visit.
  }
}

/**
 * Explore -> Feeds: news from RSS and Atom feeds and from the workspace's own
 * workflows, one line an entry, with a reading pane.
 *
 * The sources run down the left as the catalogs do on Diagrams and Memory,
 * with All first and a + to add one; the list is the dense one of a feed
 * reader - a bookmark, the source, the title, a line of it and its age - and an
 * entry opens beside it, marked read as it opens, with the article and a way to
 * the original. Summarize asks a model or an agent of the workspace for the
 * gist, in the reader's language, and the sparkle over the list does the same
 * for everything listed.
 */
/** How narrow the sources rail and the article may be dragged, how wide the rail may go, and what the list between them keeps. */
const SOURCES_NARROWEST = 180;
const SOURCES_WIDEST = 520;
const READER_NARROWEST = 360;
const LIST_NARROWEST = 320;

export function FeedsPage({ session, onSignOut }: FeedsPageProps) {
  const { workspaceId = '' } = useParams();
  const navigate = useNavigate();
  const [address, setAddress] = useSearchParams();
  const selected = address.get('source') ?? ALL;
  /**
   * The type the list is narrowed to - News, Audio, Video, Images - or null for
   * every type: the address's `?type=`, so a view can be linked and pinned, and
   * where the address says nothing, what this browser chose last.
   */
  const addressedType = address.get('type');
  const itemType: FeedItemType | null = addressedType === null ? rememberedType() : itemTypeOf(addressedType);
  /** Only the entries this person pinned (bookmarked): the address's `?pinned=1`, on top of the type, the list and the search. */
  const pinned = address.get('pinned') === '1';

  const [sources, setSources] = useState<FeedSource[] | null>(null);
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  /** Whether the Add dialog opens on Discover's recommendations, as More in Discover asks. */
  const [addingRecommended, setAddingRecommended] = useState(false);
  const [editing, setEditing] = useState<FeedSource | null>(null);
  const [removing, setRemoving] = useState<FeedSource | null>(null);

  const [openId, setOpenId] = useState<string | null>(null);
  const [article, setArticle] = useState<FeedArticle | null>(null);
  const [articleError, setArticleError] = useState<string | null>(null);

  const [models, setModels] = useState<Model[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [answeredBy, setAnsweredBy] = useState<string>(rememberedAnswerer);
  const [depth, setDepth] = useState<FeedSummaryDepth>(rememberedDepth);
  const [summary, setSummary] = useState<string | null>(null);
  const [summaryFolded, setSummaryFolded] = useState(summaryFoldedBefore);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  /*
   * Reading aloud, with the workspace's speech model, as a chat's answers are:
   * the article as written, the article retold as a radio news item, an
   * entry's summary, or the list's digest. One at a time - a second press on
   * the one sounding stops it, and opening another entry stops whatever was.
   */
  const [speaks, setSpeaks] = useState(false);
  const [chunking, setChunking] = useState<SpeechChunking>(CHUNKING_DEFAULT);
  const [hearing, setHearing] = useState<{ what: Listened; state: 'preparing' | 'playing' } | null>(null);
  const reading = useRef<Reading | null>(null);
  /** Counts presses and stops, so a bulletin still being written knows it was called off. */
  const listenTurn = useRef(0);
  /** The article or its bulletin in the player, keyed so another press is another player. */
  const [player, setPlayer] = useState<{ what: 'article' | 'bulletin'; key: number; words: string | (() => Promise<string>) } | null>(null);
  const playerKey = useRef(0);
  /** Bumped whenever what the summary box is for changes - another entry, answerer or depth - so a summary asked for before lands nowhere. */
  const summaryTurn = useRef(0);
  const [autoSummarize, setAutoSummarize] = useState(autoSummarizeBefore);
  /** Whether the list's digest panel is open: the sparkle over the list opens it, its cross closes it. */
  const [digestOpen, setDigestOpen] = useState(false);
  /**
   * The digests written while the page is open, by list, answerer and length,
   * so changing the length back shows the one already written. Kept here and
   * not on the server: a list is whatever arrived since, and a digest of it
   * from yesterday would be of a different list under the same name.
   */
  const [digests, setDigests] = useState<Record<string, string>>({});
  const [digesting, setDigesting] = useState(false);
  const [digestError, setDigestError] = useState<string | null>(null);
  const [digestFolded, setDigestFolded] = useState(false);

  const language = currentLanguage();
  const current = sources?.find((one) => one.id === selected) ?? null;
  const sourceFilter = selected === ALL || (sources !== null && current === null) ? null : selected;
  /** The person's lists, and the one - or Shared in this workspace - being read, where a list rather than a source is chosen. */
  const [lists, setLists] = useState<FeedList[] | null>(null);
  const chosenList = address.get('source') === null ? address.get('list') : null;
  const currentList = chosenList === null ? null : (lists?.find((one) => one.id === chosenList) ?? null);
  const [editingList, setEditingList] = useState<FeedList | null>(null);
  const [removingList, setRemovingList] = useState<FeedList | null>(null);
  /** A move of the person's own shared source into a private list, held until they say yes: everybody else stops seeing it. */
  const [hidingMove, setHidingMove] = useState<{ source: FeedSource; listId: string | null } | null>(null);
  /** The person's own default list, and through it who they are. */
  const myDefault = lists?.find((one) => one.isDefault && one.mine) ?? null;
  /** Where a source added now lands: the person's own list being read, else their default. */
  const landing = currentList !== null && currentList.mine ? currentList : myDefault;
  /** The sources of the chosen list, as a key so a new array each render does not read the list again. */
  const listIdsKey =
    chosenList === null || sources === null || lists === null
      ? null
      : (chosenList === PODCASTS ? sources.filter((one) => one.podcast) : membersOf(chosenList, sources, lists)).map((one) => one.id).join(',');
  const listIds = useMemo(() => (listIdsKey === null ? null : listIdsKey === '' ? [] : listIdsKey.split(',')), [listIdsKey]);
  /** A list chosen before the sources are known cannot be read yet. */
  const waitingForList = chosenList !== null && listIds === null;
  const open = items?.find((one) => one.id === openId) ?? null;
  // The article in the reading pane is what "this" means to Quick Chat; the server reads its text itself.
  usePageSubject(
    open === null
      ? null
      : { kind: 'feedItem', id: open.id, title: open.title, link: open.link ?? undefined, detail: open.sourceName },
  );
  const listEnd = useRef<HTMLDivElement>(null);
  const listBox = useRef<HTMLElement>(null);
  /*
   * The sources rail and the article are dragged wider or narrower by their
   * inner edges, and each browser keeps what it was given. The list between
   * them keeps at least LIST_NARROWEST; the article opens at the 40% its
   * stylesheet gives it until somebody drags it.
   */
  const [splitRef, splitWidth] = useRoom('width');
  const [readerRef, readerWidth] = useRoom('width', 'border');
  const sourcesWidest = splitWidth > 0 ? Math.max(SOURCES_NARROWEST, Math.min(SOURCES_WIDEST, splitWidth - LIST_NARROWEST - READER_NARROWEST)) : null;
  const sourcesWidth = useDragSize({ storageKey: 'orknux.feeds.sources-width', initial: 280, min: SOURCES_NARROWEST, max: sourcesWidest, edge: 'right' });
  const readerWidest = splitWidth > 0 ? Math.max(READER_NARROWEST, splitWidth - sourcesWidth.size - LIST_NARROWEST) : null;
  const readerSize = useDragSize({ storageKey: 'orknux.feeds.reader-width', initial: null, measured: readerWidth, min: READER_NARROWEST, max: readerWidest, edge: 'left' });
  /** What is typed in the list's search, and what the list was last asked for - a moment after typing stops. */
  const [search, setSearch] = useState('');
  const [searched, setSearched] = useState('');
  useEffect(() => {
    const words = search.trim();
    if (words === searched) return;
    const timer = window.setTimeout(() => setSearched(words), words === '' ? 0 : SEARCH_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [search, searched]);

  // ---- The page's own auto-update ----
  const [pageEvery, setPageEvery] = useState<number>(pageUpdateBefore);
  const [freshAbove, setFreshAbove] = useState(0);
  /** The row a person was looking at when new ones arrived, and where it was, to hold it in place once they are drawn. */
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const itemsNow = useRef<FeedItem[] | null>(null);
  itemsNow.current = items;
  /** Which list is being shown: the source and the search, so an answer for another one is not merged into it. */
  const listKey = `${sourceFilter ?? ALL}|${listIdsKey ?? ''}|${searched}|${itemType ?? ALL}|${pinned ? 'pinned' : ''}`;
  const filterNow = useRef<string | null>(null);
  filterNow.current = listKey;

  const loadSources = useCallback(async () => {
    try {
      const [found, held] = await Promise.all([fetchFeedSources(workspaceId), fetchFeedLists(workspaceId)]);
      setSources(found);
      setLists(held);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not load the feeds.'));
    }
  }, [workspaceId]);

  const loadItems = useCallback(async () => {
    try {
      if (waitingForList) return;
      const first = await fetchFeedItems(workspaceId, sourceFilter, 0, PAGE_SIZE, searched, listIds, itemType, pinned);
      setItems(first.items);
      setPage(0);
      setHasMore(first.hasMore);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not load the feeds.'));
    }
  }, [workspaceId, sourceFilter, searched, listIds, waitingForList, itemType, pinned]);

  useEffect(() => {
    if (workspaceId === '') return;
    void loadSources();
  }, [workspaceId, loadSources]);

  useEffect(() => {
    if (workspaceId === '') return;
    setItems(null);
    setDigestOpen(false);
    setDigestError(null);
    void loadItems();
  }, [workspaceId, loadItems]);

  // What can summarize: the workspace's chat models and the agents that have one - the choices a chat is held with.
  useEffect(() => {
    if (workspaceId === '') return;
    fetchModels(workspaceId)
      .then((found) => setModels(found.filter((one) => one.kind === 'CHAT')))
      .catch(() => setModels([]));
    fetchWorkspace(workspaceId)
      .then((held) => {
        setSpeaks(held?.speechModelId != null);
        setChunking(held?.voiceSpeechChunking ?? CHUNKING_DEFAULT);
      })
      .catch(() => setSpeaks(false));
    fetchWorkspaceAgents(workspaceId, 0, 200)
      .then((found) => setAgents(found.content.filter((one) => one.enabled && one.modelId !== null)))
      .catch(() => setAgents([]));
  }, [workspaceId]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const next = await fetchFeedItems(workspaceId, sourceFilter, page + 1, PAGE_SIZE, searched, listIds, itemType, pinned);
      setItems((held) => {
        const seen = new Set((held ?? []).map((one) => one.id));
        return [...(held ?? []), ...next.items.filter((one) => !seen.has(one.id))];
      });
      setPage(page + 1);
      setHasMore(next.hasMore);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not load the feeds.'));
    } finally {
      setLoadingMore(false);
    }
  }, [workspaceId, sourceFilter, searched, listIds, itemType, pinned, page, hasMore, loadingMore]);

  // The next page as the end of the list comes into view.
  useEffect(() => {
    const end = listEnd.current;
    if (end === null || !hasMore) return;
    const watcher = new IntersectionObserver((seen) => {
      if (seen.some((one) => one.isIntersecting)) void loadMore();
    });
    watcher.observe(end);
    return () => watcher.disconnect();
  }, [hasMore, loadMore]);

  /**
   * What the server has read since, shown without disturbing what is being
   * read: the sources' counts, and the list's first page merged into what is
   * held - new rows in their place by date, the open entry and its pane as
   * they were. Where the list is scrolled down, the row at the top of the view
   * is held where it is and the new rows wait above it behind a pill.
   */
  const catchUp = useCallback(async () => {
    if (workspaceId === '' || itemsNow.current === null) return;
    try {
      const [found, first] = await Promise.all([fetchFeedSources(workspaceId), fetchFeedItems(workspaceId, sourceFilter, 0, PAGE_SIZE, searched, listIds, itemType, pinned)]);
      setSources(found);
      // Another source or search chosen while this was asked: its list is being read afresh, and this page of the old one is not it.
      if (filterNow.current !== listKey) return;
      const held = itemsNow.current;
      if (held === null) return;
      const seen = new Set(held.map((one) => one.id));
      const fresh = first.items.filter((one) => !seen.has(one.id));
      if (fresh.length === 0) return;
      const box = listBox.current;
      if (box !== null && box.scrollTop > SCROLLED_PX) {
        const view = box.getBoundingClientRect().top;
        const row = [...box.querySelectorAll<HTMLElement>('[data-testid="feed-row"]')].find((one) => one.getBoundingClientRect().bottom > view);
        if (row?.dataset.itemId !== undefined) anchor.current = { id: row.dataset.itemId, top: row.getBoundingClientRect().top };
        setFreshAbove((was) => was + fresh.length);
      }
      const merged = [...fresh, ...held].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || Number(b.id) - Number(a.id));
      setItems(merged);
    } catch {
      // A missed catch-up is caught up by the next; the page keeps what it has.
    }
  }, [workspaceId, sourceFilter, searched, listIds, itemType, pinned, listKey]);

  // Hold the row that was at the top of the view where it was, once the new rows above it are drawn.
  useLayoutEffect(() => {
    const held = anchor.current;
    const box = listBox.current;
    if (held === null || box === null) return;
    anchor.current = null;
    const row = box.querySelector<HTMLElement>(`[data-testid="feed-row"][data-item-id="${held.id}"]`);
    if (row !== null) box.scrollTop += row.getBoundingClientRect().top - held.top;
  }, [items]);

  // Every few minutes while the tab is seen, and at once when it is seen again; nothing while hidden or once the page is left.
  useEffect(() => {
    if (pageEvery === 0) return;
    const override = pageUpdateSecondsOverride();
    const every = override ?? pageEvery * 60;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void catchUp();
    }, every * 1000);
    const seen = () => {
      if (document.visibilityState === 'visible') void catchUp();
    };
    document.addEventListener('visibilitychange', seen);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [pageEvery, catchUp]);

  function choosePageEvery(minutes: number) {
    setPageEvery(minutes);
    try {
      window.localStorage.setItem(PAGE_UPDATE_KEY, String(minutes));
    } catch {
      // Not remembered, then: the choice still holds while the page is open.
    }
  }

  function toTop() {
    listBox.current?.scrollTo({ top: 0, behavior: 'smooth' });
    setFreshAbove(0);
  }

  // The article and any summary kept for it, as an entry opens.
  useEffect(() => {
    setArticle(null);
    setArticleError(null);
    setSummary(null);
    setSummaryError(null);
    setSummaryFolded(summaryFoldedBefore());
    hush();
    setSummarizing(false);
    const turn = ++summaryTurn.current;
    if (openId === null) return;
    let left = false;
    const current = () => !left && summaryTurn.current === turn;
    fetchFeedArticle(openId)
      .then((found) => {
        if (!left) setArticle(found);
      })
      .catch((cause) => {
        if (!left) setArticleError(cause instanceof Error ? cause.message : t('Could not read the article.'));
      });
    if (answeredBy !== '') {
      fetchFeedSummary(openId, answeredBy, language, depth)
        .then((kept) => {
          if (!current()) return;
          setSummary(kept);
          // Off unless chosen: a summary is a model call, and opening an entry should not spend one by itself.
          if (kept === null && autoSummarize) {
            setSummarizing(true);
            summarizeFeedItem(openId, answeredBy, language, false, depth)
              .then((written) => {
                if (current()) setSummary(written);
              })
              .catch((cause) => {
                // Asked for by nobody: an entry with nothing to summarize is left as it is, not marked with an error.
                if (cause instanceof ApiError && cause.code === 'FeedSummaryNothing') return;
                if (current()) setSummaryError(cause instanceof Error ? cause.message : t('The summary could not be written.'));
              })
              .finally(() => {
                if (current()) setSummarizing(false);
              });
          }
        })
        .catch(() => undefined);
    }
    return () => {
      left = true;
    };
    // The summary kept for another answerer is asked for when the choice changes, below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  // ---- Podcasts: the episode playing is the application's (podcastPlayer); the page draws where it is ----
  const podcast = usePodcast();
  /** The entry whose video was found playable, so its thumbnail in the article gives way to the player. */
  const [videoFor, setVideoFor] = useState<string | null>(null);
  /** The entry whose video starts by itself when its pane opens: the row's play button asked. */
  const [videoStarts, setVideoStarts] = useState<string | null>(null);
  /** The pictures of the pane opened full size, and which of them is shown. */
  const [zoom, setZoom] = useState<{ pictures: Picture[]; at: number } | null>(null);
  /** The entry marked sensitive whose pictures somebody asked to see; every other such entry's stay hidden. */
  const [unveiled, setUnveiled] = useState<string | null>(null);

  /** A click on a picture in the pane: it opens full size, stepping through every picture the pane shows. */
  function zoomFrom(event: React.MouseEvent<HTMLElement>) {
    const clicked = (event.target as HTMLElement).closest('img');
    if (clicked === null) return;
    // The picture, not the page it links to: Open original is how to get there.
    event.preventDefault();
    const pane = event.currentTarget.closest('[data-testid="feed-reader"]') ?? event.currentTarget;
    const shown = [...pane.querySelectorAll<HTMLImageElement>('[data-zoomable] img, img[data-zoomable]')].filter((one) => one.offsetParent !== null);
    const at = Math.max(0, shown.indexOf(clicked));
    setZoom({ pictures: shown.map((one) => ({ src: one.currentSrc || one.src, alt: one.alt })), at });
  }

  /** Whether [item] is the episode sounding now. */
  function sounding(item: FeedItem): boolean {
    return podcast.episode?.itemId === item.id && podcast.playing;
  }

  /** Plays [item] from where this person stopped in it, or pauses it where it is the one playing. */
  function playItem(item: FeedItem) {
    // A video is watched in the pane, where there is room for it.
    if (item.media?.type?.startsWith('video/') === true) {
      setVideoStarts(item.id);
      void openItem(item);
      return;
    }
    if (podcast.episode?.itemId === item.id) {
      togglePodcast();
      return;
    }
    const episode = episodeOf(item);
    if (episode !== null) playEpisode(episode, item.position);
  }

  // Where the player last saved an episode, and whether finishing it read it: the row and the counts follow.
  useEffect(
    () =>
      onEpisodeSaved((saved) => {
        const was = itemsNow.current?.find((one) => one.id === saved.id);
        setItems((held) => held?.map((one) => (one.id === saved.id ? { ...one, position: saved.position, read: saved.read } : one)) ?? held);
        // Played to the end is read: the unread counts beside the sources move with it.
        if (saved.read && was?.read === false) void loadSources();
      }),
    [loadSources],
  );

  function select(id: string) {
    setOpenId(null);
    setAddress(
      (held) => {
        const next = new URLSearchParams(held);
        next.delete('list');
        if (id === ALL) next.delete('source');
        else next.set('source', id);
        return next;
      },
      { replace: true },
    );
  }

  // A type remembered from before, opened without one in the address, is put there, so what is shown is what a copied link shows.
  useEffect(() => {
    if (addressedType !== null || itemType === null) return;
    setAddress(
      (held) => {
        const next = new URLSearchParams(held);
        next.set('type', itemType.toLowerCase());
        return next;
      },
      { replace: true },
    );
  }, [addressedType, itemType, setAddress]);

  /** Narrows the list to one type, or every type where `type` is null; remembered for this browser and put in the address. */
  function chooseType(type: FeedItemType | null) {
    rememberType(type);
    setOpenId(null);
    setAddress(
      (held) => {
        const next = new URLSearchParams(held);
        next.set('type', type === null ? ALL : type.toLowerCase());
        return next;
      },
      { replace: true },
    );
  }

  /** Pinned on or off: a filter of its own, kept with whatever type, list and search are chosen. */
  function choosePinned(on: boolean) {
    setOpenId(null);
    setAddress(
      (held) => {
        const next = new URLSearchParams(held);
        if (on) next.set('pinned', '1');
        else next.delete('pinned');
        return next;
      },
      { replace: true },
    );
  }

  /** Reads one of the person's lists - or Shared in this workspace - all of its sources together. */
  function chooseList(id: string) {
    setOpenId(null);
    setAddress(
      (held) => {
        const next = new URLSearchParams(held);
        next.delete('source');
        next.set('list', id);
        return next;
      },
      { replace: true },
    );
  }

  /** Folds or unfolds a list, drawn at once and kept on its row for every browser the person uses. */
  async function toggleList(list: FeedList) {
    setLists((held) => held?.map((one) => (one.id === list.id ? { ...one, collapsed: !list.collapsed } : one)) ?? held);
    try {
      await updateFeedList(list.id, { collapsed: !list.collapsed });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    }
  }

  /**
   * Files a source in one of the person's lists; null puts it back where it
   * sits unplaced. A source of theirs takes the list's visibility, so moving a
   * shared one into a private list is asked first.
   */
  async function moveSource(sourceId: string, listId: string | null, asked = false) {
    const source = sources?.find((one) => one.id === sourceId);
    const into = listId === null ? myDefault : (lists?.find((one) => one.id === listId) ?? null);
    if (!asked && source !== undefined && source.shared && myDefault !== null && source.owner === myDefault.owner && into !== null && !into.shared) {
      setHidingMove({ source, listId });
      return;
    }
    setError(null);
    try {
      const moved = await moveFeedSource(sourceId, listId);
      setSources((held) => held?.map((one) => (one.id === moved.id ? moved : one)) ?? held);
      // A shared list's contents, as others see them, follow; read again rather than worked out here.
      if (moved.shared !== source?.shared) await loadSources();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    }
  }

  async function newList(name: string) {
    setError(null);
    try {
      const made = await createFeedList(workspaceId, name);
      await loadSources();
      chooseList(made.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    }
  }

  /** Changes one source's unread count by [by], so the menu follows a mark without asking again. */
  function countRead(sourceId: string, by: number) {
    setSources((held) =>
      held?.map((one) => (one.id === sourceId ? { ...one, unreadCount: Math.max(0, one.unreadCount + by) } : one)) ?? held,
    );
  }

  function replace(item: FeedItem) {
    setItems((held) => held?.map((one) => (one.id === item.id ? item : one)) ?? held);
  }

  async function openItem(item: FeedItem) {
    setOpenId(item.id);
    if (item.read) return;
    replace({ ...item, read: true });
    countRead(item.sourceId, -1);
    try {
      await markFeedItemRead(item.id, true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    }
  }

  async function toggleRead(item: FeedItem) {
    const read = !item.read;
    replace({ ...item, read });
    countRead(item.sourceId, read ? -1 : 1);
    try {
      replace(await markFeedItemRead(item.id, read));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    }
  }

  async function toggleBookmark(item: FeedItem) {
    replace({ ...item, bookmarked: !item.bookmarked });
    try {
      replace(await bookmarkFeedItem(item.id, !item.bookmarked));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    }
  }

  async function markAllRead() {
    setError(null);
    try {
      await markFeedRead(workspaceId, sourceFilter, listIds, itemType);
      setItems((held) => held?.map((one) => ({ ...one, read: true })) ?? held);
      await loadSources();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    }
  }

  /** The workspace's RSS sources as an OPML file, saved where the browser saves downloads. */
  async function exportOpml() {
    setError(null);
    try {
      const text = await exportFeedOpml(workspaceId);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([text], { type: 'text/x-opml;charset=utf-8' }));
      link.download = 'feeds.opml';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 0);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    }
  }

  /**
   * An import keeps its sources unread, so they are read here one at a time,
   * each row filling as its feed answers - rather than in one request the
   * dialog would wait minutes on, or by the clock, which may be half an hour
   * away or switched off.
   */
  async function readImported(added: FeedSource[]) {
    for (const source of added) {
      try {
        const read = await refreshFeedSource(source.id);
        setSources((held) => held?.map((one) => (one.id === read.id ? read : one)) ?? held);
      } catch {
        // The row says why on its own once the list is read again.
      }
    }
    await loadSources();
    await loadItems();
  }

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      if (current === null) {
        const read = await refreshFeeds(workspaceId);
        setSources(read);
        // The policy's sources are skipped by a Refresh of everything; said, or the press seemed to do nothing for them.
        const blocked = read.filter((one) => one.blocked != null && (listIds === null || listIds.includes(one.id)));
        if (blocked.length > 0) setError(tf("Not read, blocked by the installation's feed policy: {names}", { names: blocked.map((one) => one.name).join(', ') }));
      } else {
        await refreshFeedSource(current.id);
        await loadSources();
        // A workflow's items arrive when its run ends, which may be a while; look again a few times.
        if (current.kind === 'WORKFLOW') {
          WORKFLOW_LOOKS_MS.forEach((wait) =>
            window.setTimeout(() => {
              void loadSources();
              void loadItems();
            }, wait),
          );
        }
      }
      await loadItems();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    } finally {
      setRefreshing(false);
    }
  }

  /** The summary kept for the open entry by [by] at [at], or none - Summarize then offers to write it. */
  function showKept(by: string, at: FeedSummaryDepth) {
    const turn = ++summaryTurn.current;
    setSummary(null);
    setSummaryError(null);
    setSummarizing(false);
    // The summary being read is not the one about to be shown.
    if (hearing?.what === 'summary') hush();
    if (openId !== null && by !== '') {
      fetchFeedSummary(openId, by, language, at)
        .then((kept) => {
          if (summaryTurn.current === turn) setSummary(kept);
        })
        .catch(() => undefined);
    }
  }

  function choose(value: string) {
    setAnsweredBy(value);
    rememberAnswerer(value);
    showKept(value, depth);
  }

  function chooseDepth(value: FeedSummaryDepth) {
    setDepth(value);
    rememberDepth(value);
    showKept(answeredBy, value);
  }

  /** Stops whatever is being read. */
  function hush() {
    listenTurn.current += 1;
    reading.current?.stop();
    reading.current = null;
    setHearing(null);
    setPlayer(null);
  }

  /** Stops reading when the page goes. */
  useEffect(
    () => () => {
      // A bulletin still being written must not start reading once it is.
      listenTurn.current += 1;
      reading.current?.stop();
    },
    [],
  );

  // A digest being read is for the list, answerer and length it was written for; another choice silences it.
  useEffect(() => {
    if (hearing?.what === 'digest') hush();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey, answeredBy, depth]);

  /**
   * Reads [what] aloud - its words, or where they have to be written first (a
   * bulletin) the promise of them. Pressed again while it is being read, or
   * got ready, it stops.
   */
  async function listen(what: Listened, words: string | (() => Promise<string>)) {
    const again = hearing?.what === what;
    hush();
    if (again) return;
    setSummaryError(null);
    setHearing({ what, state: 'preparing' });
    // The article and its bulletin are whole before they are read, so they go to a player that can be wound and dragged.
    if (what === 'article' || what === 'bulletin') {
      playerKey.current += 1;
      setPlayer({ what, key: playerKey.current, words });
      return;
    }
    const turn = listenTurn.current;
    let text: string;
    try {
      text = typeof words === 'string' ? words : await words();
    } catch (cause) {
      if (listenTurn.current !== turn) return;
      setHearing(null);
      setSummaryError(cause instanceof Error ? cause.message : t('The bulletin could not be written.'));
      return;
    }
    // Pressed again, or another entry opened, while it was being written.
    if (listenTurn.current !== turn) return;
    if (text.trim() === '') {
      setHearing(null);
      return;
    }
    const say = readAloud(
      workspaceId,
      {
        onStart: () => {
          if (reading.current === say) setHearing({ what, state: 'playing' });
        },
        onEnd: () => {
          if (reading.current === say) hush();
        },
        onFailure: (reason) => {
          if (reading.current !== say) return;
          hush();
          setSummaryError(reason);
        },
      },
      chunking,
    );
    reading.current = say;
    say.push(text, true);
  }

  /** The state a speaker shows for [what]. */
  function heard(what: Listened): 'idle' | 'preparing' | 'playing' {
    return hearing?.what === what ? hearing.state : 'idle';
  }

  async function summarize(again: boolean) {
    if (open === null || summarizing) return;
    if (answeredBy === '') {
      setSummaryError(t('Choose a model or an agent to summarize with.'));
      return;
    }
    setSummarizing(true);
    setSummaryError(null);
    const turn = summaryTurn.current;
    try {
      const written = await summarizeFeedItem(open.id, answeredBy, language, again, depth);
      if (summaryTurn.current !== turn) return;
      setSummary(written);
      // What was just asked for is shown whole; the remembered choice still holds for the next entry.
      setSummaryFolded(false);
    } catch (cause) {
      if (summaryTurn.current === turn) setSummaryError(cause instanceof Error ? cause.message : t('The summary could not be written.'));
    } finally {
      if (summaryTurn.current === turn) setSummarizing(false);
    }
  }

  /** Which digest is the one for what is chosen now: this list, this answerer, this length. */
  const digestKey = `${listKey}|${answeredBy}|${depth}`;
  const digest = digests[digestKey] ?? null;

  /**
   * The sparkle over the list: opens the digest's choices - who writes it, how
   * long - and writes nothing until Summarize is pressed, so a model that is
   * down or the wrong one is chosen before it is asked. One already kept for
   * what is chosen is shown at once.
   */
  function openDigest() {
    setDigestOpen(true);
  }

  async function summarizeList() {
    if (digesting || items === null || items.length === 0) return;
    if (answeredBy === '') {
      setDigestError(t('Choose a model or an agent to summarize with.'));
      return;
    }
    const key = digestKey;
    setDigesting(true);
    setDigestError(null);
    try {
      const written = await summarizeFeedItems(workspaceId, items.map((one) => one.id), answeredBy, language, depth);
      setDigests((held) => ({ ...held, [key]: written }));
      // What was just asked for is shown whole.
      setDigestFolded(false);
    } catch (cause) {
      setDigestError(cause instanceof Error ? cause.message : t('The summary could not be written.'));
    } finally {
      setDigesting(false);
    }
  }

  /**
   * Where an entry came from, as a reader means it. For an RSS source that is
   * the feed. For a web search, every entry would say the query - so the site
   * the result is on is named instead, and the search is said after it, "via
   * search “qwen”" - and the same for a workflow's entries that carry a link.
   */
  function originOf(item: FeedItem): { site: string; via: string | null } {
    const source = sources?.find((one) => one.id === item.sourceId);
    const site = item.link === null ? null : siteOf(item.link);
    // A post is its community's or its hashtag's, as the source names it: the site it links to is not where it came from.
    if (source === undefined || source.kind === 'RSS' || source.kind === 'MASTODON' || source.kind === 'LEMMY' || source.kind === 'PIXELFED' || source.kind === 'PEERTUBE' || source.kind === 'PIEFED' || source.kind === 'REDDIT' || site === null) {
      return { site: item.sourceName, via: null };
    }
    return {
      site,
      via: source.kind === 'SEARCH' ? tf('via search “{query}”', { query: source.query ?? source.name }) : tf('via {name}', { name: source.name }),
    };
  }

  const totalUnread = sources?.reduce((sum, one) => sum + one.unreadCount, 0) ?? 0;
  const heading =
    current?.name ?? (chosenList === SHARED_GROUP ? t('Shared in this workspace') : chosenList === PODCASTS ? t('Podcasts') : currentList?.name) ?? t('All');
  const podcastSources = sources?.filter((one) => one.podcast) ?? [];
  const podcastUnread = podcastSources.reduce((sum, one) => sum + one.unreadCount, 0);
  const podcastChosen = current === null && chosenList === PODCASTS;

  const answerers = useMemo(
    () => (
      <>
        <option value="">{t('Choose who summarizes')}</option>
        {agents.length > 0 && (
          <optgroup label={t('Agents')}>
            {agents.map((agent) => (
              <option key={agent.id} value={`agent:${agent.id}`}>
                {agent.name}
              </option>
            ))}
          </optgroup>
        )}
        {models.length > 0 && (
          <optgroup label={t('Models')}>
            {models.map((model) => (
              <option key={model.id} value={`model:${model.id}`}>
                {`${model.name} · ${model.providerName}`}
              </option>
            ))}
          </optgroup>
        )}
      </>
    ),
    [agents, models],
  );

  return (
    <AppShell
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
    >
      <div className={rail.split} ref={splitRef}>
        <aside className={rail.catalogs} style={{ width: sourcesWidth.size }} id="feed-sources" data-testid="feed-sources">
          <header className={rail.catalogsHeader}>
            <p className={rail.catalogsTitle}>{t('FEED SOURCES')}</p>
            <div className={styles.headButtons}>
              <button
                type="button"
                className={rail.newCatalog}
                onClick={() => void exportOpml()}
                disabled={!(sources ?? []).some((source) => source.kind === 'RSS')}
                aria-label={t('Export OPML')}
                title={t('Export the RSS sources as OPML')}
                data-testid="feed-export-opml"
              >
                <img src={downloadIcon} alt="" width={10} height={10} />
              </button>
              <button
                type="button"
                className={rail.newCatalog}
                onClick={() => {
                  setAddingRecommended(false);
                  setAdding(true);
                }}
                aria-label={t('Add a source')}
                title={t('Add a source')}
                data-testid="feed-add-source"
              >
                <img src={plusIcon} alt="" width={10} height={10} />
              </button>
            </div>
          </header>
          <div className={rail.catalogsList}>
            <button
              type="button"
              className={current === null && chosenList === null ? rail.catalogCurrent : rail.catalog}
              onClick={() => select(ALL)}
              aria-current={current === null && chosenList === null ? 'true' : undefined}
              data-testid="feed-source-row"
              data-source={ALL}
            >
              <img src={newspaperIcon} alt="" width={14} height={14} />
              <span className={rail.catalogName}>{t('All')}</span>
              {totalUnread > 0 && <span className={current === null && chosenList === null ? rail.countCurrent : rail.count}>{totalUnread}</span>}
            </button>
            {podcastSources.length > 0 && (
              <button
                type="button"
                className={podcastChosen ? rail.catalogCurrent : rail.catalog}
                onClick={() => chooseList(PODCASTS)}
                aria-current={podcastChosen ? 'true' : undefined}
                title={t('Every episode of the podcasts you follow')}
                data-testid="feed-source-row"
                data-source={PODCASTS}
              >
                <img src={podcastIcon} alt="" width={14} height={14} />
                <span className={rail.catalogName}>{t('Podcasts')}</span>
                {podcastUnread > 0 && <span className={podcastChosen ? rail.countCurrent : rail.count}>{podcastUnread}</span>}
              </button>
            )}
            {sources === null && error === null && (
              <p className={rail.sidebarNote}>
                <Loader />
              </p>
            )}
            {sources?.length === 0 && <p className={rail.sidebarNote}>{t('No sources yet.')}</p>}
            {sources !== null && lists !== null && (
              <FeedSourceLists
                sources={sources}
                lists={lists}
                chosenList={current === null ? chosenList : null}
                onChooseList={chooseList}
                onToggle={(list) => void toggleList(list)}
                onMove={(sourceId, listId) => void moveSource(sourceId, listId)}
                onCreate={newList}
                renderSource={(source, drag) => {
                  const chosen = source.id === current?.id;
                  return (
                    <button
                      key={source.id}
                      {...drag}
                      type="button"
                      className={chosen ? rail.catalogCurrent : rail.catalog}
                      onClick={() => select(source.id)}
                      aria-current={chosen ? 'true' : undefined}
                      title={`${
                        source.blocked != null
                          ? blockedSaid(source.blocked)
                          : source.kind === 'REDDIT'
                          ? t('Reddit is no longer read: it closed its pages and feeds to readers who do not sign in. The items this source read stay; remove it when they are no longer wanted.')
                          : (source.lastError ?? source.siteUrl ?? source.url ?? source.workflowName ?? source.name)
                      }\n${updatedSaid(source.lastFetchedAt)}`}
                      data-testid="feed-source-row"
                      data-source={source.name}
                      data-shared={source.shared ? 'true' : undefined}
                    >
                      <img
                        src={source.podcast ? podcastIcon : iconOf(source.kind)}
                        alt={source.podcast ? t('Podcast') : ''}
                        title={source.podcast ? t('Podcast') : undefined}
                        width={14}
                        height={14}
                        data-testid={source.podcast ? 'feed-source-podcast' : undefined}
                      />
                      <span className={rail.catalogName}>{source.name}</span>
                      {source.shared && (
                        <img
                          src={usersIcon}
                          alt={t('Shared with the workspace')}
                          title={source.canEdit ? t('Shared with the workspace') : tf('Shared by {person}', { person: source.owner })}
                          width={12}
                          height={12}
                          data-testid="feed-source-shared"
                        />
                      )}
                      {source.blocked != null ? (
                        <span className={styles.failedDot} aria-label={t("Blocked by the installation's feed policy")} data-testid="feed-source-blocked" />
                      ) : (
                        source.lastError !== null && <span className={styles.failedDot} aria-label={t('The last read failed')} data-testid="feed-source-failed" />
                      )}
                      {source.unreadCount > 0 && (
                        <span className={chosen ? rail.countCurrent : rail.count} data-testid="feed-source-unread">
                          {source.unreadCount}
                        </span>
                      )}
                    </button>
                  );
                }}
              />
            )}
          </div>
        </aside>
        <ResizeHandle
          className={styles.paneHandle}
          orientation="vertical"
          label={t('Width of the feed sources')}
          controls="feed-sources"
          valueNow={sourcesWidth.size}
          valueMin={SOURCES_NARROWEST}
          valueMax={sourcesWidest ?? sourcesWidth.size}
          title={t('Drag to change the width; double-click to put it back')}
          dragging={sourcesWidth.dragging}
          handlers={sourcesWidth.handlers}
        />

        <section
          className={styles.list}
          data-testid="feed-list"
          ref={listBox}
          onScroll={(event) => {
            if (freshAbove > 0 && event.currentTarget.scrollTop <= SCROLLED_PX) setFreshAbove(0);
          }}
        >
          <header className={styles.listHeader}>
            <div className={styles.titleGroup}>
              <h1 className={styles.heading} data-testid="feed-heading">
                {heading}
              </h1>
              {current !== null && (
                <div className={rail.catalogActions}>
                  {current.canEdit && (
                    <>
                      <button type="button" className={rail.iconButton} onClick={() => setEditing(current)} title={t('Edit the source')} aria-label={tf('Edit {name}', { name: current.name })} data-testid="feed-edit-source">
                        <img src={penIcon} alt="" width={14} height={14} />
                      </button>
                      <button type="button" className={rail.iconButton} onClick={() => setRemoving(current)} title={t('Remove the source')} aria-label={t('Remove the source')} data-testid="feed-remove-source">
                        <img src={trashIcon} alt="" width={14} height={14} />
                      </button>
                    </>
                  )}
                  {lists !== null && (
                    <Select
                      value={placeOf(current, lists) === SHARED_GROUP ? '' : placeOf(current, lists)}
                      onChange={(value) => void moveSource(current.id, value === '' ? null : value)}
                      className={`${styles.pageEvery} ${styles.moveTo}`}
                      aria-label={t('Move to list')}
                      title={t('Move to list')}
                      data-testid="feed-move-to-list"
                    >
                      {placeOf(current, lists) === SHARED_GROUP && <option value="">{t('Shared in this workspace')}</option>}
                      {lists.filter((list) => list.mine).map((list) => (
                        <option key={list.id} value={list.id}>
                          {list.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </div>
              )}
              {currentList !== null && currentList.canEdit && (
                <div className={rail.catalogActions}>
                  <button type="button" className={rail.iconButton} onClick={() => setEditingList(currentList)} title={t('Edit the list')} aria-label={t('Edit the list')} data-testid="feed-list-edit">
                    <img src={penIcon} alt="" width={14} height={14} />
                  </button>
                  {!currentList.isDefault && (
                    <button type="button" className={rail.iconButton} onClick={() => setRemovingList(currentList)} title={t('Remove the list')} aria-label={t('Remove the list')} data-testid="feed-list-remove">
                      <img src={trashIcon} alt="" width={14} height={14} />
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className={styles.tools}>
              <label className={styles.autoSummarize} title={t('Each article you open is summarized by whoever is chosen to summarize, unless a summary is kept already')}>
                <input
                  type="checkbox"
                  checked={autoSummarize}
                  onChange={(event) => {
                    setAutoSummarize(event.target.checked);
                    rememberAutoSummarize(event.target.checked);
                  }}
                  data-testid="feed-auto-summarize"
                />
                {t('Auto summarize')}
              </label>
              <button type="button" className={styles.tool} onClick={() => void markAllRead()} disabled={pinned} title={pinned ? t('Not while only pinned entries are shown') : t('Mark all as read')} aria-label={t('Mark all as read')} data-testid="feed-mark-all-read">
                <img src={listChecksIcon} alt="" width={16} height={16} />
              </button>
              <button
                type="button"
                className={styles.tool}
                onClick={openDigest}
                disabled={digesting}
                aria-expanded={digestOpen}
                title={t('Summarize the list')}
                aria-label={t('Summarize the list')}
                data-testid="feed-summarize-list"
              >
                <img src={sparklesIcon} alt="" width={16} height={16} className={digesting ? styles.spinning : undefined} />
              </button>
              <button
                type="button"
                className={styles.tool}
                onClick={() => void refresh()}
                disabled={refreshing}
                title={`${t('Refresh')} - ${pageEvery === 0 ? t('this page updates only on Refresh') : tf('this page updates every {interval}', { interval: minutesSaid(pageEvery) })}`}
                aria-label={t('Refresh')}
                data-testid="feed-refresh"
              >
                <img src={refreshIcon} alt="" width={14} height={14} className={refreshing ? styles.spinning : undefined} />
              </button>
              <Select
                value={pageEvery}
                onChange={(value) => choosePageEvery(Number(value))}
                className={styles.pageEvery}
                aria-label={t('How often this page shows new entries')}
                title={t('How often this page shows what the server has read. How often the server reads each feed is set in the source\'s Edit.')}
                data-testid="feed-page-every"
              >
                {PAGE_UPDATE_CHOICES.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes === 0 ? t('Page updates: off') : tf('Page updates: {interval}', { interval: minutesSaid(minutes) })}
                  </option>
                ))}
              </Select>
            </div>
          </header>

          <div className={`${rail.railSearch} ${styles.listSearch}`}>
            <img src={searchIcon} alt="" width={14} height={14} />
            <input
              className={rail.searchInput}
              type="search"
              placeholder={current === null ? t('Search the entries…') : tf('Search {name}…', { name: current.name })}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && search !== '') {
                  event.preventDefault();
                  setSearch('');
                }
              }}
              aria-label={t('Search the entries')}
              data-testid="feed-search"
            />
          </div>
          <div className={styles.typeFilter} role="group" aria-label={t('Show entries of one type')} data-testid="feed-type-filter">
            <button type="button" className={styles.typeChip} aria-pressed={itemType === null} onClick={() => chooseType(null)} data-testid="feed-type-all">
              {t('All')}
            </button>
            {ITEM_TYPES.map(typeShown).map((one) => (
              <button
                key={one.type}
                type="button"
                className={styles.typeChip}
                aria-pressed={itemType === one.type}
                onClick={() => chooseType(one.type)}
                title={one.hint}
                data-testid={`feed-type-${one.type.toLowerCase()}`}
              >
                <img src={one.icon} alt="" width={12} height={12} />
                {one.label}
              </button>
            ))}
            <span className={styles.typeSplit} aria-hidden="true" />
            <button
              type="button"
              className={styles.typeChip}
              aria-pressed={pinned}
              onClick={() => choosePinned(!pinned)}
              title={t('Only the entries you pinned, with the other filters still applied')}
              data-testid="feed-filter-pinned"
            >
              <img src={pinned ? bookmarkFilledIcon : bookmarkIcon} alt="" width={12} height={12} />
              {t('Pinned')}
            </button>
          </div>

          {current?.blocked != null ? (
            <p className={styles.sourceProblem} role="status" data-testid="feed-source-blocked-note">
              {blockedSaid(current.blocked)}
            </p>
          ) : (
            current?.lastError != null && (
              <p className={styles.sourceProblem} role="status" data-testid="feed-source-error">
                {current.lastError}
              </p>
            )
          )}
          {current?.kind === 'WORKFLOW' && current.workflowId !== null && (
            <p className={styles.sourceNote}>
              {t('Items arrive when a run of the workflow finishes. Refresh runs it now.')}{' '}
              <button type="button" className={styles.linkButton} onClick={() => navigate(`/workspace/${workspaceId}/workflows/${current.workflowId}/editor`)}>
                {t('Open the workflow')}
              </button>
            </p>
          )}
          {error !== null && (
            <p className={rail.error} role="alert" data-testid="feed-error">
              {error}
            </p>
          )}

          {digestOpen && (
            <section className={styles.digest} data-testid="feed-digest">
              <button type="button" className={styles.digestClose} onClick={() => setDigestOpen(false)} aria-label={t('Close')} title={t('Close')} data-testid="feed-digest-close">
                <img src={xIcon} alt="" width={12} height={12} />
              </button>
              <div className={styles.readerActions}>
                <SummarizeControls
                  testId="feed-digest"
                  depthTestId="feed-digest-depth"
                  answeredBy={answeredBy}
                  onAnswerer={choose}
                  answerers={answerers}
                  depth={depth}
                  onDepth={chooseDepth}
                  summarizing={digesting}
                  shown={digest !== null}
                  onSummarize={() => void summarizeList()}
                  depthHint={t('How long the digest is; an entry is summarized at the same length')}
                />
              </div>
              {digestError !== null && (
                <p className={rail.error} role="alert" data-testid="feed-digest-error">
                  {digestError}
                </p>
              )}
              {digest !== null && (
                <SummaryBox
                  testId="feed-digest-summary"
                  label={t('Digest')}
                  text={digest}
                  folded={digestFolded}
                  onFold={setDigestFolded}
                  listen={speaks ? { state: heard('digest'), onToggle: () => void listen('digest', digest) } : undefined}
                />
              )}
            </section>
          )}

          <p className={styles.section}>{t('Latest')}</p>
          {freshAbove > 0 && (
            <button type="button" className={styles.freshPill} onClick={toTop} data-testid="feed-fresh-pill">
              {freshAbove === 1 ? t('1 new entry') : tf('{count} new entries', { count: freshAbove })}
            </button>
          )}
          <div className={styles.rows} role="list">
            {items === null && error === null && (
              <p className={rail.sidebarNote}>
                <Loader />
              </p>
            )}
            {items?.length === 0 && (
              <p className={rail.empty} data-testid="feed-empty">
                {searched !== ''
                  ? tf('No entry here holds “{words}”.', { words: searched })
                  : pinned
                    ? t('Nothing pinned here. Pin an entry with the bookmark at the start of its row.')
                    : itemType !== null && sources?.length !== 0
                    ? t('No entry of this type here.')
                    : sources?.length === 0
                    ? t('Add a source with the + beside FEED SOURCES.')
                    : t('Nothing here yet.')}
              </p>
            )}
            {items?.map((item) => (
              <div
                key={item.id}
                role="listitem"
                className={`${styles.row} ${item.read ? styles.read : ''} ${item.id === openId ? styles.rowOpen : ''} ${item.media !== null ? styles.rowEpisode : ''}`}
                data-testid="feed-row"
                data-item-id={item.id}
                data-read={item.read ? 'true' : 'false'}
              >
                <button
                  type="button"
                  className={styles.bookmark}
                  onClick={() => void toggleBookmark(item)}
                  aria-pressed={item.bookmarked}
                  title={item.bookmarked ? t('Remove the bookmark') : t('Bookmark')}
                  aria-label={item.bookmarked ? t('Remove the bookmark') : t('Bookmark')}
                  data-testid="feed-row-bookmark"
                >
                  <img src={item.bookmarked ? bookmarkFilledIcon : bookmarkIcon} alt="" width={12} height={12} />
                </button>
                <button type="button" className={styles.rowMain} onClick={() => void openItem(item)} data-testid="feed-row-open">
                  <span className={styles.rowType} title={typeShown(item.type).label} data-testid="feed-row-type" data-type={item.type}>
                    <img src={typeShown(item.type).icon} alt={typeShown(item.type).label} width={12} height={12} />
                  </span>
                  <span className={styles.rowSource} title={originOf(item).via ?? undefined} data-testid="feed-row-source">
                    {originOf(item).site}
                  </span>
                  {item.media !== null && item.media?.type?.startsWith('video/') !== true && (
                    /* An episode wears its artwork, square, as a podcast app draws it: what tells it from a headline at a glance. */
                    item.imageUrl !== null ? (
                      <img className={item.sensitive ? `${styles.rowArt} ${styles.veiledThumb}` : styles.rowArt} src={item.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" data-keeps-colour data-testid="feed-row-artwork" />
                    ) : (
                      <span className={styles.rowArt} data-testid="feed-row-artwork">
                        <img src={podcastIcon} alt="" width={14} height={14} />
                      </span>
                    )
                  )}
                  {item.media === null && item.imageUrl !== null && PICTURED.has(sources?.find((one) => one.id === item.sourceId)?.kind ?? 'RSS') && (
                    /* Beside its title, which says what it shows; the pane gives each photo its own description. */
                    <img className={item.sensitive ? `${styles.rowThumb} ${styles.veiledThumb}` : styles.rowThumb} src={item.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" data-keeps-colour data-testid="feed-row-picture" />
                  )}
                  <span className={styles.rowTitle} data-testid="feed-row-title">
                    {item.title}
                  </span>
                  {item.summary !== null && <span className={styles.rowSummary}>{item.summary}</span>}
                  {item.points !== null && (
                    <span
                      className={styles.rowScore}
                      title={tf('{author} · {points} points · {comments} comments', { author: item.author ?? '', points: item.points, comments: item.commentCount ?? 0 })}
                      data-testid="feed-row-score"
                    >
                      {`▲ ${item.points}`} <img src={messageIcon} alt="" width={10} height={10} /> {item.commentCount ?? 0}
                    </span>
                  )}
                  {item.media !== null && lengthOf(item) !== null && (
                    <span className={styles.rowLength} data-testid="feed-row-length">
                      {lengthOf(item)}
                    </span>
                  )}
                  <span className={styles.rowAge} title={new Date(item.publishedAt).toLocaleString()} data-testid="feed-row-age">
                    {shortAge(item.publishedAt)}
                  </span>
                </button>
                {item.media !== null && (
                  <button
                    type="button"
                    className={styles.rowPlay}
                    onClick={() => playItem(item)}
                    aria-label={sounding(item) ? tf('Pause {title}', { title: item.title }) : tf('Play {title}', { title: item.title })}
                    title={sounding(item) ? t('Pause') : item.position !== null ? tf('Resume from {time}', { time: clock(item.position) }) : t('Play')}
                    data-testid="feed-row-play"
                    data-state={sounding(item) ? 'playing' : 'paused'}
                  >
                    <img src={sounding(item) ? pauseIcon : playIcon} alt="" width={12} height={12} />
                  </button>
                )}
              </div>
            ))}
            {hasMore && (
              <div ref={listEnd} className={styles.more}>
                {loadingMore ? <Loader /> : (
                  <button type="button" className={styles.linkButton} onClick={() => void loadMore()} data-testid="feed-more">
                    {t('More')}
                  </button>
                )}
              </div>
            )}
          </div>
          <ToTop testId="feed-list-top" />
        </section>

        {open !== null && (
          <ResizeHandle
            className={styles.paneHandle}
            orientation="vertical"
            label={t('Width of the article')}
            controls="feed-reader"
            valueNow={readerSize.size ?? Math.round(readerWidth)}
            valueMin={READER_NARROWEST}
            valueMax={readerWidest ?? readerSize.size ?? Math.round(readerWidth)}
            title={t('Drag to change the width; double-click to put it back')}
            dragging={readerSize.dragging}
            handlers={readerSize.handlers}
          />
        )}
        {open !== null && (
          <aside
            className={styles.reader}
            ref={readerRef}
            id="feed-reader"
            // Dragged, it is that wide: no share of the row and no stylesheet cap.
            style={readerSize.size === null ? undefined : { flex: `0 0 ${readerSize.size}px`, maxWidth: 'none' }}
            data-testid="feed-reader"
          >
            <header className={styles.readerHeader}>
              {/* On a phone the article covers the list, and this is the way back to it; not drawn on a wide window. */}
              <button type="button" className={styles.readerBack} onClick={() => setOpenId(null)} data-testid="feed-reader-back">
                <img src={arrowLeftIcon} alt="" width={14} height={14} />
                {t('Back')}
              </button>
              <p className={styles.readerMeta}>
                <span data-testid="feed-reader-site">{originOf(open).site}</span>
                {originOf(open).via !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span data-testid="feed-reader-via">{originOf(open).via}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{new Date(open.publishedAt).toLocaleString()}</span>
                {open.author !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{open.author}</span>
                  </>
                )}
              </p>
              <button type="button" className={styles.tool} onClick={() => setOpenId(null)} title={t('Close')} aria-label={t('Close')} data-testid="feed-reader-close">
                <img src={xIcon} alt="" width={12} height={12} />
              </button>
            </header>
            <h2 className={styles.readerTitle} data-testid="feed-reader-title">
              {open.title}
            </h2>
            {open.media !== null && open.media.type?.startsWith('video/') !== true && (
              /* An episode: its artwork, what the show says of it, and the one thing to do with it. Its notes follow as an article's text does. */
              <div className={styles.episode} data-testid="feed-episode">
                {open.imageUrl !== null && (
                  <img
                    className={styles.episodeArt}
                    src={open.imageUrl}
                    alt={open.title}
                    referrerPolicy="no-referrer"
                    onClick={zoomFrom}
                    data-zoomable=""
                    data-keeps-colour
                    data-testid="feed-episode-artwork"
                  />
                )}
                <div className={styles.episodeAbout}>
                  <p className={styles.episodeFacts} data-testid="feed-episode-facts">
                    {[
                      open.media.season !== null ? tf('Season {number}', { number: open.media.season }) : null,
                      open.media.episode !== null ? tf('Episode {number}', { number: open.media.episode }) : null,
                      open.media.durationSeconds !== null ? clock(open.media.durationSeconds) : null,
                      open.media.explicit === true ? t('Explicit') : null,
                    ]
                      .filter((fact) => fact !== null)
                      .join(' · ')}
                  </p>
                  <button
                    type="button"
                    className={styles.episodePlay}
                    onClick={() => playItem(open)}
                    aria-pressed={sounding(open)}
                    data-testid="feed-episode-play"
                    data-state={sounding(open) ? 'playing' : 'paused'}
                  >
                    {/* White on the accent in both themes, as the label is. */}
                    <img src={sounding(open) ? pauseIcon : playIcon} alt="" width={16} height={16} data-keeps-colour />
                    {sounding(open)
                      ? t('Pause')
                      : podcast.episode?.itemId === open.id
                        ? t('Play')
                        : open.position !== null && open.position > 0
                          ? tf('Resume from {time}', { time: clock(open.position) })
                          : t('Play episode')}
                  </button>
                </div>
              </div>
            )}
            {open.sensitive && unveiled !== open.id && (
              /* A post its server marks NSFW, read because the source asked for such posts: its pictures wait to be asked for. */
              <p className={styles.sourceNote} data-testid="feed-sensitive-note">
                {t('Marked sensitive by its server, so its pictures are hidden.')}{' '}
                <button type="button" className={styles.linkButton} onClick={() => setUnveiled(open.id)} data-testid="feed-sensitive-show">
                  {t('Show them')}
                </button>
              </p>
            )}
            {(open.media?.type?.startsWith('video/') === true || sources?.find((one) => one.id === open.sourceId)?.kind === 'PEERTUBE') && (
              /* Played here, from the video's own files; Watch on its server stays in the article below as the way out. */
              <div className={open.sensitive && unveiled !== open.id ? styles.veiled : undefined} data-testid="feed-video-frame">
                <FeedVideo
                  key={open.id}
                  itemId={open.id}
                  poster={posterOf(article?.html) ?? open.imageUrl}
                  autoPlay={videoStarts === open.id}
                  onFound={(found) => setVideoFor(found ? open.id : null)}
                />
              </div>
            )}
            <div className={styles.readerActions}>
              {(open.discussionUrl ?? open.link) !== null && (
                /* A Lemmy post's page is where it is - the link it points at is what the pane reads. */
                <a className={styles.original} href={open.discussionUrl ?? open.link ?? undefined} target="_blank" rel="noreferrer" data-testid="feed-open-original">
                  <img src={externalLinkIcon} alt="" width={14} height={14} />
                  {t('Open original')}
                </a>
              )}
              {speaks && (
                <>
                  <button
                    type="button"
                    className={styles.listen}
                    onClick={() => void listen('article', article?.text ?? open.summary ?? open.title)}
                    aria-pressed={heard('article') !== 'idle'}
                    title={heard('article') === 'idle' ? t('Read the article aloud') : t('Stop reading')}
                    data-testid="feed-listen"
                    data-state={heard('article')}
                  >
                    <img src={volumeIcon} alt="" width={14} height={14} />
                    {heard('article') === 'preparing' ? t('Getting ready…') : heard('article') === 'playing' ? t('Stop') : t('Listen')}
                  </button>
                  <button
                    type="button"
                    className={styles.listen}
                    onClick={() => {
                      if (answeredBy === '' && hearing?.what !== 'bulletin') {
                        setSummaryError(t('Choose a model or an agent to write the bulletin with.'));
                        return;
                      }
                      const id = open.id;
                      void listen('bulletin', () => summarizeFeedItem(id, answeredBy, language, false, 'BULLETIN'));
                    }}
                    aria-pressed={heard('bulletin') !== 'idle'}
                    title={
                      heard('bulletin') === 'idle'
                        ? t('The article retold as a radio news item by whoever is chosen to summarize, then read aloud')
                        : t('Stop reading')
                    }
                    data-testid="feed-listen-bulletin"
                    data-state={heard('bulletin')}
                  >
                    <img src={radioIcon} alt="" width={14} height={14} />
                    {heard('bulletin') === 'preparing' ? t('Writing the bulletin…') : heard('bulletin') === 'playing' ? t('Stop') : t('Bulletin')}
                  </button>
                </>
              )}
              <SummarizeControls
                testId="feed"
                depthTestId="feed-summary-depth"
                answeredBy={answeredBy}
                onAnswerer={choose}
                answerers={answerers}
                depth={depth}
                onDepth={chooseDepth}
                summarizing={summarizing}
                shown={summary !== null}
                onSummarize={() => void summarize(summary !== null)}
                depthHint={t('How long the summary is; the sparkle over the list summarizes at the same length')}
              />
              <button type="button" className={styles.linkButton} onClick={() => void toggleRead(open)} data-testid="feed-toggle-read">
                {open.read ? t('Mark as unread') : t('Mark as read')}
              </button>
            </div>
            {player !== null && (
              <SpeechPlayer
                key={player.key}
                testId="feed-player"
                workspaceId={workspaceId}
                chunking={chunking}
                words={player.words}
                label={player.what === 'bulletin' ? t('Bulletin') : t('Article')}
                writing={player.what === 'bulletin' ? t('Writing the bulletin…') : undefined}
                onState={(state) => setHearing((now) => (now?.what === player.what ? { what: player.what, state } : now))}
                onFailure={(reason) => setSummaryError(reason)}
                onClose={hush}
              />
            )}
            {summaryError !== null && (
              <p className={rail.error} role="alert" data-testid="feed-summary-error">
                {summaryError}
              </p>
            )}
            {summarizing && <SummaryPending testId="feed-summary" label={t('Summary')} />}
            {summary !== null && !summarizing && (
              <SummaryBox
                testId="feed-summary"
                label={t('Summary')}
                text={summary}
                listen={speaks ? { state: heard('summary'), onToggle: () => void listen('summary', summary) } : undefined}
                folded={summaryFolded}
                onFold={(folded) => {
                  setSummaryFolded(folded);
                  rememberSummaryFolded(folded);
                }}
              />
            )}
            {article === null && articleError === null && (
              <p className={rail.sidebarNote}>
                <Loader />
              </p>
            )}
            {articleError !== null && <p className={rail.error}>{articleError}</p>}
            {article !== null && article.problem !== null && (
              <p className={styles.sourceNote} data-testid="feed-article-problem">
                {t('The page could not be read, so this is what the feed itself says.')}
              </p>
            )}
            {article !== null && (
              /* Sanitized by the server: no script, style, iframe, form or event handler survives it. */
              <article
                className={[styles.article, videoFor === open.id ? styles.articleWithVideo : '', open.sensitive && unveiled !== open.id ? styles.veiled : ''].filter(Boolean).join(' ')}
                data-testid="feed-article"
                data-zoomable=""
                onClick={(event) => {
                  // A hidden picture clicked is shown, not opened: the first click is the asking.
                  if (open.sensitive && unveiled !== open.id && (event.target as HTMLElement).closest('img') !== null) {
                    event.preventDefault();
                    setUnveiled(open.id);
                    return;
                  }
                  zoomFrom(event);
                }}
                dangerouslySetInnerHTML={{ __html: article.html }}
              />
            )}
            <ToTop testId="feed-reader-top" />
          </aside>
        )}
      </div>

      <ImageZoom
        picture={zoom === null ? null : (zoom.pictures[zoom.at] ?? null)}
        onClose={() => setZoom(null)}
        onStep={zoom !== null && zoom.pictures.length > 1 ? (by) => setZoom((now) => (now === null ? now : { ...now, at: (now.at + by + now.pictures.length) % now.pictures.length })) : undefined}
        counter={zoom !== null && zoom.pictures.length > 1 ? `${zoom.at + 1} / ${zoom.pictures.length}` : undefined}
      />
      <AddFeedSourceDialog
        open={adding}
        recommended={addingRecommended}
        workspaceId={workspaceId}
        sources={sources ?? []}
        onClose={() => setAdding(false)}
        onDiscovered={async () => {
          await loadSources();
        }}
        onImported={async (added) => {
          setAdding(false);
          await loadSources();
          void readImported(added);
        }}
        listId={currentList !== null && currentList.mine ? currentList.id : null}
        into={landing === null ? null : { name: landing.name, shared: landing.shared }}
        onAdded={async (source, edit) => {
          setAdding(false);
          await loadSources();
          if (edit && source.workflowId !== null) {
            navigate(`/workspace/${workspaceId}/workflows/${source.workflowId}/editor`);
            return;
          }
          select(source.id);
        }}
      />
      <EditFeedListDialog
        list={editingList}
        sourceCount={editingList === null || sources === null || lists === null ? 0 : membersOf(editingList.id, sources, lists).filter((one) => one.owner === editingList.owner).length}
        onClose={() => setEditingList(null)}
        onSaved={async () => {
          setEditingList(null);
          await loadSources();
        }}
      />
      <ConfirmDialog
        subject={hidingMove?.source.name ?? null}
        kind="hideFeedSource"
        onClose={() => setHidingMove(null)}
        onConfirm={async () => {
          if (hidingMove === null) return;
          const held = hidingMove;
          setHidingMove(null);
          await moveSource(held.source.id, held.listId, true);
        }}
      />
      <EditFeedSourceDialog
        source={editing}
        onClose={() => setEditing(null)}
        onSaved={async () => {
          setEditing(null);
          await loadSources();
          await loadItems();
        }}
      />
      <ConfirmDialog
        subject={removing?.name ?? null}
        kind="removeFeedSource"
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (removing === null) return;
          await deleteFeedSource(removing.id);
          setRemoving(null);
          select(ALL);
          await loadSources();
        }}
      />
      <ConfirmDialog
        subject={removingList?.name ?? null}
        kind="removeFeedList"
        onClose={() => setRemovingList(null)}
        onConfirm={async () => {
          if (removingList === null) return;
          await deleteFeedList(removingList.id);
          setRemovingList(null);
          select(ALL);
          await loadSources();
        }}
      />
    </AppShell>
  );
}

/**
 * The types the list can be narrowed to, as its chips and each row's icon
 * show them. Which type an entry is, the server decides (`FeedItemType`), so
 * the list, its mark-all-read and its digest agree.
 */
const ITEM_TYPES: readonly FeedItemType[] = ['NEWS', 'AUDIO', 'VIDEO', 'IMAGE'];

/** A type's chip and row icon: its name, what it holds and its icon, in the reader's language. */
function typeShown(type: FeedItemType): { type: FeedItemType; label: string; hint: string; icon: string } {
  switch (type) {
    case 'AUDIO':
      return { type, label: t('Audio'), hint: t('Podcast episodes and other recordings'), icon: headphonesIcon };
    case 'VIDEO':
      return { type, label: t('Video'), hint: t('Videos: PeerTube, video posts and video enclosures'), icon: videoIcon };
    case 'IMAGE':
      return { type, label: t('Images'), hint: t('Photo posts, galleries and pictures with a caption'), icon: imageIcon };
    default:
      return { type, label: t('News'), hint: t('Articles and posts'), icon: newspaperIcon };
  }
}

/** A type as the address says it (`?type=video`); `all`, or anything else, is every type. */
function itemTypeOf(value: string): FeedItemType | null {
  return ITEM_TYPES.find((one) => one === value.toUpperCase()) ?? null;
}

/** Where the list's type filter is remembered, per browser; every type until chosen. */
const TYPE_KEY = 'orknux.feeds.type';

function rememberedType(): FeedItemType | null {
  try {
    return itemTypeOf(window.localStorage.getItem(TYPE_KEY) ?? '');
  } catch {
    return null;
  }
}

function rememberType(type: FeedItemType | null) {
  try {
    if (type === null) window.localStorage.removeItem(TYPE_KEY);
    else window.localStorage.setItem(TYPE_KEY, type);
  } catch {
    // Not remembered, then: the address still holds it for this visit.
  }
}

/** Where the choice to summarize every article as it opens is remembered, per browser; off until chosen. */
const AUTO_SUMMARIZE_KEY = 'orknux.feeds.autoSummarize';

function autoSummarizeBefore(): boolean {
  try {
    return window.localStorage.getItem(AUTO_SUMMARIZE_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberAutoSummarize(on: boolean) {
  try {
    if (on) window.localStorage.setItem(AUTO_SUMMARIZE_KEY, '1');
    else window.localStorage.removeItem(AUTO_SUMMARIZE_KEY);
  } catch {
    // Not remembered, then: it holds for this visit.
  }
}

/** Where the reading pane remembers that its summary was folded away, for every entry after. */
const SUMMARY_FOLDED_KEY = 'orknux.feeds.summaryFolded';

/** The icon a source is drawn with in the menu, by its kind; a Reddit source keeps the speech bubble it had. */
function iconOf(kind: FeedSource['kind']): string {
  switch (kind) {
    case 'RSS':
      return rssIcon;
    case 'SEARCH':
      return globeIcon;
    case 'MASTODON':
      return atIcon;
    case 'LEMMY':
      return usersIcon;
    case 'PIXELFED':
      return cameraIcon;
    case 'PEERTUBE':
      return videoIcon;
    case 'PIEFED':
      return pieIcon;
    case 'REDDIT':
      return messageIcon;
    default:
      return workflowIcon;
  }
}

/** The kinds whose entries are their pictures - a photo post, a video - and so show one beside their title in the list. */
const PICTURED: ReadonlySet<FeedSource['kind']> = new Set(['PIXELFED', 'PEERTUBE']);

/** Whether the person folded the summary last; storage that cannot be read (a private window, a policy) reads as open. */
function summaryFoldedBefore(): boolean {
  try {
    return window.localStorage.getItem(SUMMARY_FOLDED_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberSummaryFolded(folded: boolean) {
  try {
    if (folded) window.localStorage.setItem(SUMMARY_FOLDED_KEY, '1');
    else window.localStorage.removeItem(SUMMARY_FOLDED_KEY);
  } catch {
    // Not remembered, then: the fold still holds for this entry.
  }
}

/** The person's choice of how often this page updates itself; the default where none, or where storage cannot be read. */
function pageUpdateBefore(): number {
  try {
    const held = Number(window.localStorage.getItem(PAGE_UPDATE_KEY) ?? Number.NaN);
    return (PAGE_UPDATE_CHOICES as readonly number[]).includes(held) ? held : PAGE_UPDATE_DEFAULT;
  } catch {
    return PAGE_UPDATE_DEFAULT;
  }
}

/** A browser check's shortened interval, in seconds; null for everybody else. */
function pageUpdateSecondsOverride(): number | null {
  try {
    const held = Number(window.localStorage.getItem(PAGE_UPDATE_SECONDS_KEY) ?? Number.NaN);
    return Number.isFinite(held) && held > 0 ? held : null;
  } catch {
    return null;
  }
}

/** The site an address is on, as a person names it: its host without `www.`; null where it is not an address. */
/** The first picture an article carries - a video's large thumbnail - for the player to show before it plays. */
function posterOf(html: string | undefined): string | null {
  if (html === undefined) return null;
  const found = /<img[^>]*\ssrc="([^"]+)"/i.exec(html);
  return found === null ? null : found[1].replace(/&amp;/g, '&');
}

/** An episode's length as its row says it: how long, or how long is left where the person stopped part way. */
function lengthOf(item: FeedItem): string | null {
  const total = item.media?.durationSeconds ?? null;
  if (item.position !== null && item.position > 0) {
    return total !== null && total > item.position ? tf('{time} left', { time: clock(total - item.position) }) : tf('Stopped at {time}', { time: clock(item.position) });
  }
  return total === null ? null : clock(total);
}

function siteOf(link: string): string | null {
  try {
    const host = new URL(link).hostname;
    return host === '' ? null : host.replace(/^www\./i, '');
  } catch {
    return null;
  }
}

/** How far down a pane is before it offers the way back up. */
const TO_TOP_PX = 400;

/**
 * Back to the top of the pane it sits in - the list or the open article -
 * once that pane has been scrolled well down. It stays drawn and only fades,
 * so it holds its own parent rather than being handed one through a ref the
 * pane already gives to somebody else.
 */
function ToTop({ testId }: { testId: string }) {
  const me = useRef<HTMLButtonElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const box = me.current?.parentElement;
    if (box == null) return;
    const look = () => setShown(box.scrollTop > TO_TOP_PX);
    look();
    box.addEventListener('scroll', look, { passive: true });
    return () => box.removeEventListener('scroll', look);
  }, []);
  return (
    <button
      ref={me}
      type="button"
      className={`${styles.toTop} ${shown ? styles.toTopShown : ''}`}
      onClick={() => me.current?.parentElement?.scrollTo({ top: 0, behavior: 'smooth' })}
      title={t('Back to top')}
      aria-label={t('Back to top')}
      aria-hidden={!shown}
      tabIndex={shown ? 0 : -1}
      data-testid={testId}
      data-shown={shown}
    >
      <img src={arrowUpIcon} alt="" width={16} height={16} />
    </button>
  );
}

/**
 * Why the installation's feed policy stops a source, in the reader's language:
 * the administrator's note where the rule gives one - their words, as they
 * wrote them - else what the rule names. The entries it read stay readable.
 */
function blockedSaid(blocked: FeedSourceBlock): string {
  if (blocked.outcome === 'NOT_LISTED') {
    return tf("Blocked by the installation's feed policy: only the sources on its allow list may be read, and {what} is not on it.", { what: blocked.what });
  }
  if (blocked.note !== null) return tf("Blocked by the installation's feed policy: {note}", { note: blocked.note });
  return tf("Blocked by the installation's feed policy: {what} is on its block list.", { what: blocked.what });
}
