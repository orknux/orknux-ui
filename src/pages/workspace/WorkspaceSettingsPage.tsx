import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useLocation, useParams } from 'react-router-dom';

import { fetchMemoryBudget } from '../../api/agents';
import type { SessionMemoryBudget } from '../../api/agents';
import {
  addIssueStatus,
  createIssueType,
  deleteIssueType,
  fetchIssueStatuses,
  fetchIssueTypes,
  removeIssueStatus,
  renameIssueType,
  reorderIssueStatuses,
  statusStyle,
  updateIssueStatus,
} from '../../api/issues';
import type { IssueStatusDefinition, IssueType } from '../../api/issues';
import { answers, fetchModels } from '../../api/models';
import type { Model } from '../../api/models';
import type { SessionUser } from '../../api/session';
import {
  fetchWorkspace,
  updateWorkspace,
  setWorkspaceCompaction,
  setWorkspaceCompanionModel,
  setWorkspaceImageModel,
  setWorkspaceDiagramSources,
  setWorkspaceDefaultMemoryShare,
  setWorkspaceFunctionTimeout,
  setWorkspaceToolTimeout,
  setWorkspaceTaskMaxTurns,
  setWorkspaceAgentMaxSubagents,
  setWorkspaceChatMaxRounds,
  setWorkspaceResearchReviewRounds,
  setWorkspaceResearchFollowUps,
  setWorkspaceMaxToolCallsAtOnce,
  setWorkspaceSessionCompaction,
  setWorkspaceUnsafeBuiltInTools,
  setWorkspaceCommandMarker,
  setWorkspaceQuickChatModel,
  setWorkspaceCompletionModel,
  setWorkspaceChatTimestamps,
  setWorkspaceVoiceButtonHidden,
  setWorkspaceWidgetTimerSound,
  setWorkspaceSessionCostShown,
  setWorkspaceQuickChatWrites,
  setWorkspaceSpeechModel,
  setWorkspaceTranscriptionModel,
  setWorkspaceVoiceSpeechChunking,
  setWorkspaceVoiceTurnTaking,
  setWorkspaceMemberRole,
} from '../../api/workspaces';
import type { Workspace, WorkspaceMemberRole } from '../../api/workspaces';
import chevronDown12Icon from '../../assets/chevron-down-12.svg';
import { AppShell } from '../../components/AppShell';
import { DiscardButton, SaveBar } from '../../components/SaveBar';
import { CatalogueNote, useCatalogue } from '../../components/Catalogue';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { CHUNKING_DEFAULT } from '../../components/readAloud';
import type { SpeechChunking } from '../../components/readAloud';
import { VOICE_TURN_TAKING_DEFAULTS } from '../../components/VoiceMode';
import { SectionMenu } from '../../components/SectionMenu';
import menuStyles from '../../components/SectionMenu.module.css';
import { WorkspaceMembers } from '../../components/WorkspaceMembers';
import { useSharingDraft, WorkspaceSharing } from '../../components/WorkspaceSharing';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { useInstallation } from '../../session/installation';
import { shellUser } from '../../session/user';
import { forgetWorkspaces } from '../../session/workspaces';
import styles from './WorkspaceSettingsPage.module.css';
import { RedditSettings, useRedditSettings } from '../workspace-settings/RedditSettings';
import { SearchSettings, useSearchSettings } from '../workspace-settings/SearchSettings';
import { INHERITED_MODEL, ModelPicker } from '../../components/ModelPicker';
import { t, tf } from '../../i18n';
import { Select } from '../../components/Select';
import { fetchWorkspaceConnections } from '../../api/integrations';
import type { WorkspaceConnection } from '../../api/integrations';
import { fetchWorkspacePlugins } from '../../api/plugins';
import type { WorkspacePlugin } from '../../api/plugins';

export interface WorkspaceSettingsPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/**
 * The widest share the track offers, which is the server's own ceiling.
 *
 * The server is what enforces it — a share past this comes back refused, in a
 * sentence saying why, and that refusal is drawn below whether or not the track
 * can reach it. This is where the track ends, not a second copy of the rule; if
 * the two ever part company it is the refusal that is right.
 */
const MAX_SHARE = 50;

/**
 * Where the track reads "Default": the position that means nothing is set.
 *
 * Zero rather than a switch beside the slider, exactly as on the agent, because
 * the two states are one question — a workspace either has a default share for
 * its agents or it has none — and zero is the only honest resting place for a
 * slider with nothing set, since every other position is a percentage nobody
 * chose. A workspace that has never been given one reads Default, sends null,
 * and leaves every agent in it exactly where it was.
 */
const DEFAULT_SHARE = 0;

/**
 * How long the slider must be still before its preview is asked for.
 *
 * A range input fires on every step of a drag and each one of these is a round
 * trip. The same pause the agent form uses, for the same reason.
 */
const PREVIEW_PAUSE = 150;

/*
 * The one place the workspace's units become a person's, and back.
 *
 * The server stores milliseconds and a percentage because those are the units
 * voice mode itself works in, and nothing converts at the boundary - a
 * conversion there would be a second opinion about what 2.5 seconds is. But
 * nobody setting a pause is thinking in milliseconds, so the boxes below are in
 * seconds and in minutes, and these two functions are the whole of that
 * translation: the placeholders, what is loaded into a box, and what a save
 * sends all go through them.
 */

/** How much of the stored unit makes one of the unit a box is typed in. */
const A_SECOND = 1_000;
const A_MINUTE = 60_000;

/** A percentage is already what a person reads, so it converts by nothing. */
const AS_IS = 1;

/**
 * The key a status label suggests: "Won't fix" is WONTFIX, "Needs info" is
 * NEEDS_INFO.
 *
 * Upper snake case is what the server takes and what an agent writes on a tool
 * call, and nobody should have to know that to add a status - so the key is
 * filled in from the label as it is typed and stays editable. Accents are
 * dropped rather than kept, because a key is an identifier and `ZAMKNIĘTE` is
 * not one the server accepts; a key that would start with a digit is prefixed,
 * for the same reason.
 */
function keyFrom(label: string): string {
  const bare = label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (/^[0-9]/.test(bare) ? `S_${bare}` : bare).slice(0, 32);
}

/**
 * What a box shows for a stored value, and nothing at all for a workspace that
 * has decided nothing.
 *
 * Rounded to two places so a tenth of a second states exactly and nothing
 * beyond it appears: 2,500 ms is "2.5" rather than "2.50", which is a number
 * nobody typed.
 */
function inBox(stored: number | null, per: number): string {
  return stored === null ? '' : String(Math.round((stored / per) * 100) / 100);
}

/**
 * And back. An empty box is nothing decided, which is what clears the setting
 * and puts voice mode back on its own value.
 */
function asStored(typed: string, per: number): number | null {
  const said = Number(typed);
  return typed.trim() === '' || Number.isNaN(said) ? null : Math.round(said * per);
}

/** Grouped the way the server groups them in its own sentences. */
function thousands(count: number): string {
  return count.toLocaleString('en-US');
}

/**
 * What a share works out to, in the server's numbers and under the server's
 * names for them.
 *
 * Nothing is computed here and nothing may be: every figure below is one the
 * API sent, and the same calculation is what the mutation judges a share with.
 * A second copy of it in the browser would eventually disagree, and the one
 * that drifted would be this.
 *
 * `toolResults` is not drawn, for the reason the agent's card does not draw it:
 * it is a ceiling on a query rather than an allowance, deliberately more than
 * can ever fit, and beside three numbers that are budgets it would read as a
 * fourth budget.
 */
function Figures({ budget }: { budget: SessionMemoryBudget }) {
  return (
    <dl className={styles.budget}>
      <div className={styles.budgetRow}>
        <dt>{t('Altogether')}</dt>
        <dd>{thousands(budget.totalTokens)} tokens</dd>
      </div>
      <div className={styles.budgetRow}>
        <dt>{t('Conversation')}</dt>
        <dd>
          {thousands(budget.conversationTokens)} tokens, {budget.turns} turns
        </dd>
      </div>
      <div className={styles.budgetRow}>
        <dt>{t('Tool results')}</dt>
        <dd>
          {thousands(budget.toolResultTokens)} tokens, longest {thousands(budget.longestResultTokens)}
        </dd>
      </div>
    </dl>
  );
}

/**
 * What the workspace decides for itself.
 *
 * Its name and description at the top, which only somebody who administers
 * *this* workspace may change; then what it decides for its agents; then the
 * models it uses for its own small jobs, which anybody who can see the
 * workspace may choose.
 *
 * That card is here rather than only in the Admin section because this is where
 * a workspace administrator can actually get to. They are not an installation
 * administrator, so the Admin section is not theirs and the page under it is not
 * reachable; the workspace's own settings page is, and the setting is a
 * workspace's. It is hidden rather than disabled for anybody else, since a
 * greyed-out field for a permission somebody will never hold is a permanent
 * advertisement for something they cannot have.
 */
/** What the Completion Model field shows for a workspace: its own model, Default, or none. */
/** What the quick chat picker shows: its own model, Any, or None. */
function quickChatChoice(held: Workspace | null | undefined): string {
  if (held?.quickChatModelId != null) return held.quickChatModelId;
  return held?.quickChatModelAny === true ? INHERITED_MODEL : '';
}

function completionChoice(held: Workspace | null | undefined): string {
  if (held?.completionModelId != null) return held.completionModelId;
  return held?.completionModelDefault === true ? INHERITED_MODEL : '';
}

export function WorkspaceSettingsPage({ session, onSignOut }: WorkspaceSettingsPageProps) {
  const { workspaceId = '' } = useParams();

  /*
   * Whether this installation has a chat at all - issue #201.
   *
   * Three of the settings below are a chat's and nothing else's: what names a
   * chat, what the microphone in a chat speaks to, what reads an answer aloud
   * under one. With chat switched off they configure a screen nobody here can
   * open, and this is the page an administrator goes to straight after
   * switching it off.
   *
   * `=== true` rather than `!== false`, which is how the shell reads the same
   * flag: absent while the settings are still unknown, so the card does not
   * appear and take itself away a moment later.
   */
  const installation = useInstallation();
  const hasChat = installation?.chatEnabled === true;

  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const { hash } = useLocation();
  /* A link to one section - "Change how turns are summarised" from a session - lands on it once the form is drawn. */
  useEffect(() => {
    if (workspace === null || hash === '') return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [workspace, hash]);
  const [error, setError] = useState<string | null>(null);
  /*
   * Which card the message above belongs to.
   *
   * One saved-and-failed state serves every picker here, which was invisible
   * while they all sat in one card and the message was drawn under the first
   * field. They are two cards now - a chat's settings, and the AI button's -
   * so the message has to be told which one it is about, or saving the Quick
   * Chat model says "Saved." three fields further up, in a card that may not
   * even be drawn.
   */

  /** The name and description, drafted like everything else on the page. */
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  /*
   * The kinds of thing this workspace files - issue #241.
   *
   * A workspace's own list and not the installation's: one team files bugs and
   * features, and the next files incidents and requests. Here rather than on a
   * page of its own because it is one short list, and a settings page that grew
   * a second page for every list would be a menu.
   */
  const [types, setTypes] = useState<IssueType[]>([]);
  const [newType, setNewType] = useState('');
  const [typeError, setTypeError] = useState<string | null>(null);
  const [typeBusy, setTypeBusy] = useState(false);
  /** Which type is being renamed, and to what. Null while none is. */
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  /*
   * The statuses this workspace's issues move through - issue #428.
   *
   * Beside the types and shaped like them: one short list the workspace owns,
   * on the card about its tracker. What differs is that a status has an order,
   * a colour and two flags the server enforces - where new issues start, what
   * counts as done - so the row carries more controls than a type's does, and
   * the rules are drawn as disabled buttons with the reason in their title
   * rather than as buttons that go on to be refused.
   */
  const [statuses, setStatuses] = useState<IssueStatusDefinition[]>([]);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  /** Which status is being relabelled, and to what. Null while none is. */
  const [relabelling, setRelabelling] = useState<{ id: string; label: string } | null>(null);
  const [newStatusLabel, setNewStatusLabel] = useState('');
  const [newStatusKey, setNewStatusKey] = useState('');
  /** Whether the key box has been typed in, after which the label stops filling it. */
  const [keyTyped, setKeyTyped] = useState(false);
  const [newStatusColor, setNewStatusColor] = useState('');
  /** The status being asked about before it is taken off, or null. */
  const [removingStatus, setRemovingStatus] = useState<IssueStatusDefinition | null>(null);

  /*
   * The Agents card - issue #226.
   *
   * Its own draft and its own saved-and-failed states rather than the shared
   * pair above, for the reason the General card has its own: a slider is
   * dragged and then saved, so it has a moment of holding something the
   * workspace does not, and a message about that save has to appear beside it
   * rather than in whichever card the last select was in.
   */
  const [share, setShare] = useState<number | null>(null);
  /**
   * How many turns a task started here may take, as typed.
   *
   * Text rather than a number, so the box can be emptied - and empty is a real
   * answer here: it means the workspace has decided nothing and the
   * installation's own number is used.
   */
  const [turns, setTurns] = useState('');
  /** How many other agents one agent here may ask in one conversation, as typed; empty is the installation's. Issue #380. */
  const [asks, setAsks] = useState('');
  const [rounds, setRounds] = useState('');
  /** Rounds of review a reviewed research here gets, as typed; empty is the installation's. */
  const [reviewRounds, setReviewRounds] = useState('');
  /** Follow-up questions a finished research here suggests, as typed; empty is the installation's. */
  const [followUpCount, setFollowUpCount] = useState('');
  const [callsAtOnce, setCallsAtOnce] = useState('');
  const [sessionAfter, setSessionAfter] = useState('');
  const [compactKeep, setCompactKeep] = useState('');
  const [compactSummary, setCompactSummary] = useState('');
  const [compactTries, setCompactTries] = useState('');
  /** Whether a built-in tool may be hidden from an agent here. Issue #482. */
  const [unsafeBuiltIns, setUnsafeBuiltIns] = useState(false);
  /** What marks a command in a message that starts a run here; `!` to start. Issue #381. */
  const [marker, setMarker] = useState('');
  /**
   * How many seconds one function run here may hold its thread, as typed.
   *
   * Text for the reason `turns` is: empty is a real answer, meaning the
   * workspace has decided nothing and the installation's own bound is used.
   */
  const [functionTimeout, setFunctionTimeout] = useState('');
  /**
   * And how many a tool an agent called may.
   *
   * Two boxes because they are two waits. A function runs where nobody is
   * waiting in particular - a workflow step, a condition, a webhook - while a
   * tool runs with a model stopped mid-turn and, in a chat, a person watching
   * it happen. One number for both was a number that suited neither.
   */
  const [toolTimeout, setToolTimeout] = useState('');
  /** What the server said about a number it would not take. */
  /** Whether that share may be saved at all, which is the bounds and nothing else. */
  const [verdict, setVerdict] = useState<SessionMemoryBudget | null>(null);
  /** Which model the figures are figures for; '' is none, and shows none. */
  const [against, setAgainst] = useState('');
  /** What the share would mean for that one model. */
  const [preview, setPreview] = useState<SessionMemoryBudget | null>(null);

  /*
   * The Voice card - issue #256.
   *
   * Its own draft and its own saved-and-failed states, for the reason the two
   * cards above have theirs: three boxes are typed into and then saved
   * together, so the card holds something the workspace does not for as long as
   * that takes, and a refusal about it has to appear beside those boxes rather
   * than in whichever card a select was last used in.
   *
   * Strings rather than numbers, because empty is a value here and 0 is not
   * one: empty is the workspace having decided nothing, which is where every
   * workspace starts and what clearing a box goes back to. A number state would
   * have to invent something to mean that.
   */
  const [pause, setPause] = useState('');
  const [overRoom, setOverRoom] = useState('');
  const [unattended, setUnattended] = useState('');
  /** How long somebody talks over the answer before it stops; 0 is off. #342. */
  const [bargeIn, setBargeIn] = useState('');
  const [bargeThinking, setBargeThinking] = useState(false);
  /**
   * Where an answer is cut for the speech model, drafted.
   *
   * Not a string-that-might-be-empty like the three above: one of the three is
   * always chosen, and the one chosen by default is on the list by name. The
   * default until the workspace has been read, so the control never draws blank.
   */
  const [chunking, setChunking] = useState<SpeechChunking>(CHUNKING_DEFAULT);

  /*
   * The Compaction card - issue #286.
   *
   * Strings for the two numbers, because empty is a value here: an empty
   * threshold is compaction off, which is where every workspace starts, and
   * clearing the box is how it is switched off again. Its own error, because
   * the server refuses two of these three together and the sentence saying so
   * has to appear beside the boxes it is about.
   */
  const [compactAfter, setCompactAfter] = useState('');
  const [summaryTokens, setSummaryTokens] = useState('');
  /** Which model writes the summary; '' is the one the chat is held with. */
  const [summariser, setSummariser] = useState('');
  /*
   * One draft for the whole page, and one Save at the bottom of it.
   *
   * It used to be neither. Four cards had a Save Changes of their own, the task
   * limit had a Save beside the box, and the six pickers saved the moment they
   * were touched - so whether a change had been kept depended on which control
   * it was, and the only way to know was to have learned the page. A settings
   * page with a button on some sections and not others teaches nobody anything;
   * it just leaves everyone pressing at random.
   *
   * So every control here is now a draft and nothing is written until the
   * button at the foot of the page is pressed. Adding an issue type is the one
   * exception and stays where it is: it makes a row rather than changing a
   * setting, and a list that only filled in on Save would be a list you cannot
   * see yourself building.
   */
  const [companion, setCompanion] = useState('');
  /** The model that suggests how a sentence typed in a chat goes on; empty is off. Issue #649. */
  const [completion, setCompletion] = useState('');
  const [transcription, setTranscription] = useState('');
  const [speech, setSpeech] = useState('');
  const [image, setImage] = useState('');
  // What diagrams' code and Jira shapes read through, and how long a copy lasts: functions taking what each passes.
  const [jiraConnection, setJiraConnection] = useState('');
  const [fetchMinutes, setFetchMinutes] = useState('');
  /** The workspace's plugins and its Jira connections: what code and Jira shapes read through, and the Jira ones to choose among. */
  const [sourcePlugins, setSourcePlugins] = useState<WorkspacePlugin[] | null>(null);
  const [jiraConnections, setJiraConnections] = useState<WorkspaceConnection[] | null>(null);
  useEffect(() => {
    if (workspaceId === undefined || workspaceId === '') return;
    let gone = false;
    fetchWorkspacePlugins(workspaceId)
      .then((found) => {
        if (!gone) setSourcePlugins(found);
      })
      .catch(() => {
        if (!gone) setSourcePlugins([]);
      });
    fetchWorkspaceConnections(workspaceId)
      .then((found) => {
        if (!gone) setJiraConnections(found.filter((one) => one.pluginType === 'jira/jira'));
      })
      .catch(() => {
        if (!gone) setJiraConnections([]);
      });
    return () => {
      gone = true;
    };
  }, [workspaceId]);
  const [quickChat, setQuickChat] = useState('');
  const [quickChatWrites, setQuickChatWrites] = useState(false);
  /** Whether chats in this workspace show when each message was sent. Issue #323. */
  const [chatTimestamps, setChatTimestamps] = useState(false);
  const [voiceHidden, setVoiceHidden] = useState(false);
  const [timerSound, setTimerSound] = useState(true);
  const [sessionCost, setSessionCost] = useState(true);

  /**
   * Which settings the person actually touched.
   *
   * **Not "what differs from the workspace this page loaded".** That was the
   * first version and it was wrong in a way a test caught within the hour: the
   * snapshot is taken when the page opens, so a setting changed anywhere else
   * while somebody had this page open was written back to what it used to be by
   * a Save they pressed about something else entirely. One page saving a field
   * nobody on it had touched is the worst kind of quiet.
   *
   * A control puts its own name in here when it is used, and only these are
   * sent. What was never touched is never written, however stale the page has
   * become.
   */
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  /** Member roles chosen and not yet saved, by username; written with everything else by Save Changes. */
  const [memberRoles, setMemberRoles] = useState<Record<string, WorkspaceMemberRole>>({});
  const [membersVersion, setMembersVersion] = useState(0);

  /** Marks one setting as this person's to save, and clears any stale "Saved.". */
  function touch(what: string) {
    setSavedAll(false);
    setTouched((held) => (held.has(what) ? held : new Set(held).add(what)));
  }

  /** The web search section's draft, written by Save Changes with the rest. */
  const search = useSearchSettings(workspaceId, () => touch('search'));
  /** The Reddit section's draft: the app the workspace's Reddit feeds read with, written by Save Changes with the rest. */
  const reddit = useRedditSettings(workspaceId, () => touch('reddit'));
  /** The share chosen in Sharing and not yet pressed, which Save Changes makes too. */
  const sharing = useSharingDraft(workspaceId, () => touch('sharing'), () => untouch('sharing'));

  function untouch(what: string) {
    setTouched((held) => {
      if (!held.has(what)) return held;
      const next = new Set(held);
      next.delete(what);
      return next;
    });
  }

  const [saving, setSaving] = useState(false);
  const [savedAll, setSavedAll] = useState(false);
  /** What the server refused, in its own words. Null while nothing has been. */
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (workspaceId === '') return;
    /*
     * An answer that is no longer wanted is dropped rather than applied.
     *
     * This fills the form from what came back, so a reply landing late writes
     * the stored version over whatever is in the boxes - somebody's typing, or
     * the record they opened after this one. Nothing on screen says it
     * happened: it is the state behind the fields that is replaced, and the
     * state is what the save sends. #324, #862 and #863 were three reports of
     * it on three pages.
     */
    let abandoned = false;
    fetchWorkspace(workspaceId)
      .then((found) => {
        if (abandoned) return;
        setWorkspace(found);
        setName(found?.name ?? '');
        setDescription(found?.description ?? '');
        setShare(found?.defaultMemoryShare ?? null);
        setTurns(found?.taskMaxTurns === null || found?.taskMaxTurns === undefined ? '' : String(found.taskMaxTurns));
        setRounds(found?.chatMaxRounds === null || found?.chatMaxRounds === undefined ? '' : String(found.chatMaxRounds));
        setReviewRounds(found?.researchReviewRounds === null || found?.researchReviewRounds === undefined ? '' : String(found.researchReviewRounds));
        setFollowUpCount(found?.researchFollowUps === null || found?.researchFollowUps === undefined ? '' : String(found.researchFollowUps));
        setAsks(
          found?.agentMaxSubagents === null || found?.agentMaxSubagents === undefined
            ? ''
            : String(found.agentMaxSubagents),
        );
        setCallsAtOnce(
          found?.maxToolCallsAtOnce === null || found?.maxToolCallsAtOnce === undefined
            ? ''
            : String(found.maxToolCallsAtOnce),
        );
        setSessionAfter(
          found?.sessionCompactAfterTokens === null || found?.sessionCompactAfterTokens === undefined
            ? ''
            : String(found.sessionCompactAfterTokens),
        );
        setCompactKeep(
          found?.sessionCompactionKeepTurns === null || found?.sessionCompactionKeepTurns === undefined
            ? ''
            : String(found.sessionCompactionKeepTurns),
        );
        setCompactSummary(
          found?.sessionCompactionSummaryTokens === null ||
            found?.sessionCompactionSummaryTokens === undefined
            ? ''
            : String(found.sessionCompactionSummaryTokens),
        );
        setCompactTries(
          found?.sessionCompactionAttempts === null || found?.sessionCompactionAttempts === undefined
            ? ''
            : String(found.sessionCompactionAttempts),
        );
        // Missed here while rebuild had it, so the switch saved and opened off.
        setUnsafeBuiltIns(found?.unsafeBuiltInTools ?? false);
        setMarker(found?.commandMarker ?? '');
        setFunctionTimeout(
          found?.functionTimeoutSeconds === null || found?.functionTimeoutSeconds === undefined
            ? ''
            : String(found.functionTimeoutSeconds),
        );
        setToolTimeout(
          found?.toolTimeoutSeconds === null || found?.toolTimeoutSeconds === undefined
            ? ''
            : String(found.toolTimeoutSeconds),
        );
        setPause(inBox(found?.voicePauseEndsTurnMs ?? null, A_SECOND));
        setOverRoom(inBox(found?.voiceSpeechOverRoomPercent ?? null, AS_IS));
        setUnattended(inBox(found?.voiceUnattendedMicrophoneMs ?? null, A_MINUTE));
        setBargeIn(inBox(found?.voiceBargeInMs ?? null, A_SECOND));
        setBargeThinking(found?.voiceBargeInWhileThinking ?? false);
        setChunking(found?.voiceSpeechChunking ?? CHUNKING_DEFAULT);
        setCompanion(found?.companionModelId ?? '');
        setCompletion(completionChoice(found));
        setTranscription(found?.transcriptionModelId ?? '');
        setSpeech(found?.speechModelId ?? '');
        setImage(found?.imageModelId ?? '');
        setJiraConnection(found?.diagramJiraConnectionId ?? '');
        setFetchMinutes(found?.diagramFetchMinutes == null ? '' : String(found.diagramFetchMinutes));
        setQuickChat(quickChatChoice(found));
        setQuickChatWrites(found?.quickChatMayWrite ?? false);
        setChatTimestamps(found?.chatShowTimestamps ?? true);
        setVoiceHidden(found?.voiceButtonHidden ?? false);
        setTimerSound(found?.widgetTimerSound ?? true);
        setSessionCost(found?.sessionCostShown ?? true);
        setCompactAfter(found?.compactAfterTokens == null ? '' : String(found.compactAfterTokens));
        setSummaryTokens(found?.compactionSummaryTokens == null ? '' : String(found.compactionSummaryTokens));
        setSummariser(found?.compactionModelId ?? '');
      })
      .catch((cause: unknown) => {
        if (abandoned) return;
        setError(cause instanceof Error ? cause.message : t('Could not load the workspace.'));
      });
    return () => {
      abandoned = true;
    };
  }, [workspaceId]);

  /*
   * The models the four pickers on this page offer.
   *
   * This ended `.catch(() => setModels([]))`, and the page's answer to an empty
   * list is a line saying to go and add one under Models. A workspace whose
   * models could not be fetched was told to add the ones it already has.
   */
  const modelCatalogue = useCatalogue('models in this workspace', () => fetchModels(workspaceId), [workspaceId], {
    skip: workspaceId === '',
  });
  const models: Model[] = modelCatalogue.items;

  /**
   * The models an agent could be pointed at, which are the ones a share of a
   * window means anything against.
   *
   * The agent form's own filter, so the model somebody previews the default
   * against is one an agent in this workspace could actually be given.
   */
  const answering = models.filter(answers);

  /*
   * Something to preview against as soon as there is anything to preview.
   *
   * The first model rather than none, because a figures panel that appears only
   * after a second choice is one most readers never see - and the whole
   * difficulty this card has is that a percentage means a different number of
   * tokens on every model, which is a thing to be shown rather than waited for.
   * Which model it starts on does not matter; the picker beside the figures
   * says which one they belong to, and changing it is one press.
   */
  useEffect(() => {
    if (against !== '' || answering.length === 0) return;
    setAgainst(answering[0].id);
  }, [against, answering]);

  useEffect(() => {
    if (workspaceId === '') return;
    fetchIssueTypes(workspaceId)
      .then(setTypes)
      .catch(() => setTypes([]));
  }, [workspaceId]);

  useEffect(() => {
    if (workspaceId === '') return;
    fetchIssueStatuses(workspaceId)
      .then(setStatuses)
      .catch(() => setStatuses([]));
  }, [workspaceId]);

  /*
   * Two questions about the drafted share, asked after the drag has stopped.
   *
   * They are two calls because they are two questions, and only one of them
   * decides anything. `workspaceDefault: true` is the judgement that matters -
   * whether this may be saved - and the server deliberately makes it on the
   * bounds alone, so its figures are the built-in allowance's rather than this
   * default's and are only worth printing at the Default position, where the
   * built-in allowance is exactly what agents get.
   *
   * The other is the same question an agent asks: what this share works out to
   * against one particular model. That is where the figures come from once a
   * share is set, and it is a preview in the strict sense - a workspace default
   * is not tied to a model and nothing that comes back from it can stop a save.
   *
   * Cancelled on the way out, so a slow answer to a share nobody is asking for
   * any more cannot land on top of a newer one.
   */
  useEffect(() => {
    if (workspaceId === '') return;

    let current = true;
    const timer = setTimeout(() => {
      const asking = [
        fetchMemoryBudget(workspaceId, null, share, true),
        share === null || against === ''
          ? Promise.resolve(null)
          : fetchMemoryBudget(workspaceId, against, share),
      ] as const;

      Promise.all(asking)
        .then(([bounds, shown]) => {
          if (!current) return;
          setVerdict(bounds);
          setPreview(shown);
        })
        .catch(() => {
          // The preview is not the setting. A failure here leaves the figures
          // off rather than putting a second error on a card that has its own.
          if (!current) return;
          setVerdict(null);
          setPreview(null);
        });
    }, PREVIEW_PAUSE);

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [workspaceId, share, against]);

  /**
   * Why this default cannot be saved, in the server's words, or null.
   *
   * The bounds and nothing else, because that is all the mutation checks. A
   * model that could not give this share says so in the preview below and does
   * not stop the save: refusing a default because the smallest model in the
   * workspace could not give it would refuse a setting that is right for every
   * other model in it, and for agents that may never use that one.
   */
  const refusal = verdict?.refusal ?? null;

  /** Whether there is anything to save, which is whether anything was touched. */
  const dirty = touched.size > 0;

  /**
   * Everything that has been changed, written in one press.
   *
   * Only what changed, and in this order: what a refusal is most likely to be
   * about goes last, so a page with one bad number in it still saves the eight
   * good ones. It stops at the first refusal and says so at the button, because
   * carrying on past one would leave the page half saved and the message about
   * a field nobody can see from there.
   *
   * The workspace that comes back from the last call is what the page then
   * holds, and every draft is re-read from it - so what is on screen after a
   * save is what the workspace really has rather than what was typed at it.
   */
  async function saveAll() {
    if (saving) return;

    setSaving(true);
    setSaveError(null);
    setSavedAll(false);

    const held = workspace;
    let latest = held;
    try {
      if (touched.has('name') && held?.administered === true) {
        latest = await updateWorkspace(workspaceId, {
          name: name.trim(),
          description: description.trim() || undefined,
        });
      }
      if (touched.has('share')) {
        latest = await setWorkspaceDefaultMemoryShare(workspaceId, share);
      }
      const wantedTurns = turns.trim() === '' ? null : Number(turns);
      if (touched.has('turns')) {
        latest = await setWorkspaceTaskMaxTurns(workspaceId, wantedTurns);
      }
      if (touched.has('unsafeBuiltIns')) {
        latest = await setWorkspaceUnsafeBuiltInTools(workspaceId, unsafeBuiltIns);
      }
      if (touched.has('rounds')) {
        latest = await setWorkspaceChatMaxRounds(workspaceId, rounds.trim() === '' ? null : Number(rounds));
      }
      if (touched.has('followUpCount')) {
        latest = await setWorkspaceResearchFollowUps(workspaceId, followUpCount.trim() === '' ? null : Number(followUpCount));
      }
      if (touched.has('reviewRounds')) {
        latest = await setWorkspaceResearchReviewRounds(workspaceId, reviewRounds.trim() === '' ? null : Number(reviewRounds));
      }
      if (touched.has('asks')) {
        latest = await setWorkspaceAgentMaxSubagents(workspaceId, asks.trim() === '' ? null : Number(asks));
      }
      if (touched.has('callsAtOnce')) {
        latest = await setWorkspaceMaxToolCallsAtOnce(
          workspaceId,
          callsAtOnce.trim() === '' ? null : Number(callsAtOnce),
        );
      }
      if (touched.has('compaction')) {
        latest = await setWorkspaceSessionCompaction(
          workspaceId,
          sessionAfter.trim() === '' ? null : Number(sessionAfter),
          compactKeep.trim() === '' ? null : Number(compactKeep),
          compactSummary.trim() === '' ? null : Number(compactSummary),
          compactTries.trim() === '' ? null : Number(compactTries),
          latest?.sessionCompactionModelId ?? null,
        );
      }
      if (touched.has('marker')) {
        latest = await setWorkspaceCommandMarker(workspaceId, marker.trim() === '' ? null : marker.trim());
      }
      if (touched.has('functionTimeout')) {
        latest = await setWorkspaceFunctionTimeout(
          workspaceId,
          functionTimeout.trim() === '' ? null : Number(functionTimeout),
        );
      }
      if (touched.has('toolTimeout')) {
        latest = await setWorkspaceToolTimeout(
          workspaceId,
          toolTimeout.trim() === '' ? null : Number(toolTimeout),
        );
      }

      // The pickers. Empty is null everywhere here, and null is what takes the
      // microphone, the speaker or the button away rather than falling back.
      const asNull = (held2: string) => (held2 === '' ? null : held2);
      if (touched.has('companion')) {
        latest = await setWorkspaceCompanionModel(workspaceId, asNull(companion));
      }
      if (touched.has('completion')) {
        latest = completion === INHERITED_MODEL
          ? await setWorkspaceCompletionModel(workspaceId, null, true)
          : await setWorkspaceCompletionModel(workspaceId, asNull(completion));
      }
      if (touched.has('transcription')) {
        latest = await setWorkspaceTranscriptionModel(workspaceId, asNull(transcription));
      }
      if (touched.has('speech')) {
        latest = await setWorkspaceSpeechModel(workspaceId, asNull(speech));
      }
      if (touched.has('image')) {
        latest = await setWorkspaceImageModel(workspaceId, asNull(image));
      }
      if (touched.has('diagramSources')) {
        latest = await setWorkspaceDiagramSources(workspaceId, asNull(jiraConnection), fetchMinutes.trim() === '' ? null : Number(fetchMinutes));
      }
      if (touched.has('chatTimestamps')) {
        latest = await setWorkspaceChatTimestamps(workspaceId, chatTimestamps);
      }
      if (touched.has('voiceHidden')) {
        latest = await setWorkspaceVoiceButtonHidden(workspaceId, voiceHidden);
      }
      if (touched.has('timerSound')) {
        latest = await setWorkspaceWidgetTimerSound(workspaceId, timerSound);
      }
      if (touched.has('sessionCost')) {
        latest = await setWorkspaceSessionCostShown(workspaceId, sessionCost);
      }
      if (touched.has('quickChat')) {
        latest = quickChat === INHERITED_MODEL
          ? await setWorkspaceQuickChatModel(workspaceId, null, true)
          : await setWorkspaceQuickChatModel(workspaceId, asNull(quickChat));
      }
      if (touched.has('quickChatWrites')) {
        latest = await setWorkspaceQuickChatWrites(workspaceId, quickChatWrites);
      }

      if (touched.has('voice')) {
        latest = await setWorkspaceVoiceTurnTaking(
          workspaceId,
          asStored(pause, A_SECOND),
          asStored(overRoom, AS_IS),
          asStored(unattended, A_MINUTE),
          asStored(bargeIn, A_SECOND),
          // Off is the default and is stored as nothing; only on is a departure.
          bargeThinking ? true : null,
        );
      }
      if (touched.has('chunking')) {
        latest = await setWorkspaceVoiceSpeechChunking(workspaceId, chunking);
      }
      if (touched.has('search')) {
        await search.save();
      }
      if (touched.has('reddit')) {
        await reddit.save();
      }
      if (touched.has('sharing')) {
        await sharing.save();
      }

      /*
       * Last, because it is the one the server refuses most: a summary allowed
       * to be as long as the conversation that triggers it compacts nothing.
       */
      const threshold = compactAfter.trim() === '' ? null : Number(compactAfter);
      const summary = threshold === null || summaryTokens.trim() === '' ? null : Number(summaryTokens);
      const writer = threshold === null || summariser === '' ? null : summariser;
      if (touched.has('compaction')) {
        latest = await setWorkspaceCompaction(workspaceId, threshold, summary, writer);
      }
      if (touched.has('members')) {
        for (const [username, role] of Object.entries(memberRoles)) {
          await setWorkspaceMemberRole(workspaceId, username, role);
        }
        setMemberRoles({});
        setMembersVersion((held) => held + 1);
      }

      if (latest != null) {
        setWorkspace(latest);
        rebuild(latest);
      }
      setTouched(new Set());
      setSavedAll(true);
      forgetWorkspaces();
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : t('Could not save that.'));
    } finally {
      setSaving(false);
    }
  }

  /**
   * Back to the workspace as it was loaded or last saved: every draft rebuilt
   * from it, the members' pending roles dropped, and nothing left touched.
   * Nothing goes to the server - this page holds what it showed.
   */
  function discard() {
    if (workspace === null) return;
    rebuild(workspace);
    search.discard();
    reddit.discard();
    sharing.discard();
    setMemberRoles({});
    setTouched(new Set());
    setSavedAll(false);
    setSaveError(null);
  }

  /** Every draft, put back to what the workspace holds. */
  function rebuild(held: Workspace) {
    setName(held.name);
    setDescription(held.description ?? '');
    setShare(held.defaultMemoryShare);
    setTurns(held.taskMaxTurns === null ? '' : String(held.taskMaxTurns));
    setAsks(held.agentMaxSubagents === null ? '' : String(held.agentMaxSubagents));
    setRounds(held.chatMaxRounds === null ? '' : String(held.chatMaxRounds));
    setReviewRounds(held.researchReviewRounds === null ? '' : String(held.researchReviewRounds));
    setFollowUpCount(held.researchFollowUps === null ? '' : String(held.researchFollowUps));
    setCallsAtOnce(held.maxToolCallsAtOnce === null ? '' : String(held.maxToolCallsAtOnce));
    setSessionAfter(
      held.sessionCompactAfterTokens === null ? '' : String(held.sessionCompactAfterTokens),
    );
    setCompactKeep(
      held.sessionCompactionKeepTurns === null ? '' : String(held.sessionCompactionKeepTurns),
    );
    setCompactSummary(
      held.sessionCompactionSummaryTokens === null ? '' : String(held.sessionCompactionSummaryTokens),
    );
    setCompactTries(
      held.sessionCompactionAttempts === null ? '' : String(held.sessionCompactionAttempts),
    );
    setUnsafeBuiltIns(held.unsafeBuiltInTools);
    setMarker(held.commandMarker ?? '');
    setFunctionTimeout(held.functionTimeoutSeconds === null ? '' : String(held.functionTimeoutSeconds));
    setToolTimeout(held.toolTimeoutSeconds === null ? '' : String(held.toolTimeoutSeconds));
    setCompanion(held.companionModelId ?? '');
    setCompletion(completionChoice(held));
    setTranscription(held.transcriptionModelId ?? '');
    setSpeech(held.speechModelId ?? '');
    setImage(held.imageModelId ?? '');
    setJiraConnection(held.diagramJiraConnectionId ?? '');
    setFetchMinutes(held.diagramFetchMinutes == null ? '' : String(held.diagramFetchMinutes));
    setQuickChat(quickChatChoice(held));
    setQuickChatWrites(held.quickChatMayWrite);
    setChatTimestamps(held.chatShowTimestamps);
    setVoiceHidden(held.voiceButtonHidden);
    setTimerSound(held.widgetTimerSound);
    setSessionCost(held.sessionCostShown);
    setPause(inBox(held.voicePauseEndsTurnMs, A_SECOND));
    setOverRoom(inBox(held.voiceSpeechOverRoomPercent, AS_IS));
    setUnattended(inBox(held.voiceUnattendedMicrophoneMs, A_MINUTE));
    setBargeIn(inBox(held.voiceBargeInMs, A_SECOND));
    setBargeThinking(held.voiceBargeInWhileThinking ?? false);
    setChunking(held.voiceSpeechChunking);
    setCompactAfter(held.compactAfterTokens == null ? '' : String(held.compactAfterTokens));
    setSummaryTokens(held.compactionSummaryTokens == null ? '' : String(held.compactionSummaryTokens));
    setSummariser(held.compactionModelId ?? '');
  }

  /*
   * Adding, renaming and taking away a type, each through the same wrapper.
   *
   * The refusal is printed as the server wrote it and never rephrased: a type
   * that issues are carrying cannot be deleted, and what the administrator
   * needs to see is how many - which only the server can count and only it
   * should be trusted to say.
   */
  async function withTypes(work: () => Promise<unknown>) {
    if (typeBusy) return;
    setTypeBusy(true);
    setTypeError(null);
    try {
      await work();
      setTypes(await fetchIssueTypes(workspaceId));
    } catch (cause) {
      setTypeError(cause instanceof Error ? cause.message : t('Could not change the issue types.'));
    } finally {
      setTypeBusy(false);
    }
  }

  /*
   * The same wrapper for the statuses, for the same reason: the refusal is the
   * server's sentence, printed as it stands. It knows how many issues hold a
   * status and which one new issues start in; this page only knows what it was
   * last told.
   */
  async function withStatuses(work: () => Promise<unknown>) {
    if (statusBusy) return;
    setStatusBusy(true);
    setStatusError(null);
    try {
      await work();
      setStatuses(await fetchIssueStatuses(workspaceId));
    } catch (cause) {
      setStatusError(cause instanceof Error ? cause.message : t('Could not change the issue statuses.'));
    } finally {
      setStatusBusy(false);
    }
  }

  /** Swaps a status with its neighbour and sends the whole order, which is what the server takes. */
  function moveStatus(at: number, by: -1 | 1) {
    const ids = statuses.map((one) => one.id);
    const other = at + by;
    if (other < 0 || other >= ids.length) return;
    [ids[at], ids[other]] = [ids[other], ids[at]];
    void withStatuses(() => reorderIssueStatuses(workspaceId, ids));
  }

  function addStatus() {
    const label = newStatusLabel.trim();
    const key = newStatusKey.trim();
    if (label === '' || key === '') return;
    void withStatuses(async () => {
      await addIssueStatus(workspaceId, key, label, newStatusColor);
      setNewStatusLabel('');
      setNewStatusKey('');
      setNewStatusColor('');
      setKeyTyped(false);
    });
  }

  /**
   * Why a status cannot be removed, or null where it can.
   *
   * The same three rules the server enforces, asked here so the button is
   * disabled with the reason in its title rather than pressed and refused.
   * The server still decides; this only decides whether to offer it.
   */
  function cannotRemove(one: IssueStatusDefinition): string | null {
    if (one.initial) return t('Where a new issue starts');
    if (one.closed && statuses.filter((other) => other.closed).length === 1) return t('The only closed status');
    if (one.inUse === 1) return t('1 issue holds it');
    if (one.inUse > 1) return `${one.inUse} issues hold it`;
    return null;
  }

  /*
   * Somebody who works here but does not administer it: the page says so and
   * offers nothing, rather than a page of switches the server refuses one at
   * a time. The sidebar leaves Settings out for them; this is for the address
   * typed or kept.
   */
  if (workspace !== null && workspace.administered !== true) {
    return (
      <AppShell
        user={shellUser(session)}
        workspacePath={`/workspace/${workspaceId}`}
        showAdmin={session.admin}
        onSignOut={onSignOut}
        scrollContent
        sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
      >
        <section className={styles.card} data-testid="settings-refused">
          <h1 className={styles.sectionHeading}>{t("Only this workspace's admins can open its settings")}</h1>
          <p className={styles.error} role="alert">
            {t('Ask one of them, or an installation admin, to make you a workspace admin.')}
          </p>
        </section>
      </AppShell>
    );
  }

  const sectionsRef = useRef<HTMLDivElement>(null);

  return (
    <AppShell
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      scrollContent
      sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
    >
      <div className={menuStyles.withMenu}>
      <SectionMenu within={sectionsRef} />
      <div className={menuStyles.sections} ref={sectionsRef}>
      {/*
        The save is in the strip floating at the foot of the window, where
        every editor's is: this page is long, and a button in its header was
        one somebody scrolled away from. The note beside it says which of the three states
        the page is in, and a refusal takes its place where there is one - the
        server names the setting in its sentence, which is what lets one line
        stand for a page of fields. Issue #452.
      */}
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>{t('Workspace Settings')}</h1>
        </div>
      </header>

      {/*
        Two things this page had no way to say. Until the workspace arrives
        every section below is behind `workspace?.administered`, so the page was
        a heading over nothing - and a load that failed was the same heading
        over the same nothing, because the error is drawn inside a form that a
        failed load never reaches.
      */}
      {workspace === null && (
        <section className={styles.card}>
          {error !== null ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : (
            <Loader />
          )}
        </section>
      )}

      {/*
        Only for somebody who administers this workspace, which an installation
        administrator does everywhere and a workspace administrator does here.
        The server decides the same thing again on the save; this only decides
        whether to offer it.
      */}
      {/* A form still, so Enter in the name saves the page. */}
      {workspace?.administered === true && (
        <form
          className={styles.card}
          onSubmit={(event) => {
            event.preventDefault();
            void saveAll();
          }}
        >
          <div className={styles.sectionTitle}>
            <span className={styles.labelWithHint}>
              <h2 id="general" className={styles.sectionHeading}>{t('General')}</h2>
              {/*
                Against the card rather than against a field: it is about what
                this card does not decide, which is not a footnote to the name
                or to the description on their own.
              */}
              <FieldHint label={t('General')}>
                {t('Who can see this workspace is set on the Roles screen by an installation administrator, not here.')}
              </FieldHint>
            </span>
            <div className={styles.rule} />
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="workspace-name">{t('Workspace Name')}</label>
            <div className={styles.inputWrapper}>
              <input
                id="workspace-name"
                className={`${styles.input} ${styles.prose}`}
                type="text"
                value={name}
                onChange={(event) => { touch('name'); setName(event.target.value); }}
                required
              />
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="workspace-description">
              {t('Description')}
            </label>
            <div className={`${styles.inputWrapper} ${styles.inputWrapperTall}`}>
              <textarea
                id="workspace-description"
                className={`${styles.input} ${styles.prose} ${styles.textarea}`}
                value={description}
                onChange={(event) => { touch('name'); setDescription(event.target.value); }}
              />
            </div>
          </div>

        </form>
      )}

      {/*
        The kinds of thing this workspace files - issue #241.

        Behind `administered` like the General card above it, and for the same
        reason: this decides how the whole tracker sorts itself, and somebody
        who can file an issue should not be able to invent a fourth category on
        the way past.
      */}
      {workspace?.administered === true && (
        <section className={styles.card}>
          <div className={styles.sectionTitle}>
            <span className={styles.labelWithHint}>
              <h2 id="issues" className={styles.sectionHeading}>{t('Issues')}</h2>
              <FieldHint label={t('Issues')}>
                {t('A type is what an issue is - one of these, or none. Labels are what a workspace says about an issue and stay free text, as many at once as it likes. Renaming a type carries every issue on it; deleting one is refused while any issue still carries it, and the refusal says how many.')}
              </FieldHint>
            </span>
            <div className={styles.rule} />
          </div>

          <div className={styles.field}>
            <span className={styles.label}>{t('Issue types')}</span>
            <ul className={styles.typeList}>
              {types.map((type) => (
                <li key={type.id} className={styles.typeRow}>
                  {renaming?.id === type.id ? (
                    <input
                      className={`${styles.input} ${styles.typeName}`}
                      aria-label={`Rename ${type.name}`}
                      value={renaming.name}
                      autoFocus
                      onChange={(event) => setRenaming({ id: type.id, name: event.target.value })}
                      onBlur={() => setRenaming(null)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') setRenaming(null);
                        if (event.key !== 'Enter') return;
                        const wanted = renaming.name.trim();
                        setRenaming(null);
                        if (wanted === '' || wanted === type.name) return;
                        void withTypes(() => renameIssueType(type.id, wanted));
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className={styles.typeName}
                      title={t('Rename')}
                      onClick={() => setRenaming({ id: type.id, name: type.name })}
                    >
                      {type.name}
                    </button>
                  )}
                  <span className={styles.typeCount}>
                    {type.issues === 1 ? t('1 issue') : `${type.issues} issues`}
                  </span>
                  <button
                    type="button"
                    className={styles.typeRemove}
                    aria-label={`Delete ${type.name}`}
                    disabled={typeBusy}
                    onClick={() => void withTypes(() => deleteIssueType(type.id))}
                  >
                    ×
                  </button>
                </li>
              ))}
              {types.length === 0 && <li className={styles.typeNone}>{t('None yet.')}</li>}
            </ul>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="new-issue-type">{t('Add a type')}</label>
            <div className={styles.typeAdd}>
              <div className={styles.inputWrapper}>
                <input
                  id="new-issue-type"
                  className={styles.input}
                  type="text"
                  value={newType}
                  maxLength={60}
                  placeholder={t('chore')}
                  onChange={(event) => setNewType(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    const wanted = newType.trim();
                    if (wanted === '') return;
                    void withTypes(async () => {
                      await createIssueType(workspaceId, wanted);
                      setNewType('');
                    });
                  }}
                />
              </div>
              <button
                type="button"
                className={styles.save}
                disabled={newType.trim() === '' || typeBusy}
                onClick={() => {
                  const wanted = newType.trim();
                  void withTypes(async () => {
                    await createIssueType(workspaceId, wanted);
                    setNewType('');
                  });
                }}
              >{t('Add')}</button>
            </div>
          </div>

          {typeError !== null && (
            <p className={styles.error} role="alert">
              {typeError}
            </p>
          )}

          {/*
            The statuses, under the types on the same card - issue #428.

            One row each, in the workspace's order, which is also the order the
            filter bar and the status button walk. The label is the rename
            control, as a type's name is; the key beside it is what an issue
            holds and is not editable, because two hundred issues hold it.
          */}
          <div className={styles.field} data-testid="issue-statuses">
            <span className={styles.labelWithHint}>
              <span className={styles.label}>{t('Issue statuses')}</span>
              <FieldHint label={t('Issue statuses')}>
                {t('Where an issue can be, in the order the filter bar and the status button walk. The first is where a new issue starts: it cannot count as closed or be removed. Anything ticked closed counts as done, and one of those has to stay. A status issues hold stays until they are moved off it. The key is what an issue stores and what an agent names on a tool call; the label is what people read.')}
              </FieldHint>
            </span>
            <ul className={styles.typeList}>
              {statuses.map((one, at) => {
                const blocked = cannotRemove(one);
                return (
                  <li key={one.id} className={styles.statusRow}>
                    <span className={styles.statusDot} style={statusStyle(one.key, statuses)} aria-hidden="true" />
                    {relabelling?.id === one.id ? (
                      <input
                        className={`${styles.input} ${styles.typeName}`}
                        aria-label={`Rename ${one.label}`}
                        value={relabelling.label}
                        maxLength={60}
                        autoFocus
                        onChange={(event) => setRelabelling({ id: one.id, label: event.target.value })}
                        onBlur={() => setRelabelling(null)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') setRelabelling(null);
                          if (event.key !== 'Enter') return;
                          const wanted = relabelling.label.trim();
                          setRelabelling(null);
                          if (wanted === '' || wanted === one.label) return;
                          void withStatuses(() => updateIssueStatus(one.id, { label: wanted }));
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        className={styles.typeName}
                        title={t('Rename')}
                        onClick={() => setRelabelling({ id: one.id, label: one.label })}
                      >
                        {one.label}
                      </button>
                    )}
                    <span className={styles.statusKey}>{one.key}</span>
                    {/*
                      Ticked is "counts as done". Disabled on the initial status
                      rather than refused, since the server would refuse it and
                      a box that cannot be ticked says so before the press.
                    */}
                    <label className={styles.statusClosed}>
                      <input
                        type="checkbox"
                        checked={one.closed}
                        disabled={statusBusy || one.initial}
                        onChange={(event) =>
                          void withStatuses(() => updateIssueStatus(one.id, { closed: event.target.checked }))
                        }
                      />
                      {t('closed')}
                    </label>
                    <span className={styles.typeCount}>
                      {one.inUse === 1 ? t('1 issue') : `${one.inUse} issues`}
                    </span>
                    <button
                      type="button"
                      className={styles.statusMove}
                      title={t('Move up')}
                      aria-label={`Move ${one.label} up`}
                      disabled={statusBusy || at === 0}
                      onClick={() => moveStatus(at, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className={styles.statusMove}
                      title={t('Move down')}
                      aria-label={`Move ${one.label} down`}
                      disabled={statusBusy || at === statuses.length - 1}
                      onClick={() => moveStatus(at, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className={styles.typeRemove}
                      title={blocked ?? t('Remove')}
                      aria-label={`Remove ${one.label}`}
                      disabled={statusBusy || blocked !== null}
                      onClick={() => setRemovingStatus(one)}
                    >
                      ×
                    </button>
                  </li>
                );
              })}
              {statuses.length === 0 && <li className={styles.typeNone}>{t('None yet.')}</li>}
            </ul>
          </div>

          <div className={styles.field}>
            <span className={styles.labelWithHint}>
              <span className={styles.label}>{t('Add a status')}</span>
              {/*
                Three unlabelled boxes read as a riddle, and were reported as
                one. Each box wears its own word now, and the (?) says what the
                three are for in one sentence - behind the control, as the rule
                says, not in a paragraph under the row.
              */}
              <FieldHint label={t('Add a status')}>
                {t('The label is what people read; the key is what an issue stores and an agent names, in upper case and filled in from the label until it is typed; the colour is optional, as a hex code.')}
              </FieldHint>
            </span>
            {/*
              Three boxes and a button: what it is called, the key it will go
              by, and a colour if the workspace wants one. The key fills itself
              in from the label until somebody types in it, and stays
              editable - see `keyFrom`.
            */}
            <div className={styles.statusAdd}>
              <div className={styles.inputWrapper}>
                <label className={styles.statusAddName} htmlFor="new-issue-status">{t('Label')}</label>
                <input
                  id="new-issue-status"
                  className={`${styles.input} ${styles.prose}`}
                  type="text"
                  value={newStatusLabel}
                  maxLength={60}
                  placeholder={t('Needs info')}
                  onChange={(event) => {
                    setNewStatusLabel(event.target.value);
                    if (!keyTyped) setNewStatusKey(keyFrom(event.target.value));
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    addStatus();
                  }}
                />
              </div>
              <div className={styles.inputWrapper}>
                <label className={styles.statusAddName} htmlFor="new-issue-status-key">{t('Key')}</label>
                <input
                  id="new-issue-status-key"
                  className={styles.input}
                  type="text"
                  value={newStatusKey}
                  maxLength={32}
                  placeholder="WONTFIX"
                  onChange={(event) => {
                    const typed = event.target.value;
                    setKeyTyped(typed !== '');
                    setNewStatusKey(typed.toUpperCase().replace(/[^A-Z0-9_]/g, '_'));
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    addStatus();
                  }}
                />
              </div>
              <div className={styles.inputWrapper}>
                <label className={styles.statusAddName} htmlFor="new-issue-status-colour">{t('Colour')}</label>
                <span className={styles.statusDot} style={{ '--status-color': newStatusColor || 'transparent' } as CSSProperties} aria-hidden="true" />
                <input
                  id="new-issue-status-colour"
                  className={styles.input}
                  type="text"
                  value={newStatusColor}
                  maxLength={32}
                  placeholder="#8b5cf6"
                  onChange={(event) => setNewStatusColor(event.target.value)}
                />
              </div>
              <button
                type="button"
                className={styles.save}
                disabled={newStatusLabel.trim() === '' || newStatusKey.trim() === '' || statusBusy}
                onClick={addStatus}
              >{t('Add')}</button>
            </div>
          </div>

          {statusError !== null && (
            <p className={styles.error} role="alert">
              {statusError}
            </p>
          )}

          <ConfirmDialog
            subject={removingStatus?.label ?? null}
            kind="removeIssueStatus"
            onClose={() => setRemovingStatus(null)}
            onConfirm={async () => {
              if (removingStatus === null) return;
              await removeIssueStatus(removingStatus.id);
              setStatuses(await fetchIssueStatuses(workspaceId));
              setRemovingStatus(null);
            }}
          />
        </section>
      )}

      {/*
        What the workspace decides for its agents - issue #226.

        A card of its own, above the two below it, because those two are about
        one screen each and this is about every agent in the workspace. It is
        the middle step of three: an agent's own share, then this, then the
        built-in allowance. The per-agent setting is the right place to make an
        exception and the wrong place to state a policy - an installation that
        had decided its agents should remember more than the built-in allowance
        was saying so once per agent, again on every agent made afterwards, and
        could read the decision back only by opening every one of them.
      */}
      {workspace?.administered === true && (
        <WorkspaceMembers
          workspaceId={workspaceId}
          pending={memberRoles}
          onPending={(next) => {
            setMemberRoles(next);
            touch('members');
          }}
          version={membersVersion}
        />
      )}

      {/* What this workspace lends others, and what it is lent. */}
      {workspace?.administered === true && <WorkspaceSharing workspaceId={workspaceId} draft={sharing} />}

      {/*
        Everything from here on is drawn once the workspace has arrived, as the
        sections above already were. Drawn before it, these boxes stood empty and
        could be typed in - and the load, landing after, wrote the stored values
        over what had been typed, which the save then sent.
      */}
      {workspace !== null && (
      <>
      <section className={styles.card}>
        <div className={styles.sectionTitle}>
          <h2 id="agents" className={styles.sectionHeading}>{t('Agents')}</h2>
          <div className={styles.rule} />
        </div>

        {/*
          The control and its readout, kept close together and kept apart.

          The slider is the field; everything under it - the figures, the model
          they were worked out against, the sentence where there are no figures
          to give - is the card reading back what the field now holds, and it is
          drawn beside the field rather than inside it. That is not a detail of
          spacing: what a field prints under its own control is where an
          explanation hides when nobody wants to write a (?), which is what
          `hint-prose-check` reads. This is a readout, so it is not in there.
        */}
        <div className={styles.memory}>
          <div className={styles.field}>
            <span className={styles.labelWithHint}>
              <label className={styles.label} htmlFor="workspace-memory-share">
                {t('Default Session Memory')}
              </label>
              <FieldHint label={t('Default Session Memory')}>
                {t('How much of its model’s context window one of an agent’s sessions may hand back on its next turn: what was said in it, and what its tools last returned. This is what agents here are given when they set no share of their own — an agent that has set one keeps it. At Default nothing is decided and those agents get a fixed built-in allowance, which is what every workspace does until somebody sets this. It is a percentage rather than a count of tokens because the workspace runs several models whose windows differ by an order of magnitude, so the same share is a different number of tokens on each of them: the figures below are for the one model named beside them, and the picker changes which. A share a particular model cannot give is refused where that agent’s budget is worked out, not here. Token figures are approximate — they are counted in characters and reported at four characters to the token.')}
              </FieldHint>
            </span>

            <div className={styles.shareRow}>
              <input
                id="workspace-memory-share"
                className={styles.shareSlider}
                type="range"
                min={DEFAULT_SHARE}
                max={MAX_SHARE}
                step={1}
                value={share ?? DEFAULT_SHARE}
                disabled={workspace === null}
                onChange={(event) => {
                  const at = Number(event.target.value);
                  touch('share');
                  setShare(at === DEFAULT_SHARE ? null : at);
                }}
                aria-valuetext={share === null ? 'Default' : `${share}%`}
              />
              <output className={styles.shareValue} htmlFor="workspace-memory-share">
                {share === null ? 'Default' : `${share}%`}
              </output>
            </div>
          </div>

          {/*
            The refusal, or what the share means - never both.

            Which of three things is drawn is the whole of this card's honest
            problem, so it is worth saying plainly:

            - refused: the bounds sentence, in the server's own words. The track
              cannot reach a share outside them, so this is the safety net for
              the ceiling above having drifted from the server's - and it is the
              only thing here that turns Save off.
            - Default: the built-in allowance's own figures, which is exactly
              what agents get when the workspace decides nothing, and the one
              case where the figures depend on no model at all. There is nothing
              to work them out against, so nothing is offered to choose.
            - a share: what it works out to against one model, named. This is
              the honest difficulty of this setting - a share that is generous
              on a 200,000-token window is impossible on an 8,000-token one, and
              the server deliberately refuses a default on account of neither -
              and the answer taken here is to show it rather than to hide it or
              to invent a refusal this screen does not own. The figures are one
              model's and say whose; the picker changes which model, and changes
              nothing that is saved.
          */}
          {refusal !== null ? (
            <p className={styles.shareRefusal} role="alert">
              {refusal}
            </p>
          ) : share === null ? (
            verdict !== null && <Figures budget={verdict} />
          ) : (
            <>
              <div className={styles.previewPick}>
                <label className={styles.label} htmlFor="workspace-memory-against">
                  {t('Worked Out Against')}
                </label>
                <div className={styles.inputWrapper}>
                  <ModelPicker
                    id="workspace-memory-against"
                    className={`${styles.input} ${styles.select}`}
                    value={against}
                    models={answering}
                    onChange={(next) => setAgainst(next)}
                    none={t('None — no figures shown')}
                  />
                </div>
              </div>

              {/*
                What that one model would make of it. Its refusal is printed
                where its figures would have been, because it is the answer to
                the same question - and it does not stop the save, since this
                default is not that model's and the agents it applies to may
                never use it.
              */}
              {preview !== null &&
                (preview.refusal !== null ? (
                  <p className={styles.shareNote}>{preview.refusal}</p>
                ) : (
                  <Figures budget={preview} />
                ))}
            </>
          )}
        </div>

        {/*
          What a task here may spend, beside what an agent here remembers.

          On the workspace and not the installation because it is a judgement
          about the work this workspace does: one running overnight research and
          one answering questions in a chat have no reason to agree on it. Its
          own field rather than part of the save above, so a number typed here
          is not held hostage by a share the card is refusing.
        */}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-task-turns">
              {t('Turns Per Task')}
            </label>
            <FieldHint label={t('Turns Per Task')}>
              {t('One turn is one round of the agent’s own tool loop: it is asked, it may call its tools, and it answers. A task that has used them all is stopped and says so, which is the signal that it is going round in circles rather than working. Left empty, the workspace has decided nothing and the installation’s own number is used, which is where every workspace starts. It is read when a task is created and copied onto it, so raising it gives the next task more and leaves the ones already running as they were. It is not the only ceiling — a task is also stopped once its working time is spent, which is what bounds a turn sitting on a slow tool.')}
            </FieldHint>
          </span>

          <div className={styles.shareRow}>
            <input
              id="workspace-task-turns"
              className={styles.input}
              type="number"
              min={1}
              max={200}
              placeholder={workspace === null ? '' : String(workspace.taskMaxTurnsDefault)}
              value={turns}
              onChange={(event) => { touch('turns'); setTurns(event.target.value); }}
            />
          </div>
        </div>

        {/*
          How many other agents one agent here may ask in a conversation. Each
          ask is a conversation of its own, started on the asking model's
          say-so, so this is the bound on fan-out; on the workspace for the
          same reason the turns are, and empty means Admin -> Settings applies.
          Issue #380.
        */}
        {/*
          Whether a built-in tool may be taken away from an agent here.
          Issue #482.

          Off, and off is what almost everybody should keep. What it switches is
          the ability to switch: the rows stay on the agent's Tools list and
          become pressable. The hint says what is being accepted, because this
          is the one setting here whose cost lands on somebody watching an agent
          behave oddly rather than on whoever set it.
        */}
        <div className={styles.checkRowWithHint}>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={unsafeBuiltIns}
              onChange={(event) => { touch('unsafeBuiltIns'); setUnsafeBuiltIns(event.target.checked); }}
            />
            <span>{t('Allow unsafe built-in tool visibility')}</span>
          </label>
          <FieldHint label={t('Allow unsafe built-in tool visibility')}>
            {t('Lets an agent here have one of the tools Orknux brings hidden from it. Off, and those rows are drawn but cannot be pressed. Turning it on is at your own risk: these tools are what the product is built on, and an agent missing one behaves in ways we cannot stand behind — it retypes a file it could have kept in a scratchpad, answers in prose because it cannot say it has finished, or invents today’s date. None of that reads as a missing tool to whoever is watching.')}
          </FieldHint>
        </div>

        {/* Between an agent's own number and the installation's. */}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-tool-rounds">
              {t('Tool Rounds')}
            </label>
            <FieldHint label={t('Tool Rounds')}>
              {t('How many rounds of tool calls an agent here gets before it is stopped, unless the agent has its own number. Left empty, the installation’s number is used. Between 2 and 10000.')}
            </FieldHint>
          </span>

          <div className={styles.shareRow}>
            <input
              id="workspace-tool-rounds"
              className={styles.input}
              type="number"
              min={2}
              max={10000}
              placeholder={workspace === null ? '' : String(workspace.chatMaxRoundsDefault)}
              value={rounds}
              onChange={(event) => { touch('rounds'); setRounds(event.target.value); }}
            />
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-max-subagents">
              {t('Subagents Per Conversation')}
            </label>
            <FieldHint label={t('Subagents Per Conversation')}>
              {t('How many other agents one agent here may ask in the course of one conversation. Each ask starts a conversation of its own, with its own model calls and tools, on the asking agent’s say-so - so this bounds what one question can fan out into. An agent that has spent them is told so and answers with what it has. Left empty, the workspace has decided nothing and the installation’s number is used. Zero takes the tool off the table here. Between 0 and 100.')}
            </FieldHint>
          </span>

          <div className={styles.shareRow}>
            <input
              id="workspace-max-subagents"
              className={styles.input}
              type="number"
              min={0}
              max={100}
              placeholder={workspace === null ? '' : String(workspace.agentMaxSubagentsDefault)}
              value={asks}
              onChange={(event) => { touch('asks'); setAsks(event.target.value); }}
            />
          </div>
        </div>

        {/*
          How many tools one message here may ask for at once. The repetition
          guard counts across rounds and cannot see a single message that asks
          for the same thing a hundred times, which is what a decode looks like
          when it comes apart. Issue #518.
        */}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-calls-at-once">
              {t('Tool Calls Per Message')}
            </label>
            <FieldHint label={t('Tool Calls Per Message')}>
              {t('How many tools one message from an agent here may ask for at once. A model reading a handful of files in one go is doing something ordinary; the same call repeated fifty times in one message is a decode that has come apart, and everything after the limit is refused with the rule quoted back so the model is told why rather than left with calls that never answered. Left empty, the installation’s number is used. Between 1 and 500.')}
            </FieldHint>
          </span>

          <div className={styles.shareRow}>
            <input
              id="workspace-calls-at-once"
              className={styles.input}
              type="number"
              min={1}
              max={500}
              placeholder={workspace === null ? '' : String(workspace.maxToolCallsAtOnceDefault)}
              value={callsAtOnce}
              onChange={(event) => { touch('callsAtOnce'); setCallsAtOnce(event.target.value); }}
            />
          </div>
        </div>

        <div className={styles.field} id="compaction">
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-compact-after">
              {t('Compact A Session Past')}
            </label>
            <FieldHint label={t('Compact A Session Past')}>
              {t('How long a session\u2019s log may grow before its older turns are read once, replaced by a summary of them, and the conversation carries on. Without this the oldest turns fall past what a turn can carry and the agent forgets the beginning of the conversation with nobody told. The turns are marked rather than deleted, so the transcript still shows every step. Left empty, the installation\u2019s number is used; zero never compacts. Between 1000 and 1000000.')}
            </FieldHint>
          </span>

          <div className={styles.shareRow}>
            <input
              id="workspace-compact-after"
              className={styles.input}
              type="number"
              min={0}
              max={1000000}
              placeholder={workspace === null ? '' : String(workspace.sessionCompactAfterTokensDefault)}
              value={sessionAfter}
              onChange={(event) => { touch('compaction'); setSessionAfter(event.target.value); }}
            />
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-compaction-keep">
              {t('Steps Kept When Compacting')}
            </label>
            <FieldHint label={t('Steps Kept When Compacting')}>
              {t('When a turn outgrows its model it is summarised and carried on rather than thrown away. This is how many of its most recent steps are kept word for word; the recent end is what the next round is about. Left empty, the installation\u2019s number is used. Between 2 and 100.')}
            </FieldHint>
          </span>

          <div className={styles.shareRow}>
            <input
              id="workspace-compaction-keep"
              className={styles.input}
              type="number"
              min={2}
              max={100}
              placeholder={workspace === null ? '' : String(workspace.sessionCompactionKeepTurnsDefault)}
              value={compactKeep}
              onChange={(event) => { touch('compaction'); setCompactKeep(event.target.value); }}
            />
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-compaction-summary">
              {t('Length Of That Summary')}
            </label>
            <FieldHint label={t('Length Of That Summary')}>
              {t('How long the summary standing in for everything else may be, in tokens. Long enough to carry what the turn had found out, short enough that compacting is worth doing. Left empty, the installation\u2019s number is used. Between 100 and 8000.')}
            </FieldHint>
          </span>

          <div className={styles.shareRow}>
            <input
              id="workspace-compaction-summary"
              className={styles.input}
              type="number"
              min={100}
              max={8000}
              placeholder={workspace === null ? '' : String(workspace.sessionCompactionSummaryTokensDefault)}
              value={compactSummary}
              onChange={(event) => { touch('compaction'); setCompactSummary(event.target.value); }}
            />
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-compaction-attempts">
              {t('Compaction Tries Per Turn')}
            </label>
            <FieldHint label={t('Compaction Tries Per Turn')}>
              {t('How many times one turn may be summarised before it fails instead. A turn still too large after two summaries is not long, it is looping. Left empty, the installation\u2019s number is used. Between 1 and 10.')}
            </FieldHint>
          </span>

          <div className={styles.shareRow}>
            <input
              id="workspace-compaction-attempts"
              className={styles.input}
              type="number"
              min={1}
              max={10}
              placeholder={workspace === null ? '' : String(workspace.sessionCompactionAttemptsDefault)}
              value={compactTries}
              onChange={(event) => { touch('compaction'); setCompactTries(event.target.value); }}
            />
          </div>
        </div>

        {/*
          What marks a command in a message that starts a run here. Orknux's
          own syntax rather than Slack's `/`, which Slack intercepts and refuses
          when unregistered; a word starting with this marker is a command, and
          the Slack trigger hands the commands on as a list an agent node can
          load skills from. Issue #381.
        */}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-command-marker">
              {t('Command Marker')}
            </label>
            <FieldHint label={t('Command Marker')}>
              {t('What marks a command in a message that starts a run here: with ! as the marker, "@orknux !review PR 12" carries the command review, and the Slack trigger hands every command in the message on as a list, which an agent node’s Skill IDs can read to load the skills of those ids. Orknux’s own syntax, because Slack intercepts a message starting with / and refuses one it does not know. One to three characters, none of them a letter or a digit, so that ordinary words are never commands.')}
            </FieldHint>
          </span>

          <div className={styles.shareRow}>
            <input
              id="workspace-command-marker"
              className={styles.input}
              type="text"
              maxLength={3}
              spellCheck={false}
              placeholder={workspace === null ? '' : workspace.commandMarkerDefault}
              value={marker}
              onChange={(event) => { touch('marker'); setMarker(event.target.value); }}
            />
          </div>
        </div>

        {/*
          How long a tool an agent called may hold its thread, where the tool
          has set no timeout of its own. Here, under Agents, because the wait
          is an agent's: a model is stopped mid-turn until the tool answers
          and, in a chat, a person is watching that happen.

          A function run anywhere else is bounded by its own setting, in its
          own section below - they were one number for a while, and twenty
          seconds is patience in a workflow and a failure in a conversation.
        */}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-tool-timeout">
              {t('Tool Timeout')}
            </label>
            <FieldHint label={t('Tool Timeout')}>
              {t('Seconds a tool an agent called may run, unless it sets its own; empty uses the installation’s bound.')}
            </FieldHint>
          </span>

          <div className={styles.shareRow}>
            <input
              id="workspace-tool-timeout"
              className={styles.input}
              type="number"
              min={1}
              max={600}
              placeholder={workspace === null ? '' : String(workspace.toolTimeoutSecondsDefault)}
              value={toolTimeout}
              onChange={(event) => { touch('toolTimeout'); setToolTimeout(event.target.value); }}
            />
          </div>
        </div>

      </section>

      {/*
        Functions, which is most of what this workspace runs and none of it
        has an agent in it: a workflow's step, a condition being decided, a
        webhook answering into a request somebody's server is holding open.

        Its own section rather than another field under Agents, because that
        heading was the whole of the confusion - the number bounded every
        function this workspace ran and sat under a heading saying it was
        about agents.
      */}
      <section className={styles.card}>
        <div className={styles.sectionTitle}>
          {/*
            No hint on the heading. The card holds one field and that field has
            its own, so a second one here said the same thing twice - and what
            it actually said, that a function's own timeout wins, is a fact
            about the box rather than about the card it sits on.
          */}
          <h2 id="functions" className={styles.sectionHeading}>{t('Functions')}</h2>
          <div className={styles.rule} />
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-function-timeout">
              {t('Function Timeout')}
            </label>
            <FieldHint label={t('Function Timeout')}>
              {t('Seconds a workflow step, condition or webhook function may run, unless it sets its own; empty uses the installation’s bound.')}
            </FieldHint>
          </span>

          <div className={styles.shareRow}>
            <input
              id="workspace-function-timeout"
              className={styles.input}
              type="number"
              min={1}
              max={600}
              placeholder={workspace === null ? '' : String(workspace.functionTimeoutSecondsDefault)}
              value={functionTimeout}
              onChange={(event) => { touch('functionTimeout'); setFunctionTimeout(event.target.value); }}
            />
          </div>
        </div>
      </section>

      {/*
        What diagrams' code and Jira shapes read through: the GitHub plugin,
        with its token, and the Jira plugin, through the Jira connection chosen
        here or the one the plugin is pointed at. Each says whether it can.
      */}
      <section className={styles.card}>
        <div className={styles.sectionTitle}>
          <h2 id="diagram-sources" className={styles.sectionHeading}>{t('Code and Jira in diagrams')}</h2>
          <div className={styles.rule} />
        </div>
        {(() => {
          const github = sourcePlugins?.find((one) => one.plugin.key === 'github');
          const jira = sourcePlugins?.find((one) => one.plugin.key === 'jira');
          const stateOf = (one: WorkspacePlugin | undefined, name: string) =>
            one === undefined
              ? tf('The {name} plugin is not loaded. An administrator loads it under Admin → Plugins.', { name })
              : !one.plugin.enabled
                ? tf('The {name} plugin is switched off under Admin → Plugins.', { name })
                : one.missing.length > 0
                  ? tf('The {name} plugin still needs {what} on this workspace’s Plugins page.', { name, what: one.missing.join(', ') })
                  : null;
          const githubState = stateOf(github, 'GitHub');
          const jiraReady = jira !== undefined && jira.plugin.enabled;
          return (
            <>
              <div className={styles.field}>
                <span className={styles.label}>{t('GitHub Files')}</span>
                <p className={styles.fieldNote} data-testid="diagram-code-state">
                  {sourcePlugins === null ? t('Loading…') : (githubState ?? t('Code shapes read their files through the GitHub plugin, with its token.'))}
                </p>
              </div>
              <div className={styles.field}>
                <span className={styles.labelWithHint}>
                  <label className={styles.label} htmlFor="diagram-jira-connection">
                    {t('Jira Connection')}
                  </label>
                  <FieldHint label={t('Jira Connection')}>
                    {t('Which Jira a diagram’s Jira shapes read issues from, through the Jira plugin. The plugin’s own is the connection it is pointed at on this workspace’s Plugins page.')}
                  </FieldHint>
                </span>
                <div className={styles.inputWrapper}>
                  <Select
                    id="diagram-jira-connection"
                    className={`${styles.input} ${styles.select}`}
                    value={jiraConnection}
                    disabled={workspace === null || jiraConnections === null}
                    onChange={(picked) => {
                      touch('diagramSources');
                      setJiraConnection(picked);
                    }}
                    chevron={false}
                    data-testid="diagram-jira-connection"
                  >
                    <option value="">{t('The Jira plugin’s own')}</option>
                    {(jiraConnections ?? []).map((one) => (
                      <option key={one.id} value={one.id}>
                        {one.name}
                      </option>
                    ))}
                  </Select>
                  <img src={chevronDown12Icon} alt="" width={12} height={12} />
                </div>
                {sourcePlugins !== null && jira === undefined && <p className={styles.fieldNote}>{t('The Jira plugin is not loaded. An administrator loads it under Admin → Plugins.')}</p>}
                {sourcePlugins !== null && jira !== undefined && !jira.plugin.enabled && <p className={styles.fieldNote}>{t('The Jira plugin is switched off under Admin → Plugins.')}</p>}
                {jiraConnections !== null && jiraConnections.length === 0 && jiraReady && (
                  <p className={styles.fieldNote}>{t('This workspace has no Jira connection yet. Add one under Integrations.')}</p>
                )}
              </div>
            </>
          );
        })()}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="diagram-fetch-minutes">
              {t('Copies Kept (Minutes)')}
            </label>
            <FieldHint label={t('Copies Kept (Minutes)')}>
              {t('Minutes a code or Jira shape shows its copy before it is read again. A diagram opens on the copy at once and reads again only the shapes in view that are older; Refresh in the side panel reads one now. 0 reads every time it is shown; empty keeps sixty minutes.')}
            </FieldHint>
          </span>
          <div className={styles.shareRow}>
            <input
              id="diagram-fetch-minutes"
              className={styles.input}
              type="number"
              min={0}
              max={10080}
              placeholder="60"
              value={fetchMinutes}
              onChange={(event) => { touch('diagramSources'); setFetchMinutes(event.target.value); }}
              data-testid="diagram-fetch-minutes"
            />
          </div>
        </div>
      </section>

      {/*
        A chat's own settings, drawn only where the installation has a chat.

        All three are about a screen and nothing else: what names a chat from
        what was said, what the microphone in a chat speaks to, what reads an
        answer aloud under one. With chat switched off they configure something
        nobody in this installation can open - which is issue #201, reported
        from this page. Dropped rather than disabled, for the reason the shell
        drops the Chat link: a control that leads to "this is turned off" is a
        worse answer than no control, and the admin screen is where the switch
        actually is.
      */}
      {/* What the workspace searches the web with - Research and the search tools read it. Saved by Save Changes with the rest. */}
      <SearchSettings search={search} workspaceId={workspaceId} />

      {/* The Reddit app the workspace's Reddit feeds read with, beside the search it is like. Saved by Save Changes. */}
      <RedditSettings reddit={reddit} workspaceId={workspaceId} />

      {/* What a research here does, where the workspace says otherwise than the installation. Saved by Save Changes. */}
      <section className={styles.card} data-research-settings>
        <div className={styles.sectionTitle}>
          <h2 id="research" className={styles.sectionHeading}>{t('Research')}</h2>
          <div className={styles.rule} />
        </div>
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-review-rounds">
              {t('Review rounds')}
            </label>
            <FieldHint label={t('Review rounds')}>
              {t('How many times a reviewed research here is read by its reviewer and revised by its writer before it is saved. Left empty, the installation’s number is used.')}
            </FieldHint>
          </span>
          <div className={styles.shareRow}>
            <input
              id="workspace-review-rounds"
              className={styles.input}
              type="number"
              min={1}
              placeholder={workspace === null ? '' : String(workspace.researchReviewRoundsDefault)}
              value={reviewRounds}
              onChange={(event) => { touch('reviewRounds'); setReviewRounds(event.target.value); }}
              data-review-rounds
            />
          </div>
        </div>
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="workspace-follow-ups">
              {t('Follow-up questions')}
            </label>
            <FieldHint label={t('Follow-up questions')}>
              {t('How many questions a finished research here suggests asking next, each a research of its own; 0 suggests none. Left empty, the installation’s number is used.')}
            </FieldHint>
          </span>
          <div className={styles.shareRow}>
            <input
              id="workspace-follow-ups"
              className={styles.input}
              type="number"
              min={0}
              placeholder={workspace === null ? '' : String(workspace.researchFollowUpsDefault)}
              value={followUpCount}
              onChange={(event) => { touch('followUpCount'); setFollowUpCount(event.target.value); }}
              data-follow-ups-setting
            />
          </div>
        </div>
      </section>

      {hasChat && (
      <section className={styles.card}>
        <div className={styles.sectionTitle}>
          <h2 id="chat" className={styles.sectionHeading}>{t('Chat')}</h2>
          <div className={styles.rule} />
        </div>

        {/*
          Sentence completion, issue #649. A chat model only: it is asked to
          continue text. None is the composer exactly as it always was.
        */}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="completion-model">{t('Completion Model')}</label>
            <FieldHint label={t('Completion Model')}>
              {t('Suggests how a sentence goes on while somebody types in a chat, shown after the caret for Tab to take. It is asked on every pause in the typing, so a small, fast model is the right choice.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <ModelPicker
              id="completion-model"
              className={`${styles.input} ${styles.select}`}
              value={completion}
              models={models.filter((model) => model.kind === 'CHAT')}
              onChange={(next) => { touch('completion'); setCompletion(next); }}
              none={t('None — nothing is suggested')}
              inherited={t('Default — the model set for the whole installation')}
              disabled={workspace === null}
            />
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="companion-model">{t('Companion Model')}</label>
            <FieldHint label={t('Companion Model')}>
              {t('Used for the workspace’s own small jobs rather than for the conversation — naming a chat from what was said. A cheap model is the right choice here.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            {/* A small job is still a chat job: it asks a model for a title. */}
            <ModelPicker
              id="companion-model"
              className={`${styles.input} ${styles.select}`}
              value={companion}
              models={answering}
              onChange={(next) => { touch('companion'); setCompanion(next); }}
              none={t('None — each chat’s own model names it')}
              disabled={workspace === null}
            />
          </div>

          {/*
            A display choice, not a capability, so it is a plain checkbox rather
            than a model or a limit. Per workspace on purpose: a chat two people
            open should read the same for both. Issue #323.
          */}
          <div className={styles.checkRowWithHint}>
            <label className={styles.checkRow}>
              <input
                type="checkbox"
                checked={chatTimestamps}
                onChange={(event) => { touch('chatTimestamps'); setChatTimestamps(event.target.checked); }}
              />
              <span>{t('Show when each message was sent')}</span>
            </label>
            <FieldHint label={t('Show when each message was sent')}>
              {t('The date and time beside each message in this workspace’s chats. The time was always recorded; this decides whether it is drawn. On by default.')}
            </FieldHint>
          </div>

          <div className={styles.checkRowWithHint}>
            <label className={styles.checkRow}>
              <input
                id="widget-timer-sound"
                type="checkbox"
                checked={timerSound}
                onChange={(event) => { touch('timerSound'); setTimerSound(event.target.checked); }}
              />
              <span>{t('Chat timers sound when they end')}</span>
            </label>
            <FieldHint label={t('Chat timers sound when they end')}>
              {t('A short chime when a timer an agent put above the message box reaches nought, in the chat that is open. An agent overrides this for one timer only when you tell it to. On by default.')}
            </FieldHint>
          </div>

          <div className={styles.checkRowWithHint}>
            <label className={styles.checkRow}>
              <input
                id="session-cost-shown"
                type="checkbox"
                checked={sessionCost}
                onChange={(event) => { touch('sessionCost'); setSessionCost(event.target.checked); }}
              />
              <span>{t('Session pages show what a session has cost')}</span>
            </label>
            <FieldHint label={t('Session pages show what a session has cost')}>
              {t('The tokens every model call in a session was charged, and their price where the model has one, under the session\'s name. On by default.')}
            </FieldHint>
          </div>

        </div>

        {/*
          What the microphone in a chat speaks to. Only transcription models are
          offered: a chat model handed audio answers something, and what it
          answers is not a transcript.
        */}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="transcription-model">
              {t('Speech-to-text Model')}
            </label>
            <FieldHint label={t('Speech-to-text Model')}>
              {t('Chosen once for the workspace: it is about what this installation runs, not about any one conversation.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <ModelPicker
              id="transcription-model"
              className={`${styles.input} ${styles.select}`}
              value={transcription}
              models={models.filter((model) => model.kind === 'TRANSCRIPTION')}
              onChange={(next) => { touch('transcription'); setTranscription(next); }}
              none={t('None — the microphone is not offered')}
              disabled={workspace === null}
            />
          </div>
          {/*
            The list being empty is not a footnote about the field, it is what
            the field has instead of contents - so it stays where the missing
            options would have been rather than going behind the (?).
          */}
          {modelCatalogue.failure === null ? (
            !modelCatalogue.loading &&
            !models.some((model) => model.kind === 'TRANSCRIPTION') && (
              <p className={styles.fieldNote}>
                {t('No transcription model has been added yet. Add one under Models, pointing at your Whisper instance.')}
              </p>
            )
          ) : (
            <CatalogueNote catalogue={modelCatalogue} className={styles.fieldNote} />
          )}
        </div>

        {/*
          What reads an answer aloud. The mirror of the field above, and only
          speech models are offered for the same reason: a chat model handed an
          answer would talk about it rather than read it.
        */}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="speech-model">
              {t('Text-to-speech Model')}
            </label>
            <FieldHint label={t('Text-to-speech Model')}>
              {t('A speaker appears under every answer in a chat, which reads it in this model’s voice.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <ModelPicker
              id="speech-model"
              className={`${styles.input} ${styles.select}`}
              value={speech}
              models={models.filter((model) => model.kind === 'SPEECH')}
              onChange={(next) => { touch('speech'); setSpeech(next); }}
              none={t('None — answers are not read aloud')}
              disabled={workspace === null}
            />
          </div>
          {modelCatalogue.failure === null ? (
            !modelCatalogue.loading &&
            !models.some((model) => model.kind === 'SPEECH') && (
              <p className={styles.fieldNote}>
                {t('No speech model has been added yet. Add one under Models, pointing at whatever reads text aloud.')}
              </p>
            )
          ) : (
            <CatalogueNote catalogue={modelCatalogue} className={styles.fieldNote} />
          )}
        </div>

        {/*
          What draws a picture in a chat or a task. The third of the trio, and
          only image models are offered for the reason the other two give: a chat
          model handed a description writes about the picture rather than drawing
          one, and there is no endpoint on it that would.

          It used to arm a button beside the chat composer. #294 replaced that
          with a tool an agent calls, so what this now decides is whether an
          agent is offered the tool at all - where there is nothing to draw with,
          no model is told it could have drawn.
        */}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="image-model">
              {t('Text-to-image Model')}
            </label>
            <FieldHint label={t('Text-to-image Model')}>
              {t('An agent answering a chat, and one working a task, can draw a picture when asked for one. The picture is kept as an attachment, so it is still there when the chat is opened again. Choosing nothing here means no agent is offered the tool at all. OpenAI, Azure OpenAI and any server speaking their image API can draw; Anthropic and Ollama have no image endpoint and are refused with a sentence rather than called.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <ModelPicker
              id="image-model"
              className={`${styles.input} ${styles.select}`}
              value={image}
              models={models.filter((model) => model.kind === 'IMAGE')}
              onChange={(next) => { touch('image'); setImage(next); }}
              none={t('None — no agent is offered the drawing tool')}
              disabled={workspace === null}
            />
          </div>
          {modelCatalogue.failure === null ? (
            !modelCatalogue.loading &&
            !models.some((model) => model.kind === 'IMAGE') && (
              <p className={styles.fieldNote}>
                {t('No image model has been added yet. Add one under Models, pointing at whatever draws.')}
              </p>
            )
          ) : (
            <CatalogueNote catalogue={modelCatalogue} className={styles.fieldNote} />
          )}
        </div>

      </section>
      )}

      {/*
        How voice mode decides somebody has finished talking - issue #256.

        Beside the chat's own card and drawn under the same condition, because
        voice mode is a chat screen and nothing else: with chat switched off
        these three configure a panel nobody in this installation can open. A
        card of its own rather than three more fields on the one above, for the
        reason Quick Chat is one - that card chooses models, and this is a
        judgement about how people talk. Read as one list they would look like
        three more things to point at a model.

        It is here at all because getting one of these wrong ends somebody's
        sentence for them, which was reported three times over two numbers, and
        neither is a fact about audio that one answer settles: it is a room, a
        microphone and a person, and those differ.

        Empty is not zero. Every box is empty until somebody decides otherwise,
        which leaves voice mode on its own value - and the empty box says what
        that value is rather than this page pretending to hold it.
      */}
      {hasChat && (
      <section className={styles.card}>
        <div className={styles.sectionTitle}>
          <span className={styles.labelWithHint}>
            <h2 id="voice" className={styles.sectionHeading}>{t('Voice')}</h2>
            {/*
              Against the card rather than a field: what an empty box means is
              true of all three and a footnote to none of them.
            */}
            <FieldHint label={t('Voice')}>
              {t('How the hands-free voice panel decides you have finished talking, so it can answer without you pressing anything between turns. Leave a box empty and voice mode uses its own value, which is what every workspace does until somebody changes one — the empty box says what that value is. None of this touches the microphone beside Send, which records until you press it again.')}
            </FieldHint>
          </span>
          <div className={styles.rule} />
        </div>

        <div className={styles.checkRowWithHint}>
          <label className={styles.checkRow}>
            <input
              id="voice-button-hidden"
              type="checkbox"
              checked={voiceHidden}
              onChange={(event) => { touch('voiceHidden'); setVoiceHidden(event.target.checked); }}
            />
            <span>{t('Hide the voice mode button')}</span>
          </label>
          <FieldHint label={t('Hide the voice mode button')}>
            {t('Takes voice mode off this workspace’s chat bar. Off by default: the button is shown, and greyed out with the reason where a model is missing.')}
          </FieldHint>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="voice-pause">
              {t('Pause Before It Answers')}
            </label>
            <FieldHint label={t('Pause Before It Answers')}>
              {t('How long you can go quiet, once it has heard you speak, before it takes that as your turn ending and sends what you said. Raise it if it answers while you are still talking: people stop to think in the middle of a sentence, and every one of those stops is this clock running. Lower it if it sits there after you have finished. Nothing is sent while a room is merely quiet — this only starts once somebody has spoken.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <input
              id="voice-pause"
              className={styles.input}
              type="number"
              inputMode="decimal"
              step={0.1}
              value={pause}
              placeholder={`Default — ${inBox(VOICE_TURN_TAKING_DEFAULTS.pauseEndsTurnMs, A_SECOND)}`}
              disabled={workspace === null}
              onChange={(event) => {
                touch('voice');
                setPause(event.target.value);
              }}
            />
            <span className={styles.unit}>{t('seconds')}</span>
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="voice-over-room">
              {t('Voice Above The Room')}
            </label>
            <FieldHint label={t('Voice Above The Room')}>
              {t('How far above the room’s own noise a sound has to stand to count as a voice rather than as the room — 300 is three times the room. Turn this down if it stops while you are still talking, and if you speak quietly or sit away from the microphone. Turn it up in a room with something going on in it, where a fan or a conversation behind you is heard as you and the turn never ends at all. The room is measured as it is actually heard, which is why this travels between microphones in a way a fixed loudness does not.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <input
              id="voice-over-room"
              className={styles.input}
              type="number"
              inputMode="numeric"
              step={10}
              value={overRoom}
              placeholder={`Default — ${inBox(VOICE_TURN_TAKING_DEFAULTS.speechOverRoomPercent, AS_IS)}`}
              disabled={workspace === null}
              onChange={(event) => {
                touch('voice');
                setOverRoom(event.target.value);
              }}
            />
            <span className={styles.unit}>%</span>
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="voice-unattended">
              {t('Unattended Microphone')}
            </label>
            <FieldHint label={t('Unattended Microphone')}>
              {t('How long an open microphone stays open when nothing else has ended the turn. A fuse rather than a limit on how much you may say: the pause above is what ends a turn, and this fires only where no pause ever came — a microphone left open in an empty room, or a room noisy enough to be heard as somebody talking. Every value here that looked like a reasonable limit on a turn turned out to cut somebody off in the middle of a thought, so it sits well past anything anybody says in one breath.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <input
              id="voice-unattended"
              className={styles.input}
              type="number"
              inputMode="numeric"
              step={1}
              value={unattended}
              placeholder={`Default — ${inBox(VOICE_TURN_TAKING_DEFAULTS.unattendedMicrophoneMs, A_MINUTE)}`}
              disabled={workspace === null}
              onChange={(event) => {
                touch('voice');
                setUnattended(event.target.value);
              }}
            />
            <span className={styles.unit}>{t('minutes')}</span>
          </div>
        </div>

        {/*
          Talking over the answer. Issue #342.

          On this card because it is part of the same decision the three above
          are: when a turn changes hands. The microphone is already open while
          an answer is read aloud - what this sets is whether the answer also
          stops, and how sure of it the panel has to be first.
        */}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="voice-barge-in">
              {t('Talking Over The Answer')}
            </label>
            <FieldHint label={t('Talking Over The Answer')}>
              {t('How long you keep talking over an answer before it stops and listens. What is said over an answer is heard either way — the microphone stays open — and this is whether the answer also stops. A length rather than a loudness, because what has to be kept out is a short noise: a cough, a door, or this application’s own voice getting past the echo cancellation. Somebody interrupting keeps talking; none of those do. Set it to 0 where the room or the microphone makes the answer stop on nothing.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <input
              id="voice-barge-in"
              className={styles.input}
              type="number"
              inputMode="numeric"
              step={0.1}
              value={bargeIn}
              placeholder={`Default — ${inBox(VOICE_TURN_TAKING_DEFAULTS.bargeInMs, A_SECOND)}`}
              disabled={workspace === null}
              onChange={(event) => {
                touch('voice');
                setBargeIn(event.target.value);
              }}
            />
            <span className={styles.unit}>{t('seconds')}</span>
          </div>
        </div>

        {/*
          The same interruption while the model is still thinking: off unless the
          workspace turns it on, after the same hold as above.
        */}
        <div className={styles.checkRowWithHint}>
          <label className={styles.checkRow}>
            <input
              id="voice-barge-in-thinking"
              type="checkbox"
              checked={bargeThinking}
              disabled={workspace === null}
              onChange={(event) => {
                touch('voice');
                setBargeThinking(event.target.checked);
              }}
            />
            <span>{t('Talking while it thinks stops it too')}</span>
          </label>
          <FieldHint label={t('Talking while it thinks stops it too')}>
            {t('Talking for as long as the setting above asks, while the model is still working out its answer, stops it and listens - what you said becomes the next turn. Off, it is left to finish and what you said waits for the turn after. Off by default.')}
          </FieldHint>
        </div>

        {/*
          Where an answer is cut for the speech model.

          On this card and not the one above it, although what it configures is
          the speech model: that card points things at models, and this is a
          judgement about listening. It is the last field here because it is
          about the half of a turn the model is talking, and the three above are
          about the half somebody else is.

          Three named things and no fourth. The default is `Sentence` and
          `Sentence` is on the list, so there is nothing for a "Default" option
          to mean that one of the three does not already say - and a control
          offering both would have to explain which of the two it saved.
        */}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="voice-chunking">{t('Speech chunking')}</label>
            <FieldHint label={t('Speech chunking')}>
              <p>{t('Where an answer is cut for the speech provider.')}</p>
              <ul>
                <li>
                  <strong>{t('Sentence')}</strong> starts talking soonest.
                </li>
                <li>
                  <strong>{t('Paragraph')}</strong> sends fewer, longer requests and reads more smoothly.
                </li>
                <li>
                  <strong>{t('None')}</strong> waits for the whole answer and sends it once.
                </li>
              </ul>
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <Select
              id="voice-chunking"
              className={`${styles.input} ${styles.select}`}
              value={chunking}
              disabled={workspace === null}
              onChange={(picked) => {
                touch('chunking');
                setChunking(picked as SpeechChunking);
              }}
              chevron={false}
            >
              <option value="NONE">{t('None')}</option>
              <option value="SENTENCE">{t('Sentence')}</option>
              <option value="PARAGRAPH">{t('Paragraph')}</option>
            </Select>
            <img src={chevronDown12Icon} alt="" width={12} height={12} />
          </div>
        </div>

        {/*
          The server's own sentence, which names what is allowed rather than
          reporting that something was refused. Nothing on this page decides
          what may be saved, so this is the only place a bound is ever stated.
        */}
      </section>
      )}

      {/*
        Compaction - issue #286.

        Its own card and not a field on the models one above, because what it
        decides is not which model does a job: it is whether a conversation that
        has grown too long is summarised or left to fail on its next turn. The
        model here is the third field rather than the first for the same reason -
        which model writes the summary is a detail of a decision already taken.

        Empty is off, and off is where every workspace is until somebody types a
        number. That is deliberate: compaction throws messages away, which is
        what compacting means, and nothing should start doing that on a
        conversation whose owner never asked.
      */}
      {hasChat && (
      <section className={styles.card}>
        <div className={styles.sectionTitle}>
          <span className={styles.labelWithHint}>
            <h2 id="chat-compaction" className={styles.sectionHeading}>{t('Chat Compaction')}</h2>
            <FieldHint label={t('Chat Compaction')}>
              {t('A conversation that grows past its model’s window stops working, and the failure names a limit rather than what to do about it. Above the threshold here, everything but the last few turns is replaced by one summary of itself and the chat carries on. Those messages are gone — a copy kept beside them would be the same conversation with something added, which is the opposite of compacting. Leave the threshold empty and nothing here happens, which is where every workspace starts.')}
            </FieldHint>
          </span>
          <div className={styles.rule} />
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="compact-after">
              {t('Compact After')}
            </label>
            <FieldHint label={t('Compact After')}>
              {t('How much of a conversation may pile up before its older turns are summarised. Counted in tokens and estimated rather than counted exactly, at four characters to a token: the real number is the model’s own tokeniser’s, and this errs high on purpose — compacting a little early costs one summary, compacting a little late costs the turn somebody was in the middle of. Set it well under the window of the model the chat is held with.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <input
              id="compact-after"
              className={styles.input}
              type="number"
              inputMode="numeric"
              step={1000}
              value={compactAfter}
              placeholder={t('Empty — chats are never compacted')}
              disabled={workspace === null}
              onChange={(event) => {
                touch('compaction');
                setCompactAfter(event.target.value);
              }}
            />
            <span className={styles.unit}>{t('tokens')}</span>
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="compaction-summary">
              {t('Summary Length')}
            </label>
            <FieldHint label={t('Summary Length')}>
              {t('How long the summary may be. A model asked to summarise forty turns with no bound will happily write ten, which is a compaction that compacts nothing — so this has to be smaller than the threshold above, and the server refuses it otherwise.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <input
              id="compaction-summary"
              className={styles.input}
              type="number"
              inputMode="numeric"
              step={100}
              value={summaryTokens}
              placeholder={t('Default — 500')}
              disabled={workspace === null}
              onChange={(event) => {
                touch('compaction');
                setSummaryTokens(event.target.value);
              }}
            />
            <span className={styles.unit}>{t('tokens')}</span>
          </div>
        </div>

        {/*
          Only chat models, for the reason the pickers above give: a model with
          no endpoint that takes a conversation cannot be found out to be the
          wrong one until a compaction has already thrown the older half away.
        */}
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="compaction-model">
              {t('Summarised By')}
            </label>
            <FieldHint label={t('Summarised By')}>
              {t('Which model writes the summary. Its own setting because summarising is not the conversation: it is a cheaper job than answering and happens once in a while, so a workspace talking to an expensive model has every reason to summarise with a small one. Left as the chat’s own model, whichever model the chat is held with writes it.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <ModelPicker
              id="compaction-model"
              className={`${styles.input} ${styles.select}`}
              value={summariser}
              models={answering}
              onChange={(next) => { touch('compaction'); setSummariser(next); }}
              none={t('The chat’s own model')}
              disabled={workspace === null}
            />
          </div>
        </div>

      </section>
      )}

      {/*
        The AI button, which is a card of its own rather than the last field of
        the one above.

        It shares a word with chat and is not the same feature: the switch on
        the admin screen governs the chat screen - `ChatAPI` and
        `ChatStreamAPI`, "off takes the tab away and refuses new messages" - and
        the panel that opens over a page answers through its own endpoint and
        goes on working. What turns *it* off is the None this field already
        offers, which is why it is still here on an installation with no chat.
        Folded in above, it would have gone with the card and left nobody a way
        to switch off something that still answers.
      */}
      <section className={styles.card}>
        <div className={styles.sectionTitle}>
          <h2 id="quick-chat" className={styles.sectionHeading}>{t('Quick Chat')}</h2>
          <div className={styles.rule} />
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="quick-chat-model">
              {t('Quick Chat Model')}
            </label>
            <FieldHint label={t('Quick Chat Model')}>
              {t('Answers questions about the page somebody is on, and can look up this workspace’s workflows and runs to do it.')}
            </FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <ModelPicker
              id="quick-chat-model"
              className={`${styles.input} ${styles.select}`}
              value={quickChat}
              models={models.filter((model) => model.kind === 'CHAT')}
              onChange={(next) => { touch('quickChat'); setQuickChat(next); }}
              none={t('None — the AI button is not offered')}
              inherited={t('Any — the first chat model switched on here')}
              disabled={workspace === null}
            />
          </div>

          {/*
            Only where there is a panel to govern. The switch on its own, above
            a model nobody has chosen, is a setting for something that does not
            happen.
          */}
          {quickChat !== '' && (
            <div className={styles.checkRowWithHint}>
              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={quickChatWrites}
                  onChange={(event) => { touch('quickChatWrites'); setQuickChatWrites(event.target.checked); }}
                />
                <span>{t('Let it make changes')}</span>
              </label>
              {/*
                Beside the box rather than inside the label: the (?) is a button,
                and a button inside a <label> would tick the box on the way to
                opening the note.

                The consequence of granting this is exactly what the rules put
                behind the (?) - the field above it has one, and a screen where
                one explanation hides and the next sits in the open is worse
                than either convention on its own.
              */}
              <FieldHint label={t('Let it make changes')}>
                {t('Off, it can only look things up. On, it can act on this workspace when asked: start a run, repeat one, and turn a workflow or an agent on or off. Those are real — a run that messaged somebody messages them again — and the panel opens over whatever somebody happens to be reading. It cannot delete anything either way.')}
              </FieldHint>
            </div>
          )}

        </div>
      </section>
      </>
      )}

      </div>
      {/* Save floats at the foot of the window, in view wherever the reader has scrolled to - and above the AI button. */}
      <SaveBar>
        {saveError !== null ? (
          <p className={styles.error} role="alert">{saveError}</p>
        ) : (
          <p className={savedAll ? `${styles.pageActionsNote} ${styles.pageActionsSaved}` : styles.pageActionsNote}>
            {savedAll ? t('Saved.') : dirty ? t('Not saved yet.') : ''}
          </p>
        )}
        <DiscardButton onDiscard={discard} disabled={workspace === null || saving || !dirty} />
        <button
          type="button"
          className={styles.save}
          onClick={() => void saveAll()}
          disabled={workspace === null || saving || !dirty || refusal !== null}
        >
          {saving ? t('Saving…') : t('Save Changes')}
        </button>
      </SaveBar>
      </div>
    </AppShell>
  );
}
