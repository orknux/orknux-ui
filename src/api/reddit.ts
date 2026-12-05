import { graphql } from './client';

/** The workspace's Reddit app, which its Reddit feed sources read with: never the secret, only whether there is one. */
export interface WorkspaceReddit {
  clientId: string | null;
  /** Whether a secret of its own is kept; false for one reading a workspace variable secret. */
  secretSet: boolean;
  clientSecretVariableId: string | null;
  clientSecretVariableName: string | null;
  clientSecretVariableCatalog: string | null;
  /** A reference pointing at a variable that is gone. */
  clientSecretVariableMissing: boolean;
  /** Whether a Reddit source can be read with it now. */
  ready: boolean;
}

const FIELDS = 'clientId secretSet clientSecretVariableId clientSecretVariableName clientSecretVariableCatalog clientSecretVariableMissing ready';

export async function fetchWorkspaceReddit(workspaceId: string): Promise<WorkspaceReddit> {
  const data = await graphql<{ workspaceReddit: WorkspaceReddit }>(`query WorkspaceReddit($workspaceId: ID!) { workspaceReddit(workspaceId: $workspaceId) { ${FIELDS} } }`, {
    workspaceId,
  });
  return data.workspaceReddit;
}

/**
 * Saves the workspace's Reddit app. `clientSecret` left undefined leaves the
 * secret alone and an empty string clears it; `clientSecretVariableId` reads it
 * from a workspace secret instead. Never both.
 */
export async function saveWorkspaceReddit(
  workspaceId: string,
  changes: { clientId?: string; clientSecret?: string; clientSecretVariableId?: string },
): Promise<WorkspaceReddit> {
  const data = await graphql<{ setWorkspaceReddit: WorkspaceReddit }>(
    `mutation SetWorkspaceReddit($workspaceId: ID!, $clientId: String, $clientSecret: String, $clientSecretVariableId: ID) {
       setWorkspaceReddit(workspaceId: $workspaceId, clientId: $clientId, clientSecret: $clientSecret, clientSecretVariableId: $clientSecretVariableId) { ${FIELDS} } }`,
    { workspaceId, ...changes },
  );
  return data.setWorkspaceReddit;
}
