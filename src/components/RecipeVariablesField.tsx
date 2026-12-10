import { useEffect, useState } from 'react';

import { fetchRecipeVariableSlots } from '../api/agents';
import type { RecipeVariableSlot } from '../api/agents';
import type { Variable } from '../api/variables';
import { useWorkspaceVariables } from '../pages/workspace/workspaceVariables';
import { FieldHint } from './FieldHint';
import { FieldPicker } from './FieldPicker';
import type { FieldOption, FieldPickerLabels } from './FieldPicker';
import styles from './RecipeVariablesField.module.css';
import { t, tf } from '../i18n';

/** One slot as the form holds it: by catalog and name, as the agent stores it. */
export interface RecipeVariableBinding {
  parameter: string;
  catalog: string;
  variable: string;
  /** A value typed here instead of a variable; catalog and variable are then empty. */
  literal?: string;
  /** The box it holds on (`local` or a box's id), over the one for every box; absent for every box. */
  boxRef?: string | null;
}

/** A binding as the save sends it. */
export function bindingInput(binding: RecipeVariableBinding) {
  const sent: Record<string, unknown> = { parameter: binding.parameter, catalog: binding.catalog, variable: binding.variable };
  if (binding.literal !== undefined) sent.literal = binding.literal;
  if (binding.boxRef) sent.boxRef = binding.boxRef;
  return sent as { parameter: string; catalog: string; variable: string };
}

export interface RecipeVariablesFieldProps {
  workspaceId: string;
  /** The labels ticked above, saved or not: the slots are those of the recipes on those boxes. */
  boxLabels: string[];
  value: RecipeVariableBinding[];
  onChange: (value: RecipeVariableBinding[]) => void;
}

/**
 * The parameters of the recipes on the agent's boxes, and what this agent
 * gives each: read once per set of box labels, shared by the recipe rows that
 * draw them and by the list of those no recipe uses any more.
 */
export function useRecipeSlots(workspaceId: string, boxLabels: string[]) {
  const [slots, setSlots] = useState<RecipeVariableSlot[]>([]);
  const { variables } = useWorkspaceVariables(workspaceId);
  const labelsKey = boxLabels.join('\n');
  useEffect(() => {
    let current = true;
    fetchRecipeVariableSlots(workspaceId, labelsKey === '' ? [] : labelsKey.split('\n'))
      .then((found) => {
        if (current) setSlots(found);
      })
      // A server that does not know slots yet has none to offer.
      .catch(() => {
        if (current) setSlots([]);
      });
    return () => {
      current = false;
    };
  }, [workspaceId, labelsKey]);
  // Its own and those of catalogs lent to it: a lent one is bound as share:<catalog id>, see catalogOf.
  return { slots, own: variables };
}

/**
 * The catalog a binding names: its own by name, and one another workspace
 * lends it as `share:<catalog id>` - the server's spelling for every grant of a
 * lent catalog, since a name means nothing across workspaces and may be one of
 * this workspace's own. A lent catalog's name here also says whose it is.
 */
export function catalogOf(variable: Variable): string {
  return variable.lentFrom === null ? variable.catalogName : `share:${variable.catalogId}`;
}

export interface RecipeSlotsProps {
  workspaceId: string;
  slots: RecipeVariableSlot[];
  own: Variable[];
  value: RecipeVariableBinding[];
  onChange: (value: RecipeVariableBinding[]) => void;
  /**
   * The box these are drawn under, where a parameter may be given this box's
   * own value over the one every box shares. Left out, only the shared one is
   * drawn.
   */
  box?: { ref: string; name: string };
  /**
   * The boxes - by ref - whose recipes ask for a parameter. On one box there is
   * nothing to share, so it is simply edited; on more, the boxes that do not
   * Overwrite share one value, and an edit under any of them is an edit under
   * all of them. Left out, the box drawn is taken to be the only one.
   */
  boxesOf?: (parameter: string) => string[];
}

/**
 * The parameters given, one block each: its label, what it is for, then a
 * value typed for this agent and a workspace variable to read instead - each
 * named above its box. A secret takes only a variable, and reaches the agent
 * as $NAME, never as text.
 */
export function RecipeSlots({ workspaceId, slots, own, value, onChange, box, boxesOf }: RecipeSlotsProps) {
  /** Parameters switched to this box's own and not given anything yet: drawn as switched, though nothing is held. */
  const [switched, setSwitched] = useState<ReadonlySet<string>>(new Set());
  const options: FieldOption[] = own.map((variable) => ({
    groupKey: variable.catalogId,
    groupName: variable.catalogName,
    field: variable.name,
    expression: variable.id,
    type: variable.kind === 'SECRET' ? t('secret') : t('value'),
  }));
  const everywhere = new Map(value.filter((binding) => !binding.boxRef).map((binding) => [binding.parameter, binding]));
  const here = new Map(box === undefined ? [] : value.filter((binding) => binding.boxRef === box.ref).map((binding) => [binding.parameter, binding]));
  /** Whether [parameter] is this box's own here rather than the one every box shares. */
  const ownHere = (parameter: string) => box !== undefined && (here.has(parameter) || switched.has(parameter));
  const scopeOf = (parameter: string) => (ownHere(parameter) && box !== undefined ? box.ref : null);
  /** Everything but [parameter]'s binding where it is being edited: this box's own, or the shared one. */
  const others = (parameter: string) => {
    const scope = scopeOf(parameter);
    return value.filter((binding) => binding.parameter !== parameter || (binding.boxRef ?? null) !== scope);
  };
  const scoped = (binding: RecipeVariableBinding): RecipeVariableBinding => {
    const scope = scopeOf(binding.parameter);
    return scope === null ? binding : { ...binding, boxRef: scope };
  };

  /** Switched on, this box starts from what every box reads - less a typed secret, which the browser never holds. */
  function switchOwn(parameter: string, on: boolean) {
    if (box === undefined) return;
    setSwitched((held) => {
      const next = new Set(held);
      if (on) next.add(parameter);
      else next.delete(parameter);
      return next;
    });
    const rest = value.filter((binding) => !(binding.parameter === parameter && binding.boxRef === box.ref));
    if (!on) {
      onChange(rest);
      return;
    }
    // Starts from the shared value; with none yet, an empty one held for this box, so the other boxes see it overwrites.
    const shared = everywhere.get(parameter);
    onChange([...rest, shared === undefined ? { parameter, catalog: '', variable: '', boxRef: box.ref } : { ...shared, boxRef: box.ref }]);
  }

  function variableOf(binding: RecipeVariableBinding | undefined): Variable | undefined {
    if (binding === undefined) return undefined;
    return own.find((variable) => catalogOf(variable) === binding.catalog && variable.name === binding.variable);
  }
  function set(parameter: string, variable: Variable | null) {
    const rest = others(parameter);
    onChange(variable === null ? rest : [...rest, scoped({ parameter, catalog: catalogOf(variable), variable: variable.name })]);
  }
  /** A typed value, which takes the place of any variable; emptied, the parameter is not set here. */
  function type(parameter: string, typed: string) {
    const rest = others(parameter);
    onChange(typed === '' ? rest : [...rest, scoped({ parameter, catalog: '', variable: '', literal: typed })]);
  }

  return (
    <div className={styles.slots} data-recipe-variables="">
      {slots.map((row) => {
        const mine = ownHere(row.name);
        // Where this parameter is asked for, and which of those boxes overwrite it: at least one keeps the shared value.
        const refs = box === undefined ? [] : (boxesOf?.(row.name) ?? [box.ref]);
        const multi = refs.length > 1;
        const overwriting = refs.filter((ref) => value.some((one) => one.parameter === row.name && one.boxRef === ref) || (box !== undefined && ref === box.ref && mine));
        const lastShared = multi && !mine && refs.length - overwriting.length === 1;
        const binding = mine ? here.get(row.name) : everywhere.get(row.name);
        const typed = binding?.literal;
        const variable = typed === undefined ? variableOf(binding) : undefined;
        const secret = row.kind === 'SECRET';
        // What fills it when this agent says nothing: a recipe's binding, then the parameter's default.
        const otherwise = row.boundBy
          ? tf('set by {recipe}', { recipe: row.boundBy })
          : row.default
            ? tf('default: {value}', { value: row.default })
            : row.secretInRecipe
              ? t('the recipe holds a secret for it')
              : null;
        const notes = [
          row.recipes.length === 0 ? t('no recipe on these boxes uses it any more') : null,
          secret || variable?.kind === 'SECRET' ? tf('set as ${name}', { name: row.environment }) : null,
          otherwise !== null && typed === undefined && variable === undefined && binding === undefined ? otherwise : null,
        ].filter((one): one is string => one !== null);
        return (
          <div className={styles.slotBlock} key={row.name} data-recipe-variable={row.name}>
            <span className={styles.label}>
              {row.label || row.name}
              {row.required && <span className={styles.required} title={t('Required')}> *</span>}
            </span>
            {row.description ? <span className={styles.meta}>{row.description}</span> : null}
            {notes.length > 0 && (
              <span className={styles.meta} data-recipe-variable-otherwise="">
                {notes.join(' · ')}
              </span>
            )}
            {box !== undefined && (multi || mine) && (
              <span className={styles.ownHereRow}>
                <label className={lastShared ? `${styles.ownHere} ${styles.ownHereLocked}` : styles.ownHere}>
                  <input
                    type="checkbox"
                    checked={mine}
                    disabled={lastShared}
                    onChange={(event) => switchOwn(row.name, event.target.checked)}
                    data-recipe-variable-own={row.name}
                  />
                  {t('Overwrite')}
                </label>
                <FieldHint label={t('Overwrite')}>
                  {lastShared
                    ? t('Every other box overwrites this value, so this one keeps the shared value. Untick Overwrite on another box to overwrite here.')
                    : t('Off, this box shares one value with every other box that does not overwrite it: changing it here changes it there. On, this box has a value of its own.')}
                </FieldHint>
              </span>
            )}
            <div className={styles.fields}>
              {/* A text parameter may be typed rather than read from a variable; a secret never is. */}
              {!secret && (
                <label className={styles.field}>
                  <span className={styles.fieldLabel}>{t('Value')}</span>
                  <input
                    className={styles.typed}
                    type="text"
                    value={typed ?? ''}
                    onChange={(event) => type(row.name, event.target.value)}
                    data-recipe-variable-typed={row.name}
                  />
                </label>
              )}
              <div className={styles.field}>
                <span className={styles.fieldLabel}>{secret ? t('Workspace secret') : t('Or a workspace variable')}</span>
                <FieldPicker
                  options={secret ? options.filter((option) => option.type === t('secret')) : options}
                  value={variable?.id ?? (binding === undefined || typed !== undefined ? '' : `gone:${binding.catalog}/${binding.variable}`)}
                  label={tf('Variable for {name}', { name: row.label || row.name })}
                  labels={LABELS}
                  onChange={(option) => set(row.name, own.find((one) => one.id === option.expression) ?? null)}
                  onClear={() => set(row.name, null)}
                  openHref={(option) =>
                    `/workspace/${workspaceId}/variables?catalog=${encodeURIComponent(option.groupKey)}&variable=${encodeURIComponent(option.field)}`
                  }
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * What the agent still gives parameters no recipe on its boxes uses any more,
 * so they can be cleared. Each recipe's own parameters are drawn in its row,
 * under the agent's mark on it (AgentBoxRecipesField).
 */
export function RecipeVariablesField({ workspaceId, boxLabels, value, onChange }: RecipeVariablesFieldProps) {
  const { slots, own } = useRecipeSlots(workspaceId, boxLabels);
  const orphans = [...new Set(value.filter((binding) => !binding.boxRef && !slots.some((slot) => slot.name === binding.parameter)).map((binding) => binding.parameter))]
    .map((name): RecipeVariableSlot => ({ name, environment: name.toUpperCase(), recipes: [] }));
  if (orphans.length === 0) return null;
  return (
    <div className={styles.block}>
      <span className={styles.headingRow}>
        <span className={styles.heading}>{t('Unused recipe variables')}</span>
        <FieldHint label={t('Unused recipe variables')}>
          {t('What this agent still gives parameters that no recipe on its boxes asks for any more. Clear them, or leave them for a recipe that comes back.')}
        </FieldHint>
      </span>
      <RecipeSlots workspaceId={workspaceId} slots={orphans} own={own} value={value} onChange={onChange} />
    </div>
  );
}

const LABELS: FieldPickerLabels = {
  empty: t('Not set'),
  search: t('Search variables'),
  none: t('This workspace has no variables yet.'),
  noMatch: t('No variable matches'),
  gone: 'no longer in this workspace',
};
