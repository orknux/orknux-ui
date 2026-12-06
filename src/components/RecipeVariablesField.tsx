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
  // Only this workspace's own: a lent catalog is another workspace's, and a slot reads by catalog name here.
  const own = variables.filter((variable) => variable.lentFrom === null);
  return { slots, own };
}

export interface RecipeSlotsProps {
  workspaceId: string;
  slots: RecipeVariableSlot[];
  own: Variable[];
  value: RecipeVariableBinding[];
  onChange: (value: RecipeVariableBinding[]) => void;
}

/**
 * The parameters given, one block each: its label, what it is for, then a
 * value typed for this agent and a workspace variable to read instead - each
 * named above its box. A secret takes only a variable, and reaches the agent
 * as $NAME, never as text.
 */
export function RecipeSlots({ workspaceId, slots, own, value, onChange }: RecipeSlotsProps) {
  const options: FieldOption[] = own.map((variable) => ({
    groupKey: variable.catalogId,
    groupName: variable.catalogName,
    field: variable.name,
    expression: variable.id,
    type: variable.kind === 'SECRET' ? t('secret') : t('value'),
  }));
  const held = new Map(value.map((binding) => [binding.parameter, binding]));

  function variableOf(binding: RecipeVariableBinding | undefined): Variable | undefined {
    if (binding === undefined) return undefined;
    return own.find((variable) => variable.catalogName === binding.catalog && variable.name === binding.variable);
  }
  function set(parameter: string, variable: Variable | null) {
    const rest = value.filter((binding) => binding.parameter !== parameter);
    onChange(variable === null ? rest : [...rest, { parameter, catalog: variable.catalogName, variable: variable.name }]);
  }
  /** A typed value, which takes the place of any variable; emptied, the parameter is not set here. */
  function type(parameter: string, typed: string) {
    const rest = value.filter((binding) => binding.parameter !== parameter);
    onChange(typed === '' ? rest : [...rest, { parameter, catalog: '', variable: '', literal: typed }]);
  }

  return (
    <div className={styles.slots} data-recipe-variables="">
      {slots.map((row) => {
        const binding = held.get(row.name);
        const typed = binding?.literal;
        const variable = typed === undefined ? variableOf(binding) : undefined;
        const secret = row.kind === 'SECRET';
        // What fills it when this agent says nothing: a recipe's binding, then the parameter's default.
        const otherwise = row.boundBy ? tf('set by {recipe}', { recipe: row.boundBy }) : row.default ? tf('default: {value}', { value: row.default }) : null;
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
  const orphans = value
    .filter((binding) => !slots.some((slot) => slot.name === binding.parameter))
    .map((binding): RecipeVariableSlot => ({ name: binding.parameter, environment: binding.parameter.toUpperCase(), recipes: [] }));
  if (orphans.length === 0) return null;
  return (
    <div className={styles.block}>
      <span className={styles.headingRow}>
        <span className={styles.heading}>{t('Recipe variables no longer used')}</span>
        <FieldHint label={t('Recipe variables no longer used')}>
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
