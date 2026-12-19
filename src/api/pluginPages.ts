import { graphql } from './client';

/** Where a plugin's page is listed: a top section, or Admin. */
export type PluginPagePerspective = 'AI' | 'CHAT' | 'DESIGN' | 'EXPLORE' | 'FLOW' | 'WORKSPACE' | 'ADMIN';

/** A page a plugin adds to the interface. What it shows is the plugin's, in a sandboxed frame. */
export interface PluginPage {
  plugin: string;
  pluginName: string;
  name: string;
  title: string;
  description: string | null;
  perspective: PluginPagePerspective;
}

export async function fetchPluginPages(): Promise<PluginPage[]> {
  const data = await graphql<{ pluginPages: PluginPage[] }>(
    'query PluginPages { pluginPages { plugin pluginName name title description perspective } }',
  );
  return data.pluginPages;
}

/** `orknux.call(action, data)` from inside a page, answered by the plugin's `handle`; JSON text both ways. */
export async function callPluginPage(
  plugin: string,
  page: string,
  workspaceId: number | null,
  action: string,
  data: unknown,
): Promise<unknown> {
  const answer = await graphql<{ callPluginPage: string }>(
    'mutation CallPluginPage($plugin: String!, $page: String!, $workspaceId: ID, $action: String!, $data: String) { callPluginPage(plugin: $plugin, page: $page, workspaceId: $workspaceId, action: $action, data: $data) }',
    { plugin, page, workspaceId, action, data: JSON.stringify(data ?? null) },
  );
  return JSON.parse(answer.callPluginPage) as unknown;
}

/** Where the page's document is served: a sandbox of its own, framed by this server only. */
export function pluginPageFrameAddress(plugin: string, page: string, workspaceId: number | null): string {
  const base = `/api/plugin-pages/${encodeURIComponent(plugin)}/${encodeURIComponent(page)}/frame`;
  return workspaceId === null ? base : `${base}?workspaceId=${workspaceId}`;
}
