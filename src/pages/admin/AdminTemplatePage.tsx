import { useCallback, useEffect, useRef, useState } from 'react';
import { publishingEnabled } from '../../api/templates';
import { PublishMarketTemplate } from './PublishMarketTemplate';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import type { SessionUser } from '../../api/session';
import type { ComponentTemplate } from '../../api/templates';
import {
  contentsSummary,
  createComponentTemplate,
  deleteComponentTemplate,
  fetchComponentTemplate,
  fetchTemplateEnvelope,
  updateComponentTemplate,
} from '../../api/templates';
import { KIND_LABEL, saveJson } from '../../api/transfer';
import { AdminSidebar } from '../../components/AdminSidebar';
import { AppShell } from '../../components/AppShell';
import { DiscardButton, SaveBar, SaveRefusal } from '../../components/SaveBar';
import { useDirty } from '../../components/useDirty';
import { BackLink } from '../../components/BackLink';
import { CodeEditor } from '../../components/CodeEditor';
import { compile } from '../../components/monaco';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { shellUser } from '../../session/user';
import { TemplateVisualEditor } from './TemplateVisualEditor';
import { compiledParts, readTemplate } from './templateParts';
import styles from './AdminTemplatePage.module.css';
import { t, tf } from '../../i18n';
import { MissingFields, needed } from '../../components/MissingFields';
import { zoned } from '../../session/timeZone';

export interface AdminTemplatePageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/** A file laid out to be read: the stored one is one line. */
function laidOut(text: string): string {
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
}

/**
 * One template: published here for the first time, or edited here afterwards.
 *
 * The same shape as the other admin forms — one form for adding and editing, and a
 * danger zone for removing the thing — because it is the same kind of screen.
 * What is particular to a template is that it *is* an exported file. Its edits
 * are its name, its description, replacing that file wholesale, and changing
 * the file's text - in fields or as JSON, two editors over the one text, chosen
 * between by whoever is editing.
 *
 * Nothing else moves a template on, which the page says out loud. Everybody who sees a named thing beside the thing it was made from
 * assumes the two follow each other. These do not.
 */
function AdminTemplateView({ session, onSignOut, onDiscard }: AdminTemplatePageProps & { onDiscard: () => void }) {
  const { templateId } = useParams();
  const navigate = useNavigate();
  const adding = templateId === undefined;
  const fileRef = useRef<HTMLInputElement>(null);

  const [template, setTemplate] = useState<ComponentTemplate | null>(null);
  /** A plugin's template follows the plugin: shown here, never edited or removed. */
  const owned = template?.fromPlugin != null;
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  /** The uploaded file: required when publishing, "replace it" when editing. */
  const [envelope, setEnvelope] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  /*
   * What the template holds, open in an editor on this page (alice #934): edited there, it is what Save
   * Changes writes back into the template - as a chosen file is - and never anything else.
   */
  const [editing, setEditing] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  /** Which of the two editors is open on it: fields, or the file itself. Both edit the same text (alice #1219). */
  const [mode, setMode] = useState<'visual' | 'json'>('visual');
  /** What the template held when it was opened, so a save compiles only the code that was edited. */
  const opened = useRef<string | null>(null);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [canPublish, setCanPublish] = useState(false);
  useEffect(() => {
    if (!adding) void publishingEnabled().then(setCanPublish).catch(() => setCanPublish(false));
  }, [adding]);

  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState(false);
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);
  const closePublishing = useCallback((url: string | null) => {
    setPublishing(false);
    setPublished(url !== null);
    setPublishedUrl(url !== null && url !== '' ? url : null);
  }, []);

  useEffect(() => {
    if (templateId === undefined) return;
    let current = true;
    fetchComponentTemplate(templateId)
      .then((found) => {
        if (!current) return;
        if (found === null) {
          setLoadError(t('That template no longer exists.'));
          return;
        }
        setTemplate(found);
        setName(found.name);
        setDescription(found.description ?? '');
      })
      .catch((cause: unknown) => {
        if (current) setLoadError(cause instanceof Error ? cause.message : t('Could not load the template.'));
      });
    return () => {
      current = false;
    };
  }, [templateId]);

  // What the button waits for, read out beside it; the same list greys it.
  const missing = needed([
    [name.trim() === '', t('a template name')],
    [adding && envelope === null, t('a template file')],
  ]);
  const complete = missing.length === 0;

  async function chosen(file: File | undefined) {
    if (file === undefined) return;
    const text = await file.text();
    setFileName(file.name);
    setEnvelope(text);
    setError(null);
    // An editor open on what the template held shows the file that is to replace it, or closes on one it cannot read.
    if (editing !== null) setEditing(readTemplate(text) === null ? null : laidOut(text));
    setEditError(null);
    opened.current = null;
    // A name worth suggesting, once, and only where there is nothing to lose.
    if (name.trim() === '') setName(file.name.replace(/\.orkx\.json$|\.json$/, ''));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!complete || saving || editError !== null) return;
    setSaving(true);
    setError(null);

    let kept = envelope;
    if (envelope !== null && opened.current !== null) {
      try {
        kept = await compiledParts(envelope, opened.current, async (code, called) => {
          const emitted = await compile(code);
          if (emitted.ok) return emitted.javascript;
          throw new Error(emitted.line === null
            ? tf('The code of {name} does not compile: {reason}', { name: called, reason: emitted.reason })
            : tf('The code of {name} does not compile, line {line}: {reason}', { name: called, line: emitted.line, reason: emitted.reason }));
        });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('Could not save the template.'));
        setSaving(false);
        return;
      }
    }

    const input = {
      name: name.trim(),
      description: description.trim() === '' ? null : description.trim(),
      // Absent means "leave the stored file alone", which is what somebody
      // fixing a typo in a description expects. Only a chosen file replaces one.
      ...(kept === null ? {} : { envelope: kept }),
    };

    try {
      if (adding) {
        const made = await createComponentTemplate(input);
        navigate(`/admin/templates/${made.id}`);
      } else {
        const updated = await updateComponentTemplate(templateId, input);
        setTemplate(updated);
        setEnvelope(null);
        setFileName('');
        if (kept !== null && editing !== null) {
          opened.current = kept;
          setEditing(laidOut(kept));
        }
        if (fileRef.current !== null) fileRef.current.value = '';
        setSaving(false);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the template.'));
      setSaving(false);
    }
  }

  async function openEditor() {
    if (templateId === undefined) return;
    setError(null);
    try {
      const held = envelope ?? (await fetchTemplateEnvelope(templateId));
      if (envelope === null) opened.current = held;
      setEditing(laidOut(held));
      setMode(readTemplate(held) === null ? 'json' : 'visual');
      setEditError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not open it.'));
    }
  }

  function edited(text: string) {
    setEditing(text);
    try {
      JSON.parse(text);
      setEditError(null);
      setEnvelope(text);
      setFileName(t('Edited here'));
    } catch (cause) {
      // Held back from Save until it reads: a template that cannot be read is refused anyway, and later.
      setEditError(tf('Not valid JSON yet: {reason}', { reason: cause instanceof Error ? cause.message : String(cause) }));
    }
  }

  async function handleDownload() {
    if (templateId === undefined || template === null) return;
    setError(null);
    try {
      saveJson(`${template.name.replace(/[^\w-]/g, '-')}.orkx.json`, await fetchTemplateEnvelope(templateId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not download it.'));
    }
  }

  async function handleDelete() {
    if (templateId === undefined || saving) return;
    setSaving(true);
    setError(null);
    try {
      await deleteComponentTemplate(templateId);
      navigate('/admin/templates');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not delete the template.'));
      setSaving(false);
    }
  }

  const called = adding ? t('New Template') : (template?.name ?? '…');

  /*
   * Whether there is anything to save: what the fields would send, against
   * what the page last agreed with the server. Save and Discard are off while
   * there is not.
   */
  const changed = useDirty({ name, description, envelope: envelope === null ? null : fileName }, [template]);

  return (
    <AppShell
      scrollContent
      title={adding ? t('New template') : template?.name}
      user={shellUser(session)}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<AdminSidebar active="templates" />}
    >
      <header className={styles.headerBlock}>
        <p className={styles.breadcrumbs}>
          <BackLink to="/admin/templates" label={t('Templates')} />
          <Link className={styles.crumbLink} to="/admin/templates">{t('Templates')}</Link>
          <span className={styles.crumbSeparator}>/</span>
          <span className={styles.crumbCurrent}>{called}</span>
        </p>
        <h1 className={styles.pageTitle}>{called}</h1>
        <p className={styles.subtitle}>
          {t('An exported component, published for every workspace on this installation. It holds a copy taken when the file was uploaded and follows nothing: editing what it was made from does not change it, and replacing the file here is what brings it up to date.')}
        </p>
        {owned && (
          <p className={styles.subtitle} data-testid="template-plugin-note">
            {tf('This template comes with the {name} plugin. It changes when the plugin is loaded again and goes when the plugin is removed, so it is not edited here.', { name: template?.fromPlugin ?? '' })}
          </p>
        )}
      </header>

      {loadError !== null ? (
        <section className={styles.card}>
          <p className={styles.loadError} role="alert">
            {loadError}
          </p>
          <Link className={styles.crumbLink} to="/admin/templates">{t('Back to Templates')}</Link>
        </section>
      ) : !adding && template === null ? (
        <section className={styles.card}>
          <Loader />
        </section>
      ) : (
        <form id="template-form" className={styles.form} onSubmit={(event) => void handleSubmit(event)}>
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>{t('Template')}</h2>
            <div className={styles.divider} />

            <div className={styles.field}>
              <span className={styles.labelWithHint}>
                <label className={styles.label} htmlFor="template-name">
                  Name <span className={styles.required}>*</span>
                </label>
                <FieldHint label={t('Name')}>
                  {t('What it is called everywhere it is offered, and unique across this installation.')}
                </FieldHint>
              </span>
              <input
                id="template-name"
                className={styles.input}
                type="text"
                placeholder={t('e.g. Order handling')}
                value={name}
                onChange={(event) => setName(event.target.value)}
                readOnly={owned}
                maxLength={120}
                autoFocus
                required
              />
            </div>

            <div className={styles.field}>
              <span className={styles.labelWithHint}>
                <label className={styles.label} htmlFor="template-description">
                  {t('Description')}
                </label>
                <FieldHint label={t('Description')}>
                  {t('A template with a name and nothing else is a row people scroll past. Say what it does and what somebody has to have already.')}
                </FieldHint>
              </span>
              <textarea
                id="template-description"
                className={`${styles.input} ${styles.textarea}`}
                placeholder={t('What it is for, and when somebody would reach for it')}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                readOnly={owned}
                maxLength={1000}
                rows={3}
              />
            </div>
          </section>

          <section className={styles.card}>
            <h2 className={styles.cardTitle}>
              <span className={styles.labelWithHint}>
                {adding ? 'File' : t('What is inside')}
                <FieldHint label={t('File')}>
                  The JSON an Export control downloads. It is read before anything is saved, so a
                  file this installation cannot read is refused here rather than at the button
                  somebody presses later.
                  {!adding && (
                    <>
                      {' '}
                      Uploading one replaces what this template holds. Workspaces that already used
                      it keep what they took: a template is a copy, and this changes what the next
                      one gets.
                    </>
                  )}
                </FieldHint>
              </span>
            </h2>
            <div className={styles.divider} />

            {!adding && template !== null && (
              <>
                {template.usable ? (
                  <>
                    <ul className={styles.contents}>
                      {template.contents.map((held) => (
                        <li className={styles.content} key={`${held.kind}:${held.name}`}>
                          <span className={styles.contentKind}>{KIND_LABEL[held.kind]}</span>
                          <span className={styles.contentName}>{held.name}</span>
                        </li>
                      ))}
                      {/* A template of models holds no components; what it holds is its models, each with its provider. */}
                      {template.ofModels && template.models.map((model) => (
                        <li className={styles.content} key={`model:${model}`} data-template-model="">
                          <span className={styles.contentKind}>{t('Model')}</span>
                          <span className={styles.contentName}>{model}</span>
                        </li>
                      ))}
                      {/* And a template of integrations holds connections and MCP servers, without their credentials. */}
                      {template.ofIntegrations && template.connections.map((name) => (
                        <li className={styles.content} key={`connection:${name}`} data-template-connection="">
                          <span className={styles.contentKind}>{t('Connection')}</span>
                          <span className={styles.contentName}>{name}</span>
                        </li>
                      ))}
                      {template.ofIntegrations && template.mcpServers.map((name) => (
                        <li className={styles.content} key={`server:${name}`} data-template-mcp-server="">
                          <span className={styles.contentKind}>{t('MCP server')}</span>
                          <span className={styles.contentName}>{name}</span>
                        </li>
                      ))}
                    </ul>
                    <p className={styles.meta}>
                      <span>{contentsSummary(template)}</span>
                      <span>Format version {template.formatVersion}</span>
                      {template.producedBy !== null && <span>From {template.producedBy}</span>}
                      <span>
                        Published by {template.createdBy} on {new Date(template.createdAt).toLocaleDateString(undefined, zoned())}
                      </span>
                    </p>
                  </>
                ) : (
                  /*
                    A file this installation cannot read - which is what a
                    rollback past the format version it was written under looks
                    like from here. The refusal is the format's own sentence,
                    naming both versions, rather than a stack trace.
                  */
                  <p className={styles.problem} role="alert">
                    {template.problem}
                  </p>
                )}
              </>
            )}

            {!owned && (
            <div className={styles.field}>
              <label className={styles.label} htmlFor="template-file">
                {adding ? (
                  <>
                    Exported file <span className={styles.required}>*</span>
                  </>
                ) : (
                  t('Replace the file')
                )}
              </label>
              <input
                ref={fileRef}
                id="template-file"
                className={styles.hiddenInput}
                type="file"
                accept="application/json,.json"
                onChange={(event) => void chosen(event.target.files?.[0])}
              />
              <div className={styles.buttons}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => fileRef.current?.click()}
                  disabled={saving}
                >{t('Choose a file')}</button>
                {!adding && (
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={() => void handleDownload()}
                    disabled={saving}
                  >{t('Download')}</button>
                )}
                {!adding && !owned && (
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={() => { if (editing === null) void openEditor(); else { setEditing(null); setEditError(null); } }}
                    disabled={saving}
                    aria-expanded={editing !== null}
                    data-testid="template-edit"
                  >{editing === null ? t('Open in editor') : t('Close the editor')}</button>
                )}
                {canPublish && !owned && template?.usable && !template.ofModels && !template.ofIntegrations && (
                  <button type="button" className={styles.secondaryButton} disabled={changed || saving}
                    onClick={() => { setPublished(false); setPublishedUrl(null); setPublishing(true); }}>
                    {t('Publish to marketplace')}
                  </button>
                )}
              </div>
              {fileName !== '' && <p className={styles.fileName}>{fileName}</p>}
              {editing !== null && (
                <div className={mode === 'json' ? styles.editor : styles.editorVisual} data-testid="template-editor">
                  <div className={styles.modes} role="tablist" aria-label={t('Editor')}>
                    {(['visual', 'json'] as const).map((one) => (
                      <button key={one} type="button" role="tab" aria-selected={mode === one} data-template-mode={one}
                        className={mode === one ? styles.modeOn : styles.mode}
                        onClick={() => {
                          if (one === mode) return;
                          setMode(one);
                          // A name half typed is let go of with its field; JSON that does not read stays said until it does.
                          if (one === 'json') setEditError(null);
                        }}>{one === 'visual' ? t('Visual') : 'JSON'}</button>
                    ))}
                  </div>
                  {mode === 'json'
                    ? <div className={styles.editorCode}><CodeEditor value={editing} onChange={edited} language="json" /></div>
                    : readTemplate(editing) === null
                      ? <p className={styles.editNote}>{t('The JSON does not read yet. Mend it in the JSON editor and the fields are here again.')}</p>
                      : <TemplateVisualEditor value={editing} onChange={edited} onProblem={setEditError} />}
                  {editError !== null
                    ? <p className={styles.editError} role="alert" data-testid="template-editor-error">{editError}</p>
                    : <p className={styles.editNote}>{t('Save Changes writes what is here into the template.')}</p>}
                </div>
              )}
            </div>
            )}
          </section>
        </form>
      )}

      {published && (
        <p role="status">
          {t('Published to the marketplace.')}
          {publishedUrl !== null && (
            <>
              {' '}
              <a href={publishedUrl} target="_blank" rel="noopener noreferrer" data-testid="market-template-manage">
                {t('Manage / unpublish on marketplace')}
              </a>
            </>
          )}
        </p>
      )}
      {publishing && template && <PublishMarketTemplate template={template} onClose={closePublishing} />}

      {!adding && loadError === null && template !== null && !owned && (
        <section className={styles.dangerCard}>
          <h2 className={styles.dangerHeading}>{t('Danger Zone')}</h2>
          <div className={styles.divider} />
          <div className={styles.dangerRow}>
            <div className={styles.dangerText}>
              <span className={styles.dangerTitle}>{t('Delete Template')}</span>
              <span className={styles.dangerNote}>
                {confirmingDelete
                  ? `Delete ${template.name}? Nothing any workspace took from it is touched — those are copies of their own.`
                  : t('Take it off the list. What it has already created stays where it is')}
              </span>
            </div>
            {confirmingDelete ? (
              <div className={styles.buttons}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => setConfirmingDelete(false)}
                  disabled={saving}
                >{t('Keep')}</button>
                <button
                  type="button"
                  className={styles.dangerButton}
                  onClick={() => void handleDelete()}
                  disabled={saving}
                >
                  {saving ? t('Deleting…') : t('Delete Template')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={styles.dangerButton}
                onClick={() => setConfirmingDelete(true)}
                disabled={saving}
              >{t('Delete Template')}</button>
            )}
          </div>
        </section>
      )}

      {/* Floating at the foot of the window, above the AI button. Drawn into the body, so the button names its form - and after the Danger Zone, so the room it keeps for itself at the foot of the page is under everything rather than a gap above the Danger Zone (alice, rc.18). */}
      {loadError === null && (adding || template !== null) && !owned && (
      <SaveBar>
        {error !== null && <SaveRefusal>{error}</SaveRefusal>}
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => navigate('/admin/templates')}
          disabled={saving}
        >{t('Cancel')}</button>
        <DiscardButton onDiscard={onDiscard} disabled={saving || !changed} />
        <MissingFields missing={missing}>
          <button type="submit" form="template-form" className={styles.primaryButton} disabled={!complete || saving || !changed || editError !== null}>
            {saving ? t('Saving…') : adding ? t('Publish Template') : t('Save Changes')}
          </button>
        </MissingFields>
      </SaveBar>
      )}
    </AppShell>
  );
}

/**
 * The page, started over by Discard.
 *
 * Discard puts every field back to what the server holds. This page keeps
 * its drafts across many fields and sections, so rather than a second copy
 * of the code that fills them, the page is drawn again from the start and
 * fills them the one way it always does - a round trip, which is the price
 * of there being one way.
 */
export function AdminTemplatePage(props: AdminTemplatePageProps) {
  const [discards, setDiscards] = useState(0);
  return <AdminTemplateView key={discards} {...props} onDiscard={() => setDiscards((held) => held + 1)} />;
}
