import { useState } from 'react';
import { Link } from 'react-router-dom';
import chevronDown12Icon from '../../assets/chevron-down-12.svg';
import type { RecipeUse } from '../../api/recipes';
import { FieldHint } from '../../components/FieldHint';
import { OpenDefinitionIcon } from '../../components/OpenDefinitionIcon';
import styles from '../../components/UsedBy.module.css';
import own from './RecipeUsedBy.module.css';
import { t, tf } from '../../i18n';

/** Where each use opens: the admin pages, or a workspace's own when the recipe is one of [workspaceId]'s. */
function pathOf(use: RecipeUse, workspaceId: string | null): string {
  switch (use.kind) {
    case 'RECIPE':
      return workspaceId === null ? `/admin/recipes/${use.id}` : `/workspace/${workspaceId}/boxes/recipes/${use.id}`;
    case 'BOX':
      return workspaceId === null ? `/admin/boxes/${encodeURIComponent(use.id)}` : `/workspace/${workspaceId}/boxes/${encodeURIComponent(use.id)}`;
    case 'AGENT':
      return `/workspace/${use.workspaceId}/agents/${use.id}/settings`;
  }
}

function labelOf(use: RecipeUse): string {
  const shown = use.visibility === 'ALWAYS' ? t('Always') : use.visibility === 'HIDE' ? t('Hide') : t('Offer');
  switch (use.kind) {
    case 'RECIPE':
      return t('recipe extending it');
    case 'BOX':
      return `${t('box')} · ${shown}`;
    case 'AGENT':
      return `${t('agent')} · ${shown}`;
  }
}

/**
 * What a recipe reaches, on its page: the recipes extending it, the boxes
 * offering it with their mark, and the agents meeting it on one of their
 * boxes - who would read different words if it were edited, and who would
 * lose it if it were deleted. Drawn as the Used by list on every other page
 * is, from the server's answer rather than the generic dependency query,
 * because a recipe is the installation's and reaches across workspaces.
 */
export function RecipeUsedBy({ uses, workspaceId = null }: { uses: RecipeUse[]; workspaceId?: string | null }) {
  /*
   * Folded until asked for: the panel is the recipe's details, and a list of
   * every box and agent meeting it pushed Last modified and Delete off the
   * foot. The count says whether opening it is worth it.
   */
  const [open, setOpen] = useState(false);
  return (
    <section className={styles.usedBy} aria-label={t('Used by')} data-recipe-used-by="" data-open={open}>
      <h2 className={styles.heading}>
        <span className={styles.headingWithHint}>
          <button
            type="button"
            className={own.toggle}
            onClick={() => setOpen((was) => !was)}
            aria-expanded={open}
            data-recipe-used-by-toggle=""
          >
            <img src={chevronDown12Icon} alt="" width={12} height={12} className={open ? undefined : own.folded} />
            {t('Used by')}
            <span className={own.count}>{uses.length}</span>
          </button>
          <FieldHint label={t('Used by')}>
            {t('The recipes extending this one, the boxes offering it - with how each marks it - and the agents that meet it on one of their boxes. An agent that hides it is not listed.')}
          </FieldHint>
        </span>
      </h2>
      {!open ? null : uses.length === 0 ? (
        <p className={styles.empty}>{t('Nothing uses this yet.')}</p>
      ) : (
        <ul className={styles.list} data-dependants>
          {uses.map((use) => (
            <li className={styles.item} key={`${use.kind}-${use.id}`}>
              <Link className={own.row} to={pathOf(use, workspaceId)} data-recipe-use={use.kind} data-recipe-use-name={use.name}>
                <span className={own.text}>
                  <span className={own.name}>{use.name}</span>
                  <span className={own.meta}>
                    {labelOf(use)}
                    {use.workspaceName !== null && ` · ${tf('in {workspace}', { workspace: use.workspaceName })}`}
                  </span>
                </span>
                <span className={own.mark}>
                  <OpenDefinitionIcon />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
