import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchRecipeCatalogs, fetchRecipes, fetchWorkspaceBoxRecipeGrants, saveWorkspaceBoxRecipeGrants } from '../../api/recipes';
import type { Recipe, RecipeCatalog, WorkspaceBoxRecipeGrants } from '../../api/recipes';
import { FieldHint } from '../../components/FieldHint';
import { GrantList } from '../../components/AgentForm';
import type { AgentFormStyles } from '../../components/AgentForm';
import type { Catalogue } from '../../components/Catalogue';
import { Loader } from '../../components/Loader';
import own from '../admin/BoxRecipesCard.module.css';
import agentStyles from './AgentSettingsPage.module.css';
import card from './WorkspaceBoxRecipesCard.module.css';
import { t } from '../../i18n';

export interface WorkspaceBoxRecipesCardProps {
  workspaceId: string;
  boxId: string;
  /** The box page's stylesheet, so the card is one of its cards. */
  styles: Record<string, string>;
  /** Told after a save, so the page around it can say what changed. */
  onSaved?: (grants: WorkspaceBoxRecipeGrants) => void;
}

const GRANT_STYLES = { field: agentStyles.field, label: agentStyles.label } as unknown as AgentFormStyles;

function listed<T>(items: T[]): Catalogue<T> {
  return { items, loading: false, failure: null, reload: () => undefined, add: () => undefined };
}

/**
 * What one box shows this workspace's agents.
 *
 * The workspace's own catalogs are always its to give, recipe by recipe. The
 * installation's follow the administrator's assignment - drawn here, locked,
 * so it is plain what the agents meet - unless the workspace chooses them
 * itself, which Admin Settings may switch off for every workspace. Choosing
 * starts from what the administrator assigned, so ticking the box changes
 * nothing until somebody changes a row.
 */
export function WorkspaceBoxRecipesCard({ workspaceId, boxId, styles, onSaved }: WorkspaceBoxRecipesCardProps) {
  const [catalogs, setCatalogs] = useState<RecipeCatalog[] | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [held, setHeld] = useState<WorkspaceBoxRecipeGrants | null>(null);
  const [override, setOverride] = useState(false);
  const [granted, setGranted] = useState<string[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [always, setAlways] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  /** The edit state from what the server holds. */
  function take(grants: WorkspaceBoxRecipeGrants) {
    setHeld(grants);
    setOverride(grants.overridden);
    setGranted(grants.catalogIds);
    setHidden(grants.recipes.filter((one) => one.visibility === 'HIDE').map((one) => one.recipe.id));
    setAlways(grants.recipes.filter((one) => one.visibility === 'ALWAYS').map((one) => one.recipe.id));
    setDirty(false);
  }

  const load = useCallback(async () => {
    const scope = { workspaceId, withInstallation: true };
    const [allCatalogs, allRecipes, grants] = await Promise.all([
      fetchRecipeCatalogs(scope),
      fetchRecipes(undefined, scope),
      fetchWorkspaceBoxRecipeGrants(workspaceId, boxId),
    ]);
    setCatalogs(allCatalogs);
    setRecipes(allRecipes);
    take(grants);
  }, [workspaceId, boxId]);

  useEffect(() => {
    load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not load the recipes.')));
  }, [load]);

  const isOwn = (catalogId: string) => catalogs?.find((one) => one.id === catalogId)?.workspaceId === workspaceId;
  const ownCatalogs = (catalogs ?? []).filter((one) => one.workspaceId === workspaceId).map((one) => one.id);

  /**
   * Switching to choosing starts from the administrator's assignment; switching
   * back shows it again, keeping the workspace's own rows as they were.
   */
  function choose(next: boolean) {
    if (held === null) return;
    const ownGranted = granted.filter((id) => ownCatalogs.includes(id));
    const ownRecipe = (id: string) => recipes.find((one) => one.id === id && one.workspaceId === workspaceId) !== undefined;
    const adminHidden = held.adminRecipes.filter((one) => one.visibility === 'HIDE').map((one) => one.recipe.id);
    const adminAlways = held.adminRecipes.filter((one) => one.visibility === 'ALWAYS').map((one) => one.recipe.id);
    setOverride(next);
    setGranted([...held.adminCatalogIds, ...ownGranted]);
    setHidden([...adminHidden, ...hidden.filter(ownRecipe)]);
    setAlways([...adminAlways, ...always.filter(ownRecipe)]);
    setDirty(true);
    setSaved(false);
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const grants = await saveWorkspaceBoxRecipeGrants(
        workspaceId,
        boxId,
        override,
        // Not choosing, the installation's are the administrator's and not sent.
        override ? granted : granted.filter(isOwn),
        inScope.filter((id) => always.includes(id) && (override || ownRecipeIds.has(id))),
        inScope.filter((id) => hidden.includes(id) && (override || ownRecipeIds.has(id))),
      );
      take(grants);
      setSaved(true);
      onSaved?.(grants);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the recipes.'));
    } finally {
      setSaving(false);
    }
  }

  const ownRecipeIds = new Set(recipes.filter((one) => one.workspaceId === workspaceId).map((one) => one.id));
  const inScope = recipes.filter((one) => granted.includes(one.catalogId)).map((one) => one.id);
  const offered = inScope.filter((id) => !hidden.includes(id));
  const changed = () => {
    setDirty(true);
    setSaved(false);
  };
  const allowed = held?.overrideAllowed ?? true;
  const locked = (installation: boolean) => installation && !override;
  const adminWord = t('Follows the administrator’s assignment for this box. Tick “Overwrite default recipes settings” above to change it for this workspace.');

  return (
    <section className={styles.card} data-workspace-box-recipes="">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="box-recipes">
          {t('Recipes')}{' '}
          <FieldHint label={t('Recipes')}>
            {t('What this box tells this workspace’s agents about working on it. This workspace’s own catalogs are given here, each recipe marked Always, Offer or Hide. The installation’s recipes follow the administrator’s assignment unless this workspace chooses them itself. Always: an agent that may use this box is told to read it before opening a session, and is handed it when it does. Offer: found with orkbox_recipes when an agent looks. Hide: not shown.')}
          </FieldHint>
        </h2>
        <Link className={own.editLink} to={`/workspace/${workspaceId}/boxes/recipes`} data-edit-recipes="">
          {t('Edit recipes')}
        </Link>
      </div>
      <div className={styles.divider} />
      {error !== null && (
        <p className={styles.loadError} role="alert">
          {error}
        </p>
      )}
      {catalogs === null || held === null ? (
        <Loader />
      ) : (
        <>
          <label className={card.override} data-recipes-override="">
            <input type="checkbox" checked={override} disabled={!allowed && !override} onChange={(event) => choose(event.target.checked)} />
            <span>{t('Overwrite default recipes settings')}</span>
          </label>
          <p className={card.note} data-recipes-override-note="">
            {!allowed
              ? t('An administrator keeps every workspace on their own choice of the installation’s recipes, in Admin Settings. This workspace’s own recipes can still be given to this box.')
              : override
                ? t('This workspace decides which of the installation’s recipes this box shows its agents. Nobody else’s agents are affected.')
                : t('The installation’s recipes are shown as the administrator assigned them, locked. This workspace’s own recipes are given below.')}
          </p>
          <GrantList<RecipeCatalog>
            label={t('Catalogs')}
            what="recipe catalogs"
            styles={GRANT_STYLES}
            catalogue={listed(catalogs)}
            empty={t('No recipe catalogs yet.')}
            hint={t('The recipe catalogs this box shows this workspace’s agents: the installation’s, and this workspace’s own.')}
            keyOf={(catalog) => catalog.id}
            nameOf={(catalog) => catalog.name}
            storedAs={(catalog) => catalog.id}
            metaOf={(catalog) =>
              `${catalog.workspaceId === null ? t('installation') : t('this workspace')} · ${catalog.recipeCount} ${catalog.recipeCount === 1 ? t('recipe') : t('recipes')}`
            }
            linkOf={(catalog) => (catalog.workspaceId === null ? null : `/workspace/${workspaceId}/boxes/recipes?catalog=${catalog.id}`)}
            groupOf={(catalog) => (catalog.workspaceId === null ? t('Installation') : t('This workspace'))}
            granted={granted}
            onChange={(ids) => {
              setGranted(ids);
              changed();
            }}
            fixedOf={(catalog) => (locked(catalog.workspaceId === null) ? adminWord : null)}
          />
          <GrantList<Recipe>
            label={t('Recipes')}
            what="recipes"
            styles={GRANT_STYLES}
            catalogue={listed(recipes)}
            empty={t('No recipes yet.')}
            hint={t('Every recipe in the catalogs above, and what this workspace’s agents meet of each here. Hide: not shown. Offer: found with orkbox_recipes when an agent looks. Always: an agent that may use this box is told to read it before it opens a session, and is handed it when it does.')}
            keyOf={(recipe) => recipe.id}
            nameOf={(recipe) => recipe.name}
            storedAs={(recipe) => recipe.id}
            metaOf={(recipe) => (recipe.enabled ? recipe.catalogName : `${recipe.catalogName} · ${t('disabled')}`)}
            titleOf={(recipe) => recipe.description}
            linkOf={(recipe) => (recipe.workspaceId === workspaceId ? `/workspace/${workspaceId}/boxes/recipes/${recipe.id}` : null)}
            groupOf={(recipe) => recipe.catalogName}
            granted={offered}
            onChange={(ids) => {
              const wanted = new Set(ids);
              setHidden(inScope.filter((id) => !wanted.has(id)));
              setAlways((now) => now.filter((id) => wanted.has(id)));
              changed();
            }}
            marked={always}
            onMark={(ids) => {
              setAlways(ids);
              changed();
            }}
            fixedOf={(recipe) =>
              locked(recipe.workspaceId === null)
                ? adminWord
                : granted.includes(recipe.catalogId)
                  ? null
                  : t('Its catalog, {catalog}, is not given to this box. Tick it under Catalogs above to use this recipe.').replace('{catalog}', recipe.catalogName)
            }
          />

          <div className={own.foot}>
            {saved && !dirty && <span className={own.sub}>{t('Saved')}</span>}
            <button type="button" className={styles.primaryButton} onClick={() => void save()} disabled={!dirty || saving} data-workspace-box-recipes-save="">
              {saving ? t('Saving…') : t('Save recipes')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
