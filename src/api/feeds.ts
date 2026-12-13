import { graphql } from './client';

/**
 * Where a source's items come from (`FeedSourceKind`): an RSS or Atom address,
 * a workflow returning a list, a web search run on a schedule, a Mastodon
 * server's posts, a Lemmy community's, a Pixelfed hashtag's or account's photo
 * posts, a PeerTube server's videos, or a PieFed community's posts. REDDIT is no longer read: a source of
 * it an older server left keeps its items and says why as its `lastError`.
 */
export type FeedSourceKind = 'RSS' | 'WORKFLOW' | 'SEARCH' | 'MASTODON' | 'LEMMY' | 'PIXELFED' | 'PEERTUBE' | 'PIEFED' | 'REDDIT';

/** What a Mastodon source lists: a hashtag, an account's posts, or the server's local or federated timeline. */
export type FeedMastodonTimeline = 'TAG' | 'ACCOUNT' | 'LOCAL' | 'PUBLIC';

/** What a Mastodon source reads: a server (`mastodon.social`), a timeline, and the hashtag or account it needs. */
export interface FeedMastodonListing {
  instance: string;
  timeline: FeedMastodonTimeline;
  /** `#rust` or `@name@server` as typed; `rust` or `name@server` as the server answers it. Null on the timelines. */
  target: string | null;
}

/**
 * What a Pixelfed source reads: a Mastodon listing of TAG or ACCOUNT only - a
 * Pixelfed server shows its timelines to signed-in accounts alone.
 */
export type FeedPixelfedListing = FeedMastodonListing;

/** What a PeerTube source lists: a channel's videos, an account's, a tag's, or the server's own or trending ones. */
export type FeedPeertubeListingKind = 'CHANNEL' | 'ACCOUNT' | 'TAG' | 'LOCAL' | 'TRENDING';

/** What a PeerTube source reads: a server (`framatube.org`), what on it, and the channel, account or tag that needs one. */
export interface FeedPeertubeListing {
  instance: string;
  listing: FeedPeertubeListingKind;
  /** `name@server`, `@name@server` or `#linux` as typed; null on LOCAL and TRENDING. */
  target: string | null;
}

/** How a Lemmy or PieFed source orders its posts. */
export type FeedLemmySort =
  | 'HOT'
  | 'NEW'
  | 'TOP_DAY'
  | 'ACTIVE'
  | 'SCALED'
  | 'TOP_HOUR'
  | 'TOP_SIX_HOUR'
  | 'TOP_TWELVE_HOUR'
  | 'TOP_WEEK'
  | 'TOP_MONTH'
  | 'TOP_YEAR'
  | 'TOP_ALL';

/** What on its server a Lemmy or PieFed source reads; POPULAR, FEED and TOPIC are PieFed's alone. */
export type FeedLemmyReads = 'COMMUNITY' | 'LOCAL' | 'ALL' | 'POPULAR' | 'FEED' | 'TOPIC';

/**
 * What a Lemmy source reads: a server (`lemmy.world`), what on it - a
 * community on it or federated to it (`technology@lemmy.ml`), a PieFed feed or
 * topic by name, or a whole listing of the server, which takes no community -
 * the order, and whether posts the server marks NSFW are read too.
 */
export interface FeedLemmyListing {
  instance: string;
  community: string;
  sort: FeedLemmySort;
  reads: FeedLemmyReads;
  sensitive: boolean;
}

/** How often the server reads an RSS source again (`FeedUpdateEvery`); DEFAULT is the installation's `feed.fetch.minutes`. */
export type FeedUpdateEvery = 'DEFAULT' | 'MINUTES_15' | 'MINUTES_30' | 'HOUR' | 'HOURS_6' | 'DAY' | 'OFF';

export interface FeedSource {
  id: string;
  workspaceId: string;
  kind: FeedSourceKind;
  name: string;
  url: string | null;
  siteUrl: string | null;
  workflowId: string | null;
  workflowName: string | null;
  lastFetchedAt: string | null;
  lastError: string | null;
  itemCount: number;
  unreadCount: number;
  updateEvery: FeedUpdateEvery;
  /** A SEARCH source's query, and whether it asks for recent news only. */
  query: string | null;
  news: boolean;
  /** What a MASTODON, LEMMY, PIXELFED, PEERTUBE or PIEFED source reads; null on any other kind. */
  mastodon: FeedMastodonListing | null;
  lemmy: FeedLemmyListing | null;
  pixelfed: FeedPixelfedListing | null;
  peertube: FeedPeertubeListing | null;
  /** A PieFed source reads a community, as a Lemmy one does. */
  piefed: FeedLemmyListing | null;
  /** What DEFAULT means on this installation, in minutes. */
  defaultUpdateMinutes: number;
  /** Whether everybody in the workspace sees it; false, only the person who added it. */
  shared: boolean;
  /** Who added it, as they sign in. */
  owner: string;
  /** Whether the person looking may change or remove it. */
  canEdit: boolean;
  /** Which of the person's lists it sits in; null for somebody else's shared source they have not placed. */
  listId: string | null;
  /** Whether it reads as a podcast: half or more of its items carry audio. */
  podcast: boolean;
  /** Set where the installation's feed policy stops it being read (Admin Settings → Feed sources); its entries stay readable. */
  blocked: FeedSourceBlock | null;
}

/** Why the installation's feed policy stops a source: the rule's note where it gives one, else what the rule names. */
export interface FeedSourceBlock {
  outcome: 'BLOCKED' | 'NOT_LISTED';
  what: string;
  note: string | null;
  /** The sentence, in English. */
  message: string;
}

/** One of a person's own lists of sources: a folder in the sidebar. */
export interface FeedList {
  id: string;
  name: string;
  /** The one named after them, holding every source of theirs not placed in another. */
  isDefault: boolean;
  collapsed: boolean;
  /** Whether everybody in the workspace sees it; its owner's sources in it are as visible as it is. */
  shared: boolean;
  /** Whose it is, as they sign in and as they are called. */
  owner: string;
  ownerName: string;
  /** Whether it is the person's own. */
  mine: boolean;
  /** Whether the person may rename, share or remove it. */
  canEdit: boolean;
  /** The sources in it the person may read. */
  sourceIds: string[];
}

export interface FeedItem {
  id: string;
  sourceId: string;
  sourceName: string;
  title: string;
  link: string | null;
  summary: string | null;
  author: string | null;
  imageUrl: string | null;
  publishedAt: string;
  read: boolean;
  bookmarked: boolean;
  /** Where it is discussed, where that is not `link`: a Lemmy post's page, which Open original goes to; a Mastodon post's own address. */
  discussionUrl: string | null;
  /** A post's score - a Lemmy post's votes, a Mastodon post's boosts and favourites - and how many replies it has, as last read. */
  points: number | null;
  commentCount: number | null;
  /** A podcast episode's audio; null on every entry that carries none. */
  media: FeedMedia | null;
  /** Where the person stopped in the episode, in seconds; null where they never played it or finished it. */
  position: number | null;
  /** Whether its server marks it NSFW: its pictures are hidden until asked. */
  sensitive: boolean;
  /** What it is to look at, as the server decides it: what the list's type filter chooses by and the icon on its row says. */
  type: FeedItemType;
}

/**
 * What an entry is to look at: an audio enclosure is AUDIO; a video
 * enclosure, a PeerTube video or a fediverse video post VIDEO; a photo post,
 * a gallery or a picture with only a caption IMAGE; everything else NEWS.
 */
export type FeedItemType = 'NEWS' | 'AUDIO' | 'VIDEO' | 'IMAGE';

/** A podcast episode's audio, played by the browser straight from the show's address. */
export interface FeedMedia {
  url: string;
  type: string | null;
  bytes: number | null;
  durationSeconds: number | null;
  episode: number | null;
  season: number | null;
  explicit: boolean | null;
}

export interface FeedItemPage {
  items: FeedItem[];
  page: number;
  size: number;
  hasMore: boolean;
}

/** What the reading pane draws: HTML the server sanitized, and where it came from. */
export interface FeedArticle {
  html: string;
  text: string;
  fromFeed: boolean;
  problem: string | null;
}

export interface FeedPreview {
  url: string;
  title: string | null;
  siteUrl: string | null;
  titles: string[];
}

export interface FeedWorkflow {
  workflowId: string;
  name: string;
  returnsOutput: boolean;
}

const SOURCE_FIELDS = 'id workspaceId kind name url siteUrl workflowId workflowName lastFetchedAt lastError itemCount unreadCount updateEvery defaultUpdateMinutes query news mastodon { instance timeline target } lemmy { instance community sort reads sensitive } pixelfed { instance timeline target } peertube { instance listing target } piefed { instance community sort reads sensitive } shared owner canEdit listId podcast blocked { outcome what note message }';
/**
 * An entry as the page holds it: the podcast fields said as null where an
 * answer left them out - a check's canned entries, written before there were
 * podcasts - so `media !== null` means an episode and nothing else.
 */
/** A source as the page holds it: `blocked` said as null where an answer carries none (a canned answer, an older server). */
function sourceOf(source: FeedSource): FeedSource {
  return { ...source, blocked: source.blocked ?? null };
}

function itemOf(item: FeedItem): FeedItem {
  return { ...item, media: item.media ?? null, position: item.position ?? null, type: item.type ?? 'NEWS' };
}

const ITEM_FIELDS =
  'id sourceId sourceName title link summary author imageUrl publishedAt read bookmarked discussionUrl points commentCount media { url type bytes durationSeconds episode season explicit } position sensitive type';

export async function fetchFeedSources(workspaceId: string): Promise<FeedSource[]> {
  const data = await graphql<{ feedSources: FeedSource[] }>(
    `query FeedSources($workspaceId: ID!) { feedSources(workspaceId: $workspaceId) { ${SOURCE_FIELDS} } }`,
    { workspaceId },
  );
  return data.feedSources.map(sourceOf);
}

/** A page of the list, newest first; `query` keeps the items holding every one of its words. */
export async function fetchFeedItems(
  workspaceId: string,
  sourceId: string | null,
  page: number,
  size: number,
  query = '',
  /** The sources of one list, read together; left out, every source the person sees. */
  sourceIds: string[] | null = null,
  /** Only the entries of one type; left out, every type. */
  type: FeedItemType | null = null,
  /** Only what this person pinned (bookmarked), with every other filter still applied. */
  pinned = false,
): Promise<FeedItemPage> {
  // Asked only when on, so a server from before the filter still answers every other list.
  const data = pinned
    ? await graphql<{ feedItems: FeedItemPage }>(
        `query FeedItems($workspaceId: ID!, $sourceId: ID, $page: Int, $size: Int, $query: String, $sourceIds: [ID!], $type: FeedItemType) {
           feedItems(workspaceId: $workspaceId, sourceId: $sourceId, page: $page, size: $size, query: $query, sourceIds: $sourceIds, type: $type, bookmarked: true) { items { ${ITEM_FIELDS} } page size hasMore } }`,
        { workspaceId, sourceId, page, size, query: query === '' ? null : query, sourceIds, type },
      )
    : await graphql<{ feedItems: FeedItemPage }>(
        `query FeedItems($workspaceId: ID!, $sourceId: ID, $page: Int, $size: Int, $query: String, $sourceIds: [ID!], $type: FeedItemType) {
           feedItems(workspaceId: $workspaceId, sourceId: $sourceId, page: $page, size: $size, query: $query, sourceIds: $sourceIds, type: $type) { items { ${ITEM_FIELDS} } page size hasMore } }`,
        { workspaceId, sourceId, page, size, query: query === '' ? null : query, sourceIds, type },
      );
  return { ...data.feedItems, items: data.feedItems.items.map(itemOf) };
}

export async function fetchFeedArticle(itemId: string): Promise<FeedArticle> {
  const data = await graphql<{ feedArticle: FeedArticle }>(
    `query FeedArticle($itemId: ID!) { feedArticle(itemId: $itemId) { html text fromFeed problem } }`,
    { itemId },
  );
  return data.feedArticle;
}

export async function previewFeed(workspaceId: string, url: string): Promise<FeedPreview> {
  const data = await graphql<{ feedPreview: FeedPreview }>(
    `query FeedPreview($workspaceId: ID!, $url: String!) { feedPreview(workspaceId: $workspaceId, url: $url) { url title siteUrl titles } }`,
    { workspaceId, url },
  );
  return data.feedPreview;
}

export async function fetchFeedWorkflows(workspaceId: string): Promise<FeedWorkflow[]> {
  const data = await graphql<{ feedWorkflows: FeedWorkflow[] }>(
    `query FeedWorkflows($workspaceId: ID!) { feedWorkflows(workspaceId: $workspaceId) { workflowId name returnsOutput } }`,
    { workspaceId },
  );
  return data.feedWorkflows;
}

export async function addFeedSource(input: {
  workspaceId: string;
  kind: FeedSourceKind;
  name?: string | null;
  url?: string | null;
  workflowId?: string | null;
  query?: string | null;
  news?: boolean | null;
  mastodon?: FeedMastodonListing | null;
  lemmy?: FeedLemmyListing | null;
  pixelfed?: FeedPixelfedListing | null;
  peertube?: FeedPeertubeListing | null;
  piefed?: FeedLemmyListing | null;
  /** The person's list it goes in, whose visibility it takes; left out, their default list. */
  listId?: string | null;
}): Promise<FeedSource> {
  const data = await graphql<{ addFeedSource: FeedSource }>(
    `mutation AddFeedSource($input: AddFeedSourceInput!) { addFeedSource(input: $input) { ${SOURCE_FIELDS} } }`,
    { input },
  );
  return sourceOf(data.addFeedSource);
}

export async function renameFeedSource(id: string, name: string): Promise<FeedSource> {
  const data = await graphql<{ renameFeedSource: FeedSource }>(
    `mutation RenameFeedSource($id: ID!, $name: String!) { renameFeedSource(id: $id, name: $name) { ${SOURCE_FIELDS} } }`,
    { id, name },
  );
  return sourceOf(data.renameFeedSource);
}

export async function deleteFeedSource(id: string): Promise<void> {
  await graphql(`mutation DeleteFeedSource($id: ID!) { deleteFeedSource(id: $id) }`, { id });
}

export async function refreshFeedSource(id: string): Promise<FeedSource> {
  const data = await graphql<{ refreshFeedSource: FeedSource }>(
    `mutation RefreshFeedSource($id: ID!) { refreshFeedSource(id: $id) { ${SOURCE_FIELDS} } }`,
    { id },
  );
  return sourceOf(data.refreshFeedSource);
}

export async function refreshFeeds(workspaceId: string): Promise<FeedSource[]> {
  const data = await graphql<{ refreshFeeds: FeedSource[] }>(
    `mutation RefreshFeeds($workspaceId: ID!) { refreshFeeds(workspaceId: $workspaceId) { ${SOURCE_FIELDS} } }`,
    { workspaceId },
  );
  return data.refreshFeeds.map(sourceOf);
}

export async function markFeedItemRead(id: string, read: boolean): Promise<FeedItem> {
  const data = await graphql<{ markFeedItemRead: FeedItem }>(
    `mutation MarkFeedItemRead($id: ID!, $read: Boolean!) { markFeedItemRead(id: $id, read: $read) { ${ITEM_FIELDS} } }`,
    { id, read },
  );
  return itemOf(data.markFeedItemRead);
}

export async function markFeedRead(
  workspaceId: string,
  sourceId: string | null,
  sourceIds: string[] | null = null,
  /** Only the entries of one type, as the list being looked at shows them. */
  type: FeedItemType | null = null,
): Promise<number> {
  const data = await graphql<{ markFeedRead: number }>(
    `mutation MarkFeedRead($workspaceId: ID!, $sourceId: ID, $sourceIds: [ID!], $type: FeedItemType) { markFeedRead(workspaceId: $workspaceId, sourceId: $sourceId, sourceIds: $sourceIds, type: $type) }`,
    { workspaceId, sourceId, sourceIds, type },
  );
  return data.markFeedRead;
}

const LIST_FIELDS = 'id name isDefault collapsed shared owner ownerName mine canEdit sourceIds';

/** The person's own lists, the default one - named after them, made the first time - first. */
export async function fetchFeedLists(workspaceId: string): Promise<FeedList[]> {
  const data = await graphql<{ feedLists: FeedList[] }>(
    `query FeedLists($workspaceId: ID!) { feedLists(workspaceId: $workspaceId) { ${LIST_FIELDS} } }`,
    { workspaceId },
  );
  return data.feedLists;
}

export async function createFeedList(workspaceId: string, name: string): Promise<FeedList> {
  const data = await graphql<{ createFeedList: FeedList }>(
    `mutation CreateFeedList($workspaceId: ID!, $name: String!) { createFeedList(workspaceId: $workspaceId, name: $name) { ${LIST_FIELDS} } }`,
    { workspaceId, name },
  );
  return data.createFeedList;
}

/** Renames a list, folds or unfolds it; what is left out stays. */
/** Renames a list, folds or unfolds it, shares it or makes it private - its owner's sources in it with it; what is left out stays. */
export async function updateFeedList(id: string, changes: { name?: string | null; collapsed?: boolean | null; shared?: boolean | null }): Promise<FeedList> {
  const data = await graphql<{ updateFeedList: FeedList }>(
    `mutation UpdateFeedList($id: ID!, $name: String, $collapsed: Boolean, $shared: Boolean) { updateFeedList(id: $id, name: $name, collapsed: $collapsed, shared: $shared) { ${LIST_FIELDS} } }`,
    { id, name: changes.name ?? null, collapsed: changes.collapsed ?? null, shared: changes.shared ?? null },
  );
  return data.updateFeedList;
}

export async function deleteFeedList(id: string): Promise<void> {
  await graphql(`mutation DeleteFeedList($id: ID!) { deleteFeedList(id: $id) }`, { id });
}

/** Puts a source in one of the person's lists, or - null - back where it sits unplaced. */
export async function moveFeedSource(sourceId: string, listId: string | null): Promise<FeedSource> {
  const data = await graphql<{ moveFeedSource: FeedSource }>(
    `mutation MoveFeedSource($sourceId: ID!, $listId: ID) { moveFeedSource(sourceId: $sourceId, listId: $listId) { ${SOURCE_FIELDS} } }`,
    { sourceId, listId },
  );
  return sourceOf(data.moveFeedSource);
}

/** One file a video plays from in the reading pane; height 0 where unknown (an RSS enclosure). */
export interface FeedVideoFile {
  url: string;
  height: number;
  label: string;
  type: string;
}

/** The files an entry's video can be played from here, largest first; empty where there is nothing to play. */
export async function fetchFeedVideo(itemId: string): Promise<FeedVideoFile[]> {
  const data = await graphql<{ feedVideo: FeedVideoFile[] }>(
    `query FeedVideo($itemId: ID!) { feedVideo(itemId: $itemId) { url height label type } }`,
    { itemId },
  );
  return data.feedVideo;
}

/** Where the person stopped in an episode; finished, it is marked read and the place forgotten. */
export async function saveFeedEpisodePosition(id: string, seconds: number, finished = false): Promise<FeedItem> {
  const data = await graphql<{ saveFeedEpisodePosition: FeedItem }>(
    `mutation SaveFeedEpisodePosition($id: ID!, $seconds: Int!, $finished: Boolean) { saveFeedEpisodePosition(id: $id, seconds: $seconds, finished: $finished) { ${ITEM_FIELDS} } }`,
    { id, seconds: Math.max(0, Math.round(seconds)), finished },
  );
  return itemOf(data.saveFeedEpisodePosition);
}

export async function bookmarkFeedItem(id: string, bookmarked: boolean): Promise<FeedItem> {
  const data = await graphql<{ bookmarkFeedItem: FeedItem }>(
    `mutation BookmarkFeedItem($id: ID!, $bookmarked: Boolean!) { bookmarkFeedItem(id: $id, bookmarked: $bookmarked) { ${ITEM_FIELDS} } }`,
    { id, bookmarked },
  );
  return itemOf(data.bookmarkFeedItem);
}

export async function createFeedWorkflow(workspaceId: string, name: string, topic: string | null): Promise<FeedSource> {
  const data = await graphql<{ createFeedWorkflow: FeedSource }>(
    `mutation CreateFeedWorkflow($workspaceId: ID!, $name: String!, $topic: String) {
       createFeedWorkflow(workspaceId: $workspaceId, name: $name, topic: $topic) { ${SOURCE_FIELDS} } }`,
    { workspaceId, name, topic },
  );
  return sourceOf(data.createFeedWorkflow);
}
/** How long a summary is; BULLETIN is the article retold to be heard, which Listen as a bulletin reads aloud. */
export type FeedSummaryDepth = 'GIST' | 'BRIEF' | 'DETAILED' | 'BULLETIN';

/** The summary kept for an item by this answerer in this language at this depth, or null where none was asked for. */
export async function fetchFeedSummary(itemId: string, answeredBy: string, language: string, depth: FeedSummaryDepth): Promise<string | null> {
  const data = await graphql<{ feedSummary: string | null }>(
    `query FeedSummary($itemId: ID!, $answeredBy: String!, $language: String!, $depth: FeedSummaryDepth) {
       feedSummary(itemId: $itemId, answeredBy: $answeredBy, language: $language, depth: $depth) }`,
    { itemId, answeredBy, language, depth },
  );
  return data.feedSummary;
}

export async function summarizeFeedItem(itemId: string, answeredBy: string, language: string, again: boolean, depth: FeedSummaryDepth): Promise<string> {
  const data = await graphql<{ summarizeFeedItem: string }>(
    `mutation SummarizeFeedItem($itemId: ID!, $answeredBy: String!, $language: String!, $again: Boolean, $depth: FeedSummaryDepth) {
       summarizeFeedItem(itemId: $itemId, answeredBy: $answeredBy, language: $language, again: $again, depth: $depth) }`,
    { itemId, answeredBy, language, again, depth },
  );
  return data.summarizeFeedItem;
}

export async function summarizeFeedItems(
  workspaceId: string,
  itemIds: string[],
  answeredBy: string,
  language: string,
  depth: FeedSummaryDepth,
): Promise<string> {
  const data = await graphql<{ summarizeFeedItems: string }>(
    `mutation SummarizeFeedItems($workspaceId: ID!, $itemIds: [ID!]!, $answeredBy: String!, $language: String!, $depth: FeedSummaryDepth) {
       summarizeFeedItems(workspaceId: $workspaceId, itemIds: $itemIds, answeredBy: $answeredBy, language: $language, depth: $depth) }`,
    { workspaceId, itemIds, answeredBy, language, depth },
  );
  return data.summarizeFeedItems;
}

/** The age a row shows at its right edge: "31min", "1h", "16h", "3d" - the picture's short form, not a sentence. */
export function shortAge(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const minutes = Math.max(0, Math.floor((now - then) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo`;
  return `${Math.floor(days / 365)}y`;
}

/** Discover's directory of known feeds: orknux.ai's, or the copy the server brings (`FeedCatalog`). */
export interface FeedCatalog {
  version: number;
  updatedAt: string;
  attribution: string;
  license: string;
  groups: FeedCatalogGroup[];
}

export interface FeedCatalogGroup {
  key: string;
  name: string;
  categories: FeedCatalogCategory[];
}

export interface FeedCatalogCategory {
  key: string;
  name: string;
  feeds: FeedCatalogEntry[];
}

export interface FeedCatalogEntry {
  title: string;
  url: string;
  description: string | null;
  language: string | null;
}

/** Why an OPML feed would not be added (`FeedOpmlSkipReason`). */
export type FeedOpmlSkipReason = 'ALREADY_A_SOURCE' | 'DUPLICATE' | 'INVALID_ADDRESS' | 'BLOCKED';

export interface FeedOpmlEntry {
  title: string;
  url: string;
  siteUrl: string | null;
  category: string | null;
  added: boolean;
  problem: FeedOpmlSkipReason | null;
}

export interface FeedOpmlImport {
  added: FeedSource[];
  skipped: { title: string; url: string; reason: FeedOpmlSkipReason }[];
}

export async function fetchFeedCatalog(workspaceId: string): Promise<FeedCatalog> {
  const data = await graphql<{ feedCatalog: FeedCatalog }>(
    `query FeedCatalog($workspaceId: ID!) {
       feedCatalog(workspaceId: $workspaceId) { version updatedAt attribution license
         groups { key name categories { key name feeds { title url description language } } } } }`,
    { workspaceId },
  );
  return data.feedCatalog;
}

/** A feed of the directory sharing a topic or country with the workspace's own, and which of them led to it. */
export interface FeedRecommendation {
  title: string;
  url: string;
  description: string | null;
  language: string | null;
  category: string;
  /** The workspace's sources that led here, by name. */
  because: string[];
}

/** Feeds to follow next, most-led-to first; empty where there is nothing to go on or the directory cannot be had. */
export async function fetchFeedRecommendations(workspaceId: string, limit?: number): Promise<FeedRecommendation[]> {
  const data = await graphql<{ feedRecommendations: FeedRecommendation[] }>(
    `query FeedRecommendations($workspaceId: ID!, $limit: Int) {
       feedRecommendations(workspaceId: $workspaceId, limit: $limit) { title url description language category because } }`,
    { workspaceId, limit: limit ?? null },
  );
  return data.feedRecommendations;
}

/** What an OPML file lists, each marked as an import would treat it; nothing is kept. */
export async function readFeedOpml(workspaceId: string, opml: string): Promise<FeedOpmlEntry[]> {
  const data = await graphql<{ feedOpml: FeedOpmlEntry[] }>(
    `query FeedOpml($workspaceId: ID!, $opml: String!) { feedOpml(workspaceId: $workspaceId, opml: $opml) { title url siteUrl category added problem } }`,
    { workspaceId, opml },
  );
  return data.feedOpml;
}

/** Adds the chosen feeds of an OPML file as RSS sources; none are fetched yet. */
export async function importFeedOpml(workspaceId: string, opml: string, urls: string[]): Promise<FeedOpmlImport> {
  const data = await graphql<{ importFeedOpml: FeedOpmlImport }>(
    `mutation ImportFeedOpml($workspaceId: ID!, $opml: String!, $urls: [String!]) {
       importFeedOpml(workspaceId: $workspaceId, opml: $opml, urls: $urls) { added { ${SOURCE_FIELDS} } skipped { title url reason } } }`,
    { workspaceId, opml, urls },
  );
  return { ...data.importFeedOpml, added: data.importFeedOpml.added.map(sourceOf) };
}

/** The workspace's RSS sources as an OPML file's text. */
export async function exportFeedOpml(workspaceId: string): Promise<string> {
  const data = await graphql<{ feedOpmlExport: string }>(`query FeedOpmlExport($workspaceId: ID!) { feedOpmlExport(workspaceId: $workspaceId) }`, { workspaceId });
  return data.feedOpmlExport;
}

/**
 * An address as Discover compares it with the sources already kept: no scheme,
 * no `www.`, no trailing slash, the host in lower case - so a feed kept as
 * https after a redirect from http still shows as added.
 */
export function sameFeedAddress(url: string): string {
  const trimmed = url.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '');
  const slash = trimmed.indexOf('/');
  return slash < 0 ? trimmed.toLowerCase() : trimmed.slice(0, slash).toLowerCase() + trimmed.slice(slash);
}

/** Changes a source's name, its address, or both; a new address is read first, and the items held are kept. */
export async function updateFeedSource(
  id: string,
  changes: {
    name?: string | null;
    url?: string | null;
    updateEvery?: FeedUpdateEvery | null;
    query?: string | null;
    news?: boolean | null;
    mastodon?: FeedMastodonListing | null;
    lemmy?: FeedLemmyListing | null;
    pixelfed?: FeedPixelfedListing | null;
    peertube?: FeedPeertubeListing | null;
    piefed?: FeedLemmyListing | null;
  },
): Promise<FeedSource> {
  const data = await graphql<{ updateFeedSource: FeedSource }>(
    `mutation UpdateFeedSource($id: ID!, $name: String, $url: String, $updateEvery: FeedUpdateEvery, $query: String, $news: Boolean, $mastodon: MastodonSourceInput, $lemmy: LemmySourceInput, $pixelfed: PixelfedSourceInput, $peertube: PeertubeSourceInput, $piefed: LemmySourceInput) {
       updateFeedSource(id: $id, name: $name, url: $url, updateEvery: $updateEvery, query: $query, news: $news, mastodon: $mastodon, lemmy: $lemmy, pixelfed: $pixelfed, peertube: $peertube, piefed: $piefed) { ${SOURCE_FIELDS} } }`,
    {
      id,
      name: changes.name ?? null,
      url: changes.url ?? null,
      updateEvery: changes.updateEvery ?? null,
      query: changes.query ?? null,
      news: changes.news ?? null,
      mastodon: changes.mastodon ?? null,
      lemmy: changes.lemmy ?? null,
      pixelfed: changes.pixelfed ?? null,
      peertube: changes.peertube ?? null,
      piefed: changes.piefed ?? null,
    },
  );
  return sourceOf(data.updateFeedSource);
}

/** A span of minutes as the interface says it: "15 min", "6 h", "1 d". */
export function minutesSaid(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440} d`;
  if (minutes % 60 === 0) return `${minutes / 60} h`;
  return `${minutes} min`;
}

/** One result a web search source would turn into an item. */
export interface FeedSearchResult {
  title: string;
  url: string;
  snippet: string | null;
  publishedAt: string | null;
}

/** Whether the workspace has a web search set up - an engine and a key it can read. */
export async function fetchFeedSearchConfigured(workspaceId: string): Promise<boolean> {
  const data = await graphql<{ feedSearchConfigured: boolean }>(`query FeedSearchConfigured($workspaceId: ID!) { feedSearchConfigured(workspaceId: $workspaceId) }`, { workspaceId });
  return data.feedSearchConfigured;
}

/** What a query finds now, as a web search source would read it; nothing is kept. */
export async function previewFeedSearch(workspaceId: string, query: string, news: boolean): Promise<FeedSearchResult[]> {
  const data = await graphql<{ feedSearchPreview: FeedSearchResult[] }>(
    `query FeedSearchPreview($workspaceId: ID!, $query: String!, $news: Boolean) {
       feedSearchPreview(workspaceId: $workspaceId, query: $query, news: $news) { title url snippet publishedAt } }`,
    { workspaceId, query, news },
  );
  return data.feedSearchPreview;
}

/** What a Mastodon listing finds now, as a Mastodon source would start; nothing is kept. */
export async function previewFeedMastodon(workspaceId: string, mastodon: FeedMastodonListing): Promise<FeedSearchResult[]> {
  const data = await graphql<{ feedMastodonPreview: FeedSearchResult[] }>(
    `query FeedMastodonPreview($workspaceId: ID!, $mastodon: MastodonSourceInput!) {
       feedMastodonPreview(workspaceId: $workspaceId, mastodon: $mastodon) { title url snippet publishedAt } }`,
    { workspaceId, mastodon },
  );
  return data.feedMastodonPreview;
}

/** What a PieFed community lists now, as a PieFed source would start; nothing is kept. */
export async function previewFeedPiefed(workspaceId: string, piefed: FeedLemmyListing): Promise<FeedSearchResult[]> {
  const data = await graphql<{ feedPiefedPreview: FeedSearchResult[] }>(
    `query FeedPiefedPreview($workspaceId: ID!, $piefed: LemmySourceInput!) {
       feedPiefedPreview(workspaceId: $workspaceId, piefed: $piefed) { title url snippet publishedAt } }`,
    { workspaceId, piefed },
  );
  return data.feedPiefedPreview;
}

/** What a Lemmy community lists now, as a Lemmy source would start; nothing is kept. */
export async function previewFeedLemmy(workspaceId: string, lemmy: FeedLemmyListing): Promise<FeedSearchResult[]> {
  const data = await graphql<{ feedLemmyPreview: FeedSearchResult[] }>(
    `query FeedLemmyPreview($workspaceId: ID!, $lemmy: LemmySourceInput!) {
       feedLemmyPreview(workspaceId: $workspaceId, lemmy: $lemmy) { title url snippet publishedAt } }`,
    { workspaceId, lemmy },
  );
  return data.feedLemmyPreview;
}

/** What a Pixelfed hashtag or account finds now, as a Pixelfed source would start; nothing is kept. */
export async function previewFeedPixelfed(workspaceId: string, pixelfed: FeedPixelfedListing): Promise<FeedSearchResult[]> {
  const data = await graphql<{ feedPixelfedPreview: FeedSearchResult[] }>(
    `query FeedPixelfedPreview($workspaceId: ID!, $pixelfed: PixelfedSourceInput!) {
       feedPixelfedPreview(workspaceId: $workspaceId, pixelfed: $pixelfed) { title url snippet publishedAt } }`,
    { workspaceId, pixelfed },
  );
  return data.feedPixelfedPreview;
}

/** What a PeerTube listing finds now, as a PeerTube source would start; nothing is kept. */
export async function previewFeedPeertube(workspaceId: string, peertube: FeedPeertubeListing): Promise<FeedSearchResult[]> {
  const data = await graphql<{ feedPeertubePreview: FeedSearchResult[] }>(
    `query FeedPeertubePreview($workspaceId: ID!, $peertube: PeertubeSourceInput!) {
       feedPeertubePreview(workspaceId: $workspaceId, peertube: $peertube) { title url snippet publishedAt } }`,
    { workspaceId, peertube },
  );
  return data.feedPeertubePreview;
}

/** What a field of the Add a source dialog asks a server to suggest. */
export type FeedFediverseSuggestionWhat = 'COMMUNITY' | 'HASHTAG' | 'ACCOUNT' | 'CHANNEL' | 'FEED' | 'TOPIC';

/** Which kind of server a field asks, where the same field is asked differently; left out, Lemmy's or Mastodon's. */
export type FeedFediverseSuggestionKind = 'PIXELFED' | 'PEERTUBE' | 'PIEFED';

/** One row a Lemmy community, hashtag or account field offers. */
export interface FeedFediverseSuggestion {
  /** Exactly what picking it puts in the field: `technology`, `linux@lemmy.ml`, `rust`, `name@server`. */
  value: string;
  /** A community's title or an account's display name, where that says more than `value`. */
  title: string | null;
  /** A community's subscribers or an account's followers. */
  followers: number | null;
  /** How many posts carried a hashtag over the past week. */
  uses: number | null;
  /** How many videos carry a PeerTube tag. */
  videos: number | null;
  /** The server the row was found on where it is not the one asked: a hashtag only the hashtag server knows. */
  elsewhere: string | null;
}

/**
 * What a Lemmy, Mastodon, Pixelfed or PeerTube server suggests for what has been typed so far. A
 * server that cannot be reached or says no answers an empty list, never an
 * error, since this is asked as somebody types.
 */
export async function suggestFeedFediverse(
  workspaceId: string,
  what: FeedFediverseSuggestionWhat,
  instance: string,
  prefix: string,
  kind: FeedFediverseSuggestionKind | null = null,
  /** Whether communities and feeds the server marks NSFW are offered too, as a source reading such posts asks. */
  sensitive = false,
): Promise<FeedFediverseSuggestion[]> {
  const data = await graphql<{ feedFediverseSuggestions: FeedFediverseSuggestion[] }>(
    `query FeedFediverseSuggestions($workspaceId: ID!, $what: FeedFediverseSuggestionWhat!, $instance: String!, $prefix: String, $kind: FeedSourceKind, $sensitive: Boolean) {
       feedFediverseSuggestions(workspaceId: $workspaceId, what: $what, instance: $instance, prefix: $prefix, kind: $kind, sensitive: $sensitive) { value title followers uses videos elsewhere } }`,
    { workspaceId, what, instance, prefix, kind, sensitive },
  );
  return data.feedFediverseSuggestions;
}
