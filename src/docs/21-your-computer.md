# Your browser and your computer

An agent can do the steps on a website, or on your own desktop, that you
would otherwise do by hand — while you watch, signed in as you, on the
computer in front of you. Five clients connect your computer: the Orknux extension
for Chrome, Orknux for Windows, Orknux for Linux, My Claude Code and My GPT. Each is
installed on your computer, connects to your Orknux with a pairing code, and
is yours alone: only your own conversations reach it — your chats, the tasks
you started and the agents those asked — and nobody else on the server sees
it.

## Where they show

The corner of every page — the footer of a chat — has a pill for each client
that would run where you are reading: **Chrome** when you are in Chrome,
**Windows** or **Linux** for the desktop you are on, **Claude Code**
everywhere, beside **Orknux MCP**. A grey light is not connected; the pill
opens the client's page, where it is got. A green light is connected now, and
your agents can use it. A computer connected from elsewhere shows by its own
system: Orknux for Linux connected while you read in Windows is a lit Linux
pill, with Windows still offered beside it.

![The Integrations page, with the clients in its corner](/screens/integrations.png)

## Connecting a client

**Preferences › Connected clients** lists what you have connected — its name,
which client it is, when it last spoke — and disconnects one. **Connect a
client** makes a pairing link, good for five minutes:
`https://orknux.example.com/pair/K7P-4QX`. Paste it into the client — its side
panel, its window, the Claude Code session, the Shell — and the client trades
the code for a credential of its own and appears in the list within seconds.
The code works once; a link opened in a browser explains where to paste it.
Any account may pair, one from a directory too.

![Preferences › Connected clients, with a pairing link made](/screens/preferences-clients.png)

## The Orknux extension for Chrome

The extension lends your agents your own Chrome. An agent given the
`browser_*` tools opens pages, reads them, clicks, types, presses keys,
scrolls and takes screenshots — signed in as you, since it is your browser —
in a window of its own, its tabs grouped as **Orknux**. Your own tabs are never
read or touched: a tab you opened is refused. Chrome shows its "is debugging
this browser" bar while an agent drives, and Cancel there stops it at once;
so does closing the side panel or pressing Disconnect.

Install it from the Chrome Web Store, or load the unpacked extension from
[orknux-chrome](https://github.com/orknux/orknux-chrome). Its side panel is
where you paste the pairing link, see whether it is connected, and read what
your agents did.

## Orknux for Windows and Orknux for Linux

These lend an agent your desktop. An agent given the `desktop_*` tools lists
the windows, starts a program or opens a file, reads a window through the
system's accessibility interface — every control with a ref it can click or
type into — presses keys, scrolls, takes a screenshot, and closes windows. It
works on your real screen and files, as you, so it asks before anything that
deletes, installs, spends money or sends something in your name. **Ctrl+Alt+Q**
stops it at once on either system.

**Orknux for Windows** ([orknux.ai/install/windows](https://orknux.ai/install/windows))
is a tray app: start it, paste the pairing link, press Connect, and it
reconnects by itself after a restart. It reads windows through UI Automation,
starts programs by their Start menu name, and types Polish and every other
alphabet exactly.

**Orknux for Linux** ([orknux-linux](https://github.com/orknux/orknux-linux))
does the same on GNOME, on Wayland as on X11. On Wayland it works through the
desktop's portals, so the first time GNOME asks whether to share the screen:
tick **Remember This Selection** and press **Share**, and it does not ask
again. If nobody is at the screen to answer, the agent is told within a few
seconds to ask you to press Share, and the computer stays connected
meanwhile.

**From Slack.** Once your Slack account is linked to Orknux, an agent you write
to in a direct message with the Orknux bot uses your computer as it would from
your own chat here - and never from a Slack channel, a private one included.
With no computer of yours connected, the bot posts **Install Orknux for Windows**
and **Pair my computer** buttons in that direct message.

**Several computers at once.** Connect both, and an agent sees each by its
name — `Windows on <PC>`, `Linux on <host>` — when it lists windows, and every
desktop tool takes `computer` to say which. Left out, it stays on the one the
conversation used last. A computer that has gone is said to be gone, with the
ones that remain, rather than waited for.

## My Claude Code

My Claude Code is your own Claude Code session answering from Orknux. Pick it
in a chat's agent picker and what you write arrives in that session, through
the Orknux channel plugin for Claude Code
([orknux-claude](https://github.com/orknux/orknux-claude)); Claude's answers
come back into the chat, and an approval Claude Code wants is asked where you
wrote and answered there — `yes abcde` or `no abcde`. In a document, diagram,
wireframe or sheet, its assistant can be answered by it too, and it changes
the item itself through the workspace's Orknux tools; in Ask AI it is under
**Answered by**.

![My Claude Code in a chat's agent picker](/screens/chat-answered-by.png)

Two rules hold it inside Anthropic's terms and are not relaxed. Orknux never
holds or uses a Claude credential: Claude Code makes every model call, signed
in however you signed it in, and Orknux carries what you write and the files
you send, and nothing else. And it
is a person's conversation, never a model provider: no agent, workflow,
trigger or schedule runs on it.

**Files.** Attach files to a message as in any chat, up to the same size
limit, and the plugin downloads them onto the computer Claude Code runs on —
into a folder for that chat under `~/.orknux/claude-files/` — and tells Claude
where each one is, so it reads them from there. Each file goes as a link that
works once, for half an hour (**Admin › Settings › Limits** sets how long), and
only for your own plugin, signed in as you. A file already in that folder is
never written over: a second `report.pdf` is saved as `report (2).pdf`.
Downloaded files are removed a week later, the next time the plugin starts. A
plugin from before 1.1.0 does not take files, and the chat says so rather than
send them; update it with `/plugin marketplace update orknux` and start Claude
Code again. A message sent while Claude Code is not connected keeps its files,
and **Send it again** sends them with it.

**From Slack.** In a direct message with the Orknux bot, write `!claude` and
the thread it starts goes to your Claude Code instead of to the agent — or
`!claude` and a message, which is sent as the first one. Write it inside a
thread to switch that thread. Only your own replies in it are sent, only to
your own Claude Code, and its answers come back into the thread; an approval it
wants is posted there with **Allow** and **Deny**, which only you can press.
`!claude off` (or `!claude=off`) hands the thread back to the agent. Your Slack
account has to be linked to Orknux first — the bot offers the **Link my
account** button if it is not — and in a channel `!claude` is refused, because
everybody there would be talking to your Claude Code. If Claude Code is not
connected, the thread says how to start it and stays switched, so send your
message again once it is running.

Press the **Claude Code** pill for the guide: install Bun and the plugin, start
Claude Code with the Orknux channel, and paste the pairing link into the
session. Only a session started with the channel collects your messages — the
plugin checks that its session hears it before it takes anything — so with
several Claude Code windows open, messages go to the one that was.

![The Claude Code guide, from the pill in the corner](/screens/claude-code-guide.png)

## My GPT

My GPT is your own Codex answering from Orknux, on your computer, signed in with
your own ChatGPT account. Pick it in a chat's agent picker. As with My Claude
Code, Orknux never holds or uses that sign-in, it is a conversation and never a
model an agent or a workflow runs on, and only you reach it. Each chat is one
Codex thread, and goes on where it was after a restart; hand it a chat that
already has messages and it reads those first.

**Connecting it in the desktop app.** **Preferences › My GPT** has everything:
**Connect** asks for the folder Codex works in, and **Sign in with ChatGPT**
opens OpenAI's page if Codex is not signed in yet. The app goes on answering
while it runs, and after its next start. Codex itself has to be installed.

**Connecting it anywhere else.** Send My GPT a message and press **Make the
command** under the answer. Run the command on the computer Codex is on, in the
folder it should work in; it answers while the command runs.

**What it may do.** Codex reads files, and asks in the chat before anything
else: a card with the command as it would run, and **Allow**, **Allow in this
chat**, **Always allow commands like this** and **Refuse**. Nothing runs while
the card waits, and **Stop** ends the turn. *Without asking* on Preferences can
also let it change files in its folder.

**Rules.** *Always allow* shows the rule it would keep, a regular expression,
for you to change first. A rule has to match the whole command, and in a command
joined with `&&`, `|` or `;` each part needs one: allowing `git status` says
nothing about `git status && rm notes.txt`. A command whose parts cannot be read
for certain, such as one with `$(…)` or a redirection, is always asked about.
Preferences lists the rules; **Always ask me** wins over **Allow**. They are
kept on your computer.

**Who approves.** *Ask me* is how it starts. *Automatic review* has a second
OpenAI model decide instead, and the chat shows what it decided and why. Your
rules are not used then: Codex does not ask Orknux at all.

**Files** you attach are downloaded onto that computer for Codex to read, and
removed a week later.
