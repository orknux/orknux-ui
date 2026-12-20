import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { tokenCount } from '../../api/chat';
import { ApiError } from '../../api/client';
import { providerTypeLabel } from '../../api/models';
import type { ProviderType } from '../../api/models';
import { fetchModelUsageReport, fetchUsageSeries, fetchUsageTracking, shortTokens } from '../../api/usage';
import type { ModelUsageOrder, ModelUsageReport as Report, ModelUsageRow, UsageDay, UsageFilter, UsageTracking } from '../../api/usage';
import { fetchWorkspaces } from '../../api/workspaces';
import type { Workspace } from '../../api/workspaces';
import { ColumnHeader } from '../../components/ColumnHeader';
import { CompactPagination } from '../../components/CompactPagination';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { SearchBox } from '../../components/SearchBox';
import { useTableSort } from '../../components/tableSort';
import { useSearch } from '../../components/useSearch';
import { t, tf } from '../../i18n';
import styles from './AdminReportsPage.module.css';
import { RecordingOff } from './RecordingOff';
import { Picker, ReportExport, Tile, costOf, dayOf, everyPage, formatDate } from './reportParts';
import { UsageReportChart } from './UsageReportChart';

const PAGE_SIZE = 25;
const PAGE_SIZES = [10, 25, 50];

/** The refusals that are about the pattern typed, and so are said under its box rather than over the report. */
const PATTERN_REFUSALS = new Set(['ModelPatternInvalid', 'ModelPatternTooSlow']);

function patternRefusal(cause: unknown): string | null {
  return cause instanceof ApiError && cause.code !== undefined && PATTERN_REFUSALS.has(cause.code) ? cause.message : null;
}

/**
 * Admin > Reports > Models: the same ledger as Usage, by the model each call
 * went to rather than the person who prompted it.
 *
 * The models are narrowed by a regular expression over each one's name and
 * model id - `gpt-4o|claude`, `^local` - which the server applies, to the
 * totals and the chart as much as the table. A pattern it cannot use is said
 * under the box, and what was drawn for the last one it could stays: a
 * half-typed `(` is a moment of typing, not a reason to empty the screen.
 */
export function ModelUsageReportView() {
  const [tracking, setTracking] = useState<UsageTracking | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [days, setDays] = useState(30);
  const [workspaceId, setWorkspaceId] = useState('');
  const [typed, setTyped, pattern] = useSearch();
  const [order, ascending, sortBy] = useTableSort<ModelUsageOrder>('model-usage-report', 'TOKENS', false, [
    'TOKENS', 'CALLS', 'SESSIONS', 'PEOPLE', 'INPUT', 'CACHED', 'OUTPUT', 'COST', 'LAST_USED',
  ]);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(PAGE_SIZE);
  const [report, setReport] = useState<Report | null>(null);
  const [series, setSeries] = useState<UsageDay[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [patternError, setPatternError] = useState<string | null>(null);

  useEffect(() => {
    fetchUsageTracking()
      .then(setTracking)
      .catch(() => setTracking(null));
    fetchWorkspaces(0, 200)
      .then((held) => setWorkspaces(held.content))
      .catch(() => setWorkspaces([]));
  }, []);

  const filter: UsageFilter = {
    from: dayOf(new Date(Date.now() - (days - 1) * 86_400_000)),
    to: dayOf(new Date()),
    workspaceId: workspaceId || undefined,
    modelPattern: pattern.trim() || undefined,
  };
  const filterKey = JSON.stringify(filter);

  useEffect(() => setPage(1), [days, workspaceId, pattern, order, ascending]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    fetchModelUsageReport(JSON.parse(filterKey) as UsageFilter, page - 1, size, order, ascending)
      .then((held) => {
        if (!current) return;
        setReport(held);
        setError(null);
        setPatternError(null);
      })
      .catch((cause: unknown) => {
        if (!current) return;
        const refused = patternRefusal(cause);
        if (refused !== null) setPatternError(refused);
        else setError(cause instanceof Error ? cause.message : t('Could not load the report.'));
      })
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [filterKey, page, size, order, ascending]);

  // The days follow the filter and nothing else; a pattern refused keeps the last good chart, as it keeps the table.
  useEffect(() => {
    let current = true;
    fetchUsageSeries(JSON.parse(filterKey) as UsageFilter)
      .then((held) => current && setSeries(held))
      .catch((cause: unknown) => current && patternRefusal(cause) === null && setSeries(null));
    return () => {
      current = false;
    };
  }, [filterKey]);

  const columns = [
    t('Model'), t('Model ID'), t('Provider'), t('Provider type'), t('Workspace'), t('Calls'), t('Sessions'), t('People'),
    t('Input'), t('Cached'), t('Output'), t('Cost'), t('Last used'),
  ];

  return (
    <>
      {tracking !== null && !tracking.enabled && (
        <RecordingOff report="models" setting="usage-tracking">{t('Usage tracking is off.')}</RecordingOff>
      )}

      <section className={styles.card}>
        <div className={styles.reportHead}>
          <div className={styles.lead}>
            <h2 className={`${styles.sectionHeading} ${styles.headingWithHint}`}>
              {t('Tokens by model')}
              <FieldHint label={t('Tokens by model')}>
                {t('Tokens every model was called with, and what they cost, over the period chosen. The box narrows it to the models whose name or model ID a regular expression finds, ignoring case.')}
              </FieldHint>
            </h2>
            <SearchBox value={typed} onChange={setTyped} placeholder={t('Model (regex)')} label={t('Model (regex)')} />
            {patternError !== null && (
              <p className={styles.patternError} role="alert" data-testid="model-pattern-error">{patternError}</p>
            )}
          </div>
          <div className={styles.filters}>
            <Picker label={t('Period')} value={String(days)} onChange={(value) => setDays(Number(value))}>
              <option value={7}>{t('Last 7 days')}</option>
              <option value={30}>{t('Last 30 days')}</option>
              <option value={90}>{t('Last 90 days')}</option>
              <option value={365}>{t('Last 12 months')}</option>
            </Picker>
            <Picker label={t('Workspace')} value={workspaceId} onChange={setWorkspaceId}>
              <option value="">{t('All workspaces')}</option>
              {workspaces.map((one) => (
                <option key={one.id} value={one.id}>{one.name}</option>
              ))}
            </Picker>
            <ReportExport
              name={t('Models')}
              testId="model-usage-export"
              columns={columns}
              rows={async () =>
                (
                  await everyPage(async (at, take) => {
                    const held = await fetchModelUsageReport(filter, at, take, order, ascending);
                    return { total: held.total, rows: held.rows };
                  })
                ).map((one) => [
                  one.name ?? removedModel(one),
                  one.modelId ?? '',
                  one.providerName ?? '',
                  one.providerType === null ? '' : providerTypeLabel(one.providerType as ProviderType),
                  one.workspaceName ?? '',
                  one.calls,
                  one.sessions,
                  one.people,
                  one.inputTokens,
                  one.cachedInputTokens,
                  one.outputTokens,
                  one.cost ?? '',
                  one.lastUsedAt,
                ])
              }
            />
          </div>
        </div>

        {report !== null && (
          <div className={styles.tiles}>
            <Tile label={t('Tokens')} value={shortTokens(report.inputTokens + report.outputTokens)} exact={report.inputTokens + report.outputTokens}>
              {tf('{cached} of input cached', { cached: shortTokens(report.cachedInputTokens) })}
            </Tile>
            <Tile label={t('Cost')} value={costOf(report.cost, report.partlyUnpriced)}>
              {report.partlyUnpriced ? t('some models have no price') : t("at each call's price")}
            </Tile>
            <Tile label={t('Models')} value={String(report.total)}>
              {tf('{count} model calls', { count: report.calls })}
            </Tile>
            <Tile label={t('People')} value={String(report.people)}>
              {tf('in {count} sessions', { count: report.sessions })}
            </Tile>
          </div>
        )}

        {error !== null && <p className={`${styles.notice} ${styles.noticeError}`}>{error}</p>}
        {loading && report === null && <p className={styles.notice}><Loader /></p>}
        {report !== null && report.total === 0 && (
          <p className={styles.notice}>{t('Nothing recorded in this period.')}</p>
        )}

        {report !== null && report.total > 0 && series !== null && series.length > 0 && <UsageReportChart series={series} />}

        {report !== null && report.total > 0 && (
          <div className={styles.tableBox}>
            <table className={styles.table} data-testid="model-usage-table">
              <thead>
                <tr>
                  {([
                    ['MODEL', t('Model'), false],
                    ['PROVIDER', t('Provider'), false],
                    ['WORKSPACE', t('Workspace'), false],
                    ['CALLS', t('Calls'), true],
                    ['SESSIONS', t('Sessions'), true],
                    ['PEOPLE', t('People'), true],
                    ['INPUT', t('Input'), true],
                    ['CACHED', t('Cached'), true],
                    ['OUTPUT', t('Output'), true],
                    ['COST', t('Cost'), true],
                    ['LAST_USED', t('Last used'), true],
                  ] as const).map(([column, label, numeric]) => (
                    <th key={column} className={numeric ? styles.number : undefined}>
                      <ColumnHeader
                        label={label}
                        order={column}
                        current={order}
                        ascending={ascending}
                        onSort={sortBy}
                        className={numeric ? styles.headRight : styles.headLeft}
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((one) => <ModelRow key={one.id} model={one} />)}
              </tbody>
            </table>
          </div>
        )}

        {report !== null && report.total > PAGE_SIZES[0] && (
          <CompactPagination
            page={page}
            pageSize={size}
            totalItems={report.total}
            onPageChange={setPage}
            unit={t('models')}
            pageSizes={PAGE_SIZES}
            onPageSizeChange={(next) => {
              setSize(next);
              setPage(1);
            }}
          />
        )}
      </section>
    </>
  );
}

function removedModel(model: ModelUsageRow): string {
  return tf('Removed model #{id}', { id: model.id });
}

function ModelRow({ model }: { model: ModelUsageRow }) {
  // A model's page is in the workspace its provider is in; a removed one has no page and stays plain text.
  const modelPage = model.name !== null && model.providerWorkspaceId !== null
    ? `/workspace/${model.providerWorkspaceId}/models/${model.id}`
    : null;
  const providerPage = model.providerId !== null && model.providerWorkspaceId !== null
    ? `/workspace/${model.providerWorkspaceId}/models/providers/${model.providerId}`
    : null;
  const workspacePage = model.workspaceName !== null ? `/workspace/${model.workspaceId}` : null;
  return (
    <tr data-testid="model-usage-row" data-model={model.id}>
      <td>
        <span className={styles.person}>
          {modelPage !== null ? (
            <Link className={`${styles.personName} ${styles.cellLink}`} to={modelPage} data-model-name="" data-model-link="">{model.name}</Link>
          ) : (
            <span className={styles.personName} data-model-name="">{model.name ?? t('(deleted)')}</span>
          )}
          {model.modelId !== null && <span className={styles.personDetail} data-model-id="">{model.modelId}</span>}
        </span>
      </td>
      <td>
        <span className={styles.person}>
          {providerPage !== null ? (
            <Link className={styles.cellLink} to={providerPage} data-provider-link="">{model.providerName}</Link>
          ) : (
            <span>{model.providerName ?? t('(deleted)')}</span>
          )}
          {model.providerType !== null && (
            <span className={styles.personDetail}>{providerTypeLabel(model.providerType as ProviderType)}</span>
          )}
        </span>
      </td>
      <td className={styles.muted}>
        {workspacePage !== null ? (
          <Link className={styles.cellLink} to={workspacePage} data-workspace-link="">{model.workspaceName}</Link>
        ) : (
          t('Removed workspace')
        )}
      </td>
      <td className={styles.number} data-model-calls="">{model.calls}</td>
      <td className={styles.number}>{model.sessions}</td>
      <td className={styles.number}>{model.people}</td>
      <td className={styles.number} title={tokenCount(model.inputTokens)}>{shortTokens(model.inputTokens)}</td>
      <td className={`${styles.number} ${styles.muted}`} title={tokenCount(model.cachedInputTokens)}>{shortTokens(model.cachedInputTokens)}</td>
      <td className={styles.number} title={tokenCount(model.outputTokens)}>{shortTokens(model.outputTokens)}</td>
      <td className={styles.number}>{costOf(model.cost, model.partlyUnpriced)}</td>
      <td className={`${styles.number} ${styles.muted}`}>{formatDate(model.lastUsedAt)}</td>
    </tr>
  );
}
