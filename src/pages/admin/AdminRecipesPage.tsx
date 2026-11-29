import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  createRecipe,
  createRecipeCatalog,
  deleteRecipe,
  deleteRecipeCatalog,
  fetchRecipeCatalogs,
  fetchRecipes,
  renameRecipeCatalog,
  setRecipeEnabled,
} from '../../api/recipes';
import type { Recipe, RecipeCatalog } from '../../api/recipes';
import type { SessionUser } from '../../api/session';
import { timeAgo } from '../../api/tools';
import folderOpenIcon from '../../assets/folder-open.svg';
import folderIcon from '../../assets/folder.svg';
import penIcon from '../../assets/pen.svg';
import plusIcon from '../../assets/plus.svg';
import searchIcon from '../../assets/search.svg';
import toggleOffIcon from '../../assets/toggle-off.svg';
import toggleOnIcon from '../../assets/toggle-on.svg';
import trashIcon from '../../assets/trash-grey.svg';
import { AdminSidebar } from '../../components/AdminSidebar';
import { AppShell } from '../../components/AppShell';
import { CatalogNameDialog } from '../../components/CatalogNameDialog';
import { Highlighted } from '../../components/Highlighted';
import { Loader } from '../../components/Loader';
import { NameDialog } from '../../components/NameDialog';
import { excerptAround, firstMatch, termsOf } from '../../components/searchMatches';
import { shellUser } from '../../session/user';
import styles from '../workspace/WorkspaceMemoryPage.module.css';
import boxStyles from './AdminBoxesPage.module.css';
import tabStyles from './BoxesTabs.module.css';
import { BoxesTabs } from './BoxesTabs';
import { FieldHint } from '../../components/FieldHint';
import { t } from '../../i18n';

export interface AdminRecipesPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/** Every word of the search in its name, id, description or text. */
function matches(recipe: Recipe, terms: readonly string[]): boolean {
  const all = `${recipe.name}\n${recipe.key}\n${recipe.description ?? ''}\n${recipe.content}`.toLowerCase();
  return terms.every((term) => all.includes(term));
}

/**
 * The recipes: skills bound to boxes rather than agents.
 *
 * The skills page's shape and stylesheet - catalogs on the left, what is in the
 * selected one on the right, one search above them reading every catalog - for
 * the same question about a different thing. What a recipe is *for* is said on
 * the box: a box grants catalogs and marks each recipe Always, Offer or Hide,
 * on its own page.
 */
export function AdminRecipesPage({ session, onSignOut }: AdminRecipesPageProps) {
  const navigate = useNavigate();
  const [addressed] = useSearchParams();
  const [catalogs, setCatalogs] = useState<RecipeCatalog[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [recipes, setRecipes] = useState<Recipe[] | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [naming, setNaming] = useState<{ mode: 'new' } | { mode: 'rename'; id: string; name: string } | null>(null);

  const terms = termsOf(search);
  const searching = terms.length > 0;
  const current = catalogs?.find((one) => one.id === selected) ?? null;

  const loadCatalogs = useCallback(async (keep?: string) => {
    const found = await fetchRecipeCatalogs();
    setCatalogs(found);
    setSelected((held) => {
      const wanted = keep ?? held ?? addressed.get('catalog');
      return found.find((one) => one.id === wanted)?.id ?? found[0]?.id ?? null;
    });
  }, [addressed]);

  // Every recipe, read once: a search reads them all, and a catalog is a filter of them.
  const loadRecipes = useCallback(async () => setRecipes(await fetchRecipes()), []);

  useEffect(() => {
    Promise.all([loadCatalogs(), loadRecipes()]).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : t('Could not load the recipes.')),
    );
  }, [loadCatalogs, loadRecipes]);

  async function guard(work: () => Promise<unknown>) {
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    }
  }

  async function submitCatalogName(name: string) {
    if (naming === null) return;
    if (naming.mode === 'rename') {
      if (name !== naming.name) await renameRecipeCatalog(naming.id, name);
      await loadCatalogs(naming.id);
    } else {
      const made = await createRecipeCatalog(name);
      await loadCatalogs(made.id);
    }
    setNaming(null);
  }

  async function handleDeleteCatalog() {
    if (current === null) return;
    const warning =
      current.recipeCount === 0
        ? `Delete ${current.name}?`
        : `Delete ${current.name} and the ${current.recipeCount} ${current.recipeCount === 1 ? 'recipe' : 'recipes'} in it?`;
    if (!window.confirm(warning)) return;
    await guard(async () => {
      await deleteRecipeCatalog(current.id);
      await Promise.all([loadCatalogs(), loadRecipes()]);
    });
  }

  const inCatalog = (catalogId: string) => (recipes ?? []).filter((one) => one.catalogId === catalogId);
  const found = searching ? (recipes ?? []).filter((one) => matches(one, terms)) : [];
  const showing = searching ? found : current === null ? [] : inCatalog(current.id);

  function card(recipe: Recipe) {
    // The text is not on the card, so a recipe found only by it says where.
    const drawn = `${recipe.name} ${recipe.key} ${recipe.description ?? ''}`;
    const excerpt = searching && firstMatch(drawn, terms) === -1 ? excerptAround(recipe.content, terms) : null;
    return (
      <article key={recipe.id} className={styles.card} data-recipe-card={recipe.name}>
        <header className={styles.cardHeader}>
          <h2 className={styles.cardTitle}>
            <Link className={styles.cardTitleLink} to={`/admin/recipes/${recipe.id}`}>
              <Highlighted text={recipe.name} terms={terms} />
            </Link>{' '}
            <code className={styles.cardKey}>
              <Highlighted text={recipe.key} terms={terms} />
            </code>
          </h2>
          <div className={styles.cardActions}>
            <button
              type="button"
              className={styles.iconButton}
              role="switch"
              aria-checked={recipe.enabled}
              aria-label={`${recipe.enabled ? 'Disable' : 'Enable'} ${recipe.name}`}
              title={recipe.enabled ? t('Disable') : t('Enable')}
              onClick={() =>
                void guard(async () => {
                  await setRecipeEnabled(recipe.id, !recipe.enabled);
                  await loadRecipes();
                })
              }
            >
              <img src={recipe.enabled ? toggleOnIcon : toggleOffIcon} alt="" width={36} height={20} data-keeps-colour />
            </button>
            <Link className={styles.iconButton} to={`/admin/recipes/${recipe.id}`} aria-label={`Edit ${recipe.name}`} title={t('Edit')}>
              <img src={penIcon} alt="" width={14} height={14} />
            </Link>
            <button
              type="button"
              className={styles.iconButton}
              aria-label={`Delete ${recipe.name}`}
              title={t('Delete')}
              onClick={() => {
                if (!window.confirm(`Delete "${recipe.name}"?`)) return;
                void guard(async () => {
                  await deleteRecipe(recipe.id);
                  await Promise.all([loadRecipes(), loadCatalogs(selected ?? undefined)]);
                });
              }}
            >
              <img src={trashIcon} alt="" width={14} height={14} />
            </button>
          </div>
        </header>
        {recipe.description !== null && (
          <p className={styles.statsText}>
            <Highlighted text={recipe.description} terms={terms} />
          </p>
        )}
        {excerpt !== null && (
          <p className={styles.statsText} data-recipe-excerpt="">
            <Highlighted text={excerpt} terms={terms} />
          </p>
        )}
        <p className={styles.statsText}>
          {searching && `${recipe.catalogName} · `}
          {t('Changed')} {timeAgo(recipe.lastModifiedAt)} · {recipe.lastModifiedBy}
        </p>
      </article>
    );
  }

  return (
    <AppShell user={shellUser(session)} onSignOut={onSignOut} sidebar={<AdminSidebar active="boxes" />}>
      {/* The Boxes page's heading and tabs: Recipes is that page's second tab. */}
      <div className={tabStyles.recipesHead}>
        <header className={boxStyles.titleBar}>
          <div className={boxStyles.titleBlock}>
            <h1 className={boxStyles.title}>
              <span className={boxStyles.titleWithHint}>
                {t('Boxes')}
                <FieldHint label={t('Boxes')}>
                  {t('A box is a sandbox an agent opens a session in, with a filesystem and commands. The local box runs inside this server and is switched in Admin Settings; a remote box is another Orkbox reached by its address and API token. An agent is granted boxes by label on its page.')}
                </FieldHint>
              </span>
            </h1>
            <p className={boxStyles.subtitle}>{t('Sandboxes agents can run commands in.')}</p>
          </div>
        </header>
        <BoxesTabs current="recipes" />
        {/* Said on the page rather than behind a (?): it is what the tab is, and the first thing to read on it. */}
        <p className={tabStyles.tabIntro} data-recipes-intro="">
          {t('A recipe is how something is done on a box - start Docker, reach the registry mirror, run the tests - written once and handed to every agent that opens a session there. Recipes live in catalogs; a box is given catalogs on its own page, and marks each recipe Always (read before the session opens), Offer (found with orkbox_recipes when needed) or Hide. General is on every box and cannot be deleted.')}
        </p>
      </div>
      <div className={`${styles.split} ${tabStyles.splitUnder}`}>
        <aside className={`${styles.catalogs} ${tabStyles.railUnder}`}>
          <header className={styles.catalogsHeader}>
            <p className={styles.catalogsTitle}>{t('RECIPE CATALOGS')}</p>
            <button
              type="button"
              className={styles.newCatalog}
              onClick={() => setNaming({ mode: 'new' })}
              aria-label={t('New catalog')}
              title={t('New catalog')}
            >
              <img src={plusIcon} alt="" width={10} height={10} />
            </button>
          </header>
          <div className={styles.railSearch}>
            <img src={searchIcon} alt="" width={14} height={14} />
            <input
              className={styles.searchInput}
              type="search"
              placeholder={t('Search recipes...')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={t('Search recipes')}
              data-recipe-search=""
            />
          </div>
          <div className={styles.catalogsList}>
            {catalogs === null && <p className={styles.sidebarNote}><Loader /></p>}
            {catalogs?.length === 0 && <p className={styles.sidebarNote}>{t('No catalogs yet.')}</p>}
            {catalogs?.map((catalog) => {
              const open = catalog.id === selected && !searching;
              const hits = searching ? found.filter((one) => one.catalogId === catalog.id).length : undefined;
              return (
                <button
                  key={catalog.id}
                  type="button"
                  className={`${open ? styles.catalogCurrent : styles.catalog}${hits === 0 ? ` ${styles.catalogDim}` : ''}`}
                  onClick={() => {
                    setSelected(catalog.id);
                    setSearch('');
                  }}
                  aria-current={open ? 'true' : undefined}
                  data-catalog-row={catalog.name}
                >
                  <img src={open ? folderOpenIcon : folderIcon} alt="" width={14} height={14} />
                  <span className={styles.catalogName}>{catalog.name}</span>
                  <span className={open ? styles.countCurrent : styles.count}>{hits ?? catalog.recipeCount}</span>
                </button>
              );
            })}
          </div>
        </aside>

        <section className={`${styles.panel} ${tabStyles.panelUnder}`}>
          {error !== null && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}

          {searching ? (
            <>
              <header className={styles.catalogHeader}>
                <h1 className={styles.catalogHeading}>{t('All catalogs')}</h1>
              </header>
              <div className={styles.rule} />
              <div className={styles.cards}>
                {found.length === 0 && <p className={styles.empty}>{t('Nothing anywhere matches that.')}</p>}
                {found.map(card)}
              </div>
            </>
          ) : current === null ? (
            <p className={styles.empty}>
              {catalogs?.length === 0
                ? t('Add a catalog to start writing recipes. A box shows the catalogs it is given on its own page.')
                : t('Choose a catalog to see what is in it.')}
            </p>
          ) : (
            <>
              <header className={styles.catalogHeader}>
                <h1 className={styles.catalogHeading}>{current.name}</h1>
                <div className={styles.catalogActions}>
                  <button
                    type="button"
                    className={styles.iconButton}
                    onClick={() => setNaming({ mode: 'rename', id: current.id, name: current.name })}
                    aria-label={`Rename ${current.name}`}
                    title={t('Rename')}
                  >
                    <img src={penIcon} alt="" width={14} height={14} />
                  </button>
                  {/* The default catalog every box starts with has no Delete, as a workspace's default memory catalog has none; the server refuses it too. */}
                  {!current.isDefault && (
                    <button
                      type="button"
                      className={styles.iconButton}
                      onClick={() => void handleDeleteCatalog()}
                      aria-label={`Delete ${current.name}`}
                      title={t('Delete')}
                    >
                      <img src={trashIcon} alt="" width={14} height={14} />
                    </button>
                  )}
                </div>
              </header>
              <div className={styles.rule} />
              <div className={styles.toolbar}>
                <button type="button" className={styles.addMemory} onClick={() => setCreating(true)}>
                  {t('+ Add Recipe')}
                </button>
              </div>
              {/* Only the case worth saying: which boxes show it is on each box's own page. */}
              {current.grantedTo.length === 0 && (
                <div className={styles.stats}>
                  <p className={styles.statsText} data-recipe-granted="">
                    {t('No box shows this catalog yet: give it to one on the box’s page.')}
                  </p>
                </div>
              )}
              <div className={styles.cards}>
                {recipes === null && <Loader />}
                {recipes !== null && showing.length === 0 && <p className={styles.empty}>{t('No recipes in this catalog yet.')}</p>}
                {showing.map(card)}
              </div>
            </>
          )}
        </section>
      </div>

      <NameDialog
        open={creating}
        title={t('Create Recipe')}
        message={t('A recipe is markdown telling an agent how work is done on a box.')}
        nameLabel="Name"
        namePlaceholder="Testcontainers on this box"
        descriptionPlaceholder={t('How Docker is started here before a test run')}
        submitLabel={t('Create Recipe')}
        onClose={() => setCreating(false)}
        onSubmit={async (name, description) => {
          if (current === null) return;
          const made = await createRecipe({ catalogId: current.id, name, description: description || undefined, content: '' });
          navigate(`/admin/recipes/${made.id}`);
        }}
      />

      <CatalogNameDialog
        open={naming !== null}
        title={naming?.mode === 'rename' ? t('Rename the catalog') : t('Name the catalog')}
        message={t('A catalog is the set of recipes a box is given at once.')}
        submitLabel={naming?.mode === 'rename' ? t('Rename') : t('Create')}
        initialName={naming?.mode === 'rename' ? naming.name : ''}
        onClose={() => setNaming(null)}
        onSubmit={submitCatalogName}
      />
    </AppShell>
  );
}
