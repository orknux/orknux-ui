import { useEffect, useMemo, useState } from 'react';

import { fetchModules, resetModules, setModuleEnabled } from '../../api/modules';
import type { OrknuxModule } from '../../api/modules';
import toggleOffIcon from '../../assets/toggle-off.svg';
import toggleOnIcon from '../../assets/toggle-on.svg';
import { FieldHint } from '../../components/FieldHint';
import { t, tf } from '../../i18n';
import { PAGES, TOP_SECTIONS, perspectiveId, sectionLabel, type Page } from '../../navigation';
import { forgetInstallation } from '../../session/installation';
import { forgetModules } from '../../session/modules';
import page from './AdminSettingsPage.module.css';
import styles from './ModulesSection.module.css';
import type { PendingWrite } from './LogLevelsSection';

export interface ModulesSectionProps {
  onPending: (writes: PendingWrite[]) => void;
  busy?: boolean;
}

/**
 * The interface's own word for a module, by the id the server's registry
 * gives it: a perspective's from the top bar, a page's from the menu that
 * lists it. The server's English where the interface knows no such id - a
 * module a newer server has and this interface does not.
 */
function labelOf(module: OrknuxModule): string {
  if (module.perspective === null) {
    const section = TOP_SECTIONS.find((one) => perspectiveId(one) === module.id);
    return section === undefined ? module.label : sectionLabel(section);
  }
  if (module.id === 'chat.chats') return t('Chats');
  if (module.id === 'chat.groups') return t('Channels');
  const listed = PAGES.find((one: Page) => one.module === module.id);
  return listed !== undefined && listed.goTo !== false ? listed.goTo.label : module.label;
}

/**
 * Admin -> Settings -> Modules: Orknux Modular's switches.
 *
 * Each perspective across the top is a module with a switch, and every page
 * under it is one too. Off takes it out of everybody's navigation - the top
 * bar, the menus, the phone's drawer, Quick actions - shows a plain
 * "switched off" screen at its address, and, where the server can tell its
 * doors apart, refuses them, withholds its tools from agents and stops its
 * background work. Flipped here and sent with the page's Save, like every
 * other switch on this page.
 */
export function ModulesSection({ onPending, busy = false }: ModulesSectionProps) {
  const [held, setHeld] = useState<OrknuxModule[] | null>(null);
  const [wanted, setWanted] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  function hold(modules: OrknuxModule[]) {
    setHeld(modules);
    setWanted(Object.fromEntries(modules.map((one) => [one.id, one.enabled])));
  }

  useEffect(() => {
    let abandoned = false;
    fetchModules()
      .then((modules) => {
        if (!abandoned) hold(modules);
      })
      .catch((cause: unknown) => {
        if (!abandoned) setError(cause instanceof Error ? cause.message : t('Could not read the modules.'));
      });
    return () => {
      abandoned = true;
    };
  }, []);

  useEffect(() => {
    if (held === null) {
      onPending([]);
      return;
    }
    const changed = held.filter((one) => wanted[one.id] !== undefined && wanted[one.id] !== one.enabled);
    if (changed.length === 0) {
      onPending([]);
      return;
    }
    const everyOn = held.every((one) => wanted[one.id] !== false);
    onPending([
      async () => {
        setError(null);
        try {
          // Everything back on is one write and one line in the audit log, not one per switch.
          let now = held;
          if (everyOn) {
            now = await resetModules();
          } else {
            for (const one of changed) now = await setModuleEnabled(one.id, wanted[one.id]);
          }
          hold(now);
          forgetModules();
          forgetInstallation();
        } catch (cause: unknown) {
          setError(cause instanceof Error ? cause.message : t('That could not be saved.'));
          throw cause;
        }
      },
    ]);
  }, [held, wanted, onPending]);

  const perspectives = useMemo(() => (held ?? []).filter((one) => one.perspective === null), [held]);
  const off = (held ?? []).filter((one) => wanted[one.id] === false);

  const flip = (id: string) => setWanted((was) => ({ ...was, [id]: !was[id] }));

  return (
    <>
      <h2 id="modules" className={page.sectionHeading}>
        <span className={page.headingWithHint}>
          {t('Modules')}
          <FieldHint label={t('Modules')}>
            {t('Orknux Modular. A perspective or a page switched off is taken out of everybody’s navigation, administrators’ included, and its address shows that it is switched off. Where the server can tell its doors apart it refuses them to everybody but administrators, offers no agent its tools and runs none of its background work.')}
          </FieldHint>
        </span>
      </h2>

      {error !== null && (
        <p className={`${page.notice} ${page.noticeError}`} role="alert">
          {error}
        </p>
      )}

      {held !== null && (
        <>
          <p className={styles.summary} data-testid="modules-summary">
            {off.length === 0 ? (
              t('Every module is on.')
            ) : (
              <span className={styles.summaryOff}>
                {tf('Switched off for users: {list}', { list: off.map(labelOf).join(', ') })}
              </span>
            )}
          </p>
          <p className={page.settingNote}>
            {t('As an administrator you can still open a switched-off page by its address, to check it; it is marked as switched off for users.')}
          </p>

          <div className={styles.tree} data-testid="modules-tree">
            {perspectives.map((perspective) => {
              const pages = (held ?? []).filter((one) => one.perspective === perspective.id);
              const perspectiveOn = wanted[perspective.id] !== false;
              return (
                <section key={perspective.id} className={styles.perspective} data-module={perspective.id}>
                  <div className={styles.perspectiveRow}>
                    <span className={styles.perspectiveLabel}>
                      {labelOf(perspective)}
                      {!perspectiveOn && <span className={styles.offTag}>{t('Off')}</span>}
                    </span>
                    <ModuleSwitch module={perspective} on={perspectiveOn} busy={busy} label={labelOf(perspective)} onFlip={flip} />
                  </div>
                  {pages.map((one) => {
                    const on = wanted[one.id] !== false;
                    return (
                      <div key={one.id} className={perspectiveOn ? styles.row : `${styles.row} ${styles.under}`} data-module={one.id}>
                        <span className={styles.label}>
                          {labelOf(one)}
                          {!on && <span className={styles.offTag}>{t('Off')}</span>}
                        </span>
                        <ModuleSwitch module={one} on={on} busy={busy} label={labelOf(one)} onFlip={flip} />
                      </div>
                    );
                  })}
                </section>
              );
            })}
          </div>

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.reset}
              data-testid="modules-reset"
              disabled={busy || off.length === 0}
              onClick={() => setWanted(Object.fromEntries((held ?? []).map((one) => [one.id, true])))}
            >
              {t('Reset to all on')}
            </button>
          </div>
        </>
      )}
    </>
  );
}

function ModuleSwitch({
  module,
  on,
  busy,
  label,
  onFlip,
}: {
  module: OrknuxModule;
  on: boolean;
  busy: boolean;
  label: string;
  onFlip: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className={page.toggle}
      onClick={() => onFlip(module.id)}
      disabled={busy || !module.configurable}
      role="switch"
      aria-checked={on}
      aria-label={on ? tf('Switch {name} off', { name: label }) : tf('Switch {name} on', { name: label })}
      title={module.configurable ? undefined : t('Turned off in the configuration file, which is the operator’s decision: this cannot switch it back on.')}
      data-testid={`module-switch-${module.id}`}
    >
      <img src={on ? toggleOnIcon : toggleOffIcon} alt="" width={36} height={20} data-keeps-colour />
    </button>
  );
}
