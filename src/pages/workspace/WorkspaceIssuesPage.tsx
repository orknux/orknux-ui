import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import {
  fetchIssueLabels,
  fetchIssueStatuses,
  fetchIssueTypes,
  fetchIssues,
  initialStatus,
  statusLabel,
  statusStyle,
} from '../../api/issues';
import type {
  Issue,
  IssueOrder,
  IssuePage,
  IssueStatus,
  IssueStatusDefinition,
  IssueType,
  IssueTypeFilter,
} from '../../api/issues';
import { fetchIssueProjects } from '../../api/projects';
import type { IssueProject } from '../../api/projects';
import type { SessionUser } from '../../api/session';
import { timeAgo } from '../../api/tools';
import { initialsOf } from '../../api/users';
import { colourOf } from '../../api/workflowLive';
import plusIcon from '../../assets/plus.svg';
import searchIcon from '../../assets/search.svg';
import { AppShell } from '../../components/AppShell';
import { AssigneeFace } from '../../components/AssigneePicker';
import { CompactPagination } from '../../components/CompactPagination';
import { IssueTypeBadge } from '../../components/IssueTypeBadge';
import { Loader } from '../../components/Loader';
import { SortControl } from '../../components/SortControl';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { PAGE_SIZES, usePageSize } from '../../components/pageSize';
import { shellUser } from '../../session/user';
import { IssuesNav, useArrivedWithinIssues } from './IssuesNav';
import navStyles from './IssuesNav.module.css';
import { ProjectSprints } from './ProjectSprints';
import styles from './WorkspaceIssuesPage.module.css';
import { t } from '../../i18n';
import { Select } from '../../components/Select';

export interface WorkspaceIssuesPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/** How long typing has to pause before the list is asked. */
const SEARCH_PAUSE_MS = 300;

/**
 * How old the list has to be before coming back to the window asks again.
 *
 * Half a minute, because the cost of asking is a request nobody sees and the
 * cost of not asking is reading a state that has moved on - but a glance at
 * another window and back is not news, and treating it as news is what made
 * this feel like a page reload.
 */
const STALE_AFTER_MS = 30_000;

/**
 * One tab per status the workspace has, in the workspace's order, and All.
 *
 * Read off the definitions rather than written here since #428: the list is the
 * workspace's, and a filter bar that knew four names would show a tracker with
 * a fifth status no way to see it. The initial status comes first because the
 * order is the workspace's and that is where it puts it - which is also what
 * somebody arriving is looking at.
 */
function filtersOf(definitions: IssueStatusDefinition[]): { label: string; status: IssueStatus | null }[] {
  return [
    ...definitions.map((one) => ({ label: one.label, status: one.key })),
    { label: t('All'), status: null },
  ];
}

/**
 * What the list can be ordered by, in the words somebody would use.
 *
 * Asked of the server rather than sorted here: this page holds ten rows of a
 * hundred, and sorting ten of them orders the page instead of the tracker -
 * which looks like it worked until the row somebody wanted is on page three.
 */
/*
 * Each one names the field it sorts on, which "Newest" did not.
 *
 * "Newest" sorts by number - the order things were filed in - and reads as a
 * date, so a list ordered correctly by number looked wrong against times that
 * were not in that order. Naming the field is the whole fix: somebody who can
 * see they asked for Number is not surprised by getting it.
 */
const ORDERS: { label: string; order: IssueOrder }[] = [
  { label: t('Number'), order: 'NUMBER' },
  { label: t('Title'), order: 'TITLE' },
  { label: t('Last change'), order: 'UPDATED' },
  { label: t('Last comment'), order: 'LAST_COMMENT' },
  { label: t('Type'), order: 'TYPE' },
];

/**
 * What is wrong with this workspace's work, beside the work itself.
 *
 * A tracker small enough to live here rather than in another product: an issue
 * about a workflow belongs next to the workflow, and the alternative - a link
 * to somewhere else - is a link nobody follows while they are in the middle of
 * fixing something.
 *
 * One search over the title, the description and the labels together: somebody
 * typing "slack" means any of the three. Clicking a label filters by it, and
 * only by it - issue #610: it used to be typed into the search, so an issue
 * whose description merely mentioned `0.9.9.12` came back under that label.
 * The two combine, and several labels mean every one of them.
 */
export function WorkspaceIssuesPage({ session, onSignOut }: WorkspaceIssuesPageProps) {
  const { workspaceId = '' } = useParams();
  const arrivedWithin = useArrivedWithinIssues();

  return (
    <AppShell
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
      still={arrivedWithin}
      /*
       * The list scrolls inside the frame rather than growing it.
       *
       * Without this the page simply gets taller: the filters, the search and
       * the paging scroll away with the rows, so a tracker with fifty issues on
       * a page means scrolling back to the top to change anything. Four other
       * pages already ask for this; the tracker is the one that needed it most
       * and did not have it.
       */
      scrollContent
    >
      <div className={navStyles.layout}>
        <IssuesNav workspaceId={workspaceId} current="issues" />
        <IssuesList workspaceId={workspaceId} />
      </div>
    </AppShell>
  );
}

export interface IssuesListProps {
  workspaceId: string;
  /**
   * The project whose issues these are, on its page's Issues tab; absent is All
   * issues - every issue of the workspace, across projects, with a project
   * filter of its own.
   */
  project?: IssueProject;
  /** On a project's page, whether its "New sprint" dialog is open; the button is in that page's header. */
  creatingSprint?: boolean;
  onCreatingSprintDone?: () => void;
  /** Told after a sprint changed something the project itself says. */
  onProjectChanged?: () => void;
}

/**
 * The tracker's list: filters, search, sort, rows and paging. All issues draws
 * it over the whole workspace and a project's Issues tab over that project.
 */
export function IssuesList({ workspaceId, project, creatingSprint = false, onCreatingSprintDone, onProjectChanged }: IssuesListProps) {
  const navigate = useNavigate();
  /** Where the list lives: the way back from an issue opened out of it. */
  const listPath = project === undefined ? `/workspace/${workspaceId}/issues` : `/workspace/${workspaceId}/issues/projects/${project.id}`;
  const [projects, setProjects] = useState<IssueProject[]>([]);

  const [issues, setIssues] = useState<IssuePage | null>(null);
  const [labels, setLabels] = useState<string[]>([]);
  const [types, setTypes] = useState<IssueType[]>([]);
  /** The workspace's statuses, in order: the tabs, and what each dot is called and coloured. */
  const [definitions, setDefinitions] = useState<IssueStatusDefinition[]>([]);

  /*
   * The filters live in the address, not in this component.
   *
   * A tracker is a thing people send each other: "the open p1 ones" is a link
   * if the filters are in the URL and a sentence of instructions if they are
   * not. It also means a refresh, a back button and a restored tab all come
   * back to the list somebody was looking at rather than to Open, newest
   * first - which is what made refreshing feel like losing your place.
   *
   * The search box keeps its own copy while it is being typed in, because a
   * history entry per keystroke would make Back walk letter by letter.
   */
  const [params, setParams] = useSearchParams();
  /*
   * "All" is written down as a word rather than left out.
   *
   * Absent has to mean Open, since that is what somebody arriving expects to
   * see - so absent cannot also mean every state, and asking for all of them
   * has to say so.
   */
  const wanted = params.get('status');
  const opening = initialStatus(definitions);
  /*
   * A project's page opens on everything not closed: its issues are listed under
   * their sprints, and a sprint showing only what nobody has started is not one.
   */
  const unfinished = project !== undefined && wanted === null;
  const status: IssueStatus | null = unfinished || wanted === 'all' ? null : wanted ?? opening;
  /*
   * The type filter, in the address like the rest, and with three states
   * rather than two: absent is every issue, the word `untyped` is the ones
   * nobody has classified, and anything else is a type's id.
   *
   * `untyped` is written out in the address rather than left as an empty
   * `type=`, because a bare `type=` in a URL somebody pastes is indistinguishable
   * from a filter that got lost. The empty string is what the server is sent -
   * that is its own spelling of the same state - and the two are kept apart
   * here, in one place, rather than in every caller.
   */
  const typeParam = params.get('type');
  const typeFilter: IssueTypeFilter = typeParam === null ? null : typeParam === 'untyped' ? '' : typeParam;
  const search = params.get('q') ?? '';
  /** The labels the list is narrowed to, each carried by every row shown. Issue #610. */
  const labelsWanted = params.getAll('label');
  const labelsKey = labelsWanted.length === 0 ? '' : JSON.stringify(labelsWanted);
  /** The project the whole-workspace list is narrowed to, by id; a project's own list is always its project. */
  const projectParam = project === undefined ? params.get('project') : null;
  const projectId = project?.id ?? projectParam;
  const page = Number(params.get('page') ?? '1') || 1;
  const order = (params.get('order') as IssueOrder | null) ?? 'NUMBER';
  const ascending = params.get('dir') === 'asc';
  const [typed, setTyped] = useState(search);
  /**
   * This list as a query string, to hand to the pages opened from it.
   *
   * Built from the address rather than from the eight things read out of it
   * above, so a filter added later is carried without anybody remembering to
   * add it here. Empty when nothing is filtered, which is what makes appending
   * it to a path safe.
   */
  const carried = new URLSearchParams(params);
  // Which tab a project page is on is the page's, not a filter of the list.
  carried.delete('tab');
  const filters = carried.toString() === '' ? '' : `?${carried.toString()}`;

  /**
   * Writes the filters back into the address.
   *
   * Replacing rather than pushing: changing a filter is not somewhere you
   * went, and a Back button that walks through every filter you tried is a
   * Back button nobody can use to leave the page.
   */
  function filterBy(changes: Record<string, string | null>, andPage = true) {
    /*
     * Built from whatever the address holds at the moment it is written, not
     * from what it held when this render started. Two filters changed in quick
     * succession - a state and then a sort - would otherwise each build on the
     * same stale copy, and the first change would vanish when the second
     * landed.
     *
     * Read off `window.location` rather than the updater's argument: React
     * Router hands that the params of the render the function was created in,
     * so the search box's timer - set up by a render that came before a label
     * chip's change had been drawn - put the label straight back. Issue #610.
     */
    setParams(
      () => {
        const next = new URLSearchParams(window.location.search);
        for (const [key, value] of Object.entries(changes)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        if (andPage) next.delete('page');
        return next;
      },
      { replace: true },
    );
  }
  /**
   * Puts a label on the filter or takes it off, leaving the others and the
   * search as they are. Read from the address at the moment it is written,
   * for the reason [filterBy] is.
   */
  function toggleLabel(label: string) {
    setParams(
      () => {
        const next = new URLSearchParams(window.location.search);
        const kept = next.getAll('label');
        next.delete('label');
        const after = kept.includes(label) ? kept.filter((one) => one !== label) : [...kept, label];
        for (const one of after) next.append('label', one);
        next.delete('page');
        return next;
      },
      { replace: true },
    );
  }

  /*
   * How many rows at a time, remembered for whoever is reading. Ten fits a
   * laptop without scrolling; a tracker being read rather than worked through
   * wants fifty. The remembering is the shared hook's - see pageSize.ts.
   */
  const [pageSize, setPageSize] = usePageSize('issues');
  const [loading, setLoading] = useState(true);
  /*
   * Bumped to ask again.
   *
   * The list only fetched when a filter changed, so an issue closed
   * anywhere else - another tab, the API, an assistant - left this page
   * showing a state that was hours old and looked like nothing had
   * happened. Coming back to the window is exactly when somebody expects
   * to see what changed while they were away.
   */
  const [asked, setAsked] = useState(0);
  const [error, setError] = useState<string | null>(null);

  /*
   * Whether the next fetch is somebody asking or the page catching up.
   *
   * Catching up must not look like loading: blanking the list and showing
   * "Loading…" every time the window is touched turns a quiet refresh into a
   * flash of nothing, and the list somebody was reading jumps. Held on a ref
   * rather than in state so that setting it cannot itself cause a render.
   */
  const quietly = useRef(false);

  /** When the list last came back, so a glance away does not refetch. */
  const loadedAt = useRef(0);

  /*
   * The typed search reaches the address once typing pauses.
   *
   * Kept apart from the fetch below on purpose: this decides what the list is,
   * and the fetch reacts to that - so the address and the list can never
   * disagree about what is being shown.
   */
  useEffect(() => {
    if (typed === search) return;
    const timer = window.setTimeout(() => filterBy({ q: typed.trim() === '' ? null : typed }), SEARCH_PAUSE_MS);
    return () => window.clearTimeout(timer);
    // filterBy reads the current params, and re-running on those would fight
    // the typing it is debouncing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed, search]);

  useEffect(() => {
    // A project's issues are read by its sprints, each its own.
    if (workspaceId === '' || project !== undefined) return;
    let current = true;
    if (quietly.current) {
      quietly.current = false;
    } else {
      setLoading(true);
    }
    const timer = window.setTimeout(() => {
      fetchIssues(workspaceId, {
        status: status ?? undefined,
        typeId: typeFilter,
        search: search.trim() || undefined,
        labels: labelsKey === '' ? undefined : (JSON.parse(labelsKey) as string[]),
        projectIds: projectId === null ? undefined : [projectId],
        page: page - 1,
        size: pageSize,
        order,
        ascending,
      })
        .then((found) => {
          if (!current) return;
          setIssues(found);
          setError(null);
          setLoading(false);
          loadedAt.current = Date.now();
        })
        .catch((cause: unknown) => {
          if (!current) return;
          setError(cause instanceof Error ? cause.message : t('Could not load the issues.'));
          setLoading(false);
        });
    }, SEARCH_PAUSE_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [workspaceId, status, typeFilter, search, labelsKey, project, projectId, page, pageSize, order, ascending, asked]);

  /*
   * Coming back to the window catches the list up, quietly and not always.
   *
   * Two events say the same thing - a tab shown and a window focused - and
   * both fire for a glance at another window and back. Asking every time made
   * switching tabs feel like reloading the page, which is what it looked like:
   * the list blanked. So it is only worth asking if the answer could have aged,
   * and the asking never shows.
   */
  useEffect(() => {
    function again() {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - loadedAt.current < STALE_AFTER_MS) return;
      quietly.current = true;
      loadedAt.current = Date.now();
      setAsked((count) => count + 1);
    }
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, []);

  useEffect(() => {
    if (workspaceId === '') return;
    fetchIssueLabels(workspaceId)
      .then(setLabels)
      .catch(() => setLabels([]));
  }, [workspaceId, issues]);

  // The projects, for the filter and for the key drawn beside each number.
  useEffect(() => {
    if (workspaceId === '' || project !== undefined) return;
    fetchIssueProjects(workspaceId)
      .then(setProjects)
      .catch(() => setProjects([]));
  }, [workspaceId, project]);

  /*
   * The types are the workspace's, not the tracker's, so this is read once and
   * not again with every list: a label appears the moment somebody types it on
   * an issue, and a type only when somebody adds one in the settings.
   */
  useEffect(() => {
    if (workspaceId === '') return;
    fetchIssueTypes(workspaceId)
      .then(setTypes)
      .catch(() => setTypes([]));
  }, [workspaceId]);

  /*
   * And the statuses, for the same reason and at the same moment: they change
   * when an administrator changes them in the settings, not with the list.
   * A failed read leaves the four seeded keys to draw by, so the page still
   * says Open and Closed rather than nothing.
   */
  useEffect(() => {
    if (workspaceId === '') return;
    fetchIssueStatuses(workspaceId)
      .then(setDefinitions)
      .catch(() => setDefinitions([]));
  }, [workspaceId]);

  const rowProps = { workspaceId, definitions, order, filters, listPath, inProject: project !== undefined };

  return (
      <section className={styles.card}>
        {project === undefined && (
          <header className={styles.header}>
            <div className={styles.titleGroup}>
              <h1 className={styles.title}>{t('All issues')}</h1>
              <p className={styles.subtitle}>
                {t('What is wrong with this workspace\'s work, and who is looking at it.')}
              </p>
            </div>
            <button
              type="button"
              className={styles.create}
              onClick={() => navigate(`/workspace/${workspaceId}/issues/new`)}
              data-testid="issue-new"
            >
              <img src={plusIcon} alt="" width={14} height={14} />
              {t('New Issue')}
            </button>
          </header>
        )}

        <div className={styles.filters}>
          <div className={styles.tabs} role="group" aria-label={t('Filter by status')}>
            {project !== undefined && (
              <button type="button" className={unfinished ? styles.tabActive : styles.tab} onClick={() => filterBy({ status: null })}>
                {t('Not closed')}
              </button>
            )}
            {filtersOf(definitions).map((filter) => (
              <button
                key={filter.status ?? 'all'}
                type="button"
                className={!unfinished && status === filter.status ? styles.tabActive : styles.tab}
                onClick={() => filterBy({ status: filter.status ?? 'all' })}
              >
                {filter.label}
              </button>
            ))}
          </div>

          {/*
            A select rather than a row of chips like the labels below. A type
            list is short, closed and exhaustive - which is what a select is
            for - and "Untyped" has to be one of the choices rather than the
            absence of one, since it is the question this filter gets asked
            most on a tracker that predates types.
          */}
          {types.length > 0 && (
            <Select
              className={styles.typeFilter}
              aria-label={t('Filter by type')}
              value={typeParam ?? ''}
              onChange={(picked) => filterBy({ type: picked === '' ? null : picked })}
            >
              <option value="">{t('Any type')}</option>
              {types.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.name}
                </option>
              ))}
              <option value="untyped">{t('Untyped')}</option>
            </Select>
          )}

          {project === undefined && projects.length > 1 && (
            <Select
              className={styles.typeFilter}
              aria-label={t('Filter by project')}
              value={projectParam ?? ''}
              onChange={(picked) => filterBy({ project: picked === '' ? null : picked })}
              data-testid="issue-project-filter"
            >
              <option value="">{t('Any project')}</option>
              {projects.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.key} · {one.name}
                </option>
              ))}
            </Select>
          )}

          <div className={styles.searchRow}>
            <img src={searchIcon} alt="" width={14} height={14} />
            <input
              className={styles.search}
              type="search"
              value={typed}
              placeholder={t('Search titles, descriptions and labels…')}
              aria-label={t('Search issues')}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>

          {/*
            The orders and the direction are this list's; the control that
            draws them is shared with the workflow list. Descending unless the
            address says otherwise - `dir` absent means newest first here, and
            the opposite on a list of names, which is why the default is read
            above rather than left to the control.
          */}
          <SortControl
            id="issue-order"
            options={ORDERS}
            order={order}
            onOrderChange={(wanted) => filterBy({ order: wanted })}
            ascending={ascending}
            onDirectionChange={(wanted) => filterBy({ dir: wanted ? 'asc' : 'desc' })}
          />
        </div>

        {labels.length > 0 && (
          <div className={styles.labelRow}>
            {labels.map((label) => (
              /* A label is a filter on the labels, never a search of the text. Issue #610. */
              <button
                key={label}
                type="button"
                aria-pressed={labelsWanted.includes(label)}
                className={labelsWanted.includes(label) ? styles.labelChipActive : styles.labelChip}
                onClick={() => toggleLabel(label)}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {error !== null && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {project !== undefined && (
          <ProjectSprints
            workspaceId={workspaceId}
            project={project}
            query={{
              status: status ?? undefined,
              unfinished: unfinished || undefined,
              typeId: typeFilter,
              search: search.trim() || undefined,
              labels: labelsWanted.length === 0 ? undefined : labelsWanted,
              order,
              ascending,
            }}
            asked={asked}
            row={(issue) => <IssueRow {...rowProps} issue={issue} />}
            creating={creatingSprint}
            onCreatingDone={() => onCreatingSprintDone?.()}
            onChanged={onProjectChanged}
          />
        )}

        {project === undefined && <div className={styles.list}>
          {loading && (
            <p className={styles.notice}>
              <Loader />
            </p>
          )}
          {!loading && issues?.content.length === 0 && (
            <p className={styles.notice}>
              {search.trim() === '' && labelsKey === '' && status === opening
                ? t('Nothing open. That is either good news or an empty tracker.')
                : t('Nothing matches that.')}
            </p>
          )}

          {!loading &&
            issues?.content.map((issue) => (
              <IssueRow key={issue.id} {...rowProps} issue={issue} />
            ))}
        </div>}

        {/*
          Shown whenever there is anything at all, not only when there is a
          second page. The line says how many there are, which is worth reading
          on its own - and it now carries the size control, which would
          otherwise disappear exactly when somebody had just chosen a size big
          enough to fit everything, leaving no way to choose a smaller one.
        */}
        {project === undefined && issues !== null && issues.totalElements > 0 && (
          <CompactPagination
            page={page}
            pageSize={pageSize}
            totalItems={issues.totalElements}
            unit="issues"
            onPageChange={(wanted) => filterBy({ page: String(wanted) }, false)}
            pageSizes={PAGE_SIZES}
            onPageSizeChange={(chosen) => {
              setPageSize(chosen);
              // The page somebody is on means something different at a
              // different size, and the first page is the one that always
              // exists.
              filterBy({});
            }}
          />
        )}
      </section>
  );
}

interface IssueRowProps {
  issue: Issue;
  workspaceId: string;
  definitions: IssueStatusDefinition[];
  order: IssueOrder;
  /** The list's filters as a query string, and where the list lives: the way back from the issue. */
  filters: string;
  listPath: string;
  /** Under its sprint already, on its project's page; elsewhere the row says which sprint it is in. */
  inProject: boolean;
}

/** One issue in a list, the whole row a link to it. */
function IssueRow({ issue, workspaceId, definitions, order, filters, listPath, inProject }: IssueRowProps) {
  return (
    <Link
      className={styles.row}
      to={`/workspace/${workspaceId}/issues/${issue.number}`}
      /*
       * The filters go with the click, so the arrow back comes back
       * to this list rather than to Open, newest first.
       *
       * On the history entry rather than in the address of the issue
       * itself: an issue's URL is the thing people paste to each
       * other, and hanging somebody else's filters off it would make
       * two links to the same issue look like two different pages.
       * Carried on the state react-router keeps in history, which is
       * why a reload of the issue still knows the way back. Issue
       * #317.
       */
      state={{ from: filters, list: listPath }}
    >
      <span className={styles.rowMain}>
        <span className={styles.rowTitle}>
          <span
            className={styles.dot}
            style={statusStyle(issue.status, definitions)}
            aria-hidden="true"
            title={statusLabel(issue.status, definitions)}
          />
          <span className={styles.issueTitle}>{issue.title}</span>
        </span>
        <span className={styles.rowMeta}>
          {/*
            Said in words as well as in the dot. A colour is a legend
            somebody has to have learnt, and the one thing a row is
            most often scanned for should not depend on remembering
            what amber meant.
          */}
          <span className={styles.state} style={statusStyle(issue.status, definitions)}>
            {statusLabel(issue.status, definitions)}
          </span>
          {/*
            The time it says it is showing.

            This read `opened by alice - 18 minutes ago` beside the
            time the issue last *changed*, which on a list of closed
            ones is when each was closed. Sorted by number, the times
            down the page then ran in no order at all, and the list
            looked like sorting had failed - which is exactly what it
            was reported as.
          */}
          {issue.project !== null && <><span className={styles.projectKey} data-issue-project-key>{issue.project.key}</span>{' '}</>}
          #{issue.number} opened by {issue.reporter} · {timeAgo(issue.createdAt)}
          {/*
            And when the sort is by last change, the thing sorted on
            is shown as well. A list ordered by something invisible is
            a list nobody can check.
          */}
          {order === 'UPDATED' && <> · changed {timeAgo(issue.lastModifiedAt)}</>}
          {!inProject && issue.sprint !== null && <> · {issue.sprint.name}</>}
          {order === 'LAST_COMMENT' && (
            <>
              {' · '}
              {issue.lastCommentAt === null
                ? 'nothing said yet'
                : `last comment ${timeAgo(issue.lastCommentAt)}`}
            </>
          )}
        </span>
      </span>

      <span className={styles.rowLabels}>
        {/*
          The type first and drawn differently, because it is not one
          of the labels beside it: an issue has one, and it says what
          the thing is rather than something about it.
        */}
        {issue.type !== null && <IssueTypeBadge name={issue.type.name} />}
        {issue.labels.map((label) => (
          <span key={label} className={styles.labelTag}>
            {label}
          </span>
        ))}
      </span>

      <span className={styles.rowAssignee}>
        {issue.assignee === null ? (
          <span className={styles.nobody}>—</span>
        ) : (
          issue.assignee.kind === 'USER' ? (
            /* On the colour a board's card gives the same person, keyed by username, so they are recognised across the two. */
            <span
              className={`${styles.avatar} ${styles.personAvatar}`}
              style={{ background: colourOf(issue.assignee.hint) }}
              title={`${issue.assignee.name} · ${issue.assignee.hint}`}
              data-face="person"
            >
              {initialsOf(issue.assignee.name)}
            </span>
          ) : (
            <AssigneeFace who={issue.assignee} className={styles.avatar} />
          )
        )}
      </span>
    </Link>
  );
}

export type { Issue };
