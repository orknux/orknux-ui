import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { ProviderLogo } from '../../components/ProviderLogo';
import { exportModels, exportProvider, fetchModels, fetchProviders, importModels, modelKindLabel, providerStatusLabel, providerTypeLabel, publishModelTemplate, sealedKeys, setModelEnabled } from '../../api/models';
import { ExportProviderDialog } from '../../components/ExportProviderDialog';
import { ImportPasswordDialog } from '../../components/ImportPasswordDialog';
import type { Model, ModelImport, ModelProvider, ProviderStatus } from '../../api/models';
import { createAgentForModel } from '../../api/agents';
import type { SessionUser } from '../../api/session';
import downloadIcon from '../../assets/download.svg';
import settingsIcon from '../../assets/settings-14.svg';
import userPlusIcon from '../../assets/user-plus.svg';
import toggleOffIcon from '../../assets/toggle-off.svg';
import toggleOnIcon from '../../assets/toggle-on.svg';
import { AppShell } from '../../components/AppShell';
import { unlessControl } from '../../components/rowOpens';
import { ColumnHeader } from '../../components/ColumnHeader';
import { FilterSelect } from '../../components/FilterSelect';
import { Loader } from '../../components/Loader';
import { ModelDialog } from '../../components/ModelDialog';
import { ModelTemplatesDialog } from '../../components/ModelTemplatesDialog';
import { CompactPagination } from '../../components/CompactPagination';
import { SearchBox, SearchRow } from '../../components/SearchBox';
import { useSearch } from '../../components/useSearch';
import { PAGE_SIZES, usePageSize } from '../../components/pageSize';
import { ordered, useTableSort } from '../../components/tableSort';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { shellUser } from '../../session/user';
import styles from './WorkspaceModelsPage.module.css';
import { DuplicateButton, SaveAsTemplateButton } from '../../components/ComponentTransfer';
import { duplicateModel, duplicateModelProvider } from '../../api/transfer';
import { t, tf } from '../../i18n';

export interface WorkspaceModelsPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/** Green once a check reached the provider, red when one failed, grey until then. */
function statusDot(status: ProviderStatus): string {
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
 * What each of the two tables on this screen can be put in the order of.
 *
 * Two unions rather than one: a provider has an endpoint and a model has a kind,
 * and a single list of column names would offer each table the other's.
 */
type ProviderColumn = 'NAME' | 'TYPE' | 'ENDPOINT' | 'STATUS';
type ModelColumn = 'NAME' | 'PROVIDER' | 'KIND' | 'STATUS';

export function WorkspaceModelsPage({ session, onSignOut }: WorkspaceModelsPageProps) {
  const { workspaceId = '' } = useParams();
  const navigate = useNavigate();

  const [providers, setProviders] = useState<ModelProvider[] | null>(null);
  const [models, setModels] = useState<Model[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addingModel, setAddingModel] = useState(false);
  /*
   * `?add=model` opens Add Model as the page arrives - the agent form's link
   * to make one lands here. Once the providers are known, since a model needs
   * one; then the question is taken off the address so a reload asks nothing.
   */
  const [asked, setAsked] = useSearchParams();
  useEffect(() => {
    if (asked.get('add') !== 'model' || providers === null) return;
    if (providers.length > 0) setAddingModel(true);
    setAsked((was) => {
      const next = new URLSearchParams(was);
      next.delete('add');
      return next;
    }, { replace: true });
  }, [asked, providers, setAsked]);
  /** Which model an agent is being made on, so the row cannot be pressed twice. */
  const [makingAgentOn, setMakingAgentOn] = useState<string | null>(null);

  /*
   * Both lists are narrowed and paged here rather than by the server.
   *
   * That is honest on this page and would not be on the others: these two
   * queries answer with the whole list, so what is in the browser *is* the
   * population. Nothing can be hiding on a page that was never fetched, which
   * is the one thing that makes a client-side sieve a lie elsewhere.
   *
   * A search each, because they are two lists and somebody looking for a model
   * is not looking for a provider.
   */
  const [providerTyped, setProviderTyped, providerAsked] = useSearch();
  const [modelTyped, setModelTyped, modelAsked] = useSearch();
  const [providerPage, setProviderPage] = useState(1);
  const [modelPage, setModelPage] = useState(1);
  const [providerSize, setProviderSize] = usePageSize('providers');
  const [modelSize, setModelSize] = usePageSize('models');

  // A new search is a new list, so each goes back to its own first page.
  useEffect(() => setProviderPage(1), [providerAsked]);
  useEffect(() => setModelPage(1), [modelAsked]);

  /*
   * Each table has its own order. Issue #358. They are two lists - providers and
   * the models those providers serve - and somebody reading the models by kind
   * has not said anything about how the providers above should be arranged.
   *
   * Ordered here rather than by the server because both arrive whole: these are
   * short lists, and the page is doing the paging, so ordering the rows it holds
   * is ordering all of them.
   */
  const [providerOrder, providerAscending, sortProviders] = useTableSort<ProviderColumn>(
    'model-providers',
    'NAME',
  );
  const [modelOrder, modelAscending, sortModels] = useTableSort<ModelColumn>('models', 'NAME');

  /** One kind of provider, or every kind; one kind of model, or every kind. */
  const [providerType, setProviderType] = useState('');
  const [modelKind, setModelKind] = useState('');
  /** One provider's models, or every provider's. */
  const [modelProvider, setModelProvider] = useState('');
  // A narrower list starts again at its first page, as a new search does.
  useEffect(() => setModelPage(1), [modelKind, modelProvider]);

  /** A provider is found by its name or by where it points, among those of the chosen type. */
  const matchingProviders = useMemo(() => {
    const looking = providerAsked.trim().toLowerCase();
    if (providers === null) return null;
    const ofType = providerType === '' ? providers : providers.filter((held) => held.type === providerType);
    if (looking === '') return ofType;
    return ofType.filter(
      (held) =>
        held.name.toLowerCase().includes(looking) ||
        held.endpoint.toLowerCase().includes(looking),
    );
  }, [providers, providerAsked, providerType]);

  /* Only the kinds this workspace has: a menu offering kinds nobody set up is a menu of empty answers. */
  const providerTypes = useMemo(
    () => [...new Set((providers ?? []).map((held) => held.type))]
      .map((type) => ({ value: type, label: providerTypeLabel(type) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    [providers],
  );
  /** Each provider's type by id, for the logo beside a model's provider. */
  const typeOfProvider = useMemo(() => new Map((providers ?? []).map((held) => [held.id, held.type])), [providers]);

  /* The providers that have a model here, by name; one with none would filter to an empty table. */
  const modelProviders = useMemo(
    () => [...new Map((models ?? []).map((held) => [held.providerId, held.providerName])).entries()]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    [models],
  );
  const modelKinds = useMemo(
    () => [...new Set((models ?? []).map((held) => held.kind))]
      .map((kind) => ({ value: kind, label: modelKindLabel(kind) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    [models],
  );

  /**
   * A model is found by the name somebody gave it, by the id the provider knows
   * it as, or by whose it is - which are the three things the row shows.
   */
  const matchingModels = useMemo(() => {
    const looking = modelAsked.trim().toLowerCase();
    if (models === null) return null;
    const ofKind = models.filter(
      (held) => (modelKind === '' || held.kind === modelKind) && (modelProvider === '' || held.providerId === modelProvider),
    );
    if (looking === '') return ofKind;
    return ofKind.filter(
      (held) =>
        held.name.toLowerCase().includes(looking) ||
        held.modelId.toLowerCase().includes(looking) ||
        held.providerName.toLowerCase().includes(looking),
    );
  }, [models, modelAsked, modelKind, modelProvider]);

  /** The slice of an already-filtered list that belongs on the page being shown. */
  function slice<T>(all: T[] | null, page: number, size: number): T[] | null {
    if (all === null) return null;
    const from = (page - 1) * size;
    return all.slice(from, from + size);
  }

  /** What each column holds for a provider, for the order a heading asks for. */
  const providerKey = (held: ModelProvider) => {
    if (providerOrder === 'TYPE') return providerTypeLabel(held.type);
    if (providerOrder === 'ENDPOINT') return held.endpoint;
    if (providerOrder === 'STATUS') return held.status;
    return held.name;
  };

  /** And for a model. Provider is the name drawn, not the id behind it. */
  const modelKey = (held: Model) => {
    if (modelOrder === 'PROVIDER') return held.providerName;
    if (modelOrder === 'KIND') return held.kind;
    if (modelOrder === 'STATUS') return held.enabled;
    return held.name;
  };

  const arrangedProviders =
    matchingProviders === null
      ? null
      : ordered(matchingProviders, providerKey, providerAscending, (held) => held.name);
  const arrangedModels =
    matchingModels === null ? null : ordered(matchingModels, modelKey, modelAscending, (held) => held.name);

  const shownProviders = slice<ModelProvider>(arrangedProviders, providerPage, providerSize);
  const shownModels = slice<Model>(arrangedModels, modelPage, modelSize);

  const importRef = useRef<HTMLInputElement>(null);
  /**
   * What the last export or import said, in a line under the heading of the
   * card it was asked from: a provider's file is read from the Providers card
   * as much as from the models one, and the answer belongs where the button was.
   */
  const [transferNote, setTransferNote] = useState<{ error: boolean; text: string; card: 'providers' | 'models' } | null>(null);
  const [transferCard, setTransferCard] = useState<'providers' | 'models'>('models');

  /** The models the search and the type filter show - every page of them - as one file. */
  async function exportShown() {
    setTransferNote(null);
    try {
      await exportModels(workspaceId, (arrangedModels ?? []).map((model) => model.id));
    } catch (cause) {
      setTransferNote({ error: true, text: cause instanceof Error ? cause.message : t('Could not export the models.'), card: 'models' });
    }
  }

  /** Whether the Use a template dialog is open. */
  const [templating, setTemplating] = useState(false);

  /** What an import or a used template brought, in the line under the heading. */
  function noteImported(done: ModelImport, card: 'providers' | 'models' = 'models') {
    const parts = [tf('{count} models added', { count: done.models.length })];
    if (done.providers.length > 0) parts.unshift(tf('{count} providers added', { count: done.providers.length }));
    if (done.skipped.length > 0) parts.push(tf('{count} already here', { count: done.skipped.length }));
    if ((done.keyed ?? []).length > 0) parts.push(tf('key set for {providers}', { providers: (done.keyed ?? []).join(', ') }));
    if (done.needsKey.length > 0) parts.push(tf('add a key to {providers}', { providers: done.needsKey.join(', ') }));
    setTransferNote({ error: false, text: parts.join(' · '), card });
  }

  /** A provider whose Export was pressed, asked what its file holds; an administrator's alone, since only they may take its key. */
  const [exporting, setExporting] = useState<{ id: string; name: string } | null>(null);
  /**
   * Chosen files holding sealed keys, each waiting in turn for the password
   * that opens it: several files can be picked at once, and each sealed one is
   * asked about by name.
   */
  const [sealedFiles, setSealedFiles] = useState<{ name: string; content: string }[]>([]);
  const sealedFile = sealedFiles[0] ?? null;
  /** What the files of one pick brought between them, so the note under the heading sums them. */
  const picked = useRef<{ done: ModelImport; failed: string[] } | null>(null);

  function exportOne(provider: { id: string; name: string }, password?: string) {
    setTransferNote(null);
    exportProvider(workspaceId, provider, password).catch((cause: unknown) =>
      setTransferNote({ error: true, text: cause instanceof Error ? cause.message : t('Could not export the provider.'), card: 'providers' }));
  }

  /** Adds what one file brought to the pick's total, and says the total. */
  function tally(done: ModelImport | null, failedName: string | null) {
    const sum = picked.current ?? { done: { providers: [], needsKey: [], models: [], skipped: [], keyed: [] }, failed: [] };
    if (done !== null) {
      sum.done = {
        providers: [...sum.done.providers, ...done.providers],
        needsKey: [...sum.done.needsKey, ...done.needsKey],
        models: [...sum.done.models, ...done.models],
        skipped: [...sum.done.skipped, ...done.skipped],
        keyed: [...(sum.done.keyed ?? []), ...(done.keyed ?? [])],
      };
    }
    if (failedName !== null) sum.failed.push(failedName);
    picked.current = sum;
    noteImported(sum.done, transferCard);
    if (sum.failed.length > 0) {
      setTransferNote((was) => ({ error: true, text: `${was?.text ?? ''}${was?.text ? ' · ' : ''}${tf('not imported: {files}', { files: sum.failed.join(', ') })}`, card: transferCard }));
    }
  }

  async function importFiles(files: File[]) {
    setTransferNote(null);
    picked.current = null;
    const sealed: { name: string; content: string }[] = [];
    for (const file of files) {
      const content = await file.text().catch(() => null);
      if (content === null) {
        tally(null, file.name);
        continue;
      }
      if (sealedKeys(content)) sealed.push({ name: file.name, content });
      else await importContent(content, undefined, file.name);
    }
    if (sealed.length > 0) setSealedFiles(sealed);
    load();
  }

  async function importContent(content: string, password: string | undefined, name: string) {
    try {
      tally(await importModels(workspaceId, content, password), null);
    } catch (cause) {
      const why = cause instanceof Error ? cause.message : t('Could not import the models.');
      tally(null, `${name} (${why})`);
    }
  }

  const load = useCallback(() => {
    if (workspaceId === '') return;
    setError(null);
    Promise.all([fetchProviders(workspaceId), fetchModels(workspaceId)])
      .then(([loadedProviders, loadedModels]) => {
        setProviders(loadedProviders);
        setModels(loadedModels);
      })
      .catch((cause: unknown) => {
        setProviders(null);
        setModels(null);
        setError(cause instanceof Error ? cause.message : t('Could not load the models.'));
      });
  }, [workspaceId]);

  useEffect(load, [load]);

  async function toggle(model: Model) {
    try {
      await setModelEnabled(model.id, !model.enabled);
      load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not change the model.'));
    }
  }

  /**
   * Makes an agent on this model and goes to it.
   *
   * The short way to find out whether a model that was just added actually
   * works. It used to be shorter: open a chat, pick the model, type. Issue #295
   * took the bare model away, and the path that replaced it — build an agent by
   * hand, name it, choose its model, save it, chat to it — was long enough that
   * it was worth one press instead.
   *
   * It lands on the agent's page rather than in a chat. What was made is an
   * agent, its name was derived rather than chosen, and it has been granted
   * nothing — all three are things to look at before talking to it. A chat
   * would also mean a new conversation in the sidebar every time somebody
   * checked a model, which is litter nobody asked for.
   */
  async function makeAgent(model: Model) {
    if (makingAgentOn !== null) return;
    setMakingAgentOn(model.id);
    setError(null);
    try {
      const made = await createAgentForModel(model.id);
      navigate(`/workspace/${workspaceId}/agents/${made.id}/settings`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not make an agent on that model.'));
      setMakingAgentOn(null);
    }
  }

  return (
    <AppShell
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
    >
      <header className={styles.contentHeader}>
        <h1 className={styles.title}>{t('Models')}</h1>
        <p className={styles.subtitle}>
          {t('Manage LLM providers and available models for your workspace')}
        </p>
      </header>

      {error !== null && (
        <p className={styles.pageError} role="alert">
          {error}
        </p>
      )}

      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <h2 id="providers" className={styles.cardTitle}>{t('Providers')}</h2>
          {/* A provider's download button saves a models file; this reads one back, the same as the models card's Import. */}
          <span className={styles.transferButtons}>
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => {
                setTransferCard('providers');
                importRef.current?.click();
              }}
              title={t('Add providers and their models from an exported file')}
              data-testid="providers-import"
            >
              {t('Import')}
            </button>
          </span>
          <Link className={styles.addButton} to={`/workspace/${workspaceId}/models/providers/new`}>
            {t('+ Add Provider')}
          </Link>
        </div>
        {transferNote?.card === 'providers' && (
          <p className={transferNote.error ? styles.transferError : styles.transferNote} role="status" data-testid="providers-transfer-note">
            {transferNote.text}
          </p>
        )}
        <SearchRow inset>
          <SearchBox
            value={providerTyped}
            onChange={setProviderTyped}
            placeholder={t('Search providers...')}
            label={t('Search providers')}
          />
          <FilterSelect
            label={t('Type')}
            value={providerType}
            onChange={setProviderType}
            all={t('All types')}
            options={providerTypes}
            testId="provider-type-filter"
          />
        </SearchRow>

        <div className={styles.tableHeader}>
          {/* Pressable, all three of them: nothing on this row is derived. Issue #358. */}
          <ColumnHeader
            label={t('Provider')}
            order="NAME"
            current={providerOrder}
            ascending={providerAscending}
            onSort={sortProviders}
            className={styles.colProvider}
          />
          <ColumnHeader
            label={t('Type')}
            order="TYPE"
            current={providerOrder}
            ascending={providerAscending}
            onSort={sortProviders}
            className={styles.colKind}
          />
          <ColumnHeader
            label={t('API Endpoint')}
            order="ENDPOINT"
            current={providerOrder}
            ascending={providerAscending}
            onSort={sortProviders}
            className={styles.colGrow}
          />
          <ColumnHeader
            label={t('Status')}
            order="STATUS"
            current={providerOrder}
            ascending={providerAscending}
            onSort={sortProviders}
            className={styles.colStatus}
          />
          <span className={styles.colActions}>{t('Actions')}</span>
        </div>

        {providers === null && error === null && <p className={styles.notice}><Loader /></p>}
        {providers?.length === 0 && <p className={styles.notice}>{t('No providers yet.')}</p>}
        {providers !== null && providers.length > 0 && arrangedProviders?.length === 0 && (
          <p className={styles.notice}>{t('No provider matches what you typed.')}</p>
        )}

        {shownProviders?.map((provider) => (
          // The whole row opens it, the way a connection's row does on
          // Integrations: a cog at the far right is a small target for the only
          // thing anybody wants from a row. The name is a real link, so the row
          // is reachable by keyboard and announced as somewhere to go — the
          // click on the row is a wider target for the mouse and nothing more.
          <div
            key={provider.id}
            className={`${styles.row} ${styles.rowOpens}`}
            onClick={unlessControl(() => navigate(`/workspace/${workspaceId}/models/providers/${provider.id}`))}
          >
            <span className={`${styles.colProvider} ${styles.providerName}`}>
              <span className={styles.withLogo}>
                <ProviderLogo type={provider.type} />
                <Link
                  className={styles.openName}
                  to={`/workspace/${workspaceId}/models/providers/${provider.id}`}
                >
                  {provider.name}
                </Link>
              </span>
              {/*
                Where this provider's key comes from, where that is not "its
                own" - which is the state of the thing being looked at rather
                than an explanation of it, so it is printed.

                The broken one is said in words about the secret and says the
                endpoint is not the problem, because a provider that has lost
                its credential fails a check exactly the way an unreachable one
                does, and the row is where that gets read as an address to go
                and fix. That is issue #211 in its other clothes.
              */}
              {provider.secretVariableMissing ? (
                <span className={styles.secretGone} data-secret-missing="">
                  {t('Its workspace secret is gone — not its endpoint')}
                </span>
              ) : provider.secretVariableName !== null ? (
                <span className={styles.secretFrom} data-secret-variable="">
                  Reads {provider.secretVariableName} · {provider.secretVariableCatalog}
                </span>
              ) : null}
            </span>
            <span className={styles.colKind} data-provider-type={provider.type}>{providerTypeLabel(provider.type)}</span>
            <span className={`${styles.colGrow} ${styles.endpoint}`}>{provider.endpoint}</span>
            <span className={styles.colStatus}>
              <span
                className={`${styles.dot} ${statusDot(provider.status)}`}
                aria-hidden="true"
                title={provider.lastCheckMessage ?? undefined}
              />
              {providerStatusLabel(provider.status)}
            </span>
            <span className={styles.colActions}>
              {/* In its own span so a press copies rather than also opening the row. */}
              <span onClick={(event) => event.stopPropagation()}>
                <DuplicateButton
                  name={provider.name}
                  className={styles.rowAction}
                  run={() => duplicateModelProvider(provider.id).then((made) => made.name)}
                  onDone={() => load()}
                />
              </span>
              <button
                type="button"
                className={styles.rowAction}
                aria-label={tf('Export {name}', { name: provider.name })}
                title={tf('Export {name}', { name: provider.name })}
                data-testid="provider-export"
                onClick={(event) => {
                  event.stopPropagation();
                  // An administrator is asked whether the key goes too; anybody else gets the file without one, as before.
                  if (session.admin) setExporting({ id: provider.id, name: provider.name });
                  else exportOne(provider);
                }}
              >
                <img src={downloadIcon} alt="" width={14} height={14} />
              </button>
              <Link
                className={styles.rowAction}
                to={`/workspace/${workspaceId}/models/providers/${provider.id}`}
                aria-label={`Settings for ${provider.name}`}
                title={`Settings for ${provider.name}`}
                onClick={(event) => event.stopPropagation()}
              >
                <img src={settingsIcon} alt="" width={14} height={14} />
              </Link>
            </span>
          </div>
        ))}

        {/*
          Shown whenever there is anything, not only when there is more than
          one page: it carries the page-size control as well as the numbers, so
          gating it on a page count takes away the control that had just been
          used.
        */}
        {matchingProviders !== null && matchingProviders.length > 0 && (
          <CompactPagination
            page={providerPage}
            pageSize={providerSize}
            totalItems={matchingProviders.length}
            unit={t('providers')}
            onPageChange={setProviderPage}
            pageSizes={PAGE_SIZES}
            onPageSizeChange={setProviderSize}
          />
        )}
      </section>

      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <h2 id="models" className={styles.cardTitle}>{t('Available Models')}</h2>
          {/* What the list shows goes out as a file, with its providers and without their keys; a file of them comes in. */}
          <span className={styles.transferButtons}>
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => {
                setTransferCard('models');
                importRef.current?.click();
              }}
              title={t('Add models and their providers from a models file')}
              data-testid="models-import"
            >
              {t('Import')}
            </button>
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              multiple
              hidden
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = '';
                if (files.length > 0) void importFiles(files);
              }}
              data-testid="models-import-file"
            />
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => void exportShown()}
              disabled={(arrangedModels ?? []).length === 0}
              title={t('Save the models listed below, with their providers and without any key, as a file')}
              data-testid="models-export"
            >
              {t('Export')}
            </button>
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => setTemplating(true)}
              title={t('Add models and their providers from a template')}
              data-testid="models-use-template"
            >
              {t('Use a template')}
            </button>
          </span>
          {/* A model belongs to a provider, so there is nothing to add without one. */}
          <button
            type="button"
            className={styles.addButton}
            onClick={() => setAddingModel(true)}
            disabled={providers === null || providers.length === 0}
          >{t('+ Add Model')}</button>
        </div>
        <ExportProviderDialog
          provider={exporting}
          onClose={() => setExporting(null)}
          onExport={(password) => {
            const provider = exporting;
            setExporting(null);
            if (provider !== null) exportOne(provider, password);
          }}
        />
        <ImportPasswordDialog
          key={sealedFile?.name ?? 'none'}
          open={sealedFile !== null}
          fileName={sealedFile?.name}
          onCancel={() => setSealedFiles((waiting) => waiting.slice(1))}
          onImport={(password) => {
            const file = sealedFile;
            setSealedFiles((waiting) => waiting.slice(1));
            if (file !== null) void importContent(file.content, password, file.name).then(load);
          }}
        />
        <ModelTemplatesDialog
          workspaceId={workspaceId}
          open={templating}
          onClose={() => setTemplating(false)}
          onUsed={(done) => {
            setTemplating(false);
            noteImported(done);
            load();
          }}
        />
        {transferNote?.card === 'models' && (
          <p className={transferNote.error ? styles.transferError : styles.transferNote} role="status" data-testid="models-transfer-note">
            {transferNote.text}
          </p>
        )}
        <SearchRow inset>
          <SearchBox
            value={modelTyped}
            onChange={setModelTyped}
            placeholder={t('Search models...')}
            label={t('Search models')}
          />
          <FilterSelect
            label={t('Type')}
            value={modelKind}
            onChange={setModelKind}
            all={t('All types')}
            options={modelKinds}
            testId="model-kind-filter"
          />
          <FilterSelect
            label={t('Provider')}
            value={modelProvider}
            onChange={setModelProvider}
            all={t('All providers')}
            options={modelProviders}
            testId="model-provider-filter"
          />
        </SearchRow>

        <div className={styles.tableHeader}>
          <ColumnHeader
            label={t('Model')}
            order="NAME"
            current={modelOrder}
            ascending={modelAscending}
            onSort={sortModels}
            className={styles.colModel}
          />
          <ColumnHeader
            label={t('Provider')}
            order="PROVIDER"
            current={modelOrder}
            ascending={modelAscending}
            onSort={sortModels}
            className={styles.colProviderName}
          />
          <ColumnHeader
            label={t('Type')}
            order="KIND"
            current={modelOrder}
            ascending={modelAscending}
            onSort={sortModels}
            className={styles.colKind}
          />
          <ColumnHeader
            label={t('Status')}
            order="STATUS"
            current={modelOrder}
            ascending={modelAscending}
            onSort={sortModels}
            className={styles.colToggle}
          />
          <span className={styles.colGrow} />
          <span className={styles.colActions}>{t('Actions')}</span>
        </div>

        {models === null && error === null && <p className={styles.notice}><Loader /></p>}
        {models?.length === 0 && (
          <p className={styles.notice}>
            {providers?.length === 0
              ? t('Add a provider first; models belong to one.')
              : t('No models yet.')}
          </p>
        )}
        {models !== null && models.length > 0 && arrangedModels?.length === 0 && (
          <p className={styles.notice}>{t('No model matches what you typed.')}</p>
        )}

        {shownModels?.map((model) => (
          // As above. Both lists on this page behave the same way; a page where
          // half the rows open and half do not is worse than neither.
          <div
            key={model.id}
            className={`${styles.row} ${styles.rowOpens}`}
            onClick={unlessControl(() => navigate(`/workspace/${workspaceId}/models/${model.id}`))}
          >
            <Link className={`${styles.colModel} ${styles.openName}`} to={`/workspace/${workspaceId}/models/${model.id}`}>
              {model.name}
            </Link>
            <span className={`${styles.colProviderName} ${styles.providerCell} ${styles.withLogo}`} data-model-provider={model.providerId}>
              <ProviderLogo type={typeOfProvider.get(model.providerId)} />
              {model.providerName}
            </span>
            {/* What it is for: a chat model and a transcription one are chosen in
                different places, and the list is where that is checked. */}
            <span className={`${styles.colKind} ${styles.providerCell}`} data-model-kind={model.kind}>{modelKindLabel(model.kind)}</span>
            <span className={styles.colToggle}>
              <button
                type="button"
                className={styles.toggle}
                /*
                 * The switch stops the click reaching the row, which would
                 * otherwise open the model's page from under the finger that
                 * only meant to turn it off.
                 */
                onClick={(event) => {
                  event.stopPropagation();
                  void toggle(model);
                }}
                role="switch"
                aria-checked={model.enabled}
                aria-label={`${model.enabled ? 'Deactivate' : 'Activate'} ${model.name}`}
                title={model.enabled ? 'Deactivate' : 'Activate'}
              >
                <img src={model.enabled ? toggleOnIcon : toggleOffIcon} alt="" width={36} height={20} data-keeps-colour />
              </button>
              <span className={styles.toggleLabel}>{model.enabled ? 'Active' : 'Inactive'}</span>
            </span>
            <span className={styles.colGrow} />
            <span className={styles.colActions}>
              {/*
                Only on a model that could hold a conversation. An agent on a
                transcription model is an agent that fails on its first message,
                and the server refuses one — a button that is there to be
                refused is a worse button than one that is not there.
              */}
              {model.kind === 'CHAT' && (
                <button
                  type="button"
                  className={styles.rowAction}
                  disabled={makingAgentOn !== null}
                  aria-label={`Make an agent on ${model.name}`}
                  title={t('Make an agent on this model')}
                  onClick={(event) => {
                    event.stopPropagation();
                    void makeAgent(model);
                  }}
                >
                  <img src={userPlusIcon} alt="" width={14} height={14} />
                </button>
              )}
              {/* In its own span so a press copies rather than also opening the row. */}
              <span onClick={(event) => event.stopPropagation()}>
                <DuplicateButton
                  name={model.name}
                  className={styles.rowAction}
                  run={() => duplicateModel(model.id).then((made) => made.name)}
                  onDone={() => load()}
                />
              </span>
              {/* As every other component's row makes one: this model, with its provider and without its key. */}
              <span onClick={(event) => event.stopPropagation()}>
                <SaveAsTemplateButton
                  workspaceId={workspaceId}
                  id={model.id}
                  name={model.name}
                  className={styles.rowAction}
                  canPublish={session.admin}
                  save={(input) => publishModelTemplate(workspaceId, [model.id], input.name, input.description, input.replace)}
                />
              </span>
              <Link
                className={styles.rowAction}
                to={`/workspace/${workspaceId}/models/${model.id}`}
                aria-label={`Settings for ${model.name}`}
                title={`Settings for ${model.name}`}
                onClick={(event) => event.stopPropagation()}
              >
                <img src={settingsIcon} alt="" width={14} height={14} />
              </Link>
            </span>
          </div>
        ))}

        {matchingModels !== null && matchingModels.length > 0 && (
          <CompactPagination
            page={modelPage}
            pageSize={modelSize}
            totalItems={matchingModels.length}
            unit={t('models')}
            onPageChange={setModelPage}
            pageSizes={PAGE_SIZES}
            onPageSizeChange={setModelSize}
          />
        )}
      </section>

      <ModelDialog
        open={addingModel}
        workspaceId={workspaceId}
        providers={providers ?? []}
        onClose={() => setAddingModel(false)}
        onCreated={() => {
          setAddingModel(false);
          load();
        }}
      />
    </AppShell>
  );
}
