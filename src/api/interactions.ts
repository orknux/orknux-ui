import { graphql } from './client';
import type { ConnectionType, NewWorkspaceConnectionInput } from './integrations';

/** One answer on offer: `id` is what is sent back, `label` what the button says. */
export interface InteractionOption {
  id: string;
  label: string;
  /** A hint for drawing it: primary, danger, or null. */
  style: string | null;
  /** What choosing it means, in a line. */
  description: string | null;
}

/**
 * A question put to a person in a conversation on behalf of something that
 * needs a decision - an agent asking to expose a port, and whatever asks next.
 * Drawn from its options alone; `kind` only says which server-side handler
 * acts on the answer.
 */
export interface InteractionRequest {
  id: string;
  kind: string;
  askedBy: string | null;
  question: string;
  options: InteractionOption[];
  /** What it is about, item by item - the tools an agent asks for - drawn as a list under the question. */
  items: InteractionItem[];
  /** The option chosen; `settled` when it was decided elsewhere; null while open. */
  chosen: string | null;
  chosenBy: string | null;
  chosenAt: string | null;
  /** What became of it, kept up to date when it changes elsewhere. */
  outcome: string | null;
  createdAt: string;
  /** Whether several options may be chosen; `chosen` is then their ids joined by commas. */
  multiple: boolean;
  /** Whether the person may answer in their own words. */
  allowsText: boolean;
  /** What the person wrote, where they wrote anything. */
  text: string | null;
  /** Whether it may be closed without an answer: an agent's own question may, a yes-or-no request may not. */
  dismissible: boolean;
  /** What a `connection.offer` request proposes; null for every other kind. */
  connectionOffer: ConnectionOffer | null;
}

/** The kind of request an agent's offer of a connection is, drawn as a form rather than as buttons. */
export const CONNECTION_OFFER_KIND = 'connection.offer';

/** One setting or header of an offer, by the name the agent's tool gives it. */
export interface ConnectionOfferValue {
  name: string;
  value: string;
}

/**
 * A connection an agent offers to set up: everything but the credential, which
 * it only names. The person fills that in on the card, and the agent never sees it.
 */
export interface ConnectionOffer {
  /** Where it would be made. */
  workspaceId: string;
  type: ConnectionType;
  /** The plugin's kind it is made as, `pluginKey/name`, and what the plugin calls it; null for a built-in kind. */
  pluginType: string | null;
  pluginLabel: string | null;
  name: string;
  /** An HTTP connection's base URL, or a mail or SMS server's host. */
  address: string | null;
  description: string | null;
  /** authType, httpPaths, httpMethods, port, security, username, from, folder, clientId, tenantId. */
  settings: ConnectionOfferValue[];
  headers: ConnectionOfferValue[];
  /** secret, appToken, userToken: the fields the person fills in. */
  credentials: string[];
  why: string;
  /** How the person gets the credential, in the agent's words. */
  how: string | null;
  agentId: string | null;
  agentName: string | null;
  /** Whether the person reading may add connections here; where not, the card says so and links the Integrations page. */
  mayCreate: boolean;
  /** Whether Create also gives the connection to the agent. */
  mayGrant: boolean;
  /** The Integrations page with the proposal filled in. */
  integrationsUrl: string;
  /** The connection made, once it was. */
  connectionId: string | null;
}

/** One thing a request is about: a tool asked for, with what sort of tool it is and what it does. */
export interface InteractionItem {
  name: string;
  kind: string | null;
  description: string | null;
}

const FIELDS =
  'id kind askedBy question options { id label style description } items { name kind description } chosen chosenBy chosenAt outcome createdAt multiple allowsText text dismissible ' +
  'connectionOffer { workspaceId type pluginType pluginLabel name address description settings { name value } headers { name value } credentials why how agentId agentName mayCreate mayGrant integrationsUrl connectionId }';

export async function fetchSessionRequests(sessionId: string): Promise<InteractionRequest[]> {
  const data = await graphql<{ sessionRequests: InteractionRequest[] }>(
    `query SessionRequests($sessionId: ID!) { sessionRequests(sessionId: $sessionId) { ${FIELDS} } }`,
    { sessionId },
  );
  return data.sessionRequests;
}

export async function answerRequest(id: string, option: string): Promise<InteractionRequest> {
  const data = await graphql<{ answerRequest: InteractionRequest }>(
    `mutation AnswerRequest($id: ID!, $option: String!) { answerRequest(id: $id, option: $option) { ${FIELDS} } }`,
    { id, option },
  );
  return data.answerRequest;
}

/** Any number of the options a request offers, and the person's own words where it takes them. */
export async function answerRequestWith(id: string, options: string[], text: string | null): Promise<InteractionRequest> {
  const data = await graphql<{ answerRequest: InteractionRequest }>(
    `mutation AnswerRequest($id: ID!, $options: [String!], $text: String) {
       answerRequest(id: $id, options: $options, text: $text) { ${FIELDS} }
     }`,
    { id, options, text },
  );
  return data.answerRequest;
}

/**
 * Closes a question without answering it; whoever asked is told it was dismissed.
 * Only for a request that says it is `dismissible`.
 */
export async function dismissRequest(id: string): Promise<InteractionRequest> {
  const data = await graphql<{ dismissRequest: InteractionRequest }>(
    `mutation DismissRequest($id: ID!) { dismissRequest(id: $id) { ${FIELDS} } }`,
    { id },
  );
  return data.dismissRequest;
}

/**
 * An offered connection's Create: the connection as the person filled it in,
 * made as the Integrations page makes one, and given to the agent where they may.
 */
export async function createOfferedConnection(id: string, input: NewWorkspaceConnectionInput): Promise<InteractionRequest> {
  const data = await graphql<{ createOfferedConnection: InteractionRequest }>(
    `mutation CreateOfferedConnection($id: ID!, $input: CreateWorkspaceConnectionInput!) {
       createOfferedConnection(id: $id, input: $input) { ${FIELDS} }
     }`,
    { id, input },
  );
  return data.createOfferedConnection;
}
