import { graphql } from './client';

/**
 * Says the caller is looking at workspace [workspaceId] now: the page's heartbeat, which is what makes a person
 * online for @online in a channel. Resolves once the server has noted it.
 */
export async function sayWorkspacePresent(workspaceId: string): Promise<void> {
  await graphql('mutation WorkspacePresent($workspaceId: ID!) { workspacePresent(workspaceId: $workspaceId) }', { workspaceId });
}
