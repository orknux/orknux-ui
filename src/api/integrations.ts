import type { MessageTarget } from './actions';
import { graphql } from './client';
import type { PageOf } from './client';
import { t } from '../i18n';

/**
 * What a connection points at.
 *
 * HTTP is the generic outbound target: a URL this installation sends a request
 * to. It was called WEBHOOK, which named the wrong end of the wire - a webhook
 * is something this installation exposes and somebody else calls, which is what
 * a webhook *trigger* is and now the only thing that word means here.
 */
export type ConnectionType = 'SLACK' | 'SMTP' | 'IMAP' | 'SMPP' | 'REDDIT' | 'TEAMS' | 'HTTP';
/** The kinds the server itself knows, which is what `ConnectionType` spells. */
export const CORE_CONNECTION_TYPES: readonly ConnectionType[] = ['SLACK', 'SMTP', 'IMAP', 'SMPP', 'REDDIT', 'TEAMS', 'HTTP'];

/**
 * A kind of connection a plugin declares. Issue #363.
 *
 * An HTTP connection wearing a label: the URL, the auth type and the secret are
 * the generic HTTP ones, and only the name is the plugin's - so a workspace can
 * hold two Prometheus servers labelled as such rather than as two "HTTP
 * endpoint" rows, and the plugin's own picker can offer only its own hosts.
 * `id` is `pluginKey/name`, which is what a connection stores as `pluginType`.
 */
export interface PluginConnectionType {
  id: string;
  /** The plugin's own word for it, which a parameter's `connectionType` names. */
  name: string;
  /** What the rows and the Type menu show. */
  label: string;
  description: string | null;
  /** What the URL box suggests when this kind is chosen; null takes the generic one. */
  urlPlaceholder: string | null;
  /** The address a connection of this kind has unless another is typed; the URL may then be left empty. */
  defaultUrl: string | null;
  /** How to set one up, as markdown the plugin wrote; null where it says nothing. */
  guide: string | null;
  /** Whether Test asks the plugin if this really is one, rather than only whether the address answers. */
  checks: boolean;
  /** Whether a connection of this kind may show a client certificate (mutual TLS), so its form offers one. */
  clientCertificate: boolean;
  /** Plain values a connection of this kind holds beside its address and credential; older servers send none. */
  fields?: PluginConnectionField[];
  pluginKey: string;
  pluginName: string;
}

/**
 * A preset of a built-in kind a plugin declares - Gmail's SMTP server.
 *
 * Not a kind of its own: choosing one opens `basedOn`'s own form with these
 * values in, and what is saved is an ordinary connection of that kind which
 * keeps `id` as its `preset`, so the list can say "Gmail (send)". The host is
 * the preset's and is not typed; the port, the security and the folder are
 * where the form starts.
 */
export interface PluginConnectionPreset {
  /** `pluginKey/name`, which a connection made from it stores as `preset`. */
  id: string;
  name: string;
  label: string;
  description: string | null;
  /** How to set one up, as markdown the plugin wrote: where the app password comes from. */
  guide: string | null;
  basedOn: ConnectionType;
  /** The mail server's host name. */
  url: string | null;
  smtpPort: number | null;
  smtpSecurity: MailSecurity | null;
  mailFolder: string | null;
  pluginKey: string;
  pluginName: string;
}

/** One value a plugin's kind of connection asks for - GitHub's default organization. */
export interface PluginConnectionField {
  name: string;
  label: string;
  description: string | null;
  placeholder: string | null;
}

/** A value of one of those fields, as a connection holds it. */
export interface ConnectionFieldValue {
  name: string;
  value: string;
}
/** How the session with a mail server is secured; the port follows from it. */
export type MailSecurity = 'NONE' | 'STARTTLS' | 'TLS';
/**
 * How an HTTP connection signs in. GITHUB_APP is a GitHub App (#79): the App's
 * id in `clientId`, its installation in `installationId`, its private key as the
 * secret; the server mints a short-lived installation token for each use.
 */
export type AuthType = 'NONE' | 'API_KEY' | 'BEARER_TOKEN' | 'BASIC' | 'GITHUB_APP';
/** CONNECTED only once a check has reached the service. */
export type ConnectionStatus = 'NOT_CONFIGURED' | 'NOT_CHECKED' | 'CONNECTED' | 'FAILED';

export interface HttpHeader {
  name: string;
  value: string;
  /** The workspace variable a connection's header reads, or null where it was typed. */
  variableId?: string | null;
  /** That variable's name, as the server last said; null where it has gone. */
  variableName?: string | null;
}

/**
 * A connection's or an MCP server's header rows as a save sends them: blank names dropped, a typed
 * row as its text, a reference by the variable's id alone - the name is the
 * server's to say. A row switched to Reference with nothing chosen is refused in
 * words, with its name, rather than saved as an empty header.
 */
export function headersToSend(rows: HttpHeader[]): { headers: HttpHeader[] } | { refused: string } {
  const named = rows.filter((row) => row.name.trim() !== '');
  const unchosen = named.find((row) => row.variableId === '');
  if (unchosen !== undefined) {
    return { refused: t('Choose the variable the {name} header reads, or switch it back to Value.').replace('{name}', unchosen.name.trim()) };
  }
  return {
    headers: named.map((row) =>
      row.variableId ? { name: row.name.trim(), value: '', variableId: row.variableId } : { name: row.name.trim(), value: row.value },
    ),
  };
}

/** [headersToSend]'s rows, or its refusal thrown in words - for a form that shows a thrown error where its save or test does. */
export function headersOrRefusal(rows: HttpHeader[]): HttpHeader[] {
  const sent = headersToSend(rows);
  if ('refused' in sent) throw new Error(sent.refused);
  return sent.headers;
}

/** An admin-wide default connection. */
export interface Connection {
  id: string;
  name: string;
  type: ConnectionType;
  url: string;
  /** What it is for, in a sentence; null where nobody said. */
  description: string | null;
}

/** A connection as one workspace holds it. Credentials are never returned here. */
export interface WorkspaceConnection {
  id: string;
  workspaceId: string;
  name: string;
  type: ConnectionType;
  /**
   * The plugin kind this connection is labelled as - a `PluginConnectionType`
   * id - or null for a core type and a plain HTTP endpoint. Only ever set on an
   * HTTP connection: the label is the plugin's, the wire is the generic one.
   */
  pluginType: string | null;
  /**
   * The plugin preset it was made from - a `PluginConnectionPreset` id such as
   * `gmail/gmail_smtp` - or null for one typed in by hand. Absent from an older server.
   */
  preset?: string | null;
  url: string;
  /** What it is for, in a sentence: shown under the name, on hover, and to an agent beside the name. */
  description: string | null;
  urlOverride: string | null;
  /** Whether a new agent starts with this connection granted. */
  grantNewAgents: boolean;
  /** Whether agents granted it may call it at a path through the HTTP tools; absent on an older server. */
  agentHttpPaths?: boolean;
  /** Which methods those calls may use; absent on an older server. */
  agentHttpMethods?: string[];
  effectiveUrl: string;
  /** The values of the fields its plugin kind declares; absent from an older server. */
  pluginFields?: ConnectionFieldValue[];
  authType: AuthType;
  headers: HttpHeader[];
  inherited: boolean;
  /** Whether the connection holds a credential of its own. False for one reading a variable. */
  secretSet: boolean;
  /**
   * The workspace secret the credential is read from, or null when it keeps its
   * own copy. Per field: `appTokenVariableId` answers the same question
   * separately, because a Slack connection has two credentials.
   */
  secretVariableId: string | null;
  secretVariableName: string | null;
  secretVariableCatalog: string | null;
  /** A reference pointing at nothing, which the field says rather than failing later. */
  secretVariableMissing: boolean;
  /** Whether an app-level token of the connection's own is stored, which is what lets a Slack connection listen. */
  appTokenSet: boolean;
  appTokenVariableId: string | null;
  appTokenVariableName: string | null;
  appTokenVariableCatalog: string | null;
  appTokenVariableMissing: boolean;
  /** Whether a user token of the connection's own is stored, which is what lets a Slack connection search. */
  userTokenSet: boolean;
  userTokenVariableId: string | null;
  userTokenVariableName: string | null;
  userTokenVariableCatalog: string | null;
  userTokenVariableMissing: boolean;
  /** The client certificate shown to a far end that asks for one (mutual TLS), PEM; public, so given whole. */
  clientCertificate: string | null;
  clientCertificateVariableId: string | null;
  clientCertificateVariableName: string | null;
  clientCertificateVariableCatalog: string | null;
  clientCertificateVariableMissing: boolean;
  /** Whether the certificate's private key is stored as the connection's own copy. */
  clientKeySet: boolean;
  clientKeyVariableId: string | null;
  clientKeyVariableName: string | null;
  clientKeyVariableCatalog: string | null;
  clientKeyVariableMissing: boolean;
  /** Whether the key's passphrase is stored as the connection's own copy, and its reference. */
  clientKeyPasswordSet: boolean;
  clientKeyPasswordVariableId: string | null;
  clientKeyPasswordVariableName: string | null;
  clientKeyPasswordVariableCatalog: string | null;
  clientKeyPasswordVariableMissing: boolean;
  /** The port a mail connection will use, which is the default one when none was chosen. */
  smtpPort: number | null;
  /** Who a mail connection logs in as; null sends without authenticating. */
  smtpUsername: string | null;
  smtpFrom: string | null;
  smtpSecurity: MailSecurity;
  /** The folder an IMAP connection reads, INBOX where none was chosen; null on any other kind. */
  mailFolder: string | null;
  /** A Reddit connection's app's client id; null on any other kind. Not a secret. */
  clientId: string | null;
  /** A Teams bot's directory; null on any other kind. */
  tenantId: string | null;
  /** A GitHub App connection's installation id; null on any other. Older servers do not send it. */
  installationId?: string | null;
  status: ConnectionStatus;
  lastCheckMessage: string | null;
  lastCheckedAt: string | null;
}

export interface McpServer {
  id: string;
  workspaceId: string;
  name: string;
  address: string;
  /** What it is for, in a sentence; told to an agent beside it. Absent on a server older than the field. */
  description?: string | null;
  authType: AuthType;
  headers: HttpHeader[];
  /** Whether the server holds a credential of its own. False for one reading a variable. */
  secretSet: boolean;
  /** The workspace secret the credential is read from, or null when it keeps its own copy. */
  secretVariableId: string | null;
  secretVariableName: string | null;
  secretVariableCatalog: string | null;
  /** A reference pointing at nothing, which the field says rather than failing later. */
  secretVariableMissing: boolean;
  /**
   * What the last check found, kept up to date on a timer so the list shows
   * reachability without anybody pressing Check. Null on `reachable` is "not
   * checked yet", drawn as neither reachable nor failed.
   */
  reachable: boolean | null;
  lastCheckedAt: string | null;
  checkDetail: string | null;
  toolCount: number | null;
}

/** What pressing Check on an MCP server found. */
export interface McpServerCheck {
  reachable: boolean;
  /** One sentence: what worked, or which part did not and what the server said. */
  detail: string;
  /** How many tools it offered, on a check that got that far. */
  tools: number | null;
}

const CONNECTION_FIELDS = 'id name type url description';
export const WORKSPACE_CONNECTION_FIELDS =
  'id workspaceId name type pluginType preset url description urlOverride grantNewAgents agentHttpPaths agentHttpMethods effectiveUrl authType headers { name value variableId variableName } pluginFields { name value } inherited secretSet ' +
  'secretVariableId secretVariableName secretVariableCatalog secretVariableMissing ' +
  'appTokenSet appTokenVariableId appTokenVariableName appTokenVariableCatalog appTokenVariableMissing ' +
  'userTokenSet userTokenVariableId userTokenVariableName userTokenVariableCatalog userTokenVariableMissing ' +
  'clientCertificate clientCertificateVariableId clientCertificateVariableName clientCertificateVariableCatalog clientCertificateVariableMissing clientKeySet clientKeyVariableId clientKeyVariableName clientKeyVariableCatalog clientKeyVariableMissing ' +
  'clientKeyPasswordSet clientKeyPasswordVariableId clientKeyPasswordVariableName clientKeyPasswordVariableCatalog clientKeyPasswordVariableMissing ' +
  'smtpPort smtpUsername smtpFrom smtpSecurity mailFolder clientId tenantId installationId status lastCheckMessage lastCheckedAt';
const MCP_SERVER_FIELDS =
  'id workspaceId name address description authType headers { name value variableId variableName } secretSet ' +
  'secretVariableId secretVariableName secretVariableCatalog secretVariableMissing ' +
  'reachable lastCheckedAt checkDetail toolCount';

const CONNECTIONS_QUERY = `
  query Connections($page: Int!, $size: Int!, $order: String, $ascending: Boolean) {
    connections(page: $page, size: $size, order: $order, ascending: $ascending) {
      content { ${CONNECTION_FIELDS} }
      page
      size
      totalElements
      totalPages
    }
  }
`;

const CREATE_CONNECTION_MUTATION = `
  mutation CreateConnection($input: ConnectionInput!) {
    createConnection(input: $input) { ${CONNECTION_FIELDS} }
  }
`;

const UPDATE_CONNECTION_MUTATION = `
  mutation UpdateConnection($id: ID!, $input: ConnectionInput!) {
    updateConnection(id: $id, input: $input) { ${CONNECTION_FIELDS} }
  }
`;

const DELETE_CONNECTION_MUTATION = `
  mutation DeleteConnection($id: ID!) {
    deleteConnection(id: $id)
  }
`;

const TEST_CONNECTION_MUTATION = `
  mutation TestWorkspaceConnection($id: ID!) {
    testWorkspaceConnection(id: $id) { ${WORKSPACE_CONNECTION_FIELDS} }
  }
`;

const WORKSPACE_CONNECTIONS_QUERY = `
  query WorkspaceConnections($workspaceId: ID!) {
    workspaceConnections(workspaceId: $workspaceId) { ${WORKSPACE_CONNECTION_FIELDS} }
  }
`;

const WORKSPACE_CONNECTION_QUERY = `
  query WorkspaceConnection($id: ID!) {
    workspaceConnection(id: $id) { ${WORKSPACE_CONNECTION_FIELDS} }
  }
`;

const CREATE_WORKSPACE_CONNECTION_MUTATION = `
  mutation CreateWorkspaceConnection($input: CreateWorkspaceConnectionInput!) {
    createWorkspaceConnection(input: $input) { ${WORKSPACE_CONNECTION_FIELDS} }
  }
`;

const UPDATE_WORKSPACE_CONNECTION_MUTATION = `
  mutation UpdateWorkspaceConnection($id: ID!, $input: UpdateWorkspaceConnectionInput!) {
    updateWorkspaceConnection(id: $id, input: $input) { ${WORKSPACE_CONNECTION_FIELDS} }
  }
`;

const DISCONNECT_MUTATION = `
  mutation DisconnectWorkspaceConnection($id: ID!) {
    disconnectWorkspaceConnection(id: $id)
  }
`;

const REVEAL_CONNECTION_MUTATION = `
  mutation RevealWorkspaceConnectionSecret($id: ID!) {
    revealWorkspaceConnectionSecret(id: $id)
  }
`;

/** The other credential a Slack connection holds, revealed the same way. */
const REVEAL_CONNECTION_APP_TOKEN_MUTATION = `
  mutation RevealWorkspaceConnectionAppToken($id: ID!) {
    revealWorkspaceConnectionAppToken(id: $id)
  }
`;

/** And the third, the user token search runs on. */
const REVEAL_CONNECTION_USER_TOKEN_MUTATION = `
  mutation RevealWorkspaceConnectionUserToken($id: ID!) {
    revealWorkspaceConnectionUserToken(id: $id)
  }
`;

const CHECK_MCP_SERVER_MUTATION = `
  mutation CheckMcpServer($id: ID!) {
    checkMcpServer(id: $id) { reachable detail tools }
  }
`;

const MCP_SERVERS_QUERY = `
  query McpServers($workspaceId: ID!) {
    mcpServers(workspaceId: $workspaceId) { ${MCP_SERVER_FIELDS} }
  }
`;

const MCP_SERVER_QUERY = `
  query McpServer($id: ID!) {
    mcpServer(id: $id) { ${MCP_SERVER_FIELDS} }
  }
`;

const CREATE_MCP_SERVER_MUTATION = `
  mutation CreateMcpServer($input: CreateMcpServerInput!) {
    createMcpServer(input: $input) { ${MCP_SERVER_FIELDS} }
  }
`;

const UPDATE_MCP_SERVER_MUTATION = `
  mutation UpdateMcpServer($id: ID!, $input: UpdateMcpServerInput!) {
    updateMcpServer(id: $id, input: $input) { ${MCP_SERVER_FIELDS} }
  }
`;

const REMOVE_MCP_SERVER_MUTATION = `
  mutation RemoveMcpServer($id: ID!) {
    removeMcpServer(id: $id)
  }
`;

const REVEAL_MCP_SECRET_MUTATION = `
  mutation RevealMcpServerSecret($id: ID!) {
    revealMcpServerSecret(id: $id)
  }
`;

const PLUGIN_CONNECTION_TYPES_QUERY = `
  query PluginConnectionTypes {
    pluginConnectionTypes { id name label description urlPlaceholder defaultUrl guide checks clientCertificate fields { name label description placeholder } pluginKey pluginName }
  }
`;

/**
 * Every kind of connection the loaded plugins declare, across the installation.
 *
 * Not per workspace: a plugin is loaded once for everyone, and so is what it
 * calls its hosts. Empty where no plugin declares one, which is the ordinary
 * state of an installation, and the Type menu then offers the core kinds alone.
 */
export async function fetchPluginConnectionTypes(): Promise<PluginConnectionType[]> {
  const data = await graphql<{ pluginConnectionTypes: PluginConnectionType[] }>(PLUGIN_CONNECTION_TYPES_QUERY);
  return data.pluginConnectionTypes;
}

const PLUGIN_CONNECTION_PRESETS_QUERY = `
  query PluginConnectionPresets {
    pluginConnectionPresets { id name label description guide basedOn url smtpPort smtpSecurity mailFolder pluginKey pluginName }
  }
`;

/**
 * The presets of built-in kinds the loaded plugins declare - Gmail's SMTP and
 * IMAP servers - across the installation. Empty where none does, and where the
 * server is older than presets: the Type menu then offers what it always did.
 */
export async function fetchPluginConnectionPresets(): Promise<PluginConnectionPreset[]> {
  try {
    const data = await graphql<{ pluginConnectionPresets: PluginConnectionPreset[] }>(PLUGIN_CONNECTION_PRESETS_QUERY);
    return data.pluginConnectionPresets;
  } catch {
    return [];
  }
}

/** `page` is 0-based, matching the server. */
/** What the admin list can be put in the order of; see `orders` on the server. */
export type AdminConnectionOrder = 'NAME' | 'TYPE' | 'URL';

export async function fetchConnections(
  page: number,
  size: number,
  order: AdminConnectionOrder = 'NAME',
  ascending = true,
): Promise<PageOf<Connection>> {
  const data = await graphql<{ connections: PageOf<Connection> }>(CONNECTIONS_QUERY, {
    page,
    size,
    order,
    ascending,
  });
  return data.connections;
}

export interface ConnectionInput {
  name: string;
  type: ConnectionType;
  url: string;
  /** What it is for; carried to every workspace's copy. */
  description?: string;
  /** Also hand the connection to the workspaces that already exist. */
  addToExistingWorkspaces?: boolean;
}

export async function createConnection(input: ConnectionInput): Promise<Connection> {
  const data = await graphql<{ createConnection: Connection }>(CREATE_CONNECTION_MUTATION, { input });
  return data.createConnection;
}

export async function updateConnection(id: string, input: ConnectionInput): Promise<Connection> {
  const data = await graphql<{ updateConnection: Connection }>(UPDATE_CONNECTION_MUTATION, { id, input });
  return data.updateConnection;
}

/** Workspaces keep the copy they hold, credentials included; it becomes their own. */
export async function deleteConnection(id: string): Promise<boolean> {
  const data = await graphql<{ deleteConnection: boolean }>(DELETE_CONNECTION_MUTATION, { id });
  return data.deleteConnection;
}

/** Calls the service and stores what came back, which is what `status` reports. */
export async function testWorkspaceConnection(id: string, signal?: AbortSignal): Promise<WorkspaceConnection> {
  const data = await graphql<{ testWorkspaceConnection: WorkspaceConnection }>(TEST_CONNECTION_MUTATION, { id }, signal);
  return data.testWorkspaceConnection;
}

export async function fetchWorkspaceConnections(workspaceId: string): Promise<WorkspaceConnection[]> {
  const data = await graphql<{ workspaceConnections: WorkspaceConnection[] }>(WORKSPACE_CONNECTIONS_QUERY, { workspaceId });
  return data.workspaceConnections;
}

export async function fetchWorkspaceConnection(id: string): Promise<WorkspaceConnection | null> {
  const data = await graphql<{ workspaceConnection: WorkspaceConnection | null }>(WORKSPACE_CONNECTION_QUERY, { id });
  return data.workspaceConnection;
}

const TEST_NEW_CONNECTION_MUTATION = `
  mutation TestNewWorkspaceConnection($input: CreateWorkspaceConnectionInput!) {
    testNewWorkspaceConnection(input: $input) { status message }
  }
`;

/** What testing a connection not yet added found. */
export interface ConnectionDraftCheck {
  status: 'CONNECTED' | 'FAILED';
  message: string;
}

/** The Add dialog's Test: the connection as typed, checked by the server, and nothing stored. */
export async function testNewWorkspaceConnection(input: NewWorkspaceConnectionInput, signal?: AbortSignal): Promise<ConnectionDraftCheck> {
  const data = await graphql<{ testNewWorkspaceConnection: ConnectionDraftCheck }>(TEST_NEW_CONNECTION_MUTATION, { input }, signal);
  return data.testNewWorkspaceConnection;
}

const TEST_EDITED_CONNECTION_MUTATION = `
  mutation TestEditedWorkspaceConnection($id: ID!, $input: UpdateWorkspaceConnectionInput!) {
    testEditedWorkspaceConnection(id: $id, input: $input) { status message }
  }
`;

/** The settings page's Test with unsaved changes: the saved connection with the form laid over it, nothing stored. */
export async function testEditedWorkspaceConnection(
  id: string,
  input: Parameters<typeof updateWorkspaceConnection>[1],
  signal?: AbortSignal,
): Promise<ConnectionDraftCheck> {
  const data = await graphql<{ testEditedWorkspaceConnection: ConnectionDraftCheck }>(TEST_EDITED_CONNECTION_MUTATION, { id, input }, signal);
  return data.testEditedWorkspaceConnection;
}

export type NewWorkspaceConnectionInput = Parameters<typeof createWorkspaceConnection>[0];

export async function createWorkspaceConnection(input: {
  workspaceId: string;
  name: string;
  type: ConnectionType;
  /** What it is for, in a sentence. */
  description?: string;
  /**
   * The plugin kind to label it as, sent with `type: 'HTTP'`. Omitted for a core
   * kind and for a plain endpoint; see `WorkspaceConnection.pluginType`.
   */
  pluginType?: string;
  /** The plugin preset it is made from, sent with that preset's `type`; the server writes the preset's host in. */
  preset?: string;
  /**
   * Where the service is. Omitted for the kinds that address themselves: a Slack
   * connection always talks to the Web API, and the server writes that in
   * whatever the client sends, so there is nothing here worth asking for.
   */
  url?: string;
  authType?: AuthType;
  secret?: string;
  /** A workspace secret to read the credential from, instead of a copy here. Not with `secret`. */
  secretVariableId?: string;
  /** Slack's app-level token. Given one, the connection listens as well as sends. */
  appToken?: string;
  /** The app-level token's own reference, chosen separately from `secretVariableId`. */
  appTokenVariableId?: string;
  /** Slack's user token (xoxp-). Given one, the connection can also search. */
  userToken?: string;
  /** The user token's own reference, chosen separately again. */
  userTokenVariableId?: string;
  /** A client certificate, PEM, for a far end that asks for one (mutual TLS). */
  clientCertificate?: string;
  /** The certificate's own reference to a workspace secret. */
  clientCertificateVariableId?: string;
  /** Its private key, PEM. */
  clientKey?: string;
  /** The private key's own reference to a workspace secret. */
  clientKeyVariableId?: string;
  /** The key's passphrase, where it has one, and its own reference. */
  clientKeyPassword?: string;
  clientKeyPasswordVariableId?: string;
  /** Where the mail server listens; omitted takes the port the security implies. */
  smtpPort?: number;
  /** Who to log in as; omitted sends without authenticating, and the password is `secret`. */
  smtpUsername?: string;
  smtpFrom?: string;
  smtpSecurity?: MailSecurity;
  /** The folder an IMAP connection reads; omitted reads INBOX. */
  mailFolder?: string;
  /** A Reddit connection's app's client id; its secret is `secret` or `secretVariableId`. */
  clientId?: string;
  tenantId?: string;
  /** A GitHub App connection's installation id; its App id is `clientId` and its private key the secret. */
  installationId?: string;
  headers?: HttpHeader[];
  /** Whether agents granted it may call it at a path through the HTTP tools, and with which methods. */
  agentHttpPaths?: boolean;
  agentHttpMethods?: string[];
  /** Values for the fields its plugin kind declares. */
  pluginFields?: ConnectionFieldValue[];
}): Promise<WorkspaceConnection> {
  const data = await graphql<{ createWorkspaceConnection: WorkspaceConnection }>(CREATE_WORKSPACE_CONNECTION_MUTATION, { input });
  return data.createWorkspaceConnection;
}

/** Omitting `secret` or `appToken` keeps what is stored; an empty string clears it. */
export async function updateWorkspaceConnection(
  id: string,
  input: {
    /** Ignored for inherited connections, which follow the admin default. */
    name?: string;
    /** Omitted leaves it alone; empty takes it off. Ignored for inherited connections. */
    description?: string;
    /**
     * What kind of service this is. The server has always accepted a change
     * here; this client simply never sent one, so a connection's kind could
     * only be chosen when it was created and never corrected afterwards.
     */
    type?: ConnectionType;
    /** Omitted leaves the label alone; an empty string clears it back to a plain endpoint. */
    pluginType?: string;
    /** Omitted leaves the preset alone; an empty string makes it a connection typed in by hand. */
    preset?: string;
    authType?: AuthType;
    secret?: string;
    secretVariableId?: string;
    appToken?: string;
    appTokenVariableId?: string;
    userToken?: string;
    userTokenVariableId?: string;
    /** Omitted leaves it alone; empty takes it off. */
    clientCertificate?: string;
    clientCertificateVariableId?: string;
    clientKey?: string;
    clientKeyVariableId?: string;
    clientKeyPassword?: string;
    clientKeyPasswordVariableId?: string;
    smtpPort?: number;
    smtpUsername?: string;
    smtpFrom?: string;
    smtpSecurity?: MailSecurity;
    /** Omitted leaves it alone; empty goes back to INBOX. */
    mailFolder?: string;
    /** A Reddit connection's client id. Omitted leaves it alone; empty takes it off. */
    clientId?: string;
    /** A Teams bot's directory. Omitted leaves it alone; empty takes it off. */
    tenantId?: string;
    /** A GitHub App connection's installation id. Omitted leaves it alone; empty takes it off. */
    installationId?: string;
    urlOverride?: string;
    grantNewAgents?: boolean;
    agentHttpPaths?: boolean;
    agentHttpMethods?: string[];
    headers?: HttpHeader[];
    /** Omitted leaves them alone; a list replaces them. */
    pluginFields?: ConnectionFieldValue[];
  },
): Promise<WorkspaceConnection> {
  const data = await graphql<{ updateWorkspaceConnection: WorkspaceConnection }>(UPDATE_WORKSPACE_CONNECTION_MUTATION, {
    id,
    input,
  });
  return data.updateWorkspaceConnection;
}

export async function disconnectWorkspaceConnection(id: string): Promise<boolean> {
  const data = await graphql<{ disconnectWorkspaceConnection: boolean }>(DISCONNECT_MUTATION, { id });
  return data.disconnectWorkspaceConnection;
}

export async function revealWorkspaceConnectionSecret(id: string): Promise<string | null> {
  const data = await graphql<{ revealWorkspaceConnectionSecret: string | null }>(REVEAL_CONNECTION_MUTATION, { id });
  return data.revealWorkspaceConnectionSecret;
}

export async function revealWorkspaceConnectionAppToken(id: string): Promise<string | null> {
  const data = await graphql<{ revealWorkspaceConnectionAppToken: string | null }>(
    REVEAL_CONNECTION_APP_TOKEN_MUTATION,
    { id },
  );
  return data.revealWorkspaceConnectionAppToken;
}

export async function revealWorkspaceConnectionUserToken(id: string): Promise<string | null> {
  const data = await graphql<{ revealWorkspaceConnectionUserToken: string | null }>(
    REVEAL_CONNECTION_USER_TOKEN_MUTATION,
    { id },
  );
  return data.revealWorkspaceConnectionUserToken;
}

/** Where a Slack connection's Socket Mode socket stands, on the server that answered. #592. */
export type SlackSocketStatus = 'CONNECTED' | 'CONNECTING' | 'FAILED' | 'NOT_LISTENING' | 'DISABLED' | 'ELSEWHERE';

/**
 * A Slack connection's socket, as one server holds it.
 *
 * Times are ISO-8601. `sharedWithOthers` is Slack's `hello` counting more
 * connections for this Slack app than this server holds - somebody else is
 * listening with the app, and Slack hands them a share of its events.
 */
export interface SlackSocketState {
  status: SlackSocketStatus;
  connectedSince: string | null;
  lastEventAt: string | null;
  lastFailure: string | null;
  lastFailureAt: string | null;
  appConnections: number | null;
  sharedWithOthers: boolean;
}

const SLACK_SOCKET_FIELDS =
  'status connectedSince lastEventAt lastFailure lastFailureAt appConnections sharedWithOthers';

/**
 * Asked on its own rather than with the connection, so that the list of
 * connections - which selects the same fields - asks nothing about sockets.
 */
export async function fetchSlackSocket(id: string): Promise<SlackSocketState | null> {
  const data = await graphql<{ workspaceConnection: { slackSocket: SlackSocketState | null } | null }>(
    `query SlackSocket($id: ID!) { workspaceConnection(id: $id) { slackSocket { ${SLACK_SOCKET_FIELDS} } } }`,
    { id },
  );
  return data.workspaceConnection?.slackSocket ?? null;
}

/** Closes the socket and opens it again, on every server; answers how it stands on this one. */
export async function reconnectSlackConnection(id: string): Promise<SlackSocketState> {
  const data = await graphql<{ reconnectSlackConnection: SlackSocketState }>(
    `mutation ReconnectSlackConnection($id: ID!) { reconnectSlackConnection(id: $id) { ${SLACK_SOCKET_FIELDS} } }`,
    { id },
  );
  return data.reconnectSlackConnection;
}

/**
 * What asking a Slack connection about a typed user or channel came back with.
 *
 * Three outcomes and not two, because the server refuses to collapse them: a
 * name nothing answers to and a question that was never put want opposite
 * things done about them - a name to correct against a scope to add to the
 * Slack app - and a screen that painted both as "wrong" would send somebody to
 * mend a connection that is not broken.
 */
export type SlackTargetOutcome = 'FOUND' | 'NOT_FOUND' | 'UNCHECKED';

export interface SlackTargetCheck {
  outcome: SlackTargetOutcome;
  /**
   * One sentence or two, ready to show, never empty.
   *
   * Printed as it arrives and never reworded. It is written to carry the whole
   * of the answer - including, for `UNCHECKED`, which scope to add and why a
   * token that posts perfectly well can still be unable to look anything up -
   * and the picker built over the same endpoints will show the same sentence.
   * A second copy of that wording here would be a second thing to keep true.
   */
  message: string;
  /** Slack's own id, when it was found. */
  id: string | null;
  /** What Slack calls it, when it was found: `#general`, `Alice Adams`. */
  label: string | null;
  /**
   * Which of the two it turned out to be, when it was found, and null
   * otherwise.
   *
   * The answer to a question asked without a `target`, which is how every
   * caller asks: an action holds a name and no kind, so this is what a form
   * draws a mark from rather than something it saves.
   */
  target: MessageTarget | null;
}

/*
 * `$target` is nullable here, which is the whole of issue #176 on the wire.
 * Slack does not differentiate when sending - one `chat.postMessage` takes a
 * channel id or a user id - and the split only ever described which endpoint
 * does the looking up. Sent null, both are asked and the answers merged, and
 * `target` on the answer says which it was. A field whose kind is not settled
 * asks without one rather than asking nothing.
 */
const SLACK_TARGET_QUERY = `
  query SlackTarget($connectionId: ID!, $target: MessageTarget, $name: String!) {
    slackTarget(connectionId: $connectionId, target: $target, name: $name) {
      outcome
      message
      id
      label
      target
    }
  }
`;

/**
 * Whether a Slack connection can see the user or channel typed into a field.
 *
 * A question and never a gate: nothing about saving an action asks this, and
 * `targetName` stays free text whatever it answers. `name` is sent exactly as
 * it was typed - `#general`, `@alice`, an address, an id pasted out of Slack -
 * because the server is the one that knows what each of those means.
 *
 * `target` narrows the question and is not needed to ask it. Every field here
 * sends null - nothing stores a kind for one to send - so both are asked and
 * the answer says which the name turned out to be.
 */
export async function checkSlackTarget(
  connectionId: string,
  target: MessageTarget | null,
  name: string,
): Promise<SlackTargetCheck> {
  const data = await graphql<{ slackTarget: SlackTargetCheck }>(SLACK_TARGET_QUERY, {
    connectionId,
    target,
    name,
  });
  return data.slackTarget;
}

/** One user or channel a connection can see, offered for somebody to take. */
export interface SlackSuggestion {
  /** Slack's own id - `C0123456789`, `U0123456789`. Unique, and what a row is keyed by. */
  id: string;
  /** What the field is filled with when this is taken: `#general`, `@alice`. */
  name: string;
  /**
   * Which of the two this row is.
   *
   * On the row rather than on the list, because one list holds both when the
   * question was asked without a kind, and a row that cannot say which it is
   * can be neither drawn nor acted on. It is the same value `createAction`
   * takes, so taking a row settles the kind as well as the name.
   */
  target: MessageTarget;
  /**
   * What Slack calls the member, where that says something the handle does not.
   *
   * Null for a channel, whose one name is `name`, and null for a member whose
   * name only repeats their handle - so a second line is drawn only where there
   * is a second thing to say.
   */
  realName: string | null;
}

/**
 * What a Slack connection has to offer against what has been typed so far.
 *
 * The same three outcomes as the check, meaning the same things, so one field
 * can carry both answers without a second vocabulary. None of it is a verdict:
 * `matches` is what was worth offering and never what may be entered.
 */
export interface SlackSuggestions {
  outcome: SlackTargetOutcome;
  /**
   * One line, ready to show, and empty when there is nothing worth saying -
   * which is the usual answer.
   *
   * Printed as it arrives and never reworded, like the check's. The server
   * says something in exactly three cases and each of them is a case a list on
   * its own would get wrong: `UNCHECKED`, where this is the reason there are no
   * suggestions at all; `NOT_FOUND`, where it is the caveat that keeps an empty
   * list from reading as a verdict; and a `FOUND` that is not complete, where
   * it says the list was cut and narrowing will find the rest.
   */
  message: string;
  /** Best first: what the typing matches exactly, then starts with, then contains. */
  matches: SlackSuggestion[];
  /**
   * Whether `matches` is everything that matches.
   *
   * False when Slack was not read to the end, and false when more matched than
   * came back. Both mean the same thing to somebody typing - there may be more
   * - and neither is ever a reason to refuse what they type.
   */
  complete: boolean;
}

/*
 * `$target` is nullable for the reason it is nullable on the check above, and
 * with one more consequence: omitted, one list comes back holding channels and
 * members together, each row saying which it is. It does not read a third list
 * - the two per-connection lists are the ones already cached - so a merged
 * question costs no more than a narrowed one.
 */
const SLACK_SUGGESTIONS_QUERY = `
  query SlackSuggestions($connectionId: ID!, $target: MessageTarget, $typed: String) {
    slackSuggestions(connectionId: $connectionId, target: $target, typed: $typed) {
      outcome
      message
      matches { id name target realName }
      complete
    }
  }
`;

/**
 * The users or channels a Slack connection can see that match what is typed.
 *
 * The reading half of the same two endpoints the check puts a question to, and
 * cheap in a way the check is not: each connection's list is read from Slack
 * once and filtered in memory, so this is a lookup in a map rather than a call
 * to Slack, and a picker may ask it on a pause between keystrokes.
 *
 * `typed` is sent exactly as it stands, sigil and all - the server strips the
 * `#` or the `@` before matching - and an empty one asks for the first few of
 * everything, which is what a picker shows when it opens.
 *
 * It suggests and never gates. Nothing that saves reads this, and plenty of
 * correct values will never appear in it: an id pasted out of somebody else's
 * message, a member who joined a minute ago, a private channel this bot was
 * never invited to.
 *
 * `target` narrows the list and is not needed to ask for one. Every field here
 * sends null, so one list comes back holding both kinds, ordered together -
 * exact, then what starts with the typing, then what contains it - with each
 * row carrying its own kind.
 */
export async function fetchSlackSuggestions(
  connectionId: string,
  target: MessageTarget | null,
  typed: string,
): Promise<SlackSuggestions> {
  const data = await graphql<{ slackSuggestions: SlackSuggestions }>(SLACK_SUGGESTIONS_QUERY, {
    connectionId,
    target,
    typed,
  });
  return data.slackSuggestions;
}

export async function fetchMcpServers(workspaceId: string): Promise<McpServer[]> {
  const data = await graphql<{ mcpServers: McpServer[] }>(MCP_SERVERS_QUERY, { workspaceId });
  return data.mcpServers;
}

/**
 * Opens a handshake and asks the server for its tools.
 *
 * The same two calls an agent makes, so what comes back is what an agent would
 * find — which is the only reason a check is worth pressing.
 */
export async function checkMcpServer(id: string, signal?: AbortSignal): Promise<McpServerCheck> {
  const data = await graphql<{ checkMcpServer: McpServerCheck }>(CHECK_MCP_SERVER_MUTATION, { id }, signal);
  return data.checkMcpServer;
}

export async function fetchMcpServer(id: string): Promise<McpServer | null> {
  const data = await graphql<{ mcpServer: McpServer | null }>(MCP_SERVER_QUERY, { id });
  return data.mcpServer;
}

const CHECK_MCP_SERVER_CHANGES_MUTATION = `
  mutation CheckMcpServerChanges($id: ID!, $input: UpdateMcpServerInput!) {
    checkMcpServerChanges(id: $id, input: $input) { reachable detail tools }
  }
`;

/**
 * The settings page's Check while it holds changes not yet saved: the saved
 * server as the form holds it, a credential left untouched being the stored
 * one. Nothing is saved or recorded.
 */
export async function checkMcpServerChanges(id: string, input: Parameters<typeof updateMcpServer>[1], signal?: AbortSignal): Promise<McpServerCheck> {
  const data = await graphql<{ checkMcpServerChanges: McpServerCheck }>(CHECK_MCP_SERVER_CHANGES_MUTATION, { id, input }, signal);
  return data.checkMcpServerChanges;
}

const CHECK_MCP_SERVER_DRAFT_MUTATION = `
  mutation CheckMcpServerDraft($input: CreateMcpServerInput!) {
    checkMcpServerDraft(input: $input) { reachable detail tools }
  }
`;

/** The add dialog's Test: the same check on what the form holds, saving nothing. */
export async function checkMcpServerDraft(input: Parameters<typeof createMcpServer>[0], signal?: AbortSignal): Promise<McpServerCheck> {
  const data = await graphql<{ checkMcpServerDraft: McpServerCheck }>(CHECK_MCP_SERVER_DRAFT_MUTATION, { input }, signal);
  return data.checkMcpServerDraft;
}

export async function createMcpServer(input: {
  workspaceId: string;
  name: string;
  address: string;
  description?: string;
  authType?: AuthType;
  secret?: string;
  /** A workspace secret to read the credential from, instead of a copy here. Not with `secret`. */
  secretVariableId?: string;
  headers?: HttpHeader[];
}): Promise<McpServer> {
  const data = await graphql<{ createMcpServer: McpServer }>(CREATE_MCP_SERVER_MUTATION, { input });
  return data.createMcpServer;
}

/** Omitting `secret` keeps the stored credentials; an empty string clears them. */
export async function updateMcpServer(
  id: string,
  input: {
    name: string;
    address: string;
    /** Blank clears it. */
    description?: string;
    authType?: AuthType;
    secret?: string;
    /** Points the credential at a workspace secret, dropping any copy it held. Not with `secret`. */
    secretVariableId?: string;
    headers?: HttpHeader[];
  },
): Promise<McpServer> {
  const data = await graphql<{ updateMcpServer: McpServer }>(UPDATE_MCP_SERVER_MUTATION, { id, input });
  return data.updateMcpServer;
}

export async function removeMcpServer(id: string): Promise<boolean> {
  const data = await graphql<{ removeMcpServer: boolean }>(REMOVE_MCP_SERVER_MUTATION, { id });
  return data.removeMcpServer;
}

export async function revealMcpServerSecret(id: string): Promise<string | null> {
  const data = await graphql<{ revealMcpServerSecret: string | null }>(REVEAL_MCP_SECRET_MUTATION, { id });
  return data.revealMcpServerSecret;
}

/**
 * A template of connections and MCP servers: the installation's, offered on
 * every workspace's Integrations page. Issue #646. Made from a row, as a
 * template of models is, and holding the settings without the credentials.
 */
export interface IntegrationTemplate {
  id: string;
  name: string;
  description: string | null;
  /** The connections in it, by name. */
  connections: string[];
  /** The MCP servers in it, by name. */
  mcpServers: string[];
}

/** Which of the two an integration is. */
export type IntegrationKind = 'CONNECTION' | 'MCP_SERVER';

/** A row a used template made without the credential it held where it came from. */
export interface IntegrationNeed {
  kind: IntegrationKind;
  id: string;
  name: string;
}

/** What using a template made, and what it left alone. */
export interface IntegrationImport {
  connections: string[];
  mcpServers: string[];
  needsCredential: IntegrationNeed[];
  /** Names left alone because the workspace already has one. */
  skipped: string[];
}

const INTEGRATION_TEMPLATE_FIELDS = 'id name description connections mcpServers';

/** The templates of connections and MCP servers, by name. */
export async function fetchIntegrationTemplates(): Promise<IntegrationTemplate[]> {
  const data = await graphql<{ integrationTemplates: IntegrationTemplate[] }>(
    `query IntegrationTemplates { integrationTemplates { ${INTEGRATION_TEMPLATE_FIELDS} } }`,
  );
  return data.integrationTemplates;
}

/** Publishes one connection, without its credentials, as a template. Administrators. */
export async function saveConnectionAsTemplate(
  workspaceId: string,
  id: string,
  name: string,
  description: string | null,
  replace = false,
): Promise<IntegrationTemplate> {
  const data = await graphql<{ saveConnectionAsTemplate: IntegrationTemplate }>(
    `mutation SaveConnectionAsTemplate($workspaceId: ID!, $id: ID!, $name: String!, $description: String, $replace: Boolean) {
       saveConnectionAsTemplate(workspaceId: $workspaceId, id: $id, name: $name, description: $description, replace: $replace) { ${INTEGRATION_TEMPLATE_FIELDS} }
     }`,
    { workspaceId, id, name, description, replace },
  );
  return data.saveConnectionAsTemplate;
}

/** Publishes one MCP server, without its credential, as a template. Administrators. */
export async function saveMcpServerAsTemplate(
  workspaceId: string,
  id: string,
  name: string,
  description: string | null,
  replace = false,
): Promise<IntegrationTemplate> {
  const data = await graphql<{ saveMcpServerAsTemplate: IntegrationTemplate }>(
    `mutation SaveMcpServerAsTemplate($workspaceId: ID!, $id: ID!, $name: String!, $description: String, $replace: Boolean) {
       saveMcpServerAsTemplate(workspaceId: $workspaceId, id: $id, name: $name, description: $description, replace: $replace) { ${INTEGRATION_TEMPLATE_FIELDS} }
     }`,
    { workspaceId, id, name, description, replace },
  );
  return data.saveMcpServerAsTemplate;
}

/** Reads a template of integrations into the workspace; a name already there is left alone. */
export async function applyIntegrationTemplate(workspaceId: string, id: string): Promise<IntegrationImport> {
  const data = await graphql<{ useIntegrationTemplate: IntegrationImport }>(
    `mutation UseIntegrationTemplate($workspaceId: ID!, $id: ID!) {
       useIntegrationTemplate(workspaceId: $workspaceId, id: $id) { connections mcpServers skipped needsCredential { kind id name } }
     }`,
    { workspaceId, id },
  );
  return data.useIntegrationTemplate;
}

/** Saves one connection's settings as an integrations file named after it - with its credentials, as plain text, only when asked. */
export async function exportConnection(workspaceId: string, connection: { id: string; name: string }, withCredentials = false): Promise<void> {
  const query = withCredentials ? '?credentials=true' : '';
  const answer = await fetch(`/api/workspaces/${workspaceId}/connections/${connection.id}/export${query}`, { credentials: 'same-origin' });
  if (!answer.ok) throw new Error(t('Could not export the connection.'));
  const url = URL.createObjectURL(await answer.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = `${connection.name.replace(/[^\w.-]+/g, '-')}.orkx.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reads an integrations file - an exported connection - into the workspace, as using a template does. */
export async function importIntegrations(workspaceId: string, content: string): Promise<IntegrationImport> {
  const data = await graphql<{ importIntegrations: IntegrationImport }>(
    `mutation ImportIntegrations($workspaceId: ID!, $content: String!) {
       importIntegrations(workspaceId: $workspaceId, content: $content) { connections mcpServers skipped needsCredential { kind id name } }
     }`,
    { workspaceId, content },
  );
  return data.importIntegrations;
}

/** How the status column reads. */
export function statusLabel(status: ConnectionStatus): string {
  switch (status) {
    case 'CONNECTED':
      return 'Connected';
    case 'FAILED':
      return t('Check failed');
    case 'NOT_CHECKED':
      return t('Not checked');
    case 'NOT_CONFIGURED':
      return t('Not configured');
  }
}

/** "SLACK" -> "Slack", as the tables show it. */
export function connectionTypeLabel(type: ConnectionType): string {
  switch (type) {
    case 'SLACK':
      return 'Slack';
    case 'SMTP':
      return t('Email (SMTP)');
    case 'IMAP':
      return t('Email inbox (IMAP)');
    case 'SMPP':
      return t('Text messages (SMPP)');
    case 'REDDIT':
      return 'Reddit';
    case 'TEAMS':
      return t('Microsoft Teams bot');
    case 'HTTP':
      return t('HTTP endpoint');
  }
}

/**
 * What a connection's kind reads as, the plugin's label where it wears one.
 *
 * A connection labelled by a plugin is shown as the plugin names it - "Prometheus
 * server" - rather than as the "HTTP endpoint" it is underneath, which is the
 * whole point of the label. One whose plugin has since been unloaded shows the
 * stored id: it is still not a plain endpoint, and saying so is better than
 * saying nothing about it.
 */
export function connectionKindLabel(
  connection: Pick<WorkspaceConnection, 'type' | 'pluginType' | 'preset'>,
  kinds: readonly PluginConnectionType[],
  presets: readonly PluginConnectionPreset[] = [],
): string {
  /*
   * A preset's label where it was made from one - "Gmail (send)" - and the kind
   * it is where that plugin has gone: it is an ordinary SMTP connection either
   * way, so the stored id would say less than "Email (SMTP)" does.
   */
  if ((connection.preset ?? null) !== null) {
    return presets.find((preset) => preset.id === connection.preset)?.label ?? connectionTypeLabel(connection.type);
  }
  if (connection.pluginType === null) return connectionTypeLabel(connection.type);
  return kinds.find((kind) => kind.id === connection.pluginType)?.label ?? connection.pluginType;
}

/**
 * How a plugin kind is offered in a Type menu: its label, and the plugin's name
 * after it only where two plugins label a kind the same way. "Prometheus" on its
 * own is enough until a second plugin also calls something Prometheus.
 */
export function pluginKindOptionLabel(kind: PluginConnectionType, offered: readonly PluginConnectionType[]): string {
  const shared = offered.some(
    (other) => other.id !== kind.id && other.label.toLowerCase() === kind.label.toLowerCase(),
  );
  return shared ? `${kind.label} · ${kind.pluginName}` : kind.label;
}

/**
 * Whether a connection is one a plugin parameter may name.
 *
 * `connectionType` on a parameter is either a core kind - SLACK, SMTP, HTTP -
 * or the name of a kind the plugin declares itself, in which case only the
 * connections labelled `pluginKey/name` are its own. A parameter asking for HTTP
 * takes every HTTP connection, labelled or not: a labelled one is still an HTTP
 * endpoint, and a plugin that asked for any of those meant any of those.
 */
export function offersConnection(
  connection: Pick<WorkspaceConnection, 'type' | 'pluginType'>,
  connectionType: string | null,
  pluginKey: string,
): boolean {
  if (connectionType === null) return true;
  if ((CORE_CONNECTION_TYPES as readonly string[]).includes(connectionType)) return connection.type === connectionType;
  return connection.pluginType === `${pluginKey}/${connectionType}`;
}

/** The auth column reads "API Key ••••" once credentials are stored. */
export function authLabel(authType: AuthType, secretSet: boolean): string {
  const name = authTypeLabel(authType);
  if (authType === 'NONE') return name;
  return secretSet ? `${name} ••••` : name;
}

/** What the secret field holds for this kind of auth: Basic is sent as the base64 of username:password. */
export function secretPlaceholder(authType: AuthType): string {
  if (authType === 'GITHUB_APP') return '-----BEGIN RSA PRIVATE KEY-----';
  return authType === 'BASIC' ? t('username:password') : t('Enter token or key...');
}

export function authTypeLabel(authType: AuthType): string {
  switch (authType) {
    case 'NONE':
      return 'None';
    case 'API_KEY':
      return t('API Key');
    case 'BEARER_TOKEN':
      return t('Bearer Token');
    case 'BASIC':
      return t('Basic');
    case 'GITHUB_APP':
      return t('GitHub App');
  }
}

/** One line on what each kind of auth sends, as `ConnectionTarget.requestHeaders` on the server sends it. */
export function authTypeHint(authType: AuthType): string {
  switch (authType) {
    case 'NONE':
      return t('Sends no credentials.');
    case 'API_KEY':
      return t('Sends the key as the Authorization header, as it is.');
    case 'BEARER_TOKEN':
      return t('Sends the token as Authorization: Bearer.');
    case 'BASIC':
      return t('Sends username:password, base64-encoded, as Basic authorization.');
    case 'GITHUB_APP':
      return t("Signs a JWT with the App's private key and sends a one-hour installation token, minted on the server, as Authorization: Bearer.");
  }
}
