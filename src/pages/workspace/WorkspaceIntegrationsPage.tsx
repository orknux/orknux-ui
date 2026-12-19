import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import {
  authLabel,
  connectionKindLabel,
  fetchMcpServers,
  fetchPluginConnectionTypes,
  fetchPluginConnectionPresets,
  fetchWorkspaceConnections,
  importIntegrations,
  saveConnectionAsTemplate,
  saveMcpServerAsTemplate,
  statusLabel,
} from '../../api/integrations';
import type { ConnectionStatus, IntegrationImport, IntegrationKind, McpServer, PluginConnectionPreset, PluginConnectionType, WorkspaceConnection } from '../../api/integrations';
import { DuplicateButton, SaveAsTemplateButton } from '../../components/ComponentTransfer';
import { duplicateMcpServer, duplicateWorkspaceConnection } from '../../api/transfer';
import { IntegrationTemplatesDialog } from '../../components/IntegrationTemplatesDialog';
import { ConnectionExportDialog } from '../../components/ConnectionExportDialog';
import { RecommendedIntegrations } from '../../components/RecommendedIntegrations';
import type { SessionUser } from '../../api/session';
import settingsIcon from '../../assets/settings-14.svg';
import downloadIcon from '../../assets/download.svg';
import { AppShell } from '../../components/AppShell';
import { unlessControl } from '../../components/rowOpens';
import { ColumnHeader } from '../../components/ColumnHeader';
import { FilterSelect } from '../../components/FilterSelect';
import { ConnectionIcon } from '../../components/ConnectionIcon';
import { Loader } from '../../components/Loader';
import { ordered, useTableSort } from '../../components/tableSort';
import { McpServerDialog } from '../../components/McpServerDialog';
import { PrivateMcpServers } from './PrivateMcpServers';
import { WorkspaceConnectionDialog, type ConnectionPrefill } from '../../components/WorkspaceConnectionDialog';
import { CompactPagination } from '../../components/CompactPagination';
import { SearchBox, SearchRow } from '../../components/SearchBox';
import { useSearch } from '../../components/useSearch';
import { PAGE_SIZES, usePageSize } from '../../components/pageSize';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { shellUser } from '../../session/user';
import styles from './WorkspaceIntegrationsPage.module.css';
import { t, tf } from '../../i18n';
import { fetchSharedConnections, fetchSharesReceived } from '../../api/sharing';

export interface WorkspaceIntegrationsPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/**
 * Green once the last check reached the server, red when it failed, grey until
 * the first one. Kept up to date on a timer, so this says which servers answer
 * now rather than which answered whenever somebody last pressed Check. #329.
 */
function reachableDot(reachable: boolean | null): string {
  if (reachable === true) return styles.dotConnected;
  if (reachable === false) return styles.dotFailed;
  return styles.dotIdle;
}

function reachableLabel(reachable: boolean | null): string {
  if (reachable === true) return t('Reachable');
  if (reachable === false) return t('Unreachable');
  return t('Not checked');
}

/** Green once the service answered, red when a check failed, grey until then. */
function statusDot(status: ConnectionStatus): string {
  switch (status) {
    case 'CONNECTED':
      return styles.dotConnected;
    case 'FAILED':
      return styles.dotFailed;
    default:
      return styles.dotIdle;
  }
}

/**
 * What each of the two tables here can be put in the order of.
 *
 * Two unions, because they are two lists: an MCP server has an address and a
 * connection has a type, and one list of names would offer each the other's.
 */
type ServerColumn = 'NAME' | 'ADDRESS' | 'AUTH' | 'STATUS';
type ConnectionColumn = 'NAME' | 'DESCRIPTION' | 'TYPE' | 'STATUS';

export function WorkspaceIntegrationsPage({ session, onSignOut }: WorkspaceIntegrationsPageProps) {
  const { workspaceId = '' } = useParams();
  const navigate = useNavigate();

  const [servers, setServers] = useState<McpServer[] | null>(null);
  const [connections, setConnections] = useState<WorkspaceConnection[] | null>(null);
  /** The connections other workspaces lend this one, each with the workspace lending it. */
  const [lent, setLent] = useState<{ connection: WorkspaceConnection; owner: string }[] | null>(null);
  /**
   * The kinds the loaded plugins declare, so a row labelled by one reads as the
   * plugin names it rather than as the HTTP endpoint it is underneath. #363.
   */
  const [kinds, setKinds] = useState<PluginConnectionType[]>([]);
  /** The presets they declare, so a connection made from one reads "Gmail (send)" rather than "Email (SMTP)". */
  const [presets, setPresets] = useState<PluginConnectionPreset[]>([]);
  const [error, setError] = useState<string | null>(null);

  /*
   * Both lists are narrowed and paged here rather than by the server.
   *
   * Honest on this page and not on the paged ones: these two queries answer
   * with the whole list, so what is in the browser is the population and
   * nothing can be hiding on a page that was never fetched.
   */
  const [serverTyped, setServerTyped, serverAsked] = useSearch();
  const [connectionTyped, setConnectionTyped, connectionAsked] = useSearch();
  const [serverPage, setServerPage] = useState(1);
  const [connectionPage, setConnectionPage] = useState(1);
  const [serverSize, setServerSize] = usePageSize('mcpServers');
  const [connectionSize, setConnectionSize] = usePageSize('connections');

  // A new search is a new list, so each goes back to its own first page.
  useEffect(() => setServerPage(1), [serverAsked]);
  useEffect(() => setConnectionPage(1), [connectionAsked]);

  /** A server is found by its name or by where it points. */
  const [serverOrder, serverAscending, sortServers] = useTableSort<ServerColumn>('mcp-servers', 'NAME');
  const [connectionOrder, connectionAscending, sortConnections] = useTableSort<ConnectionColumn>(
    'connections',
    'NAME',
  );

  const matchingServers = useMemo(() => {
    const looking = serverAsked.trim().toLowerCase();
    if (servers === null) return null;
    if (looking === '') return servers;
    return servers.filter(
      (held) =>
        held.name.toLowerCase().includes(looking) ||
        held.address.toLowerCase().includes(looking) ||
        (held.description ?? '').toLowerCase().includes(looking),
    );
  }, [servers, serverAsked]);

  /** One kind of connection, or every kind: a core type, or a plugin's `pluginKey/name`. */
  const [connectionType, setConnectionType] = useState('');
  const kindOf = (held: WorkspaceConnection) => held.preset ?? held.pluginType ?? held.type;

  /** A connection is found by its name or by what kind it is - the label shown, or the type underneath - among those of the chosen kind. */
  const matchingConnections = useMemo(() => {
    const looking = connectionAsked.trim().toLowerCase();
    if (connections === null) return null;
    const ofType = connectionType === '' ? connections : connections.filter((held) => kindOf(held) === connectionType);
    if (looking === '') return ofType;
    return ofType.filter(
      (held) =>
        held.name.toLowerCase().includes(looking) ||
        (held.description ?? '').toLowerCase().includes(looking) ||
        held.type.toLowerCase().includes(looking) ||
        connectionKindLabel(held, kinds, presets).toLowerCase().includes(looking),
    );
  }, [connections, connectionAsked, connectionType, kinds, presets]);

  /* Only the kinds this workspace has, labelled as the rows label them. */
  const connectionTypes = useMemo(() => {
    const held = new Map<string, string>();
    (connections ?? []).forEach((one) => held.set(kindOf(one), connectionKindLabel(one, kinds, presets)));
    return [...held.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [connections, kinds, presets]);

  /** The slice of an already-filtered list that belongs on the page being shown. */
  function slice<T>(all: T[] | null, page: number, size: number): T[] | null {
    if (all === null) return null;
    const from = (page - 1) * size;
    return all.slice(from, from + size);
  }

  /*
   * An order per table. Issue #358. Both lists arrive whole - a workspace has a
   * handful of each and this page does its own paging - so ordering the rows it
   * holds is ordering all of them.
   */
  const serverKey = (held: McpServer) => {
    if (serverOrder === 'ADDRESS') return held.address;
    if (serverOrder === 'AUTH') return held.authType;
    if (serverOrder === 'STATUS') return reachableLabel(held.reachable);
    return held.name;
  };
  const connectionKey = (held: WorkspaceConnection) => {
    // By what the column shows, so two plugin kinds sort by their labels
    // rather than falling together under the HTTP they both are.
    if (connectionOrder === 'TYPE') return connectionKindLabel(held, kinds, presets);
    if (connectionOrder === 'STATUS') return held.status;
    if (connectionOrder === 'DESCRIPTION') return held.description ?? '';
    return held.name;
  };

  const arrangedServers =
    matchingServers === null ? null : ordered(matchingServers, serverKey, serverAscending, (held) => held.name);
  const arrangedConnections =
    matchingConnections === null
      ? null
      : ordered(matchingConnections, connectionKey, connectionAscending, (held) => held.name);

  const shownServers = slice<McpServer>(arrangedServers, serverPage, serverSize);
  const shownConnections = slice<WorkspaceConnection>(arrangedConnections, connectionPage, connectionSize);
  const [addingServer, setAddingServer] = useState(false);
  const [addingConnection, setAddingConnection] = useState(false);
  /*
   * A connection somebody was sent here to add - an agent outside a chat
   * answers connection_offer with this page and `?connection=new&type=...` -
   * opens the Add dialog filled in, and the parameters are taken off so a
   * reload does not open it again.
   */
  const [searchParams, setSearchParams] = useSearchParams();
  const [prefilled, setPrefilled] = useState<ConnectionPrefill | undefined>(undefined);
  useEffect(() => {
    if (searchParams.get('connection') !== 'new') return;
    setPrefilled({
      type: searchParams.get('type') ?? undefined,
      name: searchParams.get('name') ?? undefined,
      url: searchParams.get('url') ?? undefined,
      description: searchParams.get('description') ?? undefined,
    });
    setAddingConnection(true);
    setSearchParams({}, { replace: true });
    // Once, as the page is reached with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Which card's Use a template dialog is open, if either. Issue #646. */
  const [templating, setTemplating] = useState<IntegrationKind | null>(null);
  /** What a used template made, under the card that used it, with what now needs a credential. */
  const [used, setUsed] = useState<{ kind: IntegrationKind; done: IntegrationImport } | null>(null);
  /** Why the last export or import of a connection failed, under the Connections heading. */
  const [connectionTransferError, setConnectionTransferError] = useState<string | null>(null);
  const connectionImportRef = useRef<HTMLInputElement>(null);
  /** The connection whose Export dialog is open, which asks whether its credentials go too. */
  const [exporting, setExporting] = useState<{ id: string; name: string } | null>(null);

  async function importConnectionFile(file: File) {
    setConnectionTransferError(null);
    setUsed(null);
    try {
      setUsed({ kind: 'CONNECTION', done: await importIntegrations(workspaceId, await file.text()) });
      load();
    } catch (cause) {
      setConnectionTransferError(cause instanceof Error ? cause.message : t('Could not import the connection.'));
    }
  }

  /**
   * The line a used template leaves under its card: how many arrived, how many
   * were already here, and a link to each row whose credential stayed behind -
   * which is the page asking for it.
   */
  function usedNote(kind: IntegrationKind) {
    if (used === null || used.kind !== kind) return null;
    const { done } = used;
    const parts = [
      kind === 'CONNECTION'
        ? tf('{count} connections added', { count: done.connections.length })
        : tf('{count} MCP servers added', { count: done.mcpServers.length }),
    ];
    if (done.skipped.length > 0) parts.push(tf('{count} already here', { count: done.skipped.length }));
    return (
      <p className={styles.transferNote} role="status" data-testid="integrations-template-note">
        {parts.join(' · ')}
        {done.needsCredential.length > 0 && (
          <>
            {' · '}
            {t('add a credential to')}{' '}
            {done.needsCredential.map((need, at) => (
              <span key={`${need.kind}:${need.id}`}>
                {at > 0 && ', '}
                <Link
                  className={styles.noteLink}
                  to={`/workspace/${workspaceId}/integrations/${need.kind === 'CONNECTION' ? 'connections' : 'servers'}/${need.id}`}
                  data-needs-credential={need.name}
                >
                  {need.name}
                </Link>
              </span>
            ))}
          </>
        )}
      </p>
    );
  }

  const load = useCallback(() => {
    if (workspaceId === '') return;
    setError(null);
    Promise.all([
      fetchMcpServers(workspaceId),
      fetchWorkspaceConnections(workspaceId),
      // Labels only: a list that cannot read them still lists the connections,
      // with the labelled rows showing the id they store.
      fetchPluginConnectionTypes().catch((): PluginConnectionType[] => []),
      // What other workspaces lend this one; a server that cannot lend connections answers none.
      fetchSharedConnections(workspaceId).catch((): WorkspaceConnection[] => []),
      fetchSharesReceived(workspaceId).catch(() => []),
      // Labels too, and never refused: an older server is a list with none.
      fetchPluginConnectionPresets(),
    ])
      .then(([loadedServers, loadedConnections, loadedKinds, loadedLent, received, loadedPresets]) => {
        setServers(loadedServers);
        setConnections(loadedConnections);
        setKinds(loadedKinds);
        setPresets(loadedPresets);
        const owners = new Map(received.filter((one) => one.kind === 'CONNECTION').map((one) => [one.componentId, one.ownerWorkspaceName]));
        setLent(loadedLent.map((connection) => ({ connection, owner: owners.get(connection.id) ?? t('another workspace') })));
      })
      .catch((cause: unknown) => {
        setServers(null);
        setConnections(null);
        setError(cause instanceof Error ? cause.message : t('Could not load the integrations.'));
      });
  }, [workspaceId]);

  useEffect(load, [load]);

  return (
    <AppShell
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
    >
      <header className={styles.contentHeader}>
        <h1 className={styles.title}>{t('Integrations')}</h1>
        <p className={styles.subtitle}>
          {t('Manage external service connections and MCP servers')}
        </p>
      </header>

      {error !== null && (
        <p className={styles.pageError} role="alert">
          {error}
        </p>
      )}

      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <h2 id="mcp-servers" className={styles.cardTitle}>{t('MCP Servers')}</h2>
          <span className={styles.headerButtons}>
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => setTemplating('MCP_SERVER')}
              title={t('Add MCP servers from a template')}
              data-testid="mcp-servers-use-template"
            >
              {t('Use a template')}
            </button>
            <button type="button" className={styles.addButton} onClick={() => setAddingServer(true)}>{t('+ Add Server')}</button>
          </span>
        </div>
        {usedNote('MCP_SERVER')}
        <SearchRow inset>
          <SearchBox
            value={serverTyped}
            onChange={setServerTyped}
            placeholder={t('Search servers...')}
            label={t('Search MCP servers')}
          />
        </SearchRow>

        <div className={styles.tableHeader}>
          {/* Pressable where there is something to order by. Issue #358. */}
          <ColumnHeader
            label={t('Name')}
            order="NAME"
            current={serverOrder}
            ascending={serverAscending}
            onSort={sortServers}
            className={styles.colName}
          />
          <ColumnHeader
            label={t('Address')}
            order="ADDRESS"
            current={serverOrder}
            ascending={serverAscending}
            onSort={sortServers}
            className={styles.colGrow}
          />
          <ColumnHeader
            label={t('Auth')}
            order="AUTH"
            current={serverOrder}
            ascending={serverAscending}
            onSort={sortServers}
            className={styles.colMeta}
          />
          {/* Every row draws a status; its heading was missing, so Auth sat over it. */}
          <ColumnHeader
            label={t('Status')}
            order="STATUS"
            current={serverOrder}
            ascending={serverAscending}
            onSort={sortServers}
            className={styles.colMeta}
          />
          <span className={styles.colActions}>{t('Actions')}</span>
        </div>

        {servers === null && error === null && <p className={styles.notice}><Loader /></p>}
        {servers?.length === 0 && <p className={styles.notice}>{t('No MCP servers yet.')}</p>}
        {servers !== null && servers.length > 0 && arrangedServers?.length === 0 && (
          <p className={styles.notice}>{t('No server matches what you typed.')}</p>
        )}

        {shownServers?.map((server) => (
          <div
            key={server.id}
            className={`${styles.row} ${styles.rowOpens}`}
            onClick={unlessControl(() => navigate(`/workspace/${workspaceId}/integrations/servers/${server.id}`))}
          >
            <Link
              className={`${styles.colName} ${styles.serverName} ${styles.openName}`}
              to={`/workspace/${workspaceId}/integrations/servers/${server.id}`}
              title={server.description ?? undefined}
            >
              {server.name}
            </Link>
            {/*
              What it is for where somebody wrote it, the address under it; the
              address alone where nobody did. Whole on hover.
            */}
            <span
              className={`${styles.colGrow} ${styles.serverWhere}`}
              title={[server.description, server.address].filter(Boolean).join('\n')}
            >
              {server.description && (
                <span className={styles.description} data-server-description="">{server.description}</span>
              )}
              <span className={styles.address}>{server.address}</span>
            </span>
            <span className={`${styles.colMeta} ${styles.meta}`}>
              {authLabel(server.authType, server.secretSet)}
            </span>
            <span className={`${styles.colMeta} ${styles.status}`} title={server.checkDetail ?? undefined}>
              <span className={reachableDot(server.reachable)} aria-hidden="true" />
              {reachableLabel(server.reachable)}
            </span>
            <span className={styles.colActions}>
              {/* A copy beside it, credential and all: the same server in another environment is an address away. */}
              <span onClick={(event) => event.stopPropagation()}>
                <DuplicateButton
                  name={server.name}
                  className={styles.rowAction}
                  run={() => duplicateMcpServer(server.id).then((made) => made.name)}
                  onDone={() => load()}
                />
              </span>
              {/* As a model's row makes one: this server, with its settings and without its credential. */}
              <span onClick={(event) => event.stopPropagation()}>
                <SaveAsTemplateButton
                  workspaceId={workspaceId}
                  id={server.id}
                  name={server.name}
                  className={styles.rowAction}
                  canPublish={session.admin}
                  save={(input) => saveMcpServerAsTemplate(workspaceId, server.id, input.name, input.description, input.replace)}
                />
              </span>
              <Link
                className={styles.rowAction}
                to={`/workspace/${workspaceId}/integrations/servers/${server.id}`}
                aria-label={`Settings for ${server.name}`}
                title={`Settings for ${server.name}`}
              >
                <img src={settingsIcon} alt="" width={14} height={14} />
              </Link>
            </span>
          </div>
        ))}

        {/*
          Shown whenever there is anything, not only when there is more than
          one page: it carries the page-size control as well as the numbers.
        */}
        {matchingServers !== null && matchingServers.length > 0 && (
          <CompactPagination
            page={serverPage}
            pageSize={serverSize}
            totalItems={matchingServers.length}
            unit={t('servers')}
            onPageChange={setServerPage}
            pageSizes={PAGE_SIZES}
            onPageSizeChange={setServerSize}
          />
        )}
      </section>

      {/* The signed-in person's own servers, beside the workspace's: theirs in every workspace, never anybody else's conversation. */}
      <PrivateMcpServers admin={session.admin} />

      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitles}>
            <h2 id="connections" className={styles.cardTitle}>{t('Connections')}</h2>
            <p className={styles.cardSubtitle}>
              {t('Connections inherited from admin defaults. Override credentials per connection.')}
            </p>
          </div>
          <span className={styles.headerButtons}>
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => setTemplating('CONNECTION')}
              title={t('Add connections from a template')}
              data-testid="connections-use-template"
            >
              {t('Use a template')}
            </button>
            {/* A row's download button saves a connection's file; this reads one back, credentials left behind and asked for. */}
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => connectionImportRef.current?.click()}
              title={t('Add connections from an exported file')}
              data-testid="connections-import"
            >
              {t('Import')}
            </button>
            <input
              ref={connectionImportRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file !== undefined) void importConnectionFile(file);
              }}
              data-testid="connections-import-file"
            />
            <button type="button" className={styles.addButton} onClick={() => setAddingConnection(true)}>{t('+ Add Connection')}</button>
          </span>
        </div>
        {usedNote('CONNECTION')}
        {connectionTransferError !== null && (
          <p className={`${styles.transferNote} ${styles.transferError}`} role="alert" data-testid="connections-transfer-error">{connectionTransferError}</p>
        )}

        <SearchRow inset>
          <SearchBox
            value={connectionTyped}
            onChange={setConnectionTyped}
            placeholder={t('Search connections...')}
            label={t('Search connections')}
          />
          <FilterSelect
            label={t('Type')}
            value={connectionType}
            onChange={setConnectionType}
            all={t('All types')}
            options={connectionTypes}
            testId="connection-type-filter"
          />
        </SearchRow>

        <div className={styles.tableHeader}>
          <ColumnHeader
            label={t('Name')}
            order="NAME"
            current={connectionOrder}
            ascending={connectionAscending}
            onSort={sortConnections}
            className={styles.colName}
          />
          <ColumnHeader
            label={t('Description')}
            order="DESCRIPTION"
            current={connectionOrder}
            ascending={connectionAscending}
            onSort={sortConnections}
            className={styles.colGrow}
          />
          <ColumnHeader
            label={t('Type')}
            order="TYPE"
            current={connectionOrder}
            ascending={connectionAscending}
            onSort={sortConnections}
            className={styles.colMeta}
          />
          <ColumnHeader
            label={t('Status')}
            order="STATUS"
            current={connectionOrder}
            ascending={connectionAscending}
            onSort={sortConnections}
            className={styles.colMeta}
          />
          <span className={styles.colActions}>{t('Actions')}</span>
        </div>

        {connections === null && error === null && <p className={styles.notice}><Loader /></p>}
        {connections?.length === 0 && <p className={styles.notice}>{t('No connections yet.')}</p>}
        {connections !== null && connections.length > 0 && arrangedConnections?.length === 0 && (
          <p className={styles.notice}>{t('No connection matches what you typed.')}</p>
        )}

        {shownConnections?.map((connection) => (
          // The whole row opens it: a cog at the far right is a small target
          // for the only thing anybody wants from a row.
          <div
            key={connection.id}
            className={`${styles.row} ${styles.rowOpens}`}
            onClick={unlessControl(() => navigate(`/workspace/${workspaceId}/integrations/connections/${connection.id}`))}
          >
            <Link
              className={`${styles.colName} ${styles.openName}`}
              to={`/workspace/${workspaceId}/integrations/connections/${connection.id}`}
              title={connection.description ?? undefined}
              data-connection-row={connection.name}
            >
              <ConnectionIcon type={connection.type} bare />
              <span className={styles.connectionName}>{connection.name}</span>
            </Link>
            {/*
              What it is for, in a column of its own - two connections to one
              system are told apart by it - cut to the column and whole on hover.
            */}
            <span
              className={`${styles.colGrow} ${styles.description}`}
              title={connection.description ?? undefined}
              data-connection-description=""
            >
              {connection.description ?? ''}
            </span>
            <span
              className={`${styles.colMeta} ${connection.status === 'CONNECTED' ? styles.type : styles.typeMuted}`}
             data-connection-kind={connection.preset ?? connection.pluginType ?? connection.type}>
              {connectionKindLabel(connection, kinds, presets)}
            </span>
            <span className={`${styles.colMeta} ${styles.status}`} title={connection.lastCheckMessage ?? undefined}>
              <span className={statusDot(connection.status)} aria-hidden="true" />
              {statusLabel(connection.status)}
            </span>
            <span className={styles.colActions}>
              {/* A copy beside it, credentials and all: the same service on another account is a field away. */}
              <span onClick={(event) => event.stopPropagation()} data-connection-copy="">
                <DuplicateButton
                  name={connection.name}
                  className={styles.rowAction}
                  run={() => duplicateWorkspaceConnection(connection.id).then((made) => made.name)}
                  onDone={() => load()}
                />
              </span>
              {/* This connection, with its settings and without its credentials. */}
              <span onClick={(event) => event.stopPropagation()}>
                <SaveAsTemplateButton
                  workspaceId={workspaceId}
                  id={connection.id}
                  name={connection.name}
                  className={styles.rowAction}
                  canPublish={session.admin}
                  save={(input) => saveConnectionAsTemplate(workspaceId, connection.id, input.name, input.description, input.replace)}
                />
              </span>
              <button
                type="button"
                className={styles.rowAction}
                aria-label={tf('Export {name}', { name: connection.name })}
                title={tf('Export {name}', { name: connection.name })}
                data-testid="connection-export"
                onClick={(event) => {
                  event.stopPropagation();
                  setConnectionTransferError(null);
                  setExporting({ id: connection.id, name: connection.name });
                }}
              >
                <img src={downloadIcon} alt="" width={14} height={14} />
              </button>
              <Link
                className={styles.rowAction}
                to={`/workspace/${workspaceId}/integrations/connections/${connection.id}`}
                aria-label={`Settings for ${connection.name}`}
                title={`Settings for ${connection.name}`}
                onClick={(event) => event.stopPropagation()}
              >
                <img src={settingsIcon} alt="" width={14} height={14} />
              </Link>
            </span>
          </div>
        ))}

        {matchingConnections !== null && matchingConnections.length > 0 && (
          <CompactPagination
            page={connectionPage}
            pageSize={connectionSize}
            totalItems={matchingConnections.length}
            unit={t('connections')}
            onPageChange={setConnectionPage}
            pageSizes={PAGE_SIZES}
            onPageSizeChange={setConnectionSize}
          />
        )}
      </section>

      {/*
        What other workspaces lend this one. Read-only, and with nothing to
        open: the page is the owner's, and the credentials stay with it. Its
        agents are granted them on their settings like any connection.
      */}
      {lent !== null && lent.length > 0 && (
        <section className={styles.card} data-testid="shared-connections">
          <div className={styles.cardHeader}>
            <div className={styles.cardTitles}>
              <h2 id="shared-connections" className={styles.cardTitle}>{t('Connections shared with this workspace')}</h2>
              <p className={styles.cardSubtitle}>
                {t('Lent by other workspaces. Your agents can be granted them; the credentials stay with the workspace that owns them.')}
              </p>
            </div>
          </div>
          {lent.map(({ connection, owner }) => (
            <div key={connection.id} className={styles.row} data-shared-connection={connection.name}>
              <span className={`${styles.colName} ${styles.openName}`} title={connection.description ?? undefined}>
                <ConnectionIcon type={connection.type} bare />
                <span className={styles.connectionName}>{connection.name}</span>
              </span>
              <span className={`${styles.colGrow} ${styles.description}`}>{tf('Shared by workspace {workspace}', { workspace: owner })}</span>
              <span className={`${styles.colMeta} ${styles.type}`}>{connectionKindLabel(connection, kinds, presets)}</span>
              <span className={`${styles.colMeta} ${styles.status}`} title={connection.lastCheckMessage ?? undefined}>
                <span className={statusDot(connection.status)} aria-hidden="true" />
                {statusLabel(connection.status)}
              </span>
              <span className={styles.colActions} />
            </div>
          ))}
        </section>
      )}

      <RecommendedIntegrations workspaceId={workspaceId} />

      <McpServerDialog
        open={addingServer}
        workspaceId={workspaceId}
        onClose={() => setAddingServer(false)}
        onCreated={() => {
          setAddingServer(false);
          load();
        }}
      />
      <ConnectionExportDialog workspaceId={workspaceId} connection={exporting} onClose={() => setExporting(null)} />
      <IntegrationTemplatesDialog
        workspaceId={workspaceId}
        kind={templating ?? 'CONNECTION'}
        open={templating !== null}
        onClose={() => setTemplating(null)}
        onUsed={(done) => {
          setUsed({ kind: templating ?? 'CONNECTION', done });
          setTemplating(null);
          load();
        }}
      />
      <WorkspaceConnectionDialog
        open={addingConnection}
        initial={prefilled}
        admin={session.admin}
        workspaceId={workspaceId}
        onClose={() => {
          setAddingConnection(false);
          setPrefilled(undefined);
        }}
        onCreated={() => {
          setAddingConnection(false);
          setPrefilled(undefined);
          load();
        }}
      />
    </AppShell>
  );
}
