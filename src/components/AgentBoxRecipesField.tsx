import { useEffect, useState } from 'react';

import { fetchAgentBoxRecipes, setAgentRecipeMark } from '../api/recipes';
import type { AgentBoxRecipe, AgentBoxRecipes, RecipeVisibility } from '../api/recipes';
import { GrantList } from './AgentForm';
import type { AgentFormStyles, GrantChoice } from './AgentForm';
import type { Catalogue } from './Catalogue';
import { t } from '../i18n';
import own from './RecipeVariablesField.module.css';

export interface AgentBoxRecipesFieldProps {
  agentId: string;
  /** The labels ticked above, saved or not: the boxes carrying them are the ones listed. */
  boxLabels: string[];
  styles: AgentFormStyles;
}

const WORD: Record<RecipeVisibility, string> = { ALWAYS: 'Always', OFFER: 'Offer', HIDE: 'Hide' };

function choiceOf(recipe: AgentBoxRecipe): GrantChoice {
  return recipe.override === null ? 'inherit' : (recipe.override.toLowerCase() as GrantChoice);
}

function listed<T>(items: T[]): Catalogue<T> {
  return { items, loading: false, failure: null, reload: () => undefined, add: () => undefined };
}

/**
 * This agent's own marks on the recipes of the boxes it may use, over the
 * boxes' - one list per box, the same list the box's own page and the skills
 * draw, with a fourth state in front: Inherit, which is what every recipe is
 * until somebody says otherwise here, so a mark a box changes later reaches
 * this agent too.
 *
 * Saved on the press rather than with the form, because a running
 * conversation is told a mark that changed in a message, and the form's save
 * makes every conversation of the agent start its frame again.
 */
export function AgentBoxRecipesField({ agentId, boxLabels, styles }: AgentBoxRecipesFieldProps) {
  const [boxes, setBoxes] = useState<AgentBoxRecipes[]>([]);
  const [error, setError] = useState<string | null>(null);
  const labelsKey = boxLabels.join('\n');

  useEffect(() => {
    let current = true;
    fetchAgentBoxRecipes(agentId, labelsKey === '' ? [] : labelsKey.split('\n'))
      .then((found) => {
        if (current) setBoxes(found);
      })
      // A server from before agent marks has none to offer.
      .catch(() => {
        if (current) setBoxes([]);
      });
    return () => {
      current = false;
    };
  }, [agentId, labelsKey]);

  if (boxes.length === 0) return null;

  async function choose(boxId: string, recipe: AgentBoxRecipe, choice: GrantChoice) {
    setError(null);
    try {
      const mark = choice === 'inherit' ? null : (choice.toUpperCase() as RecipeVisibility);
      const saved = await setAgentRecipeMark(agentId, boxId, recipe.recipeId, mark);
      setBoxes((held) =>
        held.map((box) =>
          box.boxId !== boxId ? box : { ...box, recipes: box.recipes.map((one) => (one.recipeId === saved.recipeId ? saved : one)) },
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the recipe mark.'));
    }
  }

  return (
    <div data-agent-box-recipes="">
      {boxes.map((box) => (
        <div key={box.boxId} data-agent-box-recipes-box={box.boxName}>
          <GrantList<AgentBoxRecipe>
            label={`${t('Recipes on')} ${box.boxName}`}
            what={`recipes on ${box.boxName}`}
            styles={styles}
            catalogue={listed(box.recipes)}
            empty={t('No recipes yet.')}
            hint={t('How this agent meets each recipe of this box. Inherit follows the box, so a mark the box changes later reaches this agent too. Offer, Always or Hide is this agent’s own, whatever the box says: Always is named to it before it opens a session and handed over when it does, Offer is found when it looks, Hide is never shown to it. Saved on the press, not with the form.')}
            keyOf={(recipe) => recipe.recipeId}
            nameOf={(recipe) => recipe.name}
            storedAs={(recipe) => recipe.recipeId}
            titleOf={(recipe) => recipe.description}
            groupOf={(recipe) => recipe.catalogName}
            metaOf={(recipe) => (
              <span data-agent-recipe-meta={recipe.name}>
                {t('Box')}: {t(WORD[recipe.boxVisibility])}
                {' · '}
                <strong data-agent-recipe-effective={recipe.visibility}>
                  {t('For this agent')}: {t(WORD[recipe.visibility])}
                </strong>
              </span>
            )}
            granted={box.recipes.filter((one) => one.visibility !== 'HIDE').map((one) => one.recipeId)}
            onChange={() => undefined}
            choiceOf={choiceOf}
            inheritedOf={(recipe) => recipe.boxVisibility.toLowerCase() as Exclude<GrantChoice, 'inherit'>}
            onChoose={(recipe, choice) => void choose(box.boxId, recipe, choice)}
          />
        </div>
      ))}
      {error !== null && (
        <p className={own.meta} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
