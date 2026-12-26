import type { ProviderType } from './models';
import { graphql } from './client';
import type { PageOf } from './client';
import { t } from '../i18n';

export type AgentType = 'LLM';

/** How much an agent says while it works, beside its tool calls. */
export type Chattiness = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH';

/** How far an agent goes on its own before it hands back to the person; DEFAULT says nothing to the model. */
export type Initiative = 'DEFAULT' | 'PASSIVE' | 'ACTIVE';

/** When an agent has to ask an advisor, whatever it thinks; the server refuses that step until it has. */
export type AdvisorMoment = 'WHEN_IT_DECIDES' | 'BEFORE_FINISHING' | 'BEFORE_PULL_REQUEST';

/** One agent another may ask for advice, and on what terms. Issue #87. */
export interface AgentAdvisor {
  agentId: string;
  whenToAsk: string | null;
  seesConversation: boolean;
  mustAsk: AdvisorMoment;
}

export interface Agent {
  id: string;
  workspaceId: string;
  name: string;
  type: AgentType;
  description: string | null;
  systemPrompt: string | null;
  enabled: boolean;
  /** The model this agent thinks with; null when none has been chosen. */
  modelId: string | null;
  /** What that model is called, or null when it has been removed. */
  modelName: string | null;
  /** The kind of provider that model is on, drawn as the agent's face; absent from a server before it. */
  providerType?: ProviderType | null;
  mcpServers: string[];
  /**
   * Whether it may ask orknux about orknux.
   *
   * The built-in server, deliberately not among `mcpServers`: those are
   * addresses somebody registered, and this one is the application the agent is
   * already inside.
   */
  orknuxAccess: boolean;
  /** Whether it may ask the person for tools it was not granted; on by default. */
  mayAskForTools: boolean;
  /** Memory catalogs this agent may read, by name. */
  memoryCatalogs: string[];
  /** Variable catalogs whose secrets it may hand a box command, by name; never read, masked where shown. */
  secretCatalogs?: string[];
  /** Variable catalogs whose plain values it may read, by name. */
  variableCatalogs?: string[];
  /** What each {{var:name}} in its boxes' recipes reads for it. */
  recipeVariables?: AgentRecipeVariable[];
  /** Which skill catalogs it may draw on. */
  skillCatalogs: string[];
  /**
   * The skills inside those catalogs this agent may not see, by id, and the
   * ones whose page is in front of the model every turn. What is stored is the
   * exception either way: a skill in neither list is offered. Issue #480.
   */
  hiddenSkills: string[];
  requiredSkills: string[];
  /**
   * The skills written out in full in its system turn: the Embedded state. In
   * force like Always, with nothing to load; a skill is in at most one of the two.
   */
  embeddedSkills: string[];
  /**
   * Which tools it may call, by name: the workspace's, the plugins', and the
   * server's own built-ins.
   *
   * The built-ins are names here too since issue #444 - `finish_answer`,
   * `picture_link`, `save_artifact`, the note, the clock, the scratchpad -
   * where three of them were flags on the agent and the rest were handed out
   * without asking. `fetchBuiltInTools` says which names, so the form draws a
   * row for each; the server offers and withholds by the same list.
   */
  tools: string[];
  /** Which of the workspace's connections it may name when a tool takes one. */
  connectionIds: string[];
  /**
   * Which other agents this one may put a question to.
   *
   * A specialist asked one question answers in a conversation of its own, so
   * what comes back is the answer rather than the rounds of looking things up
   * that produced it. One reached this way is granted no agents of its own,
   * however many its row names.
   */
  agentIds: string[];
  /** The agents it may ask for advice while it works, with ask_advisor. */
  advisors: AgentAdvisor[];
  maxAdvisorQuestions: number;
  /**
   * How many tools this agent carries at once; null is the provider's ceiling.
   *
   * Issue #372. Tool search starts where this is reached - the provider's own
   * limit is where a request fails, and this is where somebody decided the agent
   * was choosing from a list it could not hold in mind.
   */
  maxTools: number | null;
  /** Which granted tools always travel rather than being found. */
  requiredTools: string[];
  /** Which tools it holds only to hand on to agents it creates - the Delegate visibility. Never in `tools`. */
  delegatedTools: string[];
  /**
   * The tools Blocked for it: never granted, left out of what `tools_ungranted`
   * shows it, and refused as not there when it asks for one by name - in a
   * chat or a task. Kept out of `tools`; a person unblocks one to grant it.
   */
  blockedTools: string[];
  /** Which of the workspace's models it may create temporary agents with; empty is none. */
  creatableModelIds: string[];
  /** Which icon a node drawn from this starts with; null draws the kind's own. */
  icon: string | null;
  /**
   * How much of its model's context window one of its sessions may take back,
   * as a percentage of that window. Null follows the workspace's
   * `defaultMemoryShare`, and where that is null too, the built-in allowance -
   * so null does not mean this agent has no share, only that it set none.
   * `memoryBudget.share` is the one that applies and `memoryBudget.inherited`
   * says which of the two it came from.
   *
   * One number rather than five: how many turns come back, how much of them,
   * how much of what its tools returned and how much of any one result are all
   * worked out from it, server-side. Nothing here does that arithmetic — ask
   * [fetchMemoryBudget] what a share works out to.
   */
  memoryShare: number | null;
  /** Its own ceiling on tool rounds; null follows the installation's. */
  maxRounds: number | null;
  /** How many of the agents it asked may be working at once; null follows the installation. */
  maxSubagentsAtOnce: number | null;
  /** How hard its model thinks; null is the provider's default. */
  reasoningEffort: string | null;
  /** How much it says while it works; a workflow node may override it. */
  chattiness: Chattiness;
  /** Absent from a server older than this setting, which behaves as DEFAULT. */
  initiative?: Initiative;
  /**
   * Which boxes it may open a session on, by label. Empty is none, which is
   * where every agent starts; a box added later under a label held here is
   * one it can use without this agent being edited.
   */
  boxLabels: string[];
}

/**
 * What a session may put back in front of a model, worked out.
 *
 * Every count is in **tokens** and every one is approximate: the server
 * measures characters, which is the unit every model agrees on, and reports
 * them here at four characters to the token. Do not relabel them and do not
 * recompute them — this whole object is one calculation that the mutation
 * saving a share performs as well, and a second copy of it here is a second
 * answer to "may this be saved".
 */
export interface SessionMemoryBudget {
  /** The share asked for; null when nothing is set and the default applies. */
  share: number | null;
  /**
   * True when `share` is the workspace's default rather than the agent's own.
   *
   * The one thing a form cannot work out for itself. An agent that sets nothing
   * no longer lands on the built-in allowance — it lands on its workspace's
   * default where there is one — so a screen showing the figures for a share
   * the agent never set has to say which of the two it is looking at.
   *
   * Always false for the preview asked with `workspaceDefault`, which is
   * setting that default rather than inheriting it.
   */
  inherited: boolean;
  /** The model's context window in tokens, or null where it has none recorded. */
  contextWindow: number | null;
  /** True when the share and the window produced the figures; false when the default did. */
  derived: boolean;
  /** What a session may add to one prompt altogether. */
  totalTokens: number;
  /** Of that, what turns somebody said may take. */
  conversationTokens: number;
  /** And what tool results may take — a separate allowance, not a slice of the one above. */
  toolResultTokens: number;
  /** The most any one tool result may take; a longer one is cut. */
  longestResultTokens: number;
  /** How many said turns come back at most. */
  turns: number;
  /** How many tool lookups are considered: a ceiling on a query, not an allowance. */
  toolResults: number;
  /**
   * Why this share cannot be saved, or null when it can.
   *
   * The sentence `updateAgent` would raise, in the server's own words, naming
   * the model and its numbers. Print it as it arrives: rewording it here would
   * be a second account of a rule this does not own.
   */
  refusal: string | null;
}

const AGENT_FIELDS =
  'id workspaceId name type description systemPrompt enabled modelId modelName providerType mcpServers orknuxAccess mayAskForTools memoryCatalogs secretCatalogs variableCatalogs recipeVariables { parameter catalog variable kind variableId literal boxRef } skillCatalogs hiddenSkills requiredSkills embeddedSkills tools connectionIds agentIds advisors { agentId whenToAsk seesConversation mustAsk } maxAdvisorQuestions boxLabels maxTools requiredTools delegatedTools blockedTools creatableModelIds icon memoryShare maxRounds maxSubagentsAtOnce reasoningEffort chattiness initiative';

/**
 * What switches one of the server's own tools on an agent. Issue #444.
 *
 * `GRANT` is a row on the Tools list with the same Hide, Offer, Always control
 * as any other tool. The rest come with a wider grant - the skill catalogs, the
 * memory catalogs, orknux access and the box labels - and are drawn as rows so the
 * list is complete, but switched where that grant is switched.
 */
export type BuiltInToolGovernance =
  | 'GRANT'
  | 'GRANT_REACHING'
  | 'GRANT_OPTIONAL'
  | 'SKILL_CATALOGS'
  | 'MEMORY_CATALOGS'
  | 'ORKNUX_ACCESS'
  | 'HTTP_TOOLS'
  | 'BOX_ACCESS'
  | 'VARIABLE_CATALOGS'
  | 'EVERY_AGENT'
  | 'MAY_ASK_FOR_TOOLS'
  /** Any model the agent may create agents with: agent_create and agent_dismiss. */
  | 'CREATABLE_MODELS'
  /** Any advisor it may ask: ask_advisor. */
  | 'ADVISORS'
  /** Any email inbox (IMAP) connection granted: the mail_* tools that read it. */
  | 'MAIL_CONNECTIONS'
  | 'SMS_CONNECTIONS'
  /** The agent's workspace is an admin workspace with this tool switched on, in Admin > Workspaces. */
  | 'ADMIN_WORKSPACE';

/** One of the tools the server brings itself, and what switches it. */
export interface BuiltInTool {
  /** The name the model calls it by, which is also the name `Agent.tools` stores. */
  name: string;
  governance: BuiltInToolGovernance;
  /** The first sentence of what the model is told about it, for the hover card; null where none was found. */
  summary: string | null;
  /**
   * Why no agent is offered it now, whatever it was granted - the HTTP tools
   * switched off in Admin Settings. Null where nothing withholds it. Issue #602.
   */
  unavailable: string | null;
  /** Whether an agent starts with it hidden, for its owner to turn on - deleting a diagram is the one. */
  startsHidden: boolean;
  /** Whether an agent, or a grant given afresh, starts with it at Offer rather than Always. */
  startsOffered: boolean;
  /**
   * Whether it is held at Always while the workspace keeps its built-ins fixed,
   * whatever is sent: finish_answer and the skill tools. The row is drawn fixed.
   */
  fixedAlways: boolean;
}

/**
 * Every tool the server brings itself. The same list for every workspace, and
 * the same list the server offers and withholds by - which is the point: a
 * row here that the server did not know, or a tool it hands out that is not a
 * row, is the fault #444 was filed about.
 */
export async function fetchBuiltInTools(workspaceId?: string): Promise<BuiltInTool[]> {
  // Given the workspace, an admin workspace's admin tools come back too, since every agent there is offered them.
  const data = await graphql<{ builtInTools: BuiltInTool[] }>(
    `query BuiltInTools($workspaceId: ID) { builtInTools(workspaceId: $workspaceId) { name governance summary unavailable startsHidden startsOffered fixedAlways } }`,
    { workspaceId: workspaceId ?? null },
  );
  return data.builtInTools;
}

const WORKSPACE_AGENTS_QUERY = `
  query WorkspaceAgents(
    $workspaceId: ID!, $page: Int!, $size: Int!, $search: String, $order: String, $ascending: Boolean
  ) {
    workspaceAgents(
      workspaceId: $workspaceId, page: $page, size: $size, search: $search,
      order: $order, ascending: $ascending
    ) {
      content { ${AGENT_FIELDS} }
      page
      size
      totalElements
      totalPages
    }
  }
`;

const AGENT_QUERY = `
  query Agent($id: ID!) {
    agent(id: $id) { ${AGENT_FIELDS} }
  }
`;

const CREATE_AGENT_MUTATION = `
  mutation CreateAgent($input: CreateAgentInput!) {
    createAgent(input: $input) { ${AGENT_FIELDS} }
  }
`;

const CREATE_AGENT_FOR_MODEL_MUTATION = `
  mutation CreateAgentForModel($modelId: ID!) {
    createAgentForModel(modelId: $modelId) { ${AGENT_FIELDS} }
  }
`;

const UPDATE_AGENT_MUTATION = `
  mutation UpdateAgent($id: ID!, $input: UpdateAgentInput!) {
    updateAgent(id: $id, input: $input) { ${AGENT_FIELDS} }
  }
`;

const SET_ENABLED_MUTATION = `
  mutation SetAgentEnabled($id: ID!, $enabled: Boolean!) {
    setAgentEnabled(id: $id, enabled: $enabled) { ${AGENT_FIELDS} }
  }
`;

const DELETE_AGENT_MUTATION = `
  mutation DeleteAgent($id: ID!) {
    deleteAgent(id: $id)
  }
`;

const MEMORY_BUDGET_FIELDS =
  'share inherited contextWindow derived totalTokens conversationTokens toolResultTokens ' +
  'longestResultTokens turns toolResults refusal';

const MEMORY_BUDGET_QUERY = `
  query MemoryBudget($workspaceId: ID!, $modelId: ID, $share: Int, $workspaceDefault: Boolean) {
    memoryBudget(
      workspaceId: $workspaceId
      modelId: $modelId
      share: $share
      workspaceDefault: $workspaceDefault
    ) { ${MEMORY_BUDGET_FIELDS} }
  }
`;

/** `page` is 0-based, matching the server. */
/**
 * @param search narrows the list to what a word appears in; blank is all of it.
 *
 * Asked of the server rather than sieved here, because the list is paged:
 * narrowing what arrived on page one would hide matches on page four.
 */
/** What the list can be put in the order of; see `AGENT_ORDERS` on the server. */
export type AgentOrder = 'NAME' | 'DESCRIPTION' | 'STATUS';

export async function fetchWorkspaceAgents(
  workspaceId: string,
  page: number,
  size: number,
  search = '',
  order: AgentOrder = 'NAME',
  ascending = true,
): Promise<PageOf<Agent>> {
  const data = await graphql<{ workspaceAgents: PageOf<Agent> }>(WORKSPACE_AGENTS_QUERY, {
    workspaceId,
    page,
    size,
    search: search.trim() === '' ? null : search.trim(),
    order,
    ascending,
  });
  return data.workspaceAgents;
}

export async function fetchAgent(id: string): Promise<Agent | null> {
  const data = await graphql<{ agent: Agent | null }>(AGENT_QUERY, { id });
  return data.agent;
}

export async function createAgent(input: {
  workspaceId: string;
  name: string;
  type: AgentType;
  description?: string;
}): Promise<Agent> {
  const data = await graphql<{ createAgent: Agent }>(CREATE_AGENT_MUTATION, { input });
  return data.createAgent;
}

/**
 * Makes an agent out of a model, in one press, from the Models screen.
 *
 * Named after the model, and where that name is taken, the same with a number
 * after it. Granted nothing at all - granting is what the agent's settings page
 * is for, and this is the bare agent you then dress. It is not a bare *model*:
 * it has a name, a page, a prompt it can be given, memory, and somewhere for
 * every grant to go.
 */
export async function createAgentForModel(modelId: string): Promise<Agent> {
  const data = await graphql<{ createAgentForModel: Agent }>(
    CREATE_AGENT_FOR_MODEL_MUTATION,
    { modelId },
  );
  return data.createAgentForModel;
}

export async function updateAgent(
  id: string,
  input: {
    name: string;
    description?: string;
    systemPrompt?: string;
    /** Null clears the model. */
    modelId?: string | null;
    mcpServers?: string[];
    /** Whether it may ask orknux about orknux; left out, the grant is unchanged. */
    orknuxAccess?: boolean;
    /** Whether it may ask the person for tools it was not granted; left out, unchanged. */
    mayAskForTools?: boolean;
    memoryCatalogs?: string[];
    /** Variable catalogs whose secrets it may use; left out, the grant is unchanged. */
    secretCatalogs?: string[];
    /** Variable catalogs whose plain values it may read; left out, the grant is unchanged. */
    variableCatalogs?: string[];
    /** What each recipe {{var:name}} reads, the whole list; left out, unchanged. */
    recipeVariables?: { parameter: string; catalog: string; variable: string; literal?: string | null; boxRef?: string | null }[];
    /** Which skill catalogs it may draw on; left out, the grant is unchanged. */
    skillCatalogs?: string[];
    hiddenSkills?: string[];
    requiredSkills?: string[];
    /** Written out in its system turn; a skill named here leaves requiredSkills on the server. */
    embeddedSkills?: string[];
    /** Which tools it may call; left out, the grant is unchanged. */
    tools?: string[];
    /** Which of the workspace's connections it may name; left out, the grant is unchanged. */
    connectionIds?: string[];
    agentIds?: string[];
    /** The whole list; left out, unchanged. */
    advisors?: AgentAdvisor[];
    maxAdvisorQuestions?: number;
    /** Which box labels it may open a session under; left out, the grant is unchanged. */
    boxLabels?: string[];
    maxTools?: number | null;
    /** True clears maxTools: every granted tool, up to the provider's cap. A server before it ignores it. */
    carryAllTools?: boolean;
    requiredTools?: string[];
    /** Which tools it holds only to hand on; left out, unchanged. A name here is taken out of `tools`. */
    delegatedTools?: string[];
    /** Which tools are Blocked; left out, unchanged, empty is none. A name here is taken out of `tools`. */
    blockedTools?: string[];
    /** Which models it may create agents with; left out, unchanged, empty is none. */
    creatableModelIds?: string[];
    /** Which icon a node drawn from this agent starts with; null clears it. */
    icon?: string | null;
    /**
     * How much of the model's window a session may take back, 1 to 50, or null
     * to follow whatever the workspace says.
     *
     * Sent whenever the form saves rather than left out to mean "leave it
     * alone", which is the rule the icon above follows and what lets a screen
     * put it back to the default. A share the chosen model cannot give is
     * refused here, in the same words `memoryBudget` previews.
     */
    memoryShare?: number | null;
    maxRounds?: number | null;
    maxSubagentsAtOnce?: number | null;
    reasoningEffort?: string | null;
    chattiness?: Chattiness;
    initiative?: Initiative;
  },
): Promise<Agent> {
  const data = await graphql<{ updateAgent: Agent }>(UPDATE_AGENT_MUTATION, { id, input });
  return data.updateAgent;
}

/**
 * What a share would work out to, for the model chosen **in the form**.
 *
 * Asked of a workspace and a model rather than of an agent, deliberately: the
 * form setting a share may have changed the model in the same edit, and a
 * preview read off the stored agent would answer for the model it used to
 * have. So the caller passes what the picker is showing, not `agent.modelId`.
 *
 * It never fails. A share that could not be saved comes back with `refusal`
 * set, which is why a slider can say why while it is being dragged instead of
 * finding out at Save — or, worse, at the provider.
 *
 * `workspaceDefault` asks the other question about the same setting, and it is
 * a flag on this query rather than a query of its own because the server made
 * it one: a workspace's default is not tied to a model, so it is judged on the
 * bounds alone and `modelId` is ignored. What comes back then is the *bounds
 * verdict* and nothing else worth printing — the figures are the built-in
 * allowance's rather than the default's, because there is no window to work one
 * out against. A form wanting to show what a default would mean against one
 * particular model asks this same function again with that model and no flag,
 * which is the per-agent question and comes back with the per-agent answer.
 */
export async function fetchMemoryBudget(
  workspaceId: string,
  modelId: string | null,
  share: number | null,
  workspaceDefault = false,
): Promise<SessionMemoryBudget> {
  const data = await graphql<{ memoryBudget: SessionMemoryBudget }>(MEMORY_BUDGET_QUERY, {
    workspaceId,
    modelId,
    share,
    workspaceDefault,
  });
  return data.memoryBudget;
}

export async function setAgentEnabled(id: string, enabled: boolean): Promise<Agent> {
  const data = await graphql<{ setAgentEnabled: Agent }>(SET_ENABLED_MUTATION, { id, enabled });
  return data.setAgentEnabled;
}

export async function deleteAgent(id: string): Promise<boolean> {
  const data = await graphql<{ deleteAgent: boolean }>(DELETE_AGENT_MUTATION, { id });
  return data.deleteAgent;
}

/** How the table names an agent's type. There is only one. */
export function agentTypeLabel(_type: AgentType): string {
  return t('LLM Agent');
}

/**
 * One {{var:name}} slot of a box recipe and the workspace variable it reads for
 * an agent, by catalog and name. `kind` and `variableId` are null where the
 * variable is gone - an imported agent naming one this workspace has not made.
 */
export interface AgentRecipeVariable {
  parameter: string;
  catalog: string;
  variable: string;
  kind: 'SECRET' | 'VALUE' | null;
  variableId: string | null;
  /** A value typed on the settings instead of a variable, for a text parameter. */
  literal?: string | null;
  /** The box it holds on, over the one for every box; null for every box. */
  boxRef?: string | null;
}

/** A {{var:name}} slot the recipes on some boxes have, the environment variable a secret in it becomes, and the recipes using it. */
export interface RecipeVariableSlot {
  name: string;
  environment: string;
  recipes: string[];
  label?: string | null;
  description?: string | null;
  /** TEXT or SECRET where a recipe declares it; null for one only written as {{var:name}}. */
  kind?: 'TEXT' | 'SECRET' | null;
  required?: boolean;
  default?: string | null;
  /** The recipe that already gives it a value; the agent's own wins over it. */
  boundBy?: string | null;
  /** Whether a recipe holds a secret for it, typed in place: what fills it where the agent gives nothing. */
  secretInRecipe?: boolean;
}

const RECIPE_VARIABLE_SLOTS_QUERY = `
  query RecipeVariableSlots($workspaceId: ID!, $boxLabels: [String!]!) {
    recipeVariableSlots(workspaceId: $workspaceId, boxLabels: $boxLabels) { name environment recipes label description kind required default boundBy secretInRecipe }
  }
`;

/** The slots of the recipes on boxes carrying any of [boxLabels] - the labels ticked in the form, saved or not. */
export async function fetchRecipeVariableSlots(workspaceId: string, boxLabels: string[]): Promise<RecipeVariableSlot[]> {
  if (boxLabels.length === 0) return [];
  const data = await graphql<{ recipeVariableSlots: RecipeVariableSlot[] }>(RECIPE_VARIABLE_SLOTS_QUERY, { workspaceId, boxLabels });
  return data.recipeVariableSlots;
}
