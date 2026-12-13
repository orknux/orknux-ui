import { useState, type ReactNode } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';

import type { SessionUser } from '../api/session';
import { TOP_SECTIONS, sectionHome, switchedOffAt, type ModulesOff } from '../navigation';
import { shellUser } from '../session/user';
import { t } from '../i18n';
import { AppShell } from './AppShell';
import { WorkspaceSidebar } from './WorkspaceSidebar';
import styles from './ModuleGate.module.css';

export interface ModuleGateProps {
  /** The registry pattern of the page asked for. */
  path: string;
  session: SessionUser;
  off: ModulesOff;
  onSignOut: () => void;
  /** The page itself; called only when it is to be drawn, so its code is fetched only then. */
  page: () => ReactNode;
}

/**
 * What stands at the address of a page whose module is switched off (Orknux
 * Modular; Admin -> Settings -> Modules).
 *
 * For everybody it is off for, a plain screen saying so - and nothing of the
 * page: its element is not made, so its lazy chunk is never fetched. A
 * workspace's front page, which is where signing in and switching workspace
 * land, sends them on to the first page of that workspace still on instead.
 *
 * An administrator sees the same screen, so they know what their users see,
 * and a button to open the page anyway, to check it; opened that way it
 * carries a badge saying it is switched off for users. The server keeps its
 * doors open to them for the same reason.
 */
export function ModuleGate({ path, session, off, onSignOut, page }: ModuleGateProps) {
  const { workspaceId } = useParams();
  const { pathname } = useLocation();
  const [opened, setOpened] = useState<string | null>(null);

  if (!switchedOffAt(path, off)) return <>{page()}</>;

  if (session.admin && opened === pathname) {
    return (
      <>
        {page()}
        <p className={styles.badge} data-testid="module-off-badge" role="status">
          {t('Switched off for users')}
        </p>
      </>
    );
  }

  const workspacePath = workspaceId === undefined ? undefined : `/workspace/${workspaceId}`;
  if (path === '/workspace/:workspaceId' && workspacePath !== undefined && !session.admin) {
    const next = TOP_SECTIONS.map((name) => sectionHome(name, workspacePath, off)).find((to) => to !== undefined && to !== workspacePath);
    if (next !== undefined) return <Navigate to={next} replace />;
  }

  return (
    <AppShell
      user={shellUser(session)}
      workspacePath={workspacePath}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      hideSidebar={workspaceId === undefined}
      sidebar={workspaceId === undefined ? null : <WorkspaceSidebar workspaceId={workspaceId} />}
    >
      <div className={styles.page}>
        <section className={styles.card} data-testid="module-off">
          <h1 className={styles.title}>{t('This page is switched off by your administrator')}</h1>
          {session.admin ? (
            <>
              <p className={styles.message}>
                {t('Nobody is offered it in the navigation, and the people using this installation see this instead of it. You can still open it to check it; switch it back on in Admin Settings, under Modules.')}
              </p>
              <button type="button" className={styles.open} data-testid="module-off-open" onClick={() => setOpened(pathname)}>
                {t('Open it anyway')}
              </button>
            </>
          ) : (
            <p className={styles.message}>{t('Ask an administrator if you need it.')}</p>
          )}
        </section>
      </div>
    </AppShell>
  );
}
