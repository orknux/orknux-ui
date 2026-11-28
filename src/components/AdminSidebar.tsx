import commandIcon from '../assets/command.svg';
import containerIcon from '../assets/container.svg';
import bookOpenIcon from '../assets/book-open.svg';
import chartColumnIcon from '../assets/chart-column.svg';
import chartLineIcon from '../assets/chart-line.svg';
import monitorIcon from '../assets/monitor.svg';
import cloudDownloadIcon from '../assets/cloud-download.svg';
import fileTextIcon from '../assets/file-text.svg';
import globeIcon from '../assets/globe.svg';
import layersIcon from '../assets/layers.svg';
import packageIcon from '../assets/package.svg';
import plugIcon from '../assets/plug.svg';
import puzzleIcon from '../assets/puzzle.svg';
import radarIcon from '../assets/radar.svg';
import settingsIcon from '../assets/settings.svg';
import stethoscopeIcon from '../assets/activity.svg';
import shieldIcon from '../assets/lock-keyhole.svg';
import userIcon from '../assets/user.svg';
import { SidebarNavItem } from './AppShell';
import styles from './AdminSidebar.module.css';
import { t } from '../i18n';

export type AdminSection =
  | 'workspaces'
  | 'users'
  | 'roles'
  | 'audit'
  | 'mcp'
  | 'integrations'
  | 'plugins'
  | 'libraries'
  | 'templates'
  | 'networking'
  | 'boxes'
  | 'recipes'
  | 'monitoring'
  | 'reports'
  | 'clients'
  | 'doctor'
  | 'updates'
  | 'settings';

/** The admin sidebar, shared by the workspaces, audit and settings screens. */
export function AdminSidebar({ active }: { active: AdminSection }) {
  return (
    <>
      <SidebarNavItem label={t('Workspaces')} icon={commandIcon} active={active === 'workspaces'} to="/admin" />
      {/* Beside Workspaces, because what a role is for is which workspaces it opens. */}
      <SidebarNavItem label={t('Users')} icon={userIcon} active={active === 'users'} to="/admin/users" />
      <SidebarNavItem label={t('Roles')} icon={shieldIcon} active={active === 'roles'} to="/admin/roles" />
      <SidebarNavItem
        label={t('Audit Log')}
        icon={fileTextIcon}
        active={active === 'audit'}
        to="/admin/audit"
      />
      {/* Beside the Audit Log: both say who did what, and this one who came in over MCP and from where. */}
      <SidebarNavItem label={t('MCP')} icon={radarIcon} active={active === 'mcp'} to="/admin/mcp" />
      <SidebarNavItem
        label={t('Integrations')}
        icon={plugIcon}
        active={active === 'integrations'}
        to="/admin/integrations"
      />
      <SidebarNavItem
        label={t('Plugins')}
        icon={puzzleIcon}
        active={active === 'plugins'}
        to="/admin/plugins"
      />
      {/*
        Beside Plugins, because both are code loaded once for every workspace to
        use. What separates them is who calls it: the product calls a plugin's
        functions, and somebody's own function imports a library and calls it.
      */}
      <SidebarNavItem
        label={t('Libraries')}
        icon={packageIcon}
        active={active === 'libraries'}
        to="/admin/libraries"
      />
      {/*
        Beside Plugins, because both are things the installation offers to every
        workspace rather than things a workspace owns.
      */}
      <SidebarNavItem
        label={t('Templates')}
        icon={layersIcon}
        active={active === 'templates'}
        to="/admin/templates"
      />
      {/*
        Beside Plugins rather than beside Monitoring: this is something the
        installation is configured with, not something observed about it.
      */}
      <SidebarNavItem
        label={t('Networking')}
        icon={globeIcon}
        active={active === 'networking'}
        to="/admin/networking"
      />
      {/*
        Beside Networking, because both are about what this installation
        reaches that is not itself: one an address on the far side of a
        proxy, the other a sandbox an agent works in.
      */}
      <SidebarNavItem
        label={t('Boxes')}
        icon={containerIcon}
        active={active === 'boxes'}
        to="/admin/boxes"
      />
      {/* Under Boxes, because a recipe is a box's: each box says which catalogs it shows. */}
      <SidebarNavItem
        label={t('Recipes')}
        icon={bookOpenIcon}
        active={active === 'recipes'}
        to="/admin/recipes"
      />
      {/* Beside Monitoring: one says whether things work, this what they were used for. */}
      <SidebarNavItem
        label={t('Reports')}
        icon={chartColumnIcon}
        active={active === 'reports'}
        to="/admin/reports"
      />
      {/* Beside Reports, and separate from it: one is what was used, the other who connects - which client each person runs. */}
      <SidebarNavItem
        label={t('Clients')}
        icon={monitorIcon}
        active={active === 'clients'}
        to="/admin/clients"
      />
      <SidebarNavItem
        label={t('Monitoring')}
        icon={chartLineIcon}
        active={active === 'monitoring'}
        to="/admin/monitoring"
      />
      {/*
        Beside Monitoring, and separate from it: one asks whether things can be
        reached, the other whether this installation is configured to work at all.
      */}
      <SidebarNavItem
        label={t('Doctor')}
        icon={stethoscopeIcon}
        active={active === 'doctor'}
        to="/admin/doctor"
      />

      {/* Beside Doctor: what this server is, and what it could be instead. #584. */}
      <SidebarNavItem
        label={t('Updates')}
        icon={cloudDownloadIcon}
        active={active === 'updates'}
        to="/admin/updates"
      />

      <SidebarNavItem
        label={t('Settings')}
        icon={settingsIcon}
        active={active === 'settings'}
        to="/admin/settings"
      />
      <hr className={styles.divider} />
    </>
  );
}
