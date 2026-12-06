import { useEffect } from 'react';

/**
 * The one thing a page has open inside it, as the page says it.
 *
 * The path names the page, and on a page that is one record the record; it
 * says nothing of what is open inside a page. On Explore -> Feeds the path is
 * the same whichever article is in the reading pane, so Quick Chat, asked
 * "what does this article say", was told it was on Feeds and answered about
 * the feeds. A page that holds something open says what it is here, and Quick
 * Chat sends it with the question; the server reads the kinds it knows for
 * itself, so this is a pointer, not the content.
 *
 * Every field is optional, and the server takes what it does not recognise as
 * a description: a new page can say a title and a kind without the server
 * having heard of either.
 */
export interface PageSubject {
  /** What kind of thing is open: `feedItem` for an article in the reading pane. */
  kind: string;
  id?: string;
  title?: string;
  /** Where it lives outside Orknux, where it does: an article's own page. */
  link?: string;
  /** A line more worth saying: an article's source. */
  detail?: string;
}

/**
 * A store rather than context, as the sidebar's: the page saying it and the
 * panel reading it are not below one provider, and the panel reads it only at
 * the moment of asking, so nothing needs to re-render when it changes.
 */
let current: { subject: PageSubject; owner: symbol } | null = null;

/** What is open on the page now, or null where the page says nothing is. */
export function pageSubject(): PageSubject | null {
  return current?.subject ?? null;
}

/**
 * Says what this page has open for as long as it is open; null for nothing.
 *
 * Cleared when the page closes it or is left, so a question asked on the next
 * page is not about the last page's article. Each registration clears only its
 * own, so a page arriving before the last one's clean-up is not undone by it.
 */
export function usePageSubject(subject: PageSubject | null): void {
  const kind = subject?.kind;
  const id = subject?.id;
  const title = subject?.title;
  const link = subject?.link;
  const detail = subject?.detail;
  useEffect(() => {
    if (kind === undefined) return undefined;
    const owner = Symbol('page subject');
    current = { subject: { kind, id, title, link, detail }, owner };
    return () => {
      if (current?.owner === owner) current = null;
    };
  }, [kind, id, title, link, detail]);
}
