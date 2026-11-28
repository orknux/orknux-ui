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
const RECIPE_FIELDS = 'id catalogId catalogName name key description content enabled lastModifiedAt lastModifiedBy';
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
