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
}

const CATALOG_FIELDS = 'id name recipeCount grantedTo createdAt createdBy isDefault';
const RECIPE_FIELDS =
  'id catalogId catalogName name key description content enabled lastModifiedAt lastModifiedBy marketSlug marketVersion marketEdited';
const GRANT_FIELDS = `boxId catalogIds recipes { recipe { ${RECIPE_FIELDS} } visibility }`;

export async function fetchRecipeCatalogs(): Promise<RecipeCatalog[]> {
  return (await graphql<{ boxRecipeCatalogs: RecipeCatalog[] }>(`query { boxRecipeCatalogs { ${CATALOG_FIELDS} } }`)).boxRecipeCatalogs;
}

/** One catalog's, or every recipe when no catalog is named. */
export async function fetchRecipes(catalogId?: string): Promise<Recipe[]> {
  return (
    await graphql<{ boxRecipes: Recipe[] }>(`query ($c: ID) { boxRecipes(catalogId: $c) { ${RECIPE_FIELDS} } }`, {
      c: catalogId ?? null,
    })
  ).boxRecipes;
}

export async function fetchRecipe(id: string): Promise<Recipe | null> {
  return (await graphql<{ boxRecipe: Recipe | null }>(`query ($id: ID!) { boxRecipe(id: $id) { ${RECIPE_FIELDS} } }`, { id })).boxRecipe;
}

export async function createRecipeCatalog(name: string): Promise<RecipeCatalog> {
  return (
    await graphql<{ createBoxRecipeCatalog: RecipeCatalog }>(
      `mutation ($n: String!) { createBoxRecipeCatalog(name: $n) { ${CATALOG_FIELDS} } }`,
      { n: name },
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
      `mutation ($input: BoxRecipeInput!) { createBoxRecipe(input: $input) { ${RECIPE_FIELDS} } }`,
      { input },
    )
  ).createBoxRecipe;
}

export async function updateRecipe(id: string, input: RecipeInput): Promise<Recipe> {
  return (
    await graphql<{ updateBoxRecipe: Recipe }>(
      `mutation ($id: ID!, $input: BoxRecipeInput!) { updateBoxRecipe(id: $id, input: $input) { ${RECIPE_FIELDS} } }`,
      { id, input },
    )
  ).updateBoxRecipe;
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
