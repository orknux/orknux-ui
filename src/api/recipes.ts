import { graphql } from './client';

/**
 * Recipes: skills bound to boxes rather than agents. Installation-wide and an
 * administrator's, as boxes are; a box grants catalogs of them and marks each
 * recipe Always, Offer or Hide. See BoxRecipe.kt on the server.
 */
export interface RecipeCatalog {
  id: string;
  name: string;
  recipeCount: number;
  /** The boxes granting it, by name. */
  grantedTo: string[];
  createdAt: string;
  createdBy: string;
  /** The one every box starts with: renamed, never deleted. */
  isDefault: boolean;
  /** The workspace it belongs to; null for the installation's. */
  workspaceId: string | null;
}

export interface Recipe {
  id: string;
  catalogId: string;
  catalogName: string;
  name: string;
  /** What orkbox_recipe takes; unique across the installation. */
  key: string;
  description: string | null;
  content: string;
  enabled: boolean;
  lastModifiedAt: string;
  lastModifiedBy: string;
  /** The orknux.ai recipe this is a copy of; null for one written here. */
  marketSlug: string | null;
  /** The orknux.ai version copied. */
  marketVersion: number | null;
  /** Edited here since that version was copied, so an update would overwrite the edits. */
  marketEdited: boolean;
  /** The workspace its catalog belongs to; null for the installation's. */
  workspaceId: string | null;
  /** The id (key) and name of the recipe it extends; null for none. */
  extendsKey?: string | null;
  extendsName?: string | null;
  /** Only on one recipe read whole (fetchRecipe and the saves): */
  parameters?: RecipeParameter[];
  bindings?: RecipeBinding[];
  /** What it inherits, as an agent reads it above its own text. */
  inheritedText?: string | null;
  chainParameters?: RecipeChainParameter[];
  /** The recipes extending it, by name. */
  children?: string[];
  /** What it reaches: the recipes extending it, the boxes offering it, the agents meeting it. */
  usedBy?: RecipeUse[];
}

/** One thing a recipe reaches, and how it shows it - null for a recipe extending it. */
export interface RecipeUse {
  kind: 'RECIPE' | 'BOX' | 'AGENT';
  /** A recipe's or an agent's id, or a box's: `local`, or its row id. */
  id: string;
  name: string;
  /** An agent's workspace; null for a recipe or a box. */
  workspaceId: string | null;
  workspaceName: string | null;
  visibility: RecipeVisibility | null;
}

export type RecipeParameterKind = 'TEXT' | 'SECRET';

/** Something a recipe asks for, written {{param:name}} in its text. */
export interface RecipeParameter {
  name: string;
  label: string | null;
  description: string | null;
  kind: RecipeParameterKind;
  default: string | null;
  required: boolean;
  /** Secret only: whether the recipe holds a value for it, typed in place - never the value. */
  secretSet?: boolean;
  /** Secret only, to send: a value typed in place, replacing any held. */
  secret?: string;
  /** Secret only, to send: drop the value held. */
  clearSecret?: boolean;
}

/** A parameter as a save sends it: what it holds of a secret is only ever a new one, or "drop it". */
export function parameterInput(parameter: RecipeParameter) {
  const { secretSet: _held, secret, clearSecret, ...shape } = parameter;
  return { ...shape, ...(secret ? { secret } : {}), ...(clearSecret ? { clearSecret: true } : {}) };
}

/** A value a recipe gives a parameter of the recipe it extends: typed, or a workspace variable by catalog and name. */
export interface RecipeBinding {
  name: string;
  value: string | null;
  catalog: string | null;
  variable: string | null;
}

export interface RecipeChainParameter {
  parameter: RecipeParameter;
  declaredIn: string | null;
  binding: RecipeBinding | null;
  boundBy: string | null;
  implicit: boolean;
}

export type RecipeVisibility = 'ALWAYS' | 'OFFER' | 'HIDE';

export interface BoxRecipeGrants {
  boxId: string;
  catalogIds: string[];
  recipes: { recipe: Recipe; visibility: RecipeVisibility }[];
}

export interface RecipeInput {
  catalogId?: string;
  name: string;
  key?: string;
  description?: string | null;
  content?: string;
  /** The id (key) of the recipe it extends; '' for none; left out to keep. */
  extendsKey?: string;
  parameters?: ReturnType<typeof parameterInput>[];
  bindings?: RecipeBinding[];
}

const CATALOG_FIELDS = 'id name recipeCount grantedTo createdAt createdBy isDefault workspaceId';
const RECIPE_FIELDS =
  'id catalogId catalogName name key description content enabled lastModifiedAt lastModifiedBy marketSlug marketVersion marketEdited extendsKey extendsName workspaceId';
/** One recipe read whole, for its editor: its parameters, what it gives its parents, and what it inherits. */
const PARAMETER_FIELDS = 'name label description kind default required secretSet';
const BINDING_FIELDS = 'name value catalog variable';
const RECIPE_DETAIL_FIELDS = `${RECIPE_FIELDS} parameters { ${PARAMETER_FIELDS} } bindings { ${BINDING_FIELDS} } inheritedText children usedBy { kind id name workspaceId workspaceName visibility }
  chainParameters { parameter { ${PARAMETER_FIELDS} } declaredIn binding { ${BINDING_FIELDS} } boundBy implicit }`;
const GRANT_FIELDS = `boxId catalogIds recipes { recipe { ${RECIPE_FIELDS} } visibility }`;

/**
 * Which recipes a call is about: the installation's (no workspace), or one
 * workspace's - with the installation's before them where `withInstallation`,
 * which a workspace reads to choose what its boxes show and what its recipes
 * extend.
 */
export interface RecipeScope {
  workspaceId?: string | null;
  withInstallation?: boolean;
}

export async function fetchRecipeCatalogs(scope: RecipeScope = {}): Promise<RecipeCatalog[]> {
  return (
    await graphql<{ boxRecipeCatalogs: RecipeCatalog[] }>(
      `query ($w: ID, $i: Boolean) { boxRecipeCatalogs(workspaceId: $w, withInstallation: $i) { ${CATALOG_FIELDS} } }`,
      { w: scope.workspaceId ?? null, i: scope.withInstallation ?? null },
    )
  ).boxRecipeCatalogs;
}

/** One catalog's, or every recipe of the scope when no catalog is named. */
export async function fetchRecipes(catalogId?: string, scope: RecipeScope = {}): Promise<Recipe[]> {
  return (
    await graphql<{ boxRecipes: Recipe[] }>(
      `query ($c: ID, $w: ID, $i: Boolean) { boxRecipes(catalogId: $c, workspaceId: $w, withInstallation: $i) { ${RECIPE_FIELDS} } }`,
      { c: catalogId ?? null, w: scope.workspaceId ?? null, i: scope.withInstallation ?? null },
    )
  ).boxRecipes;
}

export async function fetchRecipe(id: string): Promise<Recipe | null> {
  return (await graphql<{ boxRecipe: Recipe | null }>(`query ($id: ID!) { boxRecipe(id: $id) { ${RECIPE_DETAIL_FIELDS} } }`, { id })).boxRecipe;
}

/** The installation's, or with `workspaceId` that workspace's - given at once to every box, in that workspace. */
export async function createRecipeCatalog(name: string, workspaceId?: string | null): Promise<RecipeCatalog> {
  return (
    await graphql<{ createBoxRecipeCatalog: RecipeCatalog }>(
      `mutation ($n: String!, $w: ID) { createBoxRecipeCatalog(name: $n, workspaceId: $w) { ${CATALOG_FIELDS} } }`,
      { n: name, w: workspaceId ?? null },
    )
  ).createBoxRecipeCatalog;
}

export async function renameRecipeCatalog(id: string, name: string): Promise<RecipeCatalog> {
  return (
    await graphql<{ renameBoxRecipeCatalog: RecipeCatalog }>(
      `mutation ($id: ID!, $n: String!) { renameBoxRecipeCatalog(id: $id, name: $n) { ${CATALOG_FIELDS} } }`,
      { id, n: name },
    )
  ).renameBoxRecipeCatalog;
}

export async function deleteRecipeCatalog(id: string): Promise<boolean> {
  return (await graphql<{ deleteBoxRecipeCatalog: boolean }>(`mutation ($id: ID!) { deleteBoxRecipeCatalog(id: $id) }`, { id }))
    .deleteBoxRecipeCatalog;
}

export async function createRecipe(input: RecipeInput): Promise<Recipe> {
  return (
    await graphql<{ createBoxRecipe: Recipe }>(
      `mutation ($input: BoxRecipeInput!) { createBoxRecipe(input: $input) { ${RECIPE_DETAIL_FIELDS} } }`,
      { input },
    )
  ).createBoxRecipe;
}

export async function updateRecipe(id: string, input: RecipeInput): Promise<Recipe> {
  return (
    await graphql<{ updateBoxRecipe: Recipe }>(
      `mutation ($id: ID!, $input: BoxRecipeInput!) { updateBoxRecipe(id: $id, input: $input) { ${RECIPE_DETAIL_FIELDS} } }`,
      { id, input },
    )
  ).updateBoxRecipe;
}

/** The secret [id] holds for its secret parameter [parameter], for showing it on the recipe's page; null where none is held. Audited. */
export async function revealRecipeSecret(id: string, parameter: string): Promise<string | null> {
  return (
    await graphql<{ revealBoxRecipeSecret: string | null }>('mutation ($id: ID!, $p: String!) { revealBoxRecipeSecret(id: $id, parameter: $p) }', {
      id,
      p: parameter,
    })
  ).revealBoxRecipeSecret;
}

export async function setRecipeEnabled(id: string, enabled: boolean): Promise<Recipe> {
  return (
    await graphql<{ setBoxRecipeEnabled: Recipe }>(
      `mutation ($id: ID!, $e: Boolean!) { setBoxRecipeEnabled(id: $id, enabled: $e) { ${RECIPE_FIELDS} } }`,
      { id, e: enabled },
    )
  ).setBoxRecipeEnabled;
}

export async function deleteRecipe(id: string): Promise<boolean> {
  return (await graphql<{ deleteBoxRecipe: boolean }>(`mutation ($id: ID!) { deleteBoxRecipe(id: $id) }`, { id })).deleteBoxRecipe;
}

export async function fetchBoxRecipeGrants(boxId: string): Promise<BoxRecipeGrants> {
  return (await graphql<{ boxRecipeGrants: BoxRecipeGrants }>(`query ($b: ID!) { boxRecipeGrants(boxId: $b) { ${GRANT_FIELDS} } }`, { b: boxId }))
    .boxRecipeGrants;
}

export async function saveBoxRecipeGrants(
  boxId: string,
  catalogIds: string[],
  always: string[],
  hidden: string[],
): Promise<BoxRecipeGrants> {
  return (
    await graphql<{ setBoxRecipeGrants: BoxRecipeGrants }>(
      `mutation ($b: ID!, $c: [ID!]!, $a: [ID!]!, $h: [ID!]!) {
         setBoxRecipeGrants(boxId: $b, catalogIds: $c, always: $a, hidden: $h) { ${GRANT_FIELDS} }
       }`,
      { b: boxId, c: catalogIds, a: always, h: hidden },
    )
  ).setBoxRecipeGrants;
}

/**
 * What a box needs for an orknux.ai recipe to work. `kind` is `image`,
 * `network` or `tool` today; one this interface does not know is shown as it
 * came, `kind: value`, so orknux.ai may add kinds without breaking it.
 */
export interface RecipeRequirement {
  kind: string;
  value: string;
  note: string | null;
}

/** A recipe orknux.ai offers, in its own shape; see docs/orknux-ai/recipes.graphql on the server. */
export interface MarketRecipe {
  slug: string;
  title: string;
  summary: string;
  /** Markdown, as it would be installed. */
  text: string;
  version: number;
  updatedAt: string;
  author: string;
  tags: string[];
  requires: RecipeRequirement[];
  /** The copy installed here, if any. */
  installed: { id: string; catalogName: string; marketVersion: number | null } | null;
}

const MARKET_FIELDS =
  'slug title summary text version updatedAt author tags requires { kind value note } installed { id catalogName marketVersion }';

/** orknux.ai's recipes, asked through the server; refused as RecipeMarketUnavailable where orknux.ai cannot be had. */
export async function fetchMarketRecipes(query?: string): Promise<MarketRecipe[]> {
  return (
    await graphql<{ marketRecipes: MarketRecipe[] }>(`query ($q: String) { marketRecipes(query: $q) { ${MARKET_FIELDS} } }`, {
      q: query?.trim() || null,
    })
  ).marketRecipes;
}

/** Copies an orknux.ai recipe into a catalog, the default one when none is named. */
export async function installMarketRecipe(slug: string, catalogId?: string): Promise<Recipe> {
  return (
    await graphql<{ installMarketRecipe: Recipe }>(
      `mutation ($s: String!, $c: ID) { installMarketRecipe(slug: $s, catalogId: $c) { ${RECIPE_FIELDS} } }`,
      { s: slug, c: catalogId ?? null },
    )
  ).installMarketRecipe;
}

/** Pulls orknux.ai's current version; refused as MarketRecipeEdited over local edits unless `overwrite`. */
export async function updateMarketRecipe(id: string, overwrite = false): Promise<Recipe> {
  return (
    await graphql<{ updateMarketRecipe: Recipe }>(
      `mutation ($id: ID!, $o: Boolean) { updateMarketRecipe(id: $id, overwrite: $o) { ${RECIPE_FIELDS} } }`,
      { id, o: overwrite },
    )
  ).updateMarketRecipe;
}

/** One recipe of one box as an agent's settings draw it: the box's mark, the agent's own, and the one that holds. */
export interface AgentBoxRecipe {
  recipeId: string;
  key: string;
  name: string;
  description: string | null;
  catalogName: string;
  boxVisibility: RecipeVisibility;
  /** The agent's own mark, or null where it follows the box. */
  override: RecipeVisibility | null;
  visibility: RecipeVisibility;
}

export interface AgentBoxRecipes {
  boxId: string;
  boxName: string;
  recipes: AgentBoxRecipe[];
}

const AGENT_BOX_RECIPE_FIELDS = 'recipeId key name description catalogName boxVisibility override visibility';

/** The recipes of the boxes carrying any of [boxLabels], for this agent; by label, so a box ticked and not yet saved is there. */
export async function fetchAgentBoxRecipes(agentId: string, boxLabels: string[]): Promise<AgentBoxRecipes[]> {
  if (boxLabels.length === 0) return [];
  return (
    await graphql<{ agentBoxRecipes: AgentBoxRecipes[] }>(
      `query ($a: ID!, $l: [String!]) { agentBoxRecipes(agentId: $a, boxLabels: $l) { boxId boxName recipes { ${AGENT_BOX_RECIPE_FIELDS} } } }`,
      { a: agentId, l: boxLabels },
    )
  ).agentBoxRecipes;
}

/** The agent's own mark on one recipe of one box; null follows the box again. Saved at once, not with the form. */
export async function setAgentRecipeMark(agentId: string, boxId: string, recipeId: string, mark: RecipeVisibility | null): Promise<AgentBoxRecipe> {
  return (
    await graphql<{ setAgentRecipeMark: AgentBoxRecipe }>(
      `mutation ($a: ID!, $b: ID!, $r: ID!, $m: RecipeVisibility) { setAgentRecipeMark(agentId: $a, boxId: $b, recipeId: $r, mark: $m) { ${AGENT_BOX_RECIPE_FIELDS} } }`,
      { a: agentId, b: boxId, r: recipeId, m: mark },
    )
  ).setAgentRecipeMark;
}

/** [recipeId]'s whole text as one agent reads it, parameters filled: what orkbox_recipe would hand it. */
export async function fetchAgentRecipePreview(agentId: string, recipeId: string): Promise<string> {
  return (await graphql<{ agentRecipePreview: string }>('query ($a: ID!, $r: ID!) { agentRecipePreview(agentId: $a, recipeId: $r) }', { a: agentId, r: recipeId }))
    .agentRecipePreview;
}

/** A box as a workspace lists it: nothing of its address or token, which are the administrator's. */
export interface WorkspaceBox {
  id: string;
  name: string;
  kind: 'LOCAL' | 'REMOTE';
  label: string | null;
  /** Whether this workspace chooses the installation's recipes on it - and Admin Settings allow that. */
  recipesOverridden: boolean;
  /** Recipes this workspace's agents meet on it, Always or Offer. */
  shownRecipes: number;
  /** Of those, the workspace's own. */
  ownRecipes: number;
  /** This workspace's agents granted its label. */
  agents: number;
}

export interface WorkspaceBoxRecipeGrants {
  boxId: string;
  boxName: string;
  overrideAllowed: boolean;
  overridden: boolean;
  catalogIds: string[];
  recipes: { recipe: Recipe; visibility: RecipeVisibility }[];
  /** What the administrator assigned: what overriding starts from, and what not overriding shows. */
  adminCatalogIds: string[];
  adminRecipes: { recipe: Recipe; visibility: RecipeVisibility }[];
}

const WORKSPACE_GRANT_FIELDS = `boxId boxName overrideAllowed overridden catalogIds recipes { recipe { ${RECIPE_FIELDS} } visibility }
  adminCatalogIds adminRecipes { recipe { ${RECIPE_FIELDS} } visibility }`;

export async function fetchWorkspaceBoxes(workspaceId: string): Promise<WorkspaceBox[]> {
  return (
    await graphql<{ workspaceBoxes: WorkspaceBox[] }>(
      'query ($w: ID!) { workspaceBoxes(workspaceId: $w) { id name kind label recipesOverridden shownRecipes ownRecipes agents } }',
      { w: workspaceId },
    )
  ).workspaceBoxes;
}

export async function fetchWorkspaceBoxRecipeGrants(workspaceId: string, boxId: string): Promise<WorkspaceBoxRecipeGrants> {
  return (
    await graphql<{ workspaceBoxRecipeGrants: WorkspaceBoxRecipeGrants }>(
      `query ($w: ID!, $b: ID!) { workspaceBoxRecipeGrants(workspaceId: $w, boxId: $b) { ${WORKSPACE_GRANT_FIELDS} } }`,
      { w: workspaceId, b: boxId },
    )
  ).workspaceBoxRecipeGrants;
}

/** Replaces what the workspace holds for the box; `override` false lets the installation's recipes follow the administrator again. */
export async function saveWorkspaceBoxRecipeGrants(
  workspaceId: string,
  boxId: string,
  override: boolean,
  catalogIds: string[],
  always: string[],
  hidden: string[],
): Promise<WorkspaceBoxRecipeGrants> {
  return (
    await graphql<{ setWorkspaceBoxRecipeGrants: WorkspaceBoxRecipeGrants }>(
      `mutation ($w: ID!, $b: ID!, $o: Boolean!, $c: [ID!]!, $a: [ID!]!, $h: [ID!]!) {
         setWorkspaceBoxRecipeGrants(workspaceId: $w, boxId: $b, override: $o, catalogIds: $c, always: $a, hidden: $h) { ${WORKSPACE_GRANT_FIELDS} }
       }`,
      { w: workspaceId, b: boxId, o: override, c: catalogIds, a: always, h: hidden },
    )
  ).setWorkspaceBoxRecipeGrants;
}
