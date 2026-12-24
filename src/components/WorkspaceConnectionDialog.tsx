import { PluginFieldsEditor, pluginFieldValues } from './PluginFieldsEditor';
import { ClientCertificateFields } from './ClientCertificateFields';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import {
  authTypeHint, authTypeLabel, secretPlaceholder,
  createWorkspaceConnection,
  testNewWorkspaceConnection,
  type ConnectionDraftCheck,
  type NewWorkspaceConnectionInput,
  fetchPluginConnectionTypes,
  fetchPluginConnectionPresets,
  pluginKindOptionLabel,
  headersToSend,
} from '../api/integrations';
import type {
  AuthType,
  ConnectionType,
  HttpHeader,
  MailSecurity,
  PluginConnectionPreset,
  PluginConnectionType,
  WorkspaceConnection,
} from '../api/integrations';
import chevronDown12Icon from '../assets/chevron-down-12.svg';
import lockIcon from '../assets/lock-keyhole.svg';
import styles from './Dialog.module.css';
import { FieldHint } from './FieldHint';
import { HeaderRowsEditor } from './HeaderRowsEditor';
import { AgentHttpPathsField, READING_METHODS } from './AgentHttpPathsField';
import { SecretField, useSecretField, secretOptions } from './SecretField';
import type { SecretFieldHandle, SecretSource } from './SecretField';
import { useWorkspaceVariables } from '../pages/workspace/workspaceVariables';
import { t, tf } from '../i18n';
import { withScheme } from './address';
import { ConnectionGuide } from './ConnectionGuide';
import { Select } from './Select';
import { Link } from 'react-router-dom';
import plusIcon from '../assets/plus.svg';
import own from './WorkspaceConnectionDialog.module.css';
import { useInterruptible } from './useInterruptible';

export interface WorkspaceConnectionDialogProps {
  open: boolean;
  workspaceId: string;
  onClose: () => void;
  onCreated: (connection: WorkspaceConnection) => void;
  /** Whether the person may load plugins, which is where more kinds of connection come from. */
  admin?: boolean;
  /** What to start with instead of an empty form: a connection an agent offered somewhere a card could not be drawn. */
  initial?: ConnectionPrefill;
}

/** The fields a link to the Integrations page may fill in; see `connection_offer`. */
export interface ConnectionPrefill {
  type?: string;
  name?: string;
  url?: string;
  description?: string;
}

const TYPES: ConnectionType[] = ['SLACK', 'TEAMS', 'SMTP', 'IMAP', 'SMPP', 'REDDIT', 'HTTP'];
const AUTH_TYPES: AuthType[] = ['NONE', 'API_KEY', 'BEARER_TOKEN', 'BASIC', 'GITHUB_APP'];

const TYPE_LABELS: Record<ConnectionType, string> = {
  SLACK: 'Slack',
  SMTP: t('Email (SMTP)'),
  IMAP: t('Email inbox (IMAP)'),
  SMPP: t('Text messages (SMPP)'),
  REDDIT: 'Reddit',
  TEAMS: t('Microsoft Teams bot'),
  HTTP: t('HTTP endpoint'),
};

/**
 * How the session is secured, and the port each one is listened for on.
 *
 * The port follows the choice rather than being asked for from nothing: somebody
 * who knows their server does STARTTLS knows it is 587, and the field is still
 * there to type over for the deployment where it is not.
 */
const SECURITY: { value: MailSecurity; label: string; port: number }[] = [
  { value: 'STARTTLS', label: 'STARTTLS', port: 587 },
  { value: 'TLS', label: t('TLS (implicit)'), port: 465 },
  { value: 'NONE', label: t('None'), port: 25 },
];

/**
 * The same three for reading a mailbox, on IMAP's ports - TLS first, because
 * 993 is what every public mailbox provider listens on.
 */
/** An SMS gateway: plain on 2775, the protocol's own port, or TLS where the gateway offers it - commonly 3550. */
const SMPP_SECURITY: { value: MailSecurity; label: string; port: number }[] = [
  { value: 'NONE', label: t('None'), port: 2775 },
  { value: 'TLS', label: t('TLS (implicit)'), port: 3550 },
];

const IMAP_SECURITY: { value: MailSecurity; label: string; port: number }[] = [
  { value: 'TLS', label: t('TLS (implicit)'), port: 993 },
  { value: 'STARTTLS', label: 'STARTTLS', port: 143 },
  { value: 'NONE', label: t('None'), port: 143 },
];

/**
 * Add Connection, from the connection modals frame: the workspace's own connection.
 *
 * Slack asks for what Slack actually needs — a bot token to call the API with,
 * and optionally an app-level token to open a websocket on — rather than the
 * generic auth type and single secret, which cannot hold two credentials.
 *
 * There used to be two Slack entries here, one that could only send and one that
 * could also listen, and choosing between them meant knowing which of Slack's
 * tokens you had before you had looked. There is one now: the app-level token is
 * what separates them, so leaving it out is how you say you only want to send.
 *
 * The URL, the auth type and the custom headers are not asked for either. The
 * server writes all three itself for a Slack connection and ignores whatever
 * arrives in them, so a form that demanded a URL was demanding it for nothing.
 */
export function WorkspaceConnectionDialog({ open, workspaceId, onClose, onCreated, admin = false, initial }: WorkspaceConnectionDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  /** The form's column, whose height the guide beside it starts at. */
  const fieldsRef = useRef<HTMLDivElement>(null);
  const [fieldsHeight, setFieldsHeight] = useState<number | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  /**
   * What the Type menu is on: a core kind, or the id of a kind a plugin
   * declares. Issue #363. One value rather than a type and a label side by
   * side, because the menu is one control and a plugin kind's id - `key/name` -
   * cannot be mistaken for SLACK, SMTP or HTTP.
   */
  const [choice, setChoice] = useState('');
  /** The plugin kinds on offer, read when the dialog opens; empty where no plugin declares one. */
  const [kinds, setKinds] = useState<PluginConnectionType[]>([]);
  /**
   * The presets of built-in kinds the loaded plugins declare - Gmail's SMTP and
   * IMAP servers. On the same menu, under the same heading, and by their own
   * ids, which cannot be mistaken for a core kind any more than a plugin kind's.
   */
  const [presets, setPresets] = useState<PluginConnectionPreset[]>([]);
  const [url, setUrl] = useState('');
  const [authType, setAuthType] = useState<AuthType>('BEARER_TOKEN');
  /**
   * The credentials, one handle each.
   *
   * `secret` is whichever of the three names the chosen kind gives it - the
   * mail password, Slack's bot token, an HTTP endpoint's token - because it is
   * one column underneath and only ever one of them is on screen. `appToken` is
   * a second credential and therefore a second handle, which is the whole of
   * #244: a Slack connection can read its bot token from a workspace secret
   * while keeping its app-level token of its own, and one switch above the
   * dialog could not say that.
   */
  const secret = useSecretField();
  const appToken = useSecretField();
  const userToken = useSecretField();
  /** A client certificate and its key, for a kind whose far end may ask for one (mutual TLS). */
  const clientCertificate = useSecretField();
  const clientKey = useSecretField();
  const clientKeyPassword = useSecretField();
  const { variables, refresh: refreshVariables } = useWorkspaceVariables(workspaceId);
  const [smtpUsername, setSmtpUsername] = useState('');
  const [smtpFrom, setSmtpFrom] = useState('');
  const [smtpSecurity, setSmtpSecurity] = useState<MailSecurity>('STARTTLS');
  const [smtpPort, setSmtpPort] = useState('587');
  /** The folder an IMAP connection reads; empty is the inbox. */
  const [mailFolder, setMailFolder] = useState('');
  /** A Reddit app's client id; its secret is `secret`. */
  const [clientId, setClientId] = useState('');
  /** A Teams bot's directory; its app id is `clientId`, its client secret `secret`. */
  const [tenantId, setTenantId] = useState('');
  /** A GitHub App connection's installation; its App id is `clientId`, its private key `secret`. */
  const [installationId, setInstallationId] = useState('');
  const [headers, setHeaders] = useState<HttpHeader[]>([{ name: '', value: '' }]);
  const [agentHttpPaths, setAgentHttpPaths] = useState(false);
  const [agentHttpMethods, setAgentHttpMethods] = useState<string[]>(READING_METHODS);
  /** The values for the fields the chosen plugin kind declares, by name. */
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const tests = useInterruptible();
  /** What the last Test found, cleared when what it tested changes. */
  const [tested, setTested] = useState<ConnectionDraftCheck | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;

    if (open && !dialog.open) {
      setName(initial?.name ?? '');
      setDescription(initial?.description ?? '');
      // Only a core kind here: a plugin's waits for the kinds to be read, below. Anything else starts unchosen.
      setChoice((TYPES as string[]).includes(initial?.type ?? '') ? (initial?.type ?? '') : '');
      setUrl(initial?.url ?? '');
      setAuthType('BEARER_TOKEN');
      secret.clear();
      appToken.clear();
      userToken.clear();
      clientCertificate.clear();
      clientKey.clear();
      clientKeyPassword.clear();
      setSmtpUsername('');
      setSmtpFrom('');
      setSmtpSecurity('STARTTLS');
      setSmtpPort('587');
      setMailFolder('');
      setClientId('');
      setInstallationId('');
      setHeaders([{ name: '', value: '' }]);
      setFieldValues({});
      setError(null);
      setSubmitting(false);
      setTesting(false);
      setTested(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  /*
   * Read each time the dialog opens rather than once: a plugin loaded while
   * this page was up should be on the menu the next time it is opened. A read
   * that fails leaves the core kinds, which is the menu as it always was.
   */
  useEffect(() => {
    if (!open) return;
    let current = true;
    fetchPluginConnectionTypes()
      .then((found) => {
        if (!current) return;
        setKinds(found);
        // A link may name a plugin's kind, which is known only now; whatever was chosen meanwhile stands.
        const linked = found.find((kind) => kind.id === initial?.type);
        if (linked !== undefined) setChoice((chosen) => (chosen === '' ? linked.id : chosen));
      })
      .catch(() => {
        if (current) setKinds([]);
      });
    // Never refused: an older server, or none declared, is an empty list.
    void fetchPluginConnectionPresets().then((found) => {
      if (current) setPresets(found);
    });
    return () => {
      current = false;
    };
  }, [open]);

  /** The plugin kind chosen, when the menu is on one. */
  const pluginKind = kinds.find((kind) => kind.id === choice) ?? null;
  /** The plugin preset chosen, when the menu is on one: the built-in kind's form, filled in. */
  const preset = pluginKind === null ? (presets.find((one) => one.id === choice) ?? null) : null;
  /** Whether the host is the preset's, and so shown rather than typed. */
  const presetHost = (preset?.url ?? '') !== '';
  /** Whether the chosen kind brings a setup guide, which the dialog then makes room for beside the form. */
  const guided = (pluginKind?.guide?.trim() ?? preset?.guide?.trim() ?? '') !== '';
  // Followed as the form grows and shrinks - a Slack connection asks for more than a plain one.
  useEffect(() => {
    const fields = fieldsRef.current;
    if (!guided || fields === null) return;
    const watcher = new ResizeObserver(() => setFieldsHeight(fields.getBoundingClientRect().height));
    watcher.observe(fields);
    return () => watcher.disconnect();
  }, [guided]);

  /** What the server is told the connection is: a plugin kind is an HTTP one wearing a label. */
  const type: ConnectionType | '' =
    pluginKind !== null ? 'HTTP' : preset !== null ? preset.basedOn : (choice as ConnectionType | '');

  /** Whether the chosen kind has an address of its own, so the URL may be left empty and the server fills it in. */
  const defaulted = (pluginKind?.defaultUrl ?? '') !== '';
  const slack = type === 'SLACK';
  const mail = type === 'SMTP';
  /** A mailbox to read: a mail server too, with a login it cannot do without. */
  const imap = type === 'IMAP';
  /** An SMS gateway: a server named by host and port, with a system id, a password and a sender - a mail server's shape. */
  const smpp = type === 'SMPP';
  const mailServer = mail || imap || smpp;
  /** A Reddit app: Reddit's one API, so no address, and an id and a secret to ask it with. */
  const reddit = type === 'REDDIT';
  /** A Teams bot: the Bot Framework, so no address either, and an app id, a tenant and a secret. */
  const teams = type === 'TEAMS';
  /** A kind that is an app asking for its own token: no address, no auth type, no headers. */
  const app = reddit || teams;
  /** An HTTP endpoint signing in as a GitHub App: an App id, an installation and a private key instead of a token. */
  const githubApp = !slack && !mailServer && !app && authType === 'GITHUB_APP';
  const securities = imap ? IMAP_SECURITY : smpp ? SMPP_SECURITY : SECURITY;
  const complete =
    name.trim() !== '' &&
    type !== '' &&
    // A picker left on its placeholder is a field that has not been answered,
    // whichever of them it is.
    !secret.unchosen &&
    !appToken.unchosen &&
    !userToken.unchosen &&
    !clientKey.unchosen &&
    !clientCertificate.unchosen &&
    !clientKeyPassword.unchosen &&
    (slack
      ? // The bot token alone, from either source. An app-level token is what
        // makes the connection listen as well as send, and a connection that
        // only sends is a whole half of what people use this for.
        secret.answered
      : reddit
        ? clientId.trim() !== '' && secret.answered
      : teams
        ? clientId.trim() !== '' && tenantId.trim() !== '' && secret.answered
      : // A mail server has to be told who it sends as. The login is not
        // required: a relay inside a network often authenticates nobody.
        // From a preset there is always a login and its password, and the
        // account is the sender unless another is typed.
        mail
        ? url.trim() !== '' &&
          (preset === null ? smtpFrom.trim() !== '' : smtpUsername.trim() !== '' && secret.answered)
        : // A mailbox is somebody's: there is always a login, and its password.
          imap
          ? url.trim() !== '' && smtpUsername.trim() !== '' && secret.answered
          : // A gateway has a system id, its password and the sender a phone shows.
            smpp
            ? url.trim() !== '' && smtpUsername.trim() !== '' && secret.answered && smtpFrom.trim() !== ''
            : githubApp
              ? (url.trim() !== '' || defaulted) && clientId.trim() !== '' && installationId.trim() !== '' && secret.answered
              : url.trim() !== '' || defaulted);

  /**
   * The secrets this workspace keeps, and only those: a VALUE is read with the
   * variable listing, so the server refuses one as a credential and offering it
   * here would teach that at the cost of a save.
   */
  const secrets = useMemo(
    () =>
      secretOptions(variables, workspaceId),
    [variables, workspaceId],
  );

  /** Which of the two a field is, and reading the list again as it is reached for. */
  function chooseSource(field: SecretFieldHandle, next: SecretSource) {
    field.choose(next);
    if (next === 'VARIABLE') refreshVariables();
    setError(null);
  }

  /** Changing how the session is secured moves the port with it, until it is typed over. */
  function changeSecurity(next: MailSecurity) {
    const previous = securities.find((candidate) => candidate.value === smtpSecurity);
    setSmtpSecurity(next);
    if (smtpPort === '' || smtpPort === String(previous?.port)) {
      setSmtpPort(String(securities.find((candidate) => candidate.value === next)?.port ?? ''));
    }
  }

  /*
   * Switching between sending and reading mail moves the security and the port
   * to that kind's default, unless the port was typed over: 587 is nobody's
   * IMAP port, and 993 nobody's SMTP one.
   */
  useEffect(() => {
    if (!mailServer) return;
    const defaults = [...SECURITY, ...IMAP_SECURITY, ...SMPP_SECURITY].map((candidate) => String(candidate.port));
    if (smtpPort !== '' && !defaults.includes(smtpPort)) return;
    const first = securities[0];
    setSmtpSecurity(first.value);
    setSmtpPort(String(first.port));
    // Only when the kind changes; the security and port are this effect's to set, not to follow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  /*
   * Choosing a preset fills the built-in kind's form in with it - after the
   * effect above, so its values are what stays - and names the connection
   * after it where nothing was typed. Leaving one takes its host away again,
   * since a host nobody typed is not one to keep for a different server.
   */
  const leftPreset = useRef<PluginConnectionPreset | null>(null);
  useEffect(() => {
    const before = leftPreset.current;
    leftPreset.current = preset;
    if (preset === null) {
      if (before !== null && before.url !== null) setUrl((held) => (held === before.url ? '' : held));
      if (before !== null) setName((held) => (held === before.label ? '' : held));
      return;
    }
    setUrl(preset.url ?? '');
    if (preset.smtpSecurity !== null) setSmtpSecurity(preset.smtpSecurity);
    if (preset.smtpPort !== null) setSmtpPort(String(preset.smtpPort));
    setMailFolder(preset.mailFolder ?? '');
    setName((held) => (held.trim() === '' || held === before?.label ? preset.label : held));
    // Only when the choice changes; the fields are the person's once it is made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset?.id]);

  // A result stays only while it describes what is on the form.
  useEffect(() => {
    setTested(null);
  }, [choice, url, authType, headers, smtpPort, smtpSecurity, smtpUsername, clientId, tenantId, installationId, JSON.stringify(clientCertificate.sending), JSON.stringify(clientKey.sending), JSON.stringify(clientKeyPassword.sending)]);

  /** Whether there is enough to ask about: a kind, and where it is. The name is not needed to test. */
  const testable =
    type !== '' &&
    !secret.unchosen &&
    (slack
      ? secret.answered
      : reddit
        ? clientId.trim() !== '' && secret.answered
        : teams
          ? clientId.trim() !== '' && tenantId.trim() !== '' && secret.answered
          : githubApp
            ? (url.trim() !== '' || defaulted) && clientId.trim() !== '' && installationId.trim() !== '' && secret.answered
            : url.trim() !== '' || defaulted);

  /**
   * The header rows as a save sends them, or a refusal thrown in words - caught
   * where Test and Add Connection show their errors, so the row is named there.
   */
  function sendable(rows: HttpHeader[]): HttpHeader[] {
    const sent = headersToSend(rows);
    if ('refused' in sent) throw new Error(sent.refused);
    return sent.headers;
  }

  /** The form as the server takes it, for adding and for testing alike. */
  function drafted(): NewWorkspaceConnectionInput {
    const sendingSecret = secret.sending;
    const sendingAppToken = appToken.sending;
    const sendingUserToken = userToken.sending;
    const sendingClientKey = clientKey.sending;
    const sendingCertificate = clientCertificate.sending;
    const sendingKeyPassword = clientKeyPassword.sending;
    /** Only where the chosen kind can show one: elsewhere nothing would ever send it. */
    const certifies = pluginKind?.clientCertificate === true;
    return {
        workspaceId,
        name: name.trim(),
        description: description.trim() || undefined,
        type: type as ConnectionType,
        // The label, where a plugin's kind was chosen: the rest of what is sent
        // is exactly what a plain HTTP endpoint sends.
        pluginType: pluginKind?.id,
        // Which preset it was made from; the server writes that preset's host in whatever is sent.
        preset: preset?.id,
        // Neither is sent for Slack: the server fills the URL and the auth type
        // in itself, last, so anything sent here would only be overwritten. A
        // mail server has a login of its own and no auth type to choose.
        // Nor for Reddit, whose address is Reddit's API and whose app asks for its own token.
        // Nor for a Teams bot, whose answers go where each message came from.
        url: slack || app ? undefined : url.trim(),
        authType: slack || app ? undefined : mailServer ? 'NONE' : authType,
        ...(app || githubApp ? { clientId: clientId.trim() } : {}),
        ...(teams ? { tenantId: tenantId.trim() } : {}),
        ...(githubApp ? { installationId: installationId.trim() } : {}),
        /*
         * Each field's answer, in the names this mutation gives it: one of the
         * two, never both. Sending the pair is refused rather than resolved by
         * precedence, and sending neither leaves that credential unset.
         */
        ...(sendingSecret === null
          ? {}
          : 'variable' in sendingSecret
            ? { secretVariableId: sendingSecret.variable }
            : { secret: sendingSecret.value.trim() || undefined }),
        // Empty is a real answer here, and it means send-only.
        ...(!slack || sendingAppToken === null
          ? {}
          : 'variable' in sendingAppToken
            ? { appTokenVariableId: sendingAppToken.variable }
            : { appToken: sendingAppToken.value.trim() || undefined }),
        ...(!slack || sendingUserToken === null
          ? {}
          : 'variable' in sendingUserToken
            ? { userTokenVariableId: sendingUserToken.variable }
            : { userToken: sendingUserToken.value.trim() || undefined }),
        ...(!certifies || sendingCertificate === null
          ? {}
          : 'variable' in sendingCertificate
            ? { clientCertificateVariableId: sendingCertificate.variable }
            : { clientCertificate: sendingCertificate.value.trim() || undefined }),
        ...(!certifies || sendingClientKey === null
          ? {}
          : 'variable' in sendingClientKey
            ? { clientKeyVariableId: sendingClientKey.variable }
            : { clientKey: sendingClientKey.value.trim() || undefined }),
        ...(!certifies || sendingKeyPassword === null
          ? {}
          : 'variable' in sendingKeyPassword
            ? { clientKeyPasswordVariableId: sendingKeyPassword.variable }
            : { clientKeyPassword: sendingKeyPassword.value || undefined }),
        smtpPort: mailServer ? Number(smtpPort) : undefined,
        smtpUsername: mailServer ? smtpUsername.trim() || undefined : undefined,
        // From a preset an empty From is the account itself, which is what Gmail sends as anyway.
        smtpFrom: mail ? smtpFrom.trim() || (preset !== null ? smtpUsername.trim() : '') : smpp ? smtpFrom.trim() : undefined,
        smtpSecurity: mailServer ? smtpSecurity : undefined,
        ...(imap ? { mailFolder: mailFolder.trim() || undefined } : {}),
        headers: slack || mailServer || app ? [] : sendable(headers),
        ...(mailServer || app ? {} : { agentHttpPaths, agentHttpMethods }),
        ...(pluginKind?.fields?.length ? { pluginFields: pluginFieldValues(pluginKind.fields, fieldValues) } : {}),
    };
  }

  async function handleTest() {
    if (testing) {
      tests.stop();
      return;
    }
    if (!testable) return;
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!complete || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      const created = await createWorkspaceConnection(drafted());
      onCreated(created);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not add the connection.'));
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={`${styles.dialog} ${guided ? styles.dialogGuided : styles.dialogWide}`}
      onCancel={onClose}
      onClose={onClose}
    >
      <form className={styles.body} onSubmit={handleSubmit}>
        <header className={styles.header}>
          <h2 className={styles.title}>{t('Add Connection')}</h2>
        </header>

        <p className={styles.dialogMessage}>{t('Add a new connection to this workspace')}</p>

        {/*
          * A kind with a setup guide widens the dialog and puts the guide beside
          * the form, as tall as the form is: under it, a long guide made the
          * dialog taller than the window.
          */}
        <div className={guided ? styles.besideGuide : undefined}>
        <div className={styles.fields} ref={fieldsRef}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="workspace-connection-name">{t('Name')}</label>
            <div className={styles.inputWrapper}>
              <input
                id="workspace-connection-name"
                name="connectionName"
                className={styles.input}
                type="text"
                placeholder={t('e.g. Slack')}
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoFocus
                required
              />
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="workspace-connection-description">{t('Description')}</label>
            <div className={styles.inputWrapper}>
              <input
                id="workspace-connection-description"
                name="connectionDescription"
                className={styles.input}
                type="text"
                maxLength={500}
                placeholder={t('What it is for, e.g. production Jira, the support project')}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="workspace-connection-type">{t('Type')}</label>
            <div className={styles.inputWrapper}>
              <Select
                id="workspace-connection-type"
                name="connectionType"
                className={`${styles.input} ${styles.select}`}
                value={choice}
                onChange={(picked) => setChoice(picked)}
                required
                chevron={false}
              >
                <option value="" disabled>{t('Select type...')}</option>
                {TYPES.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {TYPE_LABELS[candidate]}
                  </option>
                ))}
                {/*
                  The kinds the loaded plugins declare, under their own heading
                  as the variables page groups a plugin's types. Each is an HTTP
                  endpoint wearing the plugin's label, so choosing one asks for
                  what HTTP asks for and nothing more.
                */}
                {/*
                  A preset sits beside them: not a kind of HTTP host but an SMTP
                  or IMAP connection with a provider's server filled in, so
                  choosing one opens that kind's own form.
                */}
                {(kinds.length > 0 || presets.length > 0) && (
                  <optgroup label={t('From plugins')}>
                    {kinds.map((kind) => (
                      <option key={kind.id} value={kind.id} title={kind.description ?? undefined}>
                        {pluginKindOptionLabel(kind, kinds)}
                      </option>
                    ))}
                    {presets.map((one) => (
                      <option key={one.id} value={one.id} title={one.description ?? undefined} data-preset={one.id}>
                        {one.label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </Select>
              <img src={chevronDown12Icon} alt="" width={12} height={12} />
            </div>
            {/*
              Every kind past the built-in ones comes with a plugin, so the way
              to another is the plugin catalog - which only an administrator
              may load from; anybody else is told whom to ask.
            */}
            {admin ? (
              <Link className={own.moreKinds} to="/admin/plugins?tab=catalog" onClick={onClose} data-testid="connection-more-types">
                <img src={plusIcon} alt="" width={12} height={12} />
                {t('Find more connection types in the plugin catalog')}
              </Link>
            ) : (
              <p className={styles.fieldNote} data-testid="connection-more-types-note">
                {t('More connection types come with plugins, which an Orknux administrator adds.')}
              </p>
            )}
          </div>

          {!slack && !app && (
          <div className={styles.field}>
            <span className={styles.labelWithHint}>
              <label className={styles.label} htmlFor="workspace-connection-url">
                {/* A mail server is named, not addressed: there is no URL to type. */}
                {mail ? t('SMTP Host') : imap ? t('IMAP Host') : smpp ? t('SMPP Host') : 'URL'}
                {/* Where the kind names an address of its own, leaving this empty takes it. */}
                {defaulted && <span className={styles.optional}> {t('(optional)')}</span>}
              </label>
              {/* Where the common providers' mailboxes are, which is the question somebody adding one has. */}
              {imap && !presetHost && (
                <FieldHint label={t('IMAP Host')}>
                  {t('For Gmail this is imap.gmail.com, port 993, with an app password (Google account → Security → App passwords, which needs 2-step verification). Outlook.com is outlook.office365.com and Fastmail imap.fastmail.com, both on 993.')}
                </FieldHint>
              )}
            </span>
            {/*
              * A preset's host is shown and not typed: it is what choosing Gmail
              * means, and the server writes it in whatever is sent. The port and
              * the security below stay editable - a firewall that lets only one
              * port out is the deployment's to answer.
              */}
            <div className={presetHost ? `${styles.inputWrapper} ${styles.inputWrapperLocked}` : styles.inputWrapper}>
              <input
                id="workspace-connection-url"
                name="connectionUrl"
                className={`${styles.input} ${styles.inputMono}`}
                type="text"
                placeholder={mail ? 'smtp.example.com' : imap ? 'imap.gmail.com' : smpp ? 'smsc.example.com' : (pluginKind?.defaultUrl ?? pluginKind?.urlPlaceholder ?? 'api.example.com')}
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                onBlur={() => {
                  if (!mailServer) setUrl(withScheme(url));
                }}
                readOnly={presetHost}
                title={presetHost && preset !== null ? tf('Set by the {plugin} plugin', { plugin: preset.pluginName }) : undefined}
                // Not where the kind has an address of its own: left empty, the server fills that in.
                required={!defaulted}
              />
              {presetHost && preset !== null && (
                <img src={lockIcon} alt={tf('Set by the {plugin} plugin', { plugin: preset.pluginName })} width={12} height={12} />
              )}
            </div>
          </div>
          )}

          {mailServer && (
            <>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="workspace-connection-security">
                  {t('Security')}
                </label>
                <div className={styles.inputWrapper}>
                  <Select
                    id="workspace-connection-security"
                    name="smtpSecurity"
                    className={`${styles.input} ${styles.select}`}
                    value={smtpSecurity}
                    onChange={(picked) => changeSecurity(picked as MailSecurity)}
                    chevron={false}
                  >
                    {securities.map((candidate) => (
                      <option key={candidate.value} value={candidate.value}>
                        {candidate.label}
                      </option>
                    ))}
                  </Select>
                  <img src={chevronDown12Icon} alt="" width={12} height={12} />
                </div>
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="workspace-connection-port">
                  {t('Port')}
                </label>
                <div className={styles.inputWrapper}>
                  <input
                    id="workspace-connection-port"
                    name="smtpPort"
                    className={`${styles.input} ${styles.inputMono}`}
                    type="number"
                    min={1}
                    max={65535}
                    value={smtpPort}
                    onChange={(event) => setSmtpPort(event.target.value)}
                  />
                </div>
              </div>

              {(mail || smpp) && (
              <div className={styles.field}>
                <span className={styles.labelWithHint}>
                  <label className={styles.label} htmlFor="workspace-connection-from">
                    {smpp ? t('Sender') : t('From Address')}
                  </label>
                  <FieldHint label={smpp ? t('Sender') : t('From Address')}>
                    {smpp
                      ? t('What a phone shows the text is from: a number with its country code, or a name of up to eleven letters where the gateway allows one.')
                      : t('Every mail this connection sends is from this address, and a provider that has not authorised it refuses the message however good the password is.')}
                  </FieldHint>
                </span>
                <div className={styles.inputWrapper}>
                  <input
                    id="workspace-connection-from"
                    name="smtpFrom"
                    className={styles.input}
                    type={smpp ? 'text' : 'email'}
                    // From a preset, left empty it is the account the login names.
                    placeholder={smpp ? '+48600123456' : preset !== null ? smtpUsername.trim() || t('The username, if left empty') : 'orknux@example.com'}
                    value={smtpFrom}
                    onChange={(event) => setSmtpFrom(event.target.value)}
                    required={smpp || preset === null}
                  />
                </div>
              </div>
              )}

              <div className={styles.field}>
                <label className={styles.label} htmlFor="workspace-connection-username">
                  {smpp ? t('System ID') : t('Username')}
                </label>
                <div className={styles.inputWrapper}>
                  <input
                    id="workspace-connection-username"
                    name="smtpUsername"
                    className={styles.input}
                    type="text"
                    placeholder={smpp ? 'orknux' : imap || preset !== null ? 'you@gmail.com' : t('Leave empty to send without authenticating')}
                    value={smtpUsername}
                    onChange={(event) => setSmtpUsername(event.target.value)}
                    // A provider's server always wants a login, and so does a mailbox, and a gateway.
                    required={imap || smpp || preset !== null}
                  />
                </div>
              </div>

              {imap && (
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="workspace-connection-folder">
                    {t('Folder')}
                    <span className={styles.optional}> {t('(optional)')}</span>
                  </label>
                  <div className={styles.inputWrapper}>
                    <input
                      id="workspace-connection-folder"
                      name="mailFolder"
                      className={`${styles.input} ${styles.inputMono}`}
                      type="text"
                      placeholder="INBOX"
                      value={mailFolder}
                      onChange={(event) => setMailFolder(event.target.value)}
                    />
                  </div>
                </div>
              )}

              {(imap || smpp || smtpUsername.trim() !== '') && (
                <SecretField
                  id="workspace-connection-password"
                  label={t('Password')}
                  field={secret}
                  options={secrets}
                  variablesPath={`/workspace/${workspaceId}/variables`}
                  placeholder={t('Enter password...')}
                  hint={
                    <>
                      Stored encrypted, and never shown again in the list. Many providers want an app
                      password here rather than the account&apos;s own.
                    </>
                  }
                  onSource={(next) => chooseSource(secret, next)}
                  onValue={() => setError(null)}
                  onVariable={() => setError(null)}
                />
              )}
            </>
          )}

          {slack && (
            <>
              {/* Two credentials, each answering for itself. This is the pair
                  that made a card-level switch untenable: "this connection uses
                  a workspace secret" cannot mean the bot token without also
                  meaning the app-level token. */}
              <SecretField
                id="workspace-connection-bot-token"
                label={t('Bot token')}
                field={secret}
                options={secrets}
                variablesPath={`/workspace/${workspaceId}/variables`}
                placeholder="xoxb-..."
                hint={
                  <>
                    The <strong>bot</strong> token, beginning <code>xoxb-</code>. In your Slack app
                    under <strong>OAuth &amp; Permissions</strong>, as the Bot User OAuth Token. Not
                    the app-level <code>xapp-</code> token, which has its own field below. It needs
                    app_mentions:read to see mentions, and chat:write to answer them.
                  </>
                }
                onSource={(next) => chooseSource(secret, next)}
                onValue={() => setError(null)}
                onVariable={() => setError(null)}
              />

              <SecretField
                id="workspace-connection-app-token"
                label={t('App-Level Token')}
                field={appToken}
                options={secrets}
                variablesPath={`/workspace/${workspaceId}/variables`}
                placeholder={t('xapp-... (optional)')}
                hint={
                  <>
                    Optional, and beginning <code>xapp-</code>. From Basic Information, with
                    connections:write. Giving one is what lets Slack mentions start workflows:
                    without it this connection sends and does not listen.
                  </>
                }
                onSource={(next) => chooseSource(appToken, next)}
                onValue={() => setError(null)}
                onVariable={() => setError(null)}
              />

              <SecretField
                id="workspace-connection-user-token"
                label={t('User Token')}
                field={userToken}
                options={secrets}
                variablesPath={`/workspace/${workspaceId}/variables`}
                placeholder={t('xoxp-... (optional)')}
                hint={
                  <>
                    Optional, and beginning <code>xoxp-</code>. From OAuth &amp; Permissions, a User
                    OAuth Token with search:read. Slack answers search only for a user, so with one
                    stored this connection can search messages; everything else uses the bot token.
                  </>
                }
                onSource={(next) => chooseSource(userToken, next)}
                onValue={() => setError(null)}
                onVariable={() => setError(null)}
              />
            </>
          )}

          {teams && (
            <>
              <div className={styles.field}>
                <span className={styles.labelWithHint}>
                  <label className={styles.label} htmlFor="workspace-connection-teams-app">
                    {t("Bot's app ID")}
                  </label>
                  <FieldHint label={t("Bot's app ID")}>
                    {t('The Azure Bot\'s Microsoft App ID, under its Configuration - the same ID the Teams package was made with. Once the connection is added, its page shows the messaging endpoint to paste into that Configuration.')}
                  </FieldHint>
                </span>
                <div className={styles.inputWrapper}>
                  <input
                    id="workspace-connection-teams-app"
                    name="clientId"
                    className={`${styles.input} ${styles.inputMono}`}
                    type="text"
                    value={clientId}
                    onChange={(event) => setClientId(event.target.value)}
                    placeholder="00000000-0000-0000-0000-000000000000"
                    spellCheck={false}
                    required
                    data-testid="workspace-connection-teams-app"
                  />
                </div>
              </div>
              <div className={styles.field}>
                <span className={styles.labelWithHint}>
                  <label className={styles.label} htmlFor="workspace-connection-teams-tenant">
                    {t('Tenant ID')}
                  </label>
                  <FieldHint label={t('Tenant ID')}>
                    {t('Your organisation\'s directory: in the Azure portal, Microsoft Entra ID, then Overview, then Tenant ID. The bot is single-tenant, so its tokens come from here.')}
                  </FieldHint>
                </span>
                <div className={styles.inputWrapper}>
                  <input
                    id="workspace-connection-teams-tenant"
                    name="tenantId"
                    className={`${styles.input} ${styles.inputMono}`}
                    type="text"
                    value={tenantId}
                    onChange={(event) => setTenantId(event.target.value)}
                    placeholder="00000000-0000-0000-0000-000000000000"
                    spellCheck={false}
                    required
                    data-testid="workspace-connection-teams-tenant"
                  />
                </div>
              </div>
              <SecretField
                id="workspace-connection-teams-secret"
                label={t('Client secret')}
                field={secret}
                options={secrets}
                variablesPath={`/workspace/${workspaceId}/variables`}
                placeholder={t('Enter secret...')}
                hint={t("A client secret of the bot's app registration: in the Azure Bot's Configuration, Manage Password, then New client secret. Stored encrypted.")}
                onSource={(next) => chooseSource(secret, next)}
                onValue={() => setError(null)}
                onVariable={() => setError(null)}
              />
            </>
          )}

          {reddit && (
            <>
              <div className={styles.field}>
                <span className={styles.labelWithHint}>
                  <label className={styles.label} htmlFor="workspace-connection-client-id">
                    {t('Client ID')}
                  </label>
                  <FieldHint label={t('Client ID')}>
                    {t('Make a "script" app at reddit.com/prefs/apps. Its client id is the line under its name; its secret is beside "secret".')}
                  </FieldHint>
                </span>
                <div className={styles.inputWrapper}>
                  <input
                    id="workspace-connection-client-id"
                    name="clientId"
                    className={`${styles.input} ${styles.inputMono}`}
                    type="text"
                    value={clientId}
                    onChange={(event) => setClientId(event.target.value)}
                    spellCheck={false}
                    required
                    data-testid="workspace-connection-client-id"
                  />
                </div>
              </div>
              <SecretField
                id="workspace-connection-reddit-secret"
                label={t('Secret')}
                field={secret}
                options={secrets}
                variablesPath={`/workspace/${workspaceId}/variables`}
                placeholder={t('Enter secret...')}
                hint={t("The app's secret, from the same page. Stored encrypted, and never shown again.")}
                onSource={(next) => chooseSource(secret, next)}
                onValue={() => setError(null)}
                onVariable={() => setError(null)}
              />
            </>
          )}

          {!slack && !mailServer && !app && (
          <div className={styles.field}>
            <label className={styles.label} htmlFor="workspace-connection-auth">
              {t('Auth Type')}
            </label>
            <div className={styles.inputWrapper}>
              <Select
                id="workspace-connection-auth"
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
          )}

          {githubApp && (
            <>
              <div className={styles.field}>
                <span className={styles.labelWithHint}>
                  <label className={styles.label} htmlFor="workspace-connection-github-app-id">
                    {t('App ID')}
                  </label>
                  <FieldHint label={t('App ID')}>
                    {t("The number under About on the GitHub App's settings page (Settings, Developer settings, GitHub Apps, the App).")}
                  </FieldHint>
                </span>
                <div className={styles.inputWrapper}>
                  <input
                    id="workspace-connection-github-app-id"
                    name="clientId"
                    className={`${styles.input} ${styles.inputMono}`}
                    type="text"
                    inputMode="numeric"
                    value={clientId}
                    onChange={(event) => setClientId(event.target.value)}
                    placeholder="123456"
                    spellCheck={false}
                    required
                    data-testid="workspace-connection-github-app-id"
                  />
                </div>
              </div>
              <div className={styles.field}>
                <span className={styles.labelWithHint}>
                  <label className={styles.label} htmlFor="workspace-connection-github-installation">
                    {t('Installation ID')}
                  </label>
                  <FieldHint label={t('Installation ID')}>
                    {t("Where the App is installed: the number at the end of the installation's Configure address, github.com/settings/installations/NUMBER, or under an organisation's Settings, GitHub Apps.")}
                  </FieldHint>
                </span>
                <div className={styles.inputWrapper}>
                  <input
                    id="workspace-connection-github-installation"
                    name="installationId"
                    className={`${styles.input} ${styles.inputMono}`}
                    type="text"
                    inputMode="numeric"
                    value={installationId}
                    onChange={(event) => setInstallationId(event.target.value)}
                    placeholder="12345678"
                    spellCheck={false}
                    required
                    data-testid="workspace-connection-github-installation"
                  />
                </div>
              </div>
            </>
          )}

          {!slack && !mailServer && !app && authType !== 'NONE' && (
            <SecretField
              id="workspace-connection-secret"
              label={githubApp ? t('Private key') : t('Token / Key')}
              field={secret}
              options={secrets}
              variablesPath={`/workspace/${workspaceId}/variables`}
              placeholder={secretPlaceholder(authType)}
              hint={
                githubApp
                  ? t("The .pem file the App's settings page generates under Private keys, pasted whole - one line is fine. Stored encrypted; the server signs with it and it never leaves.")
                  : t("Whatever the endpoint expects, sent the way the authentication method above says.")
              }
              onSource={(next) => chooseSource(secret, next)}
              onValue={() => setError(null)}
              onVariable={() => setError(null)}
            />
          )}

          {pluginKind?.clientCertificate === true && (
            <ClientCertificateFields
              certificateField={clientCertificate}
              keyField={clientKey}
              passwordField={clientKeyPassword}
              options={secrets}
              variablesPath={`/workspace/${workspaceId}/variables`}
              onSource={chooseSource}
              onChange={() => setError(null)}
              idPrefix="workspace-connection"
            />
          )}

          {pluginKind !== null && (
            <PluginFieldsEditor
              fields={pluginKind.fields ?? []}
              values={fieldValues}
              onChange={setFieldValues}
              styles={{ field: styles.field, label: styles.label, labelWithHint: styles.labelWithHint, inputWrapper: styles.inputWrapper, input: styles.input }}
              idPrefix="workspace-connection-field"
            />
          )}

          {!slack && !mailServer && !app && <HeaderRowsEditor headers={headers} onChange={setHeaders} variables={variables} compact />}
          {!mailServer && !app && type !== '' && (
            <AgentHttpPathsField
              allowed={agentHttpPaths}
              onAllowed={setAgentHttpPaths}
              methods={agentHttpMethods}
              onMethods={setAgentHttpMethods}
              compact
            />
          )}
        </div>
        {guided && (
          <aside className={styles.guideAside}>
            <ConnectionGuide kind={pluginKind ?? preset} open height={fieldsHeight ?? undefined} />
          </aside>
        )}
        </div>

        {error !== null && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {tested !== null && (
          <p
            className={tested.status === 'CONNECTED' ? styles.testPassed : styles.testFailed}
            role="status"
            data-testid="connection-draft-check"
          >
            {tested.status === 'CONNECTED' ? t('Connected') : t('Failed')}: {tested.message}
          </p>
        )}

        <div className={styles.actions}>
          {/* Asks before adding: whether what is typed reaches the service, and - for a plugin's kind - whether it is that service. */}
          <button
            type="button"
            className={`${styles.ghost} ${styles.actionsAside}`}
            onClick={handleTest}
            disabled={(!testing && !testable) || submitting}
            aria-busy={testing}
          >
            {testing ? t('Stop testing') : t('Test Connection')}
          </button>
          <button type="button" className={styles.ghost} onClick={onClose} disabled={submitting}>
            {t('Cancel')}
          </button>
          <button type="submit" className={styles.filled} disabled={!complete || submitting}>
            {submitting ? t('Adding…') : t('Add Connection')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
