import { graphql } from './client';

/** Where a source's items come from: an RSS or Atom address, or a workflow returning a list (`FeedSourceKind`). */
export type FeedSourceKind = 'RSS' | 'WORKFLOW';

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

const SOURCE_FIELDS = 'id workspaceId kind name url siteUrl workflowId workflowName lastFetchedAt lastError itemCount unreadCount';
const ITEM_FIELDS = 'id sourceId sourceName title link summary author imageUrl publishedAt read bookmarked';

export async function fetchFeedSources(workspaceId: string): Promise<FeedSource[]> {
  const data = await graphql<{ feedSources: FeedSource[] }>(
    `query FeedSources($workspaceId: ID!) { feedSources(workspaceId: $workspaceId) { ${SOURCE_FIELDS} } }`,
    { workspaceId },
  );
  return data.feedSources;
}

export async function fetchFeedItems(workspaceId: string, sourceId: string | null, page: number, size: number): Promise<FeedItemPage> {
  const data = await graphql<{ feedItems: FeedItemPage }>(
    `query FeedItems($workspaceId: ID!, $sourceId: ID, $page: Int, $size: Int) {
       feedItems(workspaceId: $workspaceId, sourceId: $sourceId, page: $page, size: $size) { items { ${ITEM_FIELDS} } page size hasMore } }`,
    { workspaceId, sourceId, page, size },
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

/** The summary kept for an item by this answerer in this language, or null where none was asked for. */
export async function fetchFeedSummary(itemId: string, answeredBy: string, language: string): Promise<string | null> {
  const data = await graphql<{ feedSummary: string | null }>(
    `query FeedSummary($itemId: ID!, $answeredBy: String!, $language: String!) { feedSummary(itemId: $itemId, answeredBy: $answeredBy, language: $language) }`,
    { itemId, answeredBy, language },
  );
  return data.feedSummary;
}

export async function summarizeFeedItem(itemId: string, answeredBy: string, language: string, again: boolean): Promise<string> {
  const data = await graphql<{ summarizeFeedItem: string }>(
    `mutation SummarizeFeedItem($itemId: ID!, $answeredBy: String!, $language: String!, $again: Boolean) {
       summarizeFeedItem(itemId: $itemId, answeredBy: $answeredBy, language: $language, again: $again) }`,
    { itemId, answeredBy, language, again },
  );
  return data.summarizeFeedItem;
}

export async function summarizeFeedItems(workspaceId: string, itemIds: string[], answeredBy: string, language: string): Promise<string> {
  const data = await graphql<{ summarizeFeedItems: string }>(
    `mutation SummarizeFeedItems($workspaceId: ID!, $itemIds: [ID!]!, $answeredBy: String!, $language: String!) {
       summarizeFeedItems(workspaceId: $workspaceId, itemIds: $itemIds, answeredBy: $answeredBy, language: $language) }`,
    { workspaceId, itemIds, answeredBy, language },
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
