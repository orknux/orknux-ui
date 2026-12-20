import { graphql } from './client';
import { fetchDiagramNodeIndex, fetchDiagrams } from './diagrams';
import { providerTypeLabel } from './models';
import type { ProviderType } from './models';

/**
 * The things in a workspace that have names, for finding them by one.
 *
 * The palette offers pages, which are fixed and few. This is the other half: the
 * workspace's own contents, which are neither. There is no search endpoint to
 * ask — only `variables` and `memories` take a `search` argument, and the rest
 * are plain paged lists — so the names are fetched once and matched here. That
 * also keeps the palette's promise that typing never waits for a request.
 */

export type EntityKind =
  | 'Workflow'
  | 'Trigger'
  | 'Action'
  | 'Condition'
  | 'Function'
  | 'Agent'
  | 'Object'
  | 'Variable'
  | 'Memory'
  | 'Model'
  | 'Provider'
  | 'Skill'
  | 'Tool'
  | 'Issue'
  | 'Board'
  | 'Project'
  | 'Document'
  | 'Diagram'
  | 'Diagram node'
  | 'Channel'
  | 'Direct message';

export interface NamedEntity {
  kind: EntityKind;
  /**
   * What the entity's own page is addressed by. For a workflow this is the
   * definition rather than the assignment — the editor is opened by workflowId,
   * and `WorkspaceWorkflow.id` identifies which workspace it is assigned to.
   */
  id: string;
  name: string;
  /** Which catalog it belongs to, where it belongs to one. Shown to tell two alike apart. */
  catalog?: string;
  /**
   * Another name the same thing answers to, matched but not shown.
   *
   * A model is the case that needs it: it has what a person calls it and what
   * the provider's API is given, and those are often nothing like each other —
   * `DeepSeek V4 Pro` against `DeepSeek-V4-Pro`. Somebody who knows only the
   * second should still find it.
   */
  also?: string;
  /**
   * What a model provider is spoken to as, so its row can say so and carry the
   * vendor's mark - the type is what tells "Anthropic" the provider from the
   * two models reached through it.
   */
  providerType?: ProviderType;
}

/*
 * How many of each are asked for. A palette is for the workspace somebody is
 * working in, not for auditing a database, and a name that is not in the first
 * couple of hundred is a name nobody is going to guess at anyway. The number is
 * here rather than inline so it is one decision instead of ten.
 */
const PER_TYPE = 200;

interface Named {
  id: string;
  name: string;
}

interface Page<T> {
  content: T[];
}

interface Catalog {
  id: string;
  name: string;
}

/**
 * One request per kind, and whatever comes back is what the palette offers.
 *
 * Asking for all of them in a single query is the obvious shape, and it is the
 * wrong one: a GraphQL field that fails nulls the whole response, so one
 * unreadable kind takes the other eight down with it. That is not hypothetical —
 * actions, agents, triggers and variables all carry encrypted values, and an
 * installation whose `orknux.security.secret-key` is unset cannot read a single
 * row of any of them. Finding a workflow by name should not depend on a
 * credential being decryptable.
 *
 * So each kind is asked for on its own, in parallel, and a kind that fails is
 * simply one the palette cannot offer this time.
 */
const QUERIES: { kind: EntityKind; query: string; read: (data: any) => NamedEntity[] }[] = [
  {
    kind: 'Workflow',
    query: `query PaletteWorkflows($workspaceId: ID!, $size: Int!) {
      workspaceWorkflows(workspaceId: $workspaceId, size: $size) { content { workflowId name } }
    }`,
    // The editor is addressed by the definition; `id` here is the assignment.
    read: (data) =>
      data.workspaceWorkflows.content.map((one: { workflowId: string; name: string }) => ({
        kind: 'Workflow' as const,
        id: one.workflowId,
        name: one.name,
      })),
  },
  named('Trigger', 'workspaceTriggers'),
  named('Action', 'workspaceActions'),
  named('Condition', 'workspaceConditions'),
  named('Function', 'workspaceFunctions'),
  named('Agent', 'workspaceAgents'),
  named('Object', 'workspaceObjects'),
  {
    /*
     * Issues, by their title and by their number.
     *
     * Addressed by the number people say rather than by the row id, like every
     * other route into the tracker - and the number is offered as a second name
     * so that typing `12` finds #12, which is how somebody refers to one out
     * loud.
     *
     * Open ones first and only a page of them: a palette is for finding what is
     * being worked on, and a tracker's closed issues outnumber its open ones
     * without ever being what somebody is reaching for.
     */
    kind: 'Issue',
    query: `query PaletteIssues($workspaceId: ID!, $size: Int!) {
      workspaceIssues(workspaceId: $workspaceId, size: $size, status: "OPEN") {
        content { number title }
      }
    }`,
    read: (data) =>
      data.workspaceIssues.content.map((one: { number: number; title: string }) => ({
        kind: 'Issue' as const,
        id: String(one.number),
        name: one.title,
        also: `#${one.number}`,
      })),
  },
  {
    /*
     * Issue boards, by name. Plain list like models and documents, so it takes
     * no `size` argument.
     */
    kind: 'Board',
    query: `query PaletteBoards($workspaceId: ID!) {
      issueBoards(workspaceId: $workspaceId) { id name }
    }`,
    read: (data) =>
      data.issueBoards.map((one: Named) => ({
        kind: 'Board' as const,
        id: one.id,
        name: one.name,
      })),
  },
  {
    /*
     * Projects, by name, and by key as the second name: typing `ORK` finds
     * Orknux server. Archived ones are left out - nothing new is filed in them.
     */
    kind: 'Project',
    query: `query PaletteProjects($workspaceId: ID!) {
      issueProjects(workspaceId: $workspaceId, includeArchived: false) { id key name }
    }`,
    read: (data) =>
      data.issueProjects.map((one: { id: string; key: string; name: string }) => ({
        kind: 'Project' as const,
        id: one.id,
        name: one.name,
        also: one.key,
      })),
  },
  {
    /*
     * Documents, by name, with the catalog each is filed in. Their words are
     * the other half of finding one, and are the server's to search: the
     * palette asks `searchDocuments` as somebody types, see CommandPalette.
     */
    kind: 'Document',
    query: `query PaletteDocuments($workspaceId: ID!) {
      documents(workspaceId: $workspaceId) { id name catalogName }
    }`,
    read: (data) =>
      data.documents.map((one: Named & { catalogName: string }) => ({
        kind: 'Document' as const,
        id: one.id,
        name: one.name,
        catalog: one.catalogName,
      })),
  },
  named('Skill', 'workspaceSkills'),
  named('Tool', 'workspaceTools'),
  {
    /*
     * The odd one out among the catalogues: `models` answers a plain list
     * rather than a page, so it takes no `size` and cannot use the helper.
     */
    kind: 'Model',
    query: `query PaletteModels($workspaceId: ID!) {
      models(workspaceId: $workspaceId) { id name modelId providerName }
    }`,
    read: (data) =>
      data.models.map((one: Named & { modelId: string; providerName: string }) => ({
        kind: 'Model' as const,
        id: one.id,
        name: one.name,
        // Which provider it is reached through, so two models named alike are
        // told apart by the thing that actually differs.
        catalog: one.providerName,
        // Findable by what the API is given as well as by what it is called.
        also: one.modelId,
      })),
  },
  {
    /*
     * The providers the models are reached through, by name and by what kind
     * of server each is: somebody typing "anthropic" or "llama" means the
     * provider as often as a model on it, and a provider called "Work" is
     * still found by its vendor. The raw type is matched too, so `llama_cpp`
     * finds what is shown as llama.cpp.
     */
    kind: 'Provider',
    query: `query PaletteProviders($workspaceId: ID!) {
      modelProviders(workspaceId: $workspaceId) { id name type }
    }`,
    read: (data) =>
      data.modelProviders.map((one: Named & { type: ProviderType }) => ({
        kind: 'Provider' as const,
        id: one.id,
        name: one.name,
        providerType: one.type,
        also: `${providerTypeLabel(one.type)} ${one.type.toLowerCase()} ${one.type.toLowerCase().replace(/_/g, ' ')}`,
      })),
  },
  {
    /*
     * The group chats the person is in: channels by their title, and a direct conversation by who it is
     * with. Not a workspace page of their own - they open in Chat.
     */
    kind: 'Channel',
    query: `query PaletteChannels($workspaceId: ID!) {
      groupChats(workspaceId: $workspaceId) { id title direct }
    }`,
    read: (data) =>
      data.groupChats.map((one: { id: string; title: string; direct: boolean }) => ({
        kind: one.direct ? ('Direct message' as const) : ('Channel' as const),
        id: one.id,
        name: one.title,
        also: one.direct ? 'direct message dm chat' : 'channel group chat',
      })),
  },
  {
    kind: 'Variable',
    query: `query PaletteVariables($workspaceId: ID!, $size: Int!) {
      workspaceVariables(workspaceId: $workspaceId, size: $size) { content { id name catalogName } }
    }`,
    read: (data) =>
      data.workspaceVariables.content.map((one: Named & { catalogName: string }) => ({
        kind: 'Variable' as const,
        id: one.id,
        name: one.name,
        catalog: one.catalogName,
      })),
  },
];

/** The kinds that are a plain paged list of `id` and `name` under a workspace. */
function named(kind: EntityKind, field: string) {
  return {
    kind,
    query: `query Palette${kind}s($workspaceId: ID!, $size: Int!) {
      ${field}(workspaceId: $workspaceId, size: $size) { content { id name } }
    }`,
    read: (data: Record<string, Page<Named>>): NamedEntity[] =>
      data[field].content.map((one) => ({ kind, id: one.id, name: one.name })),
  };
}

/** Every named thing in one workspace that could be read. */
export async function fetchWorkspaceEntities(workspaceId: string): Promise<NamedEntity[]> {
  const asked = QUERIES.map(async (one) => {
    const data = await graphql<Record<string, unknown>>(one.query, { workspaceId, size: PER_TYPE });
    return one.read(data);
  });

  const settled = await Promise.allSettled([...asked, memories(workspaceId), diagramEntities(workspaceId)]);
  return settled.flatMap((one) => (one.status === 'fulfilled' ? one.value : []));
}

/**
 * Every catalog's memories, asked for together. A memory is titled, not named.
 *
 * The odd one out: memories are listed by catalog rather than by workspace, so
 * which catalogs exist has to come back before they can be asked for at all.
 * That is one extra round trip, aliased into a single query rather than one
 * request per catalog.
 */
async function memories(workspaceId: string): Promise<NamedEntity[]> {
  const found = await graphql<{ memoryCatalogs: Catalog[] }>(
    `query PaletteMemoryCatalogs($workspaceId: ID!) { memoryCatalogs(workspaceId: $workspaceId) { id name } }`,
    { workspaceId },
  );
  const catalogs = found.memoryCatalogs;
  if (catalogs.length === 0) return [];

  const fields = catalogs
    .map((_, index) => `c${index}: memories(catalogId: $c${index}, size: $size) { content { id title } }`)
    .join('\n');
  const parameters = catalogs.map((_, index) => `$c${index}: ID!`).join(', ');

  const variables: Record<string, unknown> = { size: PER_TYPE };
  catalogs.forEach((catalog, index) => {
    variables[`c${index}`] = catalog.id;
  });

  const data = await graphql<Record<string, Page<{ id: string; title: string }>>>(
    `query PaletteMemories($size: Int!, ${parameters}) {\n${fields}\n}`,
    variables,
  );

  return catalogs.flatMap((catalog, index) =>
    (data[`c${index}`]?.content ?? []).map((one) => ({
      kind: 'Memory' as const,
      id: one.id,
      name: one.title,
      catalog: catalog.name,
    })),
  );
}

/**
 * The diagrams by name, and every labelled node on them by its label, so
 * typing what a box is called finds the box. A node's id is the diagram's
 * with the node after it, which is how the editor's address names one.
 * Its own provider, added beside the others rather than folded into them.
 */
async function diagramEntities(workspaceId: string): Promise<NamedEntity[]> {
  const [diagrams, nodes] = await Promise.all([fetchDiagrams(workspaceId), fetchDiagramNodeIndex(workspaceId)]);
  return [
    ...diagrams.map((one) => ({ kind: 'Diagram' as const, id: one.id, name: one.name, catalog: one.catalogName })),
    ...nodes.slice(0, PER_TYPE * 5).map((one) => ({
      kind: 'Diagram node' as const,
      id: `${one.diagramId}?node=${encodeURIComponent(one.nodeId)}`,
      name: one.label,
      catalog: one.diagramName,
    })),
  ];
}
