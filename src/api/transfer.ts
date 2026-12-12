import { graphql } from './client';
import { fetchMcpServers, fetchWorkspaceConnections } from './integrations';
import { answers, fetchModels } from './models';
import { t } from '../i18n';

/**
 * Moving components between installations as JSON.
 *
 * The envelope crosses the wire as a string rather than as a typed result, and
 * on purpose: it is a file format with a version inside it, and describing it a
 * second time here would be a second thing to keep in step with the server. What
 * is typed is the *plan* — what an import would do to this workspace — because
 * that is what a screen has to render.
 */

/** What can be exported and imported: the whole catalogue. */
export type ComponentKind =
  | 'OBJECT'
  | 'FUNCTION'
  | 'CONDITION'
  | 'TOOL'
  | 'SKILL'
  | 'ACTION'
  | 'TRIGGER'
  | 'AGENT'
  | 'WORKFLOW';

/**
 * What a file points at and can never carry.
 *
 * Each of these is a row kept beside a credential, so what travels is the name
 * and the type. Saying which of this workspace's rows a name means is the
 * binding step, and until it is said the import is refused rather than left to
 * invent a connection to nowhere.
 */
export type ExternalKind = 'MODEL' | 'CONNECTION' | 'MCP_SERVER';

/** How much of what a component reaches travels with it. */
export type ExportDepth = 'SHALLOW' | 'DEEP';

/** What the import will do about one thing the envelope mentions. */
export type ImportDisposition = 'CREATE' | 'RENAME' | 'REUSE' | 'MISSING' | 'EXCLUDE';

export interface ComponentExport {
  fileName: string;
  json: string;
}

export interface ImportEntry {
  /** The kind, for something the file carries. Null for an external and for a variable. */
  kind: ComponentKind | null;
  /** The kind, for something no file could carry. Set only where `kind` is not. */
  external: ExternalKind | null;
  /**
   * Whether the envelope holds this one, rather than pointing at it.
   *
   * The one fact that decides what a row may be offered. Only what the file
   * carries can be left out; every other row is a *reference* — a name that has
   * to be matched against this workspace or bound to one of its rows — and there
   * is nothing in the file to take away. True exactly where `disposition` is
   * CREATE, RENAME or EXCLUDE.
   */
  carried: boolean;
  /**
   * Whether this reference may be left out: a tool an agent points at, which
   * the agent can arrive without. The one kind of reference the dialog offers
   * to remove, beside everything the file carries. Issue #383.
   */
  droppable: boolean;
  /**
   * The name in the file, and the key a binding answers by.
   *
   * For a model, the provider's name and the model's. Opaque: it is compared
   * and sent back as it stands, never taken apart.
   */
  name: string;
  /** What it will be called here; differs from `name` when it was renamed or bound. */
  targetName: string;
  disposition: ImportDisposition;
  detail: string;
}

/**
 * One answer to something the file could not carry.
 *
 * `name` is the plan's, sent back exactly as it came; `targetId` says which of
 * this workspace's rows it means. A binding naming a row this workspace does not
 * hold is refused rather than ignored, so a form left open while the workspace
 * changed gets an error and not a quietly different import.
 */
export interface ComponentBinding {
  kind: ExternalKind;
  name: string;
  targetId: string;
}

export interface ImportPlan {
  formatVersion: number;
  producedBy: string | null;
  depth: ExportDepth;
  /** False while anything is MISSING; the Import button is refused. */
  importable: boolean;
  entries: ImportEntry[];
  problems: string[];
}

/**
 * Shared with the template queries, which answer the same plan.
 *
 * Using a template is this import with the file already chosen, so a second copy
 * of these fields would be a second place for a new one to be forgotten.
 */
/**
 * One component the import is to leave out.
 *
 * Named as the file names it — the name the plan gave back, not whatever it
 * would be renamed to here — and only ever a carried one, or a tool or MCP server
 * an agent points at. The server refuses a name it does not carry rather than
 * ignoring it, so this cannot quietly ask for something that does not happen.
 *
 * `kind` for a component or a tool, `external` for an MCP server, the same way a
 * plan entry tells the two apart. Issue #580.
 */
export interface ComponentExclusion {
  kind?: ComponentKind;
  external?: ExternalKind;
  name: string;
}

/** The name one carried component is to have here, chosen rather than left to the clash rule. Issue #383. */
export interface ComponentRename {
  kind: ComponentKind;
  name: string;
  targetName: string;
}

export const PLAN_FIELDS = `
  formatVersion producedBy depth importable problems
  entries { kind external carried droppable name targetName disposition detail }
`;

/** A component named by kind and name, as an export leaves one out. */
export interface ComponentRef {
  kind: ComponentKind;
  name: string;
}

/** One thing a deep export reaches, and whether the file still carries it. */
export interface ExportItem extends ComponentRef {
  /** The thing being exported, always carried. */
  root: boolean;
  included: boolean;
  /** Asked to be left out, as against going with something that was. */
  leftOut: boolean;
}

export async function exportComponent(
  workspaceId: string,
  kind: ComponentKind,
  id: string,
  depth: ExportDepth,
  leaveOut: ComponentRef[] = [],
): Promise<ComponentExport> {
  const data = await graphql<{ exportComponent: ComponentExport }>(
    `query ExportComponent($workspaceId: ID!, $kind: ComponentKind!, $id: ID!, $depth: ExportDepth!, $leaveOut: [ComponentRefInput!]) {
       exportComponent(workspaceId: $workspaceId, kind: $kind, id: $id, depth: $depth, leaveOut: $leaveOut) { fileName json }
     }`,
    { workspaceId, kind, id, depth, leaveOut },
  );
  return data.exportComponent;
}

/** What a deep export would carry once [leaveOut] is taken away. */
export async function componentExportContents(
  workspaceId: string,
  kind: ComponentKind,
  id: string,
  leaveOut: ComponentRef[] = [],
): Promise<ExportItem[]> {
  const data = await graphql<{ componentExportContents: ExportItem[] }>(
    `query ComponentExportContents($workspaceId: ID!, $kind: ComponentKind!, $id: ID!, $leaveOut: [ComponentRefInput!]) {
       componentExportContents(workspaceId: $workspaceId, kind: $kind, id: $id, leaveOut: $leaveOut) {
         kind name root included leftOut
       }
     }`,
    { workspaceId, kind, id, leaveOut },
  );
  return data.componentExportContents;
}

/** What importing these files together would do: one plan over all of them. */
export async function componentImportPlan(
  workspaceId: string,
  envelopes: string[],
  bindings: ComponentBinding[] = [],
  exclude: ComponentExclusion[] = [],
  rename: ComponentRename[] = [],
): Promise<ImportPlan> {
  const data = await graphql<{ componentImportPlan: ImportPlan }>(
    `query ComponentImportPlan(
       $workspaceId: ID!, $envelopes: [String!],
       $bindings: [ComponentBindingInput!], $exclude: [ComponentExclusionInput!], $rename: [ComponentRenameInput!]
     ) {
       componentImportPlan(
         workspaceId: $workspaceId, envelopes: $envelopes, bindings: $bindings, exclude: $exclude, rename: $rename
       ) {
         ${PLAN_FIELDS}
       }
     }`,
    { workspaceId, envelopes, bindings, exclude, rename },
  );
  return data.componentImportPlan;
}

/** Imports these files together: all of them, or nothing. */
export async function importComponents(
  workspaceId: string,
  envelopes: string[],
  bindings: ComponentBinding[] = [],
  exclude: ComponentExclusion[] = [],
  rename: ComponentRename[] = [],
): Promise<ImportPlan> {
  const data = await graphql<{ importComponents: ImportPlan }>(
    `mutation ImportComponents(
       $workspaceId: ID!, $envelopes: [String!],
       $bindings: [ComponentBindingInput!], $exclude: [ComponentExclusionInput!], $rename: [ComponentRenameInput!]
     ) {
       importComponents(
         workspaceId: $workspaceId, envelopes: $envelopes, bindings: $bindings, exclude: $exclude, rename: $rename
       ) {
         ${PLAN_FIELDS}
       }
     }`,
    { workspaceId, envelopes, bindings, exclude, rename },
  );
  return data.importComponents;
}

/** One of this workspace's rows, offered as an answer to a name in the file. */
export interface BindingChoice {
  id: string;
  /** Named as the plan names it, so the two lists read alike. */
  label: string;
  /** What it is here — the type, the address — for telling two of them apart. */
  note: string | null;
}

/**
 * What this workspace can point a name at.
 *
 * Asked of the catalogues that already answer these questions elsewhere rather
 * than through a query of its own: the picker offers the same models the agent
 * form offers and the same connections the integrations page lists, and a second
 * route to them would be a second thing to keep in step.
 *
 * A model is labelled with its provider, because that is what the file names and
 * what the plan echoes back — two providers offering a model of one name is
 * common enough that the bare name would be ambiguous on both sides.
 */
export async function bindingChoices(workspaceId: string, kind: ExternalKind): Promise<BindingChoice[]> {
  switch (kind) {
    case 'MODEL': {
      const models = await fetchModels(workspaceId);
      // An agent talks; a model that only hears or reads is not what it thinks with.
      return models.filter(answers).map((model) => ({
        id: model.id,
        label: `${model.providerName} / ${model.name}`,
        note: model.modelId,
      }));
    }
    case 'CONNECTION': {
      const connections = await fetchWorkspaceConnections(workspaceId);
      return connections.map((connection) => ({
        id: connection.id,
        label: connection.name,
        // The type as the plan writes it, so "(slack)" in the file has a match here.
        note: connection.type.toLowerCase().replace(/_/g, ' '),
      }));
    }
    case 'MCP_SERVER': {
      const servers = await fetchMcpServers(workspaceId);
      return servers.map((server) => ({ id: server.id, label: server.name, note: server.address }));
    }
  }
}

/** What the file is called on the way in, once the browser has taken it. */
export function saveJson(fileName: string, json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoked on the next turn: revoking it in this one races the download in
  // some browsers, which then save nothing and report nothing.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export const KIND_LABEL: Record<ComponentKind, string> = {
  OBJECT: 'Object',
  FUNCTION: 'Function',
  CONDITION: 'Condition',
  TOOL: 'Tool',
  SKILL: 'Skill',
  ACTION: 'Action',
  TRIGGER: 'Trigger',
  AGENT: 'Agent',
  WORKFLOW: 'Workflow',
};

export const EXTERNAL_LABEL: Record<ExternalKind, string> = {
  MODEL: 'Model',
  CONNECTION: 'Connection',
  MCP_SERVER: t('MCP server'),
};

export const DISPOSITION_LABEL: Record<ImportDisposition, string> = {
  CREATE: 'New',
  RENAME: 'Renamed',
  REUSE: t('Already here'),
  MISSING: t('Not here'),
  EXCLUDE: t('Left out'),
};

/**
 * A copy of one component in its own workspace, under the next free name -
 * "Triage (2)", or `forecast_2` for a name code calls. It points at the same
 * function, model, tools and objects as the original.
 */
export async function duplicateComponent(
  workspaceId: string,
  kind: ComponentKind,
  id: string,
): Promise<{ kind: ComponentKind; name: string }> {
  const data = await graphql<{ duplicateComponent: { kind: ComponentKind; name: string } }>(
    `mutation DuplicateComponent($workspaceId: ID!, $kind: ComponentKind!, $id: ID!) {
       duplicateComponent(workspaceId: $workspaceId, kind: $kind, id: $id) { kind name }
     }`,
    { workspaceId, kind, id },
  );
  return data.duplicateComponent;
}

/** A copy of a model beside it, on the same provider, under "(copy)". */
export async function duplicateModel(id: string): Promise<{ id: string; name: string }> {
  const data = await graphql<{ duplicateModel: { id: string; name: string } }>(
    `mutation DuplicateModel($id: ID!) { duplicateModel(id: $id) { id name } }`,
    { id },
  );
  return data.duplicateModel;
}

/** A copy of a memory in the same catalog, under "(copy)". */
/** A copy of a provider beside it, under "(copy)", without its models or its key. */
export async function duplicateModelProvider(id: string): Promise<{ id: string; name: string }> {
  const data = await graphql<{ duplicateModelProvider: { id: string; name: string } }>(
    `mutation DuplicateModelProvider($id: ID!) { duplicateModelProvider(id: $id) { id name } }`,
    { id },
  );
  return data.duplicateModelProvider;
}

/** A copy of a connection beside it, under "(copy)", with every field and its credentials. */
export async function duplicateWorkspaceConnection(id: string): Promise<{ id: string; name: string }> {
  const data = await graphql<{ duplicateWorkspaceConnection: { id: string; name: string } }>(
    `mutation DuplicateWorkspaceConnection($id: ID!) { duplicateWorkspaceConnection(id: $id) { id name } }`,
    { id },
  );
  return data.duplicateWorkspaceConnection;
}

/** A copy of an MCP server beside it, under "(copy)", with its address, headers and credential. */
export async function duplicateMcpServer(id: string): Promise<{ id: string; name: string }> {
  const data = await graphql<{ duplicateMcpServer: { id: string; name: string } }>(
    `mutation DuplicateMcpServer($id: ID!) { duplicateMcpServer(id: $id) { id name } }`,
    { id },
  );
  return data.duplicateMcpServer;
}

export async function duplicateMemory(id: string): Promise<{ id: string; title: string }> {
  const data = await graphql<{ duplicateMemory: { id: string; title: string } }>(
    `mutation DuplicateMemory($id: ID!) { duplicateMemory(id: $id) { id title } }`,
    { id },
  );
  return data.duplicateMemory;
}
