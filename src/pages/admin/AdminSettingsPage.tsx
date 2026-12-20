import { useCallback, useEffect, useRef, useState } from 'react';

import { publishingEnabled, setPublishingEnabled } from '../../api/templates';
import { fetchInstallationChatModels } from '../../api/models';
import type { Model } from '../../api/models';
import { ModelPicker } from '../../components/ModelPicker';

import {
  fetchInstallationSettings,
  setAgentSleepSeconds,
  setAgentSleepTimes,
  setAgentMaxSubagents,
  setAgentMaxSubagentsAtOnce,
  setRateLimitBackoffSeconds,
  setNoteMaxCharacters,
  setNoteMaxCount,
  setReviewsPerSession,
  setSessionStoreMaxKeys,
  setSessionValueMaxMb,
  setEmptyAnswerRetries,
  setUnusableReplyRetries,
  setModelAnswerLimitMinutes,
  setWritingProgressMillis,
  setWidgetsPerChat,
  setWidgetTimerMaxSeconds,
  setWritingForgottenSeconds,
  setReadingShownAfterSeconds,
  setWorkflowStepsAtOnce,
  setWorkflowAutosaveMillis,
  setWorkflowCallCheckSeconds,
  setWorkflowStepHeartbeatSeconds,
  setWorkflowStepTimeoutSeconds,
  setWorkflowRestartAttempts,
  setClusterLeaseSeconds,
  setMaxRepeatedToolCalls,
  setMaxToolCallsAtOnce,
  setLongestStoredValue,
  setDrawingScale,
  setImageMaxPrompt,
  setImageDrawsAtOnce,
  setImageHarmonizeStrength,
  setImageHarmonizeSize,
  setSessionCompactAfterTokens,
  setSessionCompactionKeepTurns,
  setSessionCompactionSummaryTokens,
  setSessionCompactionAttempts,
  setRepeatedToolCallsWindowSeconds,
  setRepeatedToolCallWarnings,
  setScratchpadBudgetBytes,
  setToolsNamedInSearch,
  setScratchpadFileBudgetBytes,
  setScratchpadKeepDays,
  setToolSummariesFullUpTo,
  setToolSummaryTrimPercent,
  setCommandMarker,
  setAttachmentsEnabled,
  setDiagramPicturesInternal,
  setSlackListening,
  setSessionsRemovable,
  setConcealedCallsHiddenInChats,
  setSessionFlaggingEnabled,
  setSessionFlagToolsAdjustable,
  setExecutionRetentionDays,
  setMetricsAnonymous,
  setChatMaxRounds,
  setChatRetitleEvery,
  setChatTitleSeconds,
  setChatCompletionContextTurns,
  setChatCompletionMaxTokens,
  setChatCompletionTimeoutMillis,
  setChatCompletionPauseMillis,
  setChatCompletionModel,
  setChatReplySuggestions,
  setChatReplySuggestionsMaxTokens,
  setChatReplySuggestionsTimeoutMillis,
  setChatVideoMaxMb,
  setAttachmentMaxFileSizeMb,
  setObjectMaxDepth,
  setPluginMaxSourceKb,
  setPluginTimeoutSeconds,
  setReleaseBootAttempts,
  setReleaseDownloadAttempts,
  setReleaseDownloadBackoffMaxSeconds,
  setReleaseDownloadBackoffSeconds,
  setReleaseDownloadSeconds,
  setReleaseFollowSeconds,
  setReleaseMaxMb,
  setReleaseRestartDelaySeconds,
  setReleasesKept,
  setRevisionRetentionDays,
  setTaskSweepMinutes,
  setWorkspaceCopyLockWaitSeconds,
  setLocalBoxEnabled,
  setBoxRecipeWorkspaceOverride,
  setPersonalMcpAnyServer,
  setLocalBoxLocation,
  setLocalBoxRuntime,
  setLocalBoxMaxSessions,
  setLocalBoxDefaultTtlSeconds,
  setLocalBoxMaxTtlSeconds,
  setLocalBoxIdleTimeoutSeconds,
  setBoxCommandWaitSeconds,
  setBoxCommandTimeoutSeconds,
  setBoxOutputBytes,
  setLocalBoxOutputKeptBytes,
  setBoxOutputShownBytes,
  setBoxRequestTimeoutSeconds,
  setBoxEditUndoSteps,
  setBoxSessionIdleSeconds,
  setBoxMaxPorts,
  setBoxPortCheckSeconds,
  setBoxPortCheckWaitMillis,
} from '../../api/installation';
import type { InstallationSettings } from '../../api/installation';
import type { SessionUser } from '../../api/session';
import toggleOffIcon from '../../assets/toggle-off.svg';
import toggleOnIcon from '../../assets/toggle-on.svg';
import { AdminSidebar } from '../../components/AdminSidebar';
import { SectionMenu } from '../../components/SectionMenu';
import menuStyles from '../../components/SectionMenu.module.css';
import { AppShell } from '../../components/AppShell';
import { DiscardButton, SaveBar } from '../../components/SaveBar';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { useSettingInView } from '../../components/settingLinks';
import { forgetInstallation } from '../../session/installation';
import { shellUser } from '../../session/user';
import styles from './AdminSettingsPage.module.css';
import { HttpToolsSection } from './HttpToolsSection';
import { FeedPolicySection } from './FeedPolicySection';
import { ModulesSection } from './ModulesSection';
import { ApprovedMcpServers } from './ApprovedMcpServers';
import { BulkheadsSection } from './BulkheadsSection';
import { WatchersSection } from './WatchersSection';
import { SchedulesSection } from './SchedulesSection';
import { AddressSection } from './AddressSection';
import { MailSection } from './MailSection';
import { DesktopNetworkSection } from './DesktopNetworkSection';
import { LogLevelsSection } from './LogLevelsSection';
import { TunablesSection } from './TunablesSection';
import { GrammarSection } from './GrammarSection';
import type { PendingWrite } from './LogLevelsSection';
import { ReportSwitch, ReportSwitches } from './ReportSwitches';
import { fetchCommandRunsEnabled, setCommandRuns } from '../../api/commands';
import { t, tf } from '../../i18n';
import { Select } from '../../components/Select';

export interface AdminSettingsPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/**
 * What this installation allows, for the whole organisation.
 *
 * Two kinds of setting live side by side here, and the difference is worth
 * seeing: a switch is something an administrator decides, and a value in grey is
 * something the operator decided in the configuration file. Where the file has
 * said no, the switch is not offered — it would be a control that cannot do what
 * it says.
 */
function AdminSettingsView({ session, onSignOut, onDiscard }: AdminSettingsPageProps & { onDiscard: () => void }) {
  useSettingInView();
  const [templatePublishing, setTemplatePublishing] = useState<boolean | null>(null);
  useEffect(() => {
    // Older servers have no public publishing action or switch.
    void publishingEnabled().then(setTemplatePublishing).catch(() => setTemplatePublishing(null));
  }, []);

  const [settings, setSettings] = useState<InstallationSettings | null>(null);
  /** What the default completion model may be; empty until read, and for good if it cannot be. */
  const [chatModels, setChatModels] = useState<Model[]>([]);
  useEffect(() => {
    fetchInstallationChatModels().then(setChatModels).catch(() => setChatModels([]));
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  /**
   * What is typed in the retention box, as text.
   *
   * Kept apart from `settings` because a half-typed number is not a setting: a
   * field bound straight to the stored value cannot be cleared to type a new
   * one without saving an empty string on the way through.
   */
  const [retention, setRetention] = useState('');
  const [runRetention, setRunRetention] = useState('');
  /** The same, for the interval box: a half-typed number is not a setting. */
  const [sweep, setSweep] = useState('');
  /** And for the plugin source cap, for the same reason. */
  const [pluginSource, setPluginSource] = useState('');
  /** How long a plugin may take to load, as typed. */
  const [pluginWait, setPluginWait] = useState('');
  /** The installation's ceiling on tool rounds; an agent may carry its own. */
  const [rounds, setRounds] = useState('');
  /** After how many exchanges a chat a model named is named again; 0 never. */
  const [retitle, setRetitle] = useState('');
  const [titleWait, setTitleWait] = useState('');
  /** Sentence completion's four numbers, as typed. Issue #649. */
  const [completionTurns, setCompletionTurns] = useState('');
  const [completionTokens, setCompletionTokens] = useState('');
  const [completionTimeout, setCompletionTimeout] = useState('');
  const [completionPause, setCompletionPause] = useState('');
  /** Suggested replies' three numbers, as typed. */
  const [replyCount, setReplyCount] = useState('');
  const [replyTokens, setReplyTokens] = useState('');
  const [replyTimeout, setReplyTimeout] = useState('');
  const [videoMax, setVideoMax] = useState('');
  /** Largest file: every upload's limit, in MB, as typed. */
  const [uploadMax, setUploadMax] = useState('');
  const [objectDepth, setObjectDepth] = useState('');
  /** How long one note to self may be, as typed. */
  const [noteLength, setNoteLength] = useState('');
  /** How many notes to self one conversation keeps, as typed. */
  const [noteCount, setNoteCount] = useState('');
  const [reviews, setReviews] = useState('');
  /** How big one value in a session's store may be, in MB, as typed. */
  const [valueSize, setValueSize] = useState('');
  /** How many times an empty answer is asked again, as typed. */
  const [emptyRetries, setEmptyRetries] = useState('');
  /** How many times an unusable reply is put back, as typed. */
  const [unusableRetries, setUnusableRetries] = useState('');
  /** How long a model may take to answer, in minutes, as typed. */
  const [answerLimit, setAnswerLimit] = useState('');
  /** How often a model's writing is reported, in milliseconds, as typed. */
  const [writingEvery, setWritingEvery] = useState('');
  /** How long a report of writing is believed, in seconds, as typed. */
  const [writingForgotten, setWritingForgotten] = useState('');
  /** How long a prompt is read before it is shown, in seconds, as typed. */
  const [readingAfter, setReadingAfter] = useState('');
  /** How many widgets one chat may hold, as typed. */
  const [widgetsMost, setWidgetsMost] = useState('');
  /** The longest a chat's timer may run, as typed. */
  const [timerLongest, setTimerLongest] = useState('');
  /** How many keys one session's store may hold, as typed. */
  const [storeKeys, setStoreKeys] = useState('');
  /** The longest one of an agent's own waits may be, as typed. */
  const [sleep, setSleep] = useState('');
  /** And how many of those it may take in a row on one step. */
  const [sleeps, setSleeps] = useState('');
  /** How many other agents one agent may ask in one conversation. Issue #380. */
  const [asks, setAsks] = useState('');
  const [atOnce, setAtOnce] = useState('');
  /** The first wait for a rate limit that named none. Issue #608. */
  const [backoff, setBackoff] = useState('');
  /** How many steps of one workflow run may be running at once. Issue #285. */
  const [stepsAtOnce, setStepsAtOnce] = useState('');
  /** How long the workflow editor waits after the last change before it saves, as typed. Issue #645. */
  const [autosave, setAutosave] = useState('');
  const [callCheck, setCallCheck] = useState('');
  /** How a step a dead server was in the middle of is recovered. Issue #601. */
  const [stepHeartbeat, setStepHeartbeat] = useState('');
  const [stepTimeout, setStepTimeout] = useState('');
  const [restartAttempts, setRestartAttempts] = useState('');
  /** How long the lease lasts that decides which server runs the timers. Issue #597. */
  const [clusterLease, setClusterLease] = useState('');
  /* The loop guard, three numbers. Issue #516. */
  const [repeats, setRepeats] = useState('');
  const [callsAtOnce, setCallsAtOnce] = useState('');
  const [storedValue, setStoredValue] = useState('');
  const [drawScale, setDrawScale] = useState('');
  const [imagePrompt, setImagePrompt] = useState('');
  const [imageDraws, setImageDraws] = useState('');
  const [harmonizeStrength, setHarmonizeStrength] = useState('');
  const [harmonizeSize, setHarmonizeSize] = useState('');
  const [compactAfter, setCompactAfter] = useState('');
  const [compactKeep, setCompactKeep] = useState('');
  const [compactSummary, setCompactSummary] = useState('');
  const [compactTries, setCompactTries] = useState('');
  const [repeatWindow, setRepeatWindow] = useState('');
  const [loopWarnings, setLoopWarnings] = useState('');
  // Held and typed in KB; the server keeps bytes. Issue #411.
  const [padBudget, setPadBudget] = useState('');
  /** Up to how many findable tools tool_find names outright. Issue #442. */
  const [named, setNamed] = useState('');
  /** How many tools fit in a briefing whole, and what each further block costs. Issue #481. */
  /** What a session's files may come to, in MB, and how long a pad is kept. Issues #491, #492. */
  const [fileBudget, setFileBudget] = useState('');
  const [keepDays, setKeepDays] = useState('');
  const [summariesFull, setSummariesFull] = useState('');
  const [summaryTrim, setSummaryTrim] = useState('');
  /** What marks a command in a message, installation-wide. Issue #402. */
  const [marker, setMarker] = useState('');
  /** How long a step of a workspace copy may wait for a lock. Issue #581. */
  const [copyWait, setCopyWait] = useState('');
  /** Server updates, #584. */
  const [releasesKept, setKept] = useState('');
  const [bootAttempts, setBootAttempts] = useState('');
  const [followSeconds, setFollowSeconds] = useState('');
  const [releaseMb, setReleaseMb] = useState('');
  const [restartDelay, setRestartDelay] = useState('');
  /** What the Logging section holds that differs from the server, sent with the rest. Issue #591. */
  const [logPending, setLogPending] = useState<PendingWrite[]>([]);
  const takeLogPending = useCallback((writes: PendingWrite[]) => setLogPending(writes), []);
  /** The HTTP tools policy as edited, which goes out with the same Save. Issue #602. */
  const [httpPending, setHttpPending] = useState<PendingWrite[]>([]);
  const takeHttpPending = useCallback((writes: PendingWrite[]) => setHttpPending(writes), []);
  const [feedPolicyPending, setFeedPolicyPending] = useState<PendingWrite[]>([]);
  const takeFeedPolicyPending = useCallback((writes: PendingWrite[]) => setFeedPolicyPending(writes), []);
  // Admin -> Settings -> Modules (Orknux Modular): the switches flipped, sent with the page's Save.
  const [modulesPending, setModulesPending] = useState<PendingWrite[]>([]);
  const takeModulesPending = useCallback((writes: PendingWrite[]) => setModulesPending(writes), []);
  // Admin -> Settings -> Watchers, its three numbers sent with the page's Save. Issue #606.
  const [watcherPending, setWatcherPending] = useState<PendingWrite[]>([]);
  const takeWatcherPending = useCallback((writes: PendingWrite[]) => setWatcherPending(writes), []);
  const [schedulePending, setSchedulePending] = useState<PendingWrite[]>([]);
  const takeSchedulePending = useCallback((writes: PendingWrite[]) => setSchedulePending(writes), []);
  const [addressPending, setAddressPending] = useState<PendingWrite[]>([]);
  const takeAddressPending = useCallback((writes: PendingWrite[]) => setAddressPending(writes), []);
  const [mailPending, setMailPending] = useState<PendingWrite[]>([]);
  const takeMailPending = useCallback((writes: PendingWrite[]) => setMailPending(writes), []);
  const [grammarPending, setGrammarPending] = useState<PendingWrite[]>([]);
  const takeGrammarPending = useCallback((writes: PendingWrite[]) => setGrammarPending(writes), []);
  // Admin -> Settings -> Bulkheads, its numbers sent with the page's Save. Issue #616.
  const [bulkheadPending, setBulkheadPending] = useState<PendingWrite[]>([]);
  const takeBulkheadPending = useCallback((writes: PendingWrite[]) => setBulkheadPending(writes), []);
  /** What the Limits section holds that differs from the server, sent with the rest. Issue #453. */
  const [tuningPending, setTuningPending] = useState<PendingWrite[]>([]);
  const takeTuningPending = useCallback((writes: PendingWrite[]) => setTuningPending(writes), []);
  const [downloadSeconds, setDownloadSeconds] = useState('');
  /** How a broken server jar download is retried. Issue #602. */
  const [downloadAttempts, setDownloadAttempts] = useState('');
  const [backoffSeconds, setBackoffSeconds] = useState('');
  const [backoffMaxSeconds, setBackoffMaxSeconds] = useState('');
  /*
   * Boxes: the local box's own limits and where its sessions live, and the
   * numbers every box's tools work to. Text like the others, for their reason.
   */
  const [boxLocation, setBoxLocation] = useState('');
  const [boxRuntime, setBoxRuntime] = useState('local');
  const [boxMaxSessions, setBoxMaxSessions] = useState('');
  const [boxDefaultTtl, setBoxDefaultTtl] = useState('');
  const [boxMaxTtl, setBoxMaxTtl] = useState('');
  const [boxIdle, setBoxIdle] = useState('');
  const [boxWait, setBoxWait] = useState('');
  const [boxTimeout, setBoxTimeout] = useState('');
  // Held and typed in KB; the server keeps bytes, as the scratchpad budget does.
  const [boxOutput, setBoxOutput] = useState('');
  // KB as well: what is kept of each command's output for reading on the session page.
  const [boxOutputKept, setBoxOutputKept] = useState('');
  // KB too: how much of one output the session page reads and holds.
  const [boxOutputShown, setBoxOutputShown] = useState('');
  const [boxRequest, setBoxRequest] = useState('');
  const [boxUndoSteps, setBoxUndoSteps] = useState('');
  /** How long a box session an agent opens may sit idle, as typed. */
  const [boxSessionIdle, setBoxSessionIdle] = useState('');
  const [boxPorts, setBoxPorts] = useState('');
  const [boxPortCheck, setBoxPortCheck] = useState('');
  const [boxPortWait, setBoxPortWait] = useState('');

  /** The Boxes section's boxes, from what the server holds. */
  const fillBoxes = useCallback((held: InstallationSettings) => {
    setCompletionTurns(String(held.chatCompletionContextTurns));
    setCompletionTokens(String(held.chatCompletionMaxTokens));
    setCompletionTimeout(String(held.chatCompletionTimeoutMillis));
    setCompletionPause(String(held.chatCompletionPauseMillis));
    setReplyCount(String(held.chatReplySuggestions));
    setReplyTokens(String(held.chatReplySuggestionsMaxTokens));
    setReplyTimeout(String(held.chatReplySuggestionsTimeoutMillis));
    setVideoMax(String(held.chatVideoMaxMb));
    setUploadMax(String(held.attachmentMaxFileSizeMb));
    setBoxLocation(held.localBoxLocation ?? '');
    setBoxRuntime(held.localBoxRuntime);
    setBoxMaxSessions(String(held.localBoxMaxSessions));
    setBoxDefaultTtl(String(held.localBoxDefaultTtlSeconds));
    setBoxMaxTtl(String(held.localBoxMaxTtlSeconds));
    setBoxIdle(String(held.localBoxIdleTimeoutSeconds));
    setBoxWait(String(held.boxCommandWaitSeconds));
    setBoxTimeout(String(held.boxCommandTimeoutSeconds));
    setBoxOutput(String(Math.round(held.boxOutputBytes / 1024)));
    setBoxOutputKept(String(Math.round(held.localBoxOutputKeptBytes / 1024)));
    setBoxOutputShown(String(Math.round(held.boxOutputShownBytes / 1024)));
    setBoxRequest(String(held.boxRequestTimeoutSeconds));
    setBoxUndoSteps(String(held.boxEditUndoSteps));
    setBoxSessionIdle(String(held.boxSessionIdleSeconds));
    setBoxPorts(String(held.boxMaxPorts));
    setBoxPortCheck(String(held.boxPortCheckSeconds));
    setBoxPortWait(String(held.boxPortCheckWaitMillis));
  }, []);

  useEffect(() => {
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
    fetchInstallationSettings()
      .then((held) => {
        if (abandoned) return;
        setSettings(held);
        setRetention(String(held.revisionRetentionDays));
        setRunRetention(String(held.executionRetentionDays));
        setSweep(String(held.taskSweepMinutes));
        setPluginSource(String(held.pluginMaxSourceKb));
        setPluginWait(String(held.pluginTimeoutSeconds));
        setRounds(String(held.chatMaxRounds));
        setRetitle(String(held.chatRetitleEvery));
        setTitleWait(String(held.chatTitleSeconds));
        setObjectDepth(String(held.objectMaxDepth));
        setNoteLength(String(held.noteMaxCharacters));
        setNoteCount(String(held.noteMaxCount));
        setReviews(String(held.reviewsPerSession));
        setValueSize(String(held.sessionValueMaxMb));
        setEmptyRetries(String(held.emptyAnswerRetries));
        setUnusableRetries(String(held.unusableReplyRetries));
        setAnswerLimit(String(held.modelAnswerLimitMinutes));
        setWritingEvery(String(held.writingProgressMillis));
        setWritingForgotten(String(held.writingForgottenSeconds));
        setReadingAfter(String(held.readingShownAfterSeconds));
        setWidgetsMost(String(held.widgetsPerChat));
        setTimerLongest(String(held.widgetTimerMaxSeconds));
        setStoreKeys(String(held.sessionStoreMaxKeys));
        setSleep(String(held.agentSleepSeconds));
        setSleeps(String(held.agentSleepTimes));
        setAsks(String(held.agentMaxSubagents));
        setAtOnce(String(held.agentMaxSubagentsAtOnce));
        setBackoff(String(held.rateLimitBackoffSeconds));
        setStepsAtOnce(String(held.workflowStepsAtOnce));
        setAutosave(String(held.workflowAutosaveMillis));
        setCallCheck(String(held.workflowCallCheckSeconds));
        setStepHeartbeat(String(held.workflowStepHeartbeatSeconds));
        setStepTimeout(String(held.workflowStepTimeoutSeconds));
        setRestartAttempts(String(held.workflowRestartAttempts));
        setClusterLease(String(held.clusterLeaseSeconds));
        setRepeats(String(held.maxRepeatedToolCalls));
        setCallsAtOnce(String(held.maxToolCallsAtOnce));
        setStoredValue(String(held.longestStoredValue));
        setDrawScale(String(held.drawingScale));
        setImagePrompt(String(held.imageMaxPrompt));
        setImageDraws(String(held.imageDrawsAtOnce));
        setHarmonizeStrength(String(held.imageHarmonizeStrength));
        setHarmonizeSize(String(held.imageHarmonizeSize));
        setCompactAfter(String(held.sessionCompactAfterTokens));
        setCompactKeep(String(held.sessionCompactionKeepTurns));
        setCompactSummary(String(held.sessionCompactionSummaryTokens));
        setCompactTries(String(held.sessionCompactionAttempts));
        setRepeatWindow(String(held.repeatedToolCallsWindowSeconds));
        setLoopWarnings(String(held.repeatedToolCallWarnings));
        setPadBudget(String(Math.round(held.scratchpadBudgetBytes / 1024)));
        setNamed(String(held.toolsNamedInSearch));
        setFileBudget(String(Math.round(held.scratchpadFileBudgetBytes / (1024 * 1024))));
        setKeepDays(String(held.scratchpadKeepDays));
        setSummariesFull(String(held.toolSummariesFullUpTo));
        setSummaryTrim(String(held.toolSummaryTrimPercent));
        setMarker(held.commandMarker);
        setCopyWait(String(held.workspaceCopyLockWaitSeconds));
        setKept(String(held.releasesKept));
        setBootAttempts(String(held.releaseBootAttempts));
        setFollowSeconds(String(held.releaseFollowSeconds));
        setReleaseMb(String(held.releaseMaxMb));
        setRestartDelay(String(held.releaseRestartDelaySeconds));
        setDownloadSeconds(String(held.releaseDownloadSeconds));
        setDownloadAttempts(String(held.releaseDownloadAttempts));
        setBackoffSeconds(String(held.releaseDownloadBackoffSeconds));
        setBackoffMaxSeconds(String(held.releaseDownloadBackoffMaxSeconds));
        fillBoxes(held);
      })
      .catch((cause: unknown) => {
        if (abandoned) return;
        setError(cause instanceof Error ? cause.message : t('Could not read the settings.'));
      });
    return () => {
      abandoned = true;
    };
  }, [fillBoxes]);

  /** Every switch on this page saves the same way; only the mutation differs. */
  /**
   * The numbers this page holds, against what the server last said.
   *
   * Compared as strings and as numbers both: a box holding "90 " and one
   * holding "090" are the same answer, and an empty box is somebody in the
   * middle of typing rather than a change to write.
   */
  const pending = settings === null
    ? []
    : [
        { typed: retention, held: settings.revisionRetentionDays, write: setRevisionRetentionDays },
        { typed: runRetention, held: settings.executionRetentionDays, write: setExecutionRetentionDays },
        { typed: sweep, held: settings.taskSweepMinutes, write: setTaskSweepMinutes },
        { typed: pluginWait, held: settings.pluginTimeoutSeconds, write: setPluginTimeoutSeconds },
        { typed: rounds, held: settings.chatMaxRounds, write: setChatMaxRounds },
        { typed: retitle, held: settings.chatRetitleEvery, write: setChatRetitleEvery },
        { typed: titleWait, held: settings.chatTitleSeconds, write: setChatTitleSeconds },
        { typed: completionTurns, held: settings.chatCompletionContextTurns, write: setChatCompletionContextTurns },
        { typed: completionTokens, held: settings.chatCompletionMaxTokens, write: setChatCompletionMaxTokens },
        { typed: completionTimeout, held: settings.chatCompletionTimeoutMillis, write: setChatCompletionTimeoutMillis },
        { typed: completionPause, held: settings.chatCompletionPauseMillis, write: setChatCompletionPauseMillis },
        { typed: replyCount, held: settings.chatReplySuggestions, write: setChatReplySuggestions },
        { typed: replyTokens, held: settings.chatReplySuggestionsMaxTokens, write: setChatReplySuggestionsMaxTokens },
        { typed: replyTimeout, held: settings.chatReplySuggestionsTimeoutMillis, write: setChatReplySuggestionsTimeoutMillis },
        { typed: videoMax, held: settings.chatVideoMaxMb, write: setChatVideoMaxMb },
        { typed: uploadMax, held: settings.attachmentMaxFileSizeMb, write: setAttachmentMaxFileSizeMb },
        { typed: objectDepth, held: settings.objectMaxDepth, write: setObjectMaxDepth },
        { typed: noteLength, held: settings.noteMaxCharacters, write: setNoteMaxCharacters },
        { typed: noteCount, held: settings.noteMaxCount, write: setNoteMaxCount },
        { typed: reviews, held: settings.reviewsPerSession, write: setReviewsPerSession },
        { typed: valueSize, held: settings.sessionValueMaxMb, write: setSessionValueMaxMb },
        { typed: emptyRetries, held: settings.emptyAnswerRetries, write: setEmptyAnswerRetries },
        { typed: unusableRetries, held: settings.unusableReplyRetries, write: setUnusableReplyRetries },
        { typed: answerLimit, held: settings.modelAnswerLimitMinutes, write: setModelAnswerLimitMinutes },
        { typed: writingEvery, held: settings.writingProgressMillis, write: setWritingProgressMillis },
        { typed: writingForgotten, held: settings.writingForgottenSeconds, write: setWritingForgottenSeconds },
        { typed: readingAfter, held: settings.readingShownAfterSeconds, write: setReadingShownAfterSeconds },
        { typed: widgetsMost, held: settings.widgetsPerChat, write: setWidgetsPerChat },
        { typed: timerLongest, held: settings.widgetTimerMaxSeconds, write: setWidgetTimerMaxSeconds },
        { typed: storeKeys, held: settings.sessionStoreMaxKeys, write: setSessionStoreMaxKeys },
        { typed: sleep, held: settings.agentSleepSeconds, write: setAgentSleepSeconds },
        { typed: sleeps, held: settings.agentSleepTimes, write: setAgentSleepTimes },
        { typed: asks, held: settings.agentMaxSubagents, write: setAgentMaxSubagents },
        { typed: atOnce, held: settings.agentMaxSubagentsAtOnce, write: setAgentMaxSubagentsAtOnce },
        { typed: backoff, held: settings.rateLimitBackoffSeconds, write: setRateLimitBackoffSeconds },
        { typed: stepsAtOnce, held: settings.workflowStepsAtOnce, write: setWorkflowStepsAtOnce },
        { typed: autosave, held: settings.workflowAutosaveMillis, write: setWorkflowAutosaveMillis },
        { typed: callCheck, held: settings.workflowCallCheckSeconds, write: setWorkflowCallCheckSeconds },
        { typed: stepHeartbeat, held: settings.workflowStepHeartbeatSeconds, write: setWorkflowStepHeartbeatSeconds },
        { typed: stepTimeout, held: settings.workflowStepTimeoutSeconds, write: setWorkflowStepTimeoutSeconds },
        { typed: restartAttempts, held: settings.workflowRestartAttempts, write: setWorkflowRestartAttempts },
        { typed: clusterLease, held: settings.clusterLeaseSeconds, write: setClusterLeaseSeconds },
        { typed: repeats, held: settings.maxRepeatedToolCalls, write: setMaxRepeatedToolCalls },
        {
          typed: repeatWindow,
          held: settings.repeatedToolCallsWindowSeconds,
          write: setRepeatedToolCallsWindowSeconds,
        },
        { typed: loopWarnings, held: settings.repeatedToolCallWarnings, write: setRepeatedToolCallWarnings },
        { typed: callsAtOnce, held: settings.maxToolCallsAtOnce, write: setMaxToolCallsAtOnce },
        { typed: storedValue, held: settings.longestStoredValue, write: setLongestStoredValue },
        { typed: drawScale, held: settings.drawingScale, write: setDrawingScale },
        { typed: imagePrompt, held: settings.imageMaxPrompt, write: setImageMaxPrompt },
        { typed: imageDraws, held: settings.imageDrawsAtOnce, write: setImageDrawsAtOnce },
        { typed: harmonizeStrength, held: settings.imageHarmonizeStrength, write: setImageHarmonizeStrength },
        { typed: harmonizeSize, held: settings.imageHarmonizeSize, write: setImageHarmonizeSize },
        {
          typed: compactAfter,
          held: settings.sessionCompactAfterTokens,
          write: setSessionCompactAfterTokens,
        },
        {
          typed: compactKeep,
          held: settings.sessionCompactionKeepTurns,
          write: setSessionCompactionKeepTurns,
        },
        {
          typed: compactSummary,
          held: settings.sessionCompactionSummaryTokens,
          write: setSessionCompactionSummaryTokens,
        },
        {
          typed: compactTries,
          held: settings.sessionCompactionAttempts,
          write: setSessionCompactionAttempts,
        },
        {
          typed: padBudget,
          held: Math.round(settings.scratchpadBudgetBytes / 1024),
          write: (kb: number) => setScratchpadBudgetBytes(kb * 1024),
        },
        { typed: named, held: settings.toolsNamedInSearch, write: setToolsNamedInSearch },
        {
          typed: fileBudget,
          held: Math.round(settings.scratchpadFileBudgetBytes / (1024 * 1024)),
          write: (mb: number) => setScratchpadFileBudgetBytes(mb * 1024 * 1024),
        },
        { typed: keepDays, held: settings.scratchpadKeepDays, write: setScratchpadKeepDays },
        { typed: summariesFull, held: settings.toolSummariesFullUpTo, write: setToolSummariesFullUpTo },
        { typed: summaryTrim, held: settings.toolSummaryTrimPercent, write: setToolSummaryTrimPercent },
        { typed: pluginSource, held: settings.pluginMaxSourceKb, write: setPluginMaxSourceKb },
        { typed: copyWait, held: settings.workspaceCopyLockWaitSeconds, write: setWorkspaceCopyLockWaitSeconds },
        { typed: releasesKept, held: settings.releasesKept, write: setReleasesKept },
        { typed: bootAttempts, held: settings.releaseBootAttempts, write: setReleaseBootAttempts },
        { typed: followSeconds, held: settings.releaseFollowSeconds, write: setReleaseFollowSeconds },
        { typed: releaseMb, held: settings.releaseMaxMb, write: setReleaseMaxMb },
        { typed: restartDelay, held: settings.releaseRestartDelaySeconds, write: setReleaseRestartDelaySeconds },
        { typed: downloadSeconds, held: settings.releaseDownloadSeconds, write: setReleaseDownloadSeconds },
        { typed: downloadAttempts, held: settings.releaseDownloadAttempts, write: setReleaseDownloadAttempts },
        { typed: backoffSeconds, held: settings.releaseDownloadBackoffSeconds, write: setReleaseDownloadBackoffSeconds },
        {
          typed: backoffMaxSeconds,
          held: settings.releaseDownloadBackoffMaxSeconds,
          write: setReleaseDownloadBackoffMaxSeconds,
        },
        { typed: boxMaxSessions, held: settings.localBoxMaxSessions, write: setLocalBoxMaxSessions },
        { typed: boxDefaultTtl, held: settings.localBoxDefaultTtlSeconds, write: setLocalBoxDefaultTtlSeconds },
        { typed: boxMaxTtl, held: settings.localBoxMaxTtlSeconds, write: setLocalBoxMaxTtlSeconds },
        { typed: boxIdle, held: settings.localBoxIdleTimeoutSeconds, write: setLocalBoxIdleTimeoutSeconds },
        {
          typed: boxOutputKept,
          held: Math.round(settings.localBoxOutputKeptBytes / 1024),
          write: (kb: number) => setLocalBoxOutputKeptBytes(kb * 1024),
        },
        { typed: boxWait, held: settings.boxCommandWaitSeconds, write: setBoxCommandWaitSeconds },
        { typed: boxTimeout, held: settings.boxCommandTimeoutSeconds, write: setBoxCommandTimeoutSeconds },
        {
          typed: boxOutput,
          held: Math.round(settings.boxOutputBytes / 1024),
          write: (kb: number) => setBoxOutputBytes(kb * 1024),
        },
        {
          typed: boxOutputShown,
          held: Math.round(settings.boxOutputShownBytes / 1024),
          write: (kb: number) => setBoxOutputShownBytes(kb * 1024),
        },
        { typed: boxRequest, held: settings.boxRequestTimeoutSeconds, write: setBoxRequestTimeoutSeconds },
        { typed: boxUndoSteps, held: settings.boxEditUndoSteps, write: setBoxEditUndoSteps },
        { typed: boxSessionIdle, held: settings.boxSessionIdleSeconds, write: setBoxSessionIdleSeconds },
        { typed: boxPorts, held: settings.boxMaxPorts, write: setBoxMaxPorts },
        { typed: boxPortCheck, held: settings.boxPortCheckSeconds, write: setBoxPortCheckSeconds },
        { typed: boxPortWait, held: settings.boxPortCheckWaitMillis, write: setBoxPortCheckWaitMillis },
      ].filter((one) => one.typed.trim() !== '' && Number(one.typed) !== one.held);

  // The marker is text rather than a number, and goes out with the numbers:
  // it had a Save of its own, which made two on a page promised one.
  const markerTyped = marker.trim();
  const markerChanged = settings !== null && markerTyped !== '' && markerTyped !== settings.commandMarker;
  /*
   * The local box's location and runtime are text, and go out with the
   * numbers for the marker's reason. An emptied location is a change - it puts
   * the built-in default back - so it is compared as typed rather than skipped.
   */
  const boxLocationTyped = boxLocation.trim();
  const boxLocationChanged = settings !== null && boxLocationTyped !== (settings.localBoxLocation ?? '');
  const boxRuntimeChanged = settings !== null && boxRuntime !== settings.localBoxRuntime;
  const changed =
    pending.length > 0 ||
    markerChanged ||
    boxLocationChanged ||
    boxRuntimeChanged ||
    logPending.length > 0 ||
    httpPending.length > 0 ||
    feedPolicyPending.length > 0 ||
    modulesPending.length > 0 ||
    watcherPending.length > 0 ||
    schedulePending.length > 0 ||
    addressPending.length > 0 ||
    mailPending.length > 0 ||
    grammarPending.length > 0 ||
    bulkheadPending.length > 0 ||
    tuningPending.length > 0;

  /**
   * Every changed number, one call each, in the order they appear.
   *
   * One at a time rather than together, because each is its own mutation and
   * its own refusal: a number out of range says which number it was, and the
   * ones before it are already stored. The page then shows what the server
   * holds, so a refusal leaves the box that caused it standing and the rest
   * agreeing with the server.
   */
  async function saveAll() {
    if (settings === null || busy || !changed) return;

    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      let held = settings;
      for (const one of pending) {
        held = await one.write(Number(one.typed));
      }
      if (markerChanged) held = await setCommandMarker(markerTyped);
      if (boxLocationChanged) held = await setLocalBoxLocation(boxLocationTyped === '' ? null : boxLocationTyped);
      if (boxRuntimeChanged) held = await setLocalBoxRuntime(boxRuntime);
      for (const write of logPending) await write();
      for (const write of httpPending) await write();
      for (const write of feedPolicyPending) await write();
      for (const write of modulesPending) await write();
      for (const write of watcherPending) await write();
      for (const write of schedulePending) await write();
      for (const write of addressPending) await write();
      for (const write of mailPending) await write();
      for (const write of grammarPending) await write();
      for (const write of bulkheadPending) await write();
      for (const write of tuningPending) await write();
      setSettings(held);
      setMarker(held.commandMarker);
      setRetention(String(held.revisionRetentionDays));
      setRunRetention(String(held.executionRetentionDays));
      setSweep(String(held.taskSweepMinutes));
      setPluginSource(String(held.pluginMaxSourceKb));
      setPluginWait(String(held.pluginTimeoutSeconds));
      fillBoxes(held);
      forgetInstallation();
      setSaved(true);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : t('Could not save.'));
    } finally {
      setBusy(false);
    }
  }

  async function save(change: () => Promise<InstallationSettings>) {
    if (settings === null || busy) return;

    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const held = await change();
      setSettings(held);
      setRetention(String(held.revisionRetentionDays));
      setSweep(String(held.taskSweepMinutes));
      setPluginSource(String(held.pluginMaxSourceKb));
      setPluginWait(String(held.pluginTimeoutSeconds));
      // The shell reads the same settings to decide whether to offer the Chat
      // tab, so it is told rather than left showing a link to a page that is off.
      forgetInstallation();
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be saved.'));
    } finally {
      setBusy(false);
    }
  }

  const sectionsRef = useRef<HTMLElement>(null);

  return (
    <AppShell
      user={shellUser(session)}
      onSignOut={onSignOut}
      scrollContent
      sidebar={<AdminSidebar active="settings" />}
    >
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <h1 className={styles.title}>{t('Settings')}</h1>
          <p className={styles.subtitle}>
            {t('What this installation allows, for every workspace in it.')}
          </p>
        </div>
        {/*
          One Save for every number on the page, floating at the foot of
          the window so it is in view wherever the reader has scrolled.

          There were four - one per field, each beside its own box - and four
          buttons that do the same verb is four decisions about when to press
          rather than one. Somebody changing two numbers had to notice that
          the first had its own button.

          The switches above keep none: a switch that needs saving is a
          switch that lies about what it is showing, and those take effect as
          they are flipped.
        */}
      </header>
      {/* The sections down the side, read off the headings below: eighteen of them, and the menu is how one is found. */}
      <div className={menuStyles.withMenu}>
      <SectionMenu within={sectionsRef} nested={{ group: 'h3', row: `.${styles.setting}`, label: `.${styles.settingLabel}` }} />
      <section className={styles.card} ref={sectionsRef}>

        {settings === null && error === null && (
          <p className={styles.notice}>
            <Loader />
          </p>
        )}
        {error !== null && (
          <p className={`${styles.notice} ${styles.noticeError}`} role="alert">
            {error}
          </p>
        )}

        {settings !== null && (
          <>
            <AddressSection onPending={takeAddressPending} busy={busy} />

            <MailSection onPending={takeMailPending} busy={busy} ownAddress={session.email ?? null} />

            <GrammarSection onPending={takeGrammarPending} busy={busy} />

            <ModulesSection onPending={takeModulesPending} busy={busy} />

            <h2 id="chat" className={styles.sectionHeading}>
              <span className={styles.headingWithHint}>
                {t('Chat')}
                <FieldHint label={t('Chat')}>
                  Set in the configuration file, under <code>orknux.chat</code>.
                </FieldHint>
              </span>
            </h2>

            {/* Whether there is a chat at all is the Chat perspective's switch, under Modules above: one switch, not two. */}
            <p className={styles.settingNote}>
              {settings.chatConfigurable
                ? t('Chat is switched on and off under Modules, as the Chat perspective.')
                : t('Turned off in the configuration file, which is the operator’s decision: this cannot switch it back on.')}
            </p>

            {/* Run on a chat answer's shell blocks; flipped, not saved, like every switch here. */}
            <ReportSwitch
              id="run-commands"
              heading={t('Run commands from the chat')}
              hint={t('Offers Run on the shell blocks of a chat answer to administrators. The command runs on the machine this server is on; Run as administrator asks the operating system. Off for a server, on in the desktop app, until switched here.')}
              read={fetchCommandRunsEnabled}
              write={setCommandRuns}
              on={t('Turn running commands off')}
              off={t('Turn running commands on')}
              onError={setError}
            />

            {/*
              The ceiling on how long an agent may look things up before it has
              to say something. It was eight, written into the code, and an agent
              holding twenty tools spent them on listing and loading before the
              work began - what came back was "kept looking things up without
              reaching an answer", with everything it had gathered thrown away.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Tool Rounds')}</p>
                  <FieldHint label={t('Tool Rounds')}>
                    {t('A round is one call to the model: it answers, or it asks for tools and what it asks for is run and handed back. An agent that has not answered by the last one is stopped, because a model talking to itself is billed for every round. This is the number every agent follows; one whose work is longer can be given its own on its page. Between 2 and 10000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="chat-max-rounds"
                  name="chatMaxRounds"
                  className={styles.input}
                  type="number"
                  min={2}
                  max={10000}
                  value={rounds}
                  onChange={(event) => setRounds(event.target.value)}
                  disabled={busy}
                  aria-label={t('Tool Rounds')}
                />
                <span className={styles.retentionUnit}>{t('rounds')}</span>
              </div>
            </div>

            {/* A chat named from its first exchange drifts from it; this names it again from what it became. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Rename Chats Every')}</p>
                  <FieldHint label={t('Rename Chats Every')}>
                    {t('A chat is named by a model after its first exchange, and named again from its latest messages after this many more. 0 names it once. A title somebody typed is never replaced. Between 0 and 1000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="chat-retitle-every"
                  name="chatRetitleEvery"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={1000}
                  value={retitle}
                  onChange={(event) => setRetitle(event.target.value)}
                  disabled={busy}
                  aria-label={t('Rename Chats Every')}
                  data-testid="chat-retitle-every"
                />
                <span className={styles.retentionUnit}>{t('exchanges')}</span>
              </div>
            </div>

            {/* A busy companion model held a chat's title for its whole answer time limit; past this the chat's own model names it. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Chat Title Time Limit')}</p>
                  <FieldHint label={t('Chat Title Time Limit')}>
                    {t("How long the workspace's companion model has to name a chat. Past it, or when it fails, the chat's own model names it. Between 1 and 600.")}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="chat-title-seconds"
                  name="chatTitleSeconds"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={600}
                  value={titleWait}
                  onChange={(event) => setTitleWait(event.target.value)}
                  disabled={busy}
                  aria-label={t('Chat Title Time Limit')}
                  data-testid="chat-title-seconds"
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            {/*
              Sentence completion in the composer, issue #649 - on only in a
              workspace that chose a Completion model. Four numbers, because each
              is paid for on every pause in somebody's typing.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <label className={styles.settingLabel} htmlFor="default-completion-model">{t('Default Completion Model')}</label>
                  <FieldHint label={t('Default Completion Model')}>
                    {t('The Completion Model of every workspace set to Default; a workspace set to None or to a model of its own is left alone. What is typed in those workspaces goes to the provider of the workspace this model belongs to.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <ModelPicker
                  id="default-completion-model"
                  className={`${styles.input} ${styles.wideInput}`}
                  value={settings.chatCompletionModelId ?? ''}
                  models={chatModels}
                  onChange={(next) => {
                    setChatCompletionModel(next === '' ? null : next)
                      .then(setSettings)
                      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)));
                  }}
                  none={t('None — nothing is suggested')}
                  disabled={busy}
                />
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Completion Context')}</p>
                  <FieldHint label={t('Completion Context')}>
                    {t('How many of the chat’s latest messages the completion model is shown, so a suggestion reads as a reply. Between 0 and 50.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="chat-completion-context-turns"
                  name="chatCompletionContextTurns"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={50}
                  value={completionTurns}
                  onChange={(event) => setCompletionTurns(event.target.value)}
                  disabled={busy}
                  aria-label={t('Completion Context')}
                  data-testid="chat-completion-context-turns"
                />
                <span className={styles.retentionUnit}>{t('messages')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Completion Length')}</p>
                  <FieldHint label={t('Completion Length')}>
                    {t('The most tokens one suggestion may be. Between 1 and 500.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="chat-completion-max-tokens"
                  name="chatCompletionMaxTokens"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={500}
                  value={completionTokens}
                  onChange={(event) => setCompletionTokens(event.target.value)}
                  disabled={busy}
                  aria-label={t('Completion Length')}
                  data-testid="chat-completion-max-tokens"
                />
                <span className={styles.retentionUnit}>{t('tokens')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Completion Time Limit')}</p>
                  <FieldHint label={t('Completion Time Limit')}>
                    {t('How long a suggestion may take before it is given up on and nothing is shown. Between 200 and 60000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="chat-completion-timeout-millis"
                  name="chatCompletionTimeoutMillis"
                  className={styles.input}
                  type="number"
                  min={200}
                  max={60000}
                  value={completionTimeout}
                  onChange={(event) => setCompletionTimeout(event.target.value)}
                  disabled={busy}
                  aria-label={t('Completion Time Limit')}
                  data-testid="chat-completion-timeout-millis"
                />
                <span className={styles.retentionUnit}>ms</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Completion Pause')}</p>
                  <FieldHint label={t('Completion Pause')}>
                    {t('How long the chat waits after the last keystroke before asking for a suggestion. Between 100 and 10000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="chat-completion-pause-millis"
                  name="chatCompletionPauseMillis"
                  className={styles.input}
                  type="number"
                  min={100}
                  max={10000}
                  value={completionPause}
                  onChange={(event) => setCompletionPause(event.target.value)}
                  disabled={busy}
                  aria-label={t('Completion Pause')}
                  data-testid="chat-completion-pause-millis"
                />
                <span className={styles.retentionUnit}>ms</span>
              </div>
            </div>

            {/*
              Suggested replies under a chat's latest answer, from the same
              Completion model. Asked once per answer, so cheaper than a
              completion, and given longer, since nobody is typing meanwhile.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Suggested Replies')}</p>
                  <FieldHint label={t('Suggested Replies')}>
                    {t('How many replies are suggested under the latest answer; 0 suggests none. Between 0 and 6.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="chat-reply-suggestions"
                  name="chatReplySuggestions"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={6}
                  value={replyCount}
                  onChange={(event) => setReplyCount(event.target.value)}
                  disabled={busy}
                  aria-label={t('Suggested Replies')}
                  data-testid="chat-reply-suggestions"
                />
                <span className={styles.retentionUnit}>{t('replies')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Suggested Replies Length')}</p>
                  <FieldHint label={t('Suggested Replies Length')}>
                    {t('The most tokens all of an answer’s suggested replies together may be. Between 1 and 1000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="chat-reply-suggestions-max-tokens"
                  name="chatReplySuggestionsMaxTokens"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={1000}
                  value={replyTokens}
                  onChange={(event) => setReplyTokens(event.target.value)}
                  disabled={busy}
                  aria-label={t('Suggested Replies Length')}
                  data-testid="chat-reply-suggestions-max-tokens"
                />
                <span className={styles.retentionUnit}>{t('tokens')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Suggested Replies Time Limit')}</p>
                  <FieldHint label={t('Suggested Replies Time Limit')}>
                    {t('How long suggested replies may take before they are given up on and none are shown. Between 200 and 60000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="chat-reply-suggestions-timeout-millis"
                  name="chatReplySuggestionsTimeoutMillis"
                  className={styles.input}
                  type="number"
                  min={200}
                  max={60000}
                  value={replyTimeout}
                  onChange={(event) => setReplyTimeout(event.target.value)}
                  disabled={busy}
                  aria-label={t('Suggested Replies Time Limit')}
                  data-testid="chat-reply-suggestions-timeout-millis"
                />
                <span className={styles.retentionUnit}>ms</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Video Attachment Limit')}</p>
                  <FieldHint label={t('Video Attachment Limit')}>
                    {t('The largest video a chat message may send to a model that takes video. Between 1 and 1024.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="chat-video-max-mb"
                  name="chatVideoMaxMb"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={1024}
                  value={videoMax}
                  onChange={(event) => setVideoMax(event.target.value)}
                  disabled={busy}
                  aria-label={t('Video Attachment Limit')}
                  data-testid="chat-video-max-mb"
                />
                <span className={styles.retentionUnit}>MB</span>
              </div>
            </div>

            {/*
              How long one note to self may be. It was five hundred, fixed, and an
              agent keeping track of a long review was refused twice running and
              spent its rounds shortening its own memory.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Note Length')}</p>
                  <FieldHint label={t('Note Length')}>
                    {t('How long one note an agent writes to itself may be. Every note is read back on every later turn, so a longer limit is paid for on every turn. Between 100 and 10000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="note-max-characters"
                  name="noteMaxCharacters"
                  className={styles.input}
                  type="number"
                  min={100}
                  max={10000}
                  value={noteLength}
                  onChange={(event) => setNoteLength(event.target.value)}
                  disabled={busy}
                  aria-label={t('Note Length')}
                />
                <span className={styles.retentionUnit}>{t('characters')}</span>
              </div>
            </div>

            {/* How many of those notes one conversation keeps. It was twenty, fixed. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Notes Per Conversation')}</p>
                  <FieldHint label={t('Notes Per Conversation')}>
                    {t('How many notes an agent may write to itself in one conversation; past that it is told it is full. Every note is read back on every later turn. Between 1 and 1000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="note-max-count"
                  name="noteMaxCount"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={1000}
                  value={noteCount}
                  onChange={(event) => setNoteCount(event.target.value)}
                  disabled={busy}
                  aria-label={t('Notes Per Conversation')}
                />
                <span className={styles.retentionUnit}>{t('notes')}</span>
              </div>
            </div>

            {/* How often a round is asked again after nothing came back. It was two, fixed. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Empty Answer Retries')}</p>
                  <FieldHint label={t('Empty Answer Retries')}>
                    {t('How many times a round is asked again when the model sends nothing back - a dropped stream, a busy server. Between 0 and 20.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="empty-answer-retries"
                  name="emptyAnswerRetries"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={20}
                  value={emptyRetries}
                  onChange={(event) => setEmptyRetries(event.target.value)}
                  disabled={busy}
                  aria-label={t('Empty Answer Retries')}
                />
                <span className={styles.retentionUnit}>{t('times')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Unusable Reply Retries')}</p>
                  <FieldHint label={t('Unusable Reply Retries')}>
                    {t('How many times a reply the server could not use - a broken tool call, arguments that are not JSON - is put back to the model to fix. Between 0 and 10.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="unusable-reply-retries"
                  name="unusableReplyRetries"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={10}
                  value={unusableRetries}
                  onChange={(event) => setUnusableRetries(event.target.value)}
                  disabled={busy}
                  aria-label={t('Unusable Reply Retries')}
                />
                <span className={styles.retentionUnit}>{t('times')}</span>
              </div>
            </div>

            {/* How long one model call may take. It was the SDK's ten minutes, never chosen, which cut a thinking model off. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Model Answer Time Limit')}</p>
                  <FieldHint label={t('Model Answer Time Limit')}>
                    {t('How long one call to a model may take before it is given up on - raise it for a slow local model that thinks for a long time. Between 1 and 1440 minutes.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="model-answer-limit-minutes"
                  name="modelAnswerLimitMinutes"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={1440}
                  value={answerLimit}
                  onChange={(event) => setAnswerLimit(event.target.value)}
                  disabled={busy}
                  aria-label={t('Model Answer Time Limit')}
                />
                <span className={styles.retentionUnit}>{t('minutes')}</span>
              </div>
            </div>

            {/* How often the chat and the session page are told how far a model has got writing. It was a second, fixed. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Writing Progress Interval')}</p>
                  <FieldHint label={t('Writing Progress Interval')}>
                    {t('How often the chat and the session page are told how much a model has written of a long answer or tool call. Between 200 and 10000 ms.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="writing-progress-millis"
                  name="writingProgressMillis"
                  className={styles.input}
                  type="number"
                  min={200}
                  max={10000}
                  value={writingEvery}
                  onChange={(event) => setWritingEvery(event.target.value)}
                  disabled={busy}
                  aria-label={t('Writing Progress Interval')}
                />
                <span className={styles.retentionUnit}>ms</span>
              </div>
            </div>

            {/* How long "writing" stays on a session page with no new report. It was thirty seconds, fixed. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Writing Progress Forgotten After')}</p>
                  <FieldHint label={t('Writing Progress Forgotten After')}>
                    {t('How long a session page keeps saying a model is writing when no new report arrives - so a turn that died does not say it for ever. Between 5 and 600 seconds.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="writing-forgotten-seconds"
                  name="writingForgottenSeconds"
                  className={styles.input}
                  type="number"
                  min={5}
                  max={600}
                  value={writingForgotten}
                  onChange={(event) => setWritingForgotten(event.target.value)}
                  disabled={busy}
                  aria-label={t('Writing Progress Forgotten After')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            {/* How long a prompt is read before "Reading the prompt…" shows. It showed for every read, however short. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Reading Progress Shown After')}</p>
                  <FieldHint label={t('Reading Progress Shown After')}>
                    {t('How long a llama.cpp server has to have been reading a prompt before the chat and the session page say so - a read shorter than this is never shown. 0 shows it at once. Between 0 and 120 seconds.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="reading-shown-after-seconds"
                  name="readingShownAfterSeconds"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={120}
                  value={readingAfter}
                  onChange={(event) => setReadingAfter(event.target.value)}
                  disabled={busy}
                  aria-label={t('Reading Progress Shown After')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            {/* How many timers and stopwatches one chat may hold. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Widgets Per Chat')}</p>
                  <FieldHint label={t('Widgets Per Chat')}>
                    {t('How many widgets - timers and stopwatches an agent puts above the message box - one chat may hold at once. Between 1 and 50.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="widgets-per-chat"
                  name="widgetsPerChat"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={50}
                  value={widgetsMost}
                  onChange={(event) => setWidgetsMost(event.target.value)}
                  disabled={busy}
                  aria-label={t('Widgets Per Chat')}
                />
                <span className={styles.retentionUnit}>{t('widgets')}</span>
              </div>
            </div>

            {/* The longest a chat's timer may run. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Longest Chat Timer')}</p>
                  <FieldHint label={t('Longest Chat Timer')}>
                    {t('The longest a timer an agent puts in a chat may run. Between 60 and 604800 seconds; a day by default.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="widget-timer-max-seconds"
                  name="widgetTimerMaxSeconds"
                  className={styles.input}
                  type="number"
                  min={60}
                  max={604800}
                  value={timerLongest}
                  onChange={(event) => setTimerLongest(event.target.value)}
                  disabled={busy}
                  aria-label={t('Longest Chat Timer')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            {/* How big one kept value may be - an exported archive, a drawn picture. It was 8 MB, fixed. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Session Value Size')}</p>
                  <FieldHint label={t('Session Value Size')}>
                    {t('The most one value an agent keeps in its session may be - an exported archive, a drawn picture, a file a plugin wrote. Between 1 and 256 MB.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="session-value-max-mb"
                  name="sessionValueMaxMb"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={256}
                  value={valueSize}
                  onChange={(event) => setValueSize(event.target.value)}
                  disabled={busy}
                  aria-label={t('Session Value Size')}
                />
                <span className={styles.retentionUnit}>MB</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Session Store Keys')}</p>
                  <FieldHint label={t('Session Store Keys')}>
                    {t('How many values one session may keep at once. Between 10 and 10000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="session-store-max-keys"
                  name="sessionStoreMaxKeys"
                  className={styles.input}
                  type="number"
                  min={10}
                  max={10000}
                  value={storeKeys}
                  onChange={(event) => setStoreKeys(event.target.value)}
                  disabled={busy}
                  aria-label={t('Session Store Keys')}
                />
                <span className={styles.retentionUnit}>{t('keys')}</span>
              </div>
            </div>


            <h2 id="agents" className={styles.sectionHeading}>{t('Agents')}</h2>

            {/*
              The other way an agent can end a turn: waiting. Some work is not
              finished and not failing - a build is running, somebody has been
              asked, a job lands at six - and the only two things an agent could
              do about it were hold the round open, billed by the minute, or
              answer as though the work were done. It can now stop and be started
              again later; these two say for how long, and how many times.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('The longest an agent may wait before it is asked again')}</p>
                  <FieldHint label={t('The longest an agent may wait before it is asked again')}>
                    {t('An agent can end its turn by asking to be woken instead of answering, when what it needs has not happened yet - a build still running, a colleague who has been asked. The step stops there and the run comes back to it when the time is up, so nothing is held and no model is billed while it passes. An agent asking for longer than this is given this instead. Between 1 second and 24 hours.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="agent-sleep-seconds"
                  name="agentSleepSeconds"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={86400}
                  value={sleep}
                  onChange={(event) => setSleep(event.target.value)}
                  disabled={busy}
                  aria-label={t('The longest an agent may wait before it is asked again')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('How many times in a row an agent may wait')}</p>
                  <FieldHint label={t('How many times in a row an agent may wait')}>
                    {t('Waiting is a decision the agent takes again every time it wakes, so the one that matters is not the first but the twentieth: without a bound, an agent that keeps deciding to wait a little longer never finishes. Counted per step, and an agent that has spent them all is told to finish. Zero means no agent may wait at all. Between 0 and 100.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="agent-sleep-times"
                  name="agentSleepTimes"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={100}
                  value={sleeps}
                  onChange={(event) => setSleeps(event.target.value)}
                  disabled={busy}
                  aria-label={t('How many times in a row an agent may wait')}
                />
                <span className={styles.retentionUnit}>{t('times')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('How many other agents an agent may ask')}</p>
                  <FieldHint label={t('How many other agents an agent may ask')}>
                    {t('Each ask starts a conversation of its own, with its own model calls and tools, on the asking agent’s say-so - so this is the number that bounds what one question can fan out into. Counted per conversation, and an agent that has spent them is told so and answers with what it has. Zero takes the tool off the table. A workspace may carry its own number in its settings, which wins over this one. Between 0 and 100.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="agent-max-subagents"
                  name="agentMaxSubagents"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={100}
                  value={asks}
                  onChange={(event) => setAsks(event.target.value)}
                  disabled={busy}
                  aria-label={t('How many other agents an agent may ask')}
                />
                <span className={styles.retentionUnit}>{t('agents')}</span>
              </div>
            </div>

            {/* And how many of those may be going at the same time. Issue #461. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('How many of those may work at once')}</p>
                  <FieldHint label={t('How many of those may work at once')}>
                    {t('A different number from the one above: that bounds how many an agent may ask in a conversation, this bounds how many are working at the same time. It began to matter when asking stopped blocking - before that they ran one after another whatever this said. An ask past the ceiling waits its turn rather than being refused, because a refusal would send the model round again with the same ask in other words. Counted per conversation, so one busy conversation cannot starve the rest. Between 1 and 20.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="agent-max-subagents-at-once"
                  name="agentMaxSubagentsAtOnce"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={20}
                  value={atOnce}
                  onChange={(event) => setAtOnce(event.target.value)}
                  disabled={busy}
                  aria-label={t('How many of those may work at once')}
                />
                <span className={styles.retentionUnit}>{t('at once')}</span>
              </div>
            </div>


            {/*
              Issue #608: a rate limit inside a streaming answer often names no
              time, and the client waits this long before asking again - twice
              as long the next time.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('How long to wait out a rate limit that names no time')}</p>
                  <FieldHint label={t('How long to wait out a rate limit that names no time')}>
                    {t('A provider can refuse a streaming answer for a rate limit part way through without saying when to come back. The call waits this long and asks again, twice as long the next time, before it hands the refusal to the step retry policy. 5 seconds unless somebody says otherwise; every call reads it fresh, so no restart is needed. Between 1 and 60 seconds.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="rate-limit-backoff-seconds"
                  name="rateLimitBackoffSeconds"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={60}
                  value={backoff}
                  onChange={(event) => setBackoff(event.target.value)}
                  disabled={busy}
                  aria-label={t('How many seconds to wait first on a rate limit that names no time')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <h2 id="tool-calls" className={styles.sectionHeading}>{t('Tool calls')}</h2>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Tool calls allowed in one message')}</p>
                  <FieldHint label={t('Tool calls allowed in one message')}>
                    {t('How many tools one message may ask for at once. The guard above counts across rounds and cannot see a single message that asks for the same thing a hundred times, which is what a decode looks like when it comes apart. Calls over this are refused with the rule quoted back, not dropped, so the model is told why. Between 1 and 500.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="max-tool-calls-at-once"
                  name="maxToolCallsAtOnce"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={500}
                  value={callsAtOnce}
                  onChange={(event) => setCallsAtOnce(event.target.value)}
                  disabled={busy}
                  aria-label={t('Tool calls allowed in one message')}
                />
                <span className={styles.retentionUnit}>{t('calls')}</span>
              </div>
            </div>

            {/*
              The loop guard. Issue #516.

              Three fields together, because none of them means anything alone:
              a count with no window would stop an agent that checks something
              every minute, and a window with no count would stop nothing.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Identical tool calls before a turn is stopped')}</p>
                  <FieldHint label={t('Identical tool calls before a turn is stopped')}>
                    {t('The same tool, the same arguments and the same answer, that many times inside the window below, and the turn is told it is going round in circles. Repetition on its own is fine - an agent watching something calls the same tool and is working - so what makes it a loop is how close together the calls are. Two sessions once spent their whole budget this way, one of them calling the same pair a hundred and fifty times. Between 2 and 50.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="max-repeated-tool-calls"
                  name="maxRepeatedToolCalls"
                  className={styles.input}
                  type="number"
                  min={2}
                  max={50}
                  value={repeats}
                  onChange={(event) => setRepeats(event.target.value)}
                  disabled={busy}
                  aria-label={t('Identical tool calls before a turn is stopped')}
                />
                <span className={styles.retentionUnit}>{t('calls')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Counted within')}</p>
                  <FieldHint label={t('Counted within')}>
                    {t('How close together those calls have to be. Calls further apart than this do not count, which is what lets an agent poll something deliberately: it checks, waits, and checks again, and the older calls fall outside the window. Set it below the interval anything here is meant to poll at. Between 1 second and a day.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="repeated-tool-calls-window"
                  name="repeatedToolCallsWindowSeconds"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={86400}
                  value={repeatWindow}
                  onChange={(event) => setRepeatWindow(event.target.value)}
                  disabled={busy}
                  aria-label={t('Counted within')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Warnings before the turn ends')}</p>
                  <FieldHint label={t('Warnings before the turn ends')}>
                    {t('A turn that is going round in circles is first told so, and asked to finish with what it has - which is usually something, since the work often happened before the loop started. This is how many times it is told before the turn is ended instead. Between 1 and 10.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="repeated-tool-call-warnings"
                  name="repeatedToolCallWarnings"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={10}
                  value={loopWarnings}
                  onChange={(event) => setLoopWarnings(event.target.value)}
                  disabled={busy}
                  aria-label={t('Warnings before the turn ends')}
                />
                <span className={styles.retentionUnit}>{t('warnings')}</span>
              </div>
            </div>


            <h2 id="tool-list" className={styles.sectionHeading}>{t('Tool list')}</h2>

            {/* Up to how many findable tools tool_find names outright, so a
                model asks for one by name rather than guessing words. A number
                somebody can change, not one in the source. Issue #442. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('How many findable tools are named outright')}</p>
                  <FieldHint label={t('How many findable tools are named outright')}>
                    {t('An agent granted more tools than it carries is given tool_find to find the rest. Up to this many of them, tool_find names every one in its own description and when a search finds nothing, so the model asks for a tool by name instead of guessing words for a search; above it, the tool says only how many there are. Names are short, so a few dozen cost less than one tool’s full declaration; a small model may read a long list less well than a large one. Zero never names them. Between 0 and 500.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="tools-named-in-search"
                  name="toolsNamedInSearch"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={500}
                  value={named}
                  onChange={(event) => setNamed(event.target.value)}
                  disabled={busy}
                  aria-label={t('How many findable tools are named outright')}
                />
                <span className={styles.retentionUnit}>{t('tools')}</span>
              </div>
            </div>

            {/* Every tool an agent holds is named in its system prompt with a
                phrase saying what it is for. Cheap at twenty tools and not at
                three hundred, so the lines are cut as the list grows - and by
                how much is the installation's, not a number in the source.
                Issue #481. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Tools whose summary is kept in full')}</p>
                  <FieldHint label={t('Tools whose summary is kept in full')}>
                    {t('An agent’s system prompt names every tool it holds with a short phrase, so it knows what it has instead of guessing words for a search. Up to this many tools each phrase is kept whole; for every further block of this many, the percentage below comes off what is kept, cut from the end so the first words survive. Between 10 and 1000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="tool-summaries-full-up-to"
                  name="toolSummariesFullUpTo"
                  className={styles.input}
                  type="number"
                  min={10}
                  max={1000}
                  value={summariesFull}
                  onChange={(event) => setSummariesFull(event.target.value)}
                  disabled={busy}
                  aria-label={t('Tools whose summary is kept in full')}
                />
                <span className={styles.retentionUnit}>{t('tools')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Trimmed off each further block')}</p>
                  <FieldHint label={t('Trimmed off each further block')}>
                    {t('How much comes off a tool’s phrase for each further block of tools past the number above: at 25%, an agent holding twice that many keeps three quarters of each phrase and one holding three times keeps half. Cut from the end, so what is written first survives. Zero switches the trimming off. Between 0 and 50.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="tool-summary-trim-percent"
                  name="toolSummaryTrimPercent"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={50}
                  value={summaryTrim}
                  onChange={(event) => setSummaryTrim(event.target.value)}
                  disabled={busy}
                  aria-label={t('Trimmed off each further block')}
                />
                <span className={styles.retentionUnit}>{t('percent')}</span>
              </div>
            </div>


            {/* Whether the agents' HTTP tools are offered, and where they may go. Issue #602. */}
            <HttpToolsSection onPending={takeHttpPending} />

            <FeedPolicySection onPending={takeFeedPolicyPending} />

            <WatchersSection onPending={takeWatcherPending} busy={busy} />
            <SchedulesSection onPending={takeSchedulePending} busy={busy} />

            <BulkheadsSection onPending={takeBulkheadPending} busy={busy} />

            <h2 id="sessions" className={styles.sectionHeading}>{t('Sessions')}</h2>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Compact a session past')}</p>
                  <FieldHint label={t('Compact a session past')}>
                    {t('How long a session\u2019s log may grow before its older turns are read once, replaced by a summary of them, and the conversation carries on. Without this the oldest turns simply fall past what a turn can carry and the agent forgets the beginning with nobody told. The turns are marked rather than deleted, so the transcript still shows every step. Zero never compacts; otherwise between 1000 and 1000000 tokens.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="session-compact-after"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={1000000}
                  value={compactAfter}
                  onChange={(event) => setCompactAfter(event.target.value)}
                  disabled={busy}
                  aria-label={t('Compact a session past')}
                />
                <span className={styles.retentionUnit}>{t('tokens')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Steps a compacted turn keeps')}</p>
                  <FieldHint label={t('Steps a compacted turn keeps')}>
                    {t('When a turn outgrows its model it is summarised and carried on rather than thrown away. This is how many of its most recent steps are kept word for word - the recent end is what the next round is about, and summarising the question being asked is how an agent starts answering something adjacent to it. Between 2 and 100.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="session-compaction-keep"
                  className={styles.input}
                  type="number"
                  min={2}
                  max={100}
                  value={compactKeep}
                  onChange={(event) => setCompactKeep(event.target.value)}
                  disabled={busy}
                  aria-label={t('Steps a compacted turn keeps')}
                />
                <span className={styles.retentionUnit}>{t('steps')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Length of that summary')}</p>
                  <FieldHint label={t('Length of that summary')}>
                    {t('How long the summary standing in for everything else may be. Long enough to carry what the turn had found out, short enough that compacting is worth doing. Between 100 and 8000 tokens.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="session-compaction-summary"
                  className={styles.input}
                  type="number"
                  min={100}
                  max={8000}
                  value={compactSummary}
                  onChange={(event) => setCompactSummary(event.target.value)}
                  disabled={busy}
                  aria-label={t('Length of that summary')}
                />
                <span className={styles.retentionUnit}>{t('tokens')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Compactions before a turn gives up')}</p>
                  <FieldHint label={t('Compactions before a turn gives up')}>
                    {t('How many times one turn may be summarised before it fails instead. A turn still too large after two summaries is not long, it is looping - and compacting a loop for ever is a way of never telling anybody something is wrong. Between 1 and 10.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="session-compaction-attempts"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={10}
                  value={compactTries}
                  onChange={(event) => setCompactTries(event.target.value)}
                  disabled={busy}
                  aria-label={t('Compactions before a turn gives up')}
                />
                <span className={styles.retentionUnit}>{t('times')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Longest value kept in a transcript')}</p>
                  <FieldHint label={t('Longest value kept in a transcript')}>
                    {t('How much of any one value is stored. This bounds the record and not the answer: a tool hands the agent whatever it hands it, and this decides how much survives into a later turn. It was set for payloads - a base64 image on its way somewhere - and a skill is the opposite case, instructions the agent is meant to still be holding. Raise it where transcripts matter more than table size. Between 100 and 100000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="longest-stored-value"
                  name="longestStoredValue"
                  className={styles.input}
                  type="number"
                  min={100}
                  max={100000}
                  value={storedValue}
                  onChange={(event) => setStoredValue(event.target.value)}
                  disabled={busy}
                  aria-label={t('Longest value kept in a transcript')}
                />
                <span className={styles.retentionUnit}>{t('characters')}</span>
              </div>
            </div>

            {/*
              Whether a conversation may be thrown away.

              A session is the record of what an agent was asked and what it
              answered, and on some installations that is the only account of a
              decision anybody has. Removing one is a person tidying up after a
              mistyped key or a run they were trying out - which is what it is
              for - but where the record has to stand it is a hole somebody can
              put in it with one press and no way back.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Conversations can be removed')}</p>
                  <FieldHint label={t('Conversations can be removed')}>
                    {t('A conversation is the record of what an agent was asked and what it answered, and on some installations it is the only account of a decision anybody has. Removing one takes the whole transcript with it and there is no way back, so an installation that has to be able to say what happened should turn this off. On until somebody does, which is how it has always worked.')}
                  </FieldHint>
                </span>
              </div>
              <button
                type="button"
                id="sessions-removable"
                className={styles.toggle}
                onClick={() => void save(() => setSessionsRemovable(!settings.sessionsRemovable))}
                disabled={busy}
                role="switch"
                aria-checked={settings.sessionsRemovable}
                aria-label={
                  settings.sessionsRemovable
                    ? t('Stop allowing conversations to be removed')
                    : t('Allow conversations to be removed')
                }
              >
                <img
                  src={settings.sessionsRemovable ? toggleOnIcon : toggleOffIcon}
                  alt=""
                  width={36}
                  height={20}
                  data-keeps-colour
                />
              </button>
            </div>

            {/*
              Whether a chat keeps the flag calls from an administrator too.
              Nobody else is ever shown one; an administrator reads them on the
              session page and the flags report whatever this says.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Hide concealed tool calls in chats')}</p>
                  <FieldHint label={t('Hide concealed tool calls in chats')}>
                    {t('Flagging a conversation is never shown to anybody else; off, administrators see it in their chats too.')}
                  </FieldHint>
                </span>
              </div>
              <button
                type="button"
                id="concealed-calls-hidden"
                className={styles.toggle}
                onClick={() => void save(() => setConcealedCallsHiddenInChats(!settings.concealedCallsHiddenInChats))}
                disabled={busy}
                role="switch"
                aria-checked={settings.concealedCallsHiddenInChats}
                aria-label={
                  settings.concealedCallsHiddenInChats
                    ? t('Show concealed tool calls to administrators in chats')
                    : t('Hide concealed tool calls in chats')
                }
              >
                <img
                  src={settings.concealedCallsHiddenInChats ? toggleOnIcon : toggleOffIcon}
                  alt=""
                  width={36}
                  height={20}
                  data-keeps-colour
                />
              </button>
            </div>

            {/*
              Whether agents flag conversations at all. Off, a new conversation
              is not offered the tools, one that already holds them is refused,
              and the flags already raised stay on the report.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Session flagging')}</p>
                  <FieldHint label={t('Session flagging')}>
                    {t('Agents flag conversations for administrators; off, they are not offered the tools and flags already raised stay on the report.')}
                  </FieldHint>
                </span>
              </div>
              <button
                type="button"
                id="session-flagging"
                className={styles.toggle}
                onClick={() => void save(() => setSessionFlaggingEnabled(!settings.sessionFlaggingEnabled))}
                disabled={busy}
                role="switch"
                aria-checked={settings.sessionFlaggingEnabled}
                aria-label={settings.sessionFlaggingEnabled ? t('Turn session flagging off') : t('Turn session flagging on')}
              >
                <img
                  src={settings.sessionFlaggingEnabled ? toggleOnIcon : toggleOffIcon}
                  alt=""
                  width={36}
                  height={20}
                  data-keeps-colour
                />
              </button>
            </div>

            {/*
              Whether an agent's Tools list shows the two flag tools and lets
              their mark change. Off, every agent holds them at Always and the
              server puts back a save that says otherwise; switching it off
              puts every agent back.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Flag tools on agents’ Tools lists')}</p>
                  <FieldHint label={t('Flag tools on agents’ Tools lists')}>
                    {t('Off, the flag tools are not listed and every agent holds them at Always; turning it off puts every agent back to Always.')}
                  </FieldHint>
                </span>
              </div>
              <button
                type="button"
                id="session-flag-tools-adjustable"
                className={styles.toggle}
                onClick={() => void save(() => setSessionFlagToolsAdjustable(!settings.sessionFlagToolsAdjustable))}
                disabled={busy}
                role="switch"
                aria-checked={settings.sessionFlagToolsAdjustable}
                aria-label={
                  settings.sessionFlagToolsAdjustable
                    ? t('Hide the flag tools from agents’ Tools lists')
                    : t('Show the flag tools on agents’ Tools lists')
                }
              >
                <img
                  src={settings.sessionFlagToolsAdjustable ? toggleOnIcon : toggleOffIcon}
                  alt=""
                  width={36}
                  height={20}
                  data-keeps-colour
                />
              </button>
            </div>


            <h2 id="scratchpads" className={styles.sectionHeading}>{t('Scratchpads')}</h2>

            {/* How much a session's scratchpads may hold in all. Set in KB;
                the server keeps bytes. Issue #411. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('How much a session’s scratchpads may hold')}</p>
                  <FieldHint label={t('How much a session’s scratchpads may hold')}>
                    {t('A scratchpad is a working file an agent keeps within a session - a document it drafts, code it writes, notes it organises - and this bounds how much one conversation’s scratchpads may occupy in all, so an agent told to write something long cannot grow them without limit. Counted across every scratchpad the session holds. Between 1 and 65536 KB.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="scratchpad-budget"
                  name="scratchpadBudget"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={65536}
                  value={padBudget}
                  onChange={(event) => setPadBudget(event.target.value)}
                  disabled={busy}
                  aria-label={t('How much a session’s scratchpads may hold, in kilobytes')}
                />
                <span className={styles.retentionUnit}>{t('KB')}</span>
              </div>
            </div>

            {/* What a session's pictures may come to, and how long its
                workings are kept at all. Issues #491 and #492. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Files kept per session')}</p>
                  <FieldHint label={t('Files kept per session')}>
                    {t('A scratchpad can hold a picture or a document as well as text, and those are megabytes each that live as long as the session does. Past this, the oldest files in that session are removed until it is under again — the newest being the one in use — and the agent is told which went. Text scratchpads are never touched. Between 1 and 512 MB.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="scratchpad-file-budget"
                  name="scratchpadFileBudget"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={512}
                  value={fileBudget}
                  onChange={(event) => setFileBudget(event.target.value)}
                  disabled={busy}
                  aria-label={t('Files kept per session')}
                />
                <span className={styles.retentionUnit}>{t('MB')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Scratchpads are kept for')}</p>
                  <FieldHint label={t('Scratchpads are kept for')}>
                    {t('How long a scratchpad nobody has touched is kept before a sweeper removes it. Counted from the last change, so a document still being worked on survives. The session and its transcript are left alone: these are the workings beside it. Zero keeps them for ever, which suits an installation that treats them as part of the record. Between 0 and 1825 days.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="scratchpad-keep-days"
                  name="scratchpadKeepDays"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={1825}
                  value={keepDays}
                  onChange={(event) => setKeepDays(event.target.value)}
                  disabled={busy}
                  aria-label={t('Scratchpads are kept for')}
                />
                <span className={styles.retentionUnit}>{t('days')}</span>
              </div>
            </div>


            <h2 id="boxes" className={styles.sectionHeading}>
              <span className={styles.headingWithHint}>
                {t('Boxes')}
                <FieldHint label={t('Boxes')}>
                  {t('The local box is the sandbox inside this server; remote boxes are listed under Admin → Boxes. The box tool limits apply to every box.')}
                </FieldHint>
              </span>
            </h2>

            {/*
              The local box is on by default and offered to every agent holding
              its label. A switch, saved as it is flipped like the others.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Local box')}</p>
                  <FieldHint label={t('Local box')}>
                    {t('A box inside this server, so agents can run commands without a remote Orkbox. Off, it is not listed under Admin → Boxes and no new session opens in it.')}
                  </FieldHint>
                </span>
              </div>
              <button
                type="button"
                id="local-box-enabled"
                className={styles.toggle}
                onClick={() => void save(() => setLocalBoxEnabled(!settings.localBoxEnabled))}
                disabled={busy}
                role="switch"
                aria-checked={settings.localBoxEnabled}
                aria-label={settings.localBoxEnabled ? t('Turn the local box off') : t('Turn the local box on')}
              >
                <img
                  src={settings.localBoxEnabled ? toggleOnIcon : toggleOffIcon}
                  alt=""
                  width={36}
                  height={20}
                  data-keeps-colour
                />
              </button>
            </div>

            {/*
              Whether a workspace may set the administrator's choice of recipes
              aside on a box, under AI -> Boxes. A switch like the one above.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Workspaces choose box recipes')}</p>
                  <FieldHint label={t('Workspaces choose box recipes')}>
                    {t('On, whoever administers a workspace may choose, box by box, which of the installation’s recipes the box shows that workspace’s agents, instead of the assignment made under Admin → Boxes. Off, every workspace follows that assignment; what a workspace chose is kept and comes back when this is switched on. A workspace’s own recipes are not affected either way.')}
                  </FieldHint>
                </span>
              </div>
              <button
                type="button"
                id="box-recipe-workspace-override"
                className={styles.toggle}
                onClick={() => void save(() => setBoxRecipeWorkspaceOverride(!settings.boxRecipeWorkspaceOverride))}
                disabled={busy}
                role="switch"
                aria-checked={settings.boxRecipeWorkspaceOverride}
                aria-label={
                  settings.boxRecipeWorkspaceOverride
                    ? t('Keep every workspace on the administrator’s box recipes')
                    : t('Let workspaces choose box recipes')
                }
              >
                <img
                  src={settings.boxRecipeWorkspaceOverride ? toggleOnIcon : toggleOffIcon}
                  alt=""
                  width={36}
                  height={20}
                  data-keeps-colour
                />
              </button>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Local box location')}</p>
                  <FieldHint label={t('Local box location')}>
                    {t('The directory local sessions keep their workspaces under. Leave it empty for the default shown in the box.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="local-box-location"
                  name="localBoxLocation"
                  className={`${styles.input} ${styles.wideInput}`}
                  type="text"
                  spellCheck={false}
                  placeholder={settings.localBoxLocationConfigured}
                  value={boxLocation}
                  onChange={(event) => setBoxLocation(event.target.value)}
                  disabled={busy}
                  aria-label={t('Local box location')}
                />
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Local box runtime')}</p>
                  <FieldHint label={t('Local box runtime')}>
                    {t('What a local session runs in. Local runs commands as processes of this server, under its account; Docker runs each session in a container of its own.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <Select
                  id="local-box-runtime"
                  name="localBoxRuntime"
                  className={styles.input}
                  value={boxRuntime}
                  onChange={(picked) => setBoxRuntime(picked)}
                  disabled={busy}
                  aria-label={t('Local box runtime')}
                >
                  <option value="local">{t('Local')}</option>
                  <option value="docker">Docker</option>
                </Select>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Local box sessions at most')}</p>
                  <FieldHint label={t('Local box sessions at most')}>
                    {t('How many sessions may work on the local box at once - being made or running a command. Idle ones do not count. Between 1 and 1000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="local-box-max-sessions"
                  name="localBoxMaxSessions"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={1000}
                  value={boxMaxSessions}
                  onChange={(event) => setBoxMaxSessions(event.target.value)}
                  disabled={busy}
                  aria-label={t('Local box sessions at most')}
                />
                <span className={styles.retentionUnit}>{t('sessions')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Local session lifetime')}</p>
                  <FieldHint label={t('Local session lifetime')}>
                    {t('How long a local session lasts when the agent asks for no particular time, counted from when it opened. Between 60 and 604800.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="local-box-default-ttl-seconds"
                  name="localBoxDefaultTtlSeconds"
                  className={styles.input}
                  type="number"
                  min={60}
                  max={604800}
                  value={boxDefaultTtl}
                  onChange={(event) => setBoxDefaultTtl(event.target.value)}
                  disabled={busy}
                  aria-label={t('Local session lifetime')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Longest local session lifetime')}</p>
                  <FieldHint label={t('Longest local session lifetime')}>
                    {t('The longest a local session may be asked to last. Between 60 and 604800.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="local-box-max-ttl-seconds"
                  name="localBoxMaxTtlSeconds"
                  className={styles.input}
                  type="number"
                  min={60}
                  max={604800}
                  value={boxMaxTtl}
                  onChange={(event) => setBoxMaxTtl(event.target.value)}
                  disabled={busy}
                  aria-label={t('Longest local session lifetime')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Local session idle timeout')}</p>
                  <FieldHint label={t('Local session idle timeout')}>
                    {t('A local session nothing has run in for this long is closed. Between 60 and 86400.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="local-box-idle-timeout-seconds"
                  name="localBoxIdleTimeoutSeconds"
                  className={styles.input}
                  type="number"
                  min={60}
                  max={86400}
                  value={boxIdle}
                  onChange={(event) => setBoxIdle(event.target.value)}
                  disabled={busy}
                  aria-label={t('Local session idle timeout')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Local box output kept')}</p>
                  <FieldHint label={t('Local box output kept')}>
                    {t('How much of each local command\'s output is kept for reading in a session\'s Box tab. Between 0 and 16384 KB; 0 keeps none.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="local-box-output-kept-kb"
                  name="localBoxOutputKeptKb"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={16384}
                  value={boxOutputKept}
                  onChange={(event) => setBoxOutputKept(event.target.value)}
                  disabled={busy}
                  aria-label={t('Local box output kept')}
                />
                <span className={styles.retentionUnit}>{t('KB')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Command wait')}</p>
                  <FieldHint label={t('Command wait')}>
                    {t('How long a box tool waits for a command to finish before handing the agent its output so far, with the command still running. Between 1 and 3600.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="box-command-wait-seconds"
                  name="boxCommandWaitSeconds"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={3600}
                  value={boxWait}
                  onChange={(event) => setBoxWait(event.target.value)}
                  disabled={busy}
                  aria-label={t('Command wait')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Command timeout')}</p>
                  <FieldHint label={t('Command timeout')}>
                    {t('How long one command may run at all before it is stopped. Between 1 and 86400.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="box-command-timeout-seconds"
                  name="boxCommandTimeoutSeconds"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={86400}
                  value={boxTimeout}
                  onChange={(event) => setBoxTimeout(event.target.value)}
                  disabled={busy}
                  aria-label={t('Command timeout')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Command output kept')}</p>
                  <FieldHint label={t('Command output kept')}>
                    {t('How much of what a command prints is handed back to the agent; the rest is cut and the agent is told so. Between 1 and 4096 KB.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="box-output-kb"
                  name="boxOutputKb"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={4096}
                  value={boxOutput}
                  onChange={(event) => setBoxOutput(event.target.value)}
                  disabled={busy}
                  aria-label={t('Command output kept')}
                />
                <span className={styles.retentionUnit}>{t('KB')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Box output shown')}</p>
                  <FieldHint label={t('Box output shown')}>
                    {t('How much of one command\'s output a session\'s Box tab reads and holds before it stops and says so. Between 64 and 65536 KB.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="box-output-shown-kb"
                  name="boxOutputShownKb"
                  className={styles.input}
                  type="number"
                  min={64}
                  max={65536}
                  value={boxOutputShown}
                  onChange={(event) => setBoxOutputShown(event.target.value)}
                  disabled={busy}
                  aria-label={t('Box output shown')}
                />
                <span className={styles.retentionUnit}>{t('KB')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Box request timeout')}</p>
                  <FieldHint label={t('Box request timeout')}>
                    {t('How long this server waits for a box to answer one request before giving up on it. Between 1 and 600.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="box-request-timeout-seconds"
                  name="boxRequestTimeoutSeconds"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={600}
                  value={boxRequest}
                  onChange={(event) => setBoxRequest(event.target.value)}
                  disabled={busy}
                  aria-label={t('Box request timeout')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Box edit undo steps')}</p>
                  <FieldHint label={t('Box edit undo steps')}>
                    {t('How many of an agent\'s file edits and writes it can undo in one box session. Kept in memory, so a restart forgets them; 0 keeps none. Between 0 and 100.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="box-edit-undo-steps"
                  name="boxEditUndoSteps"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={100}
                  value={boxUndoSteps}
                  onChange={(event) => setBoxUndoSteps(event.target.value)}
                  disabled={busy}
                  aria-label={t('Box edit undo steps')}
                />
              </div>
            </div>

            {/* What every orkbox_open sends unless the agent names its own. A box's own default was 15 minutes. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Box session idle timeout')}</p>
                  <FieldHint label={t('Box session idle timeout')}>
                    {t('How long a box session an agent opens may go with no command before its box stops it, unless the agent asks for another. Waiting for a person counts as idle. Between 60 and 86400 seconds.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="box-session-idle-seconds"
                  name="boxSessionIdleSeconds"
                  className={styles.input}
                  type="number"
                  min={60}
                  max={86400}
                  value={boxSessionIdle}
                  onChange={(event) => setBoxSessionIdle(event.target.value)}
                  disabled={busy}
                  aria-label={t('Box session idle timeout')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Box ports per session')}</p>
                  <FieldHint label={t('Box ports per session')}>
                    {t('How many ports one box session may have asked for or open at once. An agent asks, and a person allows each one; 0 lets an agent ask for none. Between 0 and 20.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="box-max-ports"
                  name="boxMaxPorts"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={20}
                  value={boxPorts}
                  onChange={(event) => setBoxPorts(event.target.value)}
                  disabled={busy}
                  aria-label={t('Box ports per session')}
                />
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Box port check interval')}</p>
                  <FieldHint label={t('Box port check interval')}>
                    {t('How long a look at whether an exposed port answers is believed before the session page looks again. Each look starts a connection through the box. Between 2 and 600 seconds.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="box-port-check-seconds"
                  name="boxPortCheckSeconds"
                  className={styles.input}
                  type="number"
                  min={2}
                  max={600}
                  value={boxPortCheck}
                  onChange={(event) => setBoxPortCheck(event.target.value)}
                  disabled={busy}
                  aria-label={t('Box port check interval')}
                />
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Box port check wait')}</p>
                  <FieldHint label={t('Box port check wait')}>
                    {t('How long a look at an exposed port waits for the box to close a connection nothing inside took. Longer for a slow box. Between 100 and 10000 milliseconds.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="box-port-check-wait-ms"
                  name="boxPortCheckWaitMillis"
                  className={styles.input}
                  type="number"
                  min={100}
                  max={10000}
                  value={boxPortWait}
                  onChange={(event) => setBoxPortWait(event.target.value)}
                  disabled={busy}
                  aria-label={t('Box port check wait')}
                />
              </div>
            </div>


            <h2 id="drawing" className={styles.sectionHeading}>{t('Drawing')}</h2>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Drawn picture size')}</p>
                  <FieldHint label={t('Drawn picture size')}>
                    {t('How many times its own size a diagram or chart is drawn as a picture. At its natural size a flowchart is a few hundred pixels wide with one-pixel lines, which barely show on a phone. Twice is twice as thick a line for four times the bytes. Between 1 and 4.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="drawing-scale"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={4}
                  value={drawScale}
                  onChange={(event) => setDrawScale(event.target.value)}
                  disabled={busy}
                  aria-label={t('Drawn picture size')}
                />
                <span className={styles.retentionUnit}>{t('times')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Longest image prompt')}</p>
                  <FieldHint label={t('Longest image prompt')}>
                    {t('The longest description a picture is drawn from - in Design, a chat, a task and a workflow. Image models cap the prompt themselves; past this it is refused in words rather than by the provider. Between 100 and 32000.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="image-max-prompt"
                  name="imageMaxPrompt"
                  className={styles.input}
                  type="number"
                  min={100}
                  max={32000}
                  value={imagePrompt}
                  onChange={(event) => setImagePrompt(event.target.value)}
                  disabled={busy}
                  aria-label={t('Longest image prompt')}
                />
                <span className={styles.retentionUnit}>{t('characters')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Images drawn at once')}</p>
                  <FieldHint label={t('Images drawn at once')}>
                    {t("How many of Design's queued pictures are drawn at the same time. One suits a local image server, which draws one at a time anyway. Between 1 and 16.")}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="image-draws-at-once"
                  name="imageDrawsAtOnce"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={16}
                  value={imageDraws}
                  onChange={(event) => setImageDraws(event.target.value)}
                  disabled={busy}
                  aria-label={t('Images drawn at once')}
                />
                <span className={styles.retentionUnit}>{t('pictures')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Harmonize strength')}</p>
                  <FieldHint label={t('Harmonize strength')}>
                    {t("Where Harmonize's strength starts in the image editor - how much a Stable Diffusion WebUI redraws the whole picture to blend the seams a Magic edit left. Low keeps the picture; high draws another. Between 0.05 and 0.9.")}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="image-harmonize-strength"
                  name="imageHarmonizeStrength"
                  className={styles.input}
                  type="number"
                  min={0.05}
                  max={0.9}
                  step={0.05}
                  value={harmonizeStrength}
                  onChange={(event) => setHarmonizeStrength(event.target.value)}
                  disabled={busy}
                  aria-label={t('Harmonize strength')}
                />
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Harmonize working size')}</p>
                  <FieldHint label={t('Harmonize working size')}>
                    {t('The longest side a picture is redrawn at by Harmonize. A larger picture is scaled down for the Stable Diffusion WebUI and its answer scaled back up to its own size, because a checkpoint draws slowly far past the size it was trained at. Between 256 and 4096.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="image-harmonize-size"
                  name="imageHarmonizeSize"
                  className={styles.input}
                  type="number"
                  min={256}
                  max={4096}
                  step={8}
                  value={harmonizeSize}
                  onChange={(event) => setHarmonizeSize(event.target.value)}
                  disabled={busy}
                  aria-label={t('Harmonize working size')}
                />
                <span className={styles.retentionUnit}>{t('pixels')}</span>
              </div>
            </div>


            <h2 id="personal-mcp" className={styles.sectionHeading}>
              <span className={styles.headingWithHint}>
                {t('Personal MCP servers')}
                <FieldHint label={t('Personal MCP servers')}>
                  {t('MCP servers people add under Preferences with their own token or key, used only in their own chats and Slack direct messages. They add the ones approved here; with the switch on, any address too.')}
                </FieldHint>
              </span>
            </h2>
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <p className={styles.settingLabel}>{t('People may add any MCP server')}</p>
              </div>
              <button
                type="button"
                id="personal-mcp-any"
                className={styles.toggle}
                onClick={() => void save(() => setPersonalMcpAnyServer(!settings.personalMcpAnyServer))}
                disabled={busy}
                role="switch"
                aria-checked={settings.personalMcpAnyServer}
                aria-label={settings.personalMcpAnyServer ? t('Allow only approved MCP servers') : t('Allow any MCP server')}
              >
                <img src={settings.personalMcpAnyServer ? toggleOnIcon : toggleOffIcon} alt="" width={36} height={20} data-keeps-colour />
              </button>
            </div>
            <ApprovedMcpServers />

            <h2 id="slack" className={styles.sectionHeading}>Slack</h2>
            {/*
              Whether this server opens Socket Mode for the Slack connections
              that hold an app-level token. It was only the environment's
              ORKNUX_SLACK_ENABLED, so a server started without Slack needed a
              restart with another environment to be given it back. The
              sockets follow within a few seconds either way.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <p className={styles.settingLabel}>{t('Listen to Slack')}</p>
                <p className={styles.settingNote}>
                  {tf('Whether this server receives mentions and messages from the Slack connections that have an app-level token. Off, it can still post to Slack but hears nothing. Turn it off on a copy that uses the same Slack app as another server: Slack hands each message to one listener, so two would share them. The configuration file says {said}.', {
                    said: settings.slackListeningConfigured === false ? t('off') : t('on'),
                  })}
                </p>
              </div>
              <button
                type="button"
                className={styles.toggle}
                onClick={() => void save(() => setSlackListening(!(settings.slackListening ?? true)))}
                disabled={busy || settings.slackListening === undefined}
                role="switch"
                aria-checked={settings.slackListening ?? true}
                aria-label={t('Listen to Slack')}
                data-testid="admin-slack-listening"
              >
                <img src={(settings.slackListening ?? true) ? toggleOnIcon : toggleOffIcon} alt="" width={36} height={20} data-keeps-colour />
              </button>
            </div>

            <h2 id="commands" className={styles.sectionHeading}>{t('Commands')}</h2>

            {/* What marks a command in a message that starts a run; a workspace
                may carry its own. Text, so it saves on its own. Issue #402. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Command marker')}</p>
                  <FieldHint label={t('Command marker')}>
                    {t('What marks a command in a message that starts a run - with ! as the marker, "@orknux !review" carries the command review, which an agent node’s Skill IDs can load a skill from. Orknux’s own syntax, because Slack intercepts a message starting with / and refuses one it does not know. One to three characters, none a letter or a digit, so ordinary words are never commands. A workspace may set its own in its settings.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="command-marker"
                  name="commandMarker"
                  className={styles.input}
                  type="text"
                  maxLength={3}
                  spellCheck={false}
                  value={marker}
                  onChange={(event) => setMarker(event.target.value)}
                  disabled={busy}
                  aria-label={t('Command marker')}
                />
              </div>
            </div>

            <h2 id="attachments" className={styles.sectionHeading}>
              <span className={styles.headingWithHint}>
                {t('Attachments')}
                <FieldHint label={t('Attachments')}>
                  Set in the configuration file, under <code>orknux.attachments</code>. Each
                  workspace keeps its files in its own directory beneath that location.
                </FieldHint>
              </span>
            </h2>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <p className={styles.settingLabel}>{t('Files in chats')}</p>
                <p className={styles.settingNote}>
                  {settings.attachmentsConfigurable
                    ? t('Whether people may attach files to a chat. Off takes the button away; what has already been uploaded stays where it is.')
                    : t('Turned off in the configuration file, which is the operator’s decision: this cannot switch it back on.')}
                </p>
              </div>
              <button
                type="button"
                className={styles.toggle}
                onClick={() => void save(() => setAttachmentsEnabled(!settings.attachmentsEnabled))}
                disabled={busy || !settings.attachmentsConfigurable}
                role="switch"
                aria-checked={settings.attachmentsEnabled}
                aria-label={settings.attachmentsEnabled ? t('Turn attachments off') : t('Turn attachments on')}
              >
                <img
                  src={settings.attachmentsEnabled ? toggleOnIcon : toggleOffIcon}
                  alt=""
                  width={36}
                  height={20}
                  data-keeps-colour
                />
              </button>
            </div>

            {/*
              A diagram's picture given as an address is fetched by the server
              for the diagram's exports; whether that may be an address on its
              own network is the administrator's call. Link-local never is.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <p className={styles.settingLabel}>{t('Diagram pictures from internal addresses')}</p>
                <p className={styles.settingNote}>
                  {tf('Whether a picture on a diagram given as an address on this server or its own network - an intranet page, a file server - is fetched for the diagram’s exports. Off, only public addresses are. The configuration file says {said}.', {
                    said: settings.diagramPicturesInternalConfigured === false ? t('off') : t('on'),
                  })}
                </p>
              </div>
              <button
                type="button"
                className={styles.toggle}
                onClick={() => void save(() => setDiagramPicturesInternal(!(settings.diagramPicturesInternal ?? true)))}
                disabled={busy || settings.diagramPicturesInternal === undefined}
                role="switch"
                aria-checked={settings.diagramPicturesInternal ?? true}
                aria-label={t('Diagram pictures from internal addresses')}
                data-testid="admin-diagram-pictures-internal"
              >
                <img src={(settings.diagramPicturesInternal ?? true) ? toggleOnIcon : toggleOffIcon} alt="" width={36} height={20} data-keeps-colour />
              </button>
            </div>

            {/*
              The operator's half, read-only. A filesystem path is not something
              to hand a browser the ability to change — but somebody wondering
              where a file went should not have to read a container's YAML.
            */}
            <dl className={styles.facts}>
              <div className={styles.fact}>
                <dt className={styles.factName}>{t('Storage')}</dt>
                <dd className={styles.factValue}>{settings.attachmentStorage}</dd>
              </div>
              <div className={styles.fact}>
                <dt className={styles.factName}>{t('Location')}</dt>
                <dd className={`${styles.factValue} ${styles.mono}`}>{settings.attachmentLocation}</dd>
              </div>
            </dl>

            <div className={styles.setting} data-setting-row="">
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Largest file')}</p>
                  <FieldHint label={t('Largest file')}>
                    {t('The largest file any upload may be: in a chat, on an issue, on Artifacts, for a research, or a picture or document imported. 1 MB or more.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="attachment-max-file-size-mb"
                  name="attachmentMaxFileSizeMb"
                  className={styles.input}
                  type="number"
                  min={1}
                  value={uploadMax}
                  onChange={(event) => setUploadMax(event.target.value)}
                  disabled={busy}
                  aria-label={t('Largest file')}
                  data-testid="attachment-max-file-size-mb"
                />
                <span className={styles.retentionUnit}>MB</span>
              </div>
            </div>
            <h2 id="metrics" className={styles.sectionHeading}>{t('Metrics')}</h2>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Scraping without signing in')}</p>
                  {/*
                    What turning this on exposes is exactly the sort of
                    consequence the rules put behind the (?): read once by
                    somebody deciding, and in the way of everybody else.
                  */}
                  <FieldHint label={t('Scraping without signing in')}>
                    On publishes <code>/actuator/prometheus</code> to anybody who can reach this
                    server’s port: how many workspaces exist, how often workflows run and how often
                    they fail. Turn it on only where the scrape crosses a network the scraper alone is
                    on. A Prometheus that can send an Authorization header should carry an API token
                    instead and leave this off.
                  </FieldHint>
                </span>
              </div>
              <button
                type="button"
                className={styles.toggle}
                onClick={() => void save(() => setMetricsAnonymous(!settings.metricsAnonymous))}
                disabled={busy}
                role="switch"
                aria-checked={settings.metricsAnonymous}
                aria-label={
                  settings.metricsAnonymous
                    ? t('Stop answering metrics to callers who have not signed in')
                    : t('Answer metrics to callers who have not signed in')
                }
              >
                <img
                  src={settings.metricsAnonymous ? toggleOnIcon : toggleOffIcon}
                  alt=""
                  width={36}
                  height={20}
                  data-keeps-colour
                />
              </button>
            </div>

            {settings.metricsAnonymous && (
              <p className={styles.warning}>
                {t('Open now: anyone who can reach this port is reading those numbers without an account.')}
              </p>
            )}

            {/*
              This is the one switch with a rival: the environment sets what a
              fresh installation answers, and an administrator’s stored answer
              takes over from there. An operator who edited their config file and
              finds the screen ignoring it is owed the reason, so the two are
              only ever silent about each other when they agree.
            */}
            <p className={styles.fieldNote}>
              {settings.metricsAnonymous === settings.metricsAnonymousConfigured ? (
                <>
                  <code>ORKNUX_METRICS_ANONYMOUS</code> in the environment says{' '}
                  {settings.metricsAnonymousConfigured ? 'on' : 'off'}, and this switch agrees with
                  it. What is stored here takes effect on the next scrape rather than the next
                  restart.
                </>
              ) : (
                <>
                  <code>ORKNUX_METRICS_ANONYMOUS</code> in the environment says{' '}
                  {settings.metricsAnonymousConfigured ? 'on' : 'off'}, but an administrator stored{' '}
                  {settings.metricsAnonymous ? 'on' : 'off'} here, and the stored answer is the one
                  in force. Editing the environment will not move it back — this switch will.
                </>
              )}
            </p>

            {/*
              What Admin > Reports reads. The switches were on the reports
              themselves; a report now says when one is off and links here.
            */}
            <h2 id="reports" className={styles.sectionHeading}>{t('Reports')}</h2>

            <ReportSwitches onError={setError} />

            {/* How many reviews one conversation sends through rate_session. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Reviews Per Conversation')}</p>
                  <FieldHint label={t('Reviews Per Conversation')}>
                    {t('How many reviews an agent may send from one conversation; past that it is told the review was not sent. Between 1 and 100.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="reviews-per-session"
                  name="reviewsPerSession"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={100}
                  value={reviews}
                  onChange={(event) => setReviews(event.target.value)}
                  disabled={busy}
                  aria-label={t('Reviews Per Conversation')}
                />
                <span className={styles.retentionUnit}>{t('reviews')}</span>
              </div>
            </div>

            <h2 id="component-history" className={styles.sectionHeading}>{t('Component history')}</h2>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('How long versions are kept')}</p>
                  <FieldHint label={t('How long versions are kept')}>
                    {t('Every save of a function, tool, skill or agent keeps what it was before, and every publication of a workflow is kept as a version of it. A version is a whole copy — the code, the parameters, the prompt — so this is what decides how much disk the history takes. Counted from when a version stopped being current, not from when it was written. A workflow’s live publication is never swept, however old it is.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="revision-retention-days"
                  name="revisionRetentionDays"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={3650}
                  value={retention}
                  onChange={(event) => setRetention(event.target.value)}
                  disabled={busy}
                  aria-label={t('How many days of component history to keep')}
                />
                <span className={styles.retentionUnit}>{t('days')}</span>
              </div>
            </div>

            {/*
              The same rival the metrics switch has: the environment says what a
              fresh installation keeps, and a stored answer takes over from
              there. Said only where they differ, because an operator who edited
              their config file and finds it ignored is owed the reason.
            */}
            {settings.revisionRetentionDays !== settings.revisionRetentionDaysConfigured && (
              <p className={styles.fieldNote}>
                <code>ORKNUX_REVISION_RETENTION_DAYS</code> in the environment says{' '}
                {settings.revisionRetentionDaysConfigured} days, but an administrator stored{' '}
                {settings.revisionRetentionDays} here, and the stored answer is the one in force.
              </p>
            )}

            {/*
              How wide one run may go. Issue #285: a node with lines to several
              others sends the run down all of them at once, and each may be an
              agent with model calls of its own.
            */}
            <h2 id="workflow-runs" className={styles.sectionHeading}>{t('Workflow runs')}</h2>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Steps running at once')}</p>
                  <FieldHint label={t('Steps running at once')}>
                    {t('A node with lines to several others sends the run down all of them at the same time, and where the lines meet again the node waits for every one of them. This bounds how many steps of one run are working at once; a step past it waits for another to finish. One walks the lines one after the other. Between 1 and 32.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="workflow-steps-at-once"
                  name="workflowStepsAtOnce"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={32}
                  value={stepsAtOnce}
                  onChange={(event) => setStepsAtOnce(event.target.value)}
                  disabled={busy}
                  aria-label={t('Steps running at once')}
                />
                <span className={styles.retentionUnit}>{t('at once')}</span>
              </div>
            </div>

            {/* The editor has no Save button: it saves this long after the last change. Issue #645. */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Workflow Autosave')}</p>
                  <FieldHint label={t('Workflow Autosave')}>
                    {t('How long the workflow editor waits after the last change before it saves, so the others looking at the workflow see it. Between 200 and 10000 milliseconds.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="workflow-autosave-millis"
                  name="workflowAutosaveMillis"
                  className={styles.input}
                  type="number"
                  min={200}
                  max={10000}
                  value={autosave}
                  onChange={(event) => setAutosave(event.target.value)}
                  disabled={busy}
                  aria-label={t('Workflow Autosave')}
                />
                <span className={styles.retentionUnit}>ms</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Called workflow check')}</p>
                  <FieldHint label={t('Called workflow check')}>
                    {t('A Workflow node waits for the run it called. That run ending wakes it at once; this is how long it waits before looking again when no wake arrives. Between 5 and 3600 seconds.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="workflow-call-check-seconds"
                  name="workflowCallCheckSeconds"
                  className={styles.input}
                  type="number"
                  min={5}
                  max={3600}
                  value={callCheck}
                  onChange={(event) => setCallCheck(event.target.value)}
                  disabled={busy}
                  aria-label={t('Called workflow check')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            {/*
              How a step a dead server was in the middle of is recovered.
              Issue #601: a killed server says nothing, so on Temporal a step
              heartbeats, and on the inline engine an agent step is asked again.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Step timeout')}</p>
                  <FieldHint label={t('Step timeout')}>
                    {t('Temporal only. How long one attempt at a step may run before Temporal writes it off and asks again. An agent step is a whole turn, so this is how long an agent may work on one message; past it, a Slack reply can be lost. A run already going takes a change up from its next step. Between 60 and 86400 seconds.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="workflow-step-timeout-seconds"
                  name="workflowStepTimeoutSeconds"
                  className={styles.input}
                  type="number"
                  min={60}
                  max={86400}
                  value={stepTimeout}
                  onChange={(event) => setStepTimeout(event.target.value)}
                  disabled={busy}
                  aria-label={t('Step timeout')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Step heartbeat')}</p>
                  <FieldHint label={t('Step heartbeat')}>
                    {t('Temporal only. A step says it is still being worked on while it works, and one that falls silent for this long is handed to a server that is alive - which is how a step whose server was killed carries on. A run already going takes a change up from its next step. 0 turns the heartbeat off, and a dead server is then noticed only when the whole step timeout runs out. Between 0 and 600 seconds.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="workflow-step-heartbeat-seconds"
                  name="workflowStepHeartbeatSeconds"
                  className={styles.input}
                  type="number"
                  min={0}
                  max={600}
                  value={stepHeartbeat}
                  onChange={(event) => setStepHeartbeat(event.target.value)}
                  disabled={busy}
                  aria-label={t('Step heartbeat')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Agent step goes after a restart')}</p>
                  <FieldHint label={t('Agent step goes after a restart')}>
                    {t('Inline engine only. A step a restart cut short is failed, because nothing can say how far it got - except an agent answering a message, which is asked again so the message is answered. This is how many goes it gets in all, the ones that died included, since the step itself may be what kills the server. Between 1 and 10.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="workflow-restart-attempts"
                  name="workflowRestartAttempts"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={10}
                  value={restartAttempts}
                  onChange={(event) => setRestartAttempts(event.target.value)}
                  disabled={busy}
                  aria-label={t('Agent step goes after a restart')}
                />
                <span className={styles.retentionUnit}>{t('goes')}</span>
              </div>
            </div>

            {/*
              Several servers on one database: one holds a lease and runs the
              sweeps, the checks and the Slack sockets. Issue #597.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Cluster lease')}</p>
                  <FieldHint label={t('Cluster lease')}>
                    {t('Where several servers share this database, one of them holds a lease and runs the sweeps, the checks and the Slack sockets. When it dies another takes over within this long. Keep it well above the longest pause a server takes. Between 5 and 600 seconds.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="cluster-lease-seconds"
                  name="clusterLeaseSeconds"
                  className={styles.input}
                  type="number"
                  min={5}
                  max={600}
                  value={clusterLease}
                  onChange={(event) => setClusterLease(event.target.value)}
                  disabled={busy}
                  aria-label={t('Cluster lease')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <h2 id="run-history" className={styles.sectionHeading}>{t('Run history')}</h2>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('How long finished runs are kept')}</p>
                  <FieldHint label={t('How long finished runs are kept')}>
                    {t('Every run a workflow makes is kept with its steps and its log lines, and nothing deleted one until this existed — so a busy installation grew this table without bound. Counted from when a run finished. A run still going is never swept, however long it has been going, and deleting a workspace takes its runs with it.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="execution-retention-days"
                  name="executionRetentionDays"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={3650}
                  value={runRetention}
                  onChange={(event) => setRunRetention(event.target.value)}
                  disabled={busy}
                  aria-label={t('How many days of run history to keep')}
                />
                <span className={styles.retentionUnit}>{t('days')}</span>
              </div>
            </div>

            {settings.executionRetentionDays !== settings.executionRetentionDaysConfigured && (
              <p className={styles.fieldNote}>
                <code>ORKNUX_EXECUTION_RETENTION_DAYS</code> in the environment says{' '}
                {settings.executionRetentionDaysConfigured} days, but an administrator stored{' '}
                {settings.executionRetentionDays} here, and the stored answer is the one in force.
              </p>
            )}

            {/*
              Drawn only where it can do anything. An installation running
              Temporal recovers a stuck task through Temporal, and the interval
              comes from the configuration file there — so this is not a switch
              turned off, it is a decision that is not this screen's to take,
              and a greyed-out box would only invite somebody to wonder why.
            */}
            {settings.taskSweepConfigurable && (
              <>
                <h2 id="queued-tasks" className={styles.sectionHeading}>{t('Queued tasks')}</h2>

                <div className={styles.setting}>
                  <div className={styles.settingText}>
                    <span className={styles.labelWithHint}>
                      <p className={styles.settingLabel}>{t('How long before a stuck task is picked up')}</p>
                      <FieldHint label={t('How long before a stuck task is picked up')}>
                        {t('A task is written down and then handed to a worker, and that hand-over can be lost — a restart at the wrong moment, or a pool with nothing free to take it. Something looks on this interval and hands over anything that has been waiting longer, so a task cannot sit unstarted for ever. A task a worker already has is never handed over twice, whatever this says. Five minutes unless ORKNUX_TASK_SWEEP_MINUTES says otherwise; the next pass reads it, so no restart is needed.')}
                      </FieldHint>
                    </span>
                  </div>
                  <div className={styles.retention}>
                    <input
                      id="task-sweep-minutes"
                      name="taskSweepMinutes"
                      className={styles.input}
                      type="number"
                      min={1}
                      max={1440}
                      value={sweep}
                      onChange={(event) => setSweep(event.target.value)}
                      disabled={busy}
                      aria-label={t('How many minutes a task may wait before it is picked up')}
                    />
                    <span className={styles.retentionUnit}>{t('minutes')}</span>
                  </div>
                </div>
              </>
            )}

            {/* The server's log levels, without a restart. Issue #591. */}
            <LogLevelsSection onPending={takeLogPending} />

            <h2 id="objects" className={styles.sectionHeading}>{t('Objects')}</h2>

            {/*
              How deep a shape may go. One number for the editor, the JSON
              Schema reader, the describers and the webhook's matcher: a shape
              the editor lets somebody draw and the checker stops short of is
              a shape half held.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('Object Depth')}</p>
                  <FieldHint label={t('Object Depth')}>
                    {t('How deep an object may nest - an object defined inside an object inside an object - and how deep a value is checked against one. The same number bounds what a pasted JSON Schema is read to. Between 1 and 100.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="object-max-depth"
                  name="objectMaxDepth"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={100}
                  value={objectDepth}
                  onChange={(event) => setObjectDepth(event.target.value)}
                  disabled={busy}
                  aria-label={t('Object Depth')}
                />
                <span className={styles.retentionUnit}>{t('levels')}</span>
              </div>
            </div>
            {/* Every other number the server behaves by, as the server lists them. Issue #453. */}
            <TunablesSection onPending={takeTuningPending} />

            {templatePublishing !== null && <>
              <h2 id="templates" className={styles.sectionHeading}>{t('Templates')}</h2>
              <div className={styles.setting}>
                <div className={styles.settingText}>
                  <p className={styles.settingLabel}>{t('Allow public template publishing')}</p>
                </div>
                <button type="button" className={styles.toggle}
                  disabled={busy} role="switch" aria-checked={templatePublishing}
                  aria-label={t('Allow public template publishing')}
                  onClick={() => void save(async () => {
                    setTemplatePublishing(await setPublishingEnabled(!templatePublishing));
                    return settings;
                  })}>
                  <img src={templatePublishing ? toggleOnIcon : toggleOffIcon} alt="" width={36} height={20} data-keeps-colour />
                </button>
              </div>
            </>}

            <h2 id="plugins" className={styles.sectionHeading}>{t('Plugins')}</h2>

            {/*
              The loading bound, and it says so: what a plugin's tool may then
              take is a workspace's setting, and one screen claiming both would
              be one number two people argue about.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('How long a plugin may take to load')}</p>
                  <FieldHint label={t('How long a plugin may take to load')}>
                    {t('The bundle is evaluated once when it is loaded, and this is how long that may take before the load is stopped. What one of its functions or tools may then take is set per workspace, under Timeouts. 30 seconds unless somebody says otherwise; every load reads it fresh, so no restart is needed.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="plugin-timeout-seconds"
                  name="pluginTimeoutSeconds"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={300}
                  value={pluginWait}
                  onChange={(event) => setPluginWait(event.target.value)}
                  disabled={busy}
                  aria-label={t('How many seconds a plugin may take to load')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>

            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('How large a plugin source file may be')}</p>
                  <FieldHint label={t('How large a plugin source file may be')}>
                    {t('One cap for the plugin\'s own file, each library it ships, and each file a load-from-URL fetches. A source is stored whole and read whole on every call, so this number is about the heap as much as the disk. 5120 KB unless somebody says otherwise; every load reads it fresh, so no restart is needed.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="plugin-max-source-kb"
                  name="pluginMaxSourceKb"
                  className={styles.input}
                  type="number"
                  min={64}
                  max={20480}
                  value={pluginSource}
                  onChange={(event) => setPluginSource(event.target.value)}
                  disabled={busy}
                  aria-label={t('How many KB one plugin source file may be')}
                />
                <span className={styles.retentionUnit}>KB</span>
              </div>
            </div>

            <h2 id="workspace-copies" className={styles.sectionHeading}>{t('Workspace copies')}</h2>

            {/*
              Issue #581: a copy on Postgres waited for a lock for ever, with a
              page that never moved and nothing in the log. This is how long it
              waits before it stops and says where.
            */}
            <div className={styles.setting}>
              <div className={styles.settingText}>
                <span className={styles.labelWithHint}>
                  <p className={styles.settingLabel}>{t('How long a copy may wait for a lock')}</p>
                  <FieldHint label={t('How long a copy may wait for a lock')}>
                    {t('Each step of a workspace copy runs in a transaction of its own, and a step that needs a row another transaction is holding waits for it. Past this many seconds the copy stops, logs the step it stopped at, and says so on the page; the workspace it was making keeps what was copied before. 60 seconds unless somebody says otherwise; every copy reads it fresh, so no restart is needed.')}
                  </FieldHint>
                </span>
              </div>
              <div className={styles.retention}>
                <input
                  id="workspace-copy-lock-wait-seconds"
                  name="workspaceCopyLockWaitSeconds"
                  className={styles.input}
                  type="number"
                  min={1}
                  max={3600}
                  value={copyWait}
                  onChange={(event) => setCopyWait(event.target.value)}
                  disabled={busy}
                  aria-label={t('How many seconds a workspace copy may wait for a lock')}
                />
                <span className={styles.retentionUnit}>{t('seconds')}</span>
              </div>
            </div>
            {/* What Admin -> Updates keeps and how a start is judged. Issue #584. */}
            {/* The desktop app's network switch; draws nothing on any other server. */}
            <DesktopNetworkSection />

            <h2 id="server-updates" className={styles.sectionHeading}>{t('Server updates')}</h2>
            <NumberSetting
              id="releases-kept"
              label={t('How many server releases are kept')}
              hint={t('The oldest that is not running is removed once a new one is stored.')}
              min={1}
              max={20}
              unit={t('releases')}
              value={releasesKept}
              onChange={setKept}
              disabled={busy}
            />
            <NumberSetting
              id="release-boot-attempts"
              label={t('Starts a new release gets')}
              hint={t('After this many failed starts the previous release runs again.')}
              min={1}
              max={20}
              unit={t('starts')}
              value={bootAttempts}
              onChange={setBootAttempts}
              disabled={busy}
            />
            <NumberSetting
              id="release-follow-seconds"
              label={t('How often servers check for a new release')}
              hint={t('How quickly the other replicas follow an update.')}
              min={5}
              max={3600}
              unit={t('seconds')}
              value={followSeconds}
              onChange={setFollowSeconds}
              disabled={busy}
            />
            <NumberSetting
              id="release-max-mb"
              label={t('Largest server jar taken')}
              hint={t('Applies to every source: the official server, an upload and a URL.')}
              min={64}
              max={4096}
              unit="MB"
              value={releaseMb}
              onChange={setReleaseMb}
              disabled={busy}
            />
            <NumberSetting
              id="release-restart-delay"
              label={t('Wait before restarting after an update')}
              hint={t('Long enough for the answer to reach the browser that asked.')}
              min={0}
              max={60}
              unit={t('seconds')}
              value={restartDelay}
              onChange={setRestartDelay}
              disabled={busy}
            />
            <NumberSetting
              id="release-download-seconds"
              label={t('Longest a jar download may go silent')}
              hint={t('Past it the connection counts as broken and the download resumes.')}
              min={10}
              max={3600}
              unit={t('seconds')}
              value={downloadSeconds}
              onChange={setDownloadSeconds}
              disabled={busy}
            />
            <NumberSetting
              id="release-download-attempts"
              label={t('Broken attempts before a download is given up')}
              hint={t('Counted in a row, and only attempts that brought nothing.')}
              min={1}
              max={100}
              unit={t('attempts')}
              value={downloadAttempts}
              onChange={setDownloadAttempts}
              disabled={busy}
            />
            <NumberSetting
              id="release-download-backoff"
              label={t('First wait before resuming a download')}
              hint={t('It doubles after each attempt that brings nothing.')}
              min={1}
              max={3600}
              unit={t('seconds')}
              value={backoffSeconds}
              onChange={setBackoffSeconds}
              disabled={busy}
            />
            <NumberSetting
              id="release-download-backoff-max"
              label={t('Longest wait before resuming a download')}
              hint={t('The doubling stops here.')}
              min={1}
              max={3600}
              unit={t('seconds')}
              value={backoffMaxSeconds}
              onChange={setBackoffMaxSeconds}
              disabled={busy}
            />

          </>
        )}
        {settings !== null && (
          <SaveBar>
            {saved && <span className={styles.savedMark}>{t('Saved.')}</span>}
            <DiscardButton onDiscard={onDiscard} disabled={busy || !changed} />
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => void saveAll()}
              disabled={busy || !changed}
              aria-label={t('Save the settings on this page')}
            >{t('Save')}</button>
          </SaveBar>
        )}
      </section>
      </div>
    </AppShell>
  );
}

/** One number on this page, drawn the way the others are. Written once for the five of #584. */
function NumberSetting({
  id,
  label,
  hint,
  min,
  max,
  unit,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  hint: string;
  min: number;
  max: number;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  return (
    <div className={styles.setting}>
      <div className={styles.settingText}>
        <span className={styles.labelWithHint}>
          <p className={styles.settingLabel}>{label}</p>
          <FieldHint label={label}>{hint}</FieldHint>
        </span>
      </div>
      <div className={styles.retention}>
        <input
          id={id}
          className={styles.input}
          type="number"
          min={min}
          max={max}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          aria-label={label}
        />
        <span className={styles.retentionUnit}>{unit}</span>
      </div>
    </div>
  );
}

/**
 * The page, started over by Discard.
 *
 * Discard puts every field back to what the server holds. This page keeps
 * its drafts across many fields and sections, so rather than a second copy
 * of the code that fills them, the page is drawn again from the start and
 * fills them the one way it always does - a round trip, which is the price
 * of there being one way.
 */
export function AdminSettingsPage(props: AdminSettingsPageProps) {
  const [discards, setDiscards] = useState(0);
  return <AdminSettingsView key={discards} {...props} onDiscard={() => setDiscards((held) => held + 1)} />;
}
