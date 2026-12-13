import { Suspense, useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

import { currentSession, login, logout } from './api/session';
import styles from './App.module.css';
import type { Credentials, SessionUser } from './api/session';
import { fetchWorkspaces } from './api/workspaces';
import { adoptLanguage } from './session/language';
import { adoptTimeZone } from './session/timeZone';
import { ForgotPasswordPage } from './pages/login/ForgotPasswordPage';
import { LoginPage } from './pages/login/LoginPage';
import { ResetPasswordPage } from './pages/login/ResetPasswordPage';
import { PairLinkPage } from './pages/login/PairLinkPage';
import { Loader } from './components/Loader';
import { PAGES } from './navigation';
import { PAGE_ELEMENTS } from './routes';
import { ModuleGate } from './components/ModuleGate';
import { modulesOffNow, useModulesOff } from './session/modules';
import { t } from './i18n';

const NOTHING_OFF: ReadonlySet<string> = new Set();

export function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [session, setSession] = useState<SessionUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  // Where this user belongs after signing in: undefined = still resolving,
  // null = nothing they may see.
  const [home, setHome] = useState<string | null | undefined>(undefined);

  /**
   * Whether the server is answering at all, which is not the same question as
   * whether anybody is signed in.
   *
   * Signing out on any failed request was wrong, and it is what made a restart look
   * like a lost session: the server is unreachable for half a minute while it comes
   * back up, every call fails, and somebody who was perfectly signed in — cookie
   * intact, session sitting in the database — was shown a login form and typed their
   * password for no reason. `currentSession` already answers null only for a refusal;
   * everything else it throws, and a throw means "ask again", not "you are out".
   */
  const [reachable, setReachable] = useState(true);

  /*
   * Which modules are switched off (Admin -> Settings -> Modules), asked
   * alongside the session. A page is not drawn - and its code not fetched -
   * until this is known, so a switched-off page never starts loading for
   * somebody it is off for. Asked again once somebody signs in, since the
   * first asking had nobody to answer for; if it cannot be had at all, nothing
   * is taken as off rather than nothing being drawn, and the server's own
   * refusals still stand.
   */
  const modulesOff = useModulesOff();
  const [modulesUnknown, setModulesUnknown] = useState(false);
  useEffect(() => {
    if (session === null) return;
    setModulesUnknown(false);
    modulesOffNow().catch(() => setModulesUnknown(true));
  }, [session]);

  useEffect(() => {
    let cancelled = false;
    let attempt = 0;

    const check = () => {
      currentSession()
        .then((found) => {
          if (cancelled) return;
          /*
           * Their own choice, before anything is drawn with it. Null means they
           * have never chosen, and the browser's guess stands.
           *
           * True means the page is reloading into another language, and there
           * is nothing for this tab to draw: setting state now would render a
           * screen in the old one for the moment before it goes.
           */
          if (adoptLanguage(found?.language)) return;
          adoptTimeZone(found?.timeZone);
          setSession(found);
          setReachable(true);
          setCheckingSession(false);
        })
        .catch(() => {
          if (cancelled) return;
          setReachable(false);
          attempt += 1;
          // Backs off to five seconds and keeps going: a restart takes about that
          // long, and the page should simply carry on once it is back.
          window.setTimeout(check, Math.min(1000 * attempt, 5000));
        });
    };

    check();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (session === null) {
      setHome(undefined);
      return;
    }
    if (session.admin) {
      setHome('/admin');
      return;
    }
    // Non-admins land on the first workspace their roles grant.
    fetchWorkspaces(0, 1)
      .then((page) => setHome(page.content[0] === undefined ? null : `/workspace/${page.content[0].id}`))
      .catch(() => setHome(null));
  }, [session]);

  const handleSignIn = useCallback(async (credentials: Credentials) => {
    setHome(undefined);
    const signedIn = await login(credentials);
    if (adoptLanguage(signedIn.language)) return;
    adoptTimeZone(signedIn.timeZone);
    setSession(signedIn);
  }, []);

  const handleSignOut = useCallback(async () => {
    await logout();
    setSession(null);
  }, []);

  /*
   * Not the login page: being unable to reach the server is not being signed out,
   * and a form that cannot work is a worse answer than saying what is wrong.
   */
  if (!reachable && session === null) {
    return (
      <div className={styles.unreachable} role="status">
        <p className={styles.unreachableTitle}>{t('Cannot reach the server')}</p>
        <p className={styles.unreachableDetail}>
          {t('Trying again — this page will carry on by itself.')}
        </p>
      </div>
    );
  }

  if (checkingSession) return null;
  if (session !== null && home === undefined) return null;
  if (session !== null && modulesOff === null && !modulesUnknown) return null;

  const signedInHome = home === null ? '/no-workspaces' : (home ?? '/no-workspaces');
  /*
   * Where somebody was going when they were sent to sign in: a page of this
   * interface, its query and fragment kept, and where signing in takes them
   * instead of their home. A link from a mail, a notification, or the desktop
   * app's "Open in Orknux" (which names its files in the query) used to land on
   * the home page once they had signed in, and what it was for was gone.
   */
  const goingTo = returnAddress(location.state) ?? returnAddress({ from: new URLSearchParams(location.search).get('from') });

  /*
   * Each page's code arrives when it is first opened (see `routes.tsx`). Only the
   * first page of a visit ever shows this: a move between pages is a transition,
   * so the page being left stays on the screen until the next one has arrived.
   */
  return (
    <Suspense
      fallback={
        <div className={styles.pageLoading}>
          <Loader />
        </div>
      }
    >
      <Routes>
        <Route
          path="/login"
          element={
            session ? (
              goingTo && servedByServer(goingTo) ? (
                <LeaveFor address={goingTo} />
              ) : (
                <Navigate to={goingTo ?? signedInHome} replace />
              )
            ) : (
              <LoginPage onSubmit={handleSignIn} onResetPassword={() => navigate('/forgot-password')} />
            )
          }
        />
        {/*
          The two screens somebody reaches without being anybody, and the only ones
          besides sign-in that are not in `PAGES`: those are the pages the palette
          offers to a person who is signed in, and neither of these is a place to go
          - one is a form for somebody who cannot get in, and the other is where a
          link in a mail lands. Not redirected away when a session exists either: a
          link followed on a shared machine is still that link's business.
        */}
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        {/* A pairing link opened in a browser rather than pasted into a client: says where it goes. */}
        <Route path="/pair/:code" element={<PairLinkPage />} />
        {/*
          Every page, from the one list that also feeds Quick actions. Written out as
          forty-nine near-identical blocks before this, each repeating the same guard —
          which is how two pages came to exist without ever appearing in the palette.
          A page is now one entry in `navigation.ts` and one element in `routes.tsx`,
          and neither compiles without the other.
        */}
        {PAGES.map((page) => (
          <Route
            key={page.path}
            path={page.path}
            element={
              session === null ? (
                <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}${location.hash}` }} />
              ) : page.access === 'admin' && !session.admin ? (
                // Signed in, but this is not theirs: their own home, not the login
                // screen, which would be a lie about why they cannot see it.
                <Navigate to={signedInHome} replace />
              ) : (
                <ModuleGate
                  path={page.path}
                  session={session}
                  off={modulesOff ?? NOTHING_OFF}
                  onSignOut={handleSignOut}
                  page={() => PAGE_ELEMENTS[page.path](session, handleSignOut)}
                />
              )
            }
          />
        ))}
        {/* Explore was called Analysis while 1.2.0 was being built; a link from then still lands. */}
        <Route path="/workspace/:workspaceId/analysis/*" element={<AnalysisMoved />} />
        <Route path="*" element={<Navigate to={session ? signedInHome : '/login'} replace />} />
      </Routes>
    </Suspense>
  );
}

/** An /analysis/ address, at the same place under /explore/ - its query and fragment kept. */
function AnalysisMoved() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={pathname.replace(/\/analysis(\/|$)/, '/explore$1') + search + hash} replace />;
}

/** The address a sign-in was asked from, when it is a page of this interface; never the sign-in page or another site. */
/**
 * An address the server answers itself rather than a page of this interface - a
 * hosted page under /api/artifacts, an attachment. The server sends a signed-out
 * browser that opened one to /login?from=..., and the router cannot show it, so
 * signing in leaves for it with a full page load.
 */
function servedByServer(address: string): boolean {
  return address.startsWith('/api/');
}

function LeaveFor({ address }: { address: string }) {
  useEffect(() => {
    window.location.replace(address);
  }, [address]);
  return null;
}

function returnAddress(state: unknown): string | null {
  const from = (state as { from?: unknown } | null)?.from;
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//') || from.startsWith('/\\') || from.startsWith('/login')) return null;
  return from;
}
