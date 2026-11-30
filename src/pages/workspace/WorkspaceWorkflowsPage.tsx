import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import type { PageOf } from '../../api/client';
import type { SessionUser } from '../../api/session';
import { startExecution } from '../../api/executions';
import { timeAgo } from '../../api/functions';
import { fetchWorkspaces } from '../../api/workspaces';
import type { Workspace } from '../../api/workspaces';
import { duplicateWorkflow, fetchWorkspaceWorkflows, setWorkflowEnabled } from '../../api/workflows';
import type { WorkflowOrder, WorkspaceWorkflow } from '../../api/workflows';
import { ColumnHeader } from '../../components/ColumnHeader';
import copyIcon from '../../assets/copy.svg';
import settingsIcon from '../../assets/settings-14.svg';
import toggleOffIcon from '../../assets/toggle-off.svg';
import toggleOnIcon from '../../assets/toggle-on.svg';
import { AppShell } from '../../components/AppShell';
import { AutoRefresh } from '../../components/AutoRefresh';
import { CompactPagination } from '../../components/CompactPagination';
import {
  ExportComponentButton,
  ImportComponentsButton,
  SaveAsTemplateButton,
  UseTemplateButton,
} from '../../components/ComponentTransfer';
import { CreateWorkflowDialog } from '../../components/CreateWorkflowDialog';
import { Loader } from '../../components/Loader';
import { SearchBox, SearchRow } from '../../components/SearchBox';
import { useSearch } from '../../components/useSearch';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PAGE_SIZES, usePageSize } from '../../components/pageSize';
import { usePageWithin } from '../../components/pageWithin';
import { shellUser } from '../../session/user';
import styles from './WorkspaceWorkflowsPage.module.css';
import { t } from '../../i18n';

/** "in 42 seconds", for a run the clock has not started yet. */
function inWords(iso: string): string {
  const seconds = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
  if (seconds < 60) return `in ${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `in ${hours} h`;
  return `in ${Math.round(hours / 24)} d`;
}

/** Green when the last run finished, red when it did not, amber while it runs. */
function runStatusClass(status: 'RUNNING' | 'COMPLETED' | 'FAILED'): string {
  switch (status) {
    case 'COMPLETED':
      return `${styles.runDot} ${styles.runCompleted}`;
    case 'FAILED':
      return `${styles.runDot} ${styles.runFailed}`;
    default:
      return `${styles.runDot} ${styles.runRunning}`;
  }
}

export interface WorkspaceWorkflowsPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/*
 * Ordered by a press of a column heading - Workflow, Description, Last Run,
 * Next Run, Modified. Next Run is stored nowhere - it is the soonest of the
 * cron expressions the workflow's triggers carry - so the server works it out
 * for the whole list and orders that, rather than the database ordering it.
 * Asked of the server, because the page holds ten rows of however many there
 * are, and sorting ten of them orders the page rather than the list.
 */

const WORKSPACE_LIST_SIZE = 100;

export function WorkspaceWorkflowsPage({ session, onSignOut }: WorkspaceWorkflowsPageProps) {
  const { workspaceId = '' } = useParams();

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workflows, setWorkflows] = useState<PageOf<WorkspaceWorkflow> | null>(null);
  const [page, setPage] = usePageWithin(workspaceId);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [disabling, setDisabling] = useState<WorkspaceWorkflow | null>(null);
  const navigate = useNavigate();
  const [running, setRunning] = useState<string | null>(null);
  const [copying, setCopying] = useState<string | null>(null);

  /*
   * The order lives in the address, like the issue list's.
   *
   * "the ones nobody has run" is a link if it is in the URL and a sentence of
   * instructions if it is not, and a refresh or a restored tab comes back to
   * the list somebody was reading rather than to the top of the alphabet.
   *
   * Ascending unless the address says otherwise, which is the opposite of the
   * issue list's default and right for the same reason: a column of names is
   * read A to Z, and a column of issue numbers is read newest first. The arrow
   * says which it is, so neither needs explaining.
   */
  const [params, setParams] = useSearchParams();
  const order = (params.get('order') as WorkflowOrder | null) ?? 'NAME';
  const ascending = params.get('dir') !== 'desc';
  /*
   * Whether the hidden workflows are listed too - the research modes' three,
   * and any somebody hid. In the address beside the order, so a link to "the
   * hidden ones" is a link. Issue #659.
   */
  const [showHidden, setShowHidden] = useState(() => params.get('hidden') === 'show');

  /*
   * Held here as well as in the address: the router writes the address in a
   * transition, and a controlled box whose value waits for it is put back
   * unticked by React in the meantime - which reads as a click that did not
   * take.
   */
  function showHiddenAs(shown: boolean) {
    setShowHidden(shown);
    sortBy({ hidden: shown ? 'show' : null });
  }

  /**
   * A press of a heading: the same column again turns it round, another starts
   * it the way it is read - names A to Z, the last run newest first.
   */
  function sortByColumn(column: WorkflowOrder) {
    if (column === order) sortBy({ dir: ascending ? 'desc' : 'asc' });
    else sortBy({ order: column, dir: column === 'LAST_RUN' || column === 'UPDATED' ? 'desc' : 'asc' });
  }

  /** Writes the order back into the address, replacing rather than pushing. */
  function sortBy(changes: Record<string, string | null>) {
    setParams(
      (held) => {
        const next = new URLSearchParams(held);
        for (const [key, value] of Object.entries(changes)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  }

  /**
   * How many rows at a time, remembered for whoever is reading.
   *
   * Not in the address: it is a fact about the screen somebody is at, so a link
   * they send should not force their choice on the person who opens it. The
   * remembering - which sizes are on offer, and under what key - is the shared
   * hook's; see pageSize.ts, which every paginated list now goes through.
   */
  const [pageSize, setPageSize] = usePageSize('workflows');
  const [typed, setTyped, asked] = useSearch();

  // A new search is a new list, so it starts at its first page.
  useEffect(() => setPage(1), [asked]);

  /*
   * Which list the page number belongs to.
   *
   * The switcher in the corner changes the workspace without leaving this
   * screen: the route is the same one, so this component is never built again
   * and everything it remembers survives the move - including which page
   * somebody was on. Page two of a workspace with six workflows is past the end
   * of one with three, and a page past the end comes back with no rows at all
   * and the real total beside them. That is the screen that contradicted
   * itself: an empty table under a footer counting three, and nothing put it
   * right, because every auto-refresh asked for the same page that is not
   * there. Reset while rendering rather than in an effect, so the fetch below is
   * made with the page it is going to end up on instead of asking twice.
   *
   * The order and the size are in here for the same reason rather than a
   * different one. Page two of a list means a different ten rows once the order
   * changes and may not exist at all once the size grows, so both have to put
   * the reader back at the start - and both have to do it before the fetch, or
   * the screen asks twice and shows the wrong answer in between.
   */
  const listShape = `${workspaceId}|${order}|${ascending}|${pageSize}|${showHidden}`;
  const [pagedFor, setPagedFor] = useState(listShape);
  if (pagedFor !== listShape) {
    setPagedFor(listShape);
    setPage(1);
  }

  /*
   * Which fetch is the newest, so an older answer cannot land on top of it.
   *
   * Two are often in the air at once here: auto-refresh ticks every few seconds
   * whatever else is happening, and an import asks for the list again the
   * moment it lands. Whichever the network returns first, the list has to end
   * up showing the newest answer - otherwise a slow reply from before the
   * import wins and puts the imported workflow back out of sight. A ref rather
   * than state because nothing draws it.
   */
  const newest = useRef(0);

  useEffect(() => {
    fetchWorkspaces(0, WORKSPACE_LIST_SIZE)
      .then((result) => setWorkspaces(result.content))
      .catch(() => setWorkspaces([]));
  }, []);

  const load = useCallback(() => {
    if (workspaceId === '') return;
    const mine = ++newest.current;
    setLoading(true);
    setError(null);
    fetchWorkspaceWorkflows(workspaceId, page - 1, pageSize, order, ascending, asked, showHidden)
      .then((result) => {
        if (mine !== newest.current) return;
        /*
         * The page asked for is past the end - somebody else removed enough
         * rows, or this workspace simply has fewer. Answered with no rows and a
         * total that says otherwise, which is a table and a footer disagreeing
         * if it is drawn. Ask again for the last page there is instead; loading
         * stays on until that answer arrives, so nothing empty is ever shown.
         */
        if (result.content.length === 0 && result.totalPages > 0 && page > result.totalPages) {
          setPage(result.totalPages);
          return;
        }
        setWorkflows(result);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (mine !== newest.current) return;
        setWorkflows(null);
        setError(cause instanceof Error ? cause.message : t('Could not load workflows.'));
        setLoading(false);
      });
  }, [workspaceId, page, pageSize, order, ascending, asked, showHidden]);

  useEffect(load, [load]);

  /** Runs it now. Nothing else in the UI starts a run; a trigger does the rest. */
  async function run(workflow: WorkspaceWorkflow) {
    setRunning(workflow.workflowId);
    setError(null);
    try {
      await startExecution(workspaceId, workflow.workflowId);
      load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not start the run.'));
    } finally {
      setRunning(null);
    }
  }

  /**
   * Copies a workflow and opens the copy in the editor.
   *
   * Straight to the canvas, the way duplicating a function goes straight to the
   * editor: a duplicate exists to be changed, and staying here would show a
   * second row with a similar name and leave the change still to start.
   *
   * The copy is a draft whatever the original was, so a workflow with triggers
   * on it is safe to press this on: an event runs the published copy, and this
   * has never been published.
   */
  async function duplicate(workflow: WorkspaceWorkflow) {
    if (copying !== null) return;
    setCopying(workflow.id);
    setError(null);
    try {
      const copy = await duplicateWorkflow(workflow.id);
      navigate(`/workspace/${workspaceId}/workflows/${copy.workflowId}/editor`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not duplicate ${workflow.name}.`);
    } finally {
      setCopying(null);
    }
  }

  async function toggle(workflow: WorkspaceWorkflow) {
    // Turning one off is confirmed; turning it back on is not destructive.
    if (workflow.enabled) {
      setDisabling(workflow);
      return;
    }
    await setWorkflowEnabled(workflow.id, true);
    load();
  }

  const workspaceName = workspaces.find((workspace) => workspace.id === workspaceId)?.name ?? '';

  return (
    <AppShell
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
    >
      <section className={styles.card}>
        <header className={styles.header}>
          {/*
            The title and what the page is, as every other list here has.

            It had the heading alone, so this was the one screen that did not
            say what it lists - and the sentence is also what tells somebody
            the difference between this and Executions, which is the question
            the two names on their own do not answer.
          */}
          <div className={styles.titleGroup}>
            <h1 className={styles.title}>{t('Workflows')}</h1>
            <p className={styles.subtitle}>
              {t('The workflows this workspace runs, and what each one is doing.')}
            </p>
          </div>
          <span className={styles.headerSpacer} />
          {/*
            The order, on the header row with everything else that acts on this
            list.

            It had a row of its own between the heading and the table, which is
            where the issue list keeps it - but the issue list's row also holds
            status tabs and a search box, and this one held nothing else. A
            control alone on a line reads as belonging to the table under it
            rather than to the page, and costs a row of vertical space to say
            so; the owner's report of "two controls floating under the title"
            is that row, seen without noticing its own small grey label.

            First of the controls rather than last, so that + Create Workflow
            stays at the end of the row where the primary action is on every
            other list. The other half of what #145 asked for - how many rows
            at a time - is still in the footer, on the line that says
            "showing 1-10 of 11", because that is the sentence it changes.

            Ascending unless the address says otherwise - read above, not here,
            because the issue list's default is the other way round and the
            control is the same control.
          */}
          {/* A workflow's status changes as runs finish, without this page asking. */}
          <AutoRefresh onRefresh={load} />
          <ImportComponentsButton workspaceId={workspaceId} onImported={load} />
          <UseTemplateButton workspaceId={workspaceId} kind="WORKFLOW" onImported={load} />
          <button type="button" className={styles.createWorkflow} onClick={() => setCreating(true)}>
            <span aria-hidden="true">+</span>
            {t('Create Workflow')}
          </button>
        </header>

        <SearchRow>
          <SearchBox
            value={typed}
            onChange={setTyped}
            placeholder={t('Search workflows...')}
          />
          <label className={styles.showHidden}>
            <input
              type="checkbox"
              checked={showHidden}
              onChange={(event) => showHiddenAs(event.target.checked)}
            />
            {t('Show built-in')}
          </label>
        </SearchRow>

        <div className={styles.table}>
          <div className={styles.tableHeader}>
            {/*
              "Workflow", because that is what the rows are.

              It said "Template name" on a list of workflows - the same wrong
              noun the footer under it carried until 788b694, and wrong for the
              same reason: a template is a published copy of a component, kept
              on the Templates page under Admin and reached from this page's
              own Use template button. The column headed with another screen's
              noun, above rows linking into the workflow editor.
            */}
            {/* Ordered by a press of the heading, as every other list is; the order lives in the address. */}
            <ColumnHeader label={t('Workflow')} order="NAME" current={order} ascending={ascending} onSort={sortByColumn} className={styles.colGrow} />
            <ColumnHeader label={t('Description')} order="DESCRIPTION" current={order} ascending={ascending} onSort={sortByColumn} className={styles.colGrow} />
            <ColumnHeader label={t('Last Run')} order="LAST_RUN" current={order} ascending={ascending} onSort={sortByColumn} className={styles.colLastRun} />
            <ColumnHeader label={t('Next Run')} order="NEXT_RUN" current={order} ascending={ascending} onSort={sortByColumn} className={styles.colLastRun} />
            <ColumnHeader label={t('Modified')} order="UPDATED" current={order} ascending={ascending} onSort={sortByColumn} className={styles.colLastRun} />
            <span className={styles.colActions}>{t('Actions')}</span>
          </div>

          {/*
            Only while there is nothing yet to show. On every auto-refresh tick
            `loading` turns true again, and a loader line drawn above the rows
            each time shoves the whole table down and back - the jump #422 is
            about. The rows stay mounted and keyed by id through a background
            refresh, so gate the loader on the first load alone.
          */}
          {loading && workflows === null && <p className={styles.notice}><Loader /></p>}
          {error !== null && <p className={`${styles.notice} ${styles.noticeError}`}>{error}</p>}
          {!loading && error === null && workflows?.content.length === 0 && (
            <p className={styles.notice}>
              No workflows for {workspaceName === '' ? 'this workspace' : workspaceName} yet.
            </p>
          )}

          {workflows?.content.map((workflow) => (
            <div key={workflow.id} className={styles.row}>
              <span className={`${styles.colGrow} ${styles.nameCell}`}>
                <Link className={styles.name} to={`/workspace/${workspaceId}/workflows/${workflow.workflowId}/editor`}>
                  {workflow.name}
                </Link>
                {workflow.hidden && <span className={styles.hiddenTag}>{t('Built-in')}</span>}
              </span>
              <span className={`${styles.colGrow} ${styles.description}`}>{workflow.description ?? '—'}</span>
              <span className={styles.colLastRun} data-last-run="">
                {workflow.lastRun === null ? (
                  <span className={styles.neverRun}>{t('Never run')}</span>
                ) : (
                  <Link
                    className={styles.lastRun}
                    to={`/workspace/${workspaceId}/executions/${workflow.lastRun.executionId}`}
                  >
                    <span className={runStatusClass(workflow.lastRun.status)} aria-hidden="true" />
                    {timeAgo(workflow.lastRun.startedAt)}
                  </Link>
                )}
              </span>
              <span className={styles.colLastRun} data-next-run="">
                {/*
                  A workflow that is switched off has no next run, whatever its
                  triggers say, so the column says which of the two silences
                  this is rather than calling both of them "not scheduled".
                */}
                {!workflow.enabled ? (
                  <span className={styles.neverRun}>{t('Switched off')}</span>
                ) : workflow.nextRun === null ? (
                  <span className={styles.neverRun}>{t('Not scheduled')}</span>
                ) : (
                  <span className={styles.nextRun} title={workflow.nextRun}>
                    {inWords(workflow.nextRun)}
                  </span>
                )}
              </span>
              {/* When it was last changed: the date in full on hover, how long ago in the cell. */}
              <span className={styles.colLastRun} data-modified="">
                {workflow.updatedAt === null ? (
                  <span className={styles.neverRun}>—</span>
                ) : (
                  <span className={styles.nextRun} title={new Date(workflow.updatedAt).toLocaleString()}>
                    {timeAgo(workflow.updatedAt)}
                  </span>
                )}
              </span>
              <span className={styles.colActions}>
                <button
                  type="button"
                  className={styles.runButton}
                  onClick={() => void run(workflow)}
                  disabled={running === workflow.workflowId}
                  aria-label={`Run ${workflow.name}`}
                  title={`Run ${workflow.name}`}
                >
                  {running === workflow.workflowId ? '…' : 'Run'}
                </button>
                <button
                  type="button"
                  className={styles.toggle}
                  onClick={() => void toggle(workflow)}
                  role="switch"
                  aria-checked={workflow.enabled}
                  aria-label={`${workflow.enabled ? 'Disable' : 'Enable'} ${workflow.name}`}
                  title={workflow.enabled ? 'Disable' : 'Enable'}
                >
                  <img src={workflow.enabled ? toggleOnIcon : toggleOffIcon} alt="" width={36} height={20} data-keeps-colour />
                </button>
                {/*
                  The assignment's id, unlike the three buttons after it: a
                  duplicate lands in this workspace, and which workspace is
                  exactly what the assignment says and the definition does not.
                */}
                <button
                  type="button"
                  className={styles.settings}
                  onClick={() => void duplicate(workflow)}
                  disabled={copying !== null}
                  aria-label={`Duplicate ${workflow.name}`}
                  title={`Duplicate ${workflow.name}`}
                >
                  <img src={copyIcon} alt="" width={14} height={14} />
                </button>
                {/*
                  The definition's id rather than the assignment's: what travels
                  is the workflow itself, and the row this workspace holds it by
                  means nothing anywhere else.
                */}
                <ExportComponentButton
                  workspaceId={workspaceId}
                  kind="WORKFLOW"
                  id={workflow.workflowId}
                  name={workflow.name}
                  className={styles.settings}
                />
                <SaveAsTemplateButton
                  workspaceId={workspaceId}
                  kind="WORKFLOW"
                  id={workflow.workflowId}
                  name={workflow.name}
                  className={styles.settings}
                  canPublish={session.admin}
                />
                <Link
                  className={styles.settings}
                  to={`/workspace/${workspaceId}/workflows/${workflow.id}/settings`}
                  aria-label={`Settings for ${workflow.name}`}
                  title={`Settings for ${workflow.name}`}
                >
                  <img src={settingsIcon} alt="" width={14} height={14} />
                </Link>
              </span>
            </div>
          ))}

          <CompactPagination
            page={page}
            pageSize={pageSize}
            totalItems={workflows?.totalElements ?? 0}
            /*
             * "workflows", because that is what the rows are.
             *
             * This said "templates", which is not a synonym here - a template is
             * a published copy of a component, kept on the Templates page under
             * Admin and reached from this page's own Use Template button. So the
             * footer under a list of workflows named a different thing in the
             * product, and the size control beside it asked "How many templates
             * to show at once" about rows that are not templates.
             */
            unit="workflows"
            onPageChange={setPage}
            pageSizes={PAGE_SIZES}
            onPageSizeChange={(chosen) => {
              setPageSize(chosen);
              // Which page somebody is on means something else at another size;
              // the guard above the fetch puts them back on the first.
            }}
          />
        </div>
      </section>

      <CreateWorkflowDialog
        open={creating}
        workspaceId={workspaceId}
        onClose={() => setCreating(false)}
        onCreated={(made) => {
          setCreating(false);
          /*
           * Straight into the editor, as Duplicate does: a workflow just made
           * is an empty graph, and drawing it is the next thing anybody does -
           * finding the new row in the list and opening it was a detour.
           */
          navigate(`/workspace/${workspaceId}/workflows/${made.workflowId}/editor`);
        }}
      />

      <ConfirmDialog
        subject={disabling?.name ?? null}
        kind="disable"
        onClose={() => setDisabling(null)}
        onConfirm={async () => {
          if (disabling === null) return;
          await setWorkflowEnabled(disabling.id, false);
          setDisabling(null);
          load();
        }}
      />

    </AppShell>
  );
}
