/**
 * Prose in the open, wherever it still is.
 *
 * The report that started this was one checkbox. The workspace settings page
 * had a (?) on the model field and a four-line paragraph under the switch
 * directly below it - the same screen, both conventions - and it was the third
 * such report in twenty minutes. The four checks already in this folder each
 * drive a screen somebody had already converted and assert that particular
 * screen stayed converted; none of them could say anything about the screen
 * nobody had looked at yet, which is where every one of those reports came
 * from. This one is written the other way round: it starts from the whole of
 * `src/` and asks what is left.
 *
 * ---------------------------------------------------------------------------
 * How a paragraph under a field is recognised
 *
 * Not by a list of class names. A list of names is defeated the first time
 * somebody writes `styles.blurb`, and this codebase already spells the same
 * idea eleven ways - fieldNote, fieldHint, settingNote, checkboxHint, paramHint,
 * parameterNote, choiceNote, hint, note, emptyNote, disclaimer.
 *
 * What they have in common is not the name, it is the paint. Every one of them
 * is a rule in a CSS module that sets `color: var(--color-text-muted)` (or
 * -secondary, or -tertiary) together with a font-size below the body's. That is
 * the house style for "small grey words underneath something", and a new class
 * of this kind will be written the same way, whatever it is called, because
 * that is what makes it look like the others.
 *
 * So the first half of the signature is read out of the stylesheets: every
 * class painted muted-and-small. The second half is read out of the JSX: the
 * element's *own* text - not a child's - containing an unbroken run of at least
 * five hard-coded words. That second half is what separates a paragraph from a
 * badge, a column heading or a label: those hold one or two words, or they hold
 * `{value}` and no hard-coded words at all. An explanation is always a sentence
 * somebody typed.
 *
 * And one particular affordance by name: the ⓘ. Five pages carried their
 * explanation in a footer with an info icon beside it - an icon plus prose,
 * which is the same job the (?) does and a second convention for doing it. The
 * icon is looked for directly, because "one affordance for one job" is the
 * whole point and a check that only counted paragraphs would pass a page that
 * moved its paragraph behind a different picture.
 *
 * ---------------------------------------------------------------------------
 * How something is allowed to stay
 *
 * Two tables, and the difference between them is the difference between a class
 * that never explains a field and a call site that happens not to.
 *
 * `NOT_A_FIELD_NOTE` is the first: a handful of classes whose job is to carry a
 * *page's* or a *card's* own sentence. A page subtitle sits under the heading
 * and names the page; a Danger Zone card's message is about the button beside
 * it. Neither is a field's explanation and neither ever will be, so they are
 * excused once by name rather than a hundred times by call site.
 *
 * `IN_THE_OPEN` is the second, and it is the one that matters: every remaining
 * block of prose in the interface, one line each, with a `because` from a fixed
 * vocabulary and a sentence saying why. The vocabulary is the rules file's list
 * of what still belongs in the open, and nothing else is a valid answer:
 *
 *   'status'   the state of the thing being looked at, or the result of
 *              something the reader just did
 *   'error'    an error or a warning
 *   'label'    a sentence that is part of the field's label - a unit, an
 *              option's own name
 *   'in-flight' another agent is converting this file right now; the entry
 *              names them and comes out when they land
 *
 * An entry that names none of those does not compile as an exemption, and an
 * entry whose sentence has left the interface fails as loudly as an unlisted
 * one - so the table cannot rot into a list of screens that no longer exist.
 *
 * This is deliberately not a check that can tell teaching from status by
 * itself. It cannot: "No sessions yet" and "A session is one running
 * conversation" are the same shape to a parser. What it can do - and what stops
 * the whack-a-mole - is refuse to let any of it be unaccounted for. A new
 * paragraph under a new field fails this check the moment it is written, and
 * the only ways to make it pass are to move it behind a (?) or to write down,
 * in this file, which of the four things it is.
 *
 * ---------------------------------------------------------------------------
 * The browser half
 *
 * The source half above is the valuable one: it runs in a second, it reads
 * every file, and a page that fails to render cannot hide anything from it. The
 * browser half is there for the thing source cannot see - what a real page
 * actually draws under a real control - and it walks the routes out of
 * `src/navigation.ts` rather than a list written here, because a list written
 * here is a list that stops covering the page somebody adds tomorrow.
 *
 * It is structural rather than class-based, because a production build hashes
 * the class names away: for every input, select and textarea on the page it
 * finds the field that control stands in and reads whatever text the field
 * prints *after* the control. Five words or more of that is a paragraph under a
 * field, and it has to be in the same table.
 *
 * ORKNUX_SOURCE_ONLY=1 runs the source half alone, which is what a pre-commit
 * hook or a machine with no server on 5173 wants.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// What is allowed to be in the open

/**
 * Classes that carry a page's or a card's own sentence, never a field's.
 *
 * Excused once by name because the shape is structural: each of these sits
 * under a heading or beside a button, and none of them has ever been an
 * explanation of a control. A `fieldNote` under an input is a different thing
 * and is not on this list.
 */
/**
 * How many sentences an excuse of the subtitle family may cover.
 *
 * The export dialog was reported with four lines of prose under its title. It
 * had not been missed - it was excused, by `dialogMessage` being on this list
 * as "the line under a dialog title". The class was right about what it is for
 * and said nothing about how much of it there may be, so a paragraph wearing it
 * inherited a subtitle's exemption.
 *
 * A line is excused because it names the thing, and naming takes a sentence or
 * two. Past that it is teaching, whatever it is wearing, and teaching goes
 * behind the (?) beside the heading it belongs to.
 */
const A_LINE = 2;

const NOT_A_FIELD_NOTE = [
  {
    class: 'subtitle',
    upTo: A_LINE,
    why: 'the line under a page heading. It names the page, is drawn above everything rather than under a control, and is not a second icon convention - there is no affordance to hide it behind',
  },
  { class: 'cardSubtitle', upTo: A_LINE, why: 'the same line, under a card heading rather than a page one' },
  { class: 'panelSubtitle', upTo: A_LINE, why: 'the same line, at the top of a side panel' },
  { class: 'dialogMessage', upTo: A_LINE, why: 'the line under a dialog title, saying what the dialog is for' },
  {
    class: 'dangerMessage',
    why: 'the body of a Danger Zone card, whose subject is the button beside it. There is no field here to put a (?) on, and the card exists to be read',
  },
  { class: 'dangerNote', why: 'the same card, where the sentence sits on the row rather than in a block' },
  {
    class: 'leaveOutLead',
    why: "the lead of one step of the import wizard, above the list that step is asking about - that step's own sentence, the way a dialog message is the dialog's",
  },
  { class: 'questionsLead', why: 'the same, for the step that asks about what a file could not carry' },
  { class: 'arrival', why: 'the same, for the step that says what an imported workflow arrives as' },
  { class: 'ideaLine', upTo: A_LINE, why: "a suggestion card's own line under its title, on the button it describes rather than under a field" },
];

/**
 * Every remaining block of prose the interface prints in the open.
 *
 * `says` is the opening of the sentence, which is how the same table serves the
 * source half and the browser half: one reads it out of the JSX, the other off
 * the rendered page. `because` is from the vocabulary in the note at the top of
 * this file, and `why` says which of the reader's questions it answers.
 */
const IN_THE_OPEN = [
  // ---- My GPT ------------------------------------
  {
    file: 'src/components/MyGptSettings.tsx',
    says: 'Not used while Automatic review approves.',
    because: 'status',
    why: "the state the rules under it are in, drawn only while they do nothing",
  },
  {
    file: 'src/components/CodexGuide.tsx',
    says: 'This app can connect it: choose the folder',
    because: 'label',
    why: "a step of the connecting guide, as in Claude Code's: the instructions are what was opened",
  },
  {
    file: 'src/components/CodexGuide.tsx',
    says: 'A newer version of this app connects My GPT by itself.',
    because: 'label',
    why: "a step of the connecting guide, as in Claude Code's: the instructions are what was opened",
  },
  {
    file: 'src/components/CodexGuide.tsx',
    says: 'On the computer it should work on, with Node.js installed.',
    because: 'label',
    why: "a step of the connecting guide, as in Claude Code's: the instructions are what was opened",
  },
  {
    file: 'src/components/CodexGuide.tsx',
    says: 'Run this in the folder Codex should work in.',
    because: 'label',
    why: "a step of the connecting guide, as in Claude Code's: the instructions are what was opened",
  },
  // ---- Where new issues go ------------------------
  {
    file: 'src/pages/workspace/ProjectForm.tsx',
    says: 'This project has no open sprint.',
    because: 'status',
    why: 'why there is no sprint to choose in the place the list of them is drawn',
  },
  // ---- What a workspace copy could not bring --------------------------------
  //
  // The result of pressing Duplicate, drawn once under the button that did it:
  // which variables and which credentials the copy left behind on purpose. A
  // report of what just happened, with a list after it, not advice on a field.
  {
    file: 'src/pages/admin/AdminPage.tsx',
    says: 'These variables came without their values and need setting:',
    because: 'status',
    why: 'what the copy just left behind, introducing the list of what to set',
  },
  {
    file: 'src/pages/admin/AdminPage.tsx',
    says: 'These came without their credentials and need setting:',
    because: 'status',
    why: 'what the copy just left behind, introducing the list of what to set',
  },
  // ---- Admin -> Updates: what runs, and what can be chosen --------------
  //
  // Each line is the state of this installation's releases - whether updating
  // is switched on, how it was started, whether anything newer or anything
  // kept exists - or the result of the press that chose one. Nothing here
  // explains a control.
  {
    file: 'src/pages/admin/AdminUpdatesPage.tsx',
    says: 'Chosen. This server was not started by the image, so restart it to run the release.',
    because: 'status',
    why: 'the result of choosing a release on a server that cannot restart itself into it',
  },
  {
    file: 'src/pages/admin/AdminUpdatesPage.tsx',
    says: 'Updates are turned off on this installation (ORKNUX_SELF_UPDATE).',
    because: 'status',
    why: 'the state of the installation, and the only thing the page shows when updating is off',
  },
  {
    file: 'src/pages/admin/AdminUpdatesPage.tsx',
    says: 'This server was not started by the image; after an update, restart it yourself.',
    because: 'status',
    why: 'how this server was started, which decides whether an update takes effect by itself',
  },
  {
    file: 'src/pages/admin/AdminUpdatesPage.tsx',
    says: 'The official server offers no releases yet.',
    because: 'status',
    why: 'an empty list of releases on offer',
  },
  {
    file: 'src/pages/admin/AdminUpdatesPage.tsx',
    says: 'Turned off for this installation.',
    because: 'status',
    why: 'the state of one source - official server, upload or URL - that the installation switched off (#589); drawn in place of its controls',
  },
  {
    file: 'src/pages/admin/AdminUpdatesPage.tsx',
    says: 'It lists nothing newer than what runs.',
    because: 'status',
    why: "what Check just found in the repository's releases.json (#589), in the place the rows would have been",
  },
  {
    file: 'src/pages/admin/AdminUpdatesPage.tsx',
    says: 'This is the newest release.',
    because: 'status',
    why: 'an empty list of releases newer than the running one',
  },
  {
    file: 'src/pages/admin/AdminUpdatesPage.tsx',
    says: 'No release is kept yet.',
    because: 'status',
    why: 'an empty list of releases kept in the database',
  },
  {
    file: 'src/components/WorkspaceMenu.tsx',
    says: 'No workspace by that name.',
    because: 'status',
    why: 'the workspace menu narrowed to nothing by what was typed into its box',
  },
  {
    file: 'src/pages/explore/DiagramLinkSearch.tsx',
    says: 'Nothing by that name. An address starts with https://',
    because: 'status',
    why: "a link search narrowed to nothing by what was typed, in place of the rows; the second sentence is what would have been offered instead",
  },
  {
    file: 'src/pages/explore/DiagramHistory.tsx',
    says: 'Pick a version to see it.',
    because: 'status',
    why: 'the history preview with nothing picked, saying what fills it',
  },
  {
    file: 'src/pages/explore/DiagramHistory.tsx',
    says: 'This is the diagram as the canvas shows it now.',
    because: 'status',
    why: 'the newest row picked, which has no saved picture: the canvas behind the panel is it',
  },
  {
    file: 'src/pages/explore/DiagramHistory.tsx',
    says: 'This version cannot be drawn.',
    because: 'error',
    why: 'a saved version whose picture could not be made, in place of the picture',
  },
  {
    file: 'src/pages/admin/AdminUpdatesPage.tsx',
    says: 'Asking orknux.ai for a newer package…',
    because: 'status',
    why: 'the desktop package check while it waits, in the place its answer will be',
  },
  {
    file: 'src/components/AccessTokens.tsx',
    says: 'The MCP tools this token may call, and no others.',
    because: 'label',
    why: "the Custom choice's own label for the list under it: what ticking a tool means, and that outside MCP the token only reads",
  },
  {
    file: 'src/components/AccessTokens.tsx',
    says: 'Every workspace you can see. Add one to hold the token to the ones listed.',
    because: 'status',
    why: 'what the Custom token reaches while its list of workspaces is empty, in the place the list would be',
  },
  {
    file: 'src/components/McpConnect.tsx',
    says: 'A directory account cannot make its own. An administrator makes it under',
    because: 'label',
    why: "the connect dialog's token step for a directory account, which cannot make one: who does, and where, around the link to it",
  },
  {
    file: 'src/components/McpConnect.tsx',
    says: '. It is you by another door',
    because: 'label',
    why: 'a numbered step of the connect dialog, whose whole content is the steps; it says where the token in the step comes from, around the link to it',
  },
  {
    file: 'src/pages/design/DesignImageEditorPage.tsx',
    says: 'Describe a picture on the right and generate it.',
    because: 'status',
    why: 'the empty canvas before the first picture, saying what fills it',
  },
  {
    file: 'src/components/NotificationBell.tsx',
    says: 'Notifications could not be loaded. Open the bell again to retry.',
    because: 'error',
    why: 'the bell whose list failed to load, saying so where the list would be',
  },
  // ---- Lists with nothing in them, and lists a search emptied ------------
  //
  // Eleven of these arrived together: the plugins screens and the three
  // workspace lists that gained a search box in 0.9.8. Each says what state
  // the list is in - empty, or emptied by what was typed - which is the first
  // thing in this file's vocabulary and not teaching at all.
  {
    file: 'src/pages/workspace/TaskPage.tsx',
    says: 'It has not written any.',
    because: 'status',
    why: "the state of the task's scratchpads - none yet - on the list that would have shown them (#575)",
  },
  {
    file: 'src/pages/workspace/TaskPage.tsx',
    says: 'Could not load the scratchpads.',
    because: 'status',
    why: "what the task's scratchpad list is showing when its one query did not answer (#575)",
  },
  {
    file: 'src/pages/admin/AdminPluginsPage.tsx',
    says: 'No plugins loaded yet. The Catalog tab is where they come from.',
    because: 'status',
    why: 'the state of the installation, on the list that would have shown them, with the one thing to do about it',
  },
  {
    file: 'src/pages/workspace/SessionDetailPage.tsx',
    says: 'None in this session yet.',
    because: 'status',
    why: 'the state of the scratchpad panel - empty - on the list that would have shown them (#429)',
  },
  {
    file: 'src/pages/workspace/SessionDetailPage.tsx',
    says: 'Could not load the scratchpads.',
    because: 'status',
    why: 'what the scratchpad panel is showing when its one query did not answer (#429)',
  },
  {
    file: 'src/pages/workspace/SessionDetailPage.tsx',
    says: 'Could not load the boxes.',
    because: 'status',
    why: "what the session's boxes panel is showing when its one query did not answer",
  },
  {
    file: 'src/pages/workspace/SessionDetailPage.tsx',
    says: 'Could not load the to-do list.',
    because: 'status',
    why: "what the session's to-do panel is showing when its one query did not answer",
  },
  {
    file: 'src/pages/workspace/SessionDetailPage.tsx',
    says: 'Could not load the watchers.',
    because: 'status',
    why: "what the session's Watchers panel is showing when its one query did not answer",
  },
  {
    file: 'src/pages/workspace/SessionDetailPage.tsx',
    says: 'Could not load the timers.',
    because: 'status',
    why: "what the session's Timers panel is showing when its one query did not answer",
  },
  {
    file: 'src/pages/workspace/SessionDetailPage.tsx',
    says: 'Could not load the ports.',
    because: 'status',
    why: "what the session's Ports panel is showing when its one query did not answer",
  },
  {
    file: 'src/pages/admin/AdminPluginsPage.tsx',
    says: 'The marketplace offers nothing yet.',
    because: 'status',
    why: 'what the catalog answered: an empty shelf, which reads as a broken page where it is not said',
  },
  {
    file: 'src/pages/admin/AdminPluginsPage.tsx',
    says: 'Nothing has been loaded from a file or a URL.',
    because: 'status',
    why: 'the state of the list of hand-loaded plugins, on the tab that lists them',
  },
  {
    file: 'src/pages/workspace/SessionDetailPage.tsx',
    says: 'No answer was recorded for this call.',
    because: 'status',
    why: 'what the transcript holds for that call, where a tool was asked for and the round ended before it answered',
  },
  {
    file: 'src/pages/workspace/WorkspaceIntegrationsPage.tsx',
    says: 'No server matches what you typed.',
    because: 'status',
    why: 'the result of the search just typed, in the place the rows would have been',
  },
  {
    file: 'src/pages/workspace/WorkspaceIntegrationsPage.tsx',
    says: 'No connection matches what you typed.',
    because: 'status',
    why: 'the same, for the second list on that page',
  },
  {
    file: 'src/pages/workspace/WorkspaceIntegrationsPage.tsx',
    says: 'Connections shared with this workspace',
    because: 'label',
    why: "the card's own title, which names the list under it",
  },
  {
    file: 'src/components/ConnectionExportDialog.tsx',
    says: 'The settings only. The workspace it is imported into is asked for the credentials.',
    because: 'label',
    why: "part of the radio option's own name: what that choice puts in the file",
  },
  {
    file: 'src/components/ConnectionExportDialog.tsx',
    says: 'Tokens, keys and passwords are written into the file unencrypted',
    because: 'error',
    why: 'the warning that goes with choosing plain-text credentials, which must be read before pressing Export',
  },
  {
    file: 'src/pages/admin/AdminRecipesPage.tsx',
    says: 'No box shows this catalog yet',
    because: 'status',
    why: 'the state of the catalog being looked at: no box has been given it',
  },
  {
    file: 'src/pages/admin/AdminRecipesPage.tsx',
    says: 'No recipes in this catalog yet.',
    because: 'status',
    why: 'the empty state of the list, in the place its cards would be',
  },
  {
    file: 'src/pages/workspace/WorkspaceModelsPage.tsx',
    says: 'No provider matches what you typed.',
    because: 'status',
    why: 'the result of the search just typed, in the place the rows would have been',
  },
  {
    file: 'src/pages/workspace/WorkspaceModelsPage.tsx',
    says: 'No model matches what you typed.',
    because: 'status',
    why: 'the same, for the second list on that page',
  },
  {
    file: 'src/pages/workspace/WorkspacePluginsPage.tsx',
    says: 'No plugin matches what you typed.',
    because: 'status',
    why: 'the result of the search just typed, in the place the rows would have been',
  },
  {
    file: 'src/pages/chat/GroupChatView.tsx',
    says: 'Nothing has been said yet. Name an agent with @ to have it answer.',
    because: 'status',
    why: 'the empty state of the conversation, in the place its messages will be',
  },
  {
    file: 'src/pages/chat/GroupChatView.tsx',
    says: 'Name an agent with @ to have it answer.',
    because: 'status',
    why: 'the empty state of a channel that opens on the line saying who started it, in the place its messages will be',
  },
  {
    file: 'src/pages/chat/ImportClaudeChatDialog.tsx',
    says: 'No conversations match the filter.',
    because: 'status',
    why: 'the empty state of the conversations list, in the place its rows would have been',
  },
  {
    file: 'src/pages/chat/NewGroupChatDialog.tsx',
    says: 'Nobody else can open this workspace.',
    because: 'status',
    why: 'the empty state of the people list, in the place its rows would have been',
  },
  {
    file: 'src/pages/chat/NewGroupChatDialog.tsx',
    says: 'This workspace has no agent that can answer.',
    because: 'status',
    why: 'the empty state of the agent list, in the place its rows would have been',
  },
  {
    file: 'src/pages/workspace/ProjectBoard.tsx',
    says: 'No boards in this project yet. A board is a query over its issues - make one with + New board.',
    because: 'status',
    why: 'the state of the project, where the boards would have been, and where to make the first',
  },
  {
    file: 'src/pages/workspace/ProjectAutomation.tsx',
    says: 'Choose a rule, or add one.',
    because: 'status',
    why: 'the state of the tab: rules exist and none is open, in the place the open rule would be drawn',
  },
  {
    file: 'src/pages/workspace/ProjectAutomation.tsx',
    says: 'Write as a query instead',
    because: 'label',
    why: 'the name of a button that switches the conditions to text, not an explanation of anything',
  },
  {
    file: 'src/pages/workspace/ProjectAutomation.tsx',
    says: 'This rule has not fired yet.',
    because: 'status',
    why: 'the state of the rule, in the place its firings would have been listed',
  },
  {
    file: 'src/pages/workspace/ProjectAutomation.tsx',
    says: 'No automation rules for this project yet.',
    because: 'status',
    why: 'the state of the project, where its rules would have been listed',
  },
  {
    file: 'src/pages/workspace/ProjectPage.tsx',
    says: 'That project does not exist, or you do not have access to it.',
    because: 'status',
    why: 'what the read of the project found: nothing, in the place its page would have been',
  },
  {
    file: 'src/pages/workspace/ProjectBoard.tsx',
    says: 'A new status, at the end. Enter adds it.',
    because: 'status',
    why: 'the column being added, drawn where it will go: what Enter does with the name typed in it',
  },
  {
    file: 'src/pages/workspace/WorkspaceSkillsPage.tsx',
    says: 'This plugin brings no skills.',
    because: 'status',
    why: 'what the plugin chosen in the sieve actually offers, where that is nothing',
  },
  {
    file: 'src/pages/workspace/WorkspacePluginsPage.tsx',
    says: 'This workspace has no variables yet. Add one on the Variables page and it will be offered here - or type the secret in under Value, where it is stored encrypted and never shown back.',
    because: 'status',
    why: "the state of the workspace, on the field that would have offered one - the same case FunctionEditorPage makes for objects. It also says the other way to answer, which 0.9.8 added: a secret may be typed in now",
  },
  {
    file: 'src/pages/workspace/WorkspaceSkillsPage.tsx',
    says: 'granted by name, and not edited here.',
    because: 'label',
    why: "the rest of the line naming where the skill came from - 'From the plugin X - granted by name, and not edited here' is one sentence, and the half before it is the label",
  },
  {
    file: 'src/pages/admin/AdminPluginsPage.tsx',
    says: 'A single .js or .ts file, or a .zip holding the plugin and the libraries it ships with. A URL loads the same way: the server fetches the plugin and whatever it imports from beside it.',
    because: 'label',
    why: "what the control takes, which is what a file field's label is for: the two shapes it accepts and that a URL is read the same way. A reader who is not told tries a folder",
  },
  // ---- What the reader just did, or what is happening now -----------------
  {
    file: 'src/App.tsx',
    says: 'Trying again — this page will carry on by itself.',
    because: 'status',
    why: 'what the shell is doing about a connection it has lost',
  },
  {
    file: 'src/pages/docs/DocsPage.tsx',
    says: 'This page is not translated yet.',
    because: 'status',
    why: 'the state of the page being read - there is no Polish version of it, so the English one is shown. There is no control here to hang a (?) on, and a reader who is not told reads it as a bug',
  },
  {
    file: 'src/pages/workspace/FunctionEditorPage.tsx',
    says: 'There are no objects in this workspace yet, so define one first or use map.',
    because: 'status',
    why: "the state of the workspace, on the field that would have offered one: there are no objects to point a parameter at. It was invisible to this check until the interface was translated - it was written `{'…'}` rather than between the tags, and a bare expression broke the run. `t('…')` is unfolded now, so it is seen. The sentence itself is unchanged",
  },
  {
    file: 'src/pages/chat/ChatPage.tsx',
    says: 'out - every round of this turn, so a lookup an agent made on the way is counted here too.',
    because: 'status',
    why: "how long this particular answer took, what it cost, and what was kept of it. What is recorded here is whichever arm reads longest, so this quotation moves whenever one is added or taken away - it quoted the nothing-was-reported arm until #227 added the token one, the token one until #240 added a drawn-picture arm, and the token one again now that 0.9.5 has taken that arm back out. A picture is no longer announced by this paragraph at all: the round says it drew one while it is still going (the `drew` frame), so the arm that existed to say \"charged for one picture rather than for tokens\" had nothing left to say. The entry went briefly missing from this table once: after #227 the scanner could not see into a fragment at all, so it read as excusing something that no longer existed and was deleted. It existed the whole time; `fragmentsIn` is why it can be seen again",
  },
  {
    file: 'src/pages/admin/AdminLibrariesPage.tsx',
    says: 'Fetching, bundling and checking it runs. The first one that needs the module compiler waits a moment longer for it.',
    because: 'status',
    why: 'what the server is doing while the install runs, beside the spinner that says it is still going. The second sentence is there because the wait is not uniform: the first library that turns out to be an ES module pays about two and a half seconds to start the module compiler and no later one ever does, and a pause nobody explained reads as a hang',
  },
  {
    file: 'src/pages/chat/ChatPage.tsx',
    says: 'Summarising the earlier part of this conversation…',
    because: 'status',
    why: 'what the turn is doing before it answers. Compaction used to happen silently, so a turn that took noticeably longer than the last one looked like a stall - and the transcript then carried a summary nobody had been told was written',
  },
  {
    file: 'src/components/TestRunDialog.tsx',
    says: 'The connections could not be fetched.',
    because: 'error',
    why: 'why the picker for a connection parameter is offering nothing. Without it an expired session reads as a workspace with no connections in it, which is the wrong thing to go and act on',
  },
  {
    file: 'src/components/CodeSuggestion.tsx',
    says: 'Reading what is there now…',
    because: 'status',
    why: 'the suggestion is being fetched; it says so while it waits',
  },
  {
    file: 'src/components/ToolSuggestion.tsx',
    says: 'Reading what is there now…',
    because: 'status',
    why: 'the same wait, on the tool editor',
  },
  {
    file: 'src/components/QuickChat.tsx',
    says: 'The change is shown in the editor, against the code it would change.',
    because: 'status',
    why: 'where the answer just went - the result of the thing the reader asked for',
  },
  {
    file: 'src/pages/preferences/PreferencesPage.tsx',
    says: 'Press the combination you want. Escape leaves it as it is.',
    because: 'status',
    why: 'drawn only while the recorder is listening, which is the state the control is in. What each shortcut is for moved behind its own (?)',
  },
  {
    file: 'src/pages/preferences/PreferencesPage.tsx',
    says: 'would fire while typing. Hold Ctrl, Alt, Shift or Cmd with it',
    because: 'status',
    why: 'the other arm of the line above: what was just pressed cannot be a shortcut, said while the recorder is still listening for one that can. Four shortcuts are recorded the same way and draw the same sentence',
  },
  {
    file: 'src/pages/workspace/WorkspaceIssuePage.tsx',
    says: '. The next one is ready.',
    because: 'status',
    why: 'the issue was filed and the form has been cleared for another',
  },
  {
    file: 'src/pages/workspace/ExecutionDetailPage.tsx',
    says: 'Carried over from the earlier run',
    because: 'status',
    why: "where this step's input came from, on the run being looked at",
  },
  {
    file: 'src/pages/workspace/ExecutionDetailPage.tsx',
    says: 'The run carried on down this node',
    because: 'status',
    why: 'what this run did at this node',
  },
  {
    file: 'src/pages/workspace/WorkspaceIssuePage.tsx',
    says: 'Changes have been recorded from here on. What happened before',
    because: 'status',
    why: "how far back this issue's history goes, which is a fact about this issue",
  },
  {
    file: 'src/components/TestRunDialog.tsx',
    says: 'This runs the saved function, not the column.',
    because: 'status',
    why: 'drawn only while the column and the saved function disagree, which is the state the page is in. What Run does at all is behind the (?) on the heading. It moved file with the rest of Test Run, out of the editor panel and into the window the mark in the corner opens',
  },
  {
    file: 'src/components/TestRunDialog.tsx',
    says: 'It was stopped rather than refused; running it again may answer.',
    because: 'status',
    why: 'what the run that just finished came to - a budget ran out rather than the code being wrong, so the next press may answer',
  },

  // ---- The state of a list, a panel or a field with nothing in it ---------
  {
    file: 'src/components/CommandPalette.tsx',
    says: 'Nothing goes by that name.',
    because: 'status',
    why: 'what the search just found',
  },
  {
    file: 'src/components/IssueRelationList.tsx',
    says: 'Nothing here by that number or name.',
    because: 'status',
    why: 'what the search just found',
  },
  {
    file: 'src/components/IssueRelationList.tsx',
    says: 'Nothing linked yet. What blocks this, what it duplicates, what is worth reading beside it.',
    because: 'status',
    why: 'empty, and three examples of what would go there - not a definition of a link',
  },
  {
    file: 'src/components/ObserverList.tsx',
    says: 'Nobody but the reporter and the assignee.',
    because: 'status',
    why: "who is observing this issue, which is the list's own contents",
  },
  {
    file: 'src/components/CompletionSwitch.tsx',
    says: 'No completion model is set for this workspace, so nothing can be suggested.',
    because: 'status',
    why: "why the switch just pressed did nothing: the workspace's state, and the button beside it is the way out",
  },
  {
    file: 'src/components/CompletionSwitch.tsx',
    says: 'This sets the Completion Model of the whole workspace',
    because: 'error',
    why: 'a warning in the dialog that does it: this one choice reaches everybody in the workspace. Behind a (?) it would be read after the press, if at all',
  },
  {
    file: 'src/components/PdfReader.tsx',
    says: 'This file could not be read as a PDF.',
    because: 'error',
    why: 'the reader failing, in the place the pages would have been',
  },
  {
    file: 'src/pages/design/DocumentSide.tsx',
    says: 'This document links to no other',
    because: 'status',
    why: "the Mentions list with nothing in it, which is the list's own contents",
  },
  {
    file: 'src/pages/explore/DiagramSettingsPage.tsx',
    says: 'What agents may do with it',
    because: 'label',
    why: "the field's own name, with its choices under it; it explains nothing",
  },
  {
    file: 'src/pages/workspace/FunctionEditorPage.tsx',
    says: 'Brought by Orknux itself; it cannot be edited here.',
    because: 'status',
    why: 'the state of the function on show, and why a built-in\'s page has no editor on it',
  },
  {
    file: 'src/pages/workspace/FunctionEditorPage.tsx',
    says: 'This function takes no arguments.',
    because: 'status',
    why: "a built-in's parameter list with nothing in it",
  },
  {
    file: 'src/pages/workspace/ProviderSettingsPage.tsx',
    says: 'Extend the tool list with loaded tools',
    because: 'label',
    why: "the switch's own name; what it does is behind the (?) beside it",
  },
  {
    file: 'src/pages/workspace-settings/AdminWorkspaceSettings.tsx',
    says: 'No workspaces chosen; this workspace reads none.',
    because: 'status',
    why: 'the list of workspaces this one reads, with nothing in it, and what that comes to',
  },
  {
    file: 'src/pages/workspace-settings/SearchSettings.tsx',
    says: 'Also compose a short answer over the results',
    because: 'label',
    why: "the checkbox's own label; what it does is behind the (?) beside it",
  },
  {
    file: 'src/pages/admin/AdminNetworkingPage.tsx',
    says: 'No proxy rules yet. Every request goes out the way this host does.',
    because: 'status',
    why: 'empty, and what that means for traffic right now - not a definition of a rule',
  },
  {
    file: 'src/pages/admin/AdminNetworkingPage.tsx',
    says: 'Nothing beyond the authorities this installation came with.',
    because: 'status',
    why: 'empty, and what that means for a TLS handshake right now - the list is what this installation has added, and empty is not nothing trusted',
  },
  {
    file: 'src/pages/admin/AdminTemplatesPage.tsx',
    says: 'No templates yet. Export a function, an object, a condition, a tool or a skill from a work',
    because: 'status',
    why: 'empty, and the way out of it. What a template *is* is behind the (?) on the heading',
  },
  {
    file: 'src/pages/admin/AdminUserPage.tsx',
    says: 'No roles are defined yet.',
    because: 'status',
    why: 'what this picker has to offer, which is nothing',
  },
  {
    file: 'src/pages/chat/ChatPage.tsx',
    says: 'An administrator has switched chat off for this installation.',
    because: 'status',
    why: 'why this page is empty, and what happens to what was here',
  },
  {
    file: 'src/pages/chat/ChatPage.tsx',
    says: 'Nothing said yet. What is typed below starts the conversation.',
    because: 'status',
    why: 'an empty transcript',
  },
  {
    file: 'src/pages/admin/AdminReportsPage.tsx',
    says: 'Nothing recorded in this period.',
    because: 'status',
    why: 'an empty report, in place of an empty table',
  },
  {
    file: 'src/pages/explore/DiagramAddMenu.tsx',
    says: 'No shape is called that',
    because: 'status',
    why: "the diagram Add menu's search finding nothing, in place of an empty list",
  },
  {
    file: 'src/pages/explore/FeedDiscover.tsx',
    says: 'No feed in the directory matches.',
    because: 'status',
    why: "Discover's search finding nothing, in place of an empty list",
  },
  {
    file: 'src/pages/explore/AddFeedSourceDialog.tsx',
    says: 'An RSS or Atom address, or a site that names one.',
    because: 'status',
    why: 'the line on a kind of source the card offers, part of the choice itself as on the workflow template cards - not an explanation under a field',
  },
  {
    file: 'src/pages/explore/AddFeedSourceDialog.tsx',
    says: 'A hashtag, an account’s posts, or a server’s timeline, read without an account.',
    because: 'status',
    why: 'the line on the Mastodon kind of source, for the same reason as the other kinds',
  },
  {
    file: 'src/pages/explore/AddFeedSourceDialog.tsx',
    says: 'A community’s posts, with their score and comments, read without an account.',
    because: 'status',
    why: 'the line on the Lemmy kind of source, for the same reason as the other kinds',
  },
  {
    file: 'src/pages/explore/AddFeedSourceDialog.tsx',
    says: 'A hashtag’s or an account’s photos, with their likes, read without an account.',
    because: 'status',
    why: 'the line on the Pixelfed kind of source, for the same reason as the other kinds',
  },
  {
    file: 'src/pages/explore/AddFeedSourceDialog.tsx',
    says: 'A channel’s, an account’s or a tag’s videos, or a server’s own, read without an account.',
    because: 'status',
    why: 'the line on the PeerTube kind of source, for the same reason as the other kinds',
  },
  {
    file: 'src/pages/explore/AddFeedSourceDialog.tsx',
    says: 'A PieFed community’s posts, with their score and comments, read without an account.',
    because: 'status',
    why: 'the line on the PieFed kind of source, for the same reason as the other kinds',
  },
  {
    file: 'src/pages/explore/AddFeedSourceDialog.tsx',
    says: 'A search run on a schedule; what it finds becomes items.',
    because: 'status',
    why: 'the line on the third kind of source, for the same reason as the other two',
  },
  {
    file: 'src/pages/explore/AddFeedSourceDialog.tsx',
    says: 'A workflow whose output is a list of items.',
    because: 'status',
    why: 'the line on the other kind of source, for the same reason',
  },
  {
    file: 'src/pages/explore/FeedsPage.tsx',
    says: 'Items arrive when a run of the workflow finishes. Refresh runs it now.',
    because: 'status',
    why: 'the state of a workflow source above its list - why it may be empty now, and the way to fill it',
  },
  {
    file: 'src/pages/explore/FeedsPage.tsx',
    says: 'The page could not be read, so this is what the feed itself says.',
    because: 'status',
    why: 'the state of the reading pane: what is shown in place of the article, and why',
  },
  {
    file: 'src/pages/explore/FeedsPage.tsx',
    says: 'Marked sensitive by its server, so its pictures are hidden.',
    because: 'status',
    why: 'the state of the reading pane: why the pictures of this entry are blurred, beside the one way to show them',
  },
  {
    file: 'src/pages/admin/AdminClientsPage.tsx',
    says: 'No client has connected in this period.',
    because: 'status',
    why: 'the Clients page empty, in place of an empty table, as the reports say',
  },
  {
    file: 'src/pages/workspace/WorkspaceRecycleBinPage.tsx',
    says: 'The recycle bin is empty.',
    because: 'status',
    why: 'an empty bin, in place of an empty list',
  },
  {
    file: 'src/pages/admin/RatingsReport.tsx',
    says: 'No reviews in this period.',
    because: 'status',
    why: 'the ratings report empty, in place of an empty table, as the usage report says',
  },
  {
    file: 'src/pages/admin/ErrorsReport.tsx',
    says: 'Nothing failed in this period.',
    because: 'status',
    why: 'the errors report empty, in place of an empty table, as the other reports say',
  },
  {
    file: 'src/pages/admin/FlagsReport.tsx',
    says: 'No flags in this period.',
    because: 'status',
    why: 'the flags report empty, in place of an empty table, as the other reports say',
  },
  {
    file: 'src/pages/workspace/ExecutionDetailPage.tsx',
    says: 'No step detail was recorded for this run.',
    because: 'status',
    why: 'what this run kept',
  },
  {
    file: 'src/pages/workspace/ExecutionsPage.tsx',
    says: 'No runs match those filters.',
    because: 'status',
    why: 'what the filters just found',
  },
  {
    file: 'src/pages/workspace/SessionDetailPage.tsx',
    says: 'Nothing was recorded on this line.',
    because: 'status',
    why: 'what is in the line being looked at',
  },
  {
    file: 'src/pages/workspace/WorkflowEditorPage.tsx',
    says: 'Select a node on the canvas to edit it.',
    because: 'status',
    why: 'the panel has nothing selected, and says what would fill it',
  },
  {
    file: 'src/pages/workspace/WorkspaceIssuePage.tsx',
    says: 'Nothing linked yet. The pull request, the dashboard, the page that will not load.',
    because: 'status',
    why: 'empty, and three examples of what would go there',
  },
  {
    file: 'src/pages/workspace/WorkspacePluginsPage.tsx',
    says: 'No plugins are loaded into this installation, so there is nothing to configure.',
    because: 'status',
    why: 'why this page is empty. Its sibling sentence - how a plugin comes to ask for anything at all - went behind the (?)',
  },
  {
    file: 'src/pages/workspace/WorkspacePluginsPage.tsx',
    says: 'when the plugin runs, so changing that variable changes what the plugin is handed.',
    because: 'status',
    why: 'a reading of what this parameter is set to now',
  },
  {
    file: 'src/pages/workspace/WorkspaceSettingsPage.tsx',
    says: 'No transcription model has been added yet.',
    because: 'status',
    why: 'what the picker has instead of options, where the missing options would have been',
  },
  {
    file: 'src/pages/workspace/WorkspaceSettingsPage.tsx',
    says: 'No speech model has been added yet.',
    because: 'status',
    why: 'the same, for the speech picker',
  },
  {
    file: 'src/pages/workspace/WorkspaceSettingsPage.tsx',
    says: 'No image model has been added yet.',
    because: 'status',
    why: 'the same, for the picker that chooses what draws',
  },
  {
    file: 'src/pages/workspace/WorkspaceSettingsPage.tsx',
    says: 'The Jira plugin is not loaded.',
    because: 'status',
    why: 'whether the plugin a diagram’s Jira shapes read through is there: the state of the field, not how to use it',
  },
  {
    file: 'src/pages/workspace/WorkspaceSettingsPage.tsx',
    says: 'The Jira plugin is switched off under Admin',
    because: 'status',
    why: 'the same, for a Jira plugin that is loaded and switched off',
  },
  {
    file: 'src/pages/workspace/WorkspaceSettingsPage.tsx',
    says: 'This workspace has no Jira connection yet.',
    because: 'status',
    why: 'the same, for the picker that chooses which Jira a diagram reads: why it offers only the plugin’s own',
  },
  {
    file: 'src/pages/admin/AdminSettingsPage.tsx',
    says: 'here, and the stored answer is the one in force.',
    because: 'status',
    why: 'which of the environment and the stored setting is winning right now, said only where they differ',
  },
  {
    file: 'src/pages/admin/AdminSettingsPage.tsx',
    says: 'and this switch agrees with it. What is stored here takes effect',
    because: 'status',
    why: "the other arm of the same line: the environment and the stored answer agree, and this is when a change to it starts counting. The scanner records whichever arm reads longest, so this one was invisible until it grew the sentence about the next scrape",
  },

  // ---- A reading of what a form is looking at ----------------------------
  {
    file: 'src/components/ActionForm.tsx',
    says: 'This function takes no arguments.',
    because: 'status',
    why: 'a reading of the function just chosen',
  },
  {
    file: 'src/components/TriggerForm.tsx',
    says: 'This one has no fields yet, so any JSON matches it.',
    because: 'status',
    why: 'a reading of the shape just chosen. Pinned as kept by scripts/hint-forms-check.mjs',
  },
  {
    file: 'src/components/TriggerForm.tsx',
    says: 'No function here returns true or false yet;',
    because: 'status',
    why: 'what this picker has to offer, which is nothing usable',
  },
  {
    file: 'src/components/TriggerForm.tsx',
    says: 'None set up yet. Connections carry credentials,',
    because: 'status',
    why: 'the picker is empty, and where its contents come from',
  },
  {
    file: 'src/components/TriggerForm.tsx',
    says: 'Every message in every channel this bot is in',
    because: 'status',
    why:
      'what choosing Message is about to let in. A trigger on a channel\'s history hears everything ' +
      'anybody types there, which is a different order of traffic from being mentioned, and it is ' +
      'worth knowing before Save rather than after. What the three events *are* is behind the (?)',
  },
  {
    file: 'src/components/TriggerForm.tsx',
    says: 'No Slack connections yet. A reply is matched against',
    because: 'status',
    why: 'the list is empty, and where its contents come from',
  },
  {
    file: 'src/components/ModelDialog.tsx',
    says: 'Asking the provider what it offers…',
    because: 'status',
    why: 'a request in flight',
  },
  {
    file: 'src/components/ModelDialog.tsx',
    says: 'The provider listed no models.',
    because: 'status',
    why: 'what that request came back with',
  },

  // ---- Part of what the thing is called ----------------------------------
  {
    file: 'src/components/ActionForm.tsx',
    says: 'How long to wait, in seconds',
    because: 'label',
    why: 'the unit. A number box says nothing about what its number counts, and behind a hover somebody types 30 meaning minutes. Pinned as staying by scripts/dialog-hint-check.mjs',
  },
  {
    file: 'src/components/ModelDialog.tsx',
    says: 'Input $ / million tokens',
    because: 'label',
    why: "it is the field's own <label>; the class is muted because a price is set in small type",
  },
  {
    file: 'src/components/ModelDialog.tsx',
    says: 'Output $ / million tokens',
    because: 'label',
    why: 'the same field, the other direction',
  },
  {
    file: 'src/components/ModelDialog.tsx',
    says: 'Cached input $ / million tokens',
    because: 'label',
    why: 'the third price, for input served from the prompt cache',
  },
  {
    file: 'src/components/ModelDialog.tsx',
    says: 'Cache write $ / million tokens',
    because: 'label',
    why: 'the fourth price, for input written into the prompt cache, which the vendor lists fill with the other three',
  },
  {
    file: 'src/components/MarkdownEditor.tsx',
    says: 'Markdown · @ to mention',
    because: 'label',
    why: 'a caption on the box saying what it accepts, in the shape of a label rather than a sentence',
  },
  {
    file: 'src/components/ComponentTransfer.tsx',
    says: 'The objects it is typed against, the functions it calls,',
    because: 'label',
    why: "one radio option's own description. The choice is between two of these and the description is how they are told apart - it is what the option is called, at length",
  },
  {
    file: 'src/components/ComponentTransfer.tsx',
    says: 'For a workspace that already has what it points at.',
    because: 'label',
    why: 'the other option in the same pair',
  },
  {
    file: 'src/components/ComponentTransfer.tsx',
    says: 'So it lands in a workspace that has none of this yet.',
    because: 'label',
    why: 'the same pair of options, on the export side',
  },
  {
    file: 'src/components/ComponentTransfer.tsx',
    says: 'For workspaces that already have what it points at;',
    because: 'label',
    why: 'the other option in that pair',
  },
  {
    file: 'src/components/ComponentTransfer.tsx',
    says: 'goes with what was left out',
    because: 'label',
    why: "a tag on one row of the export list, beside its name, saying why the row's box went out without being pressed: it is part of the row's name, not advice about a field",
  },

  // ---- The Claude Code guide ---------------------------------------------
  //
  // A dialog whose whole content is the steps of connecting a person's Claude
  // Code, each step a sentence above the command it explains, as the connect
  // dialog's token step is. There is no field here to put a (?) on: the
  // sentence is the step, filled in for this server and system.
  {
    file: 'src/components/ClaudeCodeGuide.tsx',
    says: 'The plugin runs on Bun, as Anthropic’s own channel plugins do.',
    because: 'label',
    why: "the first step's own sentence, above the install command: what is being installed and the terminal to use it from",
  },
  {
    file: 'src/components/ClaudeCodeGuide.tsx',
    says: 'Channels are a research preview,',
    because: 'label',
    why: "the third step's own sentence, above the command that starts Claude Code with the flag it names",
  },
  {
    file: 'src/components/ClaudeCodeGuide.tsx',
    says: 'Make a pairing link and paste what is shown into Claude Code.',
    because: 'label',
    why: "the fourth step's own sentence, above the button that makes the link",
  },
  {
    file: 'src/components/ClaudeCodeGuide.tsx',
    says: 'Within half a minute the light beside Claude Code in this corner turns green.',
    because: 'label',
    why: 'the same step, under the button: what the reader sees when it worked',
  },
  {
    file: 'src/components/ClaudeCodeGuide.tsx',
    says: 'Run the plugin by hand in a terminal.',
    because: 'label',
    why: 'the first sentence of the step for when it did not connect, above the command it tells the reader to run',
  },
  {
    file: 'src/components/ClaudeCodeGuide.tsx',
    says: 'Most often /mcp shows plugin:orknux:orknux failed because Claude Code cannot find Bun:',
    because: 'label',
    why: 'the same step, above the command that puts Bun on the path',
  },
  {
    file: 'src/components/ClaudeCodeGuide.tsx',
    says: 'Stop it with Ctrl+C before you chat:',
    because: 'label',
    why: 'the same step, after the commands: the one thing to do before leaving it',
  },

  // ---- Recommendations ---------------------------------------------------
  {
    file: 'src/components/RecommendedIntegrations.tsx',
    says: 'orknux.ai has no recommendations for this installation yet.',
    because: 'status',
    why: 'what the request to orknux.ai answered, drawn where the cards would be: the state of the list, not advice on a field',
  },

  // ---- Somebody else is holding the file ---------------------------------
  {
    file: 'src/pages/workspace/ToolEditorPage.tsx',
    says: 'An agent calling this tool fills these in by name.',
    because: 'in-flight',
    why: 'the same four editors, issue #175. A plain explanation above a list of parameters, which belongs behind the (?) on that heading. Delete this entry when #175 lands',
  },
  // ---- Added in 1.5.4 and 1.5.5 ---------------------------------------------
  {
    file: 'src/components/TriggerForm.tsx',
    says: 'Show that the bot is working',
    because: 'label',
    why: "the checkbox's own name; what it does in Slack is behind the (?) beside it",
  },
  {
    file: 'src/components/WorkspaceConnectionDialog.tsx',
    says: 'More connection types come with plugins, which an Orknux administrator adds.',
    because: 'status',
    why: 'what this person can do here: the catalog link an administrator sees, said instead to somebody who cannot open it',
  },
  {
    file: 'src/pages/admin/AdminTemplatesPage.tsx',
    says: 'No template matches these filters.',
    because: 'status',
    why: 'the state of the list just narrowed, so an empty list is not read as no templates at all',
  },
  // ---- Added in 1.6 and 1.7 -------------------------------------------------
  {
    file: 'src/components/ClaudeCodeGuide.tsx',
    says: 'Paste one line into any Claude Code session.',
    because: 'label',
    why: "the short way's own sentence, above the button that makes the line: like every step of this guide, the sentence is the step",
  },
  {
    file: 'src/components/ClaudeCodeGuide.tsx',
    says: 'What Claude Code will follow',
    because: 'label',
    why: 'the text of a link to the setup file the pasted line points Claude Code at, not an explanation of a field',
  },
  {
    file: 'src/pages/admin/ModelUsageReport.tsx',
    says: 'Nothing recorded in this period.',
    because: 'status',
    why: 'the models report empty, in place of an empty table, as the other reports say',
  },
  {
    file: 'src/pages/workspace/MemoryImportDialog.tsx',
    says: 'Delete memories the file does not hold',
    because: 'label',
    why: "the checkbox's own name",
  },
  {
    file: 'src/pages/workspace/SkillImportDialog.tsx',
    says: 'Written into the page, and applied to nothing:',
    because: 'status',
    why: "the lead of a list in the import preview: the header fields of the file the reader just chose - a Claude skill's allowed-tools among them - that this import records and does not apply. Drawn only for a skill that has some",
  },
  {
    file: 'src/pages/workspace/ScratchpadExportDialog.tsx',
    says: 'With the transcript, the pads go under scratchpads/ in one .zip.',
    because: 'status',
    why: 'the result of a choice the reader just made: drawn only while the transcript is ticked, saying what that does to the download',
  },
  {
    file: 'src/pages/workspace/WorkspaceBoxesPage.tsx',
    says: 'There are no boxes yet.',
    because: 'status',
    why: 'an empty list of boxes, in place of the list, saying who can fill it',
  },
  {
    file: 'src/pages/workspace/WorkspaceMemoryPage.tsx',
    says: 'Only you see this.',
    because: 'status',
    why: "the state of the catalog open: it is the reader's personal one, which nobody else sees and agents use only in their own conversations",
  },
  {
    file: 'src/pages/workspace/WorkspaceMemoryPage.tsx',
    says: 'Nothing written down here yet.',
    because: 'status',
    why: 'an empty catalog, in place of an empty list',
  },
  {
    file: 'src/pages/workspace/ProjectBoard.tsx',
    says: 'No matching issues outside this column.',
    because: 'status',
    why: 'what the search for an issue to add to a column found: nothing, in place of an empty list',
  },
  {
    file: 'src/components/ImportPasswordDialog.tsx',
    says: 'Password the file was sealed with',
    because: 'label',
    why: 'the name of the field it labels',
  },
  {
    file: 'src/pages/admin/AdminTemplatePage.tsx',
    says: 'Save Changes writes what is here into the template.',
    because: 'label',
    why: 'what the button below does with the text being edited, which is otherwise taken for a preview',
  },
  {
    file: 'src/pages/chat/ChatPage.tsx',
    says: 'Could not mark them as read.',
    because: 'status',
    why: 'said when the button failed, and only then',
  },
  {
    file: 'src/pages/chat/GroupChatView.tsx',
    says: 'Post the tracker here: a claim, a filing and a status change',
    because: 'label',
    why: 'the name of the checkbox it stands beside',
  },
  {
    file: 'src/pages/workspace/TaskPage.tsx',
    says: 'This task was removed. The issue it came from keeps its comments.',
    because: 'status',
    why: 'in place of the task that is not there',
  },
];

// ---------------------------------------------------------------------------
// The source half

const WORDS = 5;
const BECAUSE = new Set(['status', 'error', 'label', 'in-flight']);

function under(from, ext) {
  return readdirSync(from, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? under(join(from, entry.name), ext)
      : entry.name.endsWith(ext)
        ? [join(from, entry.name)]
        : [],
  );
}

const slashes = (path) => path.split(/[\\/]/).join('/');

/**
 * Every class in a CSS module painted the way a hint is painted.
 *
 * Muted colour and a font-size below the body's: that pairing is what makes
 * small grey words look like small grey words, and a new class of this kind
 * will carry it whatever it is named.
 */
function mutedClasses() {
  const found = new Set();
  for (const path of under('src', '.module.css')) {
    const css = readFileSync(path, 'utf8');
    const rule = /\.([A-Za-z0-9_]+)([^{]*)\{([^}]*)\}/g;
    let at;
    while ((at = rule.exec(css)) !== null) {
      const body = at[3];
      if (
        /color:\s*var\(--color-text-(muted|secondary|tertiary)\)/.test(body) &&
        /font-size:\s*var\(--text-(xs|sm|md)\)/.test(body)
      ) {
        found.add(at[1]);
      }
    }
  }
  return found;
}

/** Past a `{ ... }`, strings, comments and nesting included. */
function pastBraces(src, i) {
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      i += 1;
      while (i < src.length && src[i] !== quote) i += src[i] === '\\' ? 2 : 1;
      i += 1;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i = src.indexOf('*/', i) + 2;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      i = src.indexOf('\n', i) + 1;
      continue;
    }
    /*
     * JSX inside the expression - `cond ? (<>…</>) : …`, `list.map((x) => <li>…`
     * - is walked as JSX, where a quote is only a quote: the apostrophe in
     * "the chat's total" was otherwise read as a string opening and carried the
     * walk hundreds of lines on. An element is told from a generic by what is
     * before it - `(`, `?`, `:`, `,`, `&&`, `||` or `=>` start JSX, an
     * identifier (`Record<string, …>`) does not.
     */
    if (c === '<' && src[i + 1] === '>') {
      i = pastFragment(src, i + 2, src.length) + 3;
      continue;
    }
    if (c === '<' && /[A-Za-z]/.test(src[i + 1] ?? '') && /(?:[(?:,{]|&&|\|\||=>|\breturn)\s*$/.test(src.slice(Math.max(0, i - 12), i))) {
      i = pastElement(src, i);
      continue;
    }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  return i;
}

/** The end of the opening tag beginning at `i`, and whether it closed itself. */
function pastOpeningTag(src, i) {
  i += 1;
  while (i < src.length) {
    const c = src[i];
    if (c === '{') {
      i = pastBraces(src, i);
      continue;
    }
    if (c === '"' || c === "'") {
      const quote = c;
      i += 1;
      while (i < src.length && src[i] !== quote) i += 1;
      i += 1;
      continue;
    }
    if (c === '/' && src[i + 1] === '>') return [i + 2, true];
    if (c === '>') return [i + 1, false];
    i += 1;
  }
  return [i, true];
}

/** Past a whole element beginning at `i`. */
function pastElement(src, i) {
  const name = /^<([A-Za-z0-9._]*)/.exec(src.slice(i))?.[1] ?? '';
  const [after, selfClosing] = pastOpeningTag(src, i);
  if (selfClosing || name === '') return after;
  let j = after;
  let depth = 1;
  while (j < src.length) {
    if (src[j] === '{') {
      j = pastBraces(src, j);
      continue;
    }
    if (src[j] === '<') {
      if (src.startsWith(`</${name}`, j)) {
        depth -= 1;
        j = src.indexOf('>', j) + 1;
        if (depth === 0) return j;
        continue;
      }
      if (src.startsWith(`<${name}`, j) && /[\s>/]/.test(src[j + 1 + name.length] ?? '')) {
        const [end, self] = pastOpeningTag(src, j);
        if (!self) depth += 1;
        j = end;
        continue;
      }
      j = pastElement(src, j);
      continue;
    }
    j += 1;
  }
  return j;
}

/**
 * `{t('…')}`, unfolded to the sentence inside it.
 *
 * Since the interface was translated, prose is written `{t('English here')}`
 * rather than bare between the tags. That is still hard-coded text - the
 * English is in the source, in the diff, and on the screen for anybody reading
 * English - and a check that treated it as an expression would have gone blind
 * to every sentence in the product on the same day this one arrived.
 *
 * A single string literal and nothing else. `t(x)` or `t('a' + b)` is not a
 * sentence somebody typed, and is left to break the run the way any other
 * expression does.
 */
const TRANSLATED = /^\{\s*t\(\s*(['"])((?:[^'"\\]|\\.)*)\1\s*(?:,\s*(['"])(?:[^'"\\]|\\.)*\3\s*)?\)\s*\}/;

function translated(src, i) {
  const found = TRANSLATED.exec(src.slice(i));
  if (found === null) return null;
  return { says: found[2].replace(/\\(['"\\])/g, '$1'), end: i + found[0].length };
}

/** Past a quoted string, from its opening quote. */
function pastString(src, i) {
  const quote = src[i];
  i += 1;
  while (i < src.length) {
    if (src[i] === '\\') {
      i += 2;
      continue;
    }
    if (src[i] === quote) return i + 1;
    i += 1;
  }
  return i;
}

/** From just inside a `<>`, the index of the `</>` that closes it. */
function pastFragment(src, from, to) {
  let depth = 0;
  let i = from;
  while (i < to) {
    if (src[i] === '<' && src[i + 1] === '>') {
      depth += 1;
      i += 2;
      continue;
    }
    if (src.startsWith('</>', i)) {
      if (depth === 0) return i;
      depth -= 1;
      i += 3;
      continue;
    }
    if (src[i] === '<' && /[A-Za-z]/.test(src[i + 1] ?? '')) {
      i = pastElement(src, i);
      continue;
    }
    /*
     * Text between the tags is JSX text, where a quote is a quote: "the chat's
     * total" is an apostrophe, and reading it as the start of a string ran the
     * walk hundreds of lines past the fragment. Only inside braces is a quote
     * the start of a string, and `pastBraces` knows that.
     */
    if (src[i] === '{') {
      i = pastBraces(src, i);
      continue;
    }
    i += 1;
  }
  return to;
}

/**
 * The fragments a JSX expression hands back, as spans of what is inside them.
 *
 * This is here because of issue #227's chat cost. A paragraph that read
 *
 *     <p className={styles.thoughtDetail}>
 *       The provider took {ms} ms to answer. Nothing else is recorded: …
 *
 * became
 *
 *     <p className={styles.thoughtDetail}>
 *       {spend === null ? (<>The provider took {ms} ms to answer. …</>) : (<>…</>)}
 *
 * and this check stopped being able to see a word of it: the whole expression
 * was skipped, the paragraph read as having no text of its own, and the entry
 * excusing it began failing as one that "no longer exists". It had not gone
 * anywhere. A `<>` renders no DOM node, so every one of those words is still
 * the paragraph's own prose on screen - the scanner had gone blind, and the
 * honest reading of a guard that stops seeing something is not that the thing
 * stopped existing.
 *
 * So a fragment inside an expression is descended into and its words counted as
 * the enclosing element's. A *named* element inside the expression is not: it
 * draws a node of its own and its words are its own, which is the same rule the
 * top of `ownText` already applies.
 *
 * The arms of a ternary stay separate runs rather than being joined. They are
 * alternatives - only one is ever on screen - and running them together would
 * manufacture a sentence the interface never prints.
 */
function fragmentsIn(src, from, to) {
  const spans = [];
  let i = from;
  while (i < to) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      i = pastString(src, i);
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? to : end + 2;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      const end = src.indexOf('\n', i);
      i = end === -1 ? to : end + 1;
      continue;
    }
    if (c === '<' && src[i + 1] === '>') {
      const inner = i + 2;
      const close = pastFragment(src, inner, to);
      spans.push([inner, close]);
      i = close + 3;
      continue;
    }
    if (c === '<' && /[A-Za-z]/.test(src[i + 1] ?? '')) {
      i = pastElement(src, i);
      continue;
    }
    i += 1;
  }
  return spans;
}

/**
 * The runs of hard-coded text an element writes itself.
 *
 * A child's text is not this element's: a `<div>` wrapping a paragraph would
 * otherwise be reported alongside the paragraph, and the same sentence would
 * need two entries in the table. An expression breaks a run, because
 * `{name} is here` is two words of prose and a value, not a sentence.
 */
function ownText(src, from, to) {
  const runs = [];
  let held = '';
  let i = from;
  while (i < to) {
    const c = src[i];
    if (c === '{') {
      const said = translated(src, i);
      if (said !== null) {
        held += said.says;
        i = said.end;
        continue;
      }
      const past = pastBraces(src, i);
      runs.push(held);
      held = '';
      /*
       * An expression breaks the run, but what it hands back may still be this
       * element's own words: a `<>` renders nothing, so its text lands here.
       * Each fragment is read as runs of its own - see `fragmentsIn`.
       */
      for (const [at, end] of fragmentsIn(src, i + 1, past - 1)) {
        runs.push(...ownText(src, at, end));
      }
      i = past;
      continue;
    }
    if (c === '<' && src[i + 1] === '>') {
      // A fragment written straight into the element. Transparent: descend.
      const close = pastFragment(src, i + 2, to);
      runs.push(held);
      held = '';
      runs.push(...ownText(src, i + 2, close));
      i = close + 3;
      continue;
    }
    if (c === '<') {
      runs.push(held);
      held = '';
      i = pastElement(src, i);
      continue;
    }
    held += c;
    i += 1;
  }
  runs.push(held);
  return runs
    .map((run) =>
      run
        .replace(/&rsquo;|&apos;/g, "'")
        .replace(/&mdash;/g, '—')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&hellip;/g, '…')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    /* What a fragment walk can hand back between two arms of a ternary is code, not words anybody reads. */
    .filter((run) => run !== '' && !/[!=]==|\) : /.test(run));
}

/** Every block of prose the interface prints in the open, out of the source. */
export function proseInSource() {
  const muted = mutedClasses();
  const excused = new Map(NOT_A_FIELD_NOTE.map((one) => [one.class, one.upTo ?? Infinity]));
  /* Sentence ends, not full stops: "3.5s" and "e.g." are not two sentences. */
  const sentences = (words) => (words.match(/[.!?](\s|$)/g) ?? []).length || 1;
  const found = [];
  for (const path of under('src', '.tsx')) {
    const src = readFileSync(path, 'utf8');
    let i = 0;
    while (i < src.length) {
      const at = src.indexOf('<', i);
      if (at === -1) break;
      const name = /^<([A-Za-z0-9._]+)/.exec(src.slice(at))?.[1];
      if (name === undefined) {
        i = at + 1;
        continue;
      }
      const [after, selfClosing] = pastOpeningTag(src, at);
      const cls = /className=\{[^{}]*styles\.([A-Za-z0-9_]+)/.exec(src.slice(at, after))?.[1] ?? null;
      if (cls === null || selfClosing || !muted.has(cls)) {
        i = at + 1;
        continue;
      }
      const end = pastElement(src, at);
      const closeAt = src.lastIndexOf(`</${name}`, end);
      const runs = ownText(src, after, closeAt === -1 ? end : closeAt);
      const longest = runs.reduce((a, b) => (b.split(' ').length > a.split(' ').length ? b : a), '');
      /*
       * The excuse is asked after the words are read, not before. A class on
       * this list is excused for being a line; one carrying a paragraph is not
       * the thing the excuse was written about.
       */
      if (excused.has(cls) && sentences(longest) <= excused.get(cls)) {
        i = at + 1;
        continue;
      }
      if (longest !== '' && longest.split(' ').length >= WORDS) {
        found.push({
          file: slashes(path),
          line: src.slice(0, at).split('\n').length,
          class: cls,
          says: longest,
        });
      }
      i = at + 1;
    }
  }
  return found;
}

/** Which table entry covers this sentence, if any. */
const covers = (entry, said) => said.startsWith(entry.says) || said.includes(entry.says);

// ---------------------------------------------------------------------------

const results = [];
function record(ok, what) {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${what}`);
  return ok;
}

// The table has to be a table before anything is measured against it.
for (const entry of IN_THE_OPEN) {
  if (!BECAUSE.has(entry.because)) {
    record(false, `${entry.file}: "${entry.says.slice(0, 40)}" is excused as "${entry.because}", which is not one of ${[...BECAUSE].join(', ')}`);
  }
  if ((entry.why ?? '').trim() === '') {
    record(false, `${entry.file}: "${entry.says.slice(0, 40)}" is excused with no reason written down`);
  }
}

const found = proseInSource();
record(found.length > 0, `there is prose in the interface to look at (${found.length} blocks in the open)`);

const unlisted = found.filter((one) => !IN_THE_OPEN.some((entry) => entry.file === one.file && covers(entry, one.says)));
record(
  unlisted.length === 0,
  unlisted.length === 0
    ? `every block of prose in the open is one this check knows the reason for (${found.length})`
    : `prose under a field that is neither behind a (?) nor written down here:\n` +
      unlisted
        .map((one) => `        ${one.file}:${one.line} (${one.class}) ${JSON.stringify(one.says.slice(0, 90))}`)
        .join('\n'),
);

/*
 * And the other way round. An entry whose sentence has left the interface is an
 * exemption for nothing, and a table full of those is a table that has quietly
 * stopped covering anything.
 */
const gone = IN_THE_OPEN.filter((entry) => !found.some((one) => one.file === entry.file && covers(entry, one.says)));
record(
  gone.length === 0,
  gone.length === 0
    ? 'and every reason written down here is about something the interface still prints'
    : `these are excused but no longer exist - delete the entries:\n` +
      gone.map((entry) => `        ${entry.file} ${JSON.stringify(entry.says.slice(0, 70))}`).join('\n'),
);

/*
 * The other affordance, by name.
 *
 * Five pages explained themselves in a footer with an ⓘ beside it. An icon and
 * a paragraph is the job the (?) already does, and two pictures for one job on
 * one product is exactly the inconsistency being objected to - so the icon is
 * looked for directly rather than left to the paragraph rule, which a footer
 * moved behind a *different* picture would walk straight past.
 */
const withInfoIcon = under('src', '.tsx').filter((path) => /assets\/info\.svg/.test(readFileSync(path, 'utf8')));
record(
  withInfoIcon.length === 0,
  withInfoIcon.length === 0
    ? 'nothing carries an explanation behind an ⓘ; the (?) is the only affordance for one'
    : `the ⓘ is back, and it is a second convention for the (?)'s job: ${withInfoIcon.map(slashes).join(', ')}`,
);

// The in-flight entries are debts, and a run should say how many are owed.
const inFlight = IN_THE_OPEN.filter((entry) => entry.because === 'in-flight');
if (inFlight.length > 0) {
  console.log(
    `NOTE: ${inFlight.length} exemptions are only until somebody else's change lands:\n` +
      inFlight.map((entry) => `        ${entry.file} - ${entry.why}`).join('\n'),
  );
}

// ---------------------------------------------------------------------------
// The browser half

if (process.env.ORKNUX_SOURCE_ONLY !== '1') {
  const { BASE, WORKSPACE, open, drawn, finish } = await import('./suite/harness.mjs');

  /**
   * Every page the router draws, read out of the registry rather than listed
   * here - so a page added tomorrow is walked tomorrow.
   *
   * Only the ones whose address this check can build: a route with an id in it
   * needs a row out of the database to stand for it, and the four checks beside
   * this one already open those. What is left is every settings and admin
   * screen with a fixed address, which is where the reports came from.
   */
  const routes = [...readFileSync('src/navigation.ts', 'utf8').matchAll(/path: '([^']+)'/g)]
    .map((one) => one[1])
    .filter((path) => !/:(?!workspaceId)/.test(path))
    .map((path) => path.replace(':workspaceId', WORKSPACE));

  const { browser, page } = await open({ viewport: { width: 1440, height: 1000 } });
  let walked = 0;
  let failed = false;
  try {
    for (const route of routes) {
      await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' });
      // Thirty seconds: the editors ask for four catalogues before they can lay
      // a field out, and a budget a healthy page misses under load reports load
      // as breakage.
      if (!(await drawn(page, route, { within: 30_000 }))) continue;
      await page.waitForTimeout(400);
      walked += 1;

      /*
       * What a field prints after its control.
       *
       * Structural rather than by class name, because a production build hashes
       * the class names away and this has to say the same thing about the image
       * CI runs. The field is the nearest ancestor of the control that also
       * holds its label; anything that ancestor prints *after* the control is
       * what a reader sees underneath it.
       */
      const printed = await page.evaluate((least) => {
        const said = [];
        for (const control of document.querySelectorAll('main input, main [data-select], main textarea')) {
          /*
           * The field this control stands in: the nearest ancestor that holds a
           * label, climbed to only while this is still the only control inside.
           *
           * That second condition is what stops the climb at the field instead
           * of running on to the card, the table or the page - every one of
           * which holds a label somewhere and would hand back the whole screen
           * as "printed under this control". A search box in a toolbar has no
           * label above it at all, and reaches the top with nothing to report,
           * which is right: it is not a field with an explanation under it.
           */
          let field = control.parentElement;
          while (field !== null) {
            if (field.querySelectorAll('input, [data-select], textarea').length > 1) {
              field = null;
              break;
            }
            if (field.querySelector('label') !== null) break;
            field = field.parentElement;
          }
          if (field === null) continue;

          const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
          let seen = false;
          let after = '';
          for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            if (!seen) {
              if (control.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) seen = true;
              else continue;
            }
            const held = node.parentElement;
            /*
             * A note already behind the (?) is the answer and not the problem;
             * a label, a button, an option and the value inside a control are
             * not prose under it.
             */
            if (
              held !== null &&
              held.closest('[role="note"], label, button, option, input, textarea, select, a') !== null
            ) {
              continue;
            }
            after += ` ${node.textContent ?? ''}`;
          }
          const words = after.replace(/\s+/g, ' ').trim();
          if (words.split(' ').filter(Boolean).length >= least) said.push(words);
        }
        return [...new Set(said)];
      }, WORDS);

      for (const words of printed) {
        const excused = IN_THE_OPEN.some((entry) => words.includes(entry.says));
        record(excused, `${route}: a field prints ${JSON.stringify(words.slice(0, 90))} under its control`);
      }
      if (printed.length === 0) record(true, `${route}: no field prints a paragraph under its control`);
    }

    /*
     * The guard on this half. Every assertion above is inside a loop, so a
     * server that answers nothing walks through it and reports the same pass as
     * a run that read forty pages.
     */
    record(walked >= routes.length - 4, `enough pages drew to be worth reading (${walked} of ${routes.length})`);
  } catch (cause) {
    failed = true;
    console.error(`FAIL: the browser half threw: ${cause instanceof Error ? cause.stack : String(cause)}`);
  }
  await finish(browser, !failed && results.every(Boolean));
} else {
  const passed = results.every(Boolean);
  console.log(
    passed
      ? `ALL PASS (${results.length} assertions, source only)`
      : `FAILED (${results.filter((one) => !one).length} of ${results.length}, source only)`,
  );
  process.exit(passed ? 0 : 1);
}
