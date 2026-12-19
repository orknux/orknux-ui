import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

import type { Workspace } from '../api/workspaces';
import { pluginPagePath, pluginPageWhere, sectionAt, sectionLinks } from '../navigation';
import type { Where } from '../navigation';
import { rememberWorkspace } from '../session/lastWorkspace';
import { cachedWorkspaces, loadWorkspaces } from '../session/workspaces';
import { useModulesOff } from '../session/modules';
import { usePluginPages } from '../session/pluginPages';
import puzzleIcon from '../assets/puzzle.svg';
import { SidebarNavItem } from './AppShell';

export interface WorkspaceSidebarProps {
  workspaceId: string;
  /** Called with the workspaces once loaded, so pages can show the workspace's name. */
  onWorkspacesLoaded?: (workspaces: Workspace[]) => void;
}

const WORKSPACE_LIST_SIZE = 100;

/**
 * Which menu the address falls under when it falls under none.
 *
 * Only reachable if this column is drawn on a page the registry does not know,
 * which the router does not allow. A workspace's front page is the least
 * surprising place to be pointed at if it ever happens.
 */
const FALLBACK: Where = 'Flow';

/**
 * The menu down the side of a workspace page.
 *
 * There are three of these now — AI, Workflow and Workspace (issue #110) — and
 * this component is all three, because which one it is follows from the address
 * rather than from anything the page says. That is deliberate: a page used to
 * name its own menu entry (`active="agents"`), which meant every page stated
 * where it lived a second time, and the three sections would have made it a
 * third. The registry says it once; this reads it.
 */
export function WorkspaceSidebar({ workspaceId, onWorkspacesLoaded }: WorkspaceSidebarProps) {
  const { pathname } = useLocation();

  // So the top bar's section links and the workspace selector can come back
  // here from the admin side.
  useEffect(() => rememberWorkspace(workspaceId), [workspaceId]);

  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null);

  useEffect(() => {
    const known = cachedWorkspaces();
    // The page waits on this for the workspace's name, so a cached list has to
    // reach it now rather than after a round trip it does not need.
    if (known !== null) onWorkspacesLoaded?.(known);

    loadWorkspaces(WORKSPACE_LIST_SIZE)
      .then((list) => {
        setWorkspaces(list);
        onWorkspacesLoaded?.(list);
      })
      // A failed revalidation leaves the page with whatever the cache had, which
      // is almost certainly still right.
      .catch(() => undefined);
    // The callback is only a notification; re-running on its identity would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
    The nearest page above here that is somewhere to be — so the editor of one
    function marks Functions, and one agent's settings marks Agents, without
    either page saying so.
  */
  const here = sectionAt(pathname);
  const modulesOff = useModulesOff();
  /*
   * Settings is offered only to somebody who administers this workspace. Read
   * off the cached list rather than asked for, so the menu does not flicker;
   * until the list is known the link is left out, since a link that leads to a
   * refusal is worse than one that arrives a moment later.
   */
  const administered = (workspaces ?? cachedWorkspaces())?.find((one) => one.id === workspaceId)?.administered === true;
  // A module switched off in Admin -> Settings -> Modules is in nobody's menu, administrators' included.
  // A plugin's page names its section in its address; every other page is in the section it walks up to.
  const where = pluginPageWhere(pathname) ?? here?.goTo.where ?? FALLBACK;
  const links = sectionLinks(where, `/workspace/${workspaceId}`, modulesOff ?? undefined)
    .filter((link) => link.access !== 'workspace-admin' || administered);
  // The plugins' pages listed under this section, after the section's own: the server's list, not the registry's.
  const added = usePluginPages()
    .filter((page) => page.perspective !== 'ADMIN' && page.perspective === where.toUpperCase())
    .map((page) => ({ key: `${page.plugin}/${page.name}`, label: page.title, to: pluginPagePath(page, `/workspace/${workspaceId}`) }));

  return (
    <>
      {/*
        The workspace selector used to be here, under the logo. It is in the top
        right now, beside the account (issue #106), because it belongs to every
        screen and not only to the ones with this column on them. Where switching
        lands is still `workspaceSwitchPath`; the shell calls it.
      */}
      {links.map((link) => (
        <SidebarNavItem
          key={link.path}
          label={link.label}
          icon={link.icon}
          /* The pattern, not the address: `/workspace/1` and `/workspace/2` are
             the same entry of the same menu. */
          active={link.path === here?.path && pluginPageWhere(pathname) === undefined}
          to={link.to}
        />
      ))}
      {added.map((link) => (
        <SidebarNavItem key={link.key} label={link.label} icon={puzzleIcon} active={pathname === link.to} to={link.to} />
      ))}
    </>
  );
}
