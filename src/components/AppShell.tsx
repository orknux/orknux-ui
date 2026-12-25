import type { CSSProperties } from 'react';
import { WorkspaceMenu } from './WorkspaceMenu';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import type { Workspace } from '../api/workspaces';
import { cachedWorkspaces, loadWorkspaces, onWorkspacesChanged } from '../session/workspaces';
import bookIcon from '../assets/book.svg';
import chevronDown12Icon from '../assets/chevron-down-12.svg';
import doorOpenIcon from '../assets/door-open.svg';
import { OrknuxMark } from './OrknuxMark';
import settingsIcon from '../assets/settings.svg';
import shieldIcon from '../assets/shield.svg';
import xIcon from '../assets/x.svg';
import { rememberWorkspace, useLastWorkspaceId } from '../session/lastWorkspace';
import { TOP_SECTIONS, perspectiveShown, sectionAt, sectionHome, sectionLabel, whereAt, workspaceSwitchPath } from '../navigation';
import { useModulesOff } from '../session/modules';
import { useAuthentication } from '../session/authentication';
import { useInstallation } from '../session/installation';
import { setSidebarCollapsed, useSidebarCollapsed } from '../session/sidebar';
import { Attribution } from './Attribution';
import { CommandPalette } from './CommandPalette';
import { askBeforeLeaving } from './leaveGuard';
import { NotificationBell } from './NotificationBell';
import { QuickChat } from './QuickChat';
import { PodcastDock } from './PodcastDock';
import { CornerButtons } from './CornerButtons';
import { McpConnect } from './McpConnect';
import { DeviceIndicators } from './DeviceIndicators';
import { FooterPins } from './FooterPins';
import { usePinHere } from '../session/pagePins';
import type { PinHere } from '../session/pagePins';
import pinIcon from '../assets/pin.svg';
import pinFilledIcon from '../assets/pin-filled.svg';
import { useMyDevices } from '../api/devices';
import styles from './AppShell.module.css';
import { ResizeHandle, useDragSize } from './DragSize';
import { connectedServer, disconnectFromServer } from '../session/desktop';
import { startDesktopNews } from '../session/desktopNews';
import { startWorkspacePresence } from '../session/presence';
import { t } from '../i18n';

export interface AppShellUser {
  name: string;
  username?: string;
  role: string;
  initials: string;
  /** From the directory's mail attribute; the menu drops the line when absent. */
  email?: string;
  /**
   * Holds the installation's admin role.
   *
   * Carried on the user rather than asked for by each page, because it decides
   * whether the corner offers the admin section at all — and a page that forgot
   * to say would otherwise offer it to everybody.
   */
  admin: boolean;
}

export interface AppShellProps {
  user: AppShellUser;
  /**
   * Ignored. Which link is current comes from the address, through the
   * registry (issue #110).
   *
   * It used to be one of `workspace | chat | docs | admin | none`, passed by
   * every page. A workspace is three sections now — AI, Workflow, Workspace —
   * so `workspace` no longer says which, and answering it per page would have
   * written down in fifty files what `navigation.ts` already knows. Removed
   * from every caller but `pages/chat`, which is being worked on elsewhere
   * right now; the prop goes when those two lines do.
   *
   * @deprecated
   */
  section?: string;
  /** Which workspace the section links point into; they are inert without one. */
  workspacePath?: string;
  /**
   * Whether the admin section is offered — the button in the corner, and the
   * admin pages in Quick actions.
   *
   * Defaults to what [user.admin] says, which is the answer: a page passing it
   * is only repeating the session. It used to default to `true`, so the pages
   * that did not pass it — the manual, a workspace's settings — offered an admin
   * button to anybody who opened them.
   */
  showAdmin?: boolean;
  /** Page-specific sidebar content. Null when the page hides the sidebar. */
  sidebar: ReactNode;
  /** The workflow editor fills the workspace itself. */
  hideSidebar?: boolean;
  /**
   * Where the sidebar's dragged width is remembered, for a page whose sidebar
   * holds things worth reading whole - the chat list, whose names are cut off at
   * the shell's width. Left out, the column is the shell's fixed width.
   */
  sidebarResizeKey?: string;
  /**
   * This page fills the frame and owns its own bottom edge.
   *
   * Every other page is given room at the foot for the floating assistant
   * launcher. A page whose last element is meant to touch the bottom - the
   * chat's composer - must not be, and pushing it up by that clearance is
   * exactly what broke it (issue #115). Separate from `hideSidebar`, because
   * the chat has a sidebar and still owns its bottom.
   */
  fills?: boolean;
  /**
   * What is open here — the workflow being edited, the issue being read — for
   * the browser tab.
   *
   * Left out by a page that is a list rather than a thing, and left out while
   * the thing is still on its way: the shell falls back to the section's own
   * name, so a tab says "Tools" for the moment before it can say which tool,
   * and never says `undefined` or an id.
   */
  title?: string;
  /**
   * Scrolls the content rather than the window, which is what every page does
   * unless it [fills] the frame itself.
   *
   * It used to be asked for page by page, and the list pages - Agents, Tools,
   * Sessions and twenty more - did not ask: past a window's height the whole
   * document scrolled, and the attribution strip and the top bar rode out of
   * view on those pages and on no others. Only the Ask AI and Orknux MCP
   * buttons float; the strip stays at the foot of the window everywhere.
   */
  scrollContent?: boolean;
  /**
   * Whether the floating quick chat is offered. Off on a page with a chat of
   * its own down the side - the function editor's - where it would be a
   * second box to ask the same question in, about the same thing.
   */
  quickChat?: boolean;
  /**
   * What the content is keyed by instead of the path, for a page whose paths
   * are places in one document rather than pages of their own. The manual's
   * `/docs/<page>` is a place to scroll to; keyed by the path, choosing one
   * threw the whole manual away and drew it again, a freeze of seconds.
   */
  contentKey?: string;
  /**
   * The content arrives where it is, with no entrance. For a move between two
   * pages that share what is drawn around them - the tracker's menu beside
   * Issues and every board - where the slide made the part that stayed the
   * same look as if it jumped.
   */
  still?: boolean;
  onSignOut?: () => void;
  children: ReactNode;
}

/** How many workspaces to look at when deciding where the section links go. */
const WORKSPACE_LOOKUP = 100;

/**
 * Which workspace the section links point into when the page they are drawn on
 * knows of none: the workspace last looked at, or the first one visible.
 * Without it all three are dead on every admin page but the dashboard.
 */
function useWorkspaceFallback(needed: boolean): string | undefined {
  const [path, setPath] = useState<string | undefined>(undefined);
  /*
    Watched rather than read once. On a page that names no workspace the
    selector is the only thing that says which one is current, so a fallback
    that read the remembered id at mount went on naming the old workspace after
    somebody had chosen another — the corner correcting itself back (#250).
  */
  const remembered = useLastWorkspaceId();

  useEffect(() => {
    if (!needed) return;
    // The remembered id is checked rather than trusted: it outlives the
    // workspace it names, and a tab pointing at a workspace nobody can see is
    // worse than one pointing at the first they can.
    // Through the same cache the sidebar uses, so the tab and the selector agree
    // and two mounts do not make two requests for one list.
    loadWorkspaces(WORKSPACE_LOOKUP)
      .then((workspaces) => {
        const live = workspaces.find((entry) => entry.id === remembered) ?? workspaces[0];
        setPath(live === undefined ? undefined : `/workspace/${live.id}`);
      })
      .catch(() => setPath(undefined));
  }, [needed, remembered]);

  return path;
}

/** The product's own site, where the mark in the corner goes. */
const WEBSITE = 'https://orknux.ai';

/** What the tab says when there is nothing else to say. */
const PRODUCT = 'Orknux';

/**
 * Names the tab after whatever this page is showing: `<what is open> - Orknux`.
 *
 * The product name goes last because a tab strip with a dozen tabs in it cuts
 * the end off, and the half worth keeping is the half that says which of the
 * dozen this one is. Somebody with three of these open is looking for an issue
 * and a workflow, not for three tabs all beginning "Orknux".
 *
 * Here rather than on each page, which is the point: a page written tomorrow is
 * named after its section without anybody remembering to do anything, because
 * every screen in this application is drawn inside this shell and the section
 * is already written down in `navigation.ts`. A page that opens one thing says
 * so by passing its name, and that is the only line it has to write.
 */
function useDocumentTitle(title: string | undefined, pathname: string) {
  // The section is what the tab says until the thing arrives — and on the pages
  // that are a section and nothing else, what it keeps saying.
  const named = title ?? sectionAt(pathname)?.goTo.label;

  useEffect(() => {
    document.title = named === undefined ? PRODUCT : `${named} - ${PRODUCT}`;
    // Back to the bare product name on the way out, so the tab does not still
    // name a tool while the login form is on screen.
    return () => {
      document.title = PRODUCT;
    };
  }, [named]);
}

/**
 * Lands on the part of the page that was asked for.
 *
 * Issue #361. "Go to" can now reach a section of a page - the workspace's
 * secrets, the MCP servers, one heading of the settings - and a section is an
 * address with a fragment on it. The browser only scrolls to a fragment on a
 * full page load; a router navigation puts it in the address and leaves the page
 * where it was, which reads as a control that did nothing.
 *
 * Here rather than in each page, because it is one rule and ten pages, and the
 * ninth one to be written by hand is where it would be forgotten.
 *
 * Kept there rather than scrolled to once. A page's sections are drawn as its
 * answers land, so the heading is usually not there when this first runs - and
 * worse, it is there and then moves: the settings page grew by several hundred
 * pixels above the section after the first scroll, which put the section back
 * below the fold and left the control looking broken. So it keeps asking until
 * the section is seated, and stops the moment it is.
 *
 * Bounded, and it stops at the first success rather than holding the page: a
 * fragment naming nothing is a stale link and not a reason to keep looking, and
 * a reader who scrolls away after it has landed is not dragged back.
 */
function useSectionArrival(pathname: string, hash: string) {
  useEffect(() => {
    const wanted = hash.replace(/^#/, '');
    if (wanted === '') return;

    let live = true;
    const until = Date.now() + 8_000;

    const seat = () => {
      if (!live) return;

      const found = document.getElementById(wanted);
      if (found !== null) {
        const top = found.getBoundingClientRect().top;
        // The content, on every page held to the window; the window itself only where nothing nearer scrolls.
        const scroller = scrollerOf(found);
        /*
         * What is left to scroll, not what there was. The last section of a
         * page cannot reach the top - the page runs out first - so a rule about
         * the total would keep scrolling a page that is already at its end.
         */
        const left = scroller === null ? 0 : scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;

        // Seated: at the top, or as near it as a page with nothing left to
        // scroll can put it. Either way there is nothing further to do.
        if (top <= SEATED || left <= 1) return;
        found.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }

      if (Date.now() < until) window.setTimeout(seat, 200);
    };
    seat();

    return () => {
      live = false;
    };
  }, [pathname, hash]);
}

/** How near the top counts as landed on, in pixels; a heading has a margin. */
const SEATED = 120;

/** The nearest box around [element] that scrolls up and down, or the window's. */
function scrollerOf(element: Element): Element | null {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight) return at;
  }
  return document.scrollingElement;
}

/** The sidebar's width where a page lets it be dragged: the shell's own to begin with, and bounds either way. */
const SIDEBAR_DEFAULT = 240;
const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 560;

export function AppShell({
  user,
  workspacePath,
  sidebar,
  hideSidebar = false,
  fills = false,
  scrollContent = !fills,
  quickChat = true,
  contentKey,
  still = false,
  showAdmin,
  title,
  onSignOut,
  children,
  sidebarResizeKey,
}: AppShellProps) {
  /*
   * Dragged on a page that asks for it - always called, so the hooks stay in
   * one order; a page that does not ask gets the shell's own width.
   */
  const sidebarDragged = useDragSize({
    storageKey: sidebarResizeKey ?? 'orknux.sidebar.width.unused',
    initial: SIDEBAR_DEFAULT,
    min: SIDEBAR_MIN,
    max: SIDEBAR_MAX,
    edge: 'right',
  });
  const sidebarDrag = sidebarResizeKey === undefined ? null : sidebarDragged;
  const workspaceFallback = useWorkspaceFallback(workspacePath === undefined);
  const { pathname, hash } = useLocation();
  useSectionArrival(pathname, hash);
  const collapsed = useSidebarCollapsed();
  const installation = useInstallation();
  /*
    How this installation signs people in, which on all but one of them is
    nothing the shell has to draw. Null until the server has answered: the notice
    below says the door is open, and that is not a thing to guess at.
  */
  const authentication = useAuthentication();
  const notice = authentication?.notice ?? null;
  // The desktop app's notifications, once for the page; nothing in a browser. See session/desktopNews.
  useEffect(() => startDesktopNews(), []);

  // The session's answer unless a page insisted on one, so the admin button and
  // the admin half of Quick actions appear together and only for an administrator.
  const canAdmin = showAdmin ?? user.admin;
  const workspaceHere = workspacePath ?? workspaceFallback;
  // Looking at a workspace is what makes a person online in it, for @online in a channel (#46).
  const presentIn = /^\/workspace\/(\d+)/.exec(workspaceHere ?? '')?.[1];
  useEffect(() => (presentIn === undefined ? undefined : startWorkspacePresence(presentIn)), [presentIn]);
  /*
    Which part of the product this address is in, from the registry. Everything
    that used to read the `section` prop reads this: the lit link, the two round
    ones in the corner, and whether the floating assistant is drawn.
  */
  const where = whereAt(pathname);
  const devices = useMyDevices();
  // The page open now as something to pin: the top bar's toggle and Quick actions share it.
  const pinHere = usePinHere(title);

  useDocumentTitle(title, pathname);

  /*
   * Pinned to the window for both kinds of page that own their own scrolling.
   *
   * `scrollContent` scrolls inside the content and `fills` hides what does not
   * fit, and neither can do anything unless the frame around them stops at the
   * window's edge: without `shellFixed` the flex chain simply gets taller, as
   * the rule itself says. Issue #307 is what that looks like from outside - the
   * chat composer grows a line at a time, and with a conversation already on
   * screen the column ends up taller than the window, so the page scrolls and
   * the send panel goes below the fold. It is only visible on a chat with
   * something in it, which is why an empty installation looks fine.
   */
  const pinned = scrollContent || fills;

  /*
   * The drawer a phone opens from the top bar: the sections the bar has no room
   * for, and the page's own menu under them. Shut whenever the address changes,
   * because choosing somewhere in it is the usual way out of it, and by Escape.
   * On a wide window the drawer is not drawn as one and this is never set.
   */
  const [drawerOpen, setDrawerOpen] = useState(false);
  useEffect(() => setDrawerOpen(false), [pathname]);
  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  /* Where each section goes from here, for the bar and for the drawer alike. */
  const modulesOff = useModulesOff();
  const sections = TOP_SECTIONS.flatMap((name) => {
    /*
      Chat is dropped rather than disabled where the installation has
      none: a link that leads to "this is turned off" is a worse answer
      than no link. Absent while the settings are unknown, so it does
      not appear and vanish a moment later.
    */
    if (name === 'Chat' && installation?.chatEnabled !== true) return [];
    /*
      A perspective switched off in Admin -> Settings -> Modules, or every
      page of one, is in nobody's bar - administrators' included, who see
      what the people they switched it off for see. Absent while the answer is
      unknown, for the reason Chat is.
    */
    if (modulesOff === null || !perspectiveShown(name, modulesOff)) return [];

    /*
      The three workspace sections have nowhere to go until a workspace
      is known, and a link with no destination is drawn inert. Chat
      belongs to no workspace, so it always has one.
    */
    const to =
      workspaceHere === undefined && name !== 'Chat'
        ? undefined
        : sectionHome(name, workspaceHere ?? '', modulesOff);
    return [{ name, to }];
  });

  return (
    <div className={pinned ? `${styles.shell} ${styles.shellFixed}` : styles.shell}>
      {/*
        That this installation asks nobody to sign in, on every page rather than
        on one screen somebody might not open.

        Above the top bar and not dismissible, because the person it is written
        for is not the one who set it up: somebody inheriting an installation
        should not have to read an environment variable to find out that anybody
        who reaches it administers it. The sentence is the server's own, the same
        one the startup log and the Doctor screen use.
      */}
      {notice !== null && (
        <p className={styles.openNotice} role="status">
          {notice}
        </p>
      )}
      <header className={styles.topNav}>
        {/* Brand and sections travel together; the box between them is centred. */}
        <div className={styles.topLeft}>
        {/*
          The way into the drawer, drawn only on a narrow window, where the
          section links and the page's menu have no room beside the page.
        */}
        <button
          type="button"
          className={styles.menuButton}
          data-testid="shell-menu-button"
          aria-label={drawerOpen ? t('Close the menu') : t('Open the menu')}
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen((was) => !was)}
        >
          <span aria-hidden="true" />
          <span aria-hidden="true" />
          <span aria-hidden="true" />
        </button>
        {/*
          Out to the product's own site, and in a tab of its own.

          It leaves the application, which is the whole reason for the target:
          somebody with a half-written workflow open should not lose it to a
          click on the logo. That is how the two links in the footer already
          behave — the licence and the source — and this is the third link out
          of an interface that otherwise only goes to itself.

          Nothing is lost by it. The mark was inert before this, and the way
          back to a workspace is the section links immediately beside it.
        */}
        <a className={styles.brand} href={WEBSITE} target="_blank" rel="noreferrer noopener">
          <span className={styles.logoIcon}>
            {/* 24x20 is the mark's own ratio, and the size the website header uses. */}
            <OrknuxMark width={24} height={20} />
          </span>
          <p className={styles.wordmark}>ORKNUX</p>
        </a>

        {/*
          What is left on this side is where the work is: what a model is given
          to work with, the work itself, what the workspace is set up with, and
          the chat about all of it. Admin and the manual moved to the corner
          with the account (issue #106) — both are somewhere you step out to,
          not a section of the thing being worked on.

          Drawn from `TOP_SECTIONS`, in its order, going wherever the registry
          lists each section first. Nothing about which pages are in which
          section is decided here.
        */}
        <nav className={styles.navLinks} aria-label={t('Sections')}>
          <span className={styles.navDivider} aria-hidden="true" />
          {sections.map(({ name, to }) => (
            <TopNavLink key={name} to={to} current={where === name}>
              {sectionLabel(name)}
            </TopNavLink>
          ))}
        </nav>
        </div>

        {/* Between the sections and the account, where a location bar goes. */}
        <CommandPalette
          workspacePath={workspaceHere}
          showAdmin={canAdmin}
          showChat={installation?.chatEnabled === true}
          modulesOff={modulesOff ?? undefined}
          pinHere={pinHere}
        />

        {/*
          The corner: which workspace, then where else to go, then what is
          waiting, then who you are.

          One cell rather than several. This bar is a three-column grid — left,
          the centred search, right — and a fourth child made a fourth cell,
          which pushed the user block onto a row of its own underneath the
          header.

          The order runs from the broadest thing to the most personal, and it is
          also the order of how often it is used the other way round: the account
          stays on the outside edge where it has always been, so nothing anybody
          already knows where to find has moved. Between them a rule separates
          the selector — the one control that changes what the whole page is
          about — from the three small round things, which are tighter to each
          other than to their neighbours so five items read as three groups.
        */}
        <div className={styles.topRight}>
          <WorkspaceSwitcher workspacePath={workspaceHere} />
          <div className={styles.topRightIcons}>
            <PinToggle pinHere={pinHere} />
            <TopIconLink to="/docs" icon={bookIcon} label={t('Docs')} current={where === 'Docs'} />
            {/*
              Not rendered at all for anybody else, rather than hidden: a button
              drawn and then covered is still in the tab order and still read
              aloud, and the pages behind it refuse them anyway.
            */}
            {canAdmin && (
              <TopIconLink to="/admin" icon={shieldIcon} label={t('Admin')} current={where === 'Admin'} />
            )}
            <NotificationBell username={user.username} />
          </div>
          {/*
            No Logout where there is nothing to log out of. Signing out of an
            installation that asks nobody to sign in drops the session and lands
            on a form that cannot work, which reads as the product being broken
            rather than as the setting it is. The menu itself stays — Preferences
            is still somewhere to go.
          */}
          <UserMenu user={user} onSignOut={onSignOut} canSignOut={notice === null} />
        </div>
      </header>

      <div
        className={styles.workspace}
        // The column's width, where this page lets it be dragged; the collapse handle follows it.
        style={sidebarDrag !== null && !collapsed ? ({ '--sidebar-width': `${sidebarDrag.size}px` } as CSSProperties) : undefined}
      >
        {!hideSidebar && sidebarDrag !== null && !collapsed && (
          <ResizeHandle
            orientation="vertical"
            className={styles.sidebarResize}
            label={t('Width of the sidebar')}
            valueNow={sidebarDrag.size}
            valueMin={SIDEBAR_MIN}
            valueMax={SIDEBAR_MAX}
            title={t('Drag to change the width; double-click to put it back')}
            dragging={sidebarDrag.dragging}
            handlers={sidebarDrag.handlers}
          />
        )}
        {/*
          On a wide window this box is not drawn at all (`display: contents`) and
          the column below sits beside the page exactly as it always has. On a
          narrow one it is the drawer: the sections first, since the top bar
          has no room for them, then the page's own menu.
        */}
        {drawerOpen && <div className={styles.drawerBackdrop} onClick={() => setDrawerOpen(false)} aria-hidden="true" />}
        <div
          className={drawerOpen ? `${styles.drawer} ${styles.drawerOpen}` : styles.drawer}
          data-testid="shell-drawer"
          // A link chosen in it is somewhere gone to, even the page already open, where the address does not change.
          onClick={(event) => {
            if (drawerOpen && (event.target as Element).closest('a') !== null) setDrawerOpen(false);
          }}
        >
          <div className={styles.drawerSections} data-testid="drawer-sections">
            <div className={styles.drawerHead}>
              <span className={styles.drawerTitle}>{t('Sections')}</span>
              <button type="button" className={styles.drawerClose} onClick={() => setDrawerOpen(false)} aria-label={t('Close the menu')}>
                <img src={xIcon} alt="" width={14} height={14} />
              </button>
            </div>
            <nav className={styles.drawerLinks} aria-label={t('Sections')}>
              {sections.map(({ name, to }) => (
                <TopNavLink key={name} to={to} current={where === name}>
                  {sectionLabel(name)}
                </TopNavLink>
              ))}
              <TopNavLink to="/docs" current={where === 'Docs'}>
                {t('Docs')}
              </TopNavLink>
              {canAdmin && (
                <TopNavLink to="/admin" current={where === 'Admin'}>
                  {t('Admin')}
                </TopNavLink>
              )}
            </nav>
          </div>
          {!hideSidebar && (
            <nav
              className={collapsed ? `${styles.sidebar} ${styles.sidebarCollapsed}` : styles.sidebar}
              aria-label={t('Primary')}
              data-shell-sidebar=""
              // Following the pointer at once while dragged, not easing after it.
              style={sidebarDrag?.dragging ? { transition: 'none' } : undefined}
            >
              {sidebar}
            </nav>
          )}
        </div>
        {!hideSidebar && (
          /*
            The handle that shuts the column, on the edge it moves.

            It belongs to the shell rather than to each sidebar - it is the
            column being collapsed, not what happens to be in it - and it has now
            been in four wrong places (issue #108): the attribution strip
            underneath, where it fell below the fold; a row of its own at the
            top; stuck to the view, which floated it over the menu as the page
            scrolled; and tucked against the first item, where a glyph centred in
            its hit area still read as part of that row.

            A sibling of the column rather than a child, because a collapsed
            column clips its own overflow to hide the labels, and anything
            straddling that edge from the inside would be cut in half. It is
            anchored to whichever width the column currently has, so it follows
            the edge when the edge moves.
          */
          <button
            type="button"
            className={collapsed ? `${styles.edgeHandle} ${styles.edgeHandleShut}` : styles.edgeHandle}
            onClick={() => setSidebarCollapsed(!collapsed)}
            aria-label={collapsed ? t('Expand the menu') : t('Collapse the menu')}
            aria-expanded={!collapsed}
            title={collapsed ? t('Expand the menu') : t('Collapse the menu')}
          >
            <img src={chevronDown12Icon} alt="" width={12} height={12} />
          </button>
        )}
        {/*
          Keyed by the path so React replaces the node on navigation, which is
          what restarts the entrance animation. The editor fills the workspace
          itself and is left alone: animating a canvas that then measures itself
          makes it measure the wrong thing.
        */}
        <main
          key={hideSidebar ? undefined : (contentKey ?? pathname)}
          className={
            [
              styles.content,
              hideSidebar ? styles.contentFlush : still ? '' : styles.contentEnter,
              fills ? styles.contentFills : '',
              scrollContent ? styles.contentScroll : '',
            ]
              .filter(Boolean)
              .join(' ')
          }
        >
          {children}
        </main>
      </div>

      {/*
        Mounted here rather than per page, which is what "on every page" has to
        mean: a page that forgot to include it would be the one page somebody
        had a question about. It shows itself only where the workspace has
        chosen a model for it.

        Except in the chat, where it would be a second, smaller conversation
        floating over the one already open — two boxes to type a question into,
        one of which keeps no history.
      */}
      {/*
        Orknux MCP beside it, on the same pages: how to reach this workspace
        from an AI client somewhere else. Not in the chat either, where the
        corner is the composer's.
      */}
      {where !== 'Chat' && (
        <CornerButtons>
          <DeviceIndicators admin={user.admin} />
          <McpConnect workspacePath={workspaceHere} admin={user.admin} connected={devices?.mcp} />
          {quickChat && <QuickChat workspacePath={workspaceHere} userName={user.name} />}
        </CornerButtons>
      )}

      {/*
        The podcast episode playing, on every page, so it keeps playing - and
        can be paused - wherever somebody goes after pressing play in Feeds.
        Drawn only while there is one.
      */}
      <PodcastDock />

      {/*
        The attribution the licence asks to be kept visible. In the shell rather
        than on a page, for the same reason: every signed-in screen is drawn
        inside this, so there is no screen it can be missing from.
      */}
      <footer className={where === 'Chat' ? `${styles.attributionBar} ${styles.attributionBarChat}` : styles.attributionBar} data-shell-footer="">
        {/*
          The person's pinned pages, at the left end of the same line, level
          with the attribution and the client pills: a page they keep going
          back to, one click from every other page.
        */}
        <FooterPins inline={where === 'Chat'} />
        <Attribution compact />
        {/*
          The chat page's corner is its composer's, so the clients and Orknux
          MCP stand here instead, at the right where the corner is everywhere else, and smaller: whether they are connected is what a
          person about to ask for something on their own computer needs to see.
        */}
        {where === 'Chat' && (
          <div className={styles.footerClients} data-testid="footer-clients">
            <DeviceIndicators admin={user.admin} compact />
            <McpConnect workspacePath={workspaceHere} admin={user.admin} connected={devices?.mcp} compact />
          </div>
        )}

      </footer>
    </div>
  );
}

/**
 * The top-bar user block. Clicking it opens the account menu, which is where
 * signing out lives; without an [onSignOut] handler the block stays inert.
 */
function UserMenu({
  user,
  onSignOut,
  /**
   * Whether there is anything to sign out of. False only where the installation
   * asks nobody to sign in, and the item is dropped rather than disabled: a
   * greyed-out Logout invites the question of whose permission is missing, and
   * nobody's is.
   */
  canSignOut = true,
}: {
  user: AppShellUser;
  onSignOut?: () => void;
  canSignOut?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const onPreferences = useLocation().pathname.startsWith('/preferences');

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const userBlock = (
    <>
      <span className={styles.userText} title={`${user.name}\n${user.role}`}>
        <span className={styles.userName}>{user.name}</span>
        <span className={styles.userRole}>{user.role}</span>
      </span>
      <span className={styles.avatar} aria-hidden="true">
        {user.initials}
      </span>
    </>
  );

  if (onSignOut === undefined) {
    return (
      <div className={onPreferences ? `${styles.userMenu} ${styles.userMenuCurrent}` : styles.userMenu}>
        {userBlock}
      </div>
    );
  }

  return (
    <div className={styles.userMenuWrapper} ref={container}>
      {/*
        Marked while Preferences is open, the way a section link is marked while
        its section is: the account block is how that page was reached, so it is
        where somebody looks to see they are still in it.
      */}
      <button
        type="button"
        className={
          onPreferences
            ? `${styles.userMenu} ${styles.userMenuButton} ${styles.userMenuCurrent}`
            : `${styles.userMenu} ${styles.userMenuButton}`
        }
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${user.name}`}
      >
        {userBlock}
      </button>

      {open && (
        <div className={styles.userDropdown} role="menu">
          <Link
            to="/preferences"
            className={styles.menuItem}
            role="menuitem"
            onClick={() => setOpen(false)}
          >
            <img src={settingsIcon} alt="" width={14} height={14} />
            {t('Preferences')}
          </Link>
          {connectedServer() !== null && (
            <button
              type="button"
              className={styles.logOut}
              role="menuitem"
              data-testid="disconnect-from-server"
              title={connectedServer() ?? undefined}
              onClick={() => {
                setOpen(false);
                disconnectFromServer();
              }}
            >
              <img src={doorOpenIcon} alt="" width={14} height={14} />
              {t('Disconnect from server')}
            </button>
          )}
          {canSignOut && <span className={styles.menuRule} aria-hidden="true" />}
          {canSignOut && (
            <button
              type="button"
              className={styles.logOut}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSignOut();
              }}
            >
              <img src={doorOpenIcon} alt="" width={14} height={14} />
              {t('Logout')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * One of the small round destinations in the corner — the manual, the admin
 * section.
 *
 * A link with a name rather than an icon in a div: it is read aloud as "Docs,
 * link", it is in the tab order where it is on screen, and the browser's own
 * open-in-a-new-tab works on it. The title says the same thing to a pointer,
 * since the label itself is not drawn.
 */
function TopIconLink({
  to,
  icon,
  label,
  current,
}: {
  to: string;
  icon: string;
  label: string;
  current: boolean;
}) {
  return (
    <Link
      to={to}
      className={current ? `${styles.iconLink} ${styles.iconLinkCurrent}` : styles.iconLink}
      aria-label={label}
      aria-current={current ? 'page' : undefined}
      title={label}
    >
      <img src={icon} alt="" width={16} height={16} />
    </Link>
  );
}

/**
 * Pins the page open now, or unpins it: an outline pin that turns filled, in
 * the accent, while the page is pinned.
 *
 * In the top bar because that is where somebody looks for something to do with
 * the whole page; it stood at the left end of the footer before, alone while
 * nothing was pinned, and a lone icon down there said nothing about what it was
 * for. Its own class rather than `iconLink`, so a phone keeps it when the
 * manual and Admin go to the drawer: there is nowhere else on a phone to pin
 * from but Quick actions.
 *
 * The glyph is masked rather than drawn, so its ink is a token and follows the
 * theme and the accent; an `<img>` keeps the colour baked into its file.
 */
function PinToggle({ pinHere }: { pinHere: PinHere }) {
  const pinned = pinHere.current !== null;
  const label = pinned ? t('Unpin this page') : t('Pin this page');
  const glyph = pinned ? pinFilledIcon : pinIcon;
  return (
    <button
      type="button"
      className={pinned ? `${styles.pinToggle} ${styles.pinToggleOn}` : styles.pinToggle}
      onClick={pinHere.toggle}
      aria-label={label}
      aria-pressed={pinned}
      title={label}
      data-testid="pin-toggle"
    >
      <span
        className={styles.pinMark}
        style={{ maskImage: `url("${glyph}")`, WebkitMaskImage: `url("${glyph}")` }}
        data-pin-mark=""
        aria-hidden="true"
      />
    </button>
  );
}

/**
 * Which workspace, in the corner.
 *
 * It was under the logo, in the sidebar, which meant it was missing from every
 * screen with no sidebar — the manual, the chat, the admin section — and those
 * are exactly the screens somebody comes back to a workspace from. Here it is on
 * every screen, because the shell is.
 *
 * Nothing about *where* switching lands is decided here: that is
 * `workspaceSwitchPath`, unchanged from where the sidebar called it. A list page
 * keeps its place, a page about one thing falls back to its list, and a screen
 * belonging to no workspace goes to the new workspace's front page.
 */
function WorkspaceSwitcher({ workspacePath }: { workspacePath?: string }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // From the cache first, so moving between pages does not empty and refill it.
  const [workspaces, setWorkspaces] = useState<Workspace[]>(() => cachedWorkspaces() ?? []);

  useEffect(() => {
    const read = () =>
      loadWorkspaces(WORKSPACE_LOOKUP)
        .then(setWorkspaces)
        // A list that cannot be fetched is a selector that is not drawn, not an
        // error over somebody's page.
        .catch(() => undefined);

    read();
    // And again whenever the list is known to have changed. A workspace created
    // from the admin screen navigates nowhere, so without this the selector
    // keeps whatever it fetched when the page opened - on the first workspace,
    // nothing, which is a selector that never appears.
    return onWorkspacesChanged(read);
  }, []);

  const selectedId = workspacePath?.split('/').pop() ?? '';
  // Nothing to select yet — no workspaces, or the fallback still on its way.
  // Drawn with a value matching no option, a select shows an empty box.
  if (!workspaces.some((workspace) => workspace.id === selectedId)) return null;

  return (
    <>
      <WorkspaceMenu
        workspaces={workspaces}
        selectedId={selectedId}
        /*
          Where it lands is still `workspaceSwitchPath`'s answer and not this
          component's. What is new is asking first: the page underneath may be
          holding work the server has not been told about, and this control is
          not a link, so the guard that catches every other way out of an editor
          could not see it. Switching workspace halfway through writing an issue
          threw the issue away without a word - issue #234.

          Leaving is still the right destination. A half-written issue belongs
          to the workspace it was started in, and there is nowhere for it to go
          in the next one; what was wrong was going silently. So the guard gets
          first refusal, and where it takes the navigation this stays put and
          lets the dialog decide.
        */
        onSelect={(id) => {
          const to = workspaceSwitchPath(pathname, id);
          if (askBeforeLeaving(to)) return false;
          /*
            Written down here rather than by the page that is landed on.
            `WorkspaceSidebar` records it for every workspace page, which is
            every destination this had until the chat started staying where it
            is — and a switch that lands back on the chat has no sidebar to do
            it, so nothing would have told the chat which workspace it is now
            about.
          */
          rememberWorkspace(id);
          navigate(to);
          return true;
        }}
      />
      <span className={styles.topRightRule} aria-hidden="true" />
    </>
  );
}

function TopNavLink({ to, current, children }: { to?: string; current: boolean; children: ReactNode }) {
  const className = current ? `${styles.navLink} ${styles.navLinkCurrent}` : styles.navLink;

  if (to === undefined) {
    return (
      <span className={className} aria-disabled="true">
        {children}
      </span>
    );
  }

  return (
    <Link to={to} className={className} aria-current={current ? 'page' : undefined}>
      {children}
    </Link>
  );
}

/** Sidebar footer on the admin side. */
export function LdapStatus({ connected = true }: { connected?: boolean }) {
  return (
    <div className={styles.sidebarFooter}>
      <hr className={styles.divider} />
      <p className={styles.ldapStatus}>
        <span className={connected ? styles.statusDotOnline : styles.statusDotOffline} aria-hidden="true" />
        {connected ? t('LDAP Connected') : t('LDAP Unavailable')}
      </p>
    </div>
  );
}

export interface SidebarNavItemProps {
  /**
   * Usually a string. Takes nodes so a caller can mark part of it — the docs
   * search picks out the term it matched on inside the page's title.
   */
  label: ReactNode;
  icon: string;
  active?: boolean;
  /** Omitted while the destination does not exist yet. */
  to?: string;
  /** Small dot on the right, used for the current section on the admin sidebar. */
  indicator?: boolean;
}

export function SidebarNavItem({ label, icon, active = false, to, indicator = false }: SidebarNavItemProps) {
  const className = active ? `${styles.navItem} ${styles.navItemActive}` : styles.navItem;

  const body = (
    <>
      {/*
       * Masked rather than drawn: the icon files hardcode their stroke colour,
       * so an <img> is a fixed grey no CSS can reach. Masking takes the file's
       * alpha as the shape and paints it with background-color, which lets the
       * active item's icon carry the brand colour.
       */}
      <span
        className={styles.navIcon}
        /*
         * The quotes are load-bearing. Vite inlines these icons as data URIs
         * whose attributes are single-quoted, and an unquoted CSS url() token
         * cannot contain a quote character — the declaration is dropped and the
         * span renders as a solid block.
         */
        style={{ maskImage: `url("${icon}")`, WebkitMaskImage: `url("${icon}")` }}
        aria-hidden="true"
      />
      <span className={styles.navLabel}>{label}</span>
      {indicator && <span className={styles.activeIndicator} aria-hidden="true" />}
    </>
  );

  if (to === undefined) {
    return (
      <span className={className} aria-disabled="true">
        {body}
      </span>
    );
  }

  return (
    <Link to={to} className={className} aria-current={active ? 'page' : undefined}>
      {body}
    </Link>
  );
}
