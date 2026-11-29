import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchBoxRecipeGrants, fetchRecipeCatalogs, fetchRecipes, saveBoxRecipeGrants } from '../../api/recipes';
import type { Recipe, RecipeCatalog } from '../../api/recipes';
import { FieldHint } from '../../components/FieldHint';
import { GrantList } from '../../components/AgentForm';
import type { AgentFormStyles } from '../../components/AgentForm';
import type { Catalogue } from '../../components/Catalogue';
import { Loader } from '../../components/Loader';
import own from './BoxRecipesCard.module.css';
import agentStyles from '../workspace/AgentSettingsPage.module.css';
import { t } from '../../i18n';

export interface BoxRecipesCardProps {
  boxId: string;
  /** The box page's stylesheet, so the card is one of its cards. */
  styles: Record<string, string>;
}

/*
 * GrantList reads only the field and label classes of a form's styles: the
 * agent settings page's, so the two pages draw the lists alike.
 */
const GRANT_STYLES = { field: agentStyles.field, label: agentStyles.label } as unknown as AgentFormStyles;

/** What GrantList takes as a list: this card loads its own, so it is already there. */
function listed<T>(items: T[]): Catalogue<T> {
  return { items, loading: false, failure: null, reload: () => undefined, add: () => undefined };
}

export function BoxRecipesCard({ boxId, styles }: BoxRecipesCardProps) {
  const [catalogs, setCatalogs] = useState<RecipeCatalog[] | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [granted, setGranted] = useState<string[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [always, setAlways] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    const [allCatalogs, allRecipes, grants] = await Promise.all([fetchRecipeCatalogs(), fetchRecipes(), fetchBoxRecipeGrants(boxId)]);
    setCatalogs(allCatalogs);
    setRecipes(allRecipes);
    setGranted(grants.catalogIds);
    setHidden(grants.recipes.filter((one) => one.visibility === 'HIDE').map((one) => one.recipe.id));
    setAlways(grants.recipes.filter((one) => one.visibility === 'ALWAYS').map((one) => one.recipe.id));
    setDirty(false);
  }, [boxId]);

  useEffect(() => {
    load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not load the recipes.')));
  }, [load]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await saveBoxRecipeGrants(
        boxId,
        granted,
        inScope.filter((id) => always.includes(id)),
        inScope.filter((id) => hidden.includes(id)),
      );
      await load();
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the recipes.'));
    } finally {
      setSaving(false);
    }
  }

  /** What the box's catalogs hold: the recipes a mark means anything for. */
  const inScope = recipes.filter((one) => granted.includes(one.catalogId)).map((one) => one.id);
  /** Ticked means shown - Offer or Always - and the server stores the opposite, the hidden ones. */
  const offered = inScope.filter((id) => !hidden.includes(id));
  const changed = () => {
    setDirty(true);
    setSaved(false);
  };

  return (
    <section className={styles.card} data-box-recipes="">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="box-recipes">
          {t('Recipes')}{' '}
          <FieldHint label={t('Recipes')}>
            {t('Recipes are skills bound to this box rather than to an agent: how work is done here. Give the box catalogs, then mark each recipe. Always: every agent that may use this box is told to read it before opening a session, and is handed it when it does. Offer: found with orkbox_recipes when an agent looks. Hide: not shown.')}
          </FieldHint>
        </h2>
        <Link className={own.editLink} to="/admin/recipes" data-edit-recipes="">
          {t('Edit recipes')}
        </Link>
      </div>
      <div className={styles.divider} />
      {error !== null && (
        <p className={styles.loadError} role="alert">
          {error}
        </p>
      )}
      {catalogs === null ? (
        <Loader />
      ) : catalogs.length === 0 ? (
        <p className={own.note}>{t('No recipe catalogs yet. Write some under Recipes, then give them to this box.')}</p>
      ) : (
        <>
          {/*
            The same two lists an agent's settings draw for its skills: the
            catalogs as ticks, and every recipe with the Hide, Offer, Always
            control - so a box's recipes and an agent's skills read alike.
          */}
          <GrantList<RecipeCatalog>
            label={t('Catalogs')}
            what="recipe catalogs"
            styles={GRANT_STYLES}
            catalogue={listed(catalogs)}
            empty={t('No recipe catalogs yet.')}
            hint={t('The recipe catalogs this box shows. General is on every box.')}
            keyOf={(catalog) => catalog.id}
            nameOf={(catalog) => catalog.name}
            // Held by id, as the server stores a box's catalogs; the list matches by name otherwise.
            storedAs={(catalog) => catalog.id}
            metaOf={(catalog) => `${catalog.recipeCount} ${catalog.recipeCount === 1 ? t('recipe') : t('recipes')}`}
            linkOf={(catalog) => `/admin/recipes?catalog=${catalog.id}`}
            granted={granted}
            onChange={(ids) => {
              setGranted(ids);
              changed();
            }}
          />
          <GrantList<Recipe>
            label={t('Recipes')}
            what="recipes"
            styles={GRANT_STYLES}
            catalogue={listed(recipes)}
            empty={t('No recipes yet.')}
            hint={t('Every recipe in the catalogs above, and what an agent meets of each here. Hide: not shown. Offer: found with orkbox_recipes when an agent looks - what every recipe does unless you say otherwise. Always: an agent that may use this box is told to read it before it opens a session, and is handed it when it does.')}
            keyOf={(recipe) => recipe.id}
            nameOf={(recipe) => recipe.name}
            storedAs={(recipe) => recipe.id}
            metaOf={(recipe) => (recipe.enabled ? recipe.catalogName : `${recipe.catalogName} · ${t('disabled')}`)}
            titleOf={(recipe) => recipe.description}
            linkOf={(recipe) => `/admin/recipes/${recipe.id}`}
            groupOf={(recipe) => recipe.catalogName}
            granted={offered}
            onChange={(ids) => {
              const wanted = new Set(ids);
              setHidden(inScope.filter((id) => !wanted.has(id)));
              // A recipe nobody is shown is not one to put in front of an agent.
              setAlways((held) => held.filter((id) => wanted.has(id)));
              changed();
            }}
            marked={always}
            onMark={(ids) => {
              setAlways(ids);
              changed();
            }}
            fixedOf={(recipe) =>
              granted.includes(recipe.catalogId)
                ? null
                : t('Its catalog, {catalog}, is not given to this box. Tick it under Catalogs above to use this recipe.').replace('{catalog}', recipe.catalogName)
            }
          />

          <div className={own.foot}>
            {saved && !dirty && <span className={own.sub}>{t('Saved')}</span>}
            <button type="button" className={styles.primaryButton} onClick={() => void save()} disabled={!dirty || saving} data-box-recipes-save="">
              {saving ? t('Saving…') : t('Save recipes')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
