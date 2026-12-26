import { useEffect, useState } from 'react';

import {
  archiveIssueProject,
  createIssueProject,
  deleteIssueProject,
  updateIssueProject,
} from '../../api/projects';
import type { IssueProject } from '../../api/projects';
import { fetchIssueSprints } from '../../api/sprints';
import type { IssueSprint } from '../../api/sprints';
import { FieldHint } from '../../components/FieldHint';
import { Select } from '../../components/Select';
import { t, tf } from '../../i18n';
import { PROJECT_COLORS, PROJECT_ICONS, projectIcon } from './projectIcons';
import styles from './ProjectForm.module.css';
import sprintStyles from './ProjectSprints.module.css';

export interface ProjectFormProps {
  workspaceId: string;
  /** The project being changed, or null for a new one. */
  project: IssueProject | null;
  onSaved: (saved: IssueProject) => void;
  /** Called after the project was deleted; only offered for one that holds nothing. */
  onDeleted?: () => void;
  onCancel?: () => void;
}

/**
 * One project's own fields: name, key, description, colour and icon, and what
 * can be done to the project as a whole - archive it (kept, listed apart, no
 * longer filed into) or delete it while it holds no issue and no board.
 *
 * Used twice: as the Settings tab of a project's page, and as the page that
 * makes a new one.
 */
export function ProjectForm({ workspaceId, project, onSaved, onDeleted, onCancel }: ProjectFormProps) {
  const [name, setName] = useState(project?.name ?? '');
  const [key, setKey] = useState(project?.key ?? '');
  const [description, setDescription] = useState(project?.description ?? '');
  const [color, setColor] = useState(project?.color ?? '');
  const [icon, setIcon] = useState(project?.icon ?? '');
  /** Where a new issue lands: a sprint's id, or '' for the backlog. */
  const [landsIn, setLandsIn] = useState(project?.newIssuesSprintId ?? '');
  const [sprints, setSprints] = useState<IssueSprint[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Another project opened in the same form: start again from it.
  useEffect(() => {
    setName(project?.name ?? '');
    setKey(project?.key ?? '');
    setDescription(project?.description ?? '');
    setColor(project?.color ?? '');
    setIcon(project?.icon ?? '');
    setLandsIn(project?.newIssuesSprintId ?? '');
    setError(null);
    setSaved(false);
  }, [project]);

  const projectId = project?.id;
  useEffect(() => {
    if (projectId === undefined) return;
    fetchIssueSprints(projectId)
      .then((held) => setSprints(held.filter((one) => one.state !== 'CLOSED')))
      .catch(() => setSprints([]));
  }, [projectId]);

  async function run(work: () => Promise<void>, failed: string) {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : failed);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    await run(async () => {
      const input = { name: name.trim(), key: key === '' ? undefined : key, description, color, icon };
      const made = project === null
        ? await createIssueProject(workspaceId, input)
        : await updateIssueProject(project.id, { ...input, newIssuesSprintId: landsIn });
      setSaved(true);
      onSaved(made);
    }, t('The project could not be saved.'));
  }

  async function archive(archived: boolean) {
    if (project === null) return;
    await run(async () => {
      const held = await archiveIssueProject(project.id, archived);
      onSaved(held);
    }, archived ? t('The project could not be archived.') : t('The project could not be restored.'));
  }

  async function remove() {
    if (project === null) return;
    if (!window.confirm(tf('Delete the project {name}? It holds nothing, so nothing is lost.', { name: project.name }))) return;
    await run(async () => {
      await deleteIssueProject(project.id);
      onDeleted?.();
    }, t('The project could not be deleted.'));
  }

  const holds = project === null ? 0 : project.issues + project.boards;

  return (
    <form className={styles.form} data-testid="project-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className={styles.row}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="project-name">{t('Name')}</label>
          <input id="project-name" className={styles.input} value={name} placeholder="Orknux server" maxLength={120}
            onChange={(event) => setName(event.target.value)} disabled={busy} data-testid="project-name" />
        </div>
        <div className={styles.fieldKey}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="project-key">{t('Key')}</label>
            <FieldHint label={t('Key')}>
              {t('Two to ten capital letters, unique in the workspace: ORK. It is drawn before an issue\'s number - ORK #28 - and does not change the number, which stays per workspace. Left empty, one is made from the name.')}
            </FieldHint>
          </span>
          <input id="project-key" className={styles.input} value={key} placeholder="ORK" maxLength={10}
            onChange={(event) => setKey(event.target.value.replace(/[^A-Za-z]/g, '').toUpperCase())}
            disabled={busy} data-testid="project-key" />
        </div>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="project-description">{t('Description')}</label>
        <textarea id="project-description" className={styles.textarea} value={description} rows={3}
          onChange={(event) => setDescription(event.target.value)} disabled={busy} data-testid="project-description" />
      </div>

      <div className={styles.field}>
        <span className={styles.label}>{t('Colour')}</span>
        <div className={styles.swatches} role="radiogroup" aria-label={t('Colour')}>
          <button type="button" role="radio" aria-checked={color === ''} className={color === '' ? styles.swatchNoneOn : styles.swatchNone}
            onClick={() => setColor('')} title={t('None')} aria-label={t('No colour')}>∅</button>
          {PROJECT_COLORS.map((one) => (
            <button key={one} type="button" role="radio" aria-checked={color === one} aria-label={one}
              className={color === one ? styles.swatchOn : styles.swatch} style={{ background: one }}
              onClick={() => setColor(one)} data-project-color={one} />
          ))}
        </div>
      </div>

      <div className={styles.field}>
        <span className={styles.label}>{t('Icon')}</span>
        <div className={styles.swatches} role="radiogroup" aria-label={t('Icon')}>
          {Object.keys(PROJECT_ICONS).map((one) => (
            <button key={one} type="button" role="radio" aria-checked={icon === one || (icon === '' && one === 'folder')}
              className={icon === one || (icon === '' && one === 'folder') ? styles.iconOn : styles.icon}
              onClick={() => setIcon(one === 'folder' ? '' : one)} title={one} aria-label={one} data-project-icon={one}>
              <img src={projectIcon(one)} alt="" width={14} height={14} />
            </button>
          ))}
        </div>
      </div>

      {project !== null && (
        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <span className={styles.label}>{t('New issues go to')}</span>
            <FieldHint label={t('New issues go to')}>
              {t('Where an issue lands when nobody names a sprint for it, filed by a person, an agent or an automation. When the chosen sprint is closed, new issues go where its unfinished ones went, or to the Backlog.')}
            </FieldHint>
          </span>
          <div className={sprintStyles.choices} role="radiogroup" aria-label={t('New issues go to')}>
            <label className={sprintStyles.choice}>
              <input type="radio" name="lands-in" checked={landsIn === ''} disabled={busy} onChange={() => setLandsIn('')} data-testid="project-lands-backlog" />
              {t('Backlog')}
            </label>
            <div className={sprintStyles.choiceRow}>
              <label className={sprintStyles.choice}>
                <input type="radio" name="lands-in" checked={landsIn !== ''} disabled={busy || sprints.length === 0}
                  onChange={() => setLandsIn(sprints[0]?.id ?? '')} data-testid="project-lands-sprint" />
                {t('This sprint')}
              </label>
              {sprints.length === 0 ? (
                <span className={styles.state}>{t('This project has no open sprint.')}</span>
              ) : (
                <Select className={sprintStyles.pick} aria-label={t('Sprint new issues go to')} value={landsIn === '' ? sprints[0].id : landsIn} disabled={busy}
                  onChange={setLandsIn} data-testid="project-lands-pick">
                  {sprints.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
                </Select>
              )}
            </div>
          </div>
        </div>
      )}

      {error !== null && <p className={styles.error} role="alert" data-testid="project-error">{error}</p>}
      {saved && error === null && <p className={styles.saved} role="status">{t('Saved.')}</p>}

      <div className={styles.actions}>
        <button type="submit" className={styles.primary} disabled={busy || name.trim() === ''} data-testid="project-save">
          {project === null ? t('Create project') : t('Save')}
        </button>
        {onCancel !== undefined && (
          <button type="button" className={styles.secondary} onClick={onCancel} disabled={busy}>{t('Cancel')}</button>
        )}
        {project !== null && (
          <>
            <button type="button" className={styles.secondary} disabled={busy} data-testid="project-archive"
              onClick={() => void archive(!project.archived)}>
              {project.archived ? t('Restore project') : t('Archive project')}
            </button>
            {holds === 0 && onDeleted !== undefined && (
              <button type="button" className={styles.danger} disabled={busy} onClick={() => void remove()} data-testid="project-delete">
                {t('Delete project')}
              </button>
            )}
          </>
        )}
      </div>
      {project !== null && (
        <p className={styles.state} data-testid="project-holds">
          {project.archived ? `${t('Archived')} · ` : ''}
          {tf('{issues} issue(s), {boards} board(s)', { issues: String(project.issues), boards: String(project.boards) })}
        </p>
      )}
    </form>
  );
}
