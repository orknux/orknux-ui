import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { boxKindLabel } from '../../api/boxes';
import { fetchWorkspaceBoxes } from '../../api/recipes';
import type { WorkspaceBox } from '../../api/recipes';
import type { SessionUser } from '../../api/session';
import { AppShell } from '../../components/AppShell';
import { BackLink } from '../../components/BackLink';
import { Loader } from '../../components/Loader';
import { WorkspaceSidebar } from '../../components/WorkspaceSidebar';
import { shellUser } from '../../session/user';
import styles from '../admin/AdminBoxPage.module.css';
import { WorkspaceBoxRecipesCard } from './WorkspaceBoxRecipesCard';
import { t } from '../../i18n';

export interface WorkspaceBoxPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/**
 * One box, as a workspace sees it: what it is, read-only - an administrator
 * sets a box up - and the recipes it shows this workspace's agents, which is
 * this workspace's to decide.
 */
export function WorkspaceBoxPage({ session, onSignOut }: WorkspaceBoxPageProps) {
  const { workspaceId = '', boxId = '' } = useParams();
  const [box, setBox] = useState<WorkspaceBox | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const base = `/workspace/${workspaceId}/boxes`;

  const load = useCallback(async () => {
    const found = (await fetchWorkspaceBoxes(workspaceId)).find((one) => one.id === boxId) ?? null;
    if (found === null) setLoadError(t('There is no such box.'));
    setBox(found);
  }, [workspaceId, boxId]);

  useEffect(() => {
    load().catch((cause: unknown) => setLoadError(cause instanceof Error ? cause.message : t('Could not load the box.')));
  }, [load]);

  const called = box?.name ?? '…';

  return (
    <AppShell scrollContent title={box?.name} user={shellUser(session)} onSignOut={onSignOut} sidebar={<WorkspaceSidebar workspaceId={workspaceId} />}>
      <header className={styles.headerBlock}>
        <p className={styles.breadcrumbs}>
          <BackLink to={base} label={t('Boxes')} />
          <Link className={styles.crumbLink} to={base}>
            {t('Boxes')}
          </Link>
          <span className={styles.crumbSeparator}>/</span>
          <span className={styles.crumbCurrent}>{called}</span>
        </p>
        <div className={styles.titleRow}>
          <h1 className={styles.pageTitle}>{called}</h1>
        </div>
        {box !== null && (
          <p className={styles.subtitle} data-box-kind={box.kind}>
            {boxKindLabel(box.kind)}
          </p>
        )}
      </header>

      {loadError !== null ? (
        <section className={styles.card}>
          <p className={styles.loadError} role="alert">
            {loadError}
          </p>
          <Link className={styles.crumbLink} to={base}>
            {t('Back to Boxes')}
          </Link>
        </section>
      ) : box === null ? (
        <section className={styles.card}>
          <Loader />
        </section>
      ) : (
        <>
          <section className={styles.card} data-workspace-box="">
            <div className={styles.cardHead}>
              <h2 className={styles.cardTitle}>{t('Box')}</h2>
            </div>
            <div className={styles.divider} />
            <div className={styles.field}>
              <label className={styles.label} htmlFor="workspace-box-name">
                {t('Name')}
              </label>
              <input id="workspace-box-name" className={styles.input} value={box.name} readOnly />
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="workspace-box-label">
                {t('Label')}
              </label>
              <input id="workspace-box-label" className={`${styles.input} ${styles.inputMono}`} value={box.label ?? ''} readOnly />
            </div>
            <p className={styles.subtitle} data-workspace-box-agents="">
              {box.agents === 1
                ? t('1 agent in this workspace is granted this label.')
                : t('{n} agents in this workspace are granted this label.').replace('{n}', String(box.agents))}{' '}
              {t('An administrator sets the box itself up, in Admin -> Boxes.')}
            </p>
          </section>
          <WorkspaceBoxRecipesCard workspaceId={workspaceId} boxId={box.id} styles={styles} onSaved={() => void load()} />
        </>
      )}
    </AppShell>
  );
}
