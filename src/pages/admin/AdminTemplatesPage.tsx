import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import type { SessionUser } from '../../api/session';
import type { ComponentTemplate } from '../../api/templates';
import { contentsSummary, fetchComponentTemplates } from '../../api/templates';
import plusIcon from '../../assets/plus.svg';
import settingsIcon from '../../assets/settings.svg';
import { AdminSidebar } from '../../components/AdminSidebar';
import { AppShell } from '../../components/AppShell';
import { ColumnHeader } from '../../components/ColumnHeader';
import { ordered, useTableSort } from '../../components/tableSort';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { shellUser } from '../../session/user';
import { zoned } from '../../session/timeZone';
import styles from './AdminTemplatesPage.module.css';
import { t, tf } from '../../i18n';

export interface AdminTemplatesPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/**
 * The components this installation publishes, for every workspace to take.
 *
 * A template is an exported component kept under a name — the same file the
 * Export control on a catalogue page downloads. Nothing on this page describes a
 * second format, and nothing here creates components: what a row holds is read
 * out of its stored envelope, and Use template on a workspace's own page is the
 * import that already existed, pointed at the row.
 *
 * The sentence that matters most on this screen is that a template is a copy.
 * Everybody who sees a list of named things next to the things they were made
 * from assumes the two follow each other; these do not, and being told once here
 * is cheaper than finding out when a fix does not travel.
 */
/** A day, in the installation's time zone: "Oct 27, 2026". */
function dated(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', zoned({ month: 'short', day: 'numeric', year: 'numeric' })).format(date);
}

/** The day and the time, for the hover. */
function exactly(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', zoned({ month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })).format(date);
}

export function AdminTemplatesPage({ session, onSignOut }: AdminTemplatesPageProps) {
  const [templates, setTemplates] = useState<ComponentTemplate[] | null>(null);
  const [order, ascending, sortBy] = useTableSort<'NAME' | 'HOLDS' | 'FORMAT' | 'WHO' | 'CREATED' | 'UPDATED'>(
    'admin-templates',
    'NAME',
    true,
    // Newest first when a date is pressed, as on every other list with one.
    ['HOLDS', 'FORMAT', 'CREATED', 'UPDATED'],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    fetchComponentTemplates()
      .then((result) => {
        setTemplates(result);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        setTemplates(null);
        setError(cause instanceof Error ? cause.message : t('Could not load the templates.'));
        setLoading(false);
      });
  }, []);

  useEffect(load, [load]);

  /* Ordered here: the templates arrive whole. Issue #358. */
  const listed = ordered(
    templates ?? [],
    (template) => {
      if (order === 'HOLDS') return template.componentCount;
      if (order === 'FORMAT') return template.formatVersion ?? 0;
      if (order === 'WHO') return template.producedBy ?? '';
      if (order === 'CREATED') return template.createdAt;
      if (order === 'UPDATED') return template.lastModifiedAt;
      return template.name;
    },
    ascending,
    (template) => template.name,
  );

  return (
    <AppShell scrollContent
      user={shellUser(session)}
      section="admin"
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<AdminSidebar active="templates" />}
    >
      <header className={styles.titleBar}>
        <div className={styles.titleBlock}>
          <h1 className={styles.title}>
            <span className={styles.titleWithHint}>
              {t('Templates')}
              {/*
                Was the footer under the table. An explanation gets one
                affordance across the product, and this is it.
              */}
              <FieldHint label={t('Templates')}>
                {t('A template holds a copy of the components as they were when it was published, and follows nothing: editing the function one was made from does not change the template, and deleting a template does not touch what it has already created in a workspace. Replacing its file is how one is brought up to date. Nothing secret is ever inside — a variable a function is handed travels as a name, and the workspace it lands in supplies its own value.')}
              </FieldHint>
            </span>
          </h1>
          <p className={styles.subtitle}>
            {t('Components published for the whole installation. Any workspace can take one from Use template on its own Functions, Objects, Conditions, Tools or Skills page, which creates copies there and changes nothing that is already in it.')}
          </p>
        </div>
        <Link className={styles.addTemplate} to="/admin/templates/new">
          <img src={plusIcon} alt="" width={14} height={14} />
          {t('New Template')}
        </Link>
      </header>

      <section className={styles.card}>
        <div className={styles.tableHeader}>
          {/*
            Pressable. Issue #358. Holds is how many components a template
            carries, which is a number this page has in hand - the list arrives
            whole - so ordering by it is honest here in a way it is not on a
            server-paged list.
          */}
          <ColumnHeader
            label={t('Name')}
            order="NAME"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colName}
          />
          <ColumnHeader
            label={t('Holds')}
            order="HOLDS"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colHolds}
          />
          <ColumnHeader
            label={t('Format')}
            order="FORMAT"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colVersion}
          />
          <ColumnHeader
            label={t('Published by')}
            order="WHO"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colWho}
          />
          <ColumnHeader
            label={t('Created')}
            order="CREATED"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colDate}
          />
          <ColumnHeader
            label={t('Updated')}
            order="UPDATED"
            current={order}
            ascending={ascending}
            onSort={sortBy}
            className={styles.colDate}
          />
          <div className={styles.colActions} />
        </div>

        {loading && (
          <p className={styles.notice}>
            <Loader />
          </p>
        )}
        {error !== null && <p className={`${styles.notice} ${styles.noticeError}`}>{error}</p>}
        {!loading && error === null && listed.length === 0 && (
          <p className={styles.notice}>
            {t('No templates yet. Export a function, an object, a condition, a tool or a skill from a workspace and publish the file here — or use Save as template on the component itself.')}
          </p>
        )}

        {listed.map((template) => (
          <div className={styles.row} key={template.id}>
            <div className={styles.colName}>
              {/* The name opens it, as a row's name does on every other list; the gear is the same door. */}
              <Link className={styles.name} to={`/admin/templates/${template.id}`} data-template-name="">
                {template.name}
              </Link>
              {template.description !== null && (
                <span className={styles.description}>{template.description}</span>
              )}
            </div>
            <div className={styles.colHolds}>
              <span className={styles.holds}>{contentsSummary(template)}</span>
            </div>
            <div className={styles.colVersion}>
              {/*
                A template written by a newer Orknux than this one is still
                listed. It says so here rather than throwing out of the button
                somebody presses on it a week later.
              */}
              {template.usable ? (
                <span className={styles.version}>Version {template.formatVersion}</span>
              ) : (
                <span className={styles.unusable} title={template.problem ?? undefined}>
                  {t('Cannot be read')}
                </span>
              )}
            </div>
            <div className={styles.colWho}>
              {/* A plugin's template is the plugin's: it says so where the author would be. */}
              <span className={styles.who} data-testid={template.fromPlugin !== null ? 'template-from-plugin' : undefined}>
                {template.fromPlugin !== null ? tf('Plugin {name}', { name: template.fromPlugin }) : template.createdBy}
              </span>
            </div>
            <div className={styles.colDate}>
              <span className={styles.date} data-template-created="" title={exactly(template.createdAt)}>
                {dated(template.createdAt)}
              </span>
            </div>
            <div className={styles.colDate}>
              {/* Who last replaced or reworded it is the other half of when; the hover says both. */}
              <span
                className={styles.date}
                data-template-updated=""
                title={`${exactly(template.lastModifiedAt)} · ${template.lastModifiedBy}`}
              >
                {dated(template.lastModifiedAt)}
              </span>
            </div>
            <div className={styles.colActions}>
              <Link
                className={styles.rowAction}
                to={`/admin/templates/${template.id}`}
                aria-label={`Edit ${template.name}`}
                title={t('Edit')}
              >
                <img src={settingsIcon} alt="" width={14} height={14} />
              </Link>
            </div>
          </div>
        ))}
      </section>

    </AppShell>
  );
}
