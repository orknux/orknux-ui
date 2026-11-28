import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchBoxRecipeGrants, fetchRecipeCatalogs, fetchRecipes, saveBoxRecipeGrants } from '../../api/recipes';
import type { Recipe, RecipeCatalog, RecipeVisibility } from '../../api/recipes';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import own from './BoxRecipesCard.module.css';
import { t } from '../../i18n';

export interface BoxRecipesCardProps {
  boxId: string;
  /** The box page's stylesheet, so the card is one of its cards. */
  styles: Record<string, string>;
}

const NEXT: Record<RecipeVisibility, RecipeVisibility> = { OFFER: 'ALWAYS', ALWAYS: 'HIDE', HIDE: 'OFFER' };
const LABEL: Record<RecipeVisibility, string> = { OFFER: 'Offer', ALWAYS: 'Always', HIDE: 'Hide' };
const CLASS: Record<RecipeVisibility, string> = { OFFER: own.stateOffer, ALWAYS: own.stateAlways, HIDE: own.stateHide };

/**
 * What a box shows of the recipes: the catalogs it is given, and each recipe in
 * them at Always, Offer or Hide - the marks an agent's skills take, meaning the
 * same here. Always is put in front of an agent before it opens a session on
 * this box and handed over when it does; Offer is found with orkbox_recipes;
 * Hide is not shown at all. A recipe left alone is Offer, so one added to a
 * catalog later arrives there.
 */
export function BoxRecipesCard({ boxId, styles }: BoxRecipesCardProps) {
  const [catalogs, setCatalogs] = useState<RecipeCatalog[] | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [granted, setGranted] = useState<string[]>([]);
  const [marks, setMarks] = useState<Record<string, RecipeVisibility>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    const [allCatalogs, allRecipes, grants] = await Promise.all([fetchRecipeCatalogs(), fetchRecipes(), fetchBoxRecipeGrants(boxId)]);
    setCatalogs(allCatalogs);
    setRecipes(allRecipes);
    setGranted(grants.catalogIds);
    setMarks(Object.fromEntries(grants.recipes.filter((one) => one.visibility !== 'OFFER').map((one) => [one.recipe.id, one.visibility])));
    setDirty(false);
  }, [boxId]);

  useEffect(() => {
    load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not load the recipes.')));
  }, [load]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const inScope = recipes.filter((one) => granted.includes(one.catalogId)).map((one) => one.id);
      await saveBoxRecipeGrants(
        boxId,
        granted,
        inScope.filter((id) => marks[id] === 'ALWAYS'),
        inScope.filter((id) => marks[id] === 'HIDE'),
      );
      await load();
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the recipes.'));
    } finally {
      setSaving(false);
    }
  }

  const shown = recipes.filter((one) => granted.includes(one.catalogId));

  return (
    <section className={styles.card} data-box-recipes="">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle}>
          {t('Recipes')}{' '}
          <FieldHint label={t('Recipes')}>
            {t('Recipes are skills bound to this box rather than to an agent: how work is done here. Give the box catalogs, then mark each recipe. Always: every agent that may use this box is told to read it before opening a session, and is handed it when it does. Offer: found with orkbox_recipes when an agent looks. Hide: not shown.')}
          </FieldHint>
        </h2>
        <Link className={styles.secondaryButton} to="/admin/recipes">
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
          <p className={own.heading}>{t('Catalogs')}</p>
          <ul className={own.list}>
            {catalogs.map((catalog) => (
              <li key={catalog.id} className={own.row} data-recipe-catalog={catalog.name}>
                <input
                  id={`recipe-catalog-${catalog.id}`}
                  type="checkbox"
                  checked={granted.includes(catalog.id)}
                  onChange={(event) => {
                    setGranted((held) => (event.target.checked ? [...held, catalog.id] : held.filter((one) => one !== catalog.id)));
                    setDirty(true);
                    setSaved(false);
                  }}
                />
                <label className={own.name} htmlFor={`recipe-catalog-${catalog.id}`}>
                  {catalog.name}
                </label>
                <span className={own.sub}>
                  {catalog.recipeCount} {catalog.recipeCount === 1 ? t('recipe') : t('recipes')}
                </span>
              </li>
            ))}
          </ul>

          {shown.length > 0 && (
            <>
              <p className={own.heading}>{t('What an agent meets here')}</p>
              <ul className={own.list}>
                {shown.map((recipe) => {
                  const state = marks[recipe.id] ?? 'OFFER';
                  return (
                    <li key={recipe.id} className={own.row} data-recipe-row={recipe.name}>
                      <button
                        type="button"
                        className={`${own.state} ${CLASS[state]}`}
                        data-recipe-state={state.toLowerCase()}
                        title={t('Press to change: Offer, Always, Hide')}
                        onClick={() => {
                          setMarks((held) => {
                            const next = NEXT[state];
                            const copy = { ...held };
                            if (next === 'OFFER') delete copy[recipe.id];
                            else copy[recipe.id] = next;
                            return copy;
                          });
                          setDirty(true);
                          setSaved(false);
                        }}
                      >
                        {t(LABEL[state])}
                      </button>
                      <Link className={own.name} to={`/admin/recipes/${recipe.id}`}>
                        {recipe.name}
                      </Link>
                      <span className={own.sub}>
                        {recipe.catalogName}
                        {!recipe.enabled && ` · ${t('disabled')}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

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
