# Getting started

Orknux runs work that would otherwise be somebody's job to remember: an event
arrives, a workflow decides what to do about it, and a record of what happened
is kept. This page is the short version of everything the rest of these pages
go into.

## Running it

If somebody has already put an Orknux in front of you, skip this.

`deploy/compose.yaml` in the server repository is a whole installation in one
file: the server, the interface, Postgres, a directory to sign in against, and
Temporal, from the published images. Three lines:

```
curl -O https://raw.githubusercontent.com/michjak-szymanski/orknux-server/main/deploy/compose.yaml
export ORKNUX_SECRET_KEY="$(openssl rand -base64 32)"
docker compose up -d
```

Then open **http://localhost:8080** and sign in as `alice` / `password`. That
one port is the only one published: the interface forwards `/api`, `/graphql`
and `/mcp` to the server, so the browser only ever talks to one address. The
first start takes a minute or two while Temporal and the server apply their
schemas.

**`ORKNUX_SECRET_KEY` has no default, and the stack refuses to start without
one.** That refusal is deliberate. Every credential the server is trusted with -
a model provider key, a Slack token, an MCP secret - is encrypted with that key,
so changing it or losing it leaves all of them unreadable, with nothing to do
but enter them again by hand. It is the thing to get right before you save your
first provider key rather than after, and it belongs wherever you already keep
secrets, backed up somewhere other than the database it protects.

That file runs Postgres, which is what a deployment should use. An installation
for one person or one team can run on a SQLite file instead and drop the
container entirely; see **The database** under Administration for what that
costs.

If you only want to look at Orknux, there is a smaller way in still.
**`orknux-one`** is the server, the interface and a SQLite file in one
container, with nothing to supply and nothing to copy:

```
docker run -d --name orknux -p 8080:8080 -v orknux-data:/var/lib/orknux orknux/orknux-one
```

It writes its own encryption key on the first start and prints an
administrator's password in the log. Use it to try Orknux, to develop against
and to show somebody - and not for work whose runs matter, because there is no
Temporal in it: a restart in the middle of a run fails the step it was on — an
agent answering a message apart, which is asked again — and nothing else resumes. It has no directory and no single sign-on either.
This manual describes the product rather than that container, so the pages that
follow are true of it except where they are about those things; `deploy/README.md`
sets out the whole trade.

The `compose.yaml` at the *root* of the repository is a different file and not a
smaller version of this one. It brings up only the dependencies, for working on
Orknux rather than for running it.

`deploy/README.md`, beside the file, is the full account: what each service is
there for, what to change before the installation holds anything real, and what
to look at when it does not come up.

## Signing in

![The sign-in screen](/screens/sign-in.png)

Accounts come from your organisation's provider - there is no sign-up form, and
nobody signs themselves up. Depending on how the installation is configured,
that is either a directory you sign in to with the same username and password
you use elsewhere, or a single sign-on provider that answers for you. An
administrator can also make an account here for somebody the provider does not
know; see Administration.

**Reset**, beside the password box, is for a forgotten password on one of those
locally made accounts. It sends a link to the address on the account; the link
works once and stops working an hour after it was sent, and using it signs that
account out everywhere. A directory or single sign-on password belongs to the
provider, and there is nothing here to reset.

Wrong passwords are counted. Enough of them in a row bring a pause that grows
before each further try, and you are told how long to leave it. Nothing locks -
the pause always ends, and getting it right clears the count - because a lockout
would let anybody shut a colleague out by guessing at their name badly on
purpose.

What you can see afterwards depends on the **roles** your provider's groups and
claims are mapped to.

## Workspaces

![The workspace, with its catalogue down the left and the workflows it holds](/screens/workflows.png)

A workspace is where the work lives. Everything with a name — workflows,
agents, models, variables, connections — belongs to exactly one workspace, and
nothing leaks between them.

Which workspaces you see is decided by the roles you hold. Administrators see
all of them and are the only ones who can create one.

**A fresh installation starts with one**, called **Default**, set up the way
Admin → Workspaces sets one up - so once a model is added under **Models**, a
chat works straight away. That is the first start on an empty database only:
removing it later does not bring it back, and a database that already had
workspaces is never given one.

**A page that saves has Save and Discard in a bar along its foot**, always in
the same place, and both stay off until something on the page has changed -
Preferences, a model's page, an agent's, every settings page. Leaving with a
change not yet saved asks first. The editors that save as you go - workflows,
diagrams, documents and wireframes - have neither.

A workspace you cannot see is one you cannot address either. Anything named by
an id your roles do not reach answers exactly as an id nobody ever used does:
there is no such thing. That holds whether you were reading it or changing it.
It is a strange answer the first time you meet it, and it is the right one - the
alternative tells anybody with an account roughly how much this installation
holds and what of, one number at a time.

## The top bar

The top bar carries the whole of it. On the left, beside the mark, are the
six parts of the product you work inside, in the alphabet's order so a part
added later has one obvious place. Each one opens a menu of its own down the
left-hand side:

- **AI** — what a model is given to work with: agents, models, tools, skills
  and memory; the tasks they are set and the sessions they keep; their watchers
  and schedules. See Models and agents.
- **Chat** — talking to a model, with your workspace's agents and tools within
  reach. Can be switched off for an installation. See Chat.
- **Design** — what you make with a model's help rather than run: **Images**
  and the image editor, **Videos**, **Documents** and **Wireframes**. Each has
  a chapter of its own.
- **Explore** — working out what something is: **Diagrams**, drawn by you or
  by an agent, and **Research**, a question answered from the web and the
  workspace's documents. Each has a chapter of its own.
- **Flow** — the work itself and what it is made of: workflows and their runs
  (**Executions**), actions, functions, triggers, conditions and objects. It
  was called Workflow; the pages kept their addresses.
- **Workspace** — what the whole of it is set up with: variables, plugins,
  issues, artifacts, the audit log, integrations and settings.

A page belongs to exactly one of them, so opening a link somebody sent you
lights the part it lives in and puts that menu beside it. Nothing changed
address when the sections were split up: a bookmark saved before still opens the
same page.

On the right, in front of your account: the **workspace picker**, then **Docs**,
then **Admin** - the organisation, its workspaces, its connections and what this
installation allows, offered only to administrators - and the notification bell.
Your account is shown by your display name where the installation has one - the
name your directory or single sign-on gives you - and by your username where it
has none, with the role you hold underneath it. Both are cut short with an
ellipsis when they are long, and hovering shows them whole.

The picker is there on every screen, including the docs and the admin section,
which are exactly the places somebody wants to get back to a workspace from.
Changing it keeps you where you are when that means anything: a list stays the
same list in the workspace you moved to, while a page about one particular thing
falls back to its list, since issue #4 somewhere else is a different issue or
none at all.

The menu down the left **collapses** to its icons, by the round handle on the
edge of the column. It stays collapsed until you open it again, on every page
and in every workspace, because the pages that most need the width - a graph, a
long issue - are the ones you stay on.

Each workspace also keeps a tracker of what is wrong with its work; see Issues.
The bell beside your name is where anything that concerns you on one of them
turns up, whichever workspace it happened in.

## Finding things

![Quick actions, open on "refund": a workflow, a document with the words
around the match, and a diagram's node, in one list](/screens/command-palette.png)

The box in the middle of the top bar is **Quick actions**. Open it with your
Quick Actions shortcut — `Ctrl`+`Q` unless you have changed it in Preferences —
type a few letters, and press Enter.

It knows every page in the current workspace and the admin ones, and it knows
what the workspace *holds*: a trigger, a function, an agent, a variable and the
catalog it is in are all reachable by name, and so is an open issue, by its
title or by its number. Each row says what kind of thing it is, so two things
with similar names can be told apart before you press Enter.

It reads inside two kinds of thing as well as their names:

- **Documents** are found by their name and by any word in them. The row says
  *Document in* and the catalog it is filed in, and underneath it the words
  around the match, so a sentence half-remembered is enough to get back to the
  page it is on.
- **Diagrams** are found by their name, and so is any **node** in one, by its
  label. Choosing a node opens the diagram's editor on that node, selected,
  rather than on the whole drawing.

Those two are asked for a moment after the rest of the list - they are read
from what the documents and diagrams say, not from a list of names - so a row
for one can arrive just after you stop typing.

And it holds a few things to *start* — **Create issue**, **Create function**,
**Create condition** — each marked with a plus, and each offered before you type
anything at all. Those are what it is named after.

The same box also remembers where you have been. Your Recently Opened shortcut —
`Ctrl`+`Shift`+`E` unless you have changed it — opens it straight onto the last
dozen things you had open in this workspace, newest first; the three most recent
sit above the list whenever you open it any other way. It keeps addresses and
nothing else, in this browser rather than against your account, so something
renamed since you last opened it is listed under the name it has now and
something deleted is not listed at all.

### Pinned pages

A page you keep going back to can be pinned. The **pin** in the top bar,
beside the manual and the bell, pins the page you are on - the whole address,
so a feed source, a document or a run is pinned as it was open, not only the
list it is in. While the page is pinned the pin is filled, in the accent, and
pressing it again unpins it. **Pin this page** and **Unpin this page** are in
Quick actions as well, for the page you are on.

Pinned pages are shown at the left end of the strip along the bottom of every
page, after a small **Pinned**, on the same line as the version and the client
pills; with nothing pinned that end of the strip is empty. Each chip is named
after what the page has open (the name the browser tab shows) or else the page
itself, with the page's icon, and the chip for the page you are on is lit.

Right-click a chip to **Rename** it, move it left or right, or **Unpin** it;
dragging one onto another moves it there too. What does not fit along the strip
goes into a **+N** menu at its end, and on a phone the chips are icons only.
Pins are yours, kept by the server, so the same row is there in every browser
and on every device you sign in on - up to 30 of them. A pin to a workspace you
can no longer open, or to a page an administrator has switched off, stays in
the row but is dimmed, with the reason when you point at it, and does not open.

## Your first workflow

1. Open **Flow** → **Workflows** in a workspace and create one.
2. Give it a **trigger** — what starts it. A schedule, a message on a
   connection, or a webhook.
3. Add nodes to the canvas and join them: **actions** do things, **conditions**
   choose between paths, **agents** ask a model, **objects** assemble a shape
   for the next node to read.
4. Watch the **Things to fix** panel. It refreshes as you edit and lists what is
   still missing — an unset parameter, a node with nothing feeding it.
5. **Publish** it. Publishing takes a copy of the graph, and that copy is what a
   trigger runs; a workflow nobody has published has nothing to run. There is no
   Save to press first: the editor saves the graph as you draw it.
6. Enable the workflow. Every run then shows up under **Executions**, with the
   graph, the steps, and what each one passed on.

## Your own preferences

![Preferences, at its Chat and Appearance sections: Answer Cost and Avatar in Chat, the theme, the accent colours and the drag effect](/screens/preferences.png)

**Preferences**, from your name in the corner, belong to the person signed in
rather than to any workspace — the theme and the **language** among them — so
they follow you into every workspace you can see. The page is in sections:
**Profile**, **Access Tokens**, **Notifications**, **Chat** and **Appearance**,
then the keystrokes.

**Chat** holds two switches about what your own chats draw:

- **Answer Cost** puts what an answer cost beside how long it took - the whole
  turn, every round an agent went through, not only its last call. It is **on**
  unless you turn it off; it used to start off, and an upgrade switched it on
  for everybody, so somebody who prefers it off sets it here once.
- **Speed in Chat** shows the model's eval speed, how fast it reads the prompt, and its decode speed, how fast it writes, in tokens a second beside the tokens under a chat, as `eval speed 1,200 t/s · decode speed 42 t/s`. Eval speed appears only where a prompt was really read rather than found in the cache. It is on until you turn it off. While an answer arrives it is an estimate, marked `~`; once done it is the provider's own figure where it gives one.
- **Avatar in Chat** draws your initials beside each message of yours, at the
  top of the bubble, as the agent's mark is drawn beside its answers. On unless
  you turn it off.

Both are kept with your account rather than in the browser, so they follow you
to another machine.

**Appearance** is how the interface is drawn and read:

- **Language** and **Time Zone**, below.
- **Interface Theme** — **Dark Mode** or **Light Mode**.
- **Accent Colour** — the colour of primary buttons, your own messages and what
  is selected: **Moss** (the brand's), **Blue**, **Teal**, **Violet**,
  **Magic**, **Rose**, **Amber** and **Slate**. **Blue** is what somebody who
  has never chosen sees. **Magic** is blue running into violet, more blue than
  violet: filled surfaces are painted with the gradient, while text and borders
  in the accent take a single blue-violet, because a gradient cannot be the
  colour of a word. The accent is kept in your browser rather than with your
  account, because it is applied before the page first paints and a colour
  fetched afterwards would flash the old one on every load.
- **Node Drag Effect** — how a node moves when you drag it on a canvas:
  **Jelly**, **Jelly and slide**, or **Off** for none.

The interface is in English and in Polish; what the
server refuses is said in the same language, because a form that asks in one
and refuses in another is worse than one that asks in English throughout.

**Time Zone** decides the zone every date and time in the interface is drawn
in: the runs, the session lines, the hover on a watcher's next check. It is kept
with your account, so it follows you to another machine; left unset, your
browser's own zone is used.

**A change here is held until you press Save**, in the bar along the foot of the
page, which counts what is waiting; **Discard** beside it puts everything back. Each one used to take effect the moment it was made - a
shortcut recorded, a theme pressed, a language chosen - with nothing to press
and nothing to say whether it had taken, which is not how any other settings
page here reads.

**Access Tokens** is where somebody with an account made on this installation
makes, sees and revokes their own tokens, without asking an administrator. A
directory or single sign-on account gets no such section: its token would
outlive whatever the provider later decides about that person. See *Access
tokens* under Administration.

Every keystroke this application listens for is set here too: **Quick
Actions**, **Recently Opened**, **Save**, **Format**, **Turn Node**, **Add
Node**, **Undo**, **Redo**, **Duplicate Node**, **Publish** and **Voice Mute**,
which mutes your microphone in voice mode and is `Alt`+`M` unless you choose
another; the workflow canvas's **Cut Nodes**, **Copy Nodes**, **Paste Nodes**,
**Rectangle Select** and **Joint Tool**; the image editor's tools; and **Find**,
**Zoom In**, **Zoom Out**, **Arrange**, **Next Tab**, **Previous Tab**, **Next Window** and **Previous Window**. Each
is changed by
pressing the keys you want rather than by picking from a list, because which
keys are free depends on your browser and your machine and not on this
application. All of them but Turn Node and Add Node have to carry a modifier: a
bare letter would fire while somebody was typing, and those two are only ever
heard on the canvas, which is not a text field.

**Connected clients** is where your own browser, computer and Claude Code
join: Orknux Shell, the extension for Chrome, Orknux for Windows and for Linux,
and My Claude Code each connect with a pairing link made here, and are listed
here with when they last spoke. The corner of every page shows a pill for each,
lit while it is connected. [Your browser and your computer](/docs/21-your-computer)
describes them, and [Orknux Shell](/docs/20-shell) the terminal.

## Linking your Slack account

**Linking your Slack account** to your Orknux account is how Orknux knows who is
writing when you message the Orknux bot in a Slack **direct message**. A linked
direct message is your own conversation, as your own chat here is: it uses your
private memories, your own MCP servers (Integrations → Private MCP Servers), your Chrome through the Orknux
extension and your computer through Orknux for Windows, and if you administer the workspace, a request for a grant reaches you
there as a message with Approve and Reject buttons.

It takes one press. Write to the Orknux bot in a direct message: the first time
you do, or whenever you send `link` or ask it to link your account, the bot posts
a **Link my account** button. It opens Orknux - signing you in first if it has
to - and asks you to confirm which Slack user it links to which Orknux account;
press **Link my account**, and the bot says in Slack that it is done. The
button's link is made for you alone, works once and runs out in fifteen
minutes; never forward it, because whoever opens it and confirms becomes the one
your direct messages act as. The page names both accounts for exactly that
reason. When a tool needs to know who you are - your browser, say - and you are
not linked yet, the bot posts the button by itself.

Once linked, send `pair` to the bot for your Chrome: it posts **Install the
extension** and **Pair my Chrome**. The second opens a page holding a pairing
link made for you - copy it, open the Orknux extension's side panel in Chrome,
paste it into **Server** and press **Connect**. It works once and runs out in a
few minutes; `pair` again makes another. A browser tool that finds your Chrome
not connected posts the same two buttons by itself. A desktop tool that finds no
computer of yours connected does the same for Orknux for Windows: **Install Orknux
for Windows** and **Pair my computer**, whose link you paste into its **Server**
field. Neither link is ever handed to the agent: a session can be read by others,
and these links act as you. Your browser and your computer are used only from a
direct message with the bot, never from a channel, a private one included: everybody
in it would read what they show.

From Orknux instead, **Preferences -> Slack -> Link a Slack account** makes a
one-time code, shown as a line like `link K7QM4XPA` with a **Copy** button: send
that line to the bot in a direct message, and the page says **Linked as @you**
when it arrives. The code lasts ten minutes; **New code** makes another.

Every linked account is listed in the same section, each with **Unlink**. The
code works only in a direct message: sent in a channel it is ignored and stays
unused, and a message carrying one starts no workflow. A channel, a private one
included, never uses anybody's private things, so linking changes nothing there.
The bot needs the `message.im` event and the `im:history` scope to hear a direct
message at all.

The app's **Home** tab in Slack says whether you are linked: *Linked to Orknux*
with your Orknux account, the server and since when, and where to unlink - and
under *Your clients*, whether your Chrome extension, Orknux for Windows or Linux
and My Claude Code are connected now, with where to install what is not; or *Not
linked* with a **Link my account** button, the same one-time button a direct
message offers, which runs out in fifteen minutes - open Home again for a new
one. For the tab to show anything, the Slack app needs two settings on
api.slack.com: *App Home* → **Home Tab** switched on, and *Event Subscriptions* →
*Subscribe to bot events* → **`app_home_opened`**. Reinstall the app to the
workspace after adding the event.

## What is where

The rest of these pages, by the part of the top bar they are about:

| Part | Chapters |
| --- | --- |
| Flow | Workflows, Triggers |
| AI | Models and agents |
| Chat | Chat |
| Design | Images, Videos, Documents, Wireframes |
| Explore | Diagrams, Research |
| Workspace | Variables, Issues |
| Admin | Administration, Reports |
| Elsewhere | Orknux on the desktop, the command line |
