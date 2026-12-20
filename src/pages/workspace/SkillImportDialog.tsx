import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { importSkills, previewSkillImport } from '../../api/skills';
import type { PlannedSkill, SkillImportPlan, SkillImportStatus } from '../../api/skills';
import dialogStyles from '../../components/Dialog.module.css';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { MissingFields, Required, needed } from '../../components/MissingFields';
import { t, tf } from '../../i18n';
import styles from './SkillImportDialog.module.css';

/** What each status is called on a skill's row. */
function statusLabel(status: SkillImportStatus): string {
  switch (status) {
    case 'NEW':
      return t('new');
    case 'UPDATE':
      return t('would update');
    case 'UNCHANGED':
      return t('unchanged');
    case 'REFUSED':
      return t('cannot be imported');
  }
}

/** A server's sentence fragment as a sentence: it writes them to follow a file's name. */
function sentence(said: string): string {
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** One skill of the preview: what happens to it, and everything it loses or is warned about. */
function SkillRow({ skill }: { skill: PlannedSkill }) {
  const more = skill.droppedCount - skill.dropped.length;
  return (
    <li className={styles.skill} data-skill-import-row={skill.name} data-status={skill.status}>
      <div className={styles.skillLine}>
        <span className={styles.skillName}>{skill.name !== '' ? skill.name : skill.file}</span>
        {skill.key !== '' && <code className={styles.skillKey}>{skill.key}</code>}
        <span className={styles.status} data-status={skill.status} data-skill-import-status="">
          {statusLabel(skill.status)}
        </span>
      </div>
      {skill.reason !== null && (
        <p className={styles.detail} data-kind="refused" data-skill-import-reason="">
          {`${skill.file}: ${skill.reason}`}
        </p>
      )}
      {skill.warnings.map((warning) => (
        <p key={warning} className={styles.detail} data-kind="warning" data-skill-import-warning="">
          {sentence(warning)}
        </p>
      ))}
      {skill.droppedCount > 0 && (
        <p className={styles.detail} data-kind="dropped" data-skill-import-dropped="">
          {tf('Not imported - {count} beside it:', { count: skill.droppedCount })}{' '}
          {skill.dropped.map((file, index) => (
            <span key={file}>
              {index > 0 && ', '}
              <code>{file}</code>
            </span>
          ))}
          {more > 0 && ` ${tf('and {count} more', { count: more })}`}
        </p>
      )}
      {skill.recorded.length > 0 && (
        <p className={styles.detail} data-kind="recorded" data-skill-import-recorded="">
          {t('Written into the page, and applied to nothing:')}{' '}
          {skill.recorded.map((field, index) => (
            <span key={field}>
              {index > 0 && '; '}
              <code>{field}</code>
            </span>
          ))}
        </p>
      )}
    </li>
  );
}

/**
 * Brings a file of skills into the workspace: what the Skills page exports - a
 * .zip, one .md, a .csv - or Claude's skills, a .zip of folders holding
 * SKILL.md or one SKILL.md. Into the open catalog, or a new one.
 *
 * Unlike Memory's import, nothing is written on the first press. Choosing a
 * file asks the server what importing it would do, and the answer is drawn
 * here - each skill new, to be updated, unchanged or refused, with what a
 * Claude skill loses on the way named - before Import is offered. A skill is
 * somebody's instructions to an agent; that they are about to be rewritten is
 * not something to find out afterwards.
 */
export function SkillImportDialog({
  open,
  workspaceId,
  catalogName,
  onClose,
  onImported,
}: {
  open: boolean;
  workspaceId: string;
  /** The catalog to import into; empty lets the file say, or names a new one after it. */
  catalogName: string;
  onClose: () => void;
  onImported: (result: SkillImportPlan) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [catalog, setCatalog] = useState(catalogName);
  const [plan, setPlan] = useState<SkillImportPlan | null>(null);
  const [reading, setReading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The file and catalog the drawn plan is for, so the name a plan filled in is not asked about again. */
  const planned = useRef<string | null>(null);
  /** The name a plan put in the catalog field, so another file is not sent into a catalog the last one named. */
  const filled = useRef<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      setFile(null);
      setCatalog(catalogName);
      setPlan(null);
      setReading(false);
      setError(null);
      setSubmitting(false);
      planned.current = null;
      filled.current = null;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, catalogName]);

  // The preview: asked when a file is chosen, and again - once the typing stops - when the catalog changes.
  useEffect(() => {
    if (!open || file === null) return;
    const asked = `${file.name}\n${file.size}\n${file.lastModified}\n${catalog.trim()}`;
    if (planned.current === asked) return;
    let stale = false;
    const timer = window.setTimeout(
      () => {
        setReading(true);
        setError(null);
        previewSkillImport(workspaceId, file, catalog)
          .then((found) => {
            if (stale) return;
            planned.current = asked;
            setPlan(found);
            // A new catalog is named by the file - after it, or as it says - until somebody types a name.
            if (catalog.trim() === '' && found.catalogs.length === 1) {
              const named = found.catalogs[0].name;
              planned.current = `${file.name}\n${file.size}\n${file.lastModified}\n${named}`;
              filled.current = named;
              setCatalog(named);
            }
          })
          .catch((cause: unknown) => {
            if (stale) return;
            planned.current = asked;
            setPlan(null);
            setError(cause instanceof Error ? cause.message : t('The file could not be read.'));
          })
          .finally(() => {
            if (!stale) setReading(false);
          });
      },
      planned.current === null ? 0 : 400,
    );
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [open, workspaceId, file, catalog]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file === null || submitting || plan === null) return;
    setSubmitting(true);
    setError(null);
    try {
      onImported(await importSkills(workspaceId, file, catalog));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The skills could not be imported.'));
      setSubmitting(false);
    }
  }

  const missing = needed([[file === null, t('a file')]]);
  const changes = plan === null ? 0 : plan.created + plan.updated;
  const ready = plan !== null && plan.importable && changes > 0 && !reading;

  return (
    <dialog ref={dialogRef} className={`${dialogStyles.dialog} ${styles.wide}`} onCancel={onClose} onClose={onClose} data-skill-import-dialog="">
      <form className={dialogStyles.body} onSubmit={handleSubmit}>
        <header className={dialogStyles.header}>
          <h2 className={dialogStyles.title}>{t('Import skills')}</h2>
        </header>

        <p className={dialogStyles.dialogMessage}>
          {t('A file of skills, as the export writes it or as Claude keeps them. Nothing is written until you have seen what it would do.')}
        </p>

        <div className={dialogStyles.field}>
          <div className={styles.labelRow}>
            <label className={dialogStyles.label} htmlFor="skill-import-file">
              {t('File')}<Required />
            </label>
            <FieldHint label={t('File')}>
              {t('A .zip, .md or .csv as the export writes it; or Claude skills - a .zip of one skill folder, of a folder of them or of a whole .claude/skills, or a single SKILL.md. A Claude skill is a folder and a skill here is one page, so its scripts, references and assets stay behind and are named in the page; allowed-tools and other fields with no place here are written into the page and applied to nothing. Slash commands and subagents are not skills and are not imported.')}
            </FieldHint>
          </div>
          <input
            id="skill-import-file"
            className={dialogStyles.input}
            type="file"
            accept=".zip,.md,.csv,application/zip,text/markdown,text/csv"
            onChange={(event) => {
              planned.current = null;
              setPlan(null);
              setError(null);
              // A name the last file gave the field goes with that file; one somebody typed stays.
              if (filled.current !== null && catalog === filled.current) setCatalog('');
              filled.current = null;
              setFile(event.target.files?.[0] ?? null);
            }}
            data-skill-import-file=""
          />
        </div>

        <div className={dialogStyles.field}>
          <div className={styles.labelRow}>
            <label className={dialogStyles.label} htmlFor="skill-import-catalog">
              {t('Catalog')}
            </label>
            <FieldHint label={t('Catalog')}>
              {t('The catalog the skills go into, made if the workspace has none of that name. Left empty, a file that names its catalogs goes into each of them, and one that names none into a catalog named after the file. A skill already in the catalog is updated where its page differs and left alone where it is the same; one refused skill imports nothing.')}
            </FieldHint>
          </div>
          <div className={dialogStyles.inputWrapper}>
            <input
              id="skill-import-catalog"
              className={dialogStyles.input}
              type="text"
              value={catalog}
              onChange={(event) => setCatalog(event.target.value)}
              data-skill-import-catalog=""
            />
          </div>
        </div>

        {reading && plan === null && (
          <div className={styles.reading} role="status" data-skill-import-reading="">
            <Loader delay={0} size={18} label={t('Reading…')} />
            {tf('Reading {file}…', { file: file?.name ?? '' })}
          </div>
        )}

        {plan !== null && (
          <div className={styles.preview} role="status" data-skill-import-preview="" data-importable={plan.importable ? 'true' : 'false'}>
            <p className={styles.summary} data-skill-import-summary="">
              {tf('{found} found in a file of {dialect} skills: {created} new, {updated} to update, {unchanged} unchanged.', {
                found: plan.found === 1 ? t('1 skill') : tf('{count} skills', { count: plan.found }),
                dialect: plan.dialect,
                created: plan.created,
                updated: plan.updated,
                unchanged: plan.unchanged,
              })}
              {plan.refused > 0 && ` ${tf('{count} cannot be imported, so nothing would be.', { count: plan.refused })}`}
              {plan.importable && changes === 0 && ` ${t('There is nothing to import.')}`}
            </p>
            {plan.notes.map((note) => (
              <p key={note} className={styles.note} data-skill-import-note="">
                {`${sentence(note)}.`}
              </p>
            ))}
            {plan.catalogs.map((one) => (
              <section key={one.name} className={styles.catalog} data-skill-import-catalog-plan={one.name} data-exists={one.exists ? 'true' : 'false'}>
                <p className={styles.catalogName}>
                  {one.exists ? tf('Into {catalog}', { catalog: one.name }) : tf('Into {catalog}, a new catalog', { catalog: one.name })}
                </p>
                <ul className={styles.skills}>
                  {one.skills.map((skill) => (
                    <SkillRow key={skill.file} skill={skill} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        {/* A large file takes a while to go up and be read: say so where the button was pressed. */}
        {submitting && (
          <div className={styles.reading} role="status" data-skill-import-busy="">
            <Loader delay={0} size={18} label={t('Importing…')} />
            {tf('Reading {file} and writing the skills…', { file: file?.name ?? '' })}
          </div>
        )}

        {error !== null && (
          <p className={dialogStyles.error} role="alert" data-skill-import-error="">
            {error}
          </p>
        )}

        <div className={dialogStyles.actions}>
          <button type="button" className={dialogStyles.ghost} onClick={onClose} disabled={submitting}>
            {t('Cancel')}
          </button>
          <MissingFields missing={missing}>
            <button type="submit" className={dialogStyles.filled} disabled={missing.length > 0 || !ready || submitting} data-skill-import-submit="">
              {submitting ? t('Importing…') : t('Import')}
            </button>
          </MissingFields>
        </div>
      </form>
    </dialog>
  );
}
