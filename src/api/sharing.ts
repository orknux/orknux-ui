import { graphql } from './client';
import { MODEL_FIELDS } from './models';
import { WORKSPACE_CONNECTION_FIELDS } from './integrations';
import type { WorkspaceConnection } from './integrations';
import type { Model } from './models';

/** What one workspace may lend another. */
export type ShareKind = 'VARIABLE_CATALOG' | 'MODEL_PROVIDER' | 'CONNECTION';

/** One component one workspace lends another; see the server's WorkspaceSharing. */
export interface WorkspaceShare {
  id: string;
  kind: ShareKind;
  componentId: string;
  /** Null for a component that has gone since. */
  componentName: string | null;
  /** What an agent's catalog grant holds for a lent catalog: share:<catalog id>. */
  grant: string;
  ownerWorkspaceId: string;
  ownerWorkspaceName: string | null;
  /** Null for a share to every workspace. */
  granteeWorkspaceId: string | null;
  /** Lent to every workspace, those made later included. */
  everyWorkspace: boolean;
  granteeWorkspaceName: string | null;
  createdAt: string;
  createdBy: string;
}

const FIELDS =
  'id kind componentId componentName grant ownerWorkspaceId ownerWorkspaceName granteeWorkspaceId granteeWorkspaceName everyWorkspace createdAt createdBy';

/** What [workspaceId] lends, and to whom. Its administrators. */
export async function fetchSharesGiven(workspaceId: string): Promise<WorkspaceShare[]> {
  const data = await graphql<{ workspaceSharesGiven: WorkspaceShare[] }>(
    `query($workspaceId: ID!) { workspaceSharesGiven(workspaceId: $workspaceId) { ${FIELDS} } }`,
    { workspaceId },
  );
  return data.workspaceSharesGiven;
}

/** What other workspaces lend [workspaceId]. */
export async function fetchSharesReceived(workspaceId: string): Promise<WorkspaceShare[]> {
  const data = await graphql<{ workspaceSharesReceived: WorkspaceShare[] }>(
    `query($workspaceId: ID!) { workspaceSharesReceived(workspaceId: $workspaceId) { ${FIELDS} } }`,
    { workspaceId },
  );
  return data.workspaceSharesReceived;
}

/** The models of every provider lent to [workspaceId]. */
export async function fetchSharedModels(workspaceId: string): Promise<Model[]> {
  const data = await graphql<{ sharedModels: Model[] }>(
    `query($workspaceId: ID!) { sharedModels(workspaceId: $workspaceId) { ${MODEL_FIELDS} } }`,
    { workspaceId },
  );
  return data.sharedModels;
}

export async function shareWithWorkspace(
  workspaceId: string,
  /** Null with [everyWorkspace]: lent to every workspace, those made later included. */
  granteeWorkspaceId: string | null,
  kind: ShareKind,
  componentId: string,
  everyWorkspace = false,
): Promise<WorkspaceShare> {
  const data = await graphql<{ shareWithWorkspace: WorkspaceShare }>(
    `mutation($input: ShareInput!) { shareWithWorkspace(input: $input) { ${FIELDS} } }`,
    { input: { workspaceId, granteeWorkspaceId, kind, componentId, everyWorkspace } },
  );
  return data.shareWithWorkspace;
}

/** The connections other workspaces lend [workspaceId]: no header values and no secret names, and never a credential. */
export async function fetchSharedConnections(workspaceId: string): Promise<WorkspaceConnection[]> {
  const data = await graphql<{ sharedConnections: WorkspaceConnection[] }>(
    `query($workspaceId: ID!) { sharedConnections(workspaceId: $workspaceId) { ${WORKSPACE_CONNECTION_FIELDS} } }`,
    { workspaceId },
  );
  return data.sharedConnections;
}

export async function removeWorkspaceShare(id: string): Promise<void> {
  await graphql<{ removeWorkspaceShare: boolean }>('mutation($id: ID!) { removeWorkspaceShare(id: $id) }', { id });
}
