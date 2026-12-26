# Chat

Chat is a conversation with one of the workspace's models, or with one of its
agents. Each conversation has its own address, so a chat can be linked to and
reloaded.

Whether an installation has a chat at all is an administrator's decision; see
Administration.

![A conversation: the chats held on the left, the model answering above, and the
composer beneath](/screens/chat.png)

## Choosing what answers

The dropdown above the composer picks what answers: one of the workspace's
agents, or - under **Models** - one of its chat models, to talk to directly. A
model answers by itself: no tools, no skills, no memory and no instructions,
only what the model says. The button then names the model, with its provider's
mark beside it, and no agent is made for it - the Agents page lists only the
agents somebody made. A chat can be moved between an agent and a model at any
point; the next answer comes from whichever is chosen.

Beside the name is the arrow that leaves a box, the same one every field naming
a definition carries: it opens the agent - or the model - in a tab of its own, so
a question about what it is set to does not cost you the conversation.

**My Claude Code** stands at the top of that picker on every server: your own
Claude Code session answering, through the Orknux channel plugin, with Orknux
carrying the words and nothing else. What it is, how it is connected and the
two rules it keeps are in [Your browser and your computer](/docs/21-your-computer).
**My GPT** beside it is the same with your own Codex, signed in with your ChatGPT
account.

**Pin the ones you use.** Hover a row in that dropdown and a pin appears at its
right edge; press it and the agent, model, Claude Code or My GPT goes to the top, under
a **Pinned** heading, in the order you pinned them. A pinned row keeps its
filled pin and stays at the top while you search, so the few you actually talk
to are never further than a click away however long the workspace's list is.
Press the filled pin to let it go. Pins are yours and this browser's: they are
kept in the browser rather than on the server, so a colleague's list does not
move when you pin, and on another device you pin again. People in the list
cannot be pinned, since choosing one opens a conversation instead of changing
who answers.

**Ask for a diagram and you get one.** Where the workspace has chosen a
text-to-image model, the agent is offered a tool that draws from a description
— so a picture is something you ask for in the conversation rather than a mode
you switch the composer into and retype the description in. What it draws is
filed as an attachment on the chat and appears in the thread as it is drawn, so
it is still there when you come back to it. A workspace with no image model
chosen offers no such tool, and the agent is never told it could have drawn.

![A picture asked for in the conversation, drawn into the
thread](/screens/chat-picture.png)

**How hard it thinks is yours to choose, per chat.** Where the model answering
takes a reasoning effort, a small button beside the microphone opens a menu of
Model default and the levels that model takes. What you pick is sent with this
chat's next turns and nothing else: the model's own setting, and every other
chat, agent and workflow using it, stay as they were. A model that takes no
effort shows no button.

Switching workspace from the corner leaves you in the chat rather than taking
you to the new workspace's workflows: the conversations listed on the left are
the ones held in whichever workspace the corner names.

## Asking again

Under the last answer is a circling arrow: it asks the same question again.
Whatever the dropdown says answers this chat is what answers, so a different
model or agent means picking one first — moving the dropdown and pressing this
is "answer that again, as somebody else".

Nothing is lost by pressing it. The answer it replaces is kept, and the row
underneath says which take you are reading — **1 of 2**, with a chevron either
side — so the one you had is one press away, and stays there.

Only the answer the conversation ends on can be asked again. Anything earlier
has been answered on top of, and a different answer there would rewrite what the
turns after it were replying to.

A chat that ends on your own message with nothing under it - the turn died, was
stopped, or the page lost it - offers **Answer this** under the message, rather
than making you type it again.

## While it works

You do not have to wait for the answer to say something else. **A message
written while the agent is working goes to the turn that is running**, and the
agent reads it at its next step - between two tool calls, not at the end. Until
then it says *Queued - the agent reads it at its next step*, and afterwards
*Read by the agent*, and it is drawn where the agent read it, after the calls it
made before reading it. That is the difference between correcting a piece of
work half way through and stopping it to start again with a better prompt.

What the agent writes beside its tool calls - how it reports progress - appears
as it is written, and every agent is told to say what it is about to do and to
post a line every few calls, so a long turn reads as work going on rather than a
spinner. While a model writes a long tool call or its answer, the chat says
*Writing the answer…* or which tool it is writing, and how much has arrived.
Its thinking is drawn in red, apart from the answer, with how long it took.

A question an agent asks you - whether to expose a port of a box, for one - sits
at the bottom of the chat until you answer it, then moves to where it was asked,
between the calls around it.

**Every chat is answered in a session**, and the mark in its header opens it in
a tab of its own from the moment the first turn starts: the whole transcript,
every tool call, the thinking, the box sessions, the to-do list and the notes
the agent keeps, and what the chat has cost. See *Sessions* under AI. A chat's
agent has the same session tools as a workflow step or a task - notes to self,
the to-do list, the clock, scratchpads, reminders and watchers.

**Progress messages for one message.** How much an agent says while it works
is its own setting, **Progress messages**, on its page. A message can ask for
another level for its own turn only: `!progress-none`, `!progress-low`,
`!progress-medium` or `!progress-high` anywhere in it - with the workspace's own
command marker, `!` unless the workspace chose another. The chat's command menu,
opened by typing the marker, offers the four first, and Tab completes one. The
next message goes back to the agent's own level. **None** is held to by the
server, not only asked for: what the agent writes beside its calls is kept in the
session and not drawn in the chat. The same words work in a Slack message to a
workflow's agent node. They are never looked up as skills.

## Default, Plan and Auto

![A chat in plan mode: the agent has looked and put its plan to you, with
Approve, Keep planning and Reject under it](/screens/chat-plan.png)

The switch beside the reasoning-effort button, before the microphone, sets how
this chat's agent works. A new chat starts in **Auto**. It is per chat, and each
row says what it means when you point at it:

| Mode | What the agent may do |
| --- | --- |
| **Default** | Asks you where a tool needs your leave - exposing a port of a box, for one - and otherwise works as it always has. |
| **Plan** | Only looks, then asks you to approve a plan. It is offered only the tools that change nothing - as each tool's own declaration says, an MCP server's read-only hint included - and anything else it calls is refused with a sentence saying nothing ran. When it knows what it would do, it puts the plan in the chat: what it found, then the steps, each saying what it will change. |
| **Auto** | Goes ahead without waiting for you to allow a step: a call that would ask for your leave runs. It is given nothing it was not granted - Auto lifts the asking, not the limits. |

A plan arrives with three answers under it, and **Or answer in your own words**
beneath them. **Approve** returns the chat to Default and hands the plan back to
the agent to carry out, step by step. **Keep planning** leaves it in plan mode
and tells it to look further and present the plan again. **Reject** leaves it in
plan mode too, and tells it not to carry out any of it but to ask what you want
instead. What you type in the box goes with your answer.

## Times, dates, cost and you

**Each message carries when it was sent**, the date included even for today's,
so a chat read the next morning says which day each line belongs to. That is
the workspace's **Show when each message was sent**, under Chat in its settings,
on unless a workspace turned it off. Each tool call in a turn carries the time
it was made, to the second, whatever the setting.

**What each answer cost** is shown under it - the turn's tokens and, where the
model's page has its prices, their price - and the chat keeps a running total
in the corner of the composer. It is the whole turn, not the last call in it: an
agent that looked something up before answering paid for two rounds. It says
how much of what was read the provider served from its cache where the provider
reports that, because every round sends the whole conversation again, and
without that number a long chat on a local server reads as millions of tokens it
mostly never read twice. Nothing is shown where the provider reported no counts.
It is on for everybody until they turn it off under **Preferences → Answer
Cost**.

**Your avatar** - your initials - is drawn at the top of each of your messages,
on its left, as the agent's is beside its answers. **Preferences → Avatar in
Chat** turns it off.

## While you type

![The composer suggesting how the sentence goes on, in grey after what was
typed](/screens/chat-completion.png)

A workspace that chooses a **Completion Model** in its settings gets two things
in the chat. With none chosen, the composer is as it always was.

**How the sentence goes on.** A short pause after you stop typing, the composer
suggests the rest of the sentence in grey after the caret. **Tab** takes it;
typing on, or **Escape**, puts it away. The model is shown the chat's latest
messages as well as what you are typing, so a suggestion reads as a reply to
what is on screen. How many messages it is shown, how long a suggestion may
be, its time limit and the pause before asking are under Admin → Settings.

**Suggested replies.** Under the latest answer, once it is finished and nothing
is typed, a few short replies you might send next are offered as chips - three
by default. A click sends one as your message, and they go as soon as anything
is sent. They are written once per answer and kept, so reopening the chat does
not ask again. How many (0 for none), how long and how long they may take are
under Admin → Settings → **Suggested Replies**.

![Replies offered under the latest answer](/screens/chat-suggested-replies.png)

## What an answer can hold

An answer is Markdown, drawn as such, and a good deal more than text:

![An answer with a formula, a shell block with Copy and Run, and a
table](/screens/chat-rich.png)

- **Maths.** `$x$`, `$$x$$`, `\(x\)` and `\[x\]` are set as formulas, in a chat
  and wherever else the product draws Markdown - task outcomes, issues. A price
  like "$5 and $10", and anything inside code, stays as written.
- **Writing code**: type three backticks, or paste code, and a box opens for it
  in the message, with a place for its language. Down from its last line, or
  `Escape`, goes back to the message; `Ctrl+Enter` sends from inside it. The
  same in a channel and in its threads.
- **Code** in a fenced block has a bar with its language and **Copy**, which
  takes exactly the block's text.
- **Run on shell blocks.** Beside Copy, an administrator can run a block tagged
  as a shell on the machine the server is on, read what it printed and its exit
  code under the block, and **Stop** it. Only the shells that machine has are
  offered: `powershell` and `cmd` on Windows, `sh` and `bash` on Linux. An
  untagged block never has Run - as often as not it is what a command printed. **Run as
  administrator** asks the operating system - UAC on Windows, pkexec on Linux -
  never Orknux. Admin → Settings → **Run commands from the chat** switches it:
  off for a server, on in the desktop app, until somebody changes it. Every run
  is audited; its time limit and how much output is kept are under Limits.
- **Sound.** An mp3, flac, wav, ogg or m4a under a message plays in the
  browser's own player, with a download beside it. A MIDI file has **Play**,
  which renders it on the server the first time and plays it after. An agent
  that made a sound attaches it to its answer; in a voice conversation, and only
  there, it can play it to you before the answer is read.
- **Video.** A video under a message plays there.
- **Pictures, drawings, wireframes and diagrams** an agent draws for you appear
  above its answer as they are drawn, with a link to open a wireframe or a
  diagram in its editor. A picture an agent draws only to look at itself is not
  put in the chat.
- **Links to what a tool call named.** A tool call that started a run, filed an
  issue, or named a research, a task, a document or any other item with a page
  links to it from its own line, folded or not - *Issue #12: Nightly billing
  export failed three nights running*. The link is there while the turn is
  going and after a reload.
- **Thinking**, where the model thinks, is a folded red card where it happened:
  before the answer, or between two tool calls.

![An agent that filed an issue: the call's line links to the issue it
filed](/screens/chat-item-link.png)

## When the agent asks you

Some things an agent cannot do without you, and it asks in the chat rather than
guessing. What a request means is not one of them until it has looked: handed
something unclear - *check this*, a bare mention in a Slack thread - an agent is
told to read the earlier messages in its session and the thread it came from
first, and to ask only when that does not settle it. The question sits at the bottom of the chat until you answer it, then
moves to where it was asked.

- **A question with options** - one row per answer with a line on what each
  means, several to tick where the agent allows it, and a box for your own
  words. Agents use it for any question whose answers they can list.
- **Tools it lacks.** Rather than saying it cannot do something, an agent can
  list the tools it could be given - built-ins switched off for it, the
  workspace's and plugins' tools, MCP servers, Orknux access - and ask for the
  ones it needs, each named with what it does, with **Accept** and **Refuse**.
  Accepted tools are the agent's for good, recorded as a change to the agent.
- **A box, or a connection** of the workspace's to use, accepted or declined
  the same way.
- **Leave for a step**, such as exposing a box port - unless the chat is in
  **Auto**.

## Reviews

A conversation can be reviewed: a score from 1 to 5 and a few words. **Send a
review** in the chat's **+** menu writes one; telling the agent what you thought
works too - it sends the review itself. A review is drawn in the chat where it
was sent, and Admin → Reports → Ratings lists every one. A review taken back
stays in the chat marked *taken back*, with a line where it was taken back, and
no longer counts in the reports.

## Goals

`/goal <what> until <condition>` sets the agent a goal rather than a question:
it works at it, a reviewer judges each iteration against the condition, and it
goes on until the condition is met or the iterations run out. `until` may be
left out, and the goal is then its own condition - `/goal the tests pass`. `max <n>` sets
how many, `reviewer <model>` which model judges, both optional. The status of
a running goal is drawn above the message box with its iteration, `/goal` says
where it stands, and `/goal stop` ends it. Stop ends it too. The reviewer is a
temporary agent of the conversation's with no tool at all: it is handed what
it judges and changes nothing.

## Timers above the message box

An agent can put **widgets** above the message box: timers and stopwatches that
tick as you watch, appearing mid-turn without a reload. "Give me five minutes
for the tea" is then a timer you can see rather than a promise. You can
**Pause**, **Resume**, **Reset**, **Lap** and **Remove** them yourself, and the
agent is told to look at how they stand before it acts on one. A timer the agent asked to
be woken by tells it when it ends.

A timer **chimes** when it reaches nought in the chat that is open. That is the
workspace's **Chat timers sound when they end**, under Chat in its settings, on
by default; an agent makes one timer sound or stay silent only when you tell it
to. **Widgets Per Chat** (8) and **Longest Chat Timer** (a day) are Admin
settings. Widgets belong to a chat - a workflow step has no message box to draw
one over.

## Attachments

The **+** to the left of the composer attaches files — several at once — a
picture pasted into the composer is attached the same way, and files dropped
anywhere on the chat are attached as the button attaches them. A message may carry
only an attachment, with nothing typed. Files are stored on the server, in a
directory of their own per workspace, and are shown **under the message they
came with**: yours, or the answer of the turn that drew or filed them. A chat's files are as private as
the chat: they are readable by whoever the conversation belongs to rather than
by everybody who can see the workspace, and one still sitting in a composer
belongs to whoever uploaded it until the message carrying it is sent. An issue's
files are different, and deliberately so - those belong to the people working
the issue, which is the whole workspace. Images are previewed in the chat
and are sent to the model as images, so a model that can see will describe what
is in the picture.

**Every file reaches the agent.** A PDF, a log, a spreadsheet or any other file
attached to a message is kept where the agent's tools can read it - at any size
the upload limit takes - and the agent is told how. An SVG is shown to the model
drawn, since no provider reads one as a picture. A sound or a video is sent to
the model itself only where the model's page has **Takes audio** or **Takes
video** on, and only with the turn it came with; a model without it, or a file
over Admin → Settings' limit for sound or video (20 MB each), is refused in a
sentence before the model is asked. A MIDI file is read rather than heard - its
tracks, tempo and every note - since no model hears MIDI. How large any file may
be is Admin → Settings → **Largest file**.

Attachments can be switched off for the whole installation. When they are off,
the button is not offered.

## Speaking instead of typing

The microphone to the left of Send records, and sends what it recorded to the
workspace's speech-to-text model. While it records, a meter shows what it is
hearing across five registers — a muted microphone and a working one look
identical otherwise.

Recording is converted to 16 kHz mono WAV in the browser before it is sent,
because that is what transcription servers actually decode.

The words appear in the message box while you speak, and are put right as more of
the sentence is heard. Pause as long as you like: the microphone stays open until
you press it again. Nothing is sent by itself - read it, mend a word, then press
Send, which also closes the microphone. The same microphone is in a channel's
message box and in a thread's.

Your **Microphone Shortcut**, `Alt`+`R` unless you choose another under
**Preferences → Appearance**, starts and stops the microphone of the box you are
typing in, or the last one you used, in a chat, a channel or a thread.

The microphone appears only once the workspace has a transcription model. A
browser opens it only on an https address or on the computer Orknux runs on; the
desktop app has no such limit.

## Talking to it

**Voice** — the filled circle with a waveform in it, beside the microphone at
the end of the message box — holds the conversation out loud: it listens, sends
what it heard, reads the answer back, and listens again — no key pressed
between turns.

The panel is one large circle, and the circle is the state:

| It looks like | It is |
| --- | --- |
| Moving with your voice | **Listening** — speak, and it answers when you stop |
| Breathing on its own | **Thinking** — the model has your turn |
| Ringing outward | **Speaking** — reading the answer back |

A turn ends when you stop talking: two and a half seconds of quiet, once it has
heard speech, is taken as your turn ending — nothing is sent while a room is
merely quiet. What counts as speech is measured against the room rather than
against a fixed loudness, so a quiet voice in a quiet room is still a voice. A
microphone nothing else has closed gives up after ten minutes, which is a fuse
for one left open in an empty room and not a limit on how much you may say.

A workspace can move all of these, under **Workspace Settings → Voice**, because
none of them is a fact about audio that one answer settles — it is a room, a
microphone and a person, and those differ:

![Workspace settings: the models a chat may speak and listen with, and the three
boxes voice mode is governed by](/screens/workspace-settings.png)

| Setting | What it does |
| --- | --- |
| Pause Before It Answers | How long you can go quiet before it answers. Raise it if it cuts in while you are still talking; lower it if it sits there after you have finished |
| Voice Above The Room | How far above the room's own noise a sound has to stand to count as a voice. Turn it down if it stops while you are still talking, or if you speak quietly; up where a fan or a conversation behind you is heard as you and the turn never ends |
| Unattended Microphone | How long an open microphone stays open where no pause ever comes |
| Talking Over The Answer | How long you keep talking over an answer before it stops and listens. A length rather than a loudness, because what has to be kept out is a short noise - a cough, a door, the application's own voice getting past echo cancellation. A second by default - half a second still let a word said to somebody else in the room stop the answer. 0 where the answer stops on nothing |

Each box is empty until somebody sets it, and empty is voice mode's own value —
what the empty box says. Emptying one again puts it back rather than leaving it
on whatever was set last. A value outside what is allowed is refused when it is
saved, in a sentence naming what is allowed.

Tapping the circle interrupts: while it is thinking or speaking, it drops that
turn and listens; while it is listening, it takes what you have said so far as
the whole turn. Dropping the turn stops the model as well as the listening —
the request is aborted and the server hangs up on the provider, so nothing goes
on being written and charged for after you have said you are not interested. An
answer that was stopped is not written to the history: the chat keeps your
question and no answer, rather than half a sentence attributed to the model.
**Stop** beside the send button does the same for a typed turn.

**The microphone does not close between turns.** Anything said while the model
is thinking or the answer is being read is held rather than lost, and is sent
when the turn comes round — the panel shows it under the circle, marked
**Waiting**, so you can see it was caught. A second thing said while one is
already waiting is added to it, since both were said to the same turn. Cutting
in with the circle throws the waiting message away: it means "listen to me now",
and answering what you had already moved on from is not that. **Cancel** beside
a waiting message throws it away without cutting in.

**Talking while it thinks waits, unless the workspace says otherwise.** By
default a model still working out its answer is left to finish, and what you
said while it thought waits for the turn after - a follow-up said into the gap
is added to the conversation rather than replacing the question. A workspace
that turns on **Talking while it thinks stops it too** gets the other way:
talking for as long as *Talking Over The Answer* asks stops the model and
listens, as talking over the answer does, and what you said is the next turn.

**Mute** on the panel - or your **Voice Mute Shortcut**, `Alt`+`M` unless you
chose another in Preferences - stops it hearing you. Muted, nothing you say is
heard, transcribed or sent, and the answer being read aloud goes on; the panel
says *Muted* and which keys speak again, so the conversation stays open while
you are not part of it.

You can type as well as speak. The message box stays live while the panel is
open, and what is sent from it is a turn like any other — held by the same rules
and read back aloud in the same way.

The transcript stays beside the panel, and a spoken conversation lands in it
exactly as a typed one does — same chat, same history, and the same *Waiting for…*
under the turn while the model works — so the conversation can be read back
afterwards rather than only remembered. What it made of your last turn is shown
under the circle, where a mishearing is obvious.

Voice is offered only where the workspace has both a transcription model and a
speech model. A turn that fails — nothing transcribed, a provider that will not
answer — says so and goes back to listening rather than ending the conversation.

**How fast it reads.** **Reading speed**, beside **Mute** on the panel, sets how
fast the answer is read, from 0.75× to 2×; **Default speed** is the
installation's own pace. The choice is kept in your browser, and it applies to
the speaker under an answer as well. A local speech server that ignores the
speed reads at its own pace.

Voice is always on the chat bar. Where the workspace has no speech or
transcription model it is drawn off rather than hidden, and pointing at it says
which model is missing and links to where it is chosen. A workspace that does
not want it at all ticks **Hide the voice mode button** in its settings' Voice
card.

## Listening instead of reading

The speaker under an answer reads it aloud, using the workspace's text-to-speech
model. Pressing it again stops; so does leaving the chat, since an answer read
aloud over a conversation nobody is looking at is a voice from nowhere.

Reading starts on the first sentences rather than on the whole answer, so a long
one begins about as quickly as a short one; the rest is made while what you are
hearing plays. The button says it is working until sound actually starts,
because a control that looks inert gets pressed twice. Only one answer is read
at a time, and while it is read a bar and a percentage beside the speaker - and
under voice mode's caption - say how much of it has been heard.

What is read is what the answer *renders to*, not the markdown it is written in:
no asterisks, no backticks, no hashes in front of a heading, and a link is read
as its text rather than as its address. A fenced code block is announced rather
than read out — a block of code said character by character is minutes nobody
can follow, and saying nothing at all leaves the answer referring to something
you were never told was there.

The audio is played and not kept: nothing is written to the server, and the
speaker appears only once the workspace has a speech model.

## Attachments, previewed

A picture the agent drew is a picture like any other: it is under the answer
that drew it as soon as it is drawn, without a reload, and clicking it opens it
over the conversation. There is no longer a strip of files above the composer.

![A chat that drew twice - a snowy pine forest, then a harbour town at dusk - with
each picture under the answer that drew it](/screens/chat-pictures.png)

Clicking a picture in a chat opens it over the conversation rather than in a new
tab, with the arrow keys stepping between the pictures in the same group.
Anything that is not a picture downloads instead — the server sends those as
attachments, so there is nothing a viewer could show.

![The snowy pine forest from that chat, opened over the
conversation](/screens/picture-viewer.png)

## The Ask AI button

![The quick chat, open over a page and answering about what is on it](/screens/quick-chat.png)

The **quick chat** — the button says **Ask AI**, workspace settings calls it the
Quick Chat Model, and it is the same thing. It is not the chat this chapter is
otherwise about: an installation with chat switched off still has it, and what
takes it away is choosing None for its model.

Bottom right of every page except this one, a small panel that answers about
**what you are looking at**. Not here, because a second conversation floating
over the one you already have open is two boxes to type a question into. It is told which page you have open, so "why did this fail" on a
run page means that run, and it can look up the workspace's workflows, runs and
agents to answer.

It reads and nothing else, unless the workspace says otherwise — **Let it make
changes** under Settings. Off, it says plainly that it cannot. On, it can act on
the workspace when asked: start a run, repeat a past one on the same input, and
turn a workflow or an agent on or off. Those are real — a run that messaged
somebody messages them again, and a workflow switched off stops answering its
trigger.

Nothing deletes, either way. There is no tool here that removes a workflow, a
run or a credential, whatever the switch says.

Off is the default, including for a workspace that has already chosen a model:
the panel opens over whatever somebody happens to be reading, and a model that
decides "run it" from a question is a worse mistake there than on a page with a
button on it.

Nothing it is told is written down: the conversation lives in the browser until
the panel is closed.

Which model answers is also set per workspace, and the button appears only once
one has been chosen.

## The conversation list

![The chats held, newest first, with how many answers are waiting in
each](/screens/chat-list.png)

The column on the left holds the workspace's chats. **Beside a chat's name is
how many answers arrived since you last had it open** - a pill and a bold name,
so news stands out in a long list - and opening the chat clears it. An answer
that finishes in a chat you left counts at once; one that lands in the chat you
have open while the window is in the background waits for you to come back.

A new chat is named once at its start, by the workspace's naming model, and
again every few exchanges as the conversation moves on - how many is an Admin
setting. While it is being named it says *Naming this chat…* in its title, with
a spinner beside it in the list. A model that does not answer within Admin
Settings' **Chat Title Time Limit** (30 seconds), or answers with nothing
usable, is passed over for the chat's own model, and a chat no model could name
is named from its first words. A chat nothing was said in sorts by when it was
made.

**Chat opens a new chat by itself** where the workspace has none yet, and the
list can be dragged wider by its edge - the width is remembered, and a
double-click puts it back.

## Channels

A **channel** is one conversation for several people and several agents.
Channels are listed in a section of their own, **Channels**, above your own
**Chats** - the ones spoken in most lately first, as many as **Channels Listed**
in Preferences says (5), and the rest behind *Show all*. The **+** beside the
section starts one: give it a name, tick the people, and tick the agents.

**An agent is added to reply one of two ways.** *When mentioned* waits until a
message names it. *When it judges it should* also reads every message a person
writes and decides whether it is for it - one short yes-or-no question to its
own model, with no tools - and an agent that takes a turn and finds it has
nothing to add answers PASS, which nobody sees. Either way an agent named in a
message answers it.

**Name somebody with @.** Typing **@** in the message box offers the people and
agents in the channel, and after them the workspace's people and agents who are
not in it yet, marked *invite*; every one is marked *Person* or *Agent*. Arrows
choose, and Enter or Tab puts the name in - choosing somebody marked *invite*
adds them first (an agent joins answering *When mentioned*). A line that names
you is marked.

**Name everybody with @all, or those here with @online.** The first two things
**@** offers are the group mentions. **@all** is everybody in the channel but
you; **@online** is those of them online now - a person with the workspace open
in a tab they are looking at, or with an MCP client connected to it, and an agent
that is enabled. Each offer says how many it reaches, and whether the agents
answer in this channel. They are for notifying people: each person reached is
told as a mention tells them (the bell, the unread mark, the highlighted line),
the message is drawn with the mention in the mention colour, and a line under it
says who it reached when it was said. The agents they reach **do not answer**,
unless the channel's setting - in the members panel, *@all and @online also ask
the agents here to answer*, off by default - is on. Naming an agent works as
before either way.

Everybody in a channel sees every line as it is written. Agents answer one
at a time, each reading what the one before said; while one works, the line
above the message box says **"<Agent> is working…"**. Click it to see what it
is doing - its thinking and the tools it calls, as a chat shows its own turn,
the newest at the top; **Newest first** in the panel turns the order round, and
your browser remembers it - or right-click it for **Open session**, the agent's own record of the
conversation, and **Stop**. An agent that could not answer - its model
unreachable, say - says so in its own row, under the line it was answering.
Beside it, an agent deciding whether a message is for it says **"<Agent> is
reading…"**, and those named who have not had their turn yet say **"<Agent> is
waiting to answer"**.

Under a message, small faces say who has read up to it, as in Teams: each
person and agent once, under the newest message they have read - hover them for
who and when. An agent has read a message once its turn took it in, even when it
decided the message was not for it, or had nothing to add.

**React to a message** rather than answering "ok": hover it, click the small
face at its corner, and choose an emoji - eight common ones, and more behind
**…**. The reactions are drawn under the message as chips, "👍 2", hover one
for who; click a chip to add yours, or click it again to take yours back.
Everybody in the channel sees them as they happen. Agents see them too, beside
the message, and an agent may react itself with the built-in tool
`chat_react` - at *Offer* on its Tools list - instead of writing "done".

**An agent asked for work answers in a thread.** Name an agent for a job that takes a while and it says so first, in a reply under your message - what it took on, whether it does it itself or in a task (with the task's link) - and posts real progress and blockers the same way, then its answer. They are replies quoting your message, so everybody in the channel sees them while the work runs and finds them again after a reload. While it works, the line above the message box says so; the server can also post a line for an agent that has said nothing yet, which is off until you set a time for it (Admin, Settings, *How long an agent works in a group chat before it is said to be on it*). Asked about work a task already does, it says so and links the task rather than starting a second one. "Is working" goes when the turn ends - finished, failed or stopped.

A name written with **@** - a person's username, an agent's name - is drawn
set apart in the message, and your own more strongly. Written in backticks, it
is code and is left alone.

**The message box offers what a chat's does.** **/** at its start lists the
commands - */workflow*, */issue*, */runs*, */schedules* - which act in the
workspace as you, and whose answer only you see; nothing is said in the channel.
A word starting with the workspace's command marker (**!** unless it was
changed) lists the skills the channel's agents have, for the agent you name to
load. Where the workspace has a Completion model, a pause in the typing draws
how the sentence might go on in grey; **Tab** takes it and **Escape** puts it
away. One list is open at a time, and the arrows, Enter, Tab and Escape go to it.

Agents may name each other, and an agent named by another answers it - but only
so often: after a person writes, agents may answer each other three times - Admin
Settings -> Limits, **How many times agents in a group chat may answer each
other** - and then wait for a person again. So two agents cannot talk for ever.

Only the members of a channel can read it, people and agents alike. An agent in a
channel, with Orknux access on its settings page, can also list, read and post in
that channel from anywhere else it works - a chat, a task, a workflow - so
somebody who may talk to the agent can have it tell them what is said there. It
reaches no channel it is not in. **Members** at its top lists who
is in it, each marked *Person* or *Agent*. **Add people or agents** there is one
field: type to narrow the workspace's people and agents who are not in it yet,
and click one to add it. An agent joins answering *When mentioned*, which its
row in the list changes. The channel is renamed there too, and members taken
out; each change is in the workspace's audit log. Anybody may leave, except the
last person; the person who started it, or a workspace administrator, may
delete it.

**What happens in a channel is said in it.** Between the messages, in a small
centred line, the channel says who started it, who was added and by whom -
several added at once are one line - who was taken out, who left, what it was
renamed to, and when an agent was set to reply another way. A new channel opens
on *… started the channel* rather than on an empty page. Everybody in it sees
these lines as they happen and after a reload, and somebody added later reads
the ones from before they came. They are not messages: they never count as
unread and never wake an agent. An agent does read them, among the messages,
when something else has it answer - that is how it knows who is there.

**Reply in a thread.** Point at a message in a channel and choose **Reply in thread**: a panel opens beside
the channel with that message, its replies and a box to answer in. A reply stays out of the channel's own
messages; under the message that opened the thread the channel says how many replies it has, and beside it, in a
coloured pill, how many of them you have not read yet; clicking that opens the thread again and reads them. A thread is one level: replying to a reply adds to the same thread. An agent named
with **@** in a thread answers in it, and reads only that thread with the last few messages of the channel
before it, so it knows what the thread is about; an agent set to reply *When it judges it should* judges a
thread's replies the same way. An agent asked in the channel itself reads the channel's own messages, not
the threads under them. Replies count as unread like any message, and whoever opened a thread or replied in
it is told on the bell when somebody else replies there - unless the reply names them, quotes them or makes
an @all, which tells them already. A bell that points at a reply opens its thread. **Reply** is something
else: it quotes a message in the channel itself, and a reply in a thread may quote one as well. A direct
conversation has no threads.

**Who has seen a thread's replies.** The last reply each member has read carries the same eye as a message of
the channel. A person has read a thread once they opened it; an agent, once it was asked something there. A
channel that would rather not show it unticks *Show who has seen the replies in threads* in its members list.

## Talking to a person

**A chat can be with a colleague rather than an agent.** The list a new chat
chooses what answers from offers the workspace's people too - everybody who
can open the workspace, less you - after the agents, each row marked *Agent*,
*Person*, or with Claude Code's mark for *My Claude Code*, and the search above
it finds a person by name or by username. Choosing a person opens a **direct
conversation** with them; the empty chat the list was opened from is not kept.
Choosing the same person again - from either side - opens the same
conversation, never a second one.

A direct conversation is listed among your **Chats**, not among Channels,
under the other person's name and with their face; for them it is listed under
yours. Beside it is how many lines you have not read, and what either of you
writes reaches the other's page as it is written, as in a channel - it is a
channel of exactly two people underneath, and it is behind the same switch:
where an administrator has switched **Channels** off, there are no direct
conversations either.

**Only the two of you can read it** - not another member of the workspace, and
not an administrator - and any agent you add, as in a channel. Starting one is in the workspace's audit log; nothing
said in it is. Nobody else can be added, and it cannot be renamed: start a
channel to talk with more people. An agent can be: **Members** adds one, which
answers when named with **@**, and the conversation stays a direct one; adding
or taking out an agent is said in the conversation, as in a channel. Hiding it
is your own business and says nothing.

Neither of you deletes it, because it is the other person's too. **Hide
conversation** under **Members** takes it out of your own list until either of
you writes in it again, or you choose that person again; nothing said in it is
lost, and the other person keeps it.

## Importing chats from Claude

Press the import icon beside **+ New** under **Chats** to bring conversations in from
Claude. You can select one or more exported files — a **claude.ai** export
(`conversations.json`, a single conversation `.json`, or the `.zip` archive),
or **Claude Code** session transcripts (`.jsonl`) — paste JSON or JSONL
directly, or press **Choose folder…** to bulk import from a Claude directory
such as `~/.claude/projects`.

The format is detected automatically. When importing a folder, subagent
transcripts under `subagents/` and non-chat files (such as `history.jsonl` or
settings JSON) are skipped. Thinking blocks are preserved in the chat's folded
reasoning rather than added to the conversation thread, and tool calls/results
are omitted so the imported chat can continue cleanly with any agent, model or
My Claude Code.

## Finding a conversation

**Search content** looks inside the messages rather than only at chat names. It
is off by default: most searches are for a chat by its name, and reading
everything ever said is a different question.
