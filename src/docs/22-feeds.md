# Feeds

The feeds page is a news reader inside the workspace: what other people publish
as RSS or Atom, and what the workspace's own workflows find or write, in one
list of one line an entry, with the entry being read open beside it.

Feeds live under **Explore → Feeds**, beside Research and Diagrams. Sources
belong to the workspace - everybody who can see it reads the same ones - and
what each person has read or bookmarked is their own.

![Explore › Feeds: the sources with their unread counts, the list of entries
newest first, and an article open on the right with a summary above
it](/screens/feeds.png)

## The page

The sources run down the left under **FEED SOURCES**: **All** first, then each
source with how many of its entries you have not read. A source whose last read
failed has a red dot, and hovering it says why. Choosing one lists only it.

Each entry is one line: a bookmark, the source in grey, the title, the first
line of what the feed says about it, and its age at the right - *31min*, *1h*,
*3d*. Titles you have not read are bold. The list is newest first and the next
page arrives as you scroll to the end.

The small buttons at the top right are, in order:

- **Mark all as read** - every entry listed, of all sources or of the one chosen.
- **Summarize the list** - opens a digest of everything listed, with the same
  choices as an entry's summary (see below): who writes it, and how long - Gist,
  Brief or Detailed - shared with the reading pane, **Summarize again**, and a
  header that folds it. Each list, writer and length's digest is kept while the
  page is open, so switching back shows it again; it is not kept on the server,
  because the list it was written of keeps changing.
- **Refresh** - reads every RSS source now, or the chosen source. For a workflow
  source it runs the workflow, and its entries arrive when the run finishes.

![The list's digest: what everything listed is about, written by the model
chosen beside it](/screens/feeds-digest.png)

With a source chosen, the pencil beside its name edits it - its name, and an RSS source's address - and the bin removes
it, with its entries and everything anybody kept of them.

RSS sources are read again on their own every 30 minutes
(`feed.fetch.minutes` in Admin Settings → Limits), unless a source says
otherwise: **Server reads the feed** in its Edit dialog chooses every 15 or 30
minutes, hourly, every 6 hours, daily, or Off - read only on **Refresh** - and
says when it was last read; the source's tooltip in the list says so too. Each
source keeps its newest 500 entries (`feed.items.kept`); older ones go,
bookmarks and all.

The page catches up by itself while it is open and its tab is in view, and at
once when you come back to the tab: what the server has read since appears in
the list, in its place by date, while the entry you are reading stays open as
it was. Scrolled down the list, nothing moves under you - a **new entries**
pill appears at the top instead, and takes you there. How often the page looks
is the choice beside **Refresh** - off, or every 1, 5 (the default), 15 or 30
minutes - remembered in this browser; Refresh's tooltip says which. It is
separate from how often the server reads each feed: the page only shows what
the server already has.

The sources and the open article can each be made wider or narrower: drag the
edge between a pane and the list - the sources' right edge, the article's left
- and the list gives way, down to a width it still reads at. The widths are
remembered in this browser, so the page opens as you left it; a double-click on
an edge puts that pane back to its own width.

## Reading an entry

Clicking an entry opens it on the right and marks it read. The pane shows the
source, the date and the author, the title, and the article:

- where the feed carries the whole article, that is what is shown;
- where it carries only a line, the page at the entry's link is fetched and
  reduced to its article - the same reduction a browser's reader view makes -
  and kept, so the next person to open it does not wait;
- where the page cannot be read, the pane says so and shows the feed's line.

What is shown is cleaned first: no scripts, styles, frames or forms survive it,
links open in a new tab, and pictures load from where the article keeps them,
without telling that site which page they were opened from.

**Open original** opens the entry's own page in a new tab. **Mark as unread**
puts it back among the unread.

### Summarize

**Summarize** asks a model or an agent for the gist of the article - the same
text the pane shows, cut to 12,000 characters (`feed.summary.characters`) - and
shows it above the article, in the language you read Orknux in. The picker
beside it chooses who answers: the workspace's agents that have a model, and its
chat models. The choice is remembered in this browser.

A model is asked once, with nothing but the article. An agent answers as itself
- its own instructions and model - in one turn of its own, outside any chat,
and may only use the tools that change nothing. The summary is kept per entry,
per model or agent and per language, so opening the entry again shows it at
once; **Summarize again** asks afresh.

Beside the picker, how long the summary is: **Gist** - a sentence or two -
**Brief**, a short paragraph or three bullet points, which is where it starts,
or **Detailed**, a few paragraphs. A summary is kept per length too, so
switching shows the one kept for it, or offers **Summarize** for that length.
The choice is remembered in this browser, and the sparkle over the list
summarizes at the same length.

The **Summary** header folds the summary away to one line, its first words
trailing after it, and opens it again - click it, or press Enter or Space on it.
The fold is remembered in this browser, so once folded the summary of every
entry opens folded; one you have just asked for is always shown whole.

## Adding a source

The **+** beside FEED SOURCES opens **Add a source**, with five kinds: an RSS
feed - by its address, from **Discover**, or from an OPML file - a workflow, a
web search, Mastodon and Lemmy.

![Add a source: a feed's address typed, and the feed it leads to shown below it
before it is added](/screens/feeds-add-source.png)

### An RSS feed

Paste the feed's address - or a site's address: a page that names its feed in
its header, as most blogs and news sites do, is followed to it. An address
without `https://` - `huggingface.co/blog/feed.xml` - is read as a browser
reads it: https first, and http where https cannot be reached. The dialog reads
the address as it is typed and shows the feed's title and first few entries, so
you know what you are adding. The name is the feed's own title unless you give
one. An address that is not a feed is refused, with the reason.

Feeds are fetched through the installation's proxy rules, like every other call
the server makes.

### Editing a source

The pencil beside a source's name opens **Edit the source**: its name, and an RSS
source's address. A new address is read as you type it, as **Add** reads one,
and again before it is kept - one that is no feed, or that another source
already reads, is refused with the reason. The entries the source holds stay,
with what anybody read or bookmarked of them, and the new feed's join them. A
workflow source has no address; its dialog asks only for the name.

### A web search

**Web search**, the third kind, is a query the workspace's own web search runs
on the source's schedule - the engine and key set under **Search** in the
workspace's settings, Tavily or Brave. Each result becomes an entry: its title,
its address, the index's text about it, and its date where the index gives
one; a result found again on the next run is the entry already there, never a
second one. **News only, from the past week** asks the index for recent news
rather than the whole web. The dialog shows what the query finds now before
it is added, and the source is named after the query unless you give it a
name. A workspace with no search set up is told so in the dialog, with the way
to its settings. An entry opens in the reading pane like any other - the page
read and reduced to its text, **Open original**, **Summarize** - and the Edit
dialog changes the query, news only and how often it runs; a new query keeps
what the old one found. A run that fails is written on the source, as an RSS
read that fails is.

### Discover

**Discover**, beside **Address**, is a directory of some 840 known feeds to
browse rather than look up: pick a topic or a country - Tech, Science, Poland -
or search titles, descriptions and addresses, and **Add** on a row keeps it in
one click, read first as a pasted address is, so one that has gone away says
why on its row. Choosing a row shows its feed below the list. A feed the
workspace already reads says **Added**. The dialog stays open for the next.

The directory is orknux.ai's, which can correct it between releases; the server
asks for it and keeps it for a day (`feed.catalog.hours`), and keeps no copy of
its own. Where orknux.ai cannot be reached - an installation offline, or one
with no marketplace - Discover says so and offers **Try again**; an address or
an OPML file still adds a feed. The list says where its feeds come from, and
under what licence.

### Mastodon

**Mastodon** reads posts from a Mastodon server - `mastodon.social`, or any
other - through its public API, with no account and nothing to set up first.
**Reads** chooses what: **A hashtag** (`#rust`), **An account's posts**
(`@name`, `@name@server`, or the profile's pasted address; its replies left
out), **Everything posted on the server** - its local timeline - or
**Everything the server knows of**, the federated one. The dialog shows what it
lists now before it is added, and the source is named after it - `#rust on
mastodon.social` - unless you name it. Once the server is filled in, the
**Hashtag** and **Account** fields suggest what it holds as you type - a hashtag
with how many posts carried it this week, an account with its name and
followers. Without signing in Mastodon finds an account only by a whole word of
its name - `gargron`, not `garg` - so accounts are offered once one is typed.
Pick one with the mouse, or with the arrow keys and Enter. Some
servers keep their timelines to their own members - mastodon.social does - and
the dialog then says so once, suggesting a hashtag or an account there instead;
the server's own answer is in the message's tooltip.

A post has no title, so its first words are one - or, where the post carries a
content warning, the warning, and the post stays behind it until it is opened.
The post is its own article: the reading pane shows its text and its pictures,
and **Open original** goes to it on its server. Its boosts and favourites
together are its score and its replies its comments, small in the row. A post
reached through somebody's boost is the post itself, never a second entry.

### Lemmy

**Lemmy** reads a community's posts through a Lemmy server's public API, with no
account: the server - `lemmy.world` - and the community, `technology`, or
`technology@lemmy.ml` (`!technology@lemmy.ml`, or its pasted address) for one
another server holds; sorted **Hot**, **New** or **Top today**. Once the server
is filled in, the community field suggests its communities as you type - with
their titles and subscribers, and as `name@server` for one another server
holds - and its biggest ones while the field is empty. The dialog shows
what it lists now, and the source is named after the community -
`!technology@lemmy.world` - unless you name it.

Each post is an entry: its title, its date, and its score and comment count
small in the row. A link post opens on the article it links to, a text post on
its own text, and a link straight to a picture on the picture; **Open
original** goes to the post's page on the server it was read from either way.
Posts Lemmy marks NSFW, and removed or deleted ones, are left out.

Both are somebody else's servers. They say how much they will take, and the
server listens: one that answers *too many requests* is left alone until the
time it names - a minute where it names none (`feed.fediverse.wait.seconds`) -
and its sources show why rather than asking again. A read asks for the 40
newest posts (`feed.fediverse.posts`). The Edit dialog changes what a source
reads and how often; what it found before stays.

### Reddit sources

Reddit is no longer a kind of source. Reddit closed its pages and feeds to
readers who do not sign in and approves no new API apps, so it is not offered
in **Add a source**. A Reddit source added before is kept, with every entry it
read and what anybody read or bookmarked of them; it is marked as not read, its
tooltip and its Edit dialog say why, and Refresh leaves it as it is. Remove it
when its entries are no longer wanted. A workspace copy or export leaves it out.
A Reddit **connection** under **Integrations** is still a connection, with its
Test; only feeds stopped reading it.

### Import and export OPML

OPML is the file every feed reader exports its subscriptions as. **Import OPML**
takes one - pick the file, or paste its text - and lists every feed in it,
folders and all, each with a box: the new ones ticked, one the workspace
already reads marked **Added**, one listed twice or without a web address
marked why. **Import** adds the ticked ones at once; they are read one after
another as the page shows them, rather than before the dialog closes. A file
over 2 MB or 500 feeds is refused whole (`feed.opml.mb`, `feed.opml.feeds`),
and so is one declaring a DOCTYPE, which an OPML file has no need of.

The download button beside **+** saves the workspace's RSS sources as
`feeds.opml`, for another reader or another workspace; workflow sources have no
address to give and are left out.

### A workflow

A workflow source reads what a workflow returns - its
[output](/docs/02-workflows) - each time a run of it finishes, whether its own
schedule started the run or **Refresh** did. The dialog offers the workspace's
workflows, those that mark an output first.

What the output has to be is a list of entries in JSON: an array, or an object
holding one under `items`. Each entry needs a `title`, and may have `link` (or
`url`), `summary` (or `description`), `content` (HTML or text), `published`
(ISO-8601, a date, or seconds since 1970), `author`, `image`, and `id` (or
`guid`). An entry is recognised by its `id`, else its `link`, else its title, so
a run that returns an entry again updates it rather than listing it twice; one
without a title is skipped. JSON inside a sentence or a fenced block is found,
because a model's answer often comes that way. An output that is not a list of
entries is written on the source in words, and shows as its red dot.

**A new workflow from the template** draws one for you and opens it in the
editor: a schedule every morning at seven, an agent node asked for the news
about what you typed - answering in exactly that JSON - and the agent's answer
switched to **Workflow output**. The agent node starts with the workspace's
first agent that has a model; choose the one you want, adjust the prompt, and
publish it - the schedule runs the published workflow, and **Refresh** on the
feed runs the draft.

## Asking an agent about the feeds

An agent granted the Orknux tools can read the feeds: `orknux_feeds` lists the
sources, and `orknux_feed_items` the newest entries of all of them or of one -
enough to answer *what is new this morning*. `orknux_feed_items` also searches
them (`query`), and keeps the entries published in a stretch of time: `since`
and `until` each take a date (`2026-12-01`, the whole day), a date and time, or
how long ago (`24h`, `3d`, `2w`); `since` is kept and `until` is not. Neither changes anything: adding a
source is a person's decision, and what has been read is a person's own.
They come with **Orknux access** on the agent's settings, not by default;
`orknux_feed_items` takes a source by its name or its id.

**`feed_read`** reads any other feed, one the workspace does not follow: an
RSS or Atom address, or a site's that names one, with or without `https://`,
answered with the feed's title and its latest entries - title, link, date and
a trimmed line of each - and `limit` and `since` to narrow them. It reaches
outside, so it starts off: switch it on for an agent on its Tools list. It reads
through the same reader as this page, and **Admin → Settings → HTTP tools**
governs where it may go, as it does `http_get`.

### Where an entry came from

An RSS entry names its feed. A web search's entries would all name the same
query, so each names the **site** its result is on instead - `unsloth.ai`,
`x.com` - with the search in its tooltip and in the reading pane's header:
*lmstudio.ai · via search “qwen” · date*. A workflow's entries that carry a link
do the same, with the workflow's source after the site.
