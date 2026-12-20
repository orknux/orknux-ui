import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { fetchTemplateEnvelope, publisherConfigured, publishMarketTemplate } from '../../api/templates';
import type { ComponentTemplate } from '../../api/templates';
import dialog from '../../components/Dialog.module.css';
import { t } from '../../i18n';
import styles from './TemplateMarketplace.module.css';
import { WorkflowPreview } from './WorkflowPreview';

export function PublishMarketTemplate({ template, onClose }: {
  template: ComponentTemplate;
  onClose: (published: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [file, setFile] = useState('');
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    Promise.all([fetchTemplateEnvelope(template.id), publisherConfigured()])
      .then(([envelope, saved]) => {
        setFile(envelope);
        setConfigured(saved);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not load the template.')));
    return () => element.close();
  }, [template.id]);

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    const fields = new FormData(event.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? '').trim();
    setBusy(true);
    setError('');
    try {
      await publishMarketTemplate(template.id, {
        slug: value('slug'),
        version: value('version'),
        summary: value('summary'),
        notes: value('notes'),
        tags: value('tags').split(',').map(tag => tag.trim()).filter(Boolean),
        envelope: file,
      }, value('token') || undefined);
      onClose(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not publish the template.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className={dialog.dialog + ' ' + styles.market} aria-label={t('Publish to marketplace')}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(false); }}>
      <form className={dialog.body} onSubmit={publish}>
        <h2 className={dialog.title}>{t('Publish to marketplace')}</h2>
        <div className={styles.columns}>
          <div className={styles.detail}>
            <label>{t('Key')}<input name="slug" required maxLength={64} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="weekly-report" /></label>
            <label>{t('Version')}<input name="version" required pattern="[0-9]+([.][0-9]+)*" placeholder="1.0.0" /></label>
            <label>{t('Tags')}<input name="tags" placeholder={t('Separate tags with commas')} /></label>
            <label>{t('Summary')}<textarea name="summary" maxLength={300} required /></label>
            <label>{t('Notes')}<textarea name="notes" maxLength={2000} /></label>
            <label>{configured ? t('Replace publisher token (optional)') : t('Publisher token')}
              <input name="token" type="password" autoComplete="off" required={!configured} />
            </label>
            <span>{t('Use a token with publish permission. After publishing, Orknux saves it encrypted for your account.')}</span>
          </div>
          <div className={styles.detail}>
            <strong>{template.name}</strong>
            <p>{template.description}</p>
            {file && <>
              <WorkflowPreview envelope={file} />
              <details>
                <summary>{t('Review exported JSON')}</summary>
                <pre className={styles.file}>{file}</pre>
              </details>
              <label className={styles.confirm}>
                <input type="checkbox" required />
                {t('I reviewed this file for private content and want to publish it publicly.')}
              </label>
            </>}
          </div>
        </div>
        {error && <p className={dialog.error} role="alert">{error}</p>}
        <div className={dialog.actions}>
          <button type="button" className={dialog.ghost} disabled={busy} onClick={() => onClose(false)}>{t('Cancel')}</button>
          <button type="submit" className={dialog.filled} disabled={!file || busy}>{t('Publish')}</button>
        </div>
      </form>
    </dialog>
  );
}
