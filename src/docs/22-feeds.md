# Feeds

The feeds page is a news reader inside the workspace: what other people publish
as RSS or Atom, and what the workspace's own workflows find or write, in one
list of one line an entry, with the entry being read open beside it.

Feeds live under **Explore → Feeds**, beside Research and Diagrams. Sources
belong to the workspace - everybody who can see it reads the same ones - and
what each person has read or bookmarked is their own.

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
- **Summarize the list** - a short digest of everything listed, from the model or
  agent chosen in the reading pane's picker (see below). It is not kept.
- **Refresh** - reads every RSS source now, or the chosen source. For a workflow
  source it runs the workflow, and its entries arrive when the run finishes.

With a source chosen, the pencil beside its name renames it and the bin removes
it, with its entries and everything anybody kept of them.

RSS sources are read again on their own every 30 minutes
(`feed.fetch.minutes` in Admin Settings → Limits). Each source keeps its newest
500 entries (`feed.items.kept`); older ones go, bookmarks and all.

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

## Adding a source

The **+** beside FEED SOURCES opens **Add a source**, with two kinds.

### An RSS feed

Paste the feed's address - or a site's address: a page that names its feed in
its header, as most blogs and news sites do, is followed to it. The dialog reads
the address as it is typed and shows the feed's title and first few entries, so
you know what you are adding. The name is the feed's own title unless you give
one. An address that is not a feed is refused, with the reason.

Feeds are fetched through the installation's proxy rules, like every other call
the server makes.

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
enough to answer *what is new this morning*. Neither changes anything: adding a
source is a person's decision, and what has been read is a person's own.
