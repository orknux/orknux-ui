import { RecipeUsedBy } from './RecipeUsedBy';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { deleteRecipe, fetchRecipe, fetchRecipeCatalogs, fetchRecipes, parameterInput, revealRecipeSecret, setRecipeEnabled, updateRecipe } from '../../api/recipes';
import type { Recipe, RecipeBinding, RecipeCatalog, RecipeParameter } from '../../api/recipes';
import { BasedOnField, InheritedBindingsField, ParametersField } from './RecipeShapeFields';
import shape from './RecipeShapeFields.module.css';
import type { SessionUser } from '../../api/session';
import { timeAgo } from '../../api/tools';
import chevronDown12Icon from '../../assets/chevron-down-12.svg';
import fileTextIcon from '../../assets/file-text.svg';
import { AdminSidebar } from '../../components/AdminSidebar';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { AppShell } from '../../components/AppShell';
import { BackLink } from '../../components/BackLink';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { SaveBar } from '../../components/SaveBar';
import { Select } from '../../components/Select';
import { shellUser } from '../../session/user';
import { highlightMarkdown } from '../workspace/highlightMarkdown';
import { caretPoint, completingAt, highlightRecipe, offered, recipeTextProblems, written } from './recipeText';
import type { KnownParameter } from './recipeText';
import styles from '../workspace/EditorPage.module.css';
import { t, tf } from '../../i18n';

export interface AdminRecipePageProps {
  session: SessionUser;
  onSignOut?: () => void;
  /** One of a workspace's own recipes, under AI -> Boxes: moved only among its catalogs, and extending its own or the installation's. */
  workspaceId?: string;
}

/**
 * One recipe, written as a skill is: markdown on the left, what it is called
 * and where it is kept on the right. No frontmatter is asked for - the name
 * and description are fields of their own, because a box shows them in an
 * agent's briefing and the text is only read when it is opened.
 */
export function AdminRecipePage({ session, onSignOut, workspaceId }: AdminRecipePageProps) {
  const { recipeId = '' } = useParams();
  const scoped = workspaceId !== undefined && workspaceId !== '';
  const recipesBase = scoped ? `/workspace/${workspaceId}/boxes/recipes` : '/admin/recipes';
  const navigate = useNavigate();
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [catalogs, setCatalogs] = useState<RecipeCatalog[]>([]);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [catalogId, setCatalogId] = useState('');
  const [content, setContent] = useState('');
  const [all, setAll] = useState<Recipe[]>([]);
  const [extendsKey, setExtendsKey] = useState('');
  const [parameters, setParameters] = useState<RecipeParameter[]>([]);
  const [bindings, setBindings] = useState<RecipeBinding[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const highlightRef = useRef<HTMLPreElement>(null);
  const proseRef = useRef<HTMLTextAreaElement>(null);
  /** Where the caret goes once a completion's text is drawn. */
  const caretAfter = useRef<number | null>(null);
  /** The parameter list offered at the caret while one is being written, and which of it is picked. */
  const [completion, setCompletion] = useState<{ from: number; caret: number; choices: KnownParameter[]; picked: number; top: number; left: number } | null>(null);
  /*
   * The coloured copy follows the textarea's scroll after every change too,
   * not only on its scroll event: text taken out shortens the textarea, the
   * browser pulls its scroll back to fit, and no scroll event says so - the
   * copy stayed where it was and every row was drawn above its caret.
   */
  function followProse() {
    const prose = proseRef.current;
    const copy = highlightRef.current;
    if (prose === null || copy === null) return;
    copy.scrollTop = prose.scrollTop;
    copy.scrollLeft = prose.scrollLeft;
  }
  useLayoutEffect(() => {
    followProse();
    // And once more on the next frame: the browser scrolls the textarea to keep
    // the caret in view after the change is drawn, and its scroll event can
    // arrive after somebody has already read the screen.
    const next = requestAnimationFrame(followProse);
    return () => cancelAnimationFrame(next);
  });

  /** What the text may name: this recipe's parameters and those declared up its chain. */
  const known = useMemo<KnownParameter[]>(() => {
    const held = new Map<string, KnownParameter>();
    for (const one of parameters) if (one.name.trim() !== '') held.set(one.name, { name: one.name, kind: one.kind, label: one.label });
    for (const one of recipe?.chainParameters ?? []) {
      if (!one.implicit && !held.has(one.parameter.name)) {
        held.set(one.parameter.name, { name: one.parameter.name, kind: one.parameter.kind, label: one.parameter.label });
      }
    }
    return [...held.values()];
  }, [parameters, recipe]);

  const problems = useMemo(() => recipeTextProblems(content, known), [content, known]);

  /** The text coloured as Markdown, its parameters coloured on top, drawn under the textarea. */
  const highlighted = useMemo(
    () =>
      highlightRecipe(
        content,
        known,
        (text) =>
          highlightMarkdown(text, {
            frontmatter: styles.mdFrontmatter,
            heading: styles.mdHeading,
            code: styles.mdCode,
            quote: styles.mdQuote,
            bullet: styles.mdBullet,
            link: styles.mdLink,
            bold: styles.mdBold,
            italic: styles.mdItalic,
          }),
        { known: shape.paramKnown, unknown: shape.paramUnknown, problem: shape.paramProblem },
        new Set(problems.map((one) => one.start)),
      ),
    [content, known, problems],
  );

  /**
   * Takes the editor to a problem: selected, and scrolled to a third of the
   * way down. Selecting alone did not scroll a textarea that had not had the
   * focus, and "Line 74" named a line nobody could count - the text wraps.
   */
  function goTo(problem: { start: number; end: number }) {
    const area = proseRef.current;
    if (area === null) return;
    area.focus({ preventScroll: true });
    area.setSelectionRange(problem.start, problem.end);
    const point = caretPoint(area, problem.start);
    area.scrollTop = Math.max(0, area.scrollTop + point.top - area.clientHeight / 3);
    followProse();
  }

  /** Opens, narrows or closes the list at the caret, after a change or a move. */
  function complete(area: HTMLTextAreaElement) {
    const caret = area.selectionStart;
    const at = area.selectionEnd === caret ? completingAt(area.value, caret) : null;
    const choices = at === null ? [] : offered(known, at.typed);
    if (at === null || choices.length === 0) {
      setCompletion(null);
      return;
    }
    const point = caretPoint(area, caret);
    setCompletion((held) => ({
      from: at.from,
      caret,
      choices,
      picked: held !== null && held.from === at.from ? Math.min(held.picked, choices.length - 1) : 0,
      top: point.top + point.height,
      left: point.left,
    }));
  }

  function choose(choice: KnownParameter) {
    if (completion === null) return;
    const after = content.slice(completion.caret);
    // A closing already there is the one this writes.
    const rest = choice.kind === 'SECRET' ? after : after.replace(/^[A-Za-z0-9_]*\s*\}\}/, '');
    const put = written(choice);
    const next = content.slice(0, completion.from) + put + rest;
    setContent(next);
    changed();
    setCompletion(null);
    // Put in the same commit as the text: a frame later, keys typed meanwhile landed before it.
    caretAfter.current = completion.from + put.length;
  }

  useLayoutEffect(() => {
    const at = caretAfter.current;
    const area = proseRef.current;
    if (at === null || area === null) return;
    caretAfter.current = null;
    area.focus();
    area.setSelectionRange(at, at);
  }, [content]);

  function apply(found: Recipe) {
    setRecipe(found);
    setName(found.name);
    setKey(found.key);
    setDescription(found.description ?? '');
    setCatalogId(found.catalogId);
    setContent(found.content);
    setExtendsKey(found.extendsKey ?? '');
    setParameters(found.parameters ?? []);
    setBindings(found.bindings ?? []);
  }

  useEffect(() => {
    let current = true;
    Promise.all([
      fetchRecipe(recipeId),
      fetchRecipeCatalogs(scoped ? { workspaceId } : {}),
      // What it may extend: a workspace's recipe its own or the installation's, the installation's only its own.
      fetchRecipes(undefined, scoped ? { workspaceId, withInstallation: true } : {}),
    ])
      .then(([found, held, every]) => {
        if (current) setAll(every);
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
  }, [recipeId, scoped, workspaceId]);

  async function handleSave() {
    if (recipe === null || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      apply(
        await updateRecipe(recipe.id, {
          catalogId,
          name,
          key,
          description: description.trim() || null,
          content,
          extendsKey,
          parameters: parameters.map(parameterInput),
          // A value given and then emptied is no value: the parameter stays open.
          bindings: bindings.filter((one) => (one.value ?? '') !== '' || ((one.catalog ?? '') !== '' && (one.variable ?? '') !== '')),
        }),
      );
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
      navigate(`${recipesBase}?catalog=${recipe.catalogId}`);
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : t('Could not delete the recipe.'));
    }
  }

  const changed = () => setSaved(false);

  return (
    <AppShell scrollContent title={recipe?.name} user={shellUser(session)} onSignOut={onSignOut} sidebar={scoped ? <WorkspaceSidebar workspaceId={workspaceId} /> : <AdminSidebar active="boxes" />}>
      <header className={styles.headerBlock}>
        <p className={styles.breadcrumbs}>
          <BackLink to={recipesBase} label={t('Recipes')} />
          <Link className={styles.crumbLink} to={recipesBase}>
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
              {/*
                What it inherits, read whole as an agent reads it, above its
                own text and not editable here: it is the parent's, and is
                changed there.
              */}
              {recipe.inheritedText !== null && recipe.inheritedText !== undefined && (
                <details className={shape.inherited} open data-recipe-inherited="">
                  <summary className={shape.inheritedHead}>{`${t('Inherited from')} ${recipe.extendsName ?? ''}`}</summary>
                  <pre className={shape.inheritedText}>{recipe.inheritedText}</pre>
                </details>
              )}
              <div className={styles.proseStack}>
                <pre className={styles.proseHighlight} aria-hidden="true" ref={highlightRef}>
                  <code dangerouslySetInnerHTML={{ __html: highlighted }} />
                </pre>
                <textarea
                  ref={proseRef}
                  className={styles.prose}
                  value={content}
                  spellCheck={false}
                  aria-label={t('Recipe text')}
                  placeholder={t('How work is done on this box: where the tools are, how a build runs, what to avoid.')}
                  onChange={(event) => {
                    setContent(event.target.value);
                    changed();
                    complete(event.currentTarget);
                  }}
                  onKeyDown={(event) => {
                    if (completion === null) return;
                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                      event.preventDefault();
                      const step = event.key === 'ArrowDown' ? 1 : -1;
                      setCompletion({ ...completion, picked: (completion.picked + step + completion.choices.length) % completion.choices.length });
                    } else if (event.key === 'Enter' || event.key === 'Tab') {
                      event.preventDefault();
                      choose(completion.choices[completion.picked]);
                    } else if (event.key === 'Escape') {
                      // Only the list: Escape on the page around it is somebody else's.
                      event.preventDefault();
                      event.stopPropagation();
                      setCompletion(null);
                    }
                  }}
                  onBlur={() => setCompletion(null)}
                  // Moving the caret scrolls too, without a change of text.
                  onSelect={(event) => {
                    followProse();
                    if (completion !== null && event.currentTarget.selectionStart !== completion.caret) complete(event.currentTarget);
                  }}
                  onScroll={(event) => {
                    const { scrollTop, scrollLeft } = event.currentTarget;
                    if (highlightRef.current !== null) {
                      highlightRef.current.scrollTop = scrollTop;
                      highlightRef.current.scrollLeft = scrollLeft;
                    }
                  }}
                />
                {completion !== null && (
                  <ul
                    className={shape.completion}
                    role="listbox"
                    aria-label={t('Recipe parameters')}
                    style={{ top: completion.top, left: completion.left }}
                    data-recipe-completion=""
                  >
                    {completion.choices.map((choice, index) => (
                      <li
                        key={choice.name}
                        role="option"
                        aria-selected={index === completion.picked}
                        className={index === completion.picked ? `${shape.completionRow} ${shape.completionPicked}` : shape.completionRow}
                        // Before the textarea's blur, which would close the list under the press.
                        onMouseDown={(event) => {
                          event.preventDefault();
                          choose(choice);
                        }}
                        data-recipe-completion-option={choice.name}
                      >
                        <code>{written(choice)}</code>
                        {choice.label !== null && choice.label !== '' && <span className={shape.completionLabel}>{choice.label}</span>}
                        {choice.kind === 'SECRET' && <span className={shape.completionLabel}>{t('secret')}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {problems.length > 0 && (
                <ul className={shape.problems} data-recipe-text-problems="">
                  {problems.map((problem) => (
                    <li key={`${problem.start}-${problem.message}`} className={problem.severity === 'error' ? shape.problemError : shape.problemWarning}>
                      <button
                        type="button"
                        className={shape.problemGo}
                        onClick={() => goTo(problem)}
                        title={tf('Line {line}', { line: problem.line })}
                        data-recipe-text-problem={problem.severity}
                      >
                        {problem.text.length > 60 ? `${problem.text.slice(0, 59)}…` : problem.text}
                      </button>
                      <span>{problem.message}</span>
                    </li>
                  ))}
                </ul>
              )}
              <footer className={`${styles.editorFooter} ${styles.editorFooterEnd}`}>
                {/*
                  A recipe is the installation's, so a token or a repository it
                  needs is a slot each agent fills from its own workspace.
                */}
                <span className={`${styles.caret} ${shape.slotHint}`} data-recipe-slot-hint="">
                  {'{{param:name}}'}
                  <FieldHint label={t('Recipe parameters')}>
                    {t(
                      "Write {{param:name}} where something of a workspace's belongs - {{param:git_token}} in a push command, say - naming one of the recipe's Parameters. Each agent that uses this box chooses on its settings what fills it: a value is written in, and a secret is set as the environment variable $GIT_TOKEN on every command the agent runs, so the agent reads $GIT_TOKEN and never the token.",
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
                <BasedOnField
                  recipe={recipe}
                  all={all}
                  value={extendsKey}
                  onChange={(key) => {
                    setExtendsKey(key);
                    // What was given to one parent's parameters means nothing to another's.
                    setBindings(key === (recipe.extendsKey ?? '') ? (recipe.bindings ?? []) : []);
                    changed();
                  }}
                  styles={styles}
                />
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
              <div className={styles.panelSection}>
                <ParametersField
                  value={parameters}
                  onReveal={(name) => revealRecipeSecret(recipe.id, name)}
                  onChange={(next) => {
                    setParameters(next);
                    changed();
                  }}
                  styles={styles}
                />
                {(recipe.extendsKey ?? '') === extendsKey ? (
                  <InheritedBindingsField
                    recipe={recipe}
                    value={bindings}
                    onChange={(next) => {
                      setBindings(next);
                      changed();
                    }}
                    styles={styles}
                  />
                ) : (
                  extendsKey !== '' && <p className={shape.note}>{t('Save to give values to what the recipe it extends asks for.')}</p>
                )}
              </div>
              <div className={styles.panelSection}>
                <RecipeUsedBy uses={recipe.usedBy ?? []} workspaceId={scoped ? workspaceId : null} />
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
      {/* Save floats at the foot of the window, in view wherever the recipe has been scrolled to, as on every editor. */}
      <SaveBar>
        {saved && <span className={styles.savedInline}>{t('Saved')}</span>}
        <button type="button" className={styles.primaryButton} onClick={() => void handleSave()} disabled={saving || recipe === null} data-recipe-save="">
          {saving ? t('Saving…') : t('Save')}
        </button>
      </SaveBar>
    </AppShell>
  );
}
