import { useEffect, useRef, useState } from 'react';

import { fetchMarketRecipes, installMarketRecipe } from '../../api/recipes';
import type { MarketRecipe, Recipe, RecipeCatalog, RecipeRequirement } from '../../api/recipes';
import styles from '../../components/Dialog.module.css';
import { Markdown } from '../../components/Markdown';
import { t } from '../../i18n';
import own from './MarketRecipesDialog.module.css';

export interface MarketRecipesDialogProps {
  open: boolean;
  catalogs: RecipeCatalog[];
  /** The catalog to offer first: the one the page has open, else the default. */
  preferredCatalogId: string | null;
  onClose: () => void;
  onInstalled: (recipe: Recipe) => void;
  /** Update an installed copy; the page asks about local edits, as its cards do. */
  onUpdate: (recipeId: string) => Promise<void>;
}

/** An image, the internet, a tool - and anything newer said as it came, so a kind added on orknux.ai still reads. */
function requirement(one: RecipeRequirement): string {
  if (one.kind === 'image') return `${t('Image')}: ${one.value}`;
  if (one.kind === 'network' && one.value === 'internet') return t('Needs the internet');
  if (one.kind === 'tool') return `${t('Tool')}: ${one.value}`;
  return `${one.kind}: ${one.value}`;
}

/**
 * Recipes from orknux.ai: search what it offers, read one before taking it, and
 * install it into a catalog chosen here.
 *
 * The server asks orknux.ai every time - when this opens, as the search is
 * typed, on Try again - and keeps nothing, so a failure is said in words with
 * the reason the server gave and asked again rather than remembered. What is
 * installed is a copy: it stays editable, and the page offers Update on its
 * card when orknux.ai has a newer version.
 */
export function MarketRecipesDialog({ open, catalogs, preferredCatalogId, onClose, onInstalled, onUpdate }: MarketRecipesDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<MarketRecipe[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [catalogId, setCatalogId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      setQuery('');
      setFound(null);
      setFailure(null);
      setError(null);
      setChosen(null);
      setAttempt((n) => n + 1);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const preferred = catalogs.find((one) => one.id === preferredCatalogId) ?? catalogs.find((one) => one.isDefault) ?? catalogs[0];
    setCatalogId(preferred?.id ?? '');
  }, [open, catalogs, preferredCatalogId]);

  // Asked as the search is typed, a moment after the last key, so a word is one question rather than one per letter.
  useEffect(() => {
    if (!open || attempt === 0) return;
    let current = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      fetchMarketRecipes(query)
        .then((answer) => {
          if (!current) return;
          setFound(answer);
          setFailure(null);
          setChosen((held) => (answer.some((one) => one.slug === held) ? held : answer[0]?.slug ?? null));
        })
        .catch((cause: unknown) => {
          if (!current) return;
          setFound(null);
          setFailure(cause instanceof Error ? cause.message : t('Could not read orknux.ai.'));
        })
        .finally(() => {
          if (current) setLoading(false);
        });
    }, query === '' ? 0 : 300);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [open, query, attempt]);

  const recipe = found?.find((one) => one.slug === chosen) ?? null;

  async function work(job: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    } finally {
      setBusy(false);
    }
  }

  const install = (one: MarketRecipe) =>
    work(async () => {
      const made = await installMarketRecipe(one.slug, catalogId || undefined);
      onInstalled(made);
      setFound((held) =>
        held?.map((each) => (each.slug === one.slug ? { ...each, installed: { id: made.id, catalogName: made.catalogName, marketVersion: made.marketVersion } } : each)) ?? null,
      );
    });

  const update = (one: MarketRecipe) =>
    work(async () => {
      if (one.installed === null) return;
      await onUpdate(one.installed.id);
      setAttempt((n) => n + 1);
    });

  function action(one: MarketRecipe) {
    if (one.installed === null) {
      return (
        <button type="button" className={styles.filled} disabled={busy || catalogId === ''} onClick={() => void install(one)} data-market-install={one.slug}>
          {t('Install')}
        </button>
      );
    }
    if ((one.installed.marketVersion ?? 0) < one.version) {
      return (
        <button type="button" className={styles.ghost} disabled={busy} onClick={() => void update(one)} data-market-update={one.slug}>
          {`${t('Update to version')} ${one.version}`}
        </button>
      );
    }
    return (
      <span className={own.installed} data-market-installed={one.slug}>
        {t('Installed in')} {one.installed.catalogName}
      </span>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className={`${styles.dialog} ${own.dialog}`}
      onCancel={onClose}
      onClose={onClose}
      data-testid="market-recipes-dialog"
      aria-label={t('Official recipes from orknux.ai')}
    >
      <div className={`${styles.body} ${own.body}`}>
        <header className={styles.header}>
          <h2 className={styles.title}>{t('Official recipes from orknux.ai')}</h2>
        </header>
        <div className={own.controls}>
          <div className={`${styles.inputWrapper} ${own.search}`}>
            <input
              className={styles.input}
              type="search"
              placeholder={t('Search recipes on orknux.ai...')}
              aria-label={t('Search recipes on orknux.ai')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              data-market-search=""
            />
          </div>
          <label className={own.catalogPick}>
            <span className={styles.label}>{t('Install into')}</span>
            <span className={styles.inputWrapper}>
              <select
                className={`${styles.input} ${styles.select}`}
                value={catalogId}
                onChange={(event) => setCatalogId(event.target.value)}
                data-market-catalog=""
              >
                {catalogs.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.name}
                  </option>
                ))}
              </select>
            </span>
          </label>
        </div>

        {failure !== null ? (
          <div className={own.down} role="alert" data-market-down="">
            <p className={own.downLine}>{t('Recipes on orknux.ai cannot be reached right now.')}</p>
            <p className={own.downNote}>{t('Recipes already installed are copies and keep working.')}</p>
            <p className={own.downWhy}>{failure}</p>
            <button type="button" className={styles.ghost} disabled={loading} onClick={() => setAttempt((n) => n + 1)} data-market-retry="">
              {loading ? t('Trying…') : t('Try again')}
            </button>
          </div>
        ) : found === null ? (
          <p className={styles.dialogMessage}>{t('Loading…')}</p>
        ) : found.length === 0 ? (
          <p className={styles.dialogMessage}>{query.trim() === '' ? t('orknux.ai offers no recipes yet.') : t('No recipe on orknux.ai matches that.')}</p>
        ) : (
          <div className={own.split}>
            <ul className={own.list} data-market-list="">
              {found.map((one) => (
                <li key={one.slug}>
                  <button
                    type="button"
                    className={one.slug === chosen ? `${own.row} ${own.rowOn}` : own.row}
                    aria-current={one.slug === chosen ? 'true' : undefined}
                    onClick={() => setChosen(one.slug)}
                    data-market-recipe={one.slug}
                  >
                    <span className={own.rowTitle}>
                      {one.title}
                      {one.installed !== null && <span className={own.badge}>{t('Installed')}</span>}
                    </span>
                    <span className={own.rowSummary}>{one.summary}</span>
                    <span className={own.rowMeta}>
                      {one.author} · {t('version')} {one.version}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {recipe !== null && (
              <section className={own.preview} data-market-preview={recipe.slug}>
                <header className={own.previewHead}>
                  <div className={own.previewTitles}>
                    <h3 className={own.previewTitle}>{recipe.title}</h3>
                    <p className={own.rowMeta}>
                      {recipe.author} · {t('version')} {recipe.version} · <code>{recipe.slug}</code>
                    </p>
                  </div>
                  {action(recipe)}
                </header>
                {recipe.summary !== '' && <p className={own.previewSummary}>{recipe.summary}</p>}
                {recipe.tags.length > 0 && (
                  <ul className={own.chips} aria-label={t('Tags')}>
                    {recipe.tags.map((tag) => (
                      <li key={tag} className={own.tag}>
                        {tag}
                      </li>
                    ))}
                  </ul>
                )}
                {recipe.requires.length > 0 && (
                  <div className={own.requires} data-market-requires="">
                    <span className={styles.label}>{t('Requires')}</span>
                    <ul className={own.chips}>
                      {recipe.requires.map((one) => (
                        <li key={`${one.kind}:${one.value}`} className={own.requirement} title={one.note ?? undefined}>
                          {requirement(one)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className={own.text}>
                  <Markdown>{recipe.text}</Markdown>
                </div>
              </section>
            )}
          </div>
        )}

        {error !== null && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={onClose} disabled={busy}>
            {t('Close')}
          </button>
        </div>
      </div>
    </dialog>
  );
}
