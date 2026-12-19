import { graphql } from './client';

/**
 * Orknux Personal: MCP servers a person adds with their own credential, used in
 * their own chats and Slack direct messages; and the approved list an
 * administrator keeps. See PersonalMcpServers.kt on the server.
 */
export type McpAuthType = 'NONE' | 'API_KEY' | 'BEARER_TOKEN' | 'BASIC';

export interface ApprovedMcpServer {
  id: string;
  name: string;
  address: string;
  description: string | null;
  authType: McpAuthType;
}

export interface PersonalMcpServer {
  id: string;
  name: string;
  address: string;
  authType: McpAuthType;
  approvedId: string | null;
  enabled: boolean;
  secretSet: boolean;
  /** Used now: on, and approved or added while any address is allowed. */
  usable: boolean;
}

export interface PersonalMcpInput {
  approvedId?: string | null;
  name?: string;
  address?: string;
  authType?: McpAuthType;
  secret?: string;
  clearSecret?: boolean;
  enabled?: boolean;
}

const APPROVED = 'id name address description authType';
const MINE = 'id name address authType approvedId enabled secretSet usable';

export async function fetchApprovedMcpServers(): Promise<ApprovedMcpServer[]> {
  return (await graphql<{ approvedMcpServers: ApprovedMcpServer[] }>(`query { approvedMcpServers { ${APPROVED} } }`)).approvedMcpServers;
}

export async function saveApprovedMcpServer(id: string | null, input: Omit<ApprovedMcpServer, 'id'>): Promise<ApprovedMcpServer> {
  if (id === null) {
    return (
      await graphql<{ createApprovedMcpServer: ApprovedMcpServer }>(
        `mutation ($i: ApprovedMcpServerInput!) { createApprovedMcpServer(input: $i) { ${APPROVED} } }`,
        { i: input },
      )
    ).createApprovedMcpServer;
  }
  return (
    await graphql<{ updateApprovedMcpServer: ApprovedMcpServer }>(
      `mutation ($id: ID!, $i: ApprovedMcpServerInput!) { updateApprovedMcpServer(id: $id, input: $i) { ${APPROVED} } }`,
      { id, i: input },
    )
  ).updateApprovedMcpServer;
}

export async function deleteApprovedMcpServer(id: string): Promise<boolean> {
  return (await graphql<{ deleteApprovedMcpServer: boolean }>('mutation ($id: ID!) { deleteApprovedMcpServer(id: $id) }', { id })).deleteApprovedMcpServer;
}

export async function setPersonalMcpAnyServer(allowed: boolean): Promise<boolean> {
  return (
    await graphql<{ setPersonalMcpAnyServer: { personalMcpAnyServer: boolean } }>(
      'mutation ($a: Boolean!) { setPersonalMcpAnyServer(allowed: $a) { personalMcpAnyServer } }',
      { a: allowed },
    )
  ).setPersonalMcpAnyServer.personalMcpAnyServer;
}

export async function fetchMyMcpServers(): Promise<{ servers: PersonalMcpServer[]; anyAllowed: boolean }> {
  const data = await graphql<{ myMcpServers: PersonalMcpServer[]; personalMcpAnyServerAllowed: boolean }>(
    `query { myMcpServers { ${MINE} } personalMcpAnyServerAllowed }`,
  );
  return { servers: data.myMcpServers, anyAllowed: data.personalMcpAnyServerAllowed };
}

export async function addMyMcpServer(input: PersonalMcpInput): Promise<PersonalMcpServer> {
  return (await graphql<{ addMyMcpServer: PersonalMcpServer }>(`mutation ($i: PersonalMcpServerInput!) { addMyMcpServer(input: $i) { ${MINE} } }`, { i: input }))
    .addMyMcpServer;
}

export async function updateMyMcpServer(id: string, input: PersonalMcpInput): Promise<PersonalMcpServer> {
  return (
    await graphql<{ updateMyMcpServer: PersonalMcpServer }>(
      `mutation ($id: ID!, $i: PersonalMcpServerInput!) { updateMyMcpServer(id: $id, input: $i) { ${MINE} } }`,
      { id, i: input },
    )
  ).updateMyMcpServer;
}

export async function removeMyMcpServer(id: string): Promise<boolean> {
  return (await graphql<{ removeMyMcpServer: boolean }>('mutation ($id: ID!) { removeMyMcpServer(id: $id) }', { id })).removeMyMcpServer;
}

export async function revealMyMcpServerSecret(id: string): Promise<string | null> {
  return (await graphql<{ revealMyMcpServerSecret: string | null }>('mutation ($id: ID!) { revealMyMcpServerSecret(id: $id) }', { id })).revealMyMcpServerSecret;
}

export async function checkMyMcpServer(id: string): Promise<{ reachable: boolean; detail: string; toolCount: number | null }> {
  return (
    await graphql<{ checkMyMcpServer: { reachable: boolean; detail: string; toolCount: number | null } }>(
      'mutation ($id: ID!) { checkMyMcpServer(id: $id) { reachable detail toolCount } }',
      { id },
    )
  ).checkMyMcpServer;
}
