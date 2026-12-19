import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { fetchUseReport, fetchUseSessions } from '../../api/useReports';
import type { UseOrder, UseReport as Report, UseReportKind, UseRow, UseSession } from '../../api/useReports';
import { tokenCount } from '../../api/chat';
import { shortTokens } from '../../api/usage';
import type { UsageFilter } from '../../api/usage';
import { fetchWorkspaces } from '../../api/workspaces';
import type { Workspace } from '../../api/workspaces';
import chevronDownIcon from '../../assets/chevron-down.svg';
import { ColumnHeader } from '../../components/ColumnHeader';
import { CompactPagination } from '../../components/CompactPagination';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { OpenDefinitionIcon } from '../../components/OpenDefinitionIcon';
import { SearchBox } from '../../components/SearchBox';
import { useTableSort } from '../../components/tableSort';
import { useSearch } from '../../components/useSearch';
import { t } from '../../i18n';
import styles from './AdminReportsPage.module.css';
import { dayOf, everyPage, formatDate, Picker, ReportExport, Tile } from './reportParts';

const PAGE_SIZES = [10, 25, 50];
const SESSIONS_PER_PAGE = 5;
const SESSION_PAGE_SIZES = [5, 10, 25];

/** What each of the two reports calls its subject, in its own words. */
function wordsOf(kind: UseReportKind) {
  return kind === 'tools'
    ? {
        heading: t('Tools'),
        hint: t('Which agents called which tool, read from the sessions they were called in, and the tokens it cost: what the model wrote to call it (output), what its answers put into the conversation, which the model reads as input on every later round, and what its description and schema add to every request it is offered in (input). Tokens are estimated from characters, four to a token. Open a row for its sessions.'),
        subject: t('Tool'),
        uses: t('Calls'),
        subjects: t('Tools used'),
        search: t('Search tools...'),
        none: t('No tool was called in this period.'),
        sessionUses: t('Calls in it'),
      }
    : {
        heading: t('Boxes'),
        hint: t('Which agents opened which box, and in which conversations. Open a row for its sessions.'),
        subject: t('Box'),
        uses: t('Opened'),
        subjects: t('Boxes used'),
        search: t('Search boxes...'),
        none: t('No box was opened in this period.'),
        sessionUses: t('Times opened'),
      };
}

/**
 * Admin > Reports > Tools and Boxes: one row per tool (or box) and agent over
 * the period, and under a row opened, the sessions behind it a page at a time,
 * each a link to its transcript.
 */
export function UseReport({ kind }: { kind: UseReportKind }) {
  const words = wordsOf(kind);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [days, setDays] = useState(30);
  const [workspaceId, setWorkspaceId] = useState('');
  /** Tools only: where the tools come from, as an origin's key; empty for all. */
  const [origin, setOrigin] = useState('');
  const [typed, setTyped, searching] = useSearch();
  const [order, ascending, sortBy] = useTableSort<UseOrder>(`${kind}-report`, 'USES', false, [
    'USES',
    'SESSIONS',
    'LAST_AT',
    'RESULT_TOKENS',
    'AVERAGE_RESULT_TOKENS',
    'DEFINITION_TOKENS',
  ]);
  /** The Tools report alone counts tokens: a box's output is not put into a prompt by the box. */
  const tokens = kind === 'tools';
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(PAGE_SIZES[1]);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    fetchWorkspaces(0, 200)
      .then((held) => setWorkspaces(held.content))
      .catch(() => setWorkspaces([]));
  }, []);

  const filter: UsageFilter = {
    from: dayOf(new Date(Date.now() - (days - 1) * 86_400_000)),
    to: dayOf(new Date()),
    workspaceId: workspaceId || undefined,
    search: searching.trim() || undefined,
    origin: kind === 'tools' && origin !== '' ? origin : undefined,
  };
  const filterKey = JSON.stringify(filter);

  useEffect(() => {
    setPage(1);
    setOpen(null);
  }, [kind, days, workspaceId, searching, origin, order, ascending]);

  const load = useCallback(() => {
    fetchUseReport(kind, JSON.parse(filterKey) as UsageFilter, page - 1, size, order, ascending)
      .then((held) => {
        setReport(held);
        setError(null);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not load the report.')));
  }, [kind, filterKey, page, size, order, ascending]);

  useEffect(load, [load]);

  const keyOf = (row: UseRow) => `${row.subject}\u0000${row.agent ?? ''}\u0000${row.workspaceId ?? ''}`;

  return (
    <section className={styles.card} data-testid={`${kind}-report`}>
      <div className={styles.reportHead}>
        <div className={styles.lead}>
          <h2 className={`${styles.sectionHeading} ${styles.headingWithHint}`}>
            {words.heading}
            <FieldHint label={words.heading}>{words.hint}</FieldHint>
          </h2>
          <SearchBox value={typed} onChange={setTyped} placeholder={words.search} label={words.search} />
        </div>
        <div className={styles.filters}>
          <Picker label={t('Period')} value={String(days)} onChange={(value) => setDays(Number(value))}>
            <option value={7}>{t('Last 7 days')}</option>
            <option value={30}>{t('Last 30 days')}</option>
            <option value={90}>{t('Last 90 days')}</option>
            <option value={365}>{t('Last 12 months')}</option>
          </Picker>
          {/* Where the tools come from, as an agent's grants list them: built in, the workspace's own, each plugin, MCP servers. */}
          {kind === 'tools' && (
            <Picker label={t('Type')} value={origin} onChange={setOrigin}>
              <option value="">{t('All types')}</option>
              {(report?.origins ?? []).map((one) => (
                <option key={one.key} value={one.key}>{`${originWord(one.key, one.label)} (${one.uses})`}</option>
              ))}
              {origin !== '' && !(report?.origins ?? []).some((one) => one.key === origin) && <option value={origin}>{origin}</option>}
            </Picker>
          )}
          <Picker label={t('Workspace')} value={workspaceId} onChange={setWorkspaceId}>
            <option value="">{t('All workspaces')}</option>
            {workspaces.map((one) => (
              <option key={one.id} value={one.id}>{one.name}</option>
            ))}
          </Picker>
          <ReportExport
            name={words.heading}
            columns={[
              words.subject,
              ...(kind === 'tools' ? [t('Type')] : []),
              t('Agent'),
              t('Workspace'),
              words.uses,
              t('Sessions'),
              ...(tokens
                ? [
                    t('Call tokens (output, estimated)'),
                    t('Call tokens per call (output, estimated)'),
                    t('Answer tokens (input, estimated)'),
                    t('Answer tokens per call (input, estimated)'),
                    t('Definition tokens (input, every request, estimated)'),
                  ]
                : []),
              t('Last used'),
            ]}
            rows={async () =>
              (
                await everyPage(async (at, size) => {
                  const held = await fetchUseReport(kind, filter, at, size, order, ascending);
                  return { total: held.total, rows: held.rows };
                })
              ).map((row) => [
                row.subject,
                ...(kind === 'tools' ? [row.origin === null ? '' : originWord(row.origin, row.originLabel ?? '')] : []),
                row.agent ?? '',
                row.workspaceName ?? '',
                row.uses,
                row.sessions,
                ...(tokens
                  ? [
                      row.callTokens,
                      row.averageCallTokens === null ? null : Math.round(row.averageCallTokens * 10) / 10,
                      row.resultTokens,
                      row.averageResultTokens === null ? null : Math.round(row.averageResultTokens * 10) / 10,
                      row.definitionTokens,
                    ]
                  : []),
                row.lastAt,
              ])
            }
          />
        </div>
      </div>

      {report !== null && (
        <div className={styles.tiles}>
          <Tile label={words.uses} value={String(report.uses)}>{t('in this period')}</Tile>
          <Tile label={words.subjects} value={String(report.subjects)}>{t('different ones')}</Tile>
          <Tile label={t('Agents')} value={String(report.agents)}>{t('that used them')}</Tile>
          {/* An older server sends no callTokens; the tile waits for one that does. */}
          {tokens && report.callTokens != null && (
            <Tile label={t('Call tokens')} value={shortTokens(report.callTokens)} exact={report.callTokens}>
              {t('output: what the model wrote to call tools, estimated from characters, four to a token')}
            </Tile>
          )}
          {tokens && report.resultTokens !== null && (
            <Tile label={t('Answer tokens')} value={shortTokens(report.resultTokens)} exact={report.resultTokens}>
              {t('input: what the tools sent back, read on every later round, estimated from characters, four to a token')}
            </Tile>
          )}
        </div>
      )}

      {error !== null && <p className={`${styles.notice} ${styles.noticeError}`}>{error}</p>}
      {report === null && error === null && <p className={styles.notice}><Loader /></p>}
      {report !== null && report.total === 0 && <p className={styles.notice}>{words.none}</p>}

      {report !== null && report.total > 0 && (
        <div className={styles.tableBox}>
          <table className={styles.table} data-testid={`${kind}-table`}>
            <thead>
              <tr>
                {([
                  ['SUBJECT', words.subject, false, undefined],
                  ['AGENT', t('Agent'), false, undefined],
                  ['WORKSPACE', t('Workspace'), false, undefined],
                  ['USES', words.uses, true, undefined],
                  ['SESSIONS', t('Sessions'), true, undefined],
                  ...(tokens
                    ? ([
                        ['CALL_TOKENS', t('Call tokens (output)'), true, t('What the model wrote to call the tool - its arguments. Output tokens, estimated from characters at four to a token.')],
                        ['AVERAGE_CALL_TOKENS', t('Output per call'), true, t('Call tokens divided by the number of calls.')],
                        ['RESULT_TOKENS', t('Answer tokens (input)'), true, t('What the tool sent back, read by the model as input on every later round. Estimated from characters at four to a token.')],
                        ['AVERAGE_RESULT_TOKENS', t('Input per call'), true, t('Answer tokens divided by the number of calls.')],
                        ['DEFINITION_TOKENS', t('Definition tokens (input, every request)'), true, t("What the tool's description and schema add to every request it is offered in - input, paid again on each request whether or not the tool is called. Estimated from characters at four to a token.")],
                      ] as const)
                    : []),
                  ['LAST_AT', t('Last used'), true, undefined],
                ] as const).map(([column, label, numeric, help]) => (
                  <th key={column} className={numeric ? styles.number : undefined}>
                    <ColumnHeader
                      label={label}
                      order={column}
                      current={order}
                      ascending={ascending}
                      onSort={sortBy}
                      className={numeric ? styles.headRight : styles.headLeft}
                      help={help}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row) => {
                const key = keyOf(row);
                const opened = open === key;
                return (
                  <Fragment key={key}>
                    <tr className={opened ? styles.rowOpen : undefined} data-testid="use-row" data-subject={row.subject} data-agent={row.agent ?? ''}>
                      <td>
                        <span className={styles.subjectCell}>
                          <button
                            type="button"
                            className={styles.personButton}
                            onClick={() => setOpen(opened ? null : key)}
                            aria-expanded={opened}
                            aria-label={`${opened ? t('Hide sessions of') : t('Show sessions of')} ${row.subject}`}
                          >
                            <img className={opened ? styles.chevronOpen : styles.chevron} src={chevronDownIcon} alt="" width={14} height={14} />
                            <span className={styles.personName}>{row.subject}</span>
                          </button>
                          <Jump to={subjectHref(kind, row)} name={row.subject} testId="use-subject-link" />
                          {kind === 'tools' && row.origin !== null && (
                            <span className={styles.originTag} data-use-origin={row.origin}>{originWord(row.origin, row.originLabel ?? '')}</span>
                          )}
                        </span>
                      </td>
                      <td className={row.agent === null ? styles.muted : undefined}>
                        {/* Not a fold, so the name itself leads to the agent; the arrow is for a name that opens its row. */}
                        {row.agentId !== null && row.agentWorkspaceId !== null ? (
                          <Link className={styles.cellLink} to={`/workspace/${row.agentWorkspaceId}/agents/${row.agentId}/settings`} data-testid="use-agent-link">
                            {row.agent}
                          </Link>
                        ) : (
                          (row.agent ?? t('Not known'))
                        )}
                      </td>
                      <td className={row.workspaceName === null ? styles.muted : undefined}>
                        {row.workspaceId !== null && row.workspaceName !== null ? (
                          <Link className={styles.cellLink} to={`/workspace/${row.workspaceId}`} data-testid="use-workspace-link">
                            {row.workspaceName}
                          </Link>
                        ) : (
                          t('Removed workspace')
                        )}
                      </td>
                      <td className={styles.number}>{row.uses}</td>
                      <td className={styles.number}>{row.sessions}</td>
                      {tokens && (
                        <>
                          <td className={styles.number} title={tokenCount(row.callTokens ?? 0)} data-testid="use-call-tokens">
                            {shortTokens(row.callTokens ?? 0)}
                          </td>
                          <td className={styles.number} data-testid="use-average-call-tokens">
                            {shortTokens(row.averageCallTokens ?? 0)}
                          </td>
                          <td className={styles.number} title={tokenCount(row.resultTokens ?? 0)} data-testid="use-result-tokens">
                            {shortTokens(row.resultTokens ?? 0)}
                          </td>
                          <td className={styles.number} data-testid="use-average-tokens">
                            {shortTokens(row.averageResultTokens ?? 0)}
                          </td>
                          {/* Read off the tool array a session sent; a row none of whose sessions kept one has nothing to read. */}
                          <td
                            className={row.definitionTokens === null ? `${styles.number} ${styles.muted}` : styles.number}
                            title={row.definitionTokens === null ? t('No session behind this row kept the tool list it was offered in.') : tokenCount(row.definitionTokens)}
                            data-testid="use-definition-tokens"
                          >
                            {row.definitionTokens === null ? '—' : shortTokens(row.definitionTokens)}
                          </td>
                        </>
                      )}
                      <td className={`${styles.number} ${styles.muted}`}>{formatDate(row.lastAt)}</td>
                    </tr>
                    {opened && (
                      <tr className={styles.detailRow}>
                        <td colSpan={tokens ? 11 : 6}>
                          <UseSessions kind={kind} filter={filter} row={row} usesLabel={words.sessionUses} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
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
          unit={t('rows')}
          pageSizes={PAGE_SIZES}
          onPageSizeChange={(next) => {
            setSize(next);
            setPage(1);
          }}
        />
      )}
    </section>
  );
}

/**
 * The arrow the agent grants lists put after a name with a page, opening it in
 * a new tab; nothing where there is no page. For a tool's or box's name only:
 * pressing that name opens its sessions, so its page needs a way of its own.
 */
function Jump({ to, name, testId }: { to: string | null; name: string; testId: string }) {
  if (to === null) return null;
  return (
    <Link className={styles.jump} to={to} target="_blank" rel="noreferrer" title={`${t('Open')} ${name}`} aria-label={`${t('Open')} ${name}`} data-testid={testId}>
      <OpenDefinitionIcon />
    </Link>
  );
}

/** Where a row's tool or box is kept, for its name to lead there; null where it has no page. */
function subjectHref(kind: UseReportKind, row: UseRow): string | null {
  if (kind === 'boxes') return row.boxRef === null ? null : `/admin/boxes/${encodeURIComponent(row.boxRef)}`;
  if (row.toolId !== null && row.toolWorkspaceId !== null) return `/workspace/${row.toolWorkspaceId}/tools/${row.toolId}`;
  if (row.origin?.startsWith('PLUGIN:')) return '/admin/plugins';
  return null;
}

/** Where tools come from, in words: a plugin by its own name, the rest translated. */
function originWord(key: string, label: string): string {
  if (key === 'BUILT_IN') return t('Built in');
  if (key === 'WORKSPACE') return t('Workspace tools');
  if (key === 'MCP_SERVER') return t('MCP servers');
  return label;
}

/** The sessions behind one row, most recently used first, a page at a time. */
function UseSessions({ kind, filter, row, usesLabel }: { kind: UseReportKind; filter: UsageFilter; row: UseRow; usesLabel: string }) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(SESSIONS_PER_PAGE);
  const [held, setHeld] = useState<{ total: number; items: UseSession[] } | null>(null);
  const filterKey = JSON.stringify(filter);

  useEffect(() => {
    fetchUseSessions(kind, JSON.parse(filterKey) as UsageFilter, row.subject, row.agent, row.workspaceId, page - 1, size)
      .then(setHeld)
      .catch(() => setHeld({ total: 0, items: [] }));
  }, [kind, filterKey, row.subject, row.agent, row.workspaceId, page, size]);

  if (held === null) return <Loader />;
  return (
    <div className={styles.sessions} data-testid="use-sessions">
      <table className={styles.sessionTable}>
        <thead>
          <tr>
            <th>{t('Session')}</th>
            <th>{t('Workspace')}</th>
            <th className={styles.number}>{usesLabel}</th>
            <th className={styles.number}>{t('Last used')}</th>
          </tr>
        </thead>
        <tbody>
          {held.items.map((one) => (
            <tr key={one.sessionId} data-testid="use-session">
              <td>
                {one.workspaceId === null ? (
                  <span className={styles.muted}>{`#${one.sessionId} ${t('Removed session')}`}</span>
                ) : (
                  <Link to={`/workspace/${one.workspaceId}/sessions/${one.sessionId}`}>{`#${one.sessionId} ${one.title ?? ''}`.trim()}</Link>
                )}
              </td>
              <td className={styles.muted}>{one.workspaceName ?? t('Removed workspace')}</td>
              <td className={styles.number}>{one.uses}</td>
              <td className={`${styles.number} ${styles.muted}`}>{formatDate(one.lastAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {held.total > SESSIONS_PER_PAGE && (
        <CompactPagination
          page={page}
          pageSize={size}
          totalItems={held.total}
          unit={t('sessions')}
          onPageChange={setPage}
          pageSizes={SESSION_PAGE_SIZES}
          onPageSizeChange={(next) => {
            setSize(next);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}
