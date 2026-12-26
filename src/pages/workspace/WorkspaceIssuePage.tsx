import { copyText } from '../../components/clipboard';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ClipboardEvent as ReactClipboardEvent, ComponentProps, ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';

import { formatSize, isShowable } from '../../api/attachments';
import {
  addIssueLink,
  attachToIssue,
  claimIssue,
  commentOnIssue,
  createIssue,
  editIssueComment,
  removeIssueComment,
  fetchIssue,
  fetchIssueHistory,
  fetchIssueLabels,
  fetchIssueStatuses,
  fetchIssueTypes,
  fetchSimilarIssues,
  initialStatus,
  isClosedStatus,
  issueAttachmentUrl,
  nextStatus,
  readRelation,
  removeIssueAttachment,
  removeIssueLink,
  statusLabel,
  statusStyle,
  updateIssue,
  uploadIssueAttachments,
} from '../../api/issues';
import type {
  Assignee,
  Issue,
  IssueAttachment,
  IssueComment,
  IssueEvent,
  IssueHistory,
  IssueInput,
  IssueStatus,
  IssueStatusDefinition,
  IssueType,
  SimilarIssue,
} from '../../api/issues';
import { fetchIssueProjects, lastProjectOf, rememberProject } from '../../api/projects';
import type { IssueProject } from '../../api/projects';
import { fetchIssueSprints } from '../../api/sprints';
import type { IssueSprint } from '../../api/sprints';
import { fetchAgent } from '../../api/agents';
import { fetchModels } from '../../api/models';
import type { SessionUser } from '../../api/session';
import chevronDown12Icon from '../../assets/chevron-down-12.svg';
import { TASK_STATUS_LABEL, fetchIssueTasks, pausedLine, startIssueTask, stillGoing } from '../../api/tasks';
import type { Task } from '../../api/tasks';
import { timeAgo } from '../../api/tools';
import { initialsOf } from '../../api/users';
import { colourOf } from '../../api/workflowLive';
import { isPageActive, readNotificationsFor } from '../../api/notifications';
import { AppShell } from '../../components/AppShell';
import { IssueAuthorFace, issueMentionMarks, useIssueFaces } from '../../components/IssueFaces';
import type { IssueFaces } from '../../components/IssueFaces';
import { IssueTasks } from '../../components/IssueTasks';
import type { MentionMarks } from '../../components/mentionMarks';
import { AssigneePicker } from '../../components/AssigneePicker';
import { AttachmentViewer } from '../../components/AttachmentViewer';
import { issueTypeTone } from '../../components/IssueTypeBadge';
import { BackLink } from '../../components/BackLink';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DeleteIssueDialog } from '../../components/DeleteIssueDialog';
import { FieldHint } from '../../components/FieldHint';
import { ReasoningLevel } from '../../components/ReasoningLevel';
import { IssueRelationList } from '../../components/IssueRelationList';
import { Loader } from '../../components/Loader';
import { Markdown } from '../../components/Markdown';
import { MarkdownEditor } from '../../components/MarkdownEditor';
import { MoveIssueDialog } from '../../components/MoveIssueDialog';
import { ObserverList } from '../../components/ObserverList';
import { UnsavedWorkDialog } from '../../components/UnsavedWorkDialog';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { useLeaveGuard } from '../../components/leaveGuard';
import { useInstallation } from '../../session/installation';
import { shellUser } from '../../session/user';
import styles from './WorkspaceIssuePage.module.css';
import { t, tf } from '../../i18n';
import { zoned } from '../../session/timeZone';
import { Select } from '../../components/Select';

/**
 * How many existing labels are offered at once.
 *
 * Six is a glance; a workspace with forty labels would otherwise put a wall
 * of them under a one-line box, and anybody with forty labels is typing the
 * one they want anyway.
 *
 * Which six is the server's answer and not this page's: they arrive most
 * recently used first, so the six are the ones this workspace is working with
 * rather than the six nearest the top of the alphabet.
 */
const SUGGESTIONS = 6;

export interface WorkspaceIssuePageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/**
 * An address typed against an issue that has not been filed yet.
 *
 * It carries a key of its own because an id is the server's to give and the
 * server has not been told about this yet - the key exists only so the list on
 * the screen can tell two rows apart and take the right one off again.
 */
interface PendingLink {
  key: string;
  url: string;
  title: string;
}

/**
 * Which issue the page below is about, as one string.
 *
 * Two addresses reach the same component - `/issues/4` and `/issues/new` - and
 * three more differ only in the number. React reconciles by position and by
 * type, and both of those are unchanged when the address moves between them, so
 * the instance is kept and every one of its thirty pieces of state with it.
 * That is what issue #238 was: Quick actions goes to `/issues/new` from an issue
 * being read, `creating` turns true, the load effect below returns early because
 * there is nothing to load - and the title and description of the issue that was
 * on screen are still sitting in the form, ready to be filed a second time.
 *
 * The identity is the workspace and the number, so the comment half-typed on
 * one issue does not follow the reader to the next one either.
 */
function subjectOf(workspaceId: string, number: string): string {
  return `${workspaceId}/${number === '' ? 'new' : number}`;
}

/**
 * One issue, in the shape everybody already knows.
 *
 * Title across the top with what can be done to it; the description on the
 * left, its details on the right; the conversation underneath. The same page
 * writes a new one - no id in the path means it does not exist yet - so the
 * form somebody files an issue in is the page they will read it on, rather
 * than a thinner thing they have to leave to finish.
 *
 * The wrapper is the whole of the fix for #238, and it is deliberately not a
 * reset: nothing on this page is cleared on mount, because two things here are
 * meant to survive a render. "File another" keeps the labels and the assignee
 * for the next report on purpose, and the address the form was refused is
 * carried through a `replace` onto this same address. Both of those keep the
 * address they were made on, so both live through a key that only changes when
 * the issue does.
 */
export function WorkspaceIssuePage(props: WorkspaceIssuePageProps) {
  const { workspaceId = '', number = '' } = useParams();
  return <Issue key={subjectOf(workspaceId, number)} {...props} workspaceId={workspaceId} number={number} />;
}

/**
 * What a board hands the issue when it draws it in a panel beside itself.
 *
 * The panel is this page's own parts - the same `Issue` below, the same
 * description, links, linked issues, tasks, comments and side fields - and not
 * a second drawing of them. What differs is only what a page has and a panel
 * has not: no shell around it, no way back to a list, no Share, Move or Delete
 * (they are on the full page, one link away), and a different answer to "when
 * is a change saved", which is why this is a prop and not a copy.
 */
export interface IssuePanelOptions {
  /** Where the full page is, for the link that leaves the board. */
  fullPage: string;
  /** The way the address was reached, handed to the full page so its arrow leads back. */
  fullPageState?: unknown;
  onClose: () => void;
  /**
   * The issue as it stands now: after it loads and after every change made in
   * the panel, so the card on the board is what the panel says without anybody
   * reloading anything.
   */
  onChanged: (issue: Issue) => void;
  /** Whether the panel holds writing the server has not been told about, for the board to ask before closing it. */
  onDirty: (dirty: boolean) => void;
  /**
   * Where the board says the issue is, or null while it is not a card on it.
   *
   * A card dragged to another column changes this, and the panel follows. Read
   * when it *changes*: the panel's own change goes out through `onChanged` and
   * comes back here equal to what the panel already shows.
   */
  status: IssueStatus | null;
}

export interface WorkspaceIssuePanelProps {
  session: SessionUser;
  workspaceId: string;
  number: number;
  panel: IssuePanelOptions;
}

/** One issue, drawn beside a board. Keyed by the issue, so another card is another issue's state. */
export function WorkspaceIssuePanel({ session, workspaceId, number, panel }: WorkspaceIssuePanelProps) {
  return <Issue key={subjectOf(workspaceId, String(number))} session={session} workspaceId={workspaceId} number={String(number)} panel={panel} />;
}

interface IssueProps extends WorkspaceIssuePageProps {
  workspaceId: string;
  /** What the address says, or the empty string for an issue not yet filed. */
  number: string;
  /** Present when this is drawn in a board's panel and not as a page. */
  panel?: IssuePanelOptions;
}

/**
 * Around what the issue draws: the application's shell for the page, and for a
 * panel nothing, since the board it stands in already has one.
 */
function IssueFrame({ embedded, shell, children }: { embedded: boolean; shell: Omit<ComponentProps<typeof AppShell>, 'children'>; children: ReactNode }) {
  if (embedded) return <div className={styles.panelFrame}>{children}</div>;
  return <AppShell {...shell}>{children}</AppShell>;
}

function Issue({ session, onSignOut, workspaceId, number, panel }: IssueProps) {
  /*
   * The address carries the number, not the row id.
   *
   * "#4" is what this page shows and what somebody types in a message, so
   * `/issues/4` has to be that issue. Mutations still take the id, which is
   * why the loaded issue is what they are given.
   */
  const navigate = useNavigate();
  const { pathname, search, state: arrivedWith } = useLocation();
  const creating = number === '';
  /** Drawn in a board's panel rather than as the page: no shell, and side fields that save as they are changed. */
  const embedded = panel !== undefined;
  /*
   * What the panel's board is told, held where the effects below can read the
   * latest without being re-run by it: the board hands over a new function on
   * every render of its own.
   */
  const panelRef = useRef(panel);
  panelRef.current = panel;

  /** The Share menu next to Move, and what it last said ("Link copied", or the address where copying failed). */
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState<string | null>(null);
  useEffect(() => {
    if (shared === null) return undefined;
    const timer = window.setTimeout(() => setShared(null), 2500);
    return () => window.clearTimeout(timer);
  }, [shared]);
  useEffect(() => {
    if (!sharing) return undefined;
    const close = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || event.target.closest('[data-issue-share], [data-issue-share-menu]') === null) setSharing(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [sharing]);
  const [issue, setIssue] = useState<Issue | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [labels, setLabels] = useState<string[]>([]);
  /*
   * The labels this workspace already uses, offered as you type.
   *
   * A tracker's labels are only useful when everybody spells them the same
   * way: "p1" and "P1" filter separately, and nobody notices until a search
   * comes back short. Suggesting what exists is what keeps that from
   * happening, without forbidding a new one.
   *
   * Kept in the order it arrives in, which is the order it is meant to be
   * read in - see [SUGGESTIONS]. Sorting it here would undo the answer.
   */
  const [known, setKnown] = useState<string[]>([]);
  /*
   * Whether filing one issue leads to filing the next.
   *
   * Somebody arriving with a list in their head files four things in a row,
   * and being taken to each one as it is filed means four journeys back. Off
   * by default, because the common case is one issue and then reading it.
   */
  const [fileAnother, setFileAnother] = useState(false);
  /** The number of the one just filed, so an emptied form still says it worked. */
  const [filed, setFiled] = useState<number | null>(null);
  const [labelDraft, setLabelDraft] = useState('');
  const [assignee, setAssignee] = useState<Assignee | null>(null);
  /*
   * Claiming, and what filing looks like.
   *
   * Two sessions filed the same issue in the same minute, and two can take the same one just as easily: the Claim
   * button asks the server to assign the issue to the person pressing it only if nobody holds it, and says who does
   * where somebody got there first. Beside the form for a new one, what is typed is looked up among the open issues
   * of the last days, and what looks like it is listed - read, not enforced: the person decides.
   */
  const [claiming, setClaiming] = useState(false);
  const [claimNote, setClaimNote] = useState<string | null>(null);
  const [similar, setSimilar] = useState<SimilarIssue[]>([]);
  /*
   * What kind of thing this is, as the id the form posts back - `''` for
   * untyped, which is a state somebody chooses and not a field they left out.
   * Untyped is what a new issue starts as: guessing would file everything
   * nobody thought about as a bug.
   */
  const [typeId, setTypeId] = useState<string>('');
  const [types, setTypes] = useState<IssueType[]>([]);
  /*
   * The project, as the id the form posts back. A new issue opens on the one
   * the address names (`?project=`, from a project's own page), else the one
   * last filed into, else the first open one - the only one, where there is one.
   * An issue already filed is moved by choosing another: the number stays.
   */
  const [projects, setProjects] = useState<IssueProject[]>([]);
  const [projectId, setProjectId] = useState<string>('');
  /*
   * The sprint of that project, '' being its backlog. A new issue opens on the one the
   * address names (`?sprint=`, from "Add issue" under a sprint), else where the project
   * sends its new issues.
   */
  const [sprints, setSprints] = useState<IssueSprint[]>([]);
  const [sprintId, setSprintId] = useState<string>('');
  /**
   * The workspace's statuses, in order: what the button walks, what each is
   * called and coloured, and which of them count as done. Empty until they
   * arrive, when the four seeded keys are drawn as they always were.
   */
  const [definitions, setDefinitions] = useState<IssueStatusDefinition[]>([]);
  const [status, setStatus] = useState<IssueStatus>('OPEN');
  const [comment, setComment] = useState('');
  /** Whether the description is being written rather than read. */
  const [writing, setWriting] = useState(false);
  /** The comment being changed, and what it is being changed to. */
  const [editing, setEditing] = useState<{ id: string; content: string } | null>(null);
  /**
   * The comment being asked about before it is taken off.
   *
   * The author rather than the whole comment, because that is what the question
   * names: quoting the words back at somebody who is removing them for being the
   * wrong words is the one thing this dialog must not do.
   */
  const [removing, setRemoving] = useState<{ id: string; author: string } | null>(null);
  /*
   * Whether the comment being written is being read back instead.
   *
   * The two comment boxes keep their own answer rather than sharing one,
   * because previewing a reply is no reason to stop looking at the wording of
   * the comment being corrected further up the page.
   */
  const [readingComment, setReadingComment] = useState(false);
  const [readingEdit, setReadingEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  /*
   * The issue being moved, which is this one or nothing: the dialog is opened
   * by handing it an issue and closed by handing it null, the way the delete
   * dialogs elsewhere work.
   */
  const [moving, setMoving] = useState<Issue | null>(null);
  /* The issue being deleted, opened and closed the same way as the move. */
  const [deleting, setDeleting] = useState<Issue | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const titleBox = useRef<HTMLTextAreaElement>(null);
  /*
   * The title wraps rather than running off the box: as one line it was cut mid-word with nothing to say
   * there was more ("…on Safari wl"), and in a board's panel most titles are longer than the panel is
   * wide. A textarea as tall as its lines, measured again when the text or the box's width changes -
   * a panel is dragged wider and narrower.
   */
  useLayoutEffect(() => {
    const box = titleBox.current;
    if (box === null) return undefined;
    const fit = () => {
      box.style.height = 'auto';
      box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
    };
    fit();
    let width = box.clientWidth;
    const watcher = new ResizeObserver(() => {
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      fit();
    });
    watcher.observe(box);
    return () => watcher.disconnect();
  }, [title, issue, loadError]);
  const [error, setError] = useState<string | null>(null);

  /*
   * What has been started on this issue, newest first.
   *
   * Read separately from the issue rather than hung on it, because a list of
   * twenty issues would otherwise read this for every row in order to draw one
   * control on the page showing one. What it decides is whether "Start by AI"
   * is a button or a link to the task that already exists.
   */
  const [issueTasks, setIssueTasks] = useState<Task[]>([]);
  /*
   * Who the names on this issue are: an agent that commented is drawn with its
   * provider's mark rather than initials, and an `@name` in what anybody wrote -
   * the Start by AI announcement names who pressed it that way - is drawn as a
   * mention, the way a channel draws one. Kept by reference for Markdown.
   */
  const faces = useIssueFaces(workspaceId);
  const marks = useMemo(
    () => issueMentionMarks(faces, session, styles.mention, styles.mentionMine),
    [faces, session],
  );
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  /** The levels the assigned agent's model can be asked for, and its own; empty until known, and then nothing is offered. #149. */
  const [levels, setLevels] = useState<{ of: string; all: string[]; own: string | null } | null>(null);
  const [level, setLevel] = useState('');
  const workingAgent = assignee?.kind === 'AGENT' ? assignee.id : null;
  useEffect(() => {
    if (workingAgent === null) return;
    let live = true;
    Promise.all([fetchAgent(workingAgent), fetchModels(workspaceId)])
      .then(([agent, models]) => {
        const model = models.find((one) => one.id === agent?.modelId);
        if (live) setLevels({ of: workingAgent, all: model?.reasoningEfforts ?? [], own: agent?.reasoningEffort ?? model?.reasoningEffort ?? null });
      })
      // Not known: it is started at the agent's own level, as it was before there was a choice.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [workingAgent, workspaceId]);
  const offeredLevels = levels !== null && levels.of === workingAgent ? levels.all : [];

  /*
   * Which half of the issue is being read: what it says, or how it got here.
   *
   * The history is not part of the issue the page loads. Everybody who follows
   * a link to a report loads that; the history is read by whoever wants to know
   * why it is closed, so it is fetched when this turns and not before.
   */
  const [tab, setTab] = useState<'issue' | 'history'>('issue');
  const [history, setHistory] = useState<IssueHistory | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  /*
   * Whether this installation carries files at all.
   *
   * The same switch the chat reads, because it is the same disk: an operator
   * who has said no has said it once. Off means no control rather than a
   * control that fails - though files already on an issue stay readable, since
   * turning uploads off is not the same as taking somebody's evidence away.
   */
  const installation = useInstallation();
  const attachmentsAllowed = installation?.attachmentsEnabled === true;
  /*
   * Files uploaded against the workspace that have nowhere to be yet.
   *
   * A new issue has no id until it is filed, so what is picked before then is
   * held here and tied to the issue the moment it exists. Uploaded as it is
   * picked rather than on save, so a screenshot travels while the report is
   * still being written.
   */
  const [pending, setPending] = useState<IssueAttachment[]>([]);
  /** The same, for the comment being written: tied when the comment is posted. */
  const [commentFiles, setCommentFiles] = useState<IssueAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  /** Which picture is open over the page, or null when none is. */
  const [previewId, setPreviewId] = useState<string | null>(null);
  /*
   * The address being added, and whether the boxes for it are showing.
   *
   * Behind a word rather than always on the page: most issues never get a
   * link, and two empty text boxes under every one of them would be two boxes
   * nobody fills in sitting where the conversation should start.
   */
  const [addingLink, setAddingLink] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  /*
   * Addresses typed while the issue is still being written.
   *
   * The same problem the attachments have, with a lighter answer: a link is
   * hung on an issue by its id and a new issue has no id, so what is typed
   * waits here and is hung on the issue the moment filing gives it one. There
   * is nothing to send ahead the way a file is sent ahead, because an address
   * is text, which also means the server has not seen it yet and a refusal
   * cannot arrive until the issue exists.
   */
  const [pendingLinks, setPendingLinks] = useState<PendingLink[]>([]);
  /** Counts the rows above so each gets a key of its own; the server gives ids. */
  const linkKeys = useRef(0);
  const issueFilesRef = useRef<HTMLInputElement>(null);
  const commentFilesRef = useRef<HTMLInputElement>(null);

  // A new issue is written from the first keystroke, not read.
  useEffect(() => {
    if (creating) setWriting(true);
  }, [creating]);

  /*
   * Something the form could not finish, said on the page it concerns.
   *
   * A link refused after the issue has been created leaves the issue standing
   * and the address unsaid, and the only place to type that address again is
   * this issue's own Links section - so the refusal travels here with the
   * navigation rather than dying with the form. Taken off the history entry
   * once it has been shown, because a refusal describes the moment of filing
   * and a page reloaded an hour later should not still be reporting it.
   */
  /**
   * The list this issue was opened from, with the filters that were on it.
   *
   * Somebody filtering a tracker down to the four issues they care about and
   * opening one of them is not asking to be put back at Open, newest first
   * when they leave it — but that is where every way out of this page went,
   * because each of them names the list by its bare address. The filters ride
   * along on the history entry instead of in this page's own URL: an issue's
   * address is what people paste to each other, and two links to one issue
   * that differ by somebody else's filters are two links that look like two
   * pages. Empty for an issue arrived at any other way, which is the bare list
   * this always went to. Issue #317.
   */
  const cameFrom = (arrivedWith as { from?: string } | null)?.from ?? '';
  /* The list it was opened from: All issues, or a project's own Issues tab. */
  const cameFromList = (arrivedWith as { list?: string } | null)?.list ?? `/workspace/${workspaceId}/issues`;
  const issueList = `${cameFromList}${cameFrom}`;

  const trouble = (arrivedWith as { linkTrouble?: string } | null)?.linkTrouble ?? null;
  useEffect(() => {
    if (trouble === null) return;
    setError(trouble);
    // The way back survives; only the refusal is taken off, which is the one
    // thing on this entry that describes a moment rather than a place.
    navigate(pathname, { replace: true, state: cameFrom === '' ? null : { from: cameFrom, list: cameFromList } });
  }, [trouble, pathname, cameFrom, navigate]);

  useEffect(() => {
    if (creating) return;
    let current = true;
    fetchIssue(workspaceId, Number(number))
      .then((found) => {
        if (!current) return;
        if (found === null) {
          setLoadError(t('That issue does not exist, or you do not have access to it.'));
          return;
        }
        setIssue(found);
        // An issue that says nothing opens ready to be written in; one that
        // says something opens as what it says.
        setWriting((found.description ?? '') === '');
        setTitle(found.title);
        setDescription(found.description ?? '');
        setLabels(found.labels);
        setTypeId(found.type?.id ?? '');
        setProjectId(found.project?.id ?? '');
        setSprintId(found.sprint?.id ?? '');
        setAssignee(found.assignee);
        setStatus(found.status);
      })
      .catch((cause: unknown) => {
        if (current) setLoadError(cause instanceof Error ? cause.message : t('Could not load the issue.'));
      });
    return () => {
      current = false;
    };
  }, [creating, workspaceId, number]);

  // While an issue is open in a visible, focused tab, refresh its server snapshot periodically and on focus so new comments appear live without clobbering local drafts (#128).
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => {
    if (creating) return;
    let active = true;
    const refresh = () => {
      if (!active || !isPageActive()) return;
      void fetchIssue(workspaceId, Number(number))
        .then((found) => {
          if (!active || found === null) return;
          setIssue((prev) => {
            if (prev === null) return found;
            const sameComments = prev.comments.length === found.comments.length
              && prev.comments.every((c, idx) => c.id === found.comments[idx]?.id && c.editedAt === found.comments[idx]?.editedAt);
            if (sameComments && prev.status === found.status && prev.title === found.title) return prev;
            return found;
          });
          setRefreshTick((tick) => tick + 1);
        })
        .catch(() => undefined);
    };
    const timer = window.setInterval(refresh, 5_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [creating, workspaceId, number]);

  // Clear issue bell notifications only for comments actually rendered in the current snapshot once the tab is focused (#128).
  const loadedIssueNumber = issue?.number ?? null;
  const seenCommentIds = issue === null ? [] : issue.comments.map((comment) => comment.id);
  const seenCommentKey = seenCommentIds.join(',');
  useEffect(() => {
    if (loadedIssueNumber === null || !isPageActive()) return;
    void readNotificationsFor({
      workspaceId,
      issueNumber: loadedIssueNumber,
      seenCommentIds,
    }).catch(() => undefined);
  }, [workspaceId, loadedIssueNumber, seenCommentKey, refreshTick]);

  /*
   * The history, once somebody asks for it and again whenever the issue moves.
   *
   * Depending on the issue rather than on its number is what keeps the tab
   * honest while it is open: closing an issue or saying something replaces the
   * issue this page holds, and the line that just happened should be in the
   * list a moment later without anybody reloading the page.
   */
  useEffect(() => {
    if (!creating || title.trim().length < 6) {
      setSimilar([]);
      return undefined;
    }
    let current = true;
    const timer = window.setTimeout(() => {
      fetchSimilarIssues(workspaceId, title.trim(), description)
        .then((found) => {
          if (current) setSimilar(found);
        })
        .catch(() => {
          if (current) setSimilar([]);
        });
    }, 400);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [creating, workspaceId, title, description]);

  /** Takes the issue for the person pressing, if nobody holds it; otherwise says who does. */
  async function claim() {
    if (issue === null || claiming) return;
    setClaiming(true);
    setClaimNote(null);
    try {
      const taken = await claimIssue(issue.id);
      setIssue(taken.issue);
      setAssignee(taken.issue.assignee);
      if (!taken.claimed) {
        setClaimNote(tf('{name} has it since {when}.', { name: taken.heldBy ?? '', when: taken.since === null ? '' : new Date(taken.since).toLocaleString() }));
      }
    } catch (cause) {
      setClaimNote(cause instanceof Error ? cause.message : t('Could not claim the issue.'));
    } finally {
      setClaiming(false);
    }
  }

  useEffect(() => {
    // Read with the issue, not only on the History tab: the Issue tab draws what changed among the comments (alice #893).
    if (creating || issue === null) return;
    let current = true;
    setHistoryError(null);
    fetchIssueHistory(workspaceId, issue.number)
      .then((found) => {
        // Null is an issue that has gone or was never visible, which the page
        // above has already said; an empty list says so once rather than
        // leaving a spinner turning over nothing.
        if (current) setHistory(found ?? { entries: [], earlier: 0 });
      })
      .catch((cause: unknown) => {
        if (!current) return;
        setHistoryError(cause instanceof Error ? cause.message : t('Could not load the history.'));
      });
    return () => {
      current = false;
    };
  }, [creating, tab, workspaceId, issue]);

  /*
   * What this issue has started, whenever the issue itself is replaced.
   *
   * On the issue and not on its number, the way the history above is: pressing
   * the button replaces the issue this page holds, so the link to the task
   * appears in the same breath rather than after a reload.
   */
  useEffect(() => {
    if (creating || issue === null) return;
    let current = true;
    fetchIssueTasks(issue.id)
      .then((found) => {
        if (current) setIssueTasks(found);
      })
      .catch(() => {
        if (current) setIssueTasks([]);
      });
    return () => {
      current = false;
    };
  }, [creating, issue]);

  /*
   * What the tasks are doing now, kept live while one is going.
   *
   * Read again every few seconds while a task on this issue has not ended, and
   * stopped when none has - the same stop the task page makes when it sees
   * `end`. One query per page, not per row. A reader who only opens an issue
   * whose tasks have all finished costs nothing.
   */
  const anyGoing = stillGoing(issueTasks) !== null;
  const issueId = issue?.id ?? null;
  useEffect(() => {
    if (creating || issueId === null || !anyGoing) return;
    let current = true;
    const timer = window.setInterval(() => {
      fetchIssueTasks(issueId)
        .then((found) => {
          if (current) setIssueTasks(found);
        })
        .catch(() => undefined);
    }, 3000);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [creating, issueId, anyGoing]);

  /* Which task rows the person opened or closed; absent means the default (the newest is open). */
  const [openTasks, setOpenTasks] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (workspaceId === '') return;
    fetchIssueLabels(workspaceId)
      .then(setKnown)
      .catch(() => setKnown([]));
  }, [workspaceId]);

  useEffect(() => {
    if (workspaceId === '') return;
    fetchIssueTypes(workspaceId)
      .then(setTypes)
      .catch(() => setTypes([]));
  }, [workspaceId]);

  const askedProject = new URLSearchParams(search).get('project');
  useEffect(() => {
    if (workspaceId === '') return;
    fetchIssueProjects(workspaceId)
      .then((held) => {
        setProjects(held);
        if (!creating) return;
        const open = held.filter((one) => !one.archived);
        const wanted = [askedProject, lastProjectOf(workspaceId)].find((id) => id !== null && open.some((one) => one.id === id));
        setProjectId((was) => (was !== '' && open.some((one) => one.id === was) ? was : wanted ?? open[0]?.id ?? ''));
      })
      .catch(() => setProjects([]));
  }, [workspaceId, creating, askedProject]);

  const askedSprint = new URLSearchParams(search).get('sprint');
  const landsIn = projects.find((one) => one.id === projectId)?.newIssuesSprintId ?? '';
  useEffect(() => {
    if (projectId === '') return;
    let current = true;
    fetchIssueSprints(projectId)
      .then((held) => {
        if (!current) return;
        setSprints(held);
        if (!creating) return;
        const open = held.filter((one) => one.state !== 'CLOSED');
        setSprintId(askedSprint === 'backlog' ? '' : open.find((one) => one.id === askedSprint)?.id ?? landsIn);
      })
      .catch(() => { if (current) setSprints([]); });
    return () => { current = false; };
  }, [projectId, creating, askedSprint, landsIn]);

  useEffect(() => {
    if (workspaceId === '') return;
    fetchIssueStatuses(workspaceId)
      .then(setDefinitions)
      .catch(() => setDefinitions([]));
  }, [workspaceId]);

  /*
   * The panel keeps the board it stands beside up to date.
   *
   * Told after the issue loads and after everything done to it - a status, a
   * label, a comment - because the card is drawn from the board's own copy and
   * would otherwise say what it said when the board was read. On the issue and
   * not on a field, so there is one place that says "something changed".
   */
  useEffect(() => {
    if (issue !== null) panelRef.current?.onChanged(issue);
  }, [issue]);

  /*
   * And the other way: a card dragged to another column while its panel is open.
   *
   * Only when the board's word changes. The panel's own change travels to the
   * board through the effect above and comes back equal to what is already
   * shown, so this does nothing then - and reading the issue's status here
   * instead would put a status change back before the board had heard of it.
   */
  const boardStatus = panel?.status ?? null;
  const heldStatus = useRef<IssueStatus | null>(null);
  heldStatus.current = issue?.status ?? null;
  useEffect(() => {
    if (boardStatus === null || heldStatus.current === null || heldStatus.current === boardStatus) return;
    setStatus(boardStatus);
    setIssue((current) => (current === null ? current : { ...current, status: boardStatus }));
  }, [boardStatus]);

  /**
   * Stores what the form holds.
   *
   * [thenGo] is true for the button at the top of the page, which is what it
   * has always done: filing an issue lands on the issue, or empties the form
   * for the next one. The leave guard passes false - it is about to take the
   * page somewhere of its own, and a navigation from in here underneath that
   * would be two answers to one press.
   *
   * @returns whether the server took it, which is what the guard's dialog needs
   * in order not to leave on a save that was refused.
   */
  async function save(thenGo = true): Promise<boolean> {
    if (saving) return false;
    if (title.trim() === '') {
      // Unreachable from the button, which is disabled without one. Reachable
      // from Save & Leave, and that dialog promises the reason is on the page.
      setError(t('An issue needs a title before it can be filed.'));
      return false;
    }
    setSaving(true);
    setError(null);
    // Forgotten as soon as another save begins, so that "filed #12" below can
    // only ever mean the save that just happened.
    setFiled(null);
    try {
      const details = {
        title: title.trim(),
        description,
        labels,
        status,
        // Empty is untyped, for the reason an empty assigneeId is nobody: the
        // page posts what its boxes show, and an absent field means untouched.
        typeId,
        // Where it is filed; an issue already filed is moved by its own picker, at once.
        ...(creating && projectId !== '' ? { projectId, sprintId } : {}),
        assigneeKind: assignee?.kind ?? null,
        /*
         * "No one" is an empty id, not an absent one.
         *
         * Absent is how a caller says it did not touch the assignee - which is
         * what the status buttons below send - so the form cannot use it to
         * mean the opposite. The page posts what its boxes show, and an empty
         * box shows nobody.
         */
        assigneeId: assignee?.id ?? '',
      };
      if (creating) {
        const made = await createIssue({ workspaceId, ...details });
        if (made.project !== null) rememberProject(workspaceId, made.project.id);
        // The files went up before there was an issue to put them on; this is
        // the moment there is one.
        if (pending.length > 0) {
          await attachToIssue(made.id, pending.map((file) => file.id));
          setPending([]);
        }
        // And the addresses, which had nothing to hang on either. Emptied
        // whatever the server made of them, because they belong to the issue
        // that was just filed and not to whatever is filed next.
        const refused = await hangLinks(made.id);
        setPendingLinks([]);
        const trouble = refusalOf(made.number, refused);
        /*
         * Filed, and staying put. The form is emptied so the page stops
         * claiming to hold work nobody has stored - it has been stored - and
         * the guard takes it from here.
         */
        if (!thenGo) {
          setTitle('');
          setDescription('');
          return true;
        }
        if (fileAnother) {
          /*
           * Cleared back to an empty form rather than reloaded: the point is
           * to keep somebody where they are. The assignee and the labels stay,
           * because four issues filed in a row are usually four issues about
           * the same thing, going to the same person.
           */
          setTitle('');
          setDescription('');
          setFiled(made.number);
          // Said beside the number rather than instead of it: somebody filing
          // a run of issues asked to stay here, and a refused address is not a
          // reason to take them somewhere else.
          if (trouble !== null) setError(trouble);
        } else {
          /*
           * The refusal goes wherever the person was going anyway. The issue
           * exists either way, so it is still the page to land on - it is just
           * a page that has to open saying which address it did not get.
           */
          navigate(`/workspace/${workspaceId}/issues/${made.number}`, {
            replace: true,
            state: trouble === null ? null : { linkTrouble: trouble },
          });
        }
      } else if (issue !== null) {
        setIssue(await updateIssue(issue.id, details));
      }
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the issue.'));
      return false;
    } finally {
      setSaving(false);
    }
  }

  /*
   * Work on this screen the server has not been told about.
   *
   * A value comparison against what was loaded, the way the four editors that
   * already use this hook compute theirs: somebody who types a character and
   * takes it out again has changed nothing. A new issue has nothing loaded to
   * compare against, so its baseline is the empty form it opened as.
   *
   * Labels alone do not count while an issue is being written. A label with no
   * title is not a report, and "File another" leaves labels standing in an
   * otherwise empty form on purpose - guarding those would ask a question after
   * every issue in a run, which is how a guard becomes something people click
   * through. Files do count: they are already uploaded, and walking away leaves
   * them on the workspace attached to nothing.
   *
   * A half-typed comment is deliberately not in here either. This save stores
   * the issue and not the conversation, so a dialog offering to save one before
   * leaving would be offering something it does not do.
   */
  const unsaved = useMemo(() => {
    if (creating) {
      return title.trim() !== '' || description.trim() !== '' || pendingLinks.length > 0 || pending.length > 0;
    }
    if (issue === null) return false;
    return (
      title.trim() !== issue.title.trim() ||
      description !== (issue.description ?? '') ||
      /*
       * The labels are a set, and are compared as one.
       *
       * A label is added to the end of the box it is typed into, and the server
       * keeps labels in a set and hands them back in its own order - sorted, as
       * it happens. Comparing the two position by position therefore reported
       * an issue as unsaved for as long as it was open whenever a label was
       * added that did not happen to sort last, and reopening the page - which
       * takes both sides from the same answer - reported nothing (issue #282).
       */
      labels.length !== issue.labels.length ||
      labels.some((one) => !issue.labels.includes(one)) ||
      (assignee?.kind ?? null) !== (issue.assignee?.kind ?? null) ||
      (assignee?.id ?? null) !== (issue.assignee?.id ?? null)
    );
  }, [creating, title, description, labels, pendingLinks, pending, issue, assignee]);

  /** Moves the issue to another project, at once: the number stays, and the history says so. */
  async function moveToProject(wanted: string) {
    if (creating) {
      setProjectId(wanted);
      return;
    }
    if (issue === null || saving || wanted === (issue.project?.id ?? '')) return;
    setSaving(true);
    setError(null);
    try {
      const held = await updateIssue(issue.id, { projectId: wanted });
      setIssue(held);
      setProjectId(held.project?.id ?? '');
      setSprintId(held.sprint?.id ?? '');
      if (held.project !== null) rememberProject(workspaceId, held.project.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not move the issue to that project.'));
    } finally {
      setSaving(false);
    }
  }

  /** Puts the issue in another sprint of its project, or in the backlog, at once. */
  async function moveToSprint(wanted: string) {
    if (creating) {
      setSprintId(wanted);
      return;
    }
    if (issue === null || saving || wanted === (issue.sprint?.id ?? '')) return;
    setSaving(true);
    setError(null);
    try {
      const held = await updateIssue(issue.id, { sprintId: wanted });
      setIssue(held);
      setSprintId(held.sprint?.id ?? '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not move the issue to that sprint.'));
    } finally {
      setSaving(false);
    }
  }

  /*
   * The ways out, and the one question before any of them.
   *
   * The same hook the function, tool, object and skill editors use. This page
   * is an editor in every way that matters - it holds a report somebody is
   * writing, and there is no copy of it anywhere until Save is pressed - and it
   * was simply never given one, which is what issue #234 found by way of the
   * workspace picker. The picker is the exit no click listener can see, so it
   * asks the guard itself; see `askBeforeLeaving`.
   */
  /*
   * Not in a panel. The guard puts an entry of its own on the history stack to
   * catch Back, and a panel's Back is the board's: closing it. The board asks
   * before it closes or switches a panel that holds writing - see `onDirty`.
   */
  const guard = useLeaveGuard({
    unsaved: unsaved && !embedded,
    backTo: issueList,
    save: () => save(false),
  });

  /*
   * What a panel would lose by being closed: the title and description as
   * written, and a comment half-typed. The page leaves the comment out on
   * purpose - its Save does not store it - but a panel is closed by a press of
   * Escape or a click on another card, which is much easier to do by accident.
   */
  const panelDirty =
    embedded &&
    issue !== null &&
    (title.trim() !== issue.title.trim() || description !== (issue.description ?? '') || comment.trim() !== '');
  useEffect(() => {
    if (!embedded) return undefined;
    panelRef.current?.onDirty(panelDirty);
    return () => panelRef.current?.onDirty(false);
  }, [embedded, panelDirty]);

  /**
   * One field stored the moment it is changed, for the panel.
   *
   * The page keeps labels, type and assignee in the form until Save, which suits
   * a page where Save is also how an issue is filed. Beside a board the point is
   * to go down a column changing things, and a change that waits for a button
   * the card does not show is a change the card does not show. Sent alone, so
   * the title being typed is not stored by somebody choosing an assignee; on a
   * refusal the box goes back to what the server holds.
   */
  async function storeAtOnce(change: IssueInput, back: () => void) {
    if (issue === null) return;
    setError(null);
    try {
      setIssue(await updateIssue(issue.id, change));
    } catch (cause) {
      back();
      setError(cause instanceof Error ? cause.message : t('Could not save the issue.'));
    }
  }

  function changeLabels(next: string[]) {
    const before = labels;
    setLabels(next);
    if (embedded) void storeAtOnce({ labels: next }, () => setLabels(before));
  }

  function changeType(picked: string) {
    const before = typeId;
    setTypeId(picked);
    if (embedded) void storeAtOnce({ typeId: picked }, () => setTypeId(before));
  }

  function changeAssignee(picked: Assignee | null) {
    const before = assignee;
    setAssignee(picked);
    if (embedded) {
      void storeAtOnce({ assigneeKind: picked?.kind ?? null, assigneeId: picked?.id ?? '' }, () => setAssignee(before));
    }
  }

  /*
   * Moving an issue along, in one click from wherever it is.
   *
   * The button walks the workspace's statuses in the workspace's order and
   * round to the start, because that order is the order work happens in here -
   * it is what the administrator arranged. The button says where the issue is
   * now and its title says where pressing it goes, so nothing has to be guessed
   * from an arrow. `nextStatus` in the API module is the walk.
   */
  async function setIssueStatus(wanted: IssueStatus) {
    if (creating || saving) return;
    if (issue === null) return;
    setSaving(true);
    try {
      const held = await updateIssue(issue.id, { status: wanted });
      setIssue(held);
      setStatus(held.status);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not change the status.'));
    } finally {
      setSaving(false);
    }
  }

  /** The one-click move, for the places that offer it. */
  async function toggleStatus() {
    await setIssueStatus(nextStatus(status, definitions));
  }

  /**
   * Where "Close issue" puts it, and where "Reopen issue" brings it back.
   *
   * The first status the workspace counts as closed, and the one new issues
   * start in - read off the flags rather than the names, so a workspace that
   * calls done "Released" closes to Released.
   */
  const closedTarget = definitions.find((one) => one.closed)?.key ?? 'CLOSED';
  const closed = isClosedStatus(status, definitions);

  /**
   * Hands the issue to the agent it is assigned to.
   *
   * The page does not go to the task. Pressing this is not leaving the issue -
   * most people press it and carry on reading - and a navigation from here would
   * also have to argue with the leave guard over a description somebody is
   * halfway through. What it does instead is turn itself into the link, which is
   * the same journey one press later and the one that is still there tomorrow.
   */
  async function startByAI() {
    if (issue === null || starting) return;
    setStarting(true);
    setStartError(null);
    try {
      // Saved first, so the agent is handed the issue as it is on the screen - the agent picked included.
      if (unsaved && !(await save(false))) return;
      const started = await startIssueTask(issue.id, offeredLevels.includes(level) ? level : '');
      setIssueTasks((before) => [started, ...before]);
      // The server moved the issue to In progress, so the page has to say so.
      setStatus('IN_PROGRESS');
      setIssue((current) => (current === null ? current : { ...current, status: 'IN_PROGRESS' }));
      // And it wrote the "Started by AI" comment, which the page shows without a reload:
      // the issue read again, its edits already saved above.
      const again = await fetchIssue(workspaceId, Number(number)).catch(() => null);
      if (again !== null) setIssue(again);
    } catch (cause) {
      setStartError(cause instanceof Error ? cause.message : t('Could not start it.'));
    } finally {
      setStarting(false);
    }
  }

  /** Saving a change to a comment; only the author is offered this. */
  async function saveComment() {
    if (editing === null || saving) return;
    setSaving(true);
    try {
      setIssue(await editIssueComment(editing.id, editing.content));
      setEditing(null);
      setReadingEdit(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not change the comment.'));
    } finally {
      setSaving(false);
    }
  }

  /**
   * Taking a comment off, once the dialog has been answered.
   *
   * The answer is the issue without it, so the thread redraws from the server
   * rather than from a copy this page pruned itself - the history tab, the
   * attachments and the last-comment mark all move with it.
   */
  async function removeComment(id: string) {
    setIssue(await removeIssueComment(id));
    // A comment being corrected that has just been removed is a form with
    // nothing behind it.
    if (editing?.id === id) setEditing(null);
    setRemoving(null);
  }

  async function comment_() {
    const said = comment.trim();
    if (said === '' || creating || saving || issue === null) return;
    setSaving(true);
    try {
      setIssue(await commentOnIssue(issue.id, said, commentFiles.map((file) => file.id)));
      setComment('');
      setCommentFiles([]);
      // The next comment starts as a box to type in, not as a preview of nothing.
      setReadingComment(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not add the comment.'));
    } finally {
      setSaving(false);
    }
  }

  /**
   * Uploads what was picked, and puts it where it belongs.
   *
   * An issue that exists takes its files immediately - there is no "save" step
   * to lose them in, and a file that is on the screen but not on the issue is
   * the kind of thing somebody discovers a week later. One that does not exist
   * yet keeps them beside the form until it is filed.
   */
  async function upload(files: FileList | null, going: 'issue' | 'comment') {
    if (files === null || files.length === 0) return;
    await attach(Array.from(files), going);
    // Cleared so the same file can be picked twice in a row.
    const picker = going === 'comment' ? commentFilesRef.current : issueFilesRef.current;
    if (picker !== null) picker.value = '';
  }

  /** Where both ways of choosing a file end up: the picker, and a paste. */
  async function attach(files: File[], going: 'issue' | 'comment') {
    if (files.length === 0 || workspaceId === '') return;

    setUploading(true);
    setError(null);
    try {
      const held = await uploadIssueAttachments(workspaceId, files);
      if (going === 'comment') {
        setCommentFiles((current) => [...current, ...held]);
      } else if (!creating && issue !== null) {
        setIssue(await attachToIssue(issue.id, held.map((file) => file.id)));
      } else {
        setPending((current) => [...current, ...held]);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Those files could not be uploaded.'));
    } finally {
      setUploading(false);
    }
  }

  /**
   * A screenshot pasted straight in, rather than saved to disk first.
   *
   * Taking a screenshot puts it on the clipboard; attaching it meant saving it
   * to a folder, finding it in a file picker and deleting it afterwards, which
   * is three steps to say "look at this". A pasted image has no name of its
   * own, so it is given one from the clock - the alternative is a page of files
   * all called image.png.
   *
   * Only images. A clipboard can hold anything, and text pasted into a comment
   * is text somebody meant to paste: intercepting that would make an ordinary
   * paste attach a file nobody asked for.
   */
  async function pasted(event: ReactClipboardEvent<HTMLTextAreaElement>, going: 'issue' | 'comment') {
    const carried: DataTransferItem[] = Array.from(event.clipboardData?.items ?? []);
    const images = carried.filter((item) => item.type.startsWith('image/'));
    if (images.length === 0) return;

    // Kept out of the box it was aimed at: an image pasted into a textarea
    // would otherwise leave its file name behind as text.
    event.preventDefault();

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const files = images
      .map((item, at) => {
        const file = item.getAsFile();
        if (file === null) return null;
        const kind = file.type.split('/')[1] ?? 'png';
        return new File([file], `Pasted ${stamp}${images.length > 1 ? ` (${at + 1})` : ''}.${kind}`, {
          type: file.type,
        });
      })
      .filter((file): file is File => file !== null);
    if (files.length === 0) return;

    await attach(files, going);
  }

  /**
   * Takes a file off again, wherever it is showing.
   *
   * The server refuses this for anybody but whoever attached it, so the button
   * is only offered to them - but the issue is read again afterwards rather
   * than edited in place, because a file may have been on a comment and
   * unpicking that here would be this page keeping its own account of what the
   * issue holds.
   */
  async function detach(id: string) {
    setError(null);
    try {
      await removeIssueAttachment(id);
      setPending((current) => current.filter((file) => file.id !== id));
      setCommentFiles((current) => current.filter((file) => file.id !== id));
      if (previewId === id) setPreviewId(null);
      if (!creating) {
        const again = await fetchIssue(workspaceId, Number(number));
        if (again !== null) setIssue(again);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not remove the attachment.'));
    }
  }

  /**
   * Hangs an address on the issue.
   *
   * What may be kept is the server's decision, not this page's - only http and
   * https, because a link is rendered as an anchor other people click - so
   * nothing is checked here beyond there being something to send, and the
   * refusal is shown in the words the server used.
   */
  async function addLink() {
    const address = linkUrl.trim();
    if (address === '' || saving) return;
    if (creating) {
      /*
       * Nothing to send: there is no issue to send it to, so the address waits
       * on the page the way a picked file waits. Whether it may be kept is
       * still the server's decision and not this page's - it is simply asked
       * later, which is the whole of what makes this different from the case
       * below.
       */
      const key = `pending-${linkKeys.current++}`;
      setPendingLinks((current) => [...current, { key, url: address, title: linkTitle }]);
      setLinkUrl('');
      setLinkTitle('');
      setAddingLink(false);
      return;
    }
    if (issue === null) return;
    setSaving(true);
    setError(null);
    try {
      setIssue(await addIssueLink(issue.id, address, linkTitle));
      setLinkUrl('');
      setLinkTitle('');
      setAddingLink(false);
    } catch (cause) {
      // The boxes are left as they were: a refused address is usually one
      // keystroke from an accepted one.
      setError(cause instanceof Error ? cause.message : t('That link could not be added.'));
    } finally {
      setSaving(false);
    }
  }

  /**
   * Hangs the waiting addresses on the issue that has just been filed.
   *
   * One at a time, and a refusal is kept rather than thrown, because one bad
   * address is no reason to drop the good ones typed after it. What comes back
   * is the addresses the server would not take, each with the words it used.
   *
   * The box counts too. Somebody who types an address and then presses File
   * Issue has plainly asked for that address to be on the issue, and losing it
   * because they did not press Add first would be the page being pedantic
   * about its own buttons.
   */
  async function hangLinks(id: string): Promise<string[]> {
    const typed = linkUrl.trim();
    const wanted =
      typed === '' ? pendingLinks : [...pendingLinks, { key: 'typed', url: typed, title: linkTitle }];
    setLinkUrl('');
    setLinkTitle('');
    setAddingLink(false);

    const refused: string[] = [];
    for (const link of wanted) {
      try {
        await addIssueLink(id, link.url, link.title);
      } catch (cause) {
        refused.push(`${link.url} - ${cause instanceof Error ? cause.message : 'refused'}`);
      }
    }
    return refused;
  }

  /**
   * What to say when the issue was filed and an address on it was not.
   *
   * The number goes first because that is the part somebody has to know: the
   * issue is real, whatever else went wrong, and a message that only said "the
   * link was refused" would read like nothing at all had happened.
   */
  function refusalOf(made: number, refused: string[]): string | null {
    if (refused.length === 0) return null;
    const what = refused.length === 1 ? 'this address was not added' : 'these addresses were not added';
    return `Filed as #${made}, but ${what}: ${refused.join('; ')}.`;
  }

  /** Takes a waiting one off again, before there is an issue to take it off. */
  function dropPendingLink(key: string) {
    setPendingLinks((current) => current.filter((link) => link.key !== key));
  }

  /** Takes one off again; only whoever added it is offered the button. */
  async function removeLink(id: string) {
    if (issue === null) return;
    setError(null);
    try {
      await removeIssueLink(id);
      const again = await fetchIssue(workspaceId, Number(number));
      if (again !== null) setIssue(again);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not remove the link.'));
    }
  }

  function addLabel() {
    const wanted = labelDraft.trim();
    if (wanted === '' || labels.includes(wanted)) {
      setLabelDraft('');
      return;
    }
    changeLabels([...labels, wanted]);
    setLabelDraft('');
  }

  /*
   * What is on the issue itself: its own files once it exists, and what is
   * waiting for it while it does not.
   */
  const issueFiles = creating ? pending : (issue?.attachments ?? []);
  /*
   * The same again for the addresses: what the issue holds once it exists, and
   * what is waiting to be hung on it while it does not. A waiting one has no
   * reading of GitHub's shape because the server works that out when it is
   * given the address, so it shows as what was typed until the issue is filed.
   */
  const issueLinks: DrawnLink[] = creating
    ? pendingLinks.map((link) => ({
        id: link.key,
        url: link.url,
        title: link.title.trim() === '' ? null : link.title,
        github: null,
        addedBy: null,
        addedAt: null,
        mine: true,
      }))
    : (issue?.links ?? []);
  /*
   * Every picture on the page, in the order they are read in, so the viewer's
   * arrows walk the issue rather than only the chip that was clicked.
   */
  const pictures = [
    ...issueFiles,
    ...(issue?.comments.flatMap((said) => said.attachments) ?? []),
    ...commentFiles,
  ].filter((file) => isShowable(file.contentType));

  return (
    <IssueFrame
      embedded={embedded}
      shell={{
        title: creating ? t('New issue') : issue === null ? undefined : `${issue.project?.key ?? ''} #${issue.number} ${issue.title}`.trim(),
        user: shellUser(session),
        workspacePath: `/workspace/${workspaceId}`,
        showAdmin: session.admin,
        onSignOut,
        sidebar: <WorkspaceSidebar workspaceId={workspaceId} />,
      }}
    >
      {loadError !== null ? (
        <section className={styles.card}>
          <p className={styles.error} role="alert">
            {loadError}
          </p>
        </section>
      ) : !creating && issue === null ? (
        <section className={styles.card}>
          <Loader />
        </section>
      ) : (
        <section className={embedded ? `${styles.card} ${styles.cardPanel}` : styles.card}>
          <header className={embedded ? `${styles.header} ${styles.headerPanel}` : styles.header}>
            <div className={styles.titleRow}>
              {panel === undefined && <BackLink to={issueList} label={t('Issues')} />}
              {!creating && (
                <span className={styles.number} data-testid="issue-number">
                  {/* A real space, not a margin: copied, read aloud or searched, it is "ORK #12", not "ORK#12". */}
                  {issue?.project && <span className={styles.projectKey}>{issue.project.key}</span>}
                  {issue?.project && ' '}#{issue?.number}
                </span>
              )}
              {/* One line of text that wraps, so Enter and a pasted line break are not let in. */}
              <textarea
                ref={titleBox}
                className={styles.titleInput}
                rows={1}
                value={title}
                placeholder={t('What is wrong?')}
                aria-label={t('Title')}
                onChange={(event) => setTitle(event.target.value.replace(/\s*[\r\n]+\s*/g, ' '))}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !creating && issue !== null && title !== issue.title) {
                    event.preventDefault();
                    event.stopPropagation();
                    setTitle(issue.title);
                    event.currentTarget.blur();
                    return;
                  }
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  event.stopPropagation();
                  if (event.shiftKey || creating || event.repeat || saving || title.trim() === '') return;
                  void save().then((ok) => {
                    if (ok) titleBox.current?.blur();
                  });
                }}
              />
              {panel !== undefined && (
                <button
                  type="button"
                  className={styles.panelClose}
                  onClick={panel.onClose}
                  aria-label={t('Close details')}
                  title={`${t('Close details')} (Esc)`}
                  data-testid="board-issue-close"
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
                    <path d="M4 4l8 8M12 4l-8 8" />
                  </svg>
                </button>
              )}
            </div>

            <div className={styles.actions}>
              {panel !== undefined && (
                <>
                  {/* Where the whole page is; a link, so Ctrl-click and the context menu work as on any link. */}
                  <Link className={styles.ghost} to={panel.fullPage} state={panel.fullPageState}>
                    {t('Open full page')}
                  </Link>
                </>
              )}
              {/*
                Administrators only, and the button is only drawn for them so
                that it and the server's refusal agree - a button that exists
                only to be told no is worse than no button.
              */}
              {!creating && (
                <span className={styles.shareHolder}>
                  <button
                    type="button"
                    className={styles.ghost}
                    aria-haspopup="menu"
                    aria-expanded={sharing}
                    data-issue-share=""
                    onClick={() => setSharing((open) => !open)}
                  >
                    {t('Share')}
                  </button>
                  {sharing && (
                    <span className={styles.shareMenu} role="menu" data-issue-share-menu="">
                      <button
                        type="button"
                        role="menuitem"
                        className={styles.shareItem}
                        data-issue-copy-link=""
                        onClick={() => {
                          // The whole address, so it can be pasted anywhere: in the board preview use the issue's full page (#104).
                          const address = panel !== undefined
                            ? new URL(panel.fullPage, window.location.origin).href
                            : `${window.location.origin}${window.location.pathname}`;
                          setSharing(false);
                          void copyText(address).then((done) => setShared(done ? t('Link copied') : address));
                        }}
                      >
                        {t('Copy link')}
                      </button>
                    </span>
                  )}
                  {shared !== null && (
                    <span className={styles.shareNotice} role="status" data-issue-share-notice="">
                      {shared}
                    </span>
                  )}
                </span>
              )}
              {!creating && !embedded && session.admin && (
                <button
                  type="button"
                  className={styles.ghost}
                  title={t('Move this issue to another workspace')}
                  onClick={() => setMoving(issue)}
                >{t('Move')}</button>
              )}
              {!creating && !embedded && (
                // Worded, as Move and Save beside it are: a lone bin read smaller than its neighbours.
                <button
                  type="button"
                  className={`${styles.ghost} ${styles.danger}`}
                  aria-label={t('Delete this issue')}
                  title={t('Delete this issue')}
                  onClick={() => setDeleting(issue)}
                >
                  {t('Delete')}
                </button>
              )}
              {creating && (
                /*
                  Beside the button it changes, not above it: a checkbox that
                  alters what a button does has to be read in the same glance
                  as the button.
                */
                <label className={styles.fileAnother}>
                  <input
                    type="checkbox"
                    checked={fileAnother}
                    onChange={(event) => setFileAnother(event.target.checked)}
                  />
                  {t('File another')}
                </label>
              )}
              <button
                type="button"
                className={styles.save}
                onClick={() => void save()}
                disabled={saving || title.trim() === ''}
              >
                {saving ? t('Saving…') : creating ? t('File Issue') : 'Save'}
              </button>
            </div>
          </header>

          {error !== null && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}

          {creating && similar.length > 0 && (
            <div className={styles.similar} role="status" data-testid="issue-similar">
              <strong>{t('These look similar')}</strong>
              <ul>
                {similar.map((one) => (
                  <li key={one.id}>
                    <Link to={`/workspace/${workspaceId}/issues/${one.number}`} target="_blank" rel="noreferrer">
                      #{one.number} {one.title}
                    </Link>
                  </li>
                ))}
              </ul>
              <span>{t('Open one of them instead, or file this anyway if it is a different thing.')}</span>
            </div>
          )}

          {/*
            An emptied form looks exactly like a form that did nothing, so the
            one just filed says so and links to itself - the only way back to it
            once the page has moved on. Shown beside an error rather than
            instead of one, because filing the issue and failing to put an
            address on it is both of those things at once; the number is
            forgotten when the next save begins, so it can never be stale.
          */}
          {creating && filed !== null && (
            <p className={styles.filed} role="status">
              Filed{' '}
              <Link to={`/workspace/${workspaceId}/issues/${filed}`} className={styles.filedLink}>
                #{filed}
              </Link>
              {t('. The next one is ready.')}
            </p>
          )}

          {/*
            Below the header and above everything else, because it divides the
            page rather than the description: what the issue says, and what has
            happened to it. Not drawn while one is being filed - an issue that
            does not exist yet has no history, and a tab that is always empty is
            a tab that teaches people not to press it.
          */}
          {!creating && (
            <div className={styles.tabs} role="tablist" aria-label={t('Issue')}>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'issue'}
                className={tab === 'issue' ? styles.tabActive : styles.tab}
                onClick={() => setTab('issue')}
              >{t('Issue')}</button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'history'}
                className={tab === 'history' ? styles.tabActive : styles.tab}
                onClick={() => setTab('history')}
              >{t('History')}</button>
            </div>
          )}

          {/*
            The side keeps its place under both tabs. What the issue is right
            now - who has it, what it is called, whether it is closed - is the
            context somebody reads a history against, and taking it away to show
            them how it got here would be answering half the question.
          */}
          <div className={styles.split}>
            {tab === 'history' ? (
              <div className={styles.main}>
                <History
                  history={history}
                  error={historyError}
                  statuses={definitions}
                  faces={faces}
                  onShowComment={(id) => {
                    setTab('issue');
                    /*
                      After the tab has been drawn, which is why this waits: the
                      comment is not on the page at the moment the button is
                      pressed, so anything looking for it now finds nothing.
                    */
                    window.setTimeout(() => {
                      document
                        .getElementById(`comment-${id}`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }, 0);
                  }}
                />
              </div>
            ) : (
            <div className={styles.main}>
              <span className={styles.labelRow}>
                <span className={styles.label}>{t('Description')}</span>
                {/*
                  Offered while the issue is being filed too. A report is
                  written once and read by everybody after, so the moment
                  somebody most wants to see how their markdown lands is
                  before they have handed it over.
                */}
                <button type="button" className={styles.textButton} onClick={() => setWriting(!writing)}>
                  {writing ? 'Preview' : 'Edit'}
                </button>
              </span>
              {writing ? (
                <MarkdownEditor
                  value={description}
                  onChange={setDescription}
                  workspaceId={workspaceId}
                  mentionNames={faces.mentionNames}
                  rows={10}
                  ariaLabel={t('Description')}
                  placeholder={t('What happens, and what should happen instead. Paste a screenshot to attach it.')}
                  onPaste={(event) => void pasted(event, 'issue')}
                />
              ) : (
                /* What was written, as it reads. Clicking it writes again,
                   because the thing somebody wants after reading their own
                   description is usually to change it. */
                <Written text={description} workspaceId={workspaceId} mentions={marks} onWrite={() => setWriting(true)} />
              )}

              {/*
                What came with the issue, under what it says.

                Shown even when uploads have been switched off, because turning
                them off stops new files rather than taking away the evidence on
                issues that already have some.
              */}
              {(attachmentsAllowed || issueFiles.length > 0) && (
                <section className={styles.files}>
                  <span className={styles.labelRow}>
                    <span className={styles.label}>{t('Attachments')}</span>
                    {attachmentsAllowed && (
                      <button
                        type="button"
                        className={styles.textButton}
                        disabled={uploading}
                        onClick={() => issueFilesRef.current?.click()}
                      >
                        {uploading ? t('Uploading…') : t('Attach files')}
                      </button>
                    )}
                  </span>
                  {/*
                    "Nothing attached yet." stops being true the moment a file
                    is on it. That a screenshot beats a paragraph is an argument
                    for attaching one, and it is exactly as true of an issue with
                    four files on it - so by the rules file's test it is not
                    status. Behind the (?) beside the line, not deleted: it is
                    the only place the product makes the case.
                  */}
                  {issueFiles.length === 0 ? (
                    <p className={styles.nothing}>
                      <span className={styles.labelWithHint}>
                        {t('Nothing attached yet.')}
                        <FieldHint label={t('Nothing attached yet')}>
                          {t('A screenshot is worth a paragraph of description. Anything else that shows the thing rather than describes it belongs here too — a log, an export, the file that would not open.')}
                        </FieldHint>
                      </span>
                    </p>
                  ) : (
                    <Attachments files={issueFiles} onOpen={setPreviewId} onRemove={(id) => void detach(id)} />
                  )}
                  <input
                    ref={issueFilesRef}
                    className={styles.hiddenPicker}
                    type="file"
                    multiple
                    onChange={(event) => void upload(event.target.files, 'issue')}
                    aria-hidden="true"
                    tabIndex={-1}
                  />
                </section>
              )}

              {/*
                Where the rest of the story is.

                Offered while the issue is being filed too. The pull request
                and the failing page are what somebody has open at the moment
                they decide to report something, and telling them to file first
                and come back is telling them to lose the tab they were looking
                at.
              */}
              <section className={styles.files}>
                <span className={styles.labelRow}>
                  <span className={styles.label}>{t('Links')}</span>
                  <button
                    type="button"
                    className={styles.textButton}
                    onClick={() => {
                      setAddingLink(!addingLink);
                      setLinkUrl('');
                      setLinkTitle('');
                    }}
                  >
                    {addingLink ? 'Cancel' : t('Add a link')}
                  </button>
                </span>
                {addingLink && (
                  <div className={styles.linkForm}>
                    <input
                      className={styles.linkInput}
                      type="url"
                      value={linkUrl}
                      placeholder="https://…"
                      aria-label={t('Address')}
                      autoFocus
                      onChange={(event) => setLinkUrl(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          void addLink();
                        }
                      }}
                    />
                    {/*
                      Optional, and says so: a GitHub address names itself,
                      and a box that looks required would have people typing
                      "PR" into it.
                    */}
                    <input
                      className={styles.linkInput}
                      type="text"
                      value={linkTitle}
                      placeholder={t('What to call it (optional)')}
                      aria-label={t('What to call it')}
                      onChange={(event) => setLinkTitle(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          void addLink();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className={styles.textButton}
                      disabled={saving || linkUrl.trim() === ''}
                      onClick={() => void addLink()}
                    >{t('Add')}</button>
                  </div>
                )}
                {issueLinks.length === 0 ? (
                  <p className={styles.nothing}>
                    {t('Nothing linked yet. The pull request, the dashboard, the page that will not load.')}
                  </p>
                ) : (
                  <Links
                    links={issueLinks}
                    onRemove={(id) => {
                      // While the issue is being written the rows are this
                      // page's own, so taking one off is a matter for this page
                      // alone; once it exists the server is what holds them.
                      if (creating) dropPendingLink(id);
                      else void removeLink(id);
                    }}
                  />
                )}
              </section>

              {/*
                What this issue has to do with the others, under the addresses
                because the two are the same question asked twice: what else is
                this about, outside the tracker and inside it.

                Only once the issue exists, unlike the addresses above. A link
                is a row naming two issues, and while this form is still being
                written there is only one of them - the same reason the observer
                list and the reporter block wait.
              */}
              {!creating && issue !== null && (
                <IssueRelationList
                  workspaceId={workspaceId}
                  issueId={issue.id}
                  number={issue.number}
                  related={issue.related}
                  statuses={definitions}
                  onChanged={setIssue}
                />
              )}

              {!creating && (
                <section className={styles.comments}>
                  <h2 className={styles.commentsTitle}>Comments</h2>
                  {issue?.comments.length === 0 && <p className={styles.nothing}>Nothing said yet.</p>}

                  {/*
                    What changed, in time with what was said: a status moved, a label added, the issue handed on -
                    each a line between the comments it happened between, who did it and when (alice #893). The
                    History tab keeps the full record; comments are drawn here as they always were.
                  */}
                  {timelineOf(issue?.comments ?? [], history).map((entry) => entry.event !== undefined ? (
                    <p key={`event-${entry.event.id}`} className={styles.timelineEvent} data-testid="issue-timeline-event" data-kind={entry.event.kind}>
                      <span className={styles.timelineDot} aria-hidden="true" />
                      <span className={styles.timelineText}>
                        {said(entry.event, definitions)}{' '}
                        <time className={styles.historyWhen} dateTime={entry.event.at} title={new Date(entry.event.at).toLocaleString(undefined, zoned())}>
                          {timeAgo(entry.event.at)}
                        </time>
                      </span>
                    </p>
                  ) : ((said: IssueComment) => (
                    <article key={said.id} id={`comment-${said.id}`} className={styles.comment}>
                      <IssueFace name={said.author} faces={faces} testId="issue-comment-face" />
                      <div className={styles.commentBody}>
                        <p className={styles.commentHead}>
                          <strong>{said.author}</strong> commented {timeAgo(said.createdAt)}
                          {/* Said, not hidden: a comment that changed says so. */}
                          {said.editedAt !== null && <span className={styles.edited}> · edited</span>}
                          {said.mine && editing?.id !== said.id && (
                            <button
                              type="button"
                              className={styles.textButton}
                              onClick={() => {
                                setEditing({ id: said.id, content: said.content });
                                setReadingEdit(false);
                              }}
                            >
                              {t('Edit')}
                            </button>
                          )}
                          {/*
                            Wider than Edit: whoever wrote it, or an administrator
                            of this workspace. The server says which on the comment
                            rather than this page comparing names, so the button and
                            the refusal cannot disagree.
                          */}
                          {said.mayRemove && (
                            <button
                              type="button"
                              className={styles.textButton}
                              aria-label={t('Remove this comment')}
                              onClick={() => setRemoving({ id: said.id, author: said.author })}
                            >
                              {t('Remove')}
                            </button>
                          )}
                        </p>

                        {editing?.id === said.id ? (
                          <div className={styles.commentEditor}>
                            <span className={styles.labelRow}>
                              <span className={styles.label}>Comment</span>
                              <button
                                type="button"
                                className={styles.textButton}
                                onClick={() => setReadingEdit(!readingEdit)}
                              >
                                {readingEdit ? 'Edit' : 'Preview'}
                              </button>
                            </span>
                            {readingEdit ? (
                              <Written
                                text={editing.content}
                                workspaceId={workspaceId}
                                mentions={marks}
                                onWrite={() => setReadingEdit(false)}
                                short
                              />
                            ) : (
                              <MarkdownEditor
                                value={editing.content}
                                onChange={(next) => setEditing({ id: said.id, content: next })}
                                workspaceId={workspaceId}
                                mentionNames={faces.mentionNames}
                                rows={4}
                                ariaLabel={t('Edit this comment')}
                              />
                            )}
                            <div className={styles.composerActions}>
                              <button
                                type="button"
                                className={styles.ghost}
                                onClick={() => {
                                  setEditing(null);
                                  setReadingEdit(false);
                                }}
                              >
                                {t('Cancel')}
                              </button>
                              <button
                                type="button"
                                className={styles.save}
                                onClick={() => void saveComment()}
                                disabled={saving || editing.content.trim() === ''}
                              >
                                {t('Save')}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className={styles.commentText}>
                            <Markdown issuesIn={workspaceId} mentions={marks}>
                              {said.content}
                            </Markdown>
                          </div>
                        )}

                        {said.attachments.length > 0 && (
                          <Attachments
                            files={said.attachments}
                            onOpen={setPreviewId}
                            onRemove={(id) => void detach(id)}
                          />
                        )}
                      </div>
                    </article>
                  ))(entry.comment))}

                  <div className={styles.composer}>
                    {/* What is going with the comment, above the box it is going from. */}
                    {commentFiles.length > 0 && (
                      <Attachments
                        files={commentFiles}
                        onOpen={setPreviewId}
                        onRemove={(id) => void detach(id)}
                      />
                    )}
                    <span className={styles.labelRow}>
                      <span className={styles.label}>Comment</span>
                      <button
                        type="button"
                        className={styles.textButton}
                        onClick={() => setReadingComment(!readingComment)}
                      >
                        {readingComment ? 'Edit' : 'Preview'}
                      </button>
                    </span>
                    {readingComment ? (
                      <Written
                        text={comment}
                        workspaceId={workspaceId}
                        mentions={marks}
                        onWrite={() => setReadingComment(false)}
                        short
                      />
                    ) : (
                      <MarkdownEditor
                        value={comment}
                        onChange={setComment}
                        workspaceId={workspaceId}
                        mentionNames={faces.mentionNames}
                        rows={3}
                        ariaLabel={t('Add a comment')}
                        placeholder={t('Say something… paste a screenshot to attach it.')}
                        onPaste={(event) => void pasted(event, 'comment')}
                      />
                    )}
                    <div className={styles.composerActions}>
                      {attachmentsAllowed && (
                        <button
                          type="button"
                          className={styles.textButton}
                          disabled={uploading}
                          onClick={() => commentFilesRef.current?.click()}
                        >
                          {uploading ? t('Uploading…') : t('Attach files')}
                        </button>
                      )}
                      <input
                        ref={commentFilesRef}
                        className={styles.hiddenPicker}
                        type="file"
                        multiple
                        onChange={(event) => void upload(event.target.files, 'comment')}
                        aria-hidden="true"
                        tabIndex={-1}
                      />
                      {/* Closing and commenting are the two things anybody does here. */}
                      <button
                        type="button"
                        className={styles.ghost}
                        onClick={() => void setIssueStatus(closed ? initialStatus(definitions) : closedTarget)}
                        disabled={saving}
                      >
                        {closed ? t('Reopen issue') : t('Close issue')}
                      </button>
                      <button
                        type="button"
                        className={styles.save}
                        onClick={() => void comment_()}
                        disabled={saving || comment.trim() === ''}
                      >
                        {t('Comment')}
                      </button>
                    </div>
                  </div>
                </section>
              )}
            </div>
            )}

            <aside className={styles.side}>
              <div className={styles.sideField}>
                <span className={styles.label}>Status</span>
                <button
                  type="button"
                  className={styles.statusButton}
                  style={statusStyle(status, definitions)}
                  data-testid="issue-status"
                  onClick={() => void toggleStatus()}
                  disabled={creating || saving}
                  title={
                    creating
                      ? t('A new issue opens when it is filed')
                      : `Press for ${statusLabel(nextStatus(status, definitions), definitions).toLowerCase()}`
                  }
                >
                  {statusLabel(status, definitions)}
                </button>
              </div>

              {/*
                One of a short, closed list, so a select and not the text box
                the labels below get. Untyped is a choice in it rather than the
                absence of one - an issue nobody has classified is a real state
                and stays readable as one.
              */}
              <div className={styles.sideField}>
                <span className={styles.label}>Type</span>
                {/*
                  The select wears the type's badge colours itself. A badge under it said the same
                  word a second time, one line down.
                */}
                {(() => {
                  const typeName = types.find((type) => type.id === typeId)?.name;
                  const tone = typeName === undefined ? undefined : issueTypeTone(typeName);
                  return (
                    <span
                      className={styles.typeHolder}
                      style={tone === undefined ? undefined : ({
                        '--type-bg': `var(--issue-type-${tone}-bg)`,
                        '--type-fg': `var(--issue-type-${tone}-fg)`,
                      } as CSSProperties)}
                    >
                      <Select
                        className={tone === undefined ? styles.typeSelect : `${styles.typeSelect} ${styles.typeSelectTinted}`}
                        aria-label={t('Issue type')}
                        value={typeId}
                        onChange={changeType}
                        disabled={saving}
                        data-issue-type={typeName}
                        data-issue-type-tone={tone}
                      >
                        <option value="">Untyped</option>
                        {types.map((type) => (
                          <option key={type.id} value={type.id}>
                            {type.name}
                          </option>
                        ))}
                      </Select>
                    </span>
                  );
                })()}
              </div>

              {/*
                Which project it is filed in. One of a short, closed list, so a
                select. Shown when there is a choice, or when the issue holds a
                project that is not on the list: an archived one still reads.
              */}
              {(projects.length > 1 || creating === false) && (
                <div className={styles.sideField}>
                  <span className={styles.label}>{t('Project')}</span>
                  <Select
                    className={styles.typeSelect}
                    aria-label={t('Issue project')}
                    value={projectId}
                    onChange={(picked) => void moveToProject(picked)}
                    disabled={saving}
                    data-testid="issue-project"
                  >
                    {projects
                      .filter((one) => !one.archived || one.id === projectId)
                      .map((one) => (
                        <option key={one.id} value={one.id}>
                          {one.key} · {one.name}
                        </option>
                      ))}
                  </Select>
                </div>
              )}

              {/* Which of the project's sprints it is in. Nothing to choose until the project has one. */}
              {(sprintId !== '' || sprints.some((one) => one.state !== 'CLOSED')) && (
                <div className={styles.sideField}>
                  <span className={styles.label}>{t('Sprint')}</span>
                  <Select
                    className={styles.typeSelect}
                    aria-label={t('Issue sprint')}
                    value={sprintId}
                    onChange={(picked) => void moveToSprint(picked)}
                    disabled={saving}
                    data-testid="issue-sprint"
                  >
                    <option value="">{t('Backlog')}</option>
                    {sprints
                      .filter((one) => one.state !== 'CLOSED' || one.id === sprintId)
                      .map((one) => (
                        <option key={one.id} value={one.id}>
                          {one.state === 'CLOSED' ? tf('{name} (closed)', { name: one.name }) : one.name}
                        </option>
                      ))}
                  </Select>
                </div>
              )}

              <AssigneePicker workspaceId={workspaceId} chosen={assignee} onChoose={changeAssignee} />

              {/*
                Claim: take it for yourself so nobody else starts it. Drawn on an issue nobody holds, and
                answered by the server, which decides - two people pressing at once get one winner and the
                other is told who holds it, here, in words.
              */}
              {!creating && issue !== null && (issue.assignee === null || claimNote !== null) && (
                <div className={styles.sideField} data-testid="issue-claim">
                  {issue.assignee === null && (
                    <button type="button" className={styles.ghost} onClick={() => void claim()} disabled={claiming} data-testid="issue-claim-button">
                      {claiming ? t('Claiming…') : t('Claim')}
                    </button>
                  )}
                  {claimNote !== null && (
                    <p className={styles.error} role="status" data-testid="issue-claim-note">
                      {claimNote}
                    </p>
                  )}
                </div>
              )}

              {/*
                Under the assignee, because it is about the assignee.

                Drawn only where the issue is assigned to an *agent* and is not
                closed - a person and nobody cannot be set to work, and a button that exists only to be refused is
                worse than no button. It is the same condition the server checks,
                so the two cannot disagree.

                Once something is going it is a link and not a button. Two people
                looking at a stalled issue will both press it, and what the
                second one needs is the task that already exists rather than a
                second agent on the same problem.

                Read off the picker, not the saved issue: pressing it saves
                whatever is unsaved first, so the agent chosen is the one that
                is handed the work.
              */}
              {!creating &&
                issue !== null &&
                assignee?.kind === 'AGENT' &&
                !isClosedStatus(issue.status, definitions) && (
                  <div className={styles.sideField} data-testid="issue-ai">
                    <span className={styles.labelWithHint}>
                      <span className={styles.label}>Start by AI</span>
                      <FieldHint label={t('Start by AI')}>
                        Hands this issue to <strong>{assignee.name}</strong> as a task: the number,
                        the title, the kind, the labels, the description and the conversation, in the
                        agent's own words no further than that. The issue moves to In progress and the
                        task is linked to it both ways, so whoever is watching this issue hears what the
                        agent asks for and what it comes back with. Nothing puts the issue back
                        afterwards — a task that fails or is stopped leaves it where you put it, and it
                        is yours to move.
                      </FieldHint>
                    </span>
                    {stillGoing(issueTasks) !== null ? (
                      <Link
                        className={styles.aiRunning}
                        data-testid="issue-task-link"
                        to={`/workspace/${workspaceId}/tasks/${stillGoing(issueTasks)?.id}`}
                      >
                        {/* Held for a switched-off agent or model: say so, not "working". #40. */}
                        {(() => {
                          const going = stillGoing(issueTasks);
                          const held = going === null ? null : pausedLine(going);
                          return held === null ? t('Working on it — open the task') : `${held} — ${t('open the task')}`;
                        })()}
                      </Link>
                    ) : (
                      <span className={styles.aiRow}>
                      <button
                        type="button"
                        className={styles.aiStart}
                        data-testid="issue-start-ai"
                        disabled={starting || saving}
                        onClick={() => void startByAI()}
                      >
                        {starting ? 'Starting…' : t('Start by AI')}
                      </button>
                      {offeredLevels.length > 0 && (
                        <span className={styles.aiLevel} title={t('How long its model thinks, for the whole task: it does not change once the task runs. More is slower, and worth it for the hardest work. Default is the agent’s own level.')}>
                          <ReasoningLevel
                            id="issue-reasoning-effort"
                            className={styles.aiLevelSelect}
                            levels={offeredLevels}
                            own={levels?.own ?? null}
                            value={level}
                            onChange={setLevel}
                            disabled={starting || saving}
                            label={t('Reasoning effort')}
                          />
                          <img src={chevronDown12Icon} alt="" width={12} height={12} />
                        </span>
                      )}
                      </span>
                    )}
                    {stillGoing(issueTasks) === null && issueTasks.length > 0 && (
                      <Link
                        className={styles.aiLast}
                        data-testid="issue-task-link"
                        to={`/workspace/${workspaceId}/tasks/${issueTasks[0].id}`}
                      >
                        Last task: {TASK_STATUS_LABEL[issueTasks[0].status].toLowerCase()}
                      </Link>
                    )}
                    {startError !== null && (
                      <span className={styles.startError} role="alert">
                        {startError}
                      </span>
                    )}
                  </div>
                )}

              {/*
                The tasks this issue started, with their state and what each is
                doing - on every issue that has any, the open one an agent holds
                included (#38): the control above links only the one still going,
                and the agent's announcement in the thread is not the only way
                back to the rest.
              */}
              {!creating &&
                issue !== null &&
                issueTasks.length > 0 && (
                  <div className={styles.sideField}>
                    <IssueTasks
                      workspaceId={workspaceId}
                      tasks={issueTasks}
                      faces={faces}
                      open={openTasks}
                      onToggle={(id, now) => setOpenTasks((before) => ({ ...before, [id]: now }))}
                    />
                  </div>
                )}

              <div className={styles.sideField}>
                <span className={styles.label}>Labels</span>
                <div className={styles.labels}>
                  {labels.map((label) => (
                    <button
                      key={label}
                      type="button"
                      className={styles.label_}
                      title={`${label} - ${t('Remove this label')}`}
                      onClick={() => changeLabels(labels.filter((held) => held !== label))}
                    >
                      {/* One line whatever the width: a long label ends in an ellipsis, and the × stays beside it. */}
                      <span className={styles.labelText}>{label}</span> ×
                    </button>
                  ))}
                </div>
                <input
                  className={styles.labelInput}
                  type="text"
                  value={labelDraft}
                  placeholder={t('Add a label…')}
                  aria-label={t('Add a label')}
                  onChange={(event) => setLabelDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      addLabel();
                    }
                  }}
                  onBlur={addLabel}
                />
                {/*
                  What this workspace already calls things, lately used first
                  and narrowed as you type. Only labels not already on this
                  issue, and only when there is something to choose - a list
                  that never shrinks is a list nobody reads.
                */}
                {known.filter(
                  (one) =>
                    !labels.includes(one) &&
                    (labelDraft.trim() === '' || one.toLowerCase().includes(labelDraft.trim().toLowerCase())),
                ).length > 0 && (
                  <div className={styles.labelSuggestions}>
                    {known
                      .filter(
                        (one) =>
                          !labels.includes(one) &&
                          (labelDraft.trim() === '' ||
                            one.toLowerCase().includes(labelDraft.trim().toLowerCase())),
                      )
                      .slice(0, SUGGESTIONS)
                      .map((one) => (
                        <button
                          key={one}
                          type="button"
                          className={styles.labelSuggestion}
                          // Pressed rather than clicked, so the label box losing
                          // focus does not add whatever was half-typed first.
                          onMouseDown={(event) => {
                            event.preventDefault();
                            changeLabels([...labels, one]);
                            setLabelDraft('');
                          }}
                        >
                          + {one}
                        </button>
                      ))}
                  </div>
                )}
              </div>

              {/*
                Below Labels, where it was asked for, and only once the issue
                exists - an observer is a row against an issue, and there is
                nothing to hang one on while the form is still being written.
                The same reason the Reporter block underneath waits.
              */}
              {!creating && issue !== null && (
                <ObserverList
                  workspaceId={workspaceId}
                  issueId={issue.id}
                  observers={issue.observers}
                  admin={session.admin}
                  onChanged={setIssue}
                />
              )}

              {!creating && (
                <div className={styles.sideField}>
                  <span className={styles.label}>Reporter</span>
                  <span className={styles.reporter}>
                    <IssueFace name={issue?.reporter ?? '?'} faces={faces} testId="issue-reporter-face" />
                    {issue?.reporter}
                  </span>
                  <span className={styles.when}>opened {timeAgo(issue?.createdAt ?? '')}</span>
                </div>
              )}
            </aside>
          </div>
        </section>
      )}

      {/*
        A picture opens over the issue rather than in a tab: a tab loses the
        issue it belongs to, and somebody checking a screenshot wants to look
        and carry on reading. Its own address, because an issue's files and a
        chat's are different rows served by different endpoints.
      */}
      <AttachmentViewer
        images={pictures}
        openId={previewId}
        onClose={() => setPreviewId(null)}
        onOpen={setPreviewId}
        urlOf={issueAttachmentUrl}
      />

      {/*
        The page goes to the issue's new address rather than reloading this one.
        The number changed, so the address in the bar now belongs to nothing, or
        to whatever was filed here next.
      */}
      <MoveIssueDialog
        issue={moving}
        onClose={() => setMoving(null)}
        onMoved={(moved) => {
          setMoving(null);
          navigate(`/workspace/${moved.workspaceId}/issues/${moved.number}`);
        }}
      />

      {/*
        Back to the list once it is gone: this page's address no longer names
        anything, so staying here would only show the not-found card.
      */}
      {/*
        Asked before it happens, like everything else here that cannot be
        undone. Named by whoever wrote the comment rather than by what it said.
      */}
      <ConfirmDialog
        subject={removing?.author ?? null}
        kind="removeComment"
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (removing !== null) await removeComment(removing.id);
        }}
      />

      <DeleteIssueDialog
        issue={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          setDeleting(null);
          navigate(issueList);
        }}
      />

      {/*
        Outside the branch above, so it is the same dialog whichever state the
        page is in, exactly as the four editors draw theirs.

        An issue being written has no name until it has a title, and the dialog
        puts what it is given in quotation marks - so a form with nothing in the
        title box is described rather than quoted as an empty string.
      */}
      <UnsavedWorkDialog
        subject={guard.asking ? (creating ? title.trim() || t('This issue') : (issue?.title ?? t('This issue'))) : null}
        creating={creating}
        onStay={guard.stay}
        onLeave={guard.leave}
        onSaveAndLeave={guard.saveAndLeave}
      />
    </IssueFrame>
  );
}

interface WrittenProps {
  /** The markdown as it stands in the box this stands in for. */
  text: string;
  /** Where a `#12` in it points, which is the workspace the issue is in. */
  workspaceId: string;
  /** The `@name`s drawn as mentions, the same marks the saved text gets. */
  mentions?: MentionMarks;
  /** Back to the box, for the double click and the Enter that ask for it. */
  onWrite: () => void;
  /** Whether this replaces a comment's few rows rather than a whole description. */
  short?: boolean;
}

/**
 * Markdown as it will read once it is saved.
 *
 * Through the same renderer the saved text goes through rather than a second
 * one of its own, because the only useful preview is one that cannot disagree
 * with the page it is predicting - a `#12` has to become the link it will
 * become, and a fenced block has to be coloured the way it will be coloured.
 * The moment a preview draws it differently, the version somebody trusts is
 * the version that is wrong.
 */
function Written({ text, workspaceId, mentions, onWrite, short = false }: WrittenProps) {
  return (
    <div
      className={short ? `${styles.rendered} ${styles.renderedShort}` : styles.rendered}
      role="button"
      tabIndex={0}
      onDoubleClick={onWrite}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onWrite();
      }}
    >
      {text.trim() === '' ? (
        <p className={styles.nothing}>{t('Nothing written yet.')}</p>
      ) : (
        <Markdown issuesIn={workspaceId} mentions={mentions}>
          {text}
        </Markdown>
      )}
    </div>
  );
}

interface AttachmentsProps {
  files: IssueAttachment[];
  /** Opens a picture in the viewer. */
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
}

/**
 * A row of files, as chips.
 *
 * A picture shows itself and opens in the viewer; anything else downloads. Not
 * a matter of taste - the server hands back everything that is not a picture as
 * an octet-stream marked `attachment`, so there is nothing a viewer could put
 * on the screen.
 *
 * Who attached it and when are on the chip rather than behind a hover, because
 * on an issue they are half the point: "the screenshot from before the fix" is
 * only answerable when the date is showing.
 *
 * The remove button appears on your own only. The server refuses anybody
 * else's, the way it refuses editing somebody else's comment, and a button
 * whose whole purpose is to produce a refusal is worse than no button.
 */
function Attachments({ files, onOpen, onRemove }: AttachmentsProps) {
  return (
    <div className={styles.attachments}>
      {files.map((file) => (
        <span key={file.id} className={styles.attachment}>
          {isShowable(file.contentType) && (
            <button
              type="button"
              className={styles.thumbButton}
              onClick={() => onOpen(file.id)}
              title={`Open ${file.filename}`}
            >
              <img className={styles.thumb} src={issueAttachmentUrl(file.id)} alt="" />
            </button>
          )}
          {isShowable(file.contentType) ? (
            <button
              type="button"
              className={styles.attachmentName}
              onClick={() => onOpen(file.id)}
              title={`Open ${file.filename}`}
            >
              {file.filename}
            </button>
          ) : (
            <a
              className={styles.attachmentName}
              href={issueAttachmentUrl(file.id)}
              download={file.filename}
              title={`Download ${file.filename}`}
            >
              {file.filename}
            </a>
          )}
          <span className={styles.attachmentMeta}>
            {formatSize(file.sizeBytes)} · {file.uploadedBy} · {timeAgo(file.uploadedAt)}
          </span>
          {file.mine && (
            <button
              type="button"
              className={styles.attachmentRemove}
              onClick={() => onRemove(file.id)}
              aria-label={`Remove ${file.filename}`}
              title={t('Remove')}
            >
              ×
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

/**
 * A link as this page draws it, which is one of two things.
 *
 * Either one the server holds, or one typed against an issue that has not been
 * filed yet. The second has nobody recorded as having added it and no reading
 * of GitHub's shape - the server decides both, and has not been asked - so
 * those are the parts allowed to be missing. An `IssueLink` is one of these
 * with nothing missing, which is why it needs no converting.
 */
interface DrawnLink {
  id: string;
  url: string;
  title: string | null;
  github: string | null;
  addedBy: string | null;
  addedAt: string | null;
  mine: boolean;
}

interface LinksProps {
  links: DrawnLink[];
  onRemove: (id: string) => void;
}

/**
 * The addresses hung on an issue, oldest first.
 *
 * Each shown by the first of three things that is there: what somebody called
 * it, what GitHub would call it, and failing both the address itself. The
 * server decides the middle one, so the same link reads the same wherever it
 * appears rather than each page having its own opinion.
 *
 * A new tab, unlike the links inside the interface: this one leaves for
 * somewhere else entirely, and taking the issue with it would lose whatever was
 * half-typed in the comment box.
 */
function Links({ links, onRemove }: LinksProps) {
  return (
    <div className={styles.attachments}>
      {links.map((link) => {
        const name = link.title ?? link.github ?? link.url;
        return (
          <span key={link.id} className={styles.attachment}>
            <a
              className={styles.attachmentName}
              href={link.url}
              target="_blank"
              rel="noreferrer"
              /*
               * The address in full on hover, because the label is often a
               * short name for it and a link nobody can check before clicking
               * is a link nobody should click.
               */
              title={link.url}
            >
              {name}
            </a>
            <span className={styles.attachmentMeta}>
              {link.addedAt === null ? (
                /* Nothing has been added yet, so the line says what will
                   happen instead of pretending a record exists. */
                'Added when the issue is filed'
              ) : (
                <>
                  {/*
                    The GitHub reading beside a name somebody chose, rather than
                    instead of it: both are worth knowing, and they are only
                    repeated when nobody named the link.
                  */}
                  {link.github !== null && link.title !== null && `${link.github} · `}
                  {link.addedBy} · {timeAgo(link.addedAt)}
                </>
              )}
            </span>
            {link.mine && (
              <button
                type="button"
                className={styles.attachmentRemove}
                onClick={() => onRemove(link.id)}
                aria-label={`Remove ${name}`}
                title={t('Remove')}
              >
                ×
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}

interface HistoryProps {
  /** Null while it is being fetched, which is only ever the first moment. */
  history: IssueHistory | null;
  error: string | null;
  /** The workspace's statuses, so a status line reads as its label rather than its key. */
  statuses: IssueStatusDefinition[];
  /** Who the actors are, so an agent's line carries its face rather than initials. */
  faces: IssueFaces;
  /** Takes the reader to a comment in full, on the tab that has the thread. */
  onShowComment: (commentId: string) => void;
}

/**
 * What happened to this issue, oldest first.
 *
 * Oldest first because it is read as a story: it opened, then this, then that.
 * Every line names somebody, including the ones nothing used to record - a
 * label going on, an issue changing hands - and the line where recording began
 * is drawn as plainly as the rest, because an issue older than the record has
 * to say so rather than show a quiet week it never had.
 */
function History({ history, error, statuses, faces, onShowComment }: HistoryProps) {
  if (error !== null) {
    return (
      <p className={styles.error} role="alert">
        {error}
      </p>
    );
  }
  if (history === null) return <Loader />;
  if (history.entries.length === 0) return <p className={styles.nothing}>{t('Nothing recorded here.')}</p>;

  return (
    <section className={styles.history}>
      {/*
        A list that simply stopped would be a list implying the issue was quiet
        before it, which is the one thing a history must never say.
      */}
      {history.earlier > 0 && (
        <p className={styles.historyEarlier}>
          {history.earlier} earlier {history.earlier === 1 ? 'entry is' : 'entries are'} not shown.
        </p>
      )}

      {history.entries.map((event) =>
        event.kind === 'RECORDING' ? (
          /*
            Not a line about somebody doing something, so it is not drawn as
            one. Everything above it is what survived from before there was a
            record: when the issue was opened, and what was said on it.
          */
          <p key={event.id} className={styles.historyRecording}>
            Changes have been recorded from here on. What happened before{' '}
            <time dateTime={event.at} title={new Date(event.at).toLocaleString(undefined, zoned())}>
              {timeAgo(event.at)}
            </time>{' '}
            was not written down.
          </p>
        ) : (
          <article key={event.id} className={styles.historyRow}>
            <IssueFace name={event.actor} faces={faces} />
            <div className={styles.historyBody}>
              <p className={styles.historyText}>
                {said(event, statuses)}{' '}
                <time
                  className={styles.historyWhen}
                  dateTime={event.at}
                  /* The exact moment on hover: "3 days ago" is the right thing
                     to read and the wrong thing to work from. */
                  title={new Date(event.at).toLocaleString(undefined, zoned())}
                >
                  {timeAgo(event.at)}
                </time>
                {event.edited && <span className={styles.edited}>{t('· edited')}</span>}
              </p>
              {event.said !== null && (
                <button
                  type="button"
                  className={styles.historySaid}
                  onClick={() => event.commentId !== null && onShowComment(event.commentId)}
                  title={t('Read it in full')}
                >
                  {event.said}
                </button>
              )}
            </div>
          </article>
        ),
      )}
    </section>
  );
}

/**
 * One entry as a sentence.
 *
 * Written out per kind rather than assembled from the columns, because "took
 * this away from Bob" and "handed it from Bob to Carol" are the same two
 * columns and different sentences - and a history nobody can read at a glance
 * is a history nobody reads.
 */
function said(event: IssueEvent, statuses: IssueStatusDefinition[]) {
  const who = <strong>{event.actor}</strong>;
  switch (event.kind) {
    case 'OPENED':
      return <>{who} opened this issue</>;
    case 'STATUS':
      return (
        <>
          {who} changed the status from {statusName(event.was, statuses)} to {statusName(event.became, statuses)}
        </>
      );
    case 'TYPE':
      /*
       * Three sentences from two columns, like the assignee above: typed,
       * retyped and untyped are different things to have happened, and the
       * word each side holds is what the type was called at the time.
       */
      if (event.was === null) {
        return (
          <>
            {who} filed this as a <span className={styles.historyChip}>{event.became}</span>
          </>
        );
      }
      if (event.became === null) {
        return (
          <>
            {who} took the type <span className={styles.historyChip}>{event.was}</span> off
          </>
        );
      }
      return (
        <>
          {who} changed the type from <span className={styles.historyChip}>{event.was}</span> to{' '}
          <span className={styles.historyChip}>{event.became}</span>
        </>
      );
    case 'PROJECT':
      return (
        <>
          {who} moved this from project <span className={styles.historyChip}>{event.was}</span> to{' '}
          <span className={styles.historyChip}>{event.became}</span>
        </>
      );
    case 'SPRINT':
      return (
        <>
          {who} moved this from <span className={styles.historyChip}>{event.was ?? 'Backlog'}</span> to{' '}
          <span className={styles.historyChip}>{event.became ?? 'Backlog'}</span>
        </>
      );
    case 'LABEL':
      return event.became !== null ? (
        <>
          {who} added the label <span className={styles.historyChip}>{event.became}</span>
        </>
      ) : (
        <>
          {who} removed the label <span className={styles.historyChip}>{event.was}</span>
        </>
      );
    case 'ASSIGNEE':
      if (event.was === null) return <>{who} assigned this to <strong>{event.became}</strong></>;
      if (event.became === null) return <>{who} took this away from <strong>{event.was}</strong></>;
      return (
        <>
          {who} handed this from <strong>{event.was}</strong> to <strong>{event.became}</strong>
        </>
      );
    case 'OBSERVER':
      return event.became !== null ? (
        <>
          {who} added <strong>{event.became}</strong> as an observer
        </>
      ) : (
        <>
          {who} took <strong>{event.was}</strong> off the observers
        </>
      );
    case 'LINK':
      /*
       * Read as what this issue became rather than as what somebody did to a
       * table: "recorded that this is blocked by #4" is the sentence, and it
       * is written on both issues, each in its own words.
       */
      return event.became !== null ? (
        <>
          {who} recorded that this <span className={styles.historyChip}>{readRelation(event.became)}</span>
        </>
      ) : (
        <>
          {who} took off: this <span className={styles.historyChip}>{readRelation(event.was)}</span>
        </>
      );
    case 'COMMENT_REMOVED':
      /*
       * Whose it was, and never a word of it - the entry carries no text to
       * draw, on purpose. A thread that quietly lost a message is the thing
       * this line exists to stop, so it reads as plainly as the rest.
       */
      return event.was === event.actor ? (
        <>
          {who} {t('removed a comment they wrote')}
        </>
      ) : (
        <>
          {who} {t('removed a comment by')} <strong>{event.was}</strong>
        </>
      );
    default:
      return <>{who} commented</>;
  }
}

/**
 * A status in the words the rest of the page uses, or as it arrived.
 *
 * The history holds the key, which never changes; the label is what the
 * workspace calls it today. A key nothing is called any more - a status since
 * removed - reads as the key, which is still true of what happened.
 */
function statusName(status: string | null, statuses: IssueStatusDefinition[]) {
  if (status === null) return 'nothing';
  return <em>{statusLabel(status, statuses)}</em>;
}

/**
 * A name on the issue drawn as who it is: an agent as the face every chat gives
 * it, a person as initials on their own colour - the one a board's card gives
 * them, keyed by username - so the same person is the same colour on the card,
 * in the list and here. They were grey initials here while coloured on the card.
 */
function IssueFace({ name, faces, testId }: { name: string; faces: IssueFaces; testId?: string }) {
  if (faces.agentNamed(name) !== undefined) {
    return <IssueAuthorFace name={name} faces={faces} className={styles.avatar} testId={testId} />;
  }
  const person = faces.personNamed(name);
  return (
    <span
      className={`${styles.avatar} ${styles.personAvatar}`}
      style={{ background: colourOf(person?.hint ?? name) }}
      aria-hidden="true"
      data-testid={testId}
      data-face="person"
    >
      {initialsOf(name)}
    </span>
  );
}

/** What the Issue tab draws among its comments: the changes the history holds, by time. */
const TIMELINE_KINDS: ReadonlySet<string> = new Set(['STATUS', 'TYPE', 'PROJECT', 'SPRINT', 'LABEL', 'ASSIGNEE', 'OBSERVER', 'LINK', 'COMMENT_REMOVED']);

type TimelineEntry = { at: string; event?: IssueEvent; comment: IssueComment };

/**
 * The comments and the changes as one list, oldest first. A comment and a change at the same moment keep the
 * comment first: what was said is what the change answered.
 */
function timelineOf(comments: IssueComment[], history: IssueHistory | null): TimelineEntry[] {
  const said: TimelineEntry[] = comments.map((comment) => ({ at: comment.createdAt, comment }));
  const changed: TimelineEntry[] = (history?.entries ?? [])
    .filter((event) => TIMELINE_KINDS.has(event.kind))
    .map((event) => ({ at: event.at, event, comment: undefined as unknown as IssueComment }));
  return [...said, ...changed].sort((a, b) => {
    const by = Date.parse(a.at) - Date.parse(b.at);
    return by !== 0 ? by : (a.event === undefined ? -1 : 1) - (b.event === undefined ? -1 : 1);
  });
}
