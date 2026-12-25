import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import {
  LOCAL_BOX_ID,
  createBox,
  deleteBox,
  fetchBox,
  fetchBoxInfo,
  fetchBoxLabels,
  fetchBoxSessions,
  revealBoxToken,
  testBoxConnection,
  boxKindLabel,
  updateBox,
} from '../../api/boxes';
import type { Box, BoxConnectionTest, BoxInfo, BoxInput, BoxRemoteSession, BoxRuntime } from '../../api/boxes';
import type { SessionUser } from '../../api/session';
import { timeAgo } from '../../api/tools';
import { AdminSidebar } from '../../components/AdminSidebar';
import { AppShell } from '../../components/AppShell';
import { DiscardButton, SaveBar } from '../../components/SaveBar';
import { useDirty } from '../../components/useDirty';
import { BackLink } from '../../components/BackLink';
import { ColumnHeader } from '../../components/ColumnHeader';
import { CompactPagination } from '../../components/CompactPagination';
import { ordered, useTableSort } from '../../components/tableSort';
import { FieldHint } from '../../components/FieldHint';
import { RevealToggle } from '../../components/RevealToggle';
import { Loader } from '../../components/Loader';
import { duration } from '../workspace/WorkspaceWatchersPage';
import { shellUser } from '../../session/user';
import styles from './AdminBoxPage.module.css';
import { t, tf } from '../../i18n';
import { withScheme } from '../../components/address';
import { moment, zoned } from '../../session/timeZone';
import { useInterruptible } from '../../components/useInterruptible';
import { BoxRecipesCard } from './BoxRecipesCard';
import { SectionMenu } from '../../components/SectionMenu';
import menuStyles from '../../components/SectionMenu.module.css';

/** How many of a box's sessions are shown at once: the sizes a person's sessions in Reports offer. */
const SESSION_PAGE_SIZES = [5, 10, 25];

type SessionOrder = 'SESSION' | 'AGENT' | 'TASK' | 'BRANCH' | 'RUNTIME' | 'LAST_ACTIVITY' | 'EXPIRES' | 'COMMANDS';

/** What a column of the sessions table holds for one session, for putting them in its order. */
function sessionKey(one: BoxRemoteSession, column: SessionOrder): string | number | null {
  switch (column) {
    case 'SESSION':
      return one.id;
    case 'AGENT':
      return one.agentName;
    case 'TASK':
      return one.taskId === null ? null : Number(one.taskId);
    case 'BRANCH':
      return one.branch;
    case 'RUNTIME':
      return one.runtime === null ? null : `${one.runtime} ${one.image ?? ''}`;
    case 'LAST_ACTIVITY':
      return one.lastActivityAt === null ? null : Date.parse(one.lastActivityAt);
    case 'EXPIRES':
      return one.expiresAt === null ? null : Date.parse(one.expiresAt);
    case 'COMMANDS':
      return one.totalExecutions * 1000 + one.runningExecutions;
  }
}

export interface AdminBoxPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/** A value a box may not have said, drawn as a dash rather than as "null". */
function said(value: string | number | null | undefined): string {
  return value === null || value === undefined || value === '' ? '—' : String(value);
}

function list(values: string[] | null | undefined): string {
  return values === null || values === undefined || values.length === 0 ? '—' : values.join(', ');
}

function yesNo(value: boolean | null): string {
  return value === null ? '—' : value ? t('Yes') : t('No');
}

/**
 * One box: registered here for the first time, or looked at and edited
 * afterwards.
 *
 * A page rather than a dialog for the reason the other admin forms are pages:
 * a box holds a token somebody pastes out of another window, and has an address
 * worth coming back to. Below the form is everything the box says about itself
 * - its version, its limits, each runtime it offers - and the sessions it holds
 * now, because "what is this box doing" is the next question after "does it
 * answer".
 *
 * The local box is the same page with less to edit: it is inside this server,
 * so it has no address or token, and its limits are installation settings
 * rather than fields here. Its name and label are fixed too: `local`.
 *
 * A box's label is what an agent is granted it by, and several boxes may share
 * one: granting a label grants the group.
 */
export function AdminBoxPage({ session, onSignOut }: AdminBoxPageProps) {
  const { boxId } = useParams();
  const navigate = useNavigate();
  const adding = boxId === undefined;

  const [box, setBox] = useState<Box | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');
  /** The labels other boxes carry, offered as one is typed so a group is joined by picking it. */
  const [knownLabels, setKnownLabels] = useState<string[]>([]);
  /** What is typed in the token box. Empty keeps what is stored, unless clearing was asked for. */
  const [token, setToken] = useState('');
  const [clearToken, setClearToken] = useState(false);
  /** Whether the token box shows what is in it. */
  const [shown, setShown] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const [testing, setTesting] = useState(false);
  const tests = useInterruptible();
  const [tested, setTested] = useState<BoxConnectionTest | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const [info, setInfo] = useState<BoxInfo | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  /** Whether the Details shown were asked with the typed, unsaved token rather than the saved one. */
  const [askedWithTyped, setAskedWithTyped] = useState(false);
  const [sessions, setSessions] = useState<BoxRemoteSession[] | null>(null);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionSize, setSessionSize] = useState(10);
  const [sessionOrder, sessionAscending, sortSessionsBy] = useTableSort<SessionOrder>(
    'box-sessions',
    'LAST_ACTIVITY',
    false,
    ['LAST_ACTIVITY', 'EXPIRES', 'COMMANDS'],
  );

  const local = box?.kind === 'LOCAL' || boxId === LOCAL_BOX_ID;

  const fill = useCallback((found: Box) => {
    setBox(found);
    setName(found.name);
    setAddress(found.address ?? '');
    setLabel(found.label ?? '');
    setToken('');
    setClearToken(false);
  }, []);

  /** Back to the box as it was loaded or last saved, or to the blank one being added; nothing goes to the server. */
  function discard() {
    if (box !== null) {
      fill(box);
      return;
    }
    setName('');
    setAddress('');
    setLabel('');
    setToken('');
    setClearToken(false);
  }

  useEffect(() => {
    if (boxId === undefined) return;
    let current = true;
    fetchBox(boxId)
      .then((found) => {
        if (!current) return;
        if (found === null) {
          setLoadError(t('That box no longer exists.'));
          return;
        }
        fill(found);
      })
      .catch((cause: unknown) => {
        if (current) setLoadError(cause instanceof Error ? cause.message : t('Could not load the box.'));
      });
    return () => {
      current = false;
    };
  }, [boxId, fill]);

  /*
   * What the box says about itself and what it holds, asked separately from
   * the box's own row: a box that cannot be reached is still a row that can be
   * edited - which is how an address gets mended - so a refusal here is drawn
   * where the details would be and nowhere else.
   */
  /*
   * Refresh asks with the token in the field where one is typed, as Test
   * connection does: asked with the saved one, a token that had just passed
   * the test left Details refused until it was saved. Opening the page and
   * saving ask as saved - the field is empty then.
   */
  const typedToken = useRef('');
  typedToken.current = clearToken ? '' : token;
  const loadDetails = useCallback(() => {
    if (boxId === undefined) return;
    setInfoError(null);
    setSessionsError(null);
    const typed = typedToken.current;
    setAskedWithTyped(typed.trim() !== '');
    fetchBoxInfo(boxId, typed)
      .then((answer) => setInfo(answer))
      .catch((cause: unknown) => {
        setInfo(null);
        setInfoError(cause instanceof Error ? cause.message : t('Could not ask the box.'));
      });
    fetchBoxSessions(boxId, typed)
      .then((answer) => setSessions(answer))
      .catch((cause: unknown) => {
        setSessions(null);
        setSessionsError(cause instanceof Error ? cause.message : t('Could not ask the box.'));
      });
  }, [boxId]);

  useEffect(loadDetails, [loadDetails]);

  useEffect(() => {
    let current = true;
    fetchBoxLabels()
      .then((labels) => {
        if (current) setKnownLabels(labels);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);

  /* A box with no label is no agent's, so a label is asked for up front. */
  /**
   * What is still missing: said beside a Save that will not press and on hover
   * over it, and the same list is what greys it.
   */
  const missing = [
    name.trim() === '' ? t('Name') : null,
    address.trim() === '' ? t('Address') : null,
    label.trim() === '' ? t('Label') : null,
  ].filter((one): one is string => one !== null);
  const complete = !local && missing.length === 0;

  /**
   * Shows or hides the token. A held token is fetched only when asked for, and
   * that is written to the audit log; it then sits in the box like a typed one.
   */
  async function toggleReveal() {
    if (shown) {
      setShown(false);
      return;
    }
    if (token === '' && !clearToken && box?.hasToken === true && boxId !== undefined) {
      try {
        const held = await revealBoxToken(boxId);
        if (held !== null) setToken(held);
      } catch (cause) {
        setTestError(cause instanceof Error ? cause.message : t('Could not show the token.'));
        return;
      }
    }
    setShown(true);
  }

  /** The token as a save sends it: null keeps the stored one, "" clears it. */
  function tokenSent(): string | null {
    if (clearToken) return '';
    return token === '' ? null : token;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!complete || saving) return;
    setSaving(true);
    setError(null);
    setSaved(false);

    const input: BoxInput = local
      ? { name: box?.name ?? name }
      : {
          name: name.trim(),
          label: label.trim(),
          address: address.trim(),
          token: tokenSent(),
        };

    try {
      if (boxId === undefined) {
        const created = await createBox(input);
        navigate(`/admin/boxes/${encodeURIComponent(created.id)}`);
        return;
      }
      fill(await updateBox(boxId, input));
      setSaved(true);
      loadDetails();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the box.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    if (testing) {
      tests.stop();
      return;
    }
    if (address.trim() === '') return;
    const signal = tests.begin();
    setTesting(true);
    setTested(null);
    setTestError(null);
    try {
      /*
       * What is in the boxes, saved or not. An empty token box on a box that
       * holds one asks the server to use the stored token, so changing only the
       * address can be tried before it is saved.
       */
      const typed = clearToken ? null : token === '' ? null : token;
      const storedFor = !adding && typed === null && !clearToken ? (boxId ?? null) : null;
      const answer = await testBoxConnection(address.trim(), typed, storedFor, signal);
      if (tests.current(signal)) setTested(answer);
    } catch (cause) {
      if (!tests.stopped(signal)) setTestError(cause instanceof Error ? cause.message : t('Could not test the connection.'));
    } finally {
      setTesting(false);
    }
  }

  async function handleDelete() {
    if (boxId === undefined || saving) return;
    setSaving(true);
    setError(null);
    try {
      await deleteBox(boxId);
      navigate('/admin/boxes');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not delete the box.'));
      setSaving(false);
    }
  }

  const called = adding ? t('Add box') : (box?.name ?? '…');

  /*
   * Whether there is anything to save: what the fields would send, against
   * what the page last agreed with the server. Save and Discard are off while
   * there is not.
   */
  const changed = useDirty({ name, address, label, token, clearToken }, [box]);

  /** The sessions in the order chosen, then the page of them on screen. */
  const sessionsShown = useMemo(() => {
    if (sessions === null) return [];
    const sorted = ordered(sessions, (one) => sessionKey(one, sessionOrder), sessionAscending, (one) => one.id);
    const pages = Math.max(1, Math.ceil(sorted.length / sessionSize));
    const page = Math.min(sessionPage, pages);
    return sorted.slice((page - 1) * sessionSize, page * sessionSize);
  }, [sessions, sessionOrder, sessionAscending, sessionPage, sessionSize]);

  const sectionsRef = useRef<HTMLDivElement>(null);

  return (
    <AppShell
      scrollContent
      title={adding ? t('New box') : box?.name}
      user={shellUser(session)}
      onSignOut={onSignOut}
      sidebar={<AdminSidebar active="boxes" />}
    >
      <header className={styles.headerBlock}>
        <p className={styles.breadcrumbs}>
          <BackLink to="/admin/boxes" label={t('Boxes')} />
          <Link className={styles.crumbLink} to="/admin/boxes">
            {t('Boxes')}
          </Link>
          <span className={styles.crumbSeparator}>/</span>
          <span className={styles.crumbCurrent}>{called}</span>
        </p>
        <div className={styles.titleRow}>
          <h1 className={styles.pageTitle}>{called}</h1>
        </div>
        {box !== null && (
          <p className={styles.subtitle} data-box-kind={box.kind}>
            {boxKindLabel(box.kind)}
          </p>
        )}
      </header>
      {/* The cards down the left, as Agent Settings lists its sections: a box's page is long enough to want it. */}
      <div className={menuStyles.withMenu}>
      <SectionMenu within={sectionsRef} />
      <div className={menuStyles.sections} ref={sectionsRef}>

      {loadError !== null ? (
        <section className={styles.card}>
          <p className={styles.loadError} role="alert">
            {loadError}
          </p>
          <Link className={styles.crumbLink} to="/admin/boxes">
            {t('Back to Boxes')}
          </Link>
        </section>
      ) : !adding && box === null ? (
        <section className={styles.card}>
          <Loader />
        </section>
      ) : (
        <form id="box-form" className={styles.form} onSubmit={handleSubmit}>
          <section className={styles.card}>
            <h2 className={styles.cardTitle} id="box-settings">{t('Box')}</h2>
            <div className={styles.divider} />

            <div className={styles.field}>
              <span className={styles.labelWithHint}>
                <label className={styles.label} htmlFor="box-name">
                  {t('Name')} {!local && <span className={styles.required}>*</span>}
                </label>
                <FieldHint label={t('Name')}>
                  {t('What an agent opens a session on this box by.')}
                </FieldHint>
              </span>
              <input
                id="box-name"
                name="boxName"
                className={styles.input}
                type="text"
                placeholder={t('e.g. build sandbox')}
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={local}
                autoFocus={adding}
                required={!local}
              />
            </div>

            <div className={styles.field}>
              <span className={styles.labelWithHint}>
                <label className={styles.label} htmlFor="box-label">
                  {t('Label')} {!local && <span className={styles.required}>*</span>}
                </label>
                <FieldHint label={t('Label')}>
                  {t('What an agent is granted this box by. Several boxes may share a label, and an agent holding it may be given any of them.')}
                </FieldHint>
              </span>
              <input
                id="box-label"
                name="boxLabel"
                className={`${styles.input} ${styles.inputMono}`}
                type="text"
                list="box-label-suggestions"
                spellCheck={false}
                placeholder={t('e.g. build')}
                value={label}
                required={!local}
                readOnly={local}
                onChange={(event) => setLabel(event.target.value)}
              />
              <datalist id="box-label-suggestions">
                {knownLabels.map((one) => (
                  <option key={one} value={one} />
                ))}
              </datalist>
            </div>

            <div className={styles.field}>
              <span className={styles.labelWithHint}>
                <label className={styles.label} htmlFor="box-address">
                  {t('Address')} {!local && <span className={styles.required}>*</span>}
                </label>
                <FieldHint label={t('Address')}>
                  {local
                    ? t('The local box runs inside this server, so there is nothing to reach and no token to hold.')
                    : t('Where the Orkbox answers, such as sandbox.internal:8090. Reached through the proxy rules under Networking like anything else this server talks to.')}
                </FieldHint>
              </span>
              {local ? (
                <input
                  id="box-address"
                  className={`${styles.input} ${styles.inputMono}`}
                  type="text"
                  value={t('In-process')}
                  data-box-address="in-process"
                  readOnly
                  disabled
                />
              ) : (
                <input
                  id="box-address"
                  name="boxAddress"
                  className={`${styles.input} ${styles.inputMono}`}
                  type="text"
                  inputMode="url"
                  placeholder="sandbox.internal:8090"
                  value={address}
                  onChange={(event) => {
                    setAddress(event.target.value);
                    setTested(null);
                  }}
                  onBlur={() => setAddress(withScheme(address))}
                  required
                />
              )}
            </div>

            {!local && (
              <div className={styles.field}>
                <span className={styles.labelWithHint}>
                  <label className={styles.label} htmlFor="box-token">
                    {t('API token')}
                  </label>
                  <FieldHint label={t('API token')}>
                    {t('Stored encrypted; the eye shows it. Leaving the field empty keeps whatever is already stored.')}
                  </FieldHint>
                </span>
                <div className={styles.secretRow}>
                <input
                  id="box-token"
                  name="boxToken"
                  className={`${styles.input} ${styles.inputMono}`}
                  type={shown ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder={box?.hasToken === true ? t('Stored; type to replace') : t('Optional')}
                  value={token}
                  data-box-token-held={box?.hasToken === true ? 'true' : 'false'}
                  onChange={(event) => {
                    setToken(event.target.value);
                    setClearToken(false);
                    setTested(null);
                  }}
                  disabled={clearToken}
                />
                <RevealToggle shown={shown} onToggle={() => void toggleReveal()} label={t('API token')} />
                </div>
                {box?.hasToken === true && (
                  <label className={styles.checkboxField}>
                    <input
                      type="checkbox"
                      checked={clearToken}
                      onChange={(event) => {
                        setClearToken(event.target.checked);
                        if (event.target.checked) setToken('');
                      }}
                    />
                    <span>{t('Remove the stored token')}</span>
                  </label>
                )}
              </div>
            )}

            {local && (
              <Link className={styles.settingsLink} to="/admin/settings#boxes" data-box-settings-link="">
                {t('Local box settings')}
              </Link>
            )}
          </section>

          {/* The local box has no strip and no Test: what went wrong with it is said under its form. */}
          {local && error !== null && (
            <span className={styles.statusFailed} role="alert">
              {error}
            </span>
          )}
        </form>
      )}

      {!adding && box !== null && (
        <>
          <section className={styles.card} data-box-details="">
            <div className={styles.cardHead}>
              <h2 className={styles.cardTitle} id="box-details">{t('Details')}</h2>
              <button type="button" className={styles.secondaryButton} onClick={loadDetails}>
                {t('Refresh')}
              </button>
            </div>
            <div className={styles.divider} />
            {infoError !== null ? (
              <>
                <p className={styles.loadError} role="alert" data-box-info-error="">
                  {infoError}
                </p>
                {/* Which token was refused, where a typed one is in the field: Refresh asks with it, opening the page does not. */}
                {!local && (token !== '' || clearToken) && (
                  <p className={styles.unsavedToken} data-box-info-unsaved-token="">
                    {askedWithTyped
                      ? t('Asked with the token in the field, not saved yet.')
                      : t('Asked with the saved token. Refresh asks with the one in the field.')}
                  </p>
                )}
              </>
            ) : info === null ? (
              <Loader />
            ) : (
              <>
                <dl className={styles.facts}>
                  <Fact name={t('Version')} value={info.version} />
                  <Fact name={t('Service')} value={info.name} />
                  <Fact name={t('Default runtime')} value={info.defaultRuntime} />
                  <Fact name={t('Default lifetime')} value={duration(info.defaultTtlSeconds)} />
                  <Fact name={t('Longest lifetime')} value={duration(info.maxTtlSeconds)} />
                  <Fact name={t('Idle timeout')} value={duration(info.defaultIdleTimeoutSeconds)} />
                  <Fact name={t('Sessions at most')} value={String(info.maxSessions)} />
                  {info.runtimes.map((runtime) => (
                    <RuntimeFacts key={runtime.name} runtime={runtime} />
                  ))}
                </dl>
              </>
            )}
          </section>

          <BoxRecipesCard boxId={box.id} styles={styles} />

          <section className={styles.card} data-box-sessions="">
            <h2 className={styles.cardTitle} id="box-sessions">{t('Sessions')}</h2>
            <div className={styles.divider} />
            {sessionsError !== null ? (
              <p className={styles.loadError} role="alert">
                {sessionsError}
              </p>
            ) : sessions === null ? (
              <Loader />
            ) : sessions.length === 0 ? (
              <p className={styles.empty}>{t('No sessions.')}</p>
            ) : (
              <div className={styles.table}>
                <div className={`${styles.tableHead} ${styles.sessionRow}`}>
                  {([
                    ['SESSION', t('Session'), styles.colId],
                    ['AGENT', t('Agent'), styles.colStatus],
                    // Who holds it: with the agent and the last activity, what says which session may go when the box is full.
                    ['TASK', t('Task'), styles.colTask],
                    ['BRANCH', t('Branch'), styles.colBranch],
                    ['RUNTIME', t('Runtime'), styles.colRuntime],
                    ['LAST_ACTIVITY', t('Last activity'), styles.colWhen],
                    ['EXPIRES', t('Expires'), styles.colWhen],
                    ['COMMANDS', t('Commands'), styles.colRuns],
                  ] as const).map(([column, heading, className]) => (
                    <ColumnHeader
                      key={column}
                      label={heading}
                      order={column}
                      current={sessionOrder}
                      ascending={sessionAscending}
                      onSort={(next) => {
                        sortSessionsBy(next);
                        setSessionPage(1);
                      }}
                      className={className}
                    />
                  ))}
                </div>
                {sessionsShown.map((one) => (
                  <div key={one.id} className={`${styles.tableRow} ${styles.sessionRow}`} data-box-session={one.id}>
                    <span className={`${styles.colId} ${styles.mono}`} title={one.labels === '{}' ? undefined : one.labels}>
                      {/* A session an agent here opened links to its conversation, with the box's log open. */}
                      {one.orknuxSessionUrl !== null ? (
                        <Link to={one.orknuxSessionUrl} className={styles.sessionLink} data-box-session-link="">
                          {one.id}
                        </Link>
                      ) : (
                        one.id
                      )}
                    </span>
                    <span className={styles.colStatus} title={one.status}>
                      <span className={`${styles.dot} ${one.active ? styles.dotUp : styles.dotIdle}`} aria-hidden="true" />{' '}
                      {one.agentName ?? (one.orknuxSessionId === null ? t('another client') : '—')}
                    </span>
                    <span
                      className={styles.colTask}
                      data-box-session-task=""
                      title={one.taskId === null ? undefined : `#${one.taskId} ${one.taskTitle ?? ''} · ${one.taskStatus ?? ''}`}
                    >
                      {one.taskId === null || one.taskUrl === null ? (
                        '—'
                      ) : (
                        <Link to={one.taskUrl} className={styles.sessionLink}>
                          #{one.taskId} {one.taskTitle}
                        </Link>
                      )}
                    </span>
                    <span className={`${styles.colBranch} ${styles.mono}`} data-box-session-branch="" title={one.branch ?? undefined}>
                      {one.branch ?? '—'}
                    </span>
                    <span className={styles.colRuntime} title={one.image ?? undefined}>
                      {one.runtime === null ? '—' : one.image === null ? one.runtime : `${one.runtime} · ${one.image}`}
                    </span>
                    <span className={styles.colWhen} title={moment(one.lastActivityAt)}>
                      {timeAgo(one.lastActivityAt)}
                    </span>
                    <span className={styles.colWhen} title={one.expiresAt === null ? undefined : moment(one.expiresAt)}>
                      {one.expiresAt === null ? '—' : new Date(one.expiresAt).toLocaleString(undefined, zoned())}
                    </span>
                    <span className={styles.colRuns}>
                      {one.runningExecutions} / {one.totalExecutions}
                    </span>
                  </div>
                ))}
                {sessions.length > SESSION_PAGE_SIZES[0] && (
                  <CompactPagination
                    page={sessionPage}
                    pageSize={sessionSize}
                    totalItems={sessions.length}
                    unit={t('sessions')}
                    onPageChange={setSessionPage}
                    pageSizes={SESSION_PAGE_SIZES}
                    onPageSizeChange={(next) => {
                      setSessionSize(next);
                      setSessionPage(1);
                    }}
                  />
                )}
              </div>
            )}
          </section>
        </>
      )}

      {/* The local box is switched off in Admin Settings rather than removed. */}
      {!adding && loadError === null && box !== null && !local && (
        <section className={styles.dangerCard}>
          <h2 className={styles.dangerHeading} id="box-danger">{t('Danger Zone')}</h2>
          <div className={styles.divider} />
          <div className={styles.dangerRow}>
            <div className={styles.dangerText}>
              <span className={styles.dangerTitle}>{t('Delete box')}</span>
              <span className={styles.dangerNote}>
                {confirmingDelete
                  ? tf('Delete {name}? Agents holding its label lose it.', { name: box.name })
                  : t('Remove this box from the installation')}
              </span>
            </div>
            {confirmingDelete ? (
              <div className={styles.buttons}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => setConfirmingDelete(false)}
                  disabled={saving}
                >
                  {t('Keep')}
                </button>
                <button
                  type="button"
                  className={styles.dangerButton}
                  onClick={() => void handleDelete()}
                  disabled={saving}
                  data-box-delete-confirm=""
                >
                  {saving ? t('Deleting…') : t('Delete box')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={styles.dangerButton}
                onClick={() => setConfirmingDelete(true)}
                disabled={saving}
                data-box-delete=""
              >
                {t('Delete box')}
              </button>
            )}
          </div>
        </section>
      )}
      </div>
      </div>
      {/* Save floats at the foot of the window, in view wherever the reader has scrolled to - and above the AI button. */}
      {loadError === null && !local && (adding || box !== null) && (
        <SaveBar>
          {/* What a save said or the last test found, right before the button that tests again - as on a model provider, a connection and an MCP server. */}
          <div
            className={`${styles.status} ${styles.barStatus}`}
            data-test-status=""
            data-box-test-result={tested === null ? undefined : tested.ok ? 'ok' : 'failed'}
          >
            {error !== null ? (
              <span className={styles.statusFailed} role="alert">
                {error}
              </span>
            ) : testError !== null ? (
              <span className={styles.statusFailed} role="alert">
                {testError}
              </span>
            ) : tested !== null ? (
              <>
                <span className={`${styles.dot} ${tested.ok ? styles.dotUp : styles.dotDown}`} aria-hidden="true" />
                <span className={tested.ok ? styles.statusOk : styles.statusFailed}>
                  {tested.ok && tested.version !== null
                    ? tf('{message} (version {version})', { message: tested.message, version: tested.version })
                    : tested.message}
                </span>
              </>
            ) : saved ? (
              <span className={styles.statusOk}>{t('Saved.')}</span>
            ) : (
              <span className={styles.statusIdle}>{t('Not checked')}</span>
            )}
          </div>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => void handleTest()}
            disabled={!testing && address.trim() === ''}
            aria-busy={testing}
            data-box-test=""
            data-status-action=""
          >
            {testing ? t('Stop testing') : t('Test connection')}
          </button>
          <DiscardButton onDiscard={discard} disabled={saving || !changed} />
          {/*
            The title is on a wrapper, and the disabled button lets the
            pointer through to it: a disabled control receives no mouse
            events, so a title on it - or on a parent it covers - never shows.
          */}
          <span
            className={styles.saveWrap}
            title={missing.length > 0 ? tf('Fill in: {fields}', { fields: missing.join(', ') }) : undefined}
            data-box-save-blocked={missing.length > 0 ? 'true' : undefined}
          >
            <button type="submit" form="box-form" className={styles.primaryButton} disabled={!complete || saving || !changed} data-box-save="">
              {saving ? t('Saving…') : adding ? t('Add box') : t('Save')}
            </button>
          </span>
        </SaveBar>
      )}
    </AppShell>
  );
}

function Fact({ name, value }: { name: string; value: string }) {
  /* A fact the runtime does not have - an image on the local runtime, say - is left out, not drawn as a dash. */
  if (/^[—\s/]*$/.test(value)) return null;
  return (
    <div className={styles.fact}>
      <dt className={styles.factName}>{name}</dt>
      <dd className={styles.factValue}>{value}</dd>
    </div>
  );
}

/**
 * One runtime the box offers, as more rows of the same sheet: a Runtime row
 * saying which and whether it can run anything, then every limit it has.
 */
function RuntimeFacts({ runtime }: { runtime: BoxRuntime }) {
  return (
    <>
      <div className={styles.fact} data-box-runtime={runtime.name}>
        <dt className={styles.factName}>{t('Runtime')}</dt>
        <dd className={styles.factValue}>
          <span className={styles.runtimeValue} title={runtime.unavailableReason ?? undefined}>
            <span className={`${styles.dot} ${runtime.available ? styles.dotUp : styles.dotDown}`} aria-hidden="true" />
            {runtime.name}
            <span className={styles.runtimeState}>{runtime.available ? t('available') : said(runtime.unavailableReason)}</span>
          </span>
        </dd>
      </div>
      <Fact name={t('Operating system')} value={runtime.os} />
      <Fact name={t('Working directory')} value={said(runtime.workdir)} />
      <Fact name={t('Shell')} value={runtime.shell.join(' ')} />
      <Fact name={t('Default image')} value={said(runtime.defaultImage)} />
      <Fact name={t('Images')} value={list(runtime.images)} />
      <Fact name={t('Network modes')} value={list(runtime.networkModes)} />
      <Fact name={t('Caches')} value={list(runtime.caches)} />
      <Fact name={t('CPUs, default / most')} value={`${said(runtime.defaultCpus)} / ${said(runtime.maxCpus)}`} />
      <Fact name={t('Memory MB, default / most')} value={`${said(runtime.defaultMemoryMb)} / ${said(runtime.maxMemoryMb)}`} />
      <Fact name={t('Disk limit enforced')} value={yesNo(runtime.diskLimitEnforced)} />
    </>
  );
}
