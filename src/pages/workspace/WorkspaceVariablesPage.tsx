import { Fragment, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Ref } from 'react';
import { useReadsSecrets } from './readsSecrets';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';

import type { PageOf } from '../../api/client';
import type { SessionUser } from '../../api/session';
import {
  VARIABLE_TYPES,
  createVariable,
  createVariableCatalog,
  deleteVariable,
  deleteVariableCatalog,
  fetchVariableCatalogs,
  fetchVariables,
  renameVariableCatalog,
  revealVariable,
  updateVariable,
} from '../../api/variables';
import type { Variable, VariableCatalog, VariableKind, VariableOrder, VariableType, VariableVaultInput } from '../../api/variables';
import { removeVariableCatalogVault,
  revealVariableCatalogVaultSecret, setVariableCatalogVault, syncVariableCatalogVault } from '../../api/variables';
import { fetchVariableTypes } from '../../api/variables';
import type { ScalarType, VariableTypeOffer } from '../../api/variables';
import { fetchWorkspaceConnections, offersConnection } from '../../api/integrations';
import type { WorkspaceConnection } from '../../api/integrations';
import { ListValueField } from '../../components/ListValueField';
import { MoveToCatalog } from '../../components/MoveToCatalog';
import { TypedValueField } from '../../components/TypedValueField';
import typed from '../../components/TypedValueField.module.css';
import chevronDown12Icon from '../../assets/chevron-down-12.svg';
import folderOpenIcon from '../../assets/folder-open.svg';
import folderIcon from '../../assets/folder.svg';
import penIcon from '../../assets/pen.svg';
import keyIcon from '../../assets/key-round.svg';
import lockIcon from '../../assets/lock.svg';
import serverIcon from '../../assets/file-input.svg';
import refreshIcon from '../../assets/refresh-cw.svg';
import plusIcon from '../../assets/plus.svg';
import searchIcon from '../../assets/search.svg';
import trashIcon from '../../assets/trash-grey.svg';
import { AppShell } from '../../components/AppShell';
import { CatalogNameDialog } from '../../components/CatalogNameDialog';
import { VaultSyncDialog } from '../../components/VaultSyncDialog';
import { timeAgo } from '../../api/tools';
import { ColumnHeader } from '../../components/ColumnHeader';
import { Loader } from '../../components/Loader';
import { RevealToggle } from '../../components/RevealToggle';
import { DiscardButton, SaveBar } from '../../components/SaveBar';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { useTableSort } from '../../components/tableSort';
import { shellUser } from '../../session/user';
import styles from './WorkspaceMemoryPage.module.css';
import table from './WorkspaceVariablesPage.module.css';
import { FieldHint } from '../../components/FieldHint';
import { t, tf } from '../../i18n';
import { Select } from '../../components/Select';

export interface WorkspaceVariablesPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/** A catalog is a page's worth; the search box narrows what is already there. */
const PAGE_SIZE = 50;

/** What a row holds while it is being edited, before anything is sent. */
interface Draft {
  name: string;
  description: string;
  type: VariableType;
  /** What a list holds; meaningless unless type is LIST. Issue #377. */
  elementType: ScalarType;
  /** A plugin's type, `slack:SlackUser`, over the base type - or null. */
  customType: string | null;
  /** What that type is told: parameter name to value, a connection id for a connection. */
  args: Record<string, string>;
  /** Empty on a secret means "leave what is stored". */
  value: string;
}

const EMPTY: Draft = {
  name: '',
  description: '',
  type: 'STRING',
  elementType: 'STRING',
  customType: null,
  args: {},
  value: '',
};

/** What the page's Save and Discard reach into each table for. */
interface TableHandle {
  /** Writes every changed row and the row being added; false when one was refused, which then says why under itself. */
  saveAll: () => Promise<boolean>;
  /** Puts every row back to what was last loaded, and drops the row being added. */
  discard: () => void;
}


/**
 * What the row holds before anybody edits it.
 *
 * @param revealed what a secret turned out to hold, once somebody uncovered it.
 *   Passed in rather than assumed empty, because revealing is not a change: a
 *   row that showed Save the moment you looked at it would be lying about what
 *   is pending.
 */
function draftOf(variable: Variable, revealed?: string): Draft {
  return {
    name: variable.name,
    description: variable.description ?? '',
    type: variable.type,
    elementType: variable.elementType !== null && variable.elementType !== 'LIST' ? variable.elementType : 'STRING',
    customType: variable.customType,
    args: argsOf(variable.typeArguments),
    // A value is already known, so it is there to edit; a secret is empty until
    // somebody uncovers it, and then it is whatever came back.
    value: variable.kind === 'VALUE' ? (variable.value ?? '') : (revealed ?? ''),
  };
}

/** What a variable was told, read off the JSON it is kept as. */
function argsOf(json: string | null): Record<string, string> {
  if (json === null || json.trim() === '') return {};
  try {
    const held: unknown = JSON.parse(json);
    if (held === null || typeof held !== 'object' || Array.isArray(held)) return {};
    return Object.fromEntries(
      Object.entries(held as Record<string, unknown>).map(([name, value]) => [name, String(value)]),
    );
  } catch {
    return {};
  }
}

/**
 * One picker for what a variable is. Issue #377.
 *
 * A scalar, a list of one, a plugin's type, or a list of a plugin's type - one
 * choice rather than two controls, because "a list of Slack users" is one
 * thing to a person and the form should not make them assemble it. The choice
 * is spelled `LIST:` + what it holds, and a plugin's type by its key.
 */
function choiceOf(draft: Draft): string {
  const held = draft.customType ?? (draft.type === 'LIST' ? draft.elementType : draft.type);
  return draft.type === 'LIST' ? `LIST:${held}` : held;
}

function fromChoice(choice: string, types: VariableTypeOffer[], current: Draft): Partial<Draft> {
  const list = choice.startsWith('LIST:');
  const rest = list ? choice.slice('LIST:'.length) : choice;
  const offer = types.find((one) => one.key === rest) ?? null;
  const scalar: ScalarType = offer !== null ? offer.base : (rest as ScalarType);
  return {
    type: list ? 'LIST' : scalar,
    elementType: scalar,
    customType: offer?.key ?? null,
    // What it was told survives a change that keeps the same plugin type.
    args: offer !== null && offer.key === current.customType ? current.args : {},
  };
}

/**
 * The workspace's variables: catalogs on the left, what is in the selected one
 * on the right, in two tables — values above, secrets below.
 *
 * Edited in the row rather than in a window. A variable is four short fields,
 * and a dialog to change one of them is a dialog for every rename; the row is
 * already the right shape for it. Adding is the same act: a blank row appears
 * where the new variable will be, under the table it belongs to.
 *
 * Saved by the page's Save in the strip at the foot of the window, as every
 * other page saves, rather than by a tick on each row: one press writes every
 * changed row in both tables and the rows being added, and Discard puts them
 * all back. A tick that appeared beside the bin on the row being edited was a
 * control found only by somebody already looking at that row.
 *
 * A value is read from the list, because a channel name or a threshold is only
 * awkward hidden. A secret is not: its box stays covered until somebody presses
 * Show, which the audit log records.
 */
export function WorkspaceVariablesPage({ session, onSignOut }: WorkspaceVariablesPageProps) {
  const { workspaceId = '' } = useParams();

  const [order, ascending, sortBy] = useTableSort<VariableOrder>('variables', 'NAME');

  /*
   * The catalogs, and the one open, each held with the workspace it came from.
   * Switching workspace keeps this page mounted, so a plain id outlived the
   * workspace it belonged to: the new one was asked for the old one's catalog
   * and answered "No catalog with id". Read through the workspace now, what
   * belongs to another is simply not there, and the list is read afresh.
   */
  const [heldCatalogs, setHeldCatalogs] = useState<{ workspace: string; list: VariableCatalog[] } | null>(null);
  const catalogs = heldCatalogs?.workspace === workspaceId ? heldCatalogs.list : null;
  const [selection, setSelection] = useState<{ workspace: string; id: string } | null>(null);
  const selected = selection?.workspace === workspaceId ? selection.id : null;
  const setSelected = useCallback(
    (id: string | null) => setSelection(id === null ? null : { workspace: workspaceId, id }),
    [workspaceId],
  );
  const [variables, setVariables] = useState<PageOf<Variable> | null>(null);
  /*
   * A link to one variable - `?variable=<name>`, from a field that reads it -
   * arrives with it searched for, so the row it was sent to see is the one on
   * screen. Read once, on arrival; typing afterwards is the page's own.
   */
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get('variable') ?? '');
  /**
   * The order the rows are held in, by id.
   *
   * A list arrives sorted by name, so a variable added or renamed would jump
   * the moment it was saved — out from under the cursor that had just typed it,
   * to wherever the new name belongs. So the order is settled when the catalog
   * is opened and then kept for as long as it stays open: a row saved keeps its
   * place, and a row added stays at the foot of its table, where the blank row
   * that made it was. Opening the catalog again sorts, which is the point:
   * sorting is right for reading a list and wrong for watching one change.
   */
  const [arrangement, setArrangement] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** Whether the catalog column is folded away; the list is not always the work. */
  const [foldedCatalogs, setFoldedCatalogs] = useState(false);
  /** Which catalog naming dialog is open: making a new one, or renaming one. */
  const [naming, setNaming] = useState<{ mode: 'new' } | { mode: 'rename'; id: string; name: string } | null>(null);
  /** Whether this person reads the workspace's secrets, which linking a catalog to Vault takes. */
  const readsSecrets = useReadsSecrets(workspaceId);
  /** Whether the Vault dialog is open for the catalog on screen. */
  const [linking, setLinking] = useState(false);
  /** A sync asked for from the status line, while it runs. */
  const [syncing, setSyncing] = useState(false);

  /*
   * What a variable may be beyond the three built in, and the connections a
   * plugin's type may be told. Both are the workspace's, read once here and
   * handed to both tables. Issue #377.
   */
  const [types, setTypes] = useState<VariableTypeOffer[]>([]);
  const [connections, setConnections] = useState<WorkspaceConnection[]>([]);
  useEffect(() => {
    if (workspaceId === '') return;
    let current = true;
    fetchVariableTypes(workspaceId)
      .then((held) => {
        if (current) setTypes(held);
      })
      .catch(() => undefined);
    fetchWorkspaceConnections(workspaceId)
      .then((held) => {
        if (current) setConnections(held);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [workspaceId]);

  const current = catalogs?.find((catalog) => catalog.id === selected) ?? null;

  /*
   * The strip's Save, over both tables. Each table keeps its own drafts and
   * says how many rows it holds unsaved; the page adds them up and presses
   * both. Values first, and the secrets only once the values went through, so
   * a refusal stops the press where it is shown rather than under it.
   */
  const valuesTable = useRef<TableHandle>(null);
  const secretsTable = useRef<TableHandle>(null);
  const [pending, setPending] = useState<Record<VariableKind, number>>({ VALUE: 0, SECRET: 0 });
  const pendingValues = useCallback((count: number) => setPending((held) => (held.VALUE === count ? held : { ...held, VALUE: count })), []);
  const pendingSecrets = useCallback((count: number) => setPending((held) => (held.SECRET === count ? held : { ...held, SECRET: count })), []);
  const unsaved = pending.VALUE + pending.SECRET;
  const [saving, setSaving] = useState(false);

  async function saveAll() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const valuesWent = (await valuesTable.current?.saveAll()) ?? true;
      if (valuesWent) await secretsTable.current?.saveAll();
    } finally {
      setSaving(false);
    }
  }

  function discardAll() {
    setError(null);
    valuesTable.current?.discard();
    secretsTable.current?.discard();
  }

  async function guard(work: () => Promise<void>) {
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    }
  }

  const loadCatalogs = useCallback(
    async (keep?: string) => {
      if (workspaceId === '') return;
      const held = await fetchVariableCatalogs(workspaceId);
      setHeldCatalogs({ workspace: workspaceId, list: held });
      setSelection((current) => {
        // Only one of these catalogs: one deleted elsewhere, or another
        // workspace's, falls back to the first rather than being asked for.
        // Then the one the address names, so a reload or a link opens it.
        const wanted =
          keep ??
          (current?.workspace === workspaceId ? current.id : null) ??
          new URLSearchParams(window.location.search).get('catalog');
        const id = wanted !== null && held.some((one) => one.id === wanted) ? wanted : (held[0]?.id ?? null);
        return id === null ? null : { workspace: workspaceId, id };
      });
    },
    [workspaceId],
  );

  /**
   * Reads the selected catalog.
   *
   * @param options.keepOrder whether the rows already on screen keep the places
   *   they have. Passed by everything that follows a change; opening a catalog
   *   does not pass it, and takes the sorted order.
   * @param options.made the variable just created, kept even when the page it
   *   sorted onto is not the first one — a catalog longer than a page would
   *   otherwise swallow the row somebody had just typed.
   */
  const loadVariables = useCallback(
    async (options: { keepOrder?: boolean; made?: Variable } = {}) => {
      if (workspaceId === '' || selected === null) {
        setVariables(null);
        setArrangement([]);
        return;
      }
      const held = await fetchVariables(workspaceId, {
        catalogId: selected,
        size: PAGE_SIZE,
        order,
        ascending,
      });
      const made = options.made;
      const content =
        made !== undefined && !held.content.some((one) => one.id === made.id)
          ? [...held.content, made]
          : held.content;
      setVariables({ ...held, content });
      setArrangement((current) =>
        options.keepOrder === true
          ? [
              // What is still there keeps its place; what has appeared since
              // goes to the end, which is where the row that made it was.
              ...current.filter((id) => content.some((one) => one.id === id)),
              ...content.filter((one) => !current.includes(one.id)).map((one) => one.id),
            ]
          : content.map((one) => one.id),
      );
    },
    [workspaceId, selected, order, ascending],
  );

  useEffect(() => {
    void guard(() => loadCatalogs());
  }, [loadCatalogs]);

  /*
   * The open catalog is in the address, `?catalog=<id>`, the way the skills and
   * memory pages are opened by, so a reload or a link someone was sent opens the
   * catalog it was taken on. Replaced rather than pushed: Back leaves the page
   * instead of walking through every catalog looked at. An id this workspace has
   * no catalog of is not refused - the first catalog opens and the address is
   * corrected to it.
   *
   * Both directions in one effect, because they would otherwise race: a link to
   * another catalog arriving while the page is open selects it, and only a
   * change of selection the address did not ask for is written back.
   */
  const location = useLocation();
  const navigate = useNavigate();
  const asked = new URLSearchParams(location.search).get('catalog');
  const seenAsked = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (catalogs === null) return;
    if (asked !== seenAsked.current) {
      seenAsked.current = asked;
      if (asked !== null && asked !== selected && catalogs.some((one) => one.id === asked)) {
        setSelected(asked);
        return;
      }
    }
    if (selected === null || selected === asked) return;
    const next = new URLSearchParams(location.search);
    next.set('catalog', selected);
    navigate({ pathname: location.pathname, search: `?${next.toString()}`, hash: location.hash }, { replace: true });
  }, [asked, selected, catalogs, setSelected, navigate, location.pathname, location.search, location.hash]);

  useEffect(() => {
    void guard(() => loadVariables());
  }, [loadVariables]);

  function handleNewCatalog() {
    setNaming({ mode: 'new' });
  }

  function handleRenameCatalog() {
    if (current === null) return;
    setNaming({ mode: 'rename', id: current.id, name: current.name });
  }

  async function submitCatalogName(name: string) {
    if (naming === null) return;
    if (naming.mode === 'rename') {
      // An unchanged name is not a rename; close without troubling the server.
      if (name !== naming.name) {
        await renameVariableCatalog(naming.id, name);
        await loadCatalogs(naming.id);
      }
    } else {
      const made = await createVariableCatalog(workspaceId, name);
      await loadCatalogs(made.id);
    }
    setNaming(null);
  }

  async function submitVault(input: VariableVaultInput) {
    if (current === null) return;
    await setVariableCatalogVault(current.id, input);
    setLinking(false);
    await loadCatalogs(current.id);
    await loadVariables();
  }

  async function removeVault() {
    if (current === null) return;
    await removeVariableCatalogVault(current.id);
    setLinking(false);
    await loadCatalogs(current.id);
    await loadVariables();
  }

  async function syncNow() {
    if (current === null || syncing) return;
    setSyncing(true);
    try {
      await guard(async () => {
        await syncVariableCatalogVault(current.id);
        await loadCatalogs(current.id);
        await loadVariables();
      });
    } finally {
      setSyncing(false);
    }
  }

  async function handleDeleteCatalog() {
    if (current === null) return;
    if (!window.confirm(`Delete ${current.name}?`)) return;
    await guard(async () => {
      await deleteVariableCatalog(current.id);
      setSelected(null);
      await loadCatalogs();
    });
  }

  function matches(name: string): boolean {
    const looking = search.trim().toLowerCase();
    return looking === '' || name.toLowerCase().includes(looking);
  }

  async function afterChange(made?: Variable) {
    /*
     * The search box is cleared when what was just added would not survive it.
     * A row that vanishes the moment it is saved reads as a save that failed,
     * and the person can see the box they typed in and put it back.
     */
    if (made !== undefined && !matches(made.name)) setSearch('');
    await loadVariables({ keepOrder: true, made });
    await loadCatalogs(selected ?? undefined);
  }

  /*
   * In the order the catalog was opened in, rather than the one it arrives in:
   * see `arrangement`. Anything the list has gained since — added here, or
   * added by somebody else and picked up by a reload — falls to the end.
   */
  const place = new Map(arrangement.map((id, at) => [id, at]));
  const ordered = (variables?.content ?? [])
    .map((variable, at) => ({ variable, at: place.get(variable.id) ?? arrangement.length + at }))
    .sort((one, other) => one.at - other.at)
    .map((held) => held.variable);

  // Filtered here rather than by the server: a catalog is a page's worth, and
  // the box is for finding one you can already see.
  const showing = ordered.filter((variable) => matches(variable.name));

  return (
    <AppShell
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
    >
      <div className={styles.split}>
        <aside className={foldedCatalogs ? `${styles.catalogs} ${styles.catalogsCollapsed}` : styles.catalogs}>
          <header className={styles.catalogsHeader}>
            {!foldedCatalogs && <p className={styles.catalogsTitle}>CATALOGS</p>}
            {!foldedCatalogs && (
            <button
              type="button"
              className={styles.newCatalog}
              onClick={() => void handleNewCatalog()}
              aria-label={t('New catalog')}
              title={t('New catalog')}
            >
              <img src={plusIcon} alt="" width={10} height={10} />
            </button>
            )}
          </header>

          {!foldedCatalogs && (
          <div className={styles.catalogsList}>
            {catalogs === null && (
              <p className={styles.sidebarNote}>
                <Loader />
              </p>
            )}
            {catalogs?.length === 0 && <p className={styles.sidebarNote}>{t('No catalogs yet.')}</p>}
            {catalogs?.map((catalog) => {
              const open = catalog.id === selected;
              return (
                <button
                  key={catalog.id}
                  type="button"
                  className={open ? styles.catalogCurrent : styles.catalog}
                  onClick={() => setSelected(catalog.id)}
                  aria-current={open ? 'true' : undefined}
                >
                  <img src={open ? folderOpenIcon : folderIcon} alt="" width={14} height={14} />
                  <span className={styles.catalogName}>{catalog.name}</span>
                  {/* Where its secrets come from, when that is not here: said in the list, not only once it is opened. */}
                  {(catalog.vault !== null || catalog.externalCount > 0) && (
                    <img
                      className={table.catalogSynced}
                      src={catalog.vault !== null ? keyIcon : serverIcon}
                      alt={catalog.vault !== null ? t('Synced from Vault') : t('Kept by External Secrets')}
                      title={catalog.vault !== null ? t('Synced from Vault') : t('Kept by External Secrets')}
                      width={13}
                      height={13}
                      data-testid="catalog-synced"
                      data-source={catalog.vault !== null ? 'VAULT' : 'EXTERNAL'}
                    />
                  )}
                  <span className={open ? styles.countCurrent : styles.count}>{catalog.variableCount}</span>
                </button>
              );
            })}
          </div>
          )}
        </aside>
        {/*
          Outside the panel, because the panel scrolls - a handle straddling
          its edge from the inside would be clipped. Same reasoning, and the
          same drawing, as the shell handle one level up (issue #118).
        */}
          <button
            type="button"
            className={foldedCatalogs ? `${styles.collapseCatalogs} ${styles.collapseCatalogsShut}` : styles.collapseCatalogs}
            onClick={() => setFoldedCatalogs((folded) => !folded)}
            aria-expanded={!foldedCatalogs}
            aria-label={foldedCatalogs ? t('Show catalogs') : t('Hide catalogs')}
            title={foldedCatalogs ? t('Show catalogs') : t('Hide catalogs')}
          >
            <span
              className={
                foldedCatalogs
                  ? `${styles.collapseIcon} ${styles.collapseIconOpen}`
                  : styles.collapseIcon
              }
              style={{
                maskImage: `url("${chevronDown12Icon}")`,
                WebkitMaskImage: `url("${chevronDown12Icon}")`,
              }}
            />
          </button>

        <section className={styles.panel}>
          {error !== null && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}

          {current === null ? (
            <p className={styles.empty}>
              {catalogs?.length === 0
                ? t('Add a catalog to start keeping values in it.')
                : t('Choose a catalog to see what is in it.')}
            </p>
          ) : (
            <>
              <header className={styles.catalogHeader}>
                <h1 className={styles.catalogHeading}>{current.name}</h1>
                <div className={styles.catalogActions}>
                  {readsSecrets && (
                    <button
                      type="button"
                      className={current.vault === null ? styles.iconButton : `${styles.iconButton} ${table.iconButtonOn}`}
                      aria-pressed={current.vault !== null}
                      onClick={() => setLinking(true)}
                      aria-label={current.vault === null ? t('Sync from Vault') : t('Vault settings')}
                      title={current.vault === null ? t('Sync from Vault') : t('Vault settings')}
                      data-testid="catalog-vault"
                    >
                      <img src={keyIcon} alt="" width={15} height={15} />
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.iconButton}
                    onClick={() => void handleRenameCatalog()}
                    aria-label={`Rename ${current.name}`}
                    title={t('Rename')}
                  >
                    <img src={penIcon} alt="" width={14} height={14} />
                  </button>
                  <button
                    type="button"
                    className={styles.iconButton}
                    onClick={() => void handleDeleteCatalog()}
                    aria-label={`Delete ${current.name}`}
                    title={t('Delete')}
                  >
                    <img src={trashIcon} alt="" width={16} height={16} />
                  </button>
                </div>
              </header>
              <div className={styles.rule} />

              {current.vault === null && current.externalCount > 0 && (
                /* The same line a Vault catalog has, for secrets the server holds - read here, changed there. */
                <div className={table.vaultLine} data-testid="external-status">
                  <img src={serverIcon} alt="" width={14} height={14} />
                  <span className={table.vaultWhere}>
                    {current.externalCount === 1
                      ? t('1 secret kept by External Secrets')
                      : tf('{count} secrets kept by External Secrets', { count: current.externalCount })}
                  </span>
                  <span className={table.vaultWhen}>{t('a file or an environment variable on the server: change it there')}</span>
                  {session.admin && (
                    <Link className={table.vaultSync} to="/admin/external-secrets">{t('Open External Secrets')}</Link>
                  )}
                </div>
              )}
              {current.vault !== null && (
                /*
                  Where this catalog's secrets come from, and how the last
                  sync went - its failure in the open, since a catalog whose
                  Vault stopped answering keeps last week's values and looks
                  exactly as if nothing were wrong.
                */
                <div className={table.vaultLine} data-testid="vault-status">
                  <img src={keyIcon} alt="" width={14} height={14} />
                  <span className={table.vaultWhere}>
                    {tf('Synced from Vault {where}', { where: `${current.vault.mount}/${current.vault.path}` })}
                  </span>
                  <span className={table.vaultWhen}>
                    {current.vault.lastSyncedAt === null
                      ? t('not read yet')
                      : tf('{count} secrets · read {when}', { count: current.vault.syncedCount, when: timeAgo(current.vault.lastSyncedAt) })}
                  </span>
                  <button
                    type="button"
                    className={table.vaultSync}
                    onClick={() => void syncNow()}
                    disabled={syncing}
                    data-testid="vault-sync-now"
                  >
                    <img src={refreshIcon} alt="" width={13} height={13} />
                    {syncing ? t('Syncing…') : t('Sync now')}
                  </button>
                  {current.vault.lastError !== null && (
                    <p className={table.vaultError} role="status" data-testid="vault-error">
                      {current.vault.lastError}
                    </p>
                  )}
                </div>
              )}

              <div className={styles.toolbar}>
                <div className={styles.searchBox}>
                  <img src={searchIcon} alt="" width={14} height={14} />
                  <input
                    className={styles.searchInput}
                    type="search"
                    placeholder={t('Search variables...')}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    aria-label={t('Search variables')}
                  />
                </div>
              </div>

              {/*
                Values first, then secrets: one is configuration read at a
                glance, the other is a thing somebody hopes never to look at.
                Each table adds its own kind, so nothing has to ask which.
              */}
              <VariableTable
                title={t('Values')}
                note={t("Read and edited here: configuration rather than credentials.")}
                addLabel={t("+ Add Value")}
                kind="VALUE"
                handle={valuesTable}
                onPending={pendingValues}
                onSubmit={() => void saveAll()}
                types={types}
                connections={connections}
                workspaceId={workspaceId}
                catalogId={current.id}
                catalogs={catalogs ?? []}
                variables={showing.filter((variable) => variable.kind === 'VALUE')}
                order={order}
                ascending={ascending}
                onSort={sortBy}
                onChanged={(made) => guard(() => afterChange(made))}
                onError={setError}
              />

              <VariableTable
                title={t('Secrets')}
                note={t("Kept out of sight. Show one to read it; the audit log records that you did.")}
                addLabel={t("+ Add Secret")}
                kind="SECRET"
                handle={secretsTable}
                onPending={pendingSecrets}
                onSubmit={() => void saveAll()}
                types={types}
                connections={connections}
                workspaceId={workspaceId}
                catalogId={current.id}
                catalogs={catalogs ?? []}
                variables={showing.filter((variable) => variable.kind === 'SECRET')}
                order={order}
                ascending={ascending}
                onSort={sortBy}
                onChanged={(made) => guard(() => afterChange(made))}
                onError={setError}
              />

              <SaveBar>
                {unsaved > 0 && (
                  <span className={table.pageUnsaved} data-testid="variables-unsaved">
                    {tf('{count} unsaved', { count: unsaved })}
                  </span>
                )}
                <DiscardButton onDiscard={discardAll} disabled={saving || unsaved === 0} />
                <button
                  type="button"
                  className={table.pageSave}
                  disabled={saving || unsaved === 0}
                  onClick={() => void saveAll()}
                  data-testid="variables-save"
                >
                  {t('Save')}
                </button>
              </SaveBar>
            </>
          )}
        </section>
      </div>

      <VaultSyncDialog
        open={linking && current !== null}
        catalogName={current?.name ?? ''}
        vault={current?.vault ?? null}
        onClose={() => setLinking(false)}
        onSubmit={submitVault}
        onRemove={removeVault}
        onReveal={() => revealVariableCatalogVaultSecret(current?.id ?? '')}
      />

      <CatalogNameDialog
        open={naming !== null}
        title={naming?.mode === 'rename' ? t('Rename the catalog') : t('Name the catalog')}
        message={t('A catalog groups related values and secrets under one name.')}
        submitLabel={naming?.mode === 'rename' ? t('Rename') : t('Create')}
        initialName={naming?.mode === 'rename' ? naming.name : ''}
        onClose={() => setNaming(null)}
        onSubmit={submitCatalogName}
      />
    </AppShell>
  );
}

/** What a synced row says it is, where its name, value and badge are pointed at. */
function keptBy(variable: Variable): string {
  if (variable.sealed) {
    return t('Sealed by the server\'s operator: Orknux uses it, and nobody can read it - administrators included.');
  }
  return variable.syncedFrom === 'VAULT'
    ? t('Kept in step with Vault: change it there')
    : t('Kept in step with the server\'s External Secrets - a mounted file or an environment variable: change it there');
}

/**
 * One list of variables, edited in place.
 *
 * The same table for both kinds, because they are read the same way. What
 * differs is one column: a value arrives with the list, a secret has to be
 * asked for — and each table adds its own kind, so nothing has to ask which.
 */
function VariableTable({
  title,
  note,
  addLabel,
  kind,
  handle,
  onPending,
  onSubmit,
  types,
  connections,
  workspaceId,
  catalogId,
  catalogs,
  variables,
  order,
  ascending,
  onSort,
  onChanged,
  onError,
}: {
  title: string;
  note: string;
  addLabel: string;
  kind: VariableKind;
  /** What the page's Save and Discard press. */
  handle: Ref<TableHandle>;
  /** How many rows this table holds unsaved, told whenever that changes; stable, or it is told every render. */
  onPending: (count: number) => void;
  /** Enter in a row: the page's Save, which writes every table. */
  onSubmit: () => void;
  /** The plugins' types on offer, and the connections one may be told. Issue #377. */
  types: VariableTypeOffer[];
  connections: WorkspaceConnection[];
  workspaceId: string;
  catalogId: string;
  /** The workspace's catalogs, which a row may be moved to. */
  catalogs: VariableCatalog[];
  variables: Variable[];
  /**
   * Which column the list is in the order of, and which way round.
   *
   * Handed down rather than kept here: the two tables on this screen are one
   * list read twice, so an order chosen on either is the order of both - and
   * the rows are fetched by the page, which is where the order has to be known.
   */
  order: VariableOrder;
  ascending: boolean;
  onSort: (column: VariableOrder) => void;
  /**
   * Reloads the list; awaited, so a row can hold what was typed until it lands.
   *
   * @param made the variable this change created, so the page can keep it in
   *   view rather than leave it to sorting and the page size.
   */
  onChanged: (made?: Variable) => Promise<void>;
  onError: (message: string | null) => void;
}) {
  // Reveal is offered to whoever may read this workspace's secrets back, and to nobody else.
  const readsSecrets = useReadsSecrets(workspaceId);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  /**
   * What each uncovered secret turned out to hold.
   *
   * The value as well as the fact, because it is also the baseline: without it,
   * uncovering a secret would look exactly like typing a new one.
   */
  const [shown, setShown] = useState<Record<string, string>>({});
  /**
   * The rows being added, in the order they were opened.
   *
   * A list, not one row. It was one: the first "+ Add Secret" opened it, every
   * later press found it open and did nothing, and somebody who had typed one
   * secret and wanted a second read the page as broken - typing into "the new
   * row" again only renamed the first. Each row has a key of its own, because
   * none has an id until it is saved.
   *
   * `shown` is whether that row's secret is drawn in the clear. Its own flag,
   * not part of the drafts map the saved rows use, and a different decision:
   * showing a stored secret fetches it and is audited, while this value has
   * never left the page. A new row starts covered.
   */
  const [adding, setAdding] = useState<{ key: number; draft: Draft; shown: boolean }[]>([]);
  const addingKeys = useRef(0);

  function openRow() {
    const key = addingKeys.current++;
    setAdding((held) => [...held, { key, draft: { ...EMPTY }, shown: false }]);
  }

  function editRow(key: number, change: (draft: Draft) => Partial<Draft>) {
    setAdding((held) => held.map((row) => (row.key === key ? { ...row, draft: { ...row.draft, ...change(row.draft) } } : row)));
  }

  function dropRow(key: number) {
    setAdding((held) => held.filter((row) => row.key !== key));
  }
  /**
   * The refusal, kept beside the row it is about.
   *
   * It used to go up to the page, which drew it as one red line above the
   * catalog's name - five hundred pixels from the add row at the foot of the
   * table, and off the screen entirely on a list of any length. A name that
   * was already taken looked like a press that did nothing. So the row that
   * was refused says so, directly under itself, where the eye already is -
   * and only there: told to the page as well, it was drawn twice, once at the
   * top and once under the row.
   */
  const [refused, setRefused] = useState<{ id: string; message: string } | null>(null);

  function baseOf(variable: Variable): Draft {
    return draftOf(variable, shown[variable.id]);
  }

  function draftFor(variable: Variable): Draft {
    return drafts[variable.id] ?? baseOf(variable);
  }

  function edit(variable: Variable, change: Partial<Draft>) {
    setDrafts((held) => ({ ...held, [variable.id]: { ...draftFor(variable), ...change } }));
  }

  /** Whether this row holds anything not yet written down. */
  function dirty(variable: Variable): boolean {
    const draft = drafts[variable.id];
    if (draft === undefined) return false;

    const original = baseOf(variable);
    return (
      draft.name !== original.name ||
      draft.description !== original.description ||
      draft.type !== original.type ||
      draft.elementType !== original.elementType ||
      draft.customType !== original.customType ||
      JSON.stringify(draft.args) !== JSON.stringify(original.args) ||
      draft.value !== original.value
    );
  }

  /** Says under the row why it was not written; the row is where it is read, so nowhere else. */
  function refuse(id: string, cause: unknown) {
    const message = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : t('That could not be saved.');
    setRefused({ id, message });
  }

  async function run(id: string, work: () => Promise<void>) {
    onError(null);
    setRefused(null);
    try {
      await work();
    } catch (cause) {
      refuse(id, cause);
    }
  }

  /** Whether a row being added holds anything typed; an untouched blank row is not unsaved work. */
  const touched = (draft: Draft) => JSON.stringify(draft) !== JSON.stringify(EMPTY);
  const addingTyped = adding.filter((row) => touched(row.draft));
  const pendingCount = variables.filter(dirty).length + addingTyped.length;
  useEffect(() => onPending(pendingCount), [onPending, pendingCount]);
  // Nothing of this table is pending once it is gone - a catalog with none chosen draws no tables.
  useEffect(() => () => onPending(0), [onPending]);

  /** The refusal under one row, where there is one for it. */
  const refusalUnder = (id: string) =>
    refused !== null && refused.id === id ? (
      <p className={table.rowError} role="alert" data-row-error={id}>
        {refused.message}
      </p>
    ) : null;

  /**
   * Writes every changed row, then the row being added, and reads the list
   * once after. Stops at the first refusal, which is said under its row; what
   * went through before it stays written and leaves the count.
   */
  async function saveAll(): Promise<boolean> {
    const changed = variables.filter(dirty);
    const toAdd = addingTyped;
    if (changed.length === 0 && toAdd.length === 0) return true;
    onError(null);
    setRefused(null);

    const written: string[] = [];
    let made: Variable | undefined;
    let went = true;
    for (const variable of changed) {
      const draft = draftFor(variable);
      if (draft.name.trim() === '') {
        refuse(variable.id, t('Give it a name first.'));
        went = false;
        break;
      }
      try {
        await updateVariable(variable.id, {
          name: draft.name.trim(),
          description: draft.description.trim(),
          type: draft.type,
          elementType: draft.type === 'LIST' ? draft.elementType : null,
          // Empty takes the plugin type off; the server reads absent as "leave it".
          customType: draft.customType ?? '',
          typeArguments: JSON.stringify(draft.args),
          // A covered secret's box is empty whatever is stored, so only a box the
          // person can actually read may say "empty means clear it".
          value:
            kind === 'SECRET' && variable.valueSet && !(variable.id in shown) ? undefined : draft.value,
        });
        written.push(variable.id);
      } catch (cause) {
        refuse(variable.id, cause);
        went = false;
        break;
      }
    }

    // Each new row in turn, stopping at the first refusal, which is said under that row.
    const created: number[] = [];
    for (const { key, draft } of went ? toAdd : []) {
      if (draft.name.trim() === '') {
        refuse(`new:${key}`, t('Give it a name first.'));
        went = false;
        break;
      }
      try {
        made = await createVariable({
          workspaceId,
          catalogId,
          name: draft.name.trim(),
          description: draft.description.trim(),
          type: draft.type,
          kind,
          elementType: draft.type === 'LIST' ? draft.elementType : null,
          customType: draft.customType,
          typeArguments: JSON.stringify(draft.args),
          value: draft.value === '' ? undefined : draft.value,
        });
        created.push(key);
      } catch (cause) {
        refuse(`new:${key}`, cause);
        went = false;
        break;
      }
    }

    if (written.length === 0 && made === undefined) return went;
    /*
     * The list first, the drafts after.
     *
     * Dropping a draft before the reload landed put the row back on the
     * variable it still had - the old value - for as long as the query took,
     * so a save flickered through what it had just replaced. The new row is
     * handed on, so it lands where the blank one was rather than where its
     * name sorts, and is still there when the catalog is a long one.
     */
    await onChanged(made);
    const forget = (held: Record<string, unknown>) => {
      const rest = { ...held };
      for (const id of written) delete rest[id];
      return rest;
    };
    setDrafts((held) => forget(held) as Record<string, Draft>);
    /*
     * Covered again once it is saved. The draft was holding the revealed
     * text; dropping that while the row still counted as shown left a secret
     * rendered as an empty box, which reads as "the value is gone".
     */
    setShown((held) => forget(held) as Record<string, string>);
    // The rows written go; so does an untouched blank one once everything went, which would only sit there empty.
    setAdding((held) => held.filter((row) => !created.includes(row.key) && (!went || touched(row.draft))));
    return went;
  }

  function discard() {
    setDrafts({});
    setAdding([]);
    setRefused(null);
  }

  useImperativeHandle(handle, () => ({ saveAll, discard }));

  async function remove(variable: Variable) {
    if (!window.confirm(`Delete "${variable.name}"? Whatever it holds goes with it.`)) return;

    await run(variable.id, async () => {
      await deleteVariable(variable.id);
      await onChanged();
    });
  }

  async function show(variable: Variable) {
    await run(variable.id, async () => {
      const held = (await revealVariable(variable.id)) ?? '';
      setShown((current) => ({ ...current, [variable.id]: held }));
      // Into the draft as well, so the box shows it — and equal to the baseline
      // above, so looking at a secret is not mistaken for changing one.
      edit(variable, { value: held });
    });
  }

  /** Covers it again. What was typed stays; what was only revealed does not. */
  function cover(variable: Variable) {
    const typed = drafts[variable.id]?.value;
    setShown((held) => {
      const rest = { ...held };
      delete rest[variable.id];
      return rest;
    });
    if (typed !== undefined && typed === shown[variable.id]) {
      setDrafts((held) => {
        const rest = { ...held };
        delete rest[variable.id];
        return rest;
      });
    }
  }

  /** A name is what a function receives the value as, so it has to be one. */
  const nameable = (said: string) => said.replace(/[^A-Za-z0-9_]/g, '');

  /* ------------------------------------------- what a variable may be --- */

  const offerOf = (draft: Draft): VariableTypeOffer | null =>
    draft.customType === null ? null : (types.find((one) => one.key === draft.customType) ?? null);

  const typeOptions = (
    <>
      {VARIABLE_TYPES.filter((one) => one !== 'LIST').map((candidate) => (
        <option key={candidate} value={candidate}>
          {candidate.toLowerCase()}
        </option>
      ))}
      {VARIABLE_TYPES.filter((one) => one !== 'LIST').map((candidate) => (
        <option key={`LIST:${candidate}`} value={`LIST:${candidate}`}>
          {t('list of')} {candidate.toLowerCase()}s
        </option>
      ))}
      {types.length > 0 && (
        <optgroup label={t('From plugins')}>
          {types.map((offer) => (
            <option key={offer.key} value={offer.key} title={offer.description ?? undefined}>
              {offer.pluginName} {offer.name}
            </option>
          ))}
          {types.map((offer) => (
            <option key={`LIST:${offer.key}`} value={`LIST:${offer.key}`} title={offer.description ?? undefined}>
              {t('list of')} {offer.pluginName} {offer.name}s
            </option>
          ))}
        </optgroup>
      )}
    </>
  );

  /*
   * What a plugin's type is told, drawn under the value: a connection picker
   * for a connection, a box for anything else. Only where the type asks for
   * something - most do not, and a row of empty controls is a row nobody
   * asked for.
   */
  function toldFor(draft: Draft, change: (next: Partial<Draft>) => void, label: string) {
    const offer = offerOf(draft);
    if (offer === null || offer.parameters.length === 0) return null;
    return (
      <span className={typed.told} data-type-arguments={offer.key}>
        {offer.parameters.map((parameter) => {
          const held = draft.args[parameter.name] ?? '';
          const set = (value: string) => change({ args: { ...draft.args, [parameter.name]: value } });
          if (parameter.type.toLowerCase() === 'connection') {
            // The declared kind's connections, which for a kind the plugin
            // itself declares are the ones wearing its label. #363.
            const candidates = connections.filter((one) =>
              offersConnection(one, parameter.connectionType, offer.plugin),
            );
            return (
              <label key={parameter.name}>
                {t('in')}{' '}
                <Select
                  value={held}
                  aria-label={`${parameter.name} for ${label}`}
                  onChange={(picked) => set(picked)}
                >
                  <option value="">{parameter.required ? t('choose a connection') : t('the configured one')}</option>
                  {candidates.map((one) => (
                    <option key={one.id} value={one.id}>
                      {one.name}
                    </option>
                  ))}
                </Select>
              </label>
            );
          }
          return (
            <label key={parameter.name}>
              {parameter.name}{' '}
              <input value={held} aria-label={`${parameter.name} for ${label}`} onChange={(event) => set(event.target.value)} />
            </label>
          );
        })}
      </span>
    );
  }

  /*
   * The editor a value gets, decided by its type. Issue #377.
   *
   * A covered secret keeps the masked box whatever its type: a list somebody
   * cannot read is not a list they can edit. Everything else gets the control
   * its type deserves - a switch for a boolean, one row per element for a
   * list, the plugin's picker for a plugin's type.
   */
  function valueFieldFor(
    draft: Draft,
    change: (next: Partial<Draft>) => void,
    options: {
      readable: boolean;
      label: string;
      placeholder: string;
      onEnter: () => void;
      onEscape?: () => void;
      hint?: string;
      /** Covered but still typed into: a secret being written for the first time, which has nothing stored to hide. */
      typedBlind?: boolean;
    },
  ) {
    const { readable, label, placeholder, onEnter, onEscape, hint, typedBlind = false } = options;
    const offer = offerOf(draft);
    const classes = `${table.cellInput} ${table.mono}`;

    if (!readable) {
      return (
        <input
          className={classes}
          type="password"
          autoComplete="new-password"
          value={draft.value}
          readOnly={!typedBlind}
          onChange={typedBlind ? (event) => change({ value: event.target.value }) : undefined}
          onKeyDown={
            typedBlind
              ? (event) => {
                  if (event.key === 'Enter') onEnter();
                  if (event.key === 'Escape') onEscape?.();
                }
              : undefined
          }
          placeholder={placeholder}
          title={hint}
          aria-label={label}
        />
      );
    }
    if (draft.type === 'LIST') {
      return (
        <ListValueField
          className={classes}
          value={draft.value}
          onChange={(value) => change({ value })}
          elementType={draft.elementType}
          workspaceId={workspaceId}
          customType={draft.customType}
          args={draft.args}
          suggests={offer?.suggests ?? false}
          ariaLabel={label}
          onEnter={onEnter}
          onEscape={onEscape}
        />
      );
    }
    if (draft.type === 'BOOLEAN') {
      return (
        <Select
          className={classes}
          value={draft.value === 'true' || draft.value === 'false' ? draft.value : ''}
          aria-label={label}
          onChange={(picked) => change({ value: picked })}
        >
          <option value="">{placeholder}</option>
          <option value="true">true</option>
          <option value="false">false</option>
        </Select>
      );
    }
    if (offer !== null) {
      return (
        <TypedValueField
          className={classes}
          value={draft.value}
          onChange={(value) => change({ value })}
          workspaceId={workspaceId}
          type={offer.key}
          args={draft.args}
          suggests={offer.suggests}
          placeholder={placeholder}
          ariaLabel={label}
          onEnter={onEnter}
          onEscape={onEscape}
        />
      );
    }
    return (
      <input
        className={classes}
        type="text"
        autoComplete="off"
        inputMode={draft.type === 'NUMBER' ? 'decimal' : undefined}
        value={draft.value}
        placeholder={placeholder}
        aria-label={label}
        onChange={(event) => change({ value: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onEnter();
          if (event.key === 'Escape') onEscape?.();
        }}
      />
    );
  }

  return (
    <section className={table.section}>
      <header className={table.sectionHeader}>
        <div className={table.sectionTitles}>
          {/*
            Addressable, so "go to" can land on this half of the page. The id is
            the title lowercased rather than a second name handed in: two names
            for one section is one too many, and a table called Secrets that
            answered to `#credentials` would be a heading somebody could read on
            screen and still not find. Issue #361.
          */}
          <h2 id={title.toLowerCase()} className={table.sectionTitle}>{title}</h2>
          <p className={table.sectionNote}>{note}</p>
        </div>
        <button
          type="button"
          className={table.addButton}
          onClick={openRow}
        >
          {addLabel}
        </button>
      </header>

      <div className={table.table}>
        <div className={table.tableHeader}>
          {/*
            Pressable where there is something stored to order by. Issue #358.
            The Value column is not: a variable's value is a secret more often
            than not, stored encrypted and never handed back, so there is nothing
            to order the rows by.
          */}
          <ColumnHeader
            label={t('Name')}
            order="NAME"
            current={order}
            ascending={ascending}
            onSort={onSort}
            className={table.colName}
          />
          {/* Not an order the list keeps, but a heading all the same: drawn in the row's font, not the value column's. */}
          <ColumnHeader label={t('Value')} className={table.colValue} />
          <ColumnHeader
            label={t('Description')}
            order="DESCRIPTION"
            current={order}
            ascending={ascending}
            onSort={onSort}
            className={table.colDescription}
          />
          <ColumnHeader
            label={t('Type')}
            order="TYPE"
            current={order}
            ascending={ascending}
            onSort={onSort}
            className={table.colType}
          />
          <span className={table.colActions}>{t('Actions')}</span>
        </div>

        {variables.length === 0 && adding.length === 0 && <p className={table.empty}>{t('Nothing here yet.')}</p>}

        {variables.map((variable) => {
          const draft = draftFor(variable);
          // A secret with nothing stored has nothing to hide, so its box stays
          // open — otherwise a secret saved empty could never be edited again.
          const readable = kind === 'VALUE' || variable.id in shown || !variable.valueSet;
          return (
            <Fragment key={variable.id}>
            <div className={table.row}>
              <input
                className={`${table.colName} ${table.cellInput} ${table.mono}`}
                value={draft.name}
                aria-label={`Name of ${variable.name}`}
                spellCheck={false}
                readOnly={variable.syncedFrom !== null}
                title={variable.syncedFrom !== null ? keptBy(variable) : undefined}
                onChange={(event) => edit(variable, { name: nameable(event.target.value) })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') onSubmit();
                }}
              />

              <span className={`${table.colValue} ${table.valueCell}`}>
                {/*
                  A covered secret is read-only: typing into a box you cannot
                  see, into a value you cannot compare it with, is a change
                  nobody can check. The eye is the way in, and what it costs is
                  a line in the audit log — which is the honest price.
                */}
                <span className={table.valueStack}>
                  {/*
                    What Vault keeps is read here and changed there: the next
                    sync would put Vault's value back over anything typed.
                    The eye still shows it, recorded as any secret's is.
                  */}
                  {variable.sealed ? (
                    /* Nothing to type into or select: a word and what it means. */
                    <span className={`${table.sealedValue} ${table.mono}`} data-testid="variable-synced">
                      {t('Sealed')}
                      <FieldHint label={t('Sealed')}>
                        {t('This secret comes from outside Orknux - a Vault or a file mounted on the server - into a workspace the server\'s operator sealed. Orknux uses it wherever a secret is used, but nobody can see it, administrators included. Change it where it comes from.')}
                      </FieldHint>
                    </span>
                  ) : variable.syncedFrom !== null ? (
                    <input
                      className={`${table.cellInput} ${table.mono}`}
                      type={readable && variable.id in shown ? 'text' : 'password'}
                      readOnly
                      value={variable.id in shown ? draft.value : ''}
                      placeholder={variable.sealed ? t('Sealed') : variable.valueSet ? 'Hidden' : t('Not set')}
                      title={keptBy(variable)}
                      aria-label={`Value of ${variable.name}`}
                      data-testid="variable-synced"
                    />
                  ) : (
                    valueFieldFor(draft, (next) => edit(variable, next), {
                      readable,
                      label: `Value of ${variable.name}`,
                      placeholder: variable.valueSet ? 'Hidden' : t('Not set'),
                      hint: readable ? undefined : t('Show it to edit'),
                      onEnter: onSubmit,
                    })
                  )}
                  {variable.syncedFrom === null && toldFor(draft, (next) => edit(variable, next), variable.name)}
                </span>
                {/*
                  The usual eye. Uncovering fetches the secret, which the audit
                  log records; covering it again is only this screen's business,
                  so anything typed in the meantime stays.
                */}
                {kind === 'SECRET' && variable.valueSet && readsSecrets && !variable.sealed && (
                  <RevealToggle
                    shown={readable}
                    label={variable.name}
                    onToggle={() => (readable ? cover(variable) : void show(variable))}
                  />
                )}
              </span>

              <input
                className={`${table.colDescription} ${table.cellInput}`}
                value={draft.description}
                placeholder={t('What it is for')}
                aria-label={`Description of ${variable.name}`}
                readOnly={variable.syncedFrom !== null}
                title={variable.syncedFrom !== null ? keptBy(variable) : undefined}
                onChange={(event) => edit(variable, { description: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') onSubmit();
                }}
              />

              {variable.syncedFrom !== null ? (
                /* Read, not picked: the source decides what it holds, and a box with a chevron would say otherwise. */
                <span className={`${table.colType} ${table.typeCell} ${table.typeFixed} ${table.mono}`} title={keptBy(variable)} data-testid="variable-synced-type">
                  {draft.type.toLowerCase()}
                </span>
              ) : (
              <span className={`${table.colType} ${table.typeCell}`}>
                <Select
                  className={`${table.cellInput} ${table.mono}`}
                  value={choiceOf(draft)}
                  aria-label={`Type of ${variable.name}`}
                  onChange={(picked) => edit(variable, fromChoice(picked, types, draft))}
                  chevron={false}
                >
                  {typeOptions}
                </Select>
                <img src={chevronDown12Icon} alt="" width={12} height={12} />
              </span>
              )}

              <span className={table.colActions}>
                {variable.syncedFrom !== null ? (
                  <span className={table.fromVault} title={keptBy(variable)} data-testid="variable-synced-badge" data-source={variable.syncedFrom}>
                    <img src={variable.sealed ? lockIcon : keyIcon} alt="" width={14} height={14} />
                    {variable.sealed ? t('Sealed') : variable.syncedFrom === 'VAULT' ? t('Vault') : t('External')}
                  </span>
                ) : (
                <>
                <MoveToCatalog
                  name={variable.name}
                  catalogs={catalogs}
                  currentCatalogId={catalogId}
                  className={styles.iconButton}
                  move={(target) => updateVariable(variable.id, { catalogId: target })}
                  onMoved={() => onChanged()}
                />
                <button
                  type="button"
                  className={styles.iconButton}
                  onClick={() => void remove(variable)}
                  aria-label={`Delete ${variable.name}`}
                  title={t('Delete')}
                >
                  <img src={trashIcon} alt="" width={16} height={16} />
                </button>
                </>
                )}
              </span>
            </div>
            {refusalUnder(variable.id)}
            </Fragment>
          );
        })}

        {adding.map(({ key, draft: row, shown: rowShown }) => (
          <Fragment key={key}>
          <div className={`${table.row} ${table.addRow}`}>
            <input
              className={`${table.colName} ${table.cellInput} ${table.mono}`}
              value={row.name}
              placeholder="new_name"
              aria-label={`New ${kind === 'VALUE' ? 'value' : 'secret'} name`}
              spellCheck={false}
              autoFocus
              onChange={(event) => { const name = nameable(event.target.value); editRow(key, () => ({ name })); }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') onSubmit();
                if (event.key === 'Escape') dropRow(key);
              }}
            />
            <span className={`${table.colValue} ${table.valueCell}`}>
              <span className={table.valueStack}>
                {valueFieldFor(row, (next) => editRow(key, () => next), {
                  readable: kind === 'VALUE' || rowShown,
                  // Typed into while covered: the eye is for checking a paste, not a gate in front of the box.
                  typedBlind: true,
                  label: t('New value'),
                  placeholder: t('Value'),
                  onEnter: onSubmit,
                  onEscape: () => dropRow(key),
                })}
                {toldFor(row, (next) => editRow(key, () => next), t('the new one'))}
              </span>
              {/*
                The same eye the saved rows have, and here it costs nothing: this
                value has not been stored yet, so showing it fetches nothing and
                there is nothing to write in the audit log. Somebody pasting a key
                they cannot read has no way to catch the paste that went wrong.
              */}
              {kind === 'SECRET' && (
                <RevealToggle
                  shown={rowShown}
                  label={t('the new secret')}
                  onToggle={() => setAdding((held) => held.map((one) => (one.key === key ? { ...one, shown: !one.shown } : one)))}
                />
              )}
            </span>
            <input
              className={`${table.colDescription} ${table.cellInput}`}
              value={row.description}
              placeholder={t('What it is for')}
              aria-label={t('New description')}
              onChange={(event) => { const description = event.target.value; editRow(key, () => ({ description })); }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') onSubmit();
                if (event.key === 'Escape') dropRow(key);
              }}
            />
            <span className={`${table.colType} ${table.typeCell}`}>
              <Select
                className={`${table.cellInput} ${table.mono}`}
                value={choiceOf(row)}
                aria-label={t('New type')}
                onChange={(picked) => editRow(key, (current) => fromChoice(picked, types, current))}
                chevron={false}
              >
                {typeOptions}
              </Select>
              <img src={chevronDown12Icon} alt="" width={12} height={12} />
            </span>
            <span className={table.colActions}>
              <button
                type="button"
                className={styles.iconButton}
                onClick={() => dropRow(key)}
                aria-label={t('Discard this row')}
                title={t('Discard')}
              >
                <img src={trashIcon} alt="" width={16} height={16} />
              </button>
            </span>
          </div>
          {refusalUnder(`new:${key}`)}
          </Fragment>
        ))}
      </div>
    </section>
  );
}
