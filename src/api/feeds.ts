import { graphql } from './client';

/** Where a source's items come from: an RSS or Atom address, a workflow returning a list, or a web search run on a schedule (`FeedSourceKind`). */
export type FeedSourceKind = 'RSS' | 'WORKFLOW' | 'SEARCH' | 'REDDIT';

/** Which posts a Reddit source lists, and the range a TOP listing covers. */
export type FeedRedditSort = 'HOT' | 'NEW' | 'TOP';
export type FeedRedditTime = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR' | 'ALL';

/** What a Reddit source reads: `r/name` or `u/name` (or a reddit.com address, when sent), a search, the sort, its range, NSFW. */
export interface FeedRedditListing {
  target: string | null;
  query: string | null;
  sort: FeedRedditSort | null;
  time: FeedRedditTime | null;
  nsfw: boolean | null;
  /** The Reddit connection it reads with; null where none was chosen, which reads with the workspace's first. */
  connectionId?: string | null;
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
  /** What a REDDIT source reads; null on any other kind. */
  reddit: FeedRedditListing | null;
  /** What DEFAULT means on this installation, in minutes. */
  defaultUpdateMinutes: number;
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
  /** Where it is discussed, where that is not `link`: a Reddit post's thread, which Open original goes to. */
  discussionUrl: string | null;
  /** A Reddit post's score and comment count, as last read. */
  points: number | null;
  commentCount: number | null;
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

const SOURCE_FIELDS = 'id workspaceId kind name url siteUrl workflowId workflowName lastFetchedAt lastError itemCount unreadCount updateEvery defaultUpdateMinutes query news reddit { target query sort time nsfw connectionId }';
const ITEM_FIELDS = 'id sourceId sourceName title link summary author imageUrl publishedAt read bookmarked discussionUrl points commentCount';

export async function fetchFeedSources(workspaceId: string): Promise<FeedSource[]> {
  const data = await graphql<{ feedSources: FeedSource[] }>(
    `query FeedSources($workspaceId: ID!) { feedSources(workspaceId: $workspaceId) { ${SOURCE_FIELDS} } }`,
    { workspaceId },
  );
  return data.feedSources;
}

/** A page of the list, newest first; `query` keeps the items holding every one of its words. */
export async function fetchFeedItems(workspaceId: string, sourceId: string | null, page: number, size: number, query = ''): Promise<FeedItemPage> {
  const data = await graphql<{ feedItems: FeedItemPage }>(
    `query FeedItems($workspaceId: ID!, $sourceId: ID, $page: Int, $size: Int, $query: String) {
       feedItems(workspaceId: $workspaceId, sourceId: $sourceId, page: $page, size: $size, query: $query) { items { ${ITEM_FIELDS} } page size hasMore } }`,
    { workspaceId, sourceId, page, size, query: query === '' ? null : query },
  );
  return data.feedItems;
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
  redditTarget?: string | null;
  redditQuery?: string | null;
  redditSort?: FeedRedditSort | null;
  redditTime?: FeedRedditTime | null;
  redditNsfw?: boolean | null;
  /** A REDDIT source's Reddit connection; left out, the workspace's first. */
  connectionId?: string | null;
}): Promise<FeedSource> {
  const data = await graphql<{ addFeedSource: FeedSource }>(
    `mutation AddFeedSource($input: AddFeedSourceInput!) { addFeedSource(input: $input) { ${SOURCE_FIELDS} } }`,
    { input },
  );
  return data.addFeedSource;
}

export async function renameFeedSource(id: string, name: string): Promise<FeedSource> {
  const data = await graphql<{ renameFeedSource: FeedSource }>(
    `mutation RenameFeedSource($id: ID!, $name: String!) { renameFeedSource(id: $id, name: $name) { ${SOURCE_FIELDS} } }`,
    { id, name },
  );
  return data.renameFeedSource;
}

export async function deleteFeedSource(id: string): Promise<void> {
  await graphql(`mutation DeleteFeedSource($id: ID!) { deleteFeedSource(id: $id) }`, { id });
}

export async function refreshFeedSource(id: string): Promise<FeedSource> {
  const data = await graphql<{ refreshFeedSource: FeedSource }>(
    `mutation RefreshFeedSource($id: ID!) { refreshFeedSource(id: $id) { ${SOURCE_FIELDS} } }`,
    { id },
  );
  return data.refreshFeedSource;
}

export async function refreshFeeds(workspaceId: string): Promise<FeedSource[]> {
  const data = await graphql<{ refreshFeeds: FeedSource[] }>(
    `mutation RefreshFeeds($workspaceId: ID!) { refreshFeeds(workspaceId: $workspaceId) { ${SOURCE_FIELDS} } }`,
    { workspaceId },
  );
  return data.refreshFeeds;
}

export async function markFeedItemRead(id: string, read: boolean): Promise<FeedItem> {
  const data = await graphql<{ markFeedItemRead: FeedItem }>(
    `mutation MarkFeedItemRead($id: ID!, $read: Boolean!) { markFeedItemRead(id: $id, read: $read) { ${ITEM_FIELDS} } }`,
    { id, read },
  );
  return data.markFeedItemRead;
}

export async function markFeedRead(workspaceId: string, sourceId: string | null): Promise<number> {
  const data = await graphql<{ markFeedRead: number }>(
    `mutation MarkFeedRead($workspaceId: ID!, $sourceId: ID) { markFeedRead(workspaceId: $workspaceId, sourceId: $sourceId) }`,
    { workspaceId, sourceId },
  );
  return data.markFeedRead;
}

export async function bookmarkFeedItem(id: string, bookmarked: boolean): Promise<FeedItem> {
  const data = await graphql<{ bookmarkFeedItem: FeedItem }>(
    `mutation BookmarkFeedItem($id: ID!, $bookmarked: Boolean!) { bookmarkFeedItem(id: $id, bookmarked: $bookmarked) { ${ITEM_FIELDS} } }`,
    { id, bookmarked },
  );
  return data.bookmarkFeedItem;
}

export async function createFeedWorkflow(workspaceId: string, name: string, topic: string | null): Promise<FeedSource> {
  const data = await graphql<{ createFeedWorkflow: FeedSource }>(
    `mutation CreateFeedWorkflow($workspaceId: ID!, $name: String!, $topic: String) {
       createFeedWorkflow(workspaceId: $workspaceId, name: $name, topic: $topic) { ${SOURCE_FIELDS} } }`,
    { workspaceId, name, topic },
  );
  return data.createFeedWorkflow;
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
export type FeedOpmlSkipReason = 'ALREADY_A_SOURCE' | 'DUPLICATE' | 'INVALID_ADDRESS';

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
  return data.importFeedOpml;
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
    reddit?: FeedRedditListing | null;
  },
): Promise<FeedSource> {
  const data = await graphql<{ updateFeedSource: FeedSource }>(
    `mutation UpdateFeedSource($id: ID!, $name: String, $url: String, $updateEvery: FeedUpdateEvery, $query: String, $news: Boolean, $reddit: RedditSourceInput) {
       updateFeedSource(id: $id, name: $name, url: $url, updateEvery: $updateEvery, query: $query, news: $news, reddit: $reddit) { ${SOURCE_FIELDS} } }`,
    {
      id,
      name: changes.name ?? null,
      url: changes.url ?? null,
      updateEvery: changes.updateEvery ?? null,
      query: changes.query ?? null,
      news: changes.news ?? null,
      reddit: changes.reddit ?? null,
    },
  );
  return data.updateFeedSource;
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

/** What a Reddit listing finds now, as a Reddit source would start; nothing is kept. */
export async function previewFeedReddit(workspaceId: string, reddit: FeedRedditListing): Promise<FeedSearchResult[]> {
  const data = await graphql<{ feedRedditPreview: FeedSearchResult[] }>(
    `query FeedRedditPreview($workspaceId: ID!, $reddit: RedditSourceInput!) {
       feedRedditPreview(workspaceId: $workspaceId, reddit: $reddit) { title url snippet publishedAt } }`,
    { workspaceId, reddit },
  );
  return data.feedRedditPreview;
}
