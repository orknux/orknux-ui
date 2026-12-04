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
}

export interface RecipeVariablesFieldProps {
  workspaceId: string;
  /** The labels ticked above, saved or not: the slots are those of the recipes on those boxes. */
  boxLabels: string[];
  value: RecipeVariableBinding[];
  onChange: (value: RecipeVariableBinding[]) => void;
}

/**
 * What each `{{var:name}}` in the recipes of the agent's boxes reads for it.
 *
 * A recipe is the installation's, so it can only name a slot - "push with
 * {{var:git_token}}" - and which of this workspace's variables fills it is
 * this agent's to say. A secret reaches the agent as an environment variable
 * set on every box command it runs, never as text; a value is written into the
 * recipe. Drawn only while some box the agent may use has a recipe with a slot,
 * plus any slot it still holds that no recipe uses any more, so it can be cleared.
 */
export function RecipeVariablesField({ workspaceId, boxLabels, value, onChange }: RecipeVariablesFieldProps) {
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
  const options: FieldOption[] = own.map((variable) => ({
    groupKey: variable.catalogId,
    groupName: variable.catalogName,
    field: variable.name,
    expression: variable.id,
    type: variable.kind === 'SECRET' ? t('secret') : t('value'),
  }));

  const held = new Map(value.map((binding) => [binding.parameter, binding]));
  const orphans = value.filter((binding) => !slots.some((slot) => slot.name === binding.parameter));
  const rows: { name: string; environment: string; recipes: string[] }[] = [
    ...slots,
    ...orphans.map((binding) => ({ name: binding.parameter, environment: binding.parameter.toUpperCase(), recipes: [] })),
  ];
  if (rows.length === 0) return null;

  function variableOf(binding: RecipeVariableBinding | undefined): Variable | undefined {
    if (binding === undefined) return undefined;
    return own.find((variable) => variable.catalogName === binding.catalog && variable.name === binding.variable);
  }

  function set(parameter: string, variable: Variable | null) {
    const rest = value.filter((binding) => binding.parameter !== parameter);
    onChange(
      variable === null ? rest : [...rest, { parameter, catalog: variable.catalogName, variable: variable.name }],
    );
  }

  return (
    <div className={styles.block} data-recipe-variables="">
      <span className={styles.headingRow}>
        <span className={styles.heading}>{t('Recipe variables')}</span>
        <FieldHint label={t('Recipe variables')}>
          {t(
            "A recipe on these boxes can write {{var:name}} where something of this workspace's belongs - a token to push with, a repository. Choose what each one reads for this agent. A secret becomes an environment variable set on every command the agent runs in a box, and the recipe reads it as $NAME, so the agent never sees it; a value is written into the recipe.",
          )}
        </FieldHint>
      </span>
      {rows.map((row) => {
        const binding = held.get(row.name);
        const variable = variableOf(binding);
        return (
          <div className={styles.row} key={row.name} data-recipe-variable={row.name}>
            <div className={styles.slot}>
              <code className={styles.name}>{`{{var:${row.name}}}`}</code>
              <span className={styles.meta}>
                {row.recipes.length > 0
                  ? tf('in {recipes}', { recipes: row.recipes.join(', ') })
                  : t('no recipe on these boxes uses it any more')}
                {variable?.kind === 'SECRET' && <> · {tf('set as ${name}', { name: row.environment })}</>}
              </span>
            </div>
            <div className={styles.picker}>
              <FieldPicker
                options={options}
                value={variable?.id ?? (binding === undefined ? '' : `gone:${binding.catalog}/${binding.variable}`)}
                label={tf('Variable for {name}', { name: row.name })}
                labels={LABELS}
                onChange={(option) => set(row.name, own.find((one) => one.id === option.expression) ?? null)}
                onClear={() => set(row.name, null)}
                openHref={(option) =>
                  `/workspace/${workspaceId}/variables?catalog=${encodeURIComponent(option.groupKey)}&variable=${encodeURIComponent(option.field)}`
                }
              />
            </div>
          </div>
        );
      })}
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
