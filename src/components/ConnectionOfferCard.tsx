import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';

import {
  createOfferedConnection,
  dismissRequest,
  type ConnectionOffer,
  type InteractionRequest,
} from '../api/interactions';
import {
  authTypeLabel,
  fetchPluginConnectionTypes,
  headersToSend,
  secretPlaceholder,
  testNewWorkspaceConnection,
  type AuthType,
  type ConnectionDraftCheck,
  type ConnectionType,
  type HttpHeader,
  type MailSecurity,
  type NewWorkspaceConnectionInput,
  type PluginConnectionType,
} from '../api/integrations';
import { t, tf } from '../i18n';
import { useWorkspaceVariables } from '../pages/workspace/workspaceVariables';
import { AgentHttpPathsField, READING_METHODS } from './AgentHttpPathsField';
import dialog from './Dialog.module.css';
import { HeaderRowsEditor } from './HeaderRowsEditor';
import styles from './InteractionCard.module.css';
import { ClientCertificateFields } from './ClientCertificateFields';
import { ConnectionGuide } from './ConnectionGuide';
import { Markdown } from './Markdown';
import { PluginFieldsEditor, pluginFieldValues } from './PluginFieldsEditor';
import own from './ConnectionOfferCard.module.css';
import { Select } from './Select';
import { SecretField, secretOptions, useSecretField } from './SecretField';
import type { SecretFieldHandle, SecretSource } from './SecretField';
import { useInterruptible } from './useInterruptible';

const AUTH_TYPES: AuthType[] = ['NONE', 'API_KEY', 'BEARER_TOKEN', 'BASIC'];
const SECURITIES: MailSecurity[] = ['STARTTLS', 'TLS', 'NONE'];

/** What each kind is called on the card, as the Add Connection dialog calls it. */
function typeLabel(type: ConnectionType): string {
  switch (type) {
    case 'HTTP':
      return t('HTTP endpoint');
    case 'SMTP':
      return t('Email (SMTP)');
    case 'IMAP':
      return t('Email inbox (IMAP)');
    case 'SMPP':
      return t('Text messages (SMPP)');
    case 'TEAMS':
      return t('Microsoft Teams bot');
    case 'SLACK':
      return 'Slack';
    case 'REDDIT':
      return 'Reddit';
  }
}

/** The port each kind listens on by default, where the agent named none. */
function defaultPort(type: ConnectionType, security: MailSecurity): number {
  if (type === 'IMAP') return security === 'TLS' ? 993 : 143;
  if (type === 'SMPP') return security === 'TLS' ? 3550 : 2775;
  return security === 'TLS' ? 465 : security === 'NONE' ? 25 : 587;
}

interface ConnectionOfferCardProps {
  request: InteractionRequest;
  offer: ConnectionOffer;
  onAnswered?: (request: InteractionRequest) => void;
}

/**
 * An agent's offer of a connection, filled in where the person is reading.
 *
 * The agent proposed the kind, the name, the address and the settings, and
 * named the credential fields without their values; the person checks the
 * proposal, types the credential - or points it at a workspace secret - and
 * presses Create, which makes the connection as the Integrations page does and
 * gives it to the agent where they may. The credential goes from this form to
 * the server and nowhere else: the agent is told the connection's name and id.
 */
export function ConnectionOfferCard({ request, offer, onAnswered }: ConnectionOfferCardProps) {
  const setting = (name: string) => offer.settings.find((one) => one.name === name)?.value ?? '';
  const workspaceId = offer.workspaceId;
  const type = offer.type;
  const open = request.chosen === null;

  /** The plugin's kind of connection offered, once the loaded plugins have been asked; null for a built-in kind. */
  const [pluginKind, setPluginKind] = useState<PluginConnectionType | null>(null);
  /** The plugin has been asked, and has no such kind any more: nothing could be made of the offer. */
  const [kindGone, setKindGone] = useState(false);
  const pluginType = offer.pluginType;
  useEffect(() => {
    if (pluginType === null || !open || !offer.mayCreate) return;
    let current = true;
    fetchPluginConnectionTypes()
      .then((found) => {
        if (!current) return;
        const kind = found.find((one) => one.id === pluginType) ?? null;
        setPluginKind(kind);
        setKindGone(kind === null);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [pluginType, open, offer.mayCreate]);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>(
    Object.fromEntries(offer.settings.map((one) => [one.name, one.value])),
  );
  const kindName = offer.pluginLabel ?? pluginType ?? typeLabel(type);

  const [name, setName] = useState(offer.name);
  const [description, setDescription] = useState(offer.description ?? '');
  const [url, setUrl] = useState(offer.address ?? '');
  const [authType, setAuthType] = useState<AuthType>(
    (AUTH_TYPES as string[]).includes(setting('authType')) ? (setting('authType') as AuthType) : 'BEARER_TOKEN',
  );
  const startingSecurity: MailSecurity = (SECURITIES as string[]).includes(setting('security'))
    ? (setting('security') as MailSecurity)
    : type === 'IMAP'
      ? 'TLS'
      : type === 'SMPP'
        ? 'NONE'
        : 'STARTTLS';
  const [security, setSecurity] = useState<MailSecurity>(startingSecurity);
  const [port, setPort] = useState(setting('port') || String(defaultPort(type, startingSecurity)));
  const [username, setUsername] = useState(setting('username'));
  const [from, setFrom] = useState(setting('from'));
  const [folder, setFolder] = useState(setting('folder'));
  const [clientId, setClientId] = useState(setting('clientId'));
  const [tenantId, setTenantId] = useState(setting('tenantId'));
  const [headers, setHeaders] = useState<HttpHeader[]>(
    offer.headers.length > 0 ? offer.headers.map((one) => ({ name: one.name, value: one.value })) : [{ name: '', value: '' }],
  );
  const [httpPaths, setHttpPaths] = useState(setting('httpPaths') === 'true');
  const [httpMethods, setHttpMethods] = useState<string[]>(
    setting('httpMethods') !== '' ? setting('httpMethods').split(',') : READING_METHODS,
  );

  const secret = useSecretField();
  const appToken = useSecretField();
  const userToken = useSecretField();
  const clientCertificate = useSecretField();
  const clientKey = useSecretField();
  const clientKeyPassword = useSecretField();
  const { variables, refresh } = useWorkspaceVariables(workspaceId);
  const secrets = useMemo(() => secretOptions(variables, workspaceId), [variables, workspaceId]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const tests = useInterruptible();
  const [tested, setTested] = useState<ConnectionDraftCheck | null>(null);

  const http = type === 'HTTP';
  const slack = type === 'SLACK';
  const mailServer = type === 'SMTP' || type === 'IMAP' || type === 'SMPP';
  const app = type === 'REDDIT' || type === 'TEAMS';
  /** The one credential every kind but a relay or an open endpoint asks for. */
  const asksSecret = http ? authType !== 'NONE' : type !== 'SMTP' || offer.credentials.includes('secret');
  const asksAppToken = slack && offer.credentials.includes('appToken');
  const asksUserToken = slack && offer.credentials.includes('userToken');

  // A result stays only while it describes what is on the form.
  useEffect(() => {
    setTested(null);
  }, [url, authType, port, security, username, clientId, tenantId, JSON.stringify(secret.sending)]);

  const complete =
    name.trim() !== '' &&
    !secret.unchosen &&
    !appToken.unchosen &&
    !userToken.unchosen &&
    (!asksSecret || secret.answered) &&
    !kindGone &&
    !clientCertificate.unchosen &&
    !clientKey.unchosen &&
    !clientKeyPassword.unchosen &&
    (!(http || mailServer) || url.trim() !== '' || (pluginKind?.defaultUrl ?? '') !== '') &&
    (!app || clientId.trim() !== '') &&
    (type !== 'TEAMS' || tenantId.trim() !== '') &&
    (type !== 'IMAP' && type !== 'SMPP' ? true : username.trim() !== '') &&
    (type !== 'SMPP' || from.trim() !== '');

  function chooseSource(field: SecretFieldHandle, next: SecretSource) {
    field.choose(next);
    if (next === 'VARIABLE') refresh();
    setError(null);
  }

  /** One credential field's answer, in the names the create input gives it. */
  function sent(field: SecretFieldHandle, own: string, variable: string): Partial<NewWorkspaceConnectionInput> {
    const sending = field.sending;
    if (sending === null) return {};
    return 'variable' in sending ? { [variable]: sending.variable } : { [own]: sending.value.trim() || undefined };
  }

  /** The form as the create input takes it - the Add Connection dialog's shape. */
  function drafted(): NewWorkspaceConnectionInput {
    const rows = headersToSend(headers);
    if ('refused' in rows) throw new Error(rows.refused);
    return {
      workspaceId,
      name: name.trim(),
      description: description.trim() || undefined,
      type,
      pluginType: pluginType ?? undefined,
      url: http || mailServer ? url.trim() : undefined,
      authType: http ? authType : mailServer ? 'NONE' : undefined,
      ...(asksSecret ? sent(secret, 'secret', 'secretVariableId') : {}),
      ...(asksAppToken ? sent(appToken, 'appToken', 'appTokenVariableId') : {}),
      ...(asksUserToken ? sent(userToken, 'userToken', 'userTokenVariableId') : {}),
      ...(mailServer
        ? {
            smtpPort: Number(port) || undefined,
            smtpSecurity: security,
            smtpUsername: username.trim() || undefined,
            ...(type !== 'IMAP' ? { smtpFrom: from.trim() || undefined } : { mailFolder: folder.trim() || undefined }),
          }
        : {}),
      ...(app ? { clientId: clientId.trim() } : {}),
      ...(type === 'TEAMS' ? { tenantId: tenantId.trim() } : {}),
      headers: http ? rows.headers : [],
      ...(http ? { agentHttpPaths: httpPaths, agentHttpMethods: httpMethods } : {}),
      ...(pluginKind?.clientCertificate === true
        ? {
            ...sent(clientCertificate, 'clientCertificate', 'clientCertificateVariableId'),
            ...sent(clientKey, 'clientKey', 'clientKeyVariableId'),
            ...sent(clientKeyPassword, 'clientKeyPassword', 'clientKeyPasswordVariableId'),
          }
        : {}),
      ...(pluginKind?.fields?.length ? { pluginFields: pluginFieldValues(pluginKind.fields, fieldValues) } : {}),
    };
  }

  async function handleTest() {
    if (testing) {
      tests.stop();
      return;
    }
    const signal = tests.begin();
    setTesting(true);
    setError(null);
    setTested(null);
    try {
      const answer = await testNewWorkspaceConnection(drafted(), signal);
      if (tests.current(signal)) setTested(answer);
    } catch (cause) {
      if (!tests.stopped(signal)) setError(cause instanceof Error ? cause.message : t('Could not test the connection.'));
    } finally {
      setTesting(false);
    }
  }

  async function send(answering: () => Promise<InteractionRequest>) {
    setBusy(true);
    setError(null);
    try {
      onAnswered?.(await answering());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not send the answer.'));
    } finally {
      setBusy(false);
    }
  }

  function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!complete || busy) return;
    let input: NewWorkspaceConnectionInput;
    try {
      input = drafted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not add the connection.'));
      return;
    }
    void send(() => createOfferedConnection(request.id, input));
  }

  const agent = offer.agentName ?? request.askedBy ?? t('The agent');
  const variablesPath = `/workspace/${workspaceId}/variables`;
  const howHint = offer.how !== null ? <Markdown>{offer.how}</Markdown> : t('Stored encrypted, and never shown to the agent.');

  return (
    <div
      className={open ? `${styles.card} ${styles.open}` : styles.card}
      data-interaction={request.id}
      data-interaction-kind={request.kind}
      data-interaction-open={open ? 'true' : 'false'}
      data-connection-offer=""
    >
      <span className={styles.badge}>{t('Connection')}</span>
      <p className={styles.question} data-connection-offer-why="">
        {tf('{agent} offers to set up a connection ({type}): {why}', { agent, type: kindName, why: offer.why })}
      </p>
      {!open ? (
        <p className={styles.outcome} data-interaction-outcome="">
          {request.chosen === 'dismissed' ? t('Dismissed') : (request.outcome ?? '')}
          {request.chosenBy !== null && <span className={styles.by}> · {request.chosenBy}</span>}
          {offer.connectionId !== null && (
            <>
              {' · '}
              <Link to={`/workspace/${workspaceId}/integrations/connections/${offer.connectionId}`} data-connection-offer-made="">
                {t('Open the connection')}
              </Link>
            </>
          )}
        </p>
      ) : !offer.mayCreate ? (
        <>
          <p className={own.note} data-connection-offer-refused="">
            {t('You may not add connections to this workspace, so you cannot create this one here.')}{' '}
            <Link to={offer.integrationsUrl}>{t('Integrations')}</Link>
          </p>
          <div className={styles.options}>
            <button
              type="button"
              className={styles.option}
              disabled={busy}
              onClick={() => void send(() => dismissRequest(request.id))}
              data-interaction-dismiss=""
            >
              {t('Dismiss')}
            </button>
          </div>
        </>
      ) : (
        <form className={own.form} onSubmit={handleCreate} data-connection-offer-form="">
          <div className={own.grid}>
            <div className={dialog.field}>
              <label className={dialog.label} htmlFor={`offer-${request.id}-name`}>{t('Name')}</label>
              <div className={dialog.inputWrapper}>
                <input
                  id={`offer-${request.id}-name`}
                  className={dialog.input}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  data-connection-offer-name=""
                />
              </div>
            </div>
            {(http || mailServer) && (
              <div className={dialog.field}>
                <label className={dialog.label} htmlFor={`offer-${request.id}-url`}>{http ? t('URL') : t('Host')}</label>
                <div className={dialog.inputWrapper}>
                  <input
                    id={`offer-${request.id}-url`}
                    className={dialog.input}
                    value={url}
                    placeholder={pluginKind?.defaultUrl ?? pluginKind?.urlPlaceholder ?? undefined}
                    onChange={(event) => setUrl(event.target.value)}
                    data-connection-offer-url=""
                  />
                </div>
              </div>
            )}
            <div className={`${dialog.field} ${own.wide}`}>
              <label className={dialog.label} htmlFor={`offer-${request.id}-description`}>{t('Description')}</label>
              <div className={dialog.inputWrapper}>
                <input
                  id={`offer-${request.id}-description`}
                  className={dialog.input}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </div>
            </div>
            {http && (
              <div className={dialog.field}>
                <label className={dialog.label} htmlFor={`offer-${request.id}-auth`}>{t('Authentication')}</label>
                <div className={dialog.inputWrapper}>
                  <Select
                    id={`offer-${request.id}-auth`}
                    className={`${dialog.input} ${dialog.select}`}
                    value={authType}
                    onChange={(next) => setAuthType(next as AuthType)}
                    data-connection-offer-auth=""
                  >
                    {AUTH_TYPES.map((one) => (
                      <option key={one} value={one}>{authTypeLabel(one)}</option>
                    ))}
                  </Select>
                </div>
              </div>
            )}
            {mailServer && (
              <>
                <div className={dialog.field}>
                  <label className={dialog.label} htmlFor={`offer-${request.id}-security`}>{t('Security')}</label>
                  <div className={dialog.inputWrapper}>
                    <Select
                      id={`offer-${request.id}-security`}
                      className={`${dialog.input} ${dialog.select}`}
                      value={security}
                      onChange={(chosen) => {
                        const next = chosen as MailSecurity;
                        if (port === String(defaultPort(type, security))) setPort(String(defaultPort(type, next)));
                        setSecurity(next);
                      }}
                    >
                      {SECURITIES.map((one) => (
                        <option key={one} value={one}>{one === 'NONE' ? t('None') : one === 'TLS' ? t('TLS (implicit)') : one}</option>
                      ))}
                    </Select>
                  </div>
                </div>
                <div className={dialog.field}>
                  <label className={dialog.label} htmlFor={`offer-${request.id}-port`}>{t('Port')}</label>
                  <div className={dialog.inputWrapper}>
                    <input
                      id={`offer-${request.id}-port`}
                      className={dialog.input}
                      inputMode="numeric"
                      value={port}
                      onChange={(event) => setPort(event.target.value.replace(/[^0-9]/g, ''))}
                    />
                  </div>
                </div>
                <div className={dialog.field}>
                  <label className={dialog.label} htmlFor={`offer-${request.id}-username`}>
                    {type === 'SMPP' ? t('System ID') : t('Username')}
                  </label>
                  <div className={dialog.inputWrapper}>
                    <input
                      id={`offer-${request.id}-username`}
                      className={dialog.input}
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                    />
                  </div>
                </div>
                {type === 'IMAP' ? (
                  <div className={dialog.field}>
                    <label className={dialog.label} htmlFor={`offer-${request.id}-folder`}>{t('Folder')}</label>
                    <div className={dialog.inputWrapper}>
                      <input
                        id={`offer-${request.id}-folder`}
                        className={dialog.input}
                        value={folder}
                        placeholder="INBOX"
                        onChange={(event) => setFolder(event.target.value)}
                      />
                    </div>
                  </div>
                ) : (
                  <div className={dialog.field}>
                    <label className={dialog.label} htmlFor={`offer-${request.id}-from`}>
                      {type === 'SMPP' ? t('Sender') : t('From')}
                    </label>
                    <div className={dialog.inputWrapper}>
                      <input
                        id={`offer-${request.id}-from`}
                        className={dialog.input}
                        value={from}
                        onChange={(event) => setFrom(event.target.value)}
                      />
                    </div>
                  </div>
                )}
              </>
            )}
            {app && (
              <div className={dialog.field}>
                <label className={dialog.label} htmlFor={`offer-${request.id}-client`}>
                  {type === 'TEAMS' ? t("Bot's app ID") : t('Client ID')}
                </label>
                <div className={dialog.inputWrapper}>
                  <input
                    id={`offer-${request.id}-client`}
                    className={dialog.input}
                    value={clientId}
                    onChange={(event) => setClientId(event.target.value)}
                  />
                </div>
              </div>
            )}
            {type === 'TEAMS' && (
              <div className={dialog.field}>
                <label className={dialog.label} htmlFor={`offer-${request.id}-tenant`}>{t('Tenant ID')}</label>
                <div className={dialog.inputWrapper}>
                  <input
                    id={`offer-${request.id}-tenant`}
                    className={dialog.input}
                    value={tenantId}
                    onChange={(event) => setTenantId(event.target.value)}
                  />
                </div>
              </div>
            )}
          </div>

          {asksSecret && (
            <div data-connection-offer-secret="secret">
              <SecretField
                id={`offer-${request.id}-secret`}
                label={
                  slack ? t('Bot token') : mailServer ? t('Password') : app ? t('Client secret') : authTypeLabel(authType)
                }
                required={type !== 'SMTP'}
                field={secret}
                options={secrets}
                variablesPath={variablesPath}
                placeholder={slack ? 'xoxb-...' : http ? secretPlaceholder(authType) : undefined}
                hint={howHint}
                onSource={(next) => chooseSource(secret, next)}
                onValue={() => setError(null)}
              />
            </div>
          )}
          {asksAppToken && (
            <div data-connection-offer-secret="appToken">
              <SecretField
                id={`offer-${request.id}-app-token`}
                label={t('App-Level Token')}
                field={appToken}
                options={secrets}
                variablesPath={variablesPath}
                placeholder="xapp-..."
                hint={howHint}
                onSource={(next) => chooseSource(appToken, next)}
              />
            </div>
          )}
          {asksUserToken && (
            <div data-connection-offer-secret="userToken">
              <SecretField
                id={`offer-${request.id}-user-token`}
                label={t('User Token')}
                field={userToken}
                options={secrets}
                variablesPath={variablesPath}
                placeholder="xoxp-..."
                hint={howHint}
                onSource={(next) => chooseSource(userToken, next)}
              />
            </div>
          )}
          {pluginKind !== null && (
            <PluginFieldsEditor
              fields={pluginKind.fields ?? []}
              values={fieldValues}
              onChange={setFieldValues}
              styles={{ field: dialog.field, label: dialog.label, labelWithHint: dialog.labelWithHint, inputWrapper: dialog.inputWrapper, input: dialog.input }}
              idPrefix={`offer-${request.id}-field`}
            />
          )}
          {pluginKind?.clientCertificate === true && (
            <ClientCertificateFields
              certificateField={clientCertificate}
              keyField={clientKey}
              passwordField={clientKeyPassword}
              options={secrets}
              variablesPath={variablesPath}
              onSource={chooseSource}
              onChange={() => setError(null)}
              idPrefix={`offer-${request.id}`}
            />
          )}
          {pluginKind !== null && (pluginKind.guide?.trim() ?? '') !== '' && <ConnectionGuide kind={pluginKind} />}
          {kindGone && (
            <p className={styles.error} role="alert" data-connection-offer-kind-gone="">
              {tf('No loaded plugin has the connection type {type} any more, so this one cannot be created.', { type: kindName })}
            </p>
          )}
          {offer.how !== null && (
            <div className={own.how} data-connection-offer-how="">
              <Markdown>{offer.how}</Markdown>
            </div>
          )}

          {http && (
            <>
              <HeaderRowsEditor headers={headers} onChange={setHeaders} compact />
              <AgentHttpPathsField
                allowed={httpPaths}
                onAllowed={setHttpPaths}
                methods={httpMethods}
                onMethods={setHttpMethods}
                compact
              />
            </>
          )}

          <p className={own.note} data-connection-offer-grant={offer.mayGrant ? 'yes' : 'no'}>
            {offer.mayGrant
              ? tf('Create also gives it to {agent}. What you type here is stored encrypted and never shown to {agent}.', { agent })
              : tf('You may not change {agent}, so an administrator has to give it the connection afterwards. What you type here is never shown to {agent}.', { agent })}
          </p>

          {tested !== null && (
            <p
              className={tested.status === 'CONNECTED' ? dialog.testPassed : dialog.testFailed}
              data-connection-offer-tested={tested.status}
              role="status"
            >
              {tested.status === 'CONNECTED' ? t('Connected') : t('Failed')}: {tested.message}
            </p>
          )}

          <div className={styles.options}>
            <button
              type="submit"
              className={`${styles.option} ${styles.primary}`}
              disabled={busy || !complete}
              data-connection-offer-create=""
            >
              {t('Create')}
            </button>
            <button
              type="button"
              className={styles.option}
              disabled={busy || !complete}
              onClick={() => void handleTest()}
              data-connection-offer-test=""
            >
              {testing ? t('Stop') : t('Test')}
            </button>
            <button
              type="button"
              className={styles.option}
              disabled={busy}
              onClick={() => void send(() => dismissRequest(request.id))}
              data-interaction-dismiss=""
            >
              {t('Dismiss')}
            </button>
            <Link className={own.elsewhere} to={offer.integrationsUrl}>{t('Open on the Integrations page')}</Link>
          </div>
        </form>
      )}
      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
