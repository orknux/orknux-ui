import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import type { PageOf } from '../../api/client';
import type { SessionUser } from '../../api/session';
import { agentTypeLabel, fetchWorkspaceAgents, setAgentEnabled } from '../../api/agents';
import type { Agent, AgentOrder } from '../../api/agents';
import { fetchAgentTasksInFlight } from '../../api/tasks';
import settingsIcon from '../../assets/settings-14.svg';
import toggleOffIcon from '../../assets/toggle-off.svg';
import toggleOnIcon from '../../assets/toggle-on.svg';
import { AppShell } from '../../components/AppShell';
import { ColumnHeader } from '../../components/ColumnHeader';
import { CompactPagination } from '../../components/CompactPagination';
import {
  DuplicateComponentButton, ExportComponentButton,
  ImportComponentsButton,
  SaveAsTemplateButton,
  UseTemplateButton,
  transferStyles,
} from '../../components/ComponentTransfer';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { CreateAgentDialog } from '../../components/CreateAgentDialog';
import { Loader } from '../../components/Loader';
import { SearchBox, SearchRow } from '../../components/SearchBox';
import { useSearch } from '../../components/useSearch';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { PAGE_SIZES, usePageSize } from '../../components/pageSize';
import { usePageWithin } from '../../components/pageWithin';
import { useTableSort } from '../../components/tableSort';
import { shellUser } from '../../session/user';
import styles from './AgentsPage.module.css';
import { t, tf } from '../../i18n';

export interface AgentsPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

export function AgentsPage({ session, onSignOut }: AgentsPageProps) {
  const { workspaceId = '' } = useParams();

  const [agents, setAgents] = useState<PageOf<Agent> | null>(null);
  const [page, setPage] = usePageWithin(workspaceId);
  const [pageSize, setPageSize] = usePageSize('agents');
  const [typed, setTyped, asked] = useSearch();
  const [order, ascending, sortBy] = useTableSort<AgentOrder>('agents', 'NAME');

  // A new search is a new list, so it starts at its first page rather
  // than at page four of the previous one.
  useEffect(() => setPage(1), [asked]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    if (workspaceId === '') return;
    setLoading(true);
    setError(null);
    fetchWorkspaceAgents(workspaceId, page - 1, pageSize, asked, order, ascending)
      .then((result) => {
        setAgents(result);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        setAgents(null);
        setError(cause instanceof Error ? cause.message : t('Could not load agents.'));
        setLoading(false);
      });
  }, [workspaceId, page, pageSize, asked, order, ascending]);

  useEffect(load, [load]);

  /** The agent about to be switched off, and the tasks that would pause with it. Issue #40. */
  const [switchingOff, setSwitchingOff] = useState<{ agent: Agent; tasks: Array<{ id: string; title: string }> } | null>(null);

  /**
   * Switching an agent off with tasks in flight asks first, naming them.
   *
   * They pause rather than fail, and carry on when it is switched on again -
   * but somebody flipping a switch in a list should learn that two pieces of
   * work stop with it before they do, not from the Tasks page afterwards. An
   * agent with nothing going, and switching on, are still one click. A server
   * that cannot say what the agent is doing is not a reason to refuse the
   * switch: it is flipped as it always was.
   */
  async function toggle(agent: Agent) {
    if (agent.enabled) {
      const going = await fetchAgentTasksInFlight(agent.id).catch(() => []);
      if (going.length > 0) {
        setSwitchingOff({ agent, tasks: going });
        return;
      }
    }
    await setAgentEnabled(agent.id, !agent.enabled);
    load();
  }

  return (
    <AppShell
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
    >
      <header className={styles.header}>
        <div className={styles.titleGroup}>
          <h1 className={styles.title}>{t('Agents')}</h1>
          <p className={styles.subtitle}>
            {t('Configure and manage AI agents for your workspace')}
          </p>
        </div>
        <div className={transferStyles.headerActions}>
          <ImportComponentsButton workspaceId={workspaceId} onImported={load} />
          <UseTemplateButton workspaceId={workspaceId} kind="AGENT" onImported={load} />
          <button type="button" className={styles.createAgent} onClick={() => setCreating(true)}>{t('+ Create Agent')}</button>
        </div>
      </header>

      <SearchRow>
        <SearchBox
          value={typed}
          onChange={setTyped}
          placeholder={t('Search agents...')}
        />
      </SearchRow>

      <section className={styles.card}>
        <div className={styles.tableHeader}>
          {/* Pressable where there is something stored to order by. Issue #358. */}
          <ColumnHeader
            label={t('Agent')}
            order="NAME"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colGrow}
          />
          <ColumnHeader
            label={t('Description')}
            order="DESCRIPTION"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colGrow}
          />
          <ColumnHeader
            label={t('Status')}
            order="STATUS"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colStatus}
          />
          <span className={styles.colActions}>{t('Actions')}</span>
        </div>

        {loading && <p className={styles.notice}><Loader /></p>}
        {error !== null && <p className={`${styles.notice} ${styles.noticeError}`}>{error}</p>}
        {!loading && error === null && agents?.content.length === 0 && (
          <p className={styles.notice}>{t('No agents yet.')}</p>
        )}

        {agents?.content.map((agent) => (
          <div key={agent.id} className={styles.row}>
            <span className={`${styles.colGrow} ${styles.agentCell}`}>
              <Link className={styles.agentName} to={`/workspace/${workspaceId}/agents/${agent.id}/settings`}>
                {agent.name}
              </Link>
              <span className={styles.agentType}>{agentTypeLabel(agent.type)}</span>
            </span>
            <span className={`${styles.colGrow} ${styles.description}`}>{agent.description ?? '—'}</span>
            <span className={styles.colStatus}>
              <button
                type="button"
                className={styles.toggle}
                onClick={() => void toggle(agent)}
                role="switch"
                aria-checked={agent.enabled}
                aria-label={`${agent.enabled ? 'Disable' : 'Enable'} ${agent.name}`}
                title={agent.enabled ? 'Disable' : 'Enable'}
              >
                <img src={agent.enabled ? toggleOnIcon : toggleOffIcon} alt="" width={36} height={20} data-keeps-colour />
              </button>
            </span>
            <span className={styles.colActions}>
              <DuplicateComponentButton workspaceId={workspaceId} kind="AGENT" id={agent.id} name={agent.name} className={styles.settings} onDone={() => load()} />
              <ExportComponentButton
                workspaceId={workspaceId}
                kind="AGENT"
                id={agent.id}
                name={agent.name}
                className={styles.settings}
              />
              <SaveAsTemplateButton
                workspaceId={workspaceId}
                kind="AGENT"
                id={agent.id}
                name={agent.name}
                className={styles.settings}
                canPublish={session.admin}
              />
              <Link
                className={styles.settings}
                to={`/workspace/${workspaceId}/agents/${agent.id}/settings`}
                aria-label={`Settings for ${agent.name}`}
                title={`Settings for ${agent.name}`}
              >
                <img src={settingsIcon} alt="" width={14} height={14} />
              </Link>
            </span>
          </div>
        ))}

        <CompactPagination
          page={page}
          pageSize={pageSize}
          totalItems={agents?.totalElements ?? 0}
          unit="agents"
          onPageChange={setPage}
          pageSizes={PAGE_SIZES}
          onPageSizeChange={(chosen) => {
            setPageSize(chosen);
            // Which page somebody is on means something else at another size.
            setPage(1);
          }}
        />
      </section>

      <ConfirmDialog
        subject={switchingOff?.agent.name ?? null}
        kind="switchOffAgent"
        detail={
          switchingOff === null ? undefined : (
            <p data-testid="agent-off-tasks">
              {switchingOff.tasks.length === 1
                ? tf('1 task is running on this agent: {tasks} - it will pause', {
                    tasks: switchingOff.tasks.map((one) => `#${one.id}`).join(', '),
                  })
                : tf('{count} tasks are running on this agent: {tasks} - they will pause', {
                    count: switchingOff.tasks.length,
                    tasks: switchingOff.tasks.map((one) => `#${one.id}`).join(', '),
                  })}
            </p>
          )
        }
        onClose={() => setSwitchingOff(null)}
        onConfirm={async () => {
          if (switchingOff === null) return;
          await setAgentEnabled(switchingOff.agent.id, false);
          setSwitchingOff(null);
          load();
        }}
      />

      <CreateAgentDialog
        open={creating}
        workspaceId={workspaceId}
        onClose={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          setPage(1);
          load();
        }}
      />
    </AppShell>
  );
}
