import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { fetchTemplateEnvelope, submissionStatus, submitMarketTemplate } from '../../api/templates';
import type { ComponentTemplate, TemplateSubmission } from '../../api/templates';
import dialog from '../../components/Dialog.module.css';
import { t } from '../../i18n';
import styles from './TemplateMarketplace.module.css';
import { WorkflowPreview } from './WorkflowPreview';

export function PublishMarketTemplate({ template, onClose }: {
  template: ComponentTemplate;
  onClose: (publishedUrl: string | null) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [file, setFile] = useState('');
  const [pending, setPending] = useState<TemplateSubmission | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    fetchTemplateEnvelope(template.id).then(setFile)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not load the template.')));
    return () => element.close();
  }, [template.id]);

  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    let timer: number;
    const started = Date.now();
    async function check(submission: TemplateSubmission) {
      try {
        const { status, error: refusal, url } = await submissionStatus(submission.id);
        if (stopped) return;
        if (status === 'PUBLISHED') return onClose(url ?? '');
        if (status !== 'PENDING') {
          setPending(null);
          setError(refusal || (status === 'CANCELLED' ? t('Publication cancelled.')
            : status === 'EXPIRED' ? t('The confirmation link expired.') : t('Could not publish the template.')));
          return;
        }
        setError('');
      } catch {
        if (stopped) return;
        setError(t('Could not check publication. Retrying…'));
      }
      if (Date.now() >= Date.parse(submission.expires)) {
        setError(t('The confirmation link expired.'));
        setPending(null);
        return;
      }
      // Give a quick answer while the confirmation page opens, then ease off during sign-in.
      const interval = Date.now() - started < 60_000 ? 2000 : 5000;
      timer = window.setTimeout(() => void check(submission), interval);
    }
    void check(pending);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [pending, onClose]);

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy || pending) return;
    // Open during the click. A blocked popup still leaves the confirmation link below.
    const popup = window.open('about:blank', '_blank', 'popup,width=700,height=780');
    if (popup) popup.opener = null;
    const fields = new FormData(event.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? '').trim();
    setBusy(true);
    setError('');
    try {
      const submission = await submitMarketTemplate(template.id, {
        slug: value('slug'),
        version: value('version'),
        summary: value('summary'),
        notes: value('notes'),
        tags: value('tags').split(',').map(tag => tag.trim()).filter(Boolean),
        envelope: file,
      });
      setPending(submission);
      if (popup && !popup.closed) popup.location.replace(submission.confirmUrl);
    } catch (cause) {
      popup?.close();
      setError(cause instanceof Error ? cause.message : t('Could not publish the template.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className={dialog.dialog + ' ' + styles.market} aria-label={t('Publish to marketplace')}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(null); }}>
      <form className={dialog.body} onSubmit={publish}>
        <h2 className={dialog.title}>{t('Publish to marketplace')}</h2>
        {pending && <div className={styles.detail}>
          <p role="status">{t('Waiting for confirmation on the marketplace.')}</p>
          <a href={pending.confirmUrl} target="_blank" rel="noopener noreferrer">{t('Open confirmation page')}</a>
        </div>}
        <div className={styles.columns} hidden={!!pending}>
          <div className={styles.detail}>
            <label>{t('Key')}<input name="slug" required maxLength={64} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="weekly-report" /></label>
            <label>{t('Version')}<input name="version" required pattern="[0-9]+([.][0-9]+)*" placeholder="1.0.0" /></label>
            <label>{t('Tags')}<input name="tags" placeholder={t('Separate tags with commas')} /></label>
            <label>{t('Summary')}<textarea name="summary" maxLength={300} required /></label>
            <label>{t('Notes')}<textarea name="notes" maxLength={2000} /></label>
            <span>{t('Sign in on the marketplace to confirm publication.')}</span>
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
          <button type="button" className={dialog.ghost} disabled={busy} onClick={() => onClose(null)}>{pending ? t('Close') : t('Cancel')}</button>
          {!pending && <button type="submit" className={dialog.filled} disabled={!file || busy}>{t('Publish')}</button>}
        </div>
      </form>
    </dialog>
  );
}
