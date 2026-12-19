import commandIcon from '../assets/command.svg';
import containerIcon from '../assets/container.svg';
import chartColumnIcon from '../assets/chart-column.svg';
import chartLineIcon from '../assets/chart-line.svg';
import monitorIcon from '../assets/monitor.svg';
import cloudDownloadIcon from '../assets/cloud-download.svg';
import fileTextIcon from '../assets/file-text.svg';
import globeIcon from '../assets/globe.svg';
import keyIcon from '../assets/key-round.svg';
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
import { pluginPagePath } from '../navigation';
import { usePluginPages } from '../session/pluginPages';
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
  | 'external-secrets'
  | 'boxes'
  | 'monitoring'
  | 'reports'
  | 'clients'
  | 'doctor'
  | 'updates'
  | 'settings';

/** The admin sidebar, shared by the workspaces, audit and settings screens. */
/** A plugin's Admin page, as `plugin:<plugin>/<page>`: which plugins add one is known only at run time. */
export type PluginAdminSection = `plugin:${string}/${string}`;

export function AdminSidebar({ active }: { active: AdminSection | PluginAdminSection }) {
  const added = usePluginPages().filter((page) => page.perspective === 'ADMIN');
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
      {/*
        Beside Networking: both are what the operator gave this server to work
        with - where it may reach, and the secrets mounted beside it.
      */}
      <SidebarNavItem
        label={t('External Secrets')}
        icon={keyIcon}
        active={active === 'external-secrets'}
        to="/admin/external-secrets"
      />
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
      {/* Recipes is a tab of Boxes rather than an entry of its own: a recipe is a box's. */}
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
      {/* What plugins add under Admin, after the installation's own pages. */}
      {added.map((page) => (
        <SidebarNavItem
          key={`${page.plugin}/${page.name}`}
          label={page.title}
          icon={puzzleIcon}
          active={active === `plugin:${page.plugin}/${page.name}`}
          to={pluginPagePath(page, '')}
        />
      ))}
      <hr className={styles.divider} />
    </>
  );
}
