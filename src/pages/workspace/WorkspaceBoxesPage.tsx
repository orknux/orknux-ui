import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { boxKindLabel } from '../../api/boxes';
import { fetchWorkspaceBoxes } from '../../api/recipes';
import type { WorkspaceBox } from '../../api/recipes';
import type { SessionUser } from '../../api/session';
import { AppShell } from '../../components/AppShell';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { shellUser } from '../../session/user';
import styles from '../admin/AdminBoxesPage.module.css';
import { BoxesTabs } from '../admin/BoxesTabs';
import { t } from '../../i18n';

export interface WorkspaceBoxesPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/**
 * The boxes as a workspace sees them: what each is called, what kind it is,
 * the label an agent is granted it by, how many of this workspace's agents
 * have that label, and what its recipes come to here.
 *
 * A list and nothing to change on it: a box is the installation's, registered
 * and set up by an administrator in Admin -> Boxes. What a workspace decides
 * is the recipes, on each box's own page.
 */
export function WorkspaceBoxesPage({ session, onSignOut }: WorkspaceBoxesPageProps) {
  const { workspaceId = '' } = useParams();
  const [boxes, setBoxes] = useState<WorkspaceBox[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    fetchWorkspaceBoxes(workspaceId)
      .then((found) => current && setBoxes(found))
      .catch((cause: unknown) => current && setError(cause instanceof Error ? cause.message : t('Could not load the boxes.')));
    return () => {
      current = false;
    };
  }, [workspaceId]);

  const base = `/workspace/${workspaceId}/boxes`;

  return (
    <AppShell user={shellUser(session)} onSignOut={onSignOut} sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}>
      <header className={styles.titleBar}>
        <div className={styles.titleBlock}>
          <h1 className={styles.title}>
            <span className={styles.titleWithHint}>
              {t('Boxes')}
              <FieldHint label={t('Boxes')}>
                {t('A box is a sandbox an agent opens a session in, with a filesystem and commands. Boxes are set up by an administrator; an agent here is granted them by label on its page. What this workspace decides is the recipes each box shows its agents.')}
              </FieldHint>
            </span>
          </h1>
          <p className={styles.subtitle}>{t('The sandboxes this workspace’s agents can run commands in, and the recipes it gives them.')}</p>
        </div>
      </header>
      <BoxesTabs current="boxes" boxesTo={base} recipesTo={`${base}/recipes`} />

      <section className={styles.card} data-workspace-boxes="">
        <div className={styles.tableHeader}>
          <div className={styles.colName}>{t('Name')}</div>
          <div className={styles.colKind}>{t('Type')}</div>
          <div className={styles.colLabel}>{t('Label')}</div>
          <div className={styles.colSessions} title={t('Recipes this workspace’s agents meet on it: Always or Offer.')}>
            {t('Recipes')}
          </div>
          <div className={styles.colFree} title={t('This workspace’s agents granted its label.')}>
            {t('Agents')}
          </div>
          <div className={styles.colHealth}>{t('Recipes from')}</div>
        </div>
        {boxes === null && error === null && (
          <p className={styles.notice}>
            <Loader />
          </p>
        )}
        {error !== null && (
          <p className={`${styles.notice} ${styles.noticeError}`} role="alert">
            {error}
          </p>
        )}
        {boxes !== null && boxes.length === 0 && <p className={styles.notice}>{t('There are no boxes yet. An administrator sets them up in Admin -> Boxes.')}</p>}
        {boxes?.map((box) => (
          <div className={styles.row} key={box.id} data-box-row={box.id} data-box-kind={box.kind}>
            <div className={styles.colName}>
              <Link className={styles.name} to={`${base}/${encodeURIComponent(box.id)}`}>
                {box.name}
              </Link>
            </div>
            <div className={styles.colKind} data-box-cell="kind">
              {boxKindLabel(box.kind)}
            </div>
            <div className={styles.colLabel} data-box-cell="label">
              {box.label === null ? <span className={styles.none}>—</span> : <span className={styles.labelTag}>{box.label}</span>}
            </div>
            <div className={styles.colSessions} data-box-cell="recipes">
              {box.shownRecipes}
              {box.ownRecipes > 0 && <span className={styles.none}> · {box.ownRecipes} {t('own')}</span>}
            </div>
            <div className={styles.colFree} data-box-cell="agents">
              {box.agents}
            </div>
            <div className={styles.colHealth} data-box-cell="source">
              <span className={styles.source}>{box.recipesOverridden ? t('This workspace') : t('Administrator')}</span>
            </div>
          </div>
        ))}
      </section>
    </AppShell>
  );
}
