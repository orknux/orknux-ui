import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { deleteRecipe, fetchRecipe, fetchRecipeCatalogs, setRecipeEnabled, updateRecipe } from '../../api/recipes';
import type { Recipe, RecipeCatalog } from '../../api/recipes';
import type { SessionUser } from '../../api/session';
import { timeAgo } from '../../api/tools';
import chevronDown12Icon from '../../assets/chevron-down-12.svg';
import fileTextIcon from '../../assets/file-text.svg';
import { AdminSidebar } from '../../components/AdminSidebar';
import { AppShell } from '../../components/AppShell';
import { BackLink } from '../../components/BackLink';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { Select } from '../../components/Select';
import { shellUser } from '../../session/user';
import { highlightMarkdown } from '../workspace/highlightMarkdown';
import styles from '../workspace/EditorPage.module.css';
import { t } from '../../i18n';

export interface AdminRecipePageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/**
 * One recipe, written as a skill is: markdown on the left, what it is called
 * and where it is kept on the right. No frontmatter is asked for - the name
 * and description are fields of their own, because a box shows them in an
 * agent's briefing and the text is only read when it is opened.
 */
export function AdminRecipePage({ session, onSignOut }: AdminRecipePageProps) {
  const { recipeId = '' } = useParams();
  const navigate = useNavigate();
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [catalogs, setCatalogs] = useState<RecipeCatalog[]>([]);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [catalogId, setCatalogId] = useState('');
  const [content, setContent] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const highlightRef = useRef<HTMLPreElement>(null);

  const highlighted = useMemo(
    () =>
      highlightMarkdown(content, {
        frontmatter: styles.mdFrontmatter,
        heading: styles.mdHeading,
        code: styles.mdCode,
        quote: styles.mdQuote,
        bullet: styles.mdBullet,
        link: styles.mdLink,
        bold: styles.mdBold,
        italic: styles.mdItalic,
      }),
    [content],
  );

  function apply(found: Recipe) {
    setRecipe(found);
    setName(found.name);
    setKey(found.key);
    setDescription(found.description ?? '');
    setCatalogId(found.catalogId);
    setContent(found.content);
  }

  useEffect(() => {
    let current = true;
    Promise.all([fetchRecipe(recipeId), fetchRecipeCatalogs()])
      .then(([found, held]) => {
        if (!current) return;
        if (found === null) {
          setLoadError(t('There is no such recipe.'));
          return;
        }
        apply(found);
        setCatalogs(held);
      })
      .catch((cause: unknown) => current && setLoadError(cause instanceof Error ? cause.message : t('Could not load the recipe.')));
    return () => {
      current = false;
    };
  }, [recipeId]);

  async function handleSave() {
    if (recipe === null || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      apply(await updateRecipe(recipe.id, { catalogId, name, key, description: description.trim() || null, content }));
      setSaved(true);
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : t('Could not save the recipe.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (recipe === null || !window.confirm(`Delete "${recipe.name}"?`)) return;
    try {
      await deleteRecipe(recipe.id);
      navigate(`/admin/recipes?catalog=${recipe.catalogId}`);
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : t('Could not delete the recipe.'));
    }
  }

  const changed = () => setSaved(false);

  return (
    <AppShell scrollContent title={recipe?.name} user={shellUser(session)} onSignOut={onSignOut} sidebar={<AdminSidebar active="boxes" />}>
      <header className={styles.headerBlock}>
        <p className={styles.breadcrumbs}>
          <BackLink to="/admin/recipes" label={t('Recipes')} />
          <Link className={styles.crumbLink} to="/admin/recipes">
            {t('Recipes')}
          </Link>
          <span className={styles.crumbSeparator}>/</span>
          <span className={styles.crumbCurrent}>{recipe?.name ?? '…'}</span>
        </p>
        <div className={styles.headerRow}>
          <div className={styles.titleGroup}>
            <h1 className={styles.pageTitle}>{recipe?.name ?? t('Recipe')}</h1>
            {recipe !== null && (
              <button
                type="button"
                className={recipe.enabled ? styles.activeBadge : styles.inactiveBadge}
                onClick={() => void setRecipeEnabled(recipe.id, !recipe.enabled).then(setRecipe)}
                title={recipe.enabled ? t('Disable this recipe') : t('Enable this recipe')}
              >
                {recipe.enabled ? t('Active') : t('Inactive')}
              </button>
            )}
          </div>
          <div className={styles.actions}>
            {saved && <span className={styles.savedInline}>{t('Saved')}</span>}
            <button type="button" className={styles.primaryButton} onClick={() => void handleSave()} disabled={saving || recipe === null} data-recipe-save="">
              {saving ? t('Saving…') : t('Save')}
            </button>
          </div>
        </div>
      </header>

      {loadError !== null ? (
        <p className={styles.loadError} role="alert">
          {loadError}
        </p>
      ) : recipe === null ? (
        <Loader />
      ) : (
        <>
          {saveError !== null && (
            <p className={styles.error} role="alert">
              {saveError}
            </p>
          )}
          <div className={styles.split}>
            <section className={styles.editorCard}>
              <header className={styles.editorHeader}>
                <span className={styles.editorTitle}>
                  <img src={fileTextIcon} alt="" width={16} height={16} />
                  {t('Recipe')}
                </span>
              </header>
              <div className={styles.proseStack}>
                <pre className={styles.proseHighlight} aria-hidden="true" ref={highlightRef}>
                  <code dangerouslySetInnerHTML={{ __html: highlighted }} />
                </pre>
                <textarea
                  className={styles.prose}
                  value={content}
                  spellCheck={false}
                  aria-label={t('Recipe text')}
                  placeholder={t('How work is done on this box: where the tools are, how a build runs, what to avoid.')}
                  onChange={(event) => {
                    setContent(event.target.value);
                    changed();
                  }}
                  onScroll={(event) => {
                    const { scrollTop, scrollLeft } = event.currentTarget;
                    if (highlightRef.current !== null) {
                      highlightRef.current.scrollTop = scrollTop;
                      highlightRef.current.scrollLeft = scrollLeft;
                    }
                  }}
                />
              </div>
              <footer className={`${styles.editorFooter} ${styles.editorFooterEnd}`}>
                {/*
                  A recipe is the installation's, so a token or a repository it
                  needs is a slot each agent fills from its own workspace.
                */}
                <span className={styles.caret} data-recipe-slot-hint="">
                  {'{{var:name}}'}
                  <FieldHint label={t('Recipe variables')}>
                    {t(
                      "Write {{var:name}} where something of a workspace's belongs - {{var:git_token}} in a push command, say. Each agent that uses this box chooses on its settings which variable fills it: a value is written in, and a secret is set as the environment variable $GIT_TOKEN on every command the agent runs, so the agent reads $GIT_TOKEN and never the token.",
                    )}
                  </FieldHint>
                </span>
                <span className={styles.caret}>{t('Markdown')}</span>
              </footer>
            </section>

            <aside className={styles.panel}>
              <div className={styles.panelSection}>
                <h2 className={styles.panelHeading}>{t('Recipe Details')}</h2>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="recipe-name">{t('Name')}</label>
                  <input id="recipe-name" className={styles.input} value={name} onChange={(event) => { setName(event.target.value); changed(); }} />
                </div>
                <div className={styles.field}>
                  <span className={styles.labelWithHint}>
                    <label className={styles.label} htmlFor="recipe-key">{t('ID')}</label>
                    <FieldHint label={t('ID')}>
                      {t('What an agent reads this recipe by with orkbox_recipe. Letters, underscores and hyphens only, and no two recipes share one.')}
                    </FieldHint>
                  </span>
                  <input id="recipe-key" className={`${styles.input} ${styles.inputMono}`} value={key} spellCheck={false} onChange={(event) => { setKey(event.target.value); changed(); }} />
                </div>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="recipe-catalog">{t('Catalog')}</label>
                  <div className={styles.selectWrapper}>
                    <Select id="recipe-catalog" className={styles.input} value={catalogId} onChange={(picked) => { setCatalogId(picked); changed(); }} chevron={false}>
                      {catalogs.map((catalog) => (
                        <option key={catalog.id} value={catalog.id}>
                          {catalog.name}
                        </option>
                      ))}
                    </Select>
                    <img src={chevronDown12Icon} alt="" width={12} height={12} />
                  </div>
                </div>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="recipe-description">{t('Description')}</label>
                  <textarea
                    id="recipe-description"
                    className={styles.textarea}
                    value={description}
                    onChange={(event) => { setDescription(event.target.value); changed(); }}
                    placeholder={t('What an agent reads to decide whether this is the recipe it needs.')}
                  />
                </div>
              </div>
              <div className={styles.metadata}>
                <span className={styles.metadataLabel}>{t('Last modified')}</span>
                <span className={styles.metadataValue}>
                  {timeAgo(recipe.lastModifiedAt)} by <span className={styles.metadataWho}>{recipe.lastModifiedBy}</span>
                </span>
              </div>
              <button type="button" className={styles.deleteButton} onClick={() => void handleDelete()}>
                {t('Delete')}
              </button>
            </aside>
          </div>
        </>
      )}
    </AppShell>
  );
}
