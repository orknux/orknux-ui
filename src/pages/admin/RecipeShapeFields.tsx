import { useState } from 'react';
import type { Recipe, RecipeBinding, RecipeParameter, RecipeParameterKind } from '../../api/recipes';
import { RevealToggle } from '../../components/RevealToggle';
import { FieldHint } from '../../components/FieldHint';
import { Select } from '../../components/Select';
import { t, tf } from '../../i18n';
import own from './RecipeShapeFields.module.css';

/*
 * What a recipe extends, what it asks for, and what it gives the recipe it
 * extends - the parts of a recipe that are not its text. The recipe page's
 * side panel draws them under its details; see RecipeChain.kt on the server
 * for what they mean to an agent.
 */

export interface BasedOnFieldProps {
  recipe: Recipe;
  /** Every recipe, for the picker; the recipe itself and those extending it are left out, which the server refuses anyway. */
  all: Recipe[];
  value: string;
  onChange: (key: string) => void;
  styles: Record<string, string>;
}

/** Based on: the recipe this one extends, read whole above its own text. */
export function BasedOnField({ recipe, all, value, onChange, styles }: BasedOnFieldProps) {
  const children = new Set(recipe.children ?? []);
  const offered = all.filter((one) => one.id !== recipe.id && !children.has(one.name));
  return (
    <div className={styles.field}>
      <span className={styles.labelWithHint}>
        <label className={styles.label} htmlFor="recipe-based-on">
          {t('Based on')}
        </label>
        <FieldHint label={t('Based on')}>
          {t('A recipe this one extends. An agent reads that recipe whole - as it is now, so a change to it reaches this one - then this one under its name. Its parameters are this recipe’s too, and this recipe can give them values.')}
        </FieldHint>
      </span>
      <Select id="recipe-based-on" className={styles.input} value={value} onChange={onChange} data-recipe-based-on="">
        <option value="">{t('Nothing - a recipe of its own')}</option>
        {offered.map((one) => (
          <option key={one.id} value={one.key}>
            {one.name}
          </option>
        ))}
      </Select>
      {(recipe.children ?? []).length > 0 && (
        <span className={own.note}>{tf('Extended by {names}', { names: (recipe.children ?? []).join(', ') })}</span>
      )}
    </div>
  );
}

export interface ParametersFieldProps {
  value: RecipeParameter[];
  onChange: (value: RecipeParameter[]) => void;
  styles: Record<string, string>;
  /** Reads the secret the saved recipe holds for a parameter, for its eye to show; left out where there is no saved recipe. */
  onReveal?: (name: string) => Promise<string | null>;
}

const BLANK: RecipeParameter = { name: '', label: null, description: null, kind: 'TEXT', default: null, required: false };

/** What this recipe asks for: each written {{param:name}} in its text, and filled for each agent. */
export function ParametersField({ value, onChange, styles, onReveal }: ParametersFieldProps) {
  /** Which secrets are on screen, by row; and what was read of the stored ones, by name - never sent back unless edited. */
  const [shown, setShown] = useState<Set<number>>(new Set());
  const [read, setRead] = useState<Record<string, string>>({});
  async function toggle(index: number, one: RecipeParameter) {
    if (shown.has(index)) {
      setShown((held) => new Set([...held].filter((at) => at !== index)));
      return;
    }
    if (!one.secret && one.secretSet === true && onReveal !== undefined && read[one.name] === undefined) {
      const held = await onReveal(one.name).catch(() => null);
      if (held !== null) setRead((before) => ({ ...before, [one.name]: held }));
    }
    setShown((held) => new Set([...held, index]));
  }
  const set = (index: number, patch: Partial<RecipeParameter>) =>
    onChange(value.map((one, at) => (at === index ? { ...one, ...patch } : one)));
  return (
    <div className={styles.field} data-recipe-parameters="">
      <span className={styles.labelWithHint}>
        <span className={styles.label}>{t('Parameters')}</span>
        <FieldHint label={t('Parameters')}>
          {t('What this recipe asks for. Write {{param:name}} where it belongs. Each agent’s settings give it a value - typed, a workspace variable or a workspace secret - unless a recipe extending this one already does, or its default holds. A secret is never written into the text: the agent reads $NAME, an environment variable set on its box commands; its value can be held here, encrypted and never shown again, for every agent that gives none of its own. Required ones nothing fills are said to the agent, to ask for.')}
        </FieldHint>
      </span>
      {value.map((one, index) => (
        <div className={own.parameter} key={index} data-recipe-parameter={one.name || `new-${index}`}>
          {/* Each field named above it: a hint inside a box is gone the moment it is typed in. */}
          <div className={own.line}>
            <label className={`${own.sub} ${own.grow}`}>
              <span className={own.subLabel}>{t('Name')}</span>
              <input
                className={`${styles.input} ${own.name}`}
                value={one.name}
                spellCheck={false}
                onChange={(event) => set(index, { name: event.target.value })}
                data-parameter-name=""
              />
            </label>
            <button type="button" className={own.remove} onClick={() => onChange(value.filter((_, at) => at !== index))} aria-label={tf('Remove {name}', { name: one.name })}>
              ×
            </button>
          </div>
          <div className={own.line}>
            <div className={`${own.sub} ${own.grow}`}>
              <span className={own.subLabel}>{t('Kind')}</span>
              <Select
                className={styles.input}
                value={one.kind}
                aria-label={t('Parameter kind')}
                onChange={(picked) => set(index, { kind: picked as RecipeParameterKind, default: picked === 'SECRET' ? null : one.default })}
                data-parameter-kind=""
              >
                <option value="TEXT">{t('Text')}</option>
                <option value="SECRET">{t('Secret')}</option>
              </Select>
            </div>
            <label className={`${own.check} ${own.checkLow}`}>
              <input type="checkbox" checked={one.required} onChange={(event) => set(index, { required: event.target.checked })} />
              {t('Required')}
            </label>
          </div>
          <label className={own.sub}>
            <span className={own.subLabel}>{t('Label, as an agent’s settings show it')}</span>
            <input className={styles.input} value={one.label ?? ''} onChange={(event) => set(index, { label: event.target.value || null })} />
          </label>
          <label className={own.sub}>
            <span className={own.subLabel}>{t('What it is for')}</span>
            <input className={styles.input} value={one.description ?? ''} onChange={(event) => set(index, { description: event.target.value || null })} />
          </label>
          {one.kind === 'TEXT' && (
            <label className={own.sub}>
              <span className={own.subLabel}>{t('Default, used where nothing else gives a value')}</span>
              <input className={styles.input} value={one.default ?? ''} onChange={(event) => set(index, { default: event.target.value || null })} />
            </label>
          )}
          {/* A secret held on the recipe itself: stored encrypted, never shown again, and what fills it where no agent or recipe gives one. */}
          {one.kind === 'SECRET' && (
            <div className={own.sub}>
              <label className={own.subLabel} htmlFor={`recipe-parameter-secret-${index}`}>
                {t('Secret, used where nothing else gives one')}
              </label>
              <span className={own.secretRow}>
                <input
                  id={`recipe-parameter-secret-${index}`}
                  className={styles.input}
                  type={shown.has(index) ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={one.secret ?? (shown.has(index) && one.secretSet === true ? (read[one.name] ?? '') : '')}
                  placeholder={one.secretSet ? t('Stored; type to replace') : one.clearSecret ? t('Removed on save') : t('Optional')}
                  onChange={(event) => set(index, { secret: event.target.value || undefined, clearSecret: false })}
                  data-parameter-secret=""
                />
                <RevealToggle shown={shown.has(index)} onToggle={() => void toggle(index, one)} label={t('secret')} />
                {one.secretSet === true && !one.secret && (
                  <button
                    type="button"
                    className={own.secretClear}
                    onClick={() => set(index, { secretSet: false, clearSecret: true, secret: undefined })}
                    data-parameter-secret-clear=""
                  >
                    {t('Remove')}
                  </button>
                )}
              </span>
            </div>
          )}
          {one.name !== '' && <code className={own.note}>{one.kind === 'SECRET' ? `$${one.name.toUpperCase()}` : `{{param:${one.name}}}`}</code>}
        </div>
      ))}
      <button type="button" className={own.add} onClick={() => onChange([...value, { ...BLANK }])} data-recipe-parameter-add="">
        {t('+ Add parameter')}
      </button>
    </div>
  );
}

export interface InheritedBindingsFieldProps {
  recipe: Recipe;
  value: RecipeBinding[];
  onChange: (value: RecipeBinding[]) => void;
  styles: Record<string, string>;
}

type Mode = 'open' | 'value' | 'variable';

/** Values this recipe gives the parameters of the one it extends; the rest stay open for each agent to fill. */
export function InheritedBindingsField({ recipe, value, onChange, styles }: InheritedBindingsFieldProps) {
  const ownNames = new Set((recipe.parameters ?? []).map((one) => one.name));
  // What the recipe it extends asks for, as it was when this one was last saved.
  const inherited = (recipe.chainParameters ?? []).filter(
    (one) => one.declaredIn !== null && one.declaredIn !== recipe.name && !ownNames.has(one.parameter.name),
  );
  if (inherited.length === 0) return null;
  const held = new Map(value.map((one) => [one.name, one]));
  const put = (name: string, binding: RecipeBinding | null) =>
    onChange([...value.filter((one) => one.name !== name), ...(binding === null ? [] : [binding])]);
  return (
    <div className={styles.field} data-recipe-bindings="">
      <span className={styles.labelWithHint}>
        <span className={styles.label}>{tf('Values for {recipe}', { recipe: recipe.extendsName ?? '' })}</span>
        <FieldHint label={t('Values')}>
          {t('Give a parameter of the recipe this one extends a value here, and every agent reading this recipe gets it - unless its own settings give another. Leave it open and each agent’s settings ask for it.')}
        </FieldHint>
      </span>
      {inherited.map(({ parameter }) => {
        const binding = held.get(parameter.name);
        const mode: Mode = binding === undefined ? 'open' : binding.value !== null ? 'value' : 'variable';
        const secret = parameter.kind === 'SECRET';
        return (
          <div className={own.parameter} key={parameter.name} data-recipe-binding={parameter.name}>
            <div className={own.line}>
              <span className={own.bindingName}>
                {parameter.label ?? parameter.name} <code>{parameter.name}</code>
              </span>
              <Select
                className={`${styles.input} ${own.kind}`}
                value={mode}
                aria-label={tf('How {name} is given', { name: parameter.name })}
                onChange={(picked) =>
                  put(
                    parameter.name,
                    picked === 'open'
                      ? null
                      : picked === 'value'
                        ? { name: parameter.name, value: binding?.value ?? '', catalog: null, variable: null }
                        : { name: parameter.name, value: null, catalog: binding?.catalog ?? '', variable: binding?.variable ?? '' },
                  )
                }
                data-binding-mode=""
              >
                <option value="open">{t('Open: each agent chooses')}</option>
                {!secret && <option value="value">{t('Typed value')}</option>}
                <option value="variable">{secret ? t('Workspace secret') : t('Workspace variable')}</option>
              </Select>
            </div>
            {mode === 'value' && (
              <input
                className={styles.input}
                value={binding?.value ?? ''}
                aria-label={tf('Value for {name}', { name: parameter.name })}
                onChange={(event) => put(parameter.name, { name: parameter.name, value: event.target.value, catalog: null, variable: null })}
                data-binding-value=""
              />
            )}
            {mode === 'variable' && (
              <div className={own.line}>
                <input
                  className={styles.input}
                  value={binding?.catalog ?? ''}
                  placeholder={t('Catalog')}
                  aria-label={tf('Catalog for {name}', { name: parameter.name })}
                  onChange={(event) => put(parameter.name, { name: parameter.name, value: null, catalog: event.target.value, variable: binding?.variable ?? '' })}
                />
                <input
                  className={styles.input}
                  value={binding?.variable ?? ''}
                  placeholder={t('Variable')}
                  aria-label={tf('Variable for {name}', { name: parameter.name })}
                  onChange={(event) => put(parameter.name, { name: parameter.name, value: null, catalog: binding?.catalog ?? '', variable: event.target.value })}
                />
              </div>
            )}
          </div>
        );
      })}
      <span className={own.note}>{t('A variable is read by catalog and name in the workspace of whichever agent reads the recipe.')}</span>
    </div>
  );
}
