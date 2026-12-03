import { useEffect, useId, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import {
  authTypeHint, authTypeLabel, secretPlaceholder,
  checkMcpServer,
  checkMcpServerChanges,
  fetchMcpServer,
  headersOrRefusal,
  removeMcpServer,
  revealMcpServerSecret,
  updateMcpServer,
} from '../../api/integrations';
import type { AuthType, HttpHeader, McpServer, McpServerCheck } from '../../api/integrations';
import type { SessionUser } from '../../api/session';
import chevronDown12Icon from '../../assets/chevron-down-12.svg';
import penIcon from '../../assets/pen.svg';
import { AppShell } from '../../components/AppShell';
import { DiscardButton, SaveBar } from '../../components/SaveBar';
import { useDirty } from '../../components/useDirty';
import { BackLink } from '../../components/BackLink';
import { HeaderRowsEditor } from '../../components/HeaderRowsEditor';
import { Loader } from '../../components/Loader';
import { UsedBy } from '../../components/UsedBy';
import { SecretField, useSecretField, secretOptions } from '../../components/SecretField';
import type { SecretSource } from '../../components/SecretField';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { shellUser } from '../../session/user';
import { useWorkspaceVariables } from './workspaceVariables';
import styles from './IntegrationSettings.module.css';
import { t } from '../../i18n';
import { withScheme } from '../../components/address';
import { Select } from '../../components/Select';
import { useInterruptible } from '../../components/useInterruptible';

export interface McpServerSettingsPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

const AUTH_TYPES: AuthType[] = ['NONE', 'API_KEY', 'BEARER_TOKEN', 'BASIC'];

function McpServerSettingsView({ session, onSignOut, onDiscard }: McpServerSettingsPageProps & { onDiscard: () => void }) {
  const { workspaceId = '', serverId = '' } = useParams();
  const navigate = useNavigate();
  /** Ties the save strip's button to the General form. See `SaveBar`. */
  const formId = useId();

  const [server, setServer] = useState<McpServer | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [description, setDescription] = useState('');
  const [authType, setAuthType] = useState<AuthType>('NONE');
  const [headers, setHeaders] = useState<HttpHeader[]>([]);
  /**
   * The credential: this server's own copy, or a workspace secret it reads.
   *
   * A handle rather than four pieces of state, because these move together and
   * the ways they move are the dangerous part - and because a card that grows a
   * second credential is a second call to this and nothing else.
   */
  const secret = useSecretField();
  const { variables, refresh: refreshVariables } = useWorkspaceVariables(workspaceId);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  /**
   * What the last check found, and whether one is running.
   *
   * Not persisted, and deliberately: unlike a connection, whose status is a row
   * a monitor keeps up to date, this is the answer to a question somebody just
   * asked. A remembered verdict from an hour ago is worse than none, because it
   * reads as current.
   */
  const [check, setCheck] = useState<McpServerCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const tests = useInterruptible();

  useEffect(() => {
    if (serverId === '') return;
    /*
     * An answer that is no longer wanted is dropped rather than applied.
     *
     * This fills the form from what came back, so a reply landing late writes
     * the stored version over whatever is in the boxes - somebody's typing, or
     * the record they opened after this one. Nothing on screen says it
     * happened: it is the state behind the fields that is replaced, and the
     * state is what the save sends. #324, #862 and #863 were three reports of
     * it on three pages.
     */
    let abandoned = false;
    fetchMcpServer(serverId)
      .then((found) => {
        if (abandoned) return;
        if (found === null) {
          setLoadError(t('That MCP server does not exist, or you do not have access to it.'));
          return;
        }
        setServer(found);
        setName(found.name);
        setAddress(found.address);
        setDescription(found.description ?? '');
        setAuthType(found.authType);
        setHeaders(found.headers);
        secret.reset({ stored: found.secretSet, variable: found.secretVariableId });
      })
      .catch((cause: unknown) => {
        if (abandoned) return;
        setLoadError(cause instanceof Error ? cause.message : t('Could not load the server.'));
      });
    return () => {
      abandoned = true;
    };
  }, [serverId]);

  async function handleReveal() {
    try {
      secret.show((await revealMcpServerSecret(serverId)) ?? '');
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : t('Could not reveal the credentials.'));
    }
  }

  /**
   * The secrets this workspace keeps, and only those. A VALUE is read with the
   * variable listing, and a value on a listing is a value on a screen, so the
   * server refuses one - and offering it here would teach that at the cost of a
   * save.
   */
  const secrets = useMemo(
    () =>
      secretOptions(variables, workspaceId),
    [variables, workspaceId],
  );

  /** The one it already reads, kept in the list even before the list arrives. */
  const offered = useMemo(() => {
    const held = server?.secretVariableId ?? null;
    const called = server?.secretVariableName ?? null;
    if (held === null || called === null) return secrets;
    if (secrets.some((option) => option.value === held)) return secrets;
    return [{ value: held, label: called, hint: server?.secretVariableCatalog ?? '' }, ...secrets];
  }, [server, secrets]);

  function chooseSource(next: SecretSource) {
    secret.choose(next);
    // Reaching for the list is a reason to read it again: somebody about to
    // point this at a secret has often just been to Variables to make it.
    if (next === 'VARIABLE') refreshVariables();
    setSaveError(null);
    setSaved(false);
  }

  function touched() {
    setSaveError(null);
    setSaved(false);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim() === '' || address.trim() === '' || saving) return;

    if (secret.unchosen) {
      setSaveError(t('Choose the workspace secret this server reads its token from.'));
      setSaved(false);
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      const updated = await updateMcpServer(serverId, formInput());
      setServer(updated);
      setDescription(updated.description ?? '');
      setHeaders(updated.headers);
      secret.reset({ stored: updated.secretSet, variable: updated.secretVariableId });
      setSaved(true);
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : t('Could not save the server.'));
    } finally {
      setSaving(false);
    }
  }

  /** What the form holds, as a save sends it - and as Check asks with, before it is saved. */
  function formInput() {
    const sending = secret.sending;
    return {
      name: name.trim(),
      address: address.trim(),
      description: description.trim(),
      authType,
      /*
       * One of the two, never both. A variable sent drops any copy this
       * server held and a token sent drops any reference; sending the pair is
       * refused rather than resolved by precedence, and sending neither is
       * what says "leave the stored one alone".
       */
      ...(sending === null
        ? {}
        : 'variable' in sending
          ? { secretVariableId: sending.variable }
          : { secret: sending.value }),
      headers: headersOrRefusal(headers),
    };
  }

  /**
   * Asks the server whether it is there, and says what it answered.
   *
   * With what is on the screen. It used to check what was saved, so choosing
   * API key, pasting the key and pressing Check asked the server without it -
   * a 401, where the add dialog connected with the same key. Unchanged, the
   * stored check runs, which also updates the status on the list; changed, the
   * form is checked and nothing is saved.
   */
  async function handleCheck() {
    if (checking) {
      tests.stop();
      return;
    }
    if (changed && secret.unchosen) {
      setCheck({ reachable: false, detail: t('Choose the workspace secret this server reads its token from.'), tools: null });
      return;
    }
    const signal = tests.begin();
    setChecking(true);
    setCheck(null);
    try {
      const answer = changed ? await checkMcpServerChanges(serverId, formInput(), signal) : await checkMcpServer(serverId, signal);
      if (tests.current(signal)) setCheck(answer);
    } catch (cause) {
      if (tests.stopped(signal)) return;
      // A check that could not be made is not a server that is unreachable, but
      // to the person waiting it fails the same way and must still say something.
      setCheck({
        reachable: false,
        detail: cause instanceof Error ? cause.message : t('The check could not be made.'),
        tools: null,
      });
    } finally {
      setChecking(false);
    }
  }

  async function handleRemove() {
    await removeMcpServer(serverId);
    navigate(`/workspace/${workspaceId}/integrations`);
  }

  /*
   * Whether there is anything to save: what the fields would send, against
   * what the page last agreed with the server. Save and Discard are off while
   * there is not.
   */
  const changed = useDirty({ name, address, description, authType, headers, sending: secret.sending }, [server]);

  return (
    <AppShell
      scrollContent
      title={server?.name}
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}
    >
      <header className={styles.contentHeader}>
        <p className={styles.breadcrumb}>
          <BackLink to={`/workspace/${workspaceId}/integrations`} label={t('Integrations')} />
          <Link className={styles.crumbLink} to={`/workspace/${workspaceId}/integrations`}>
            {t('Integrations')}
          </Link>
          <span className={styles.crumbSeparator}>/</span>
          <span className={styles.crumbCurrent}>{server?.name ?? '…'}</span>
        </p>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>{server?.name ?? '…'}</h1>
          <img src={penIcon} alt="" width={12} height={12} />
        </div>
      </header>

      {loadError !== null ? (
        <section className={styles.card}>
          <p className={styles.loadError} role="alert">
            {loadError}
          </p>
        </section>
      ) : server === null ? (
        <section className={styles.card}>
          <Loader />
        </section>
      ) : (
        <>
          <form id={formId} className={styles.card} onSubmit={handleSave}>
            <h2 className={styles.cardTitle}>{t('General')}</h2>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="server-name">{t('Name')}</label>
              <div className={styles.inputWrapper}>
                <input
                  id="server-name"
                  name="serverName"
                  className={`${styles.input} ${styles.inputMono}`}
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                />
              </div>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="server-address">{t('Address')}</label>
              <div className={styles.inputWrapper}>
                <input
                  id="server-address"
                  name="serverAddress"
                  className={`${styles.input} ${styles.inputMono}`}
                  type="text"
                  inputMode="url"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  onBlur={() => setAddress(withScheme(address))}
                  required
                />
              </div>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="server-description">{t('Description')}</label>
              <div className={styles.inputWrapper}>
                <input
                  id="server-description"
                  name="serverDescription"
                  className={styles.input}
                  type="text"
                  maxLength={500}
                  placeholder={t("What it is for, e.g. the team's Confluence, read only")}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </div>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="server-auth">{t('Auth Type')}</label>
              <div className={styles.inputWrapper}>
                <Select
                  id="server-auth"
                  name="authType"
                  className={`${styles.input} ${styles.select}`}
                  value={authType}
                  onChange={(picked) => setAuthType(picked as AuthType)}
                  chevron={false}
                >
                  {AUTH_TYPES.map((candidate) => (
                    <option key={candidate} value={candidate} data-hint={authTypeHint(candidate)}>
                      {authTypeLabel(candidate)}
                    </option>
                  ))}
                </Select>
                <img src={chevronDown12Icon} alt="" width={12} height={12} />
              </div>
            </div>

            {authType !== 'NONE' && (
              /*
                The token, and where it comes from - one field, asked for one
                way at a time. The choice belongs beside this field's own name
                rather than above the card: a card-level switch happens to be
                unambiguous where there is one credential and says nothing at
                all where there are two. See components/SecretField.tsx.
              */
              <SecretField
                id="server-secret"
                label={t('Token / Key')}
                field={secret}
                options={offered}
                variablesPath={`/workspace/${workspaceId}/variables`}
                placeholder={secretPlaceholder(authType)}
                hint={t("Whatever the server expects, sent the way the authentication method above says.")}
                onSource={chooseSource}
                onValue={touched}
                onVariable={touched}
                onReveal={() => void handleReveal()}
                broken={
                  server.secretVariableMissing
                    ? t('The workspace secret this token was read from is gone, so this server has nothing to authenticate with. Its address is fine. Point this field at another secret, or give it a value of its own.')
                    : null
                }
              />
            )}

            <hr className={styles.divider} />

            <HeaderRowsEditor headers={headers} onChange={setHeaders} variables={variables} />

            <hr className={styles.divider} />

            {/*
              Whether this server actually answers.

              The same vocabulary a connection's status uses, because it is the
              same question and somebody who has read one row should not have to
              learn a second way of saying it. What differs is that this one is
              asked rather than kept: there is no monitor behind an MCP server,
              so the dot is grey until somebody presses the button.

              The detail is clipped to one line, as a connection's is, with the
              whole of it on hover - a server that refuses can answer with a
              paragraph, and a paragraph in this row would push the button off
              the screen.
            */}
            <div className={styles.statusRow}>
              <span
                className={`${styles.statusDot} ${
                  check === null ? styles.statusIdle : check.reachable ? styles.statusConnected : styles.statusFailed
                }`}
              />
              <span className={styles.statusLabel}>
                {check === null ? t('Not checked') : check.reachable ? t('Connected') : t('Failed')}
              </span>
              <span className={styles.statusDetail} title={check?.detail ?? undefined}>
                {check?.detail ?? t('Ask the server whether it answers, and what it offers.')}
              </span>
              <button
                type="button"
                className={`${styles.testButton} ${styles.statusAction}`}
                onClick={() => void handleCheck()}
                aria-busy={checking}
                data-status-action=""
              >
                {checking ? t('Stop checking') : t('Check')}
              </button>
            </div>

            {saveError !== null && (
              <p className={styles.error} role="alert">
                {saveError}
              </p>
            )}
            {/* Check is on the status line above, beside what it found; Save is in the strip at the foot of the window. */}
          </form>

          {/*
            Which agents hold this, above the way to take it away.

            An agent names a server in its grants and nothing on either page
            said so, so removing one quietly took a capability off however many
            agents had it - the removal un-grants without asking. This is the
            list that has to be read before pressing Remove, which is why it
            sits directly above it. Issue #318.
          */}
          <section className={styles.card}>
            <UsedBy kind="MCP_SERVER" componentId={serverId} />
          </section>

          <section className={`${styles.card} ${styles.dangerCard}`}>
            <h2 className={styles.dangerHeading}>{t('Danger Zone')}</h2>
            <div className={styles.dangerRow}>
              <div className={styles.dangerText}>
                <p className={styles.dangerTitle}>{t('Remove MCP Server')}</p>
                <p className={styles.dangerMessage}>
                  {t('Remove this server from the workspace. This will not delete the server configuration.')}
                </p>
              </div>
              <button type="button" className={styles.dangerAction} onClick={handleRemove}>
                {t('Remove')}
              </button>
            </div>
          </section>
        </>
      )}
      {/* Save floats at the foot of the window, in view wherever the reader has scrolled to - and above the AI button. */}
      {server !== null && (
        <SaveBar>
          {saved && saveError === null && <p className={styles.savedNote}>{t('Saved.')}</p>}
          <DiscardButton onDiscard={onDiscard} disabled={saving || !changed} />
          <button
            type="submit"
            form={formId}
            className={styles.save}
            disabled={name.trim() === '' || address.trim() === '' || saving || !changed}
          >
            {saving ? t('Saving…') : t('Save Changes')}
          </button>
        </SaveBar>
      )}
    </AppShell>
  );
}

/**
 * The page, started over by Discard.
 *
 * Discard puts every field back to what the server holds. This page keeps
 * its drafts across many fields and sections, so rather than a second copy
 * of the code that fills them, the page is drawn again from the start and
 * fills them the one way it always does - a round trip, which is the price
 * of there being one way.
 */
export function McpServerSettingsPage(props: McpServerSettingsPageProps) {
  const [discards, setDiscards] = useState(0);
  return <McpServerSettingsView key={discards} {...props} onDiscard={() => setDiscards((held) => held + 1)} />;
}
