import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { addFeedSource, createFeedWorkflow, fetchFeedWorkflows, previewFeed } from '../../api/feeds';
import type { FeedPreview, FeedSource, FeedWorkflow } from '../../api/feeds';
import rssIcon from '../../assets/rss.svg';
import workflowIcon from '../../assets/workflow.svg';
import dialog from '../../components/Dialog.module.css';
import { Select } from '../../components/Select';
import { t } from '../../i18n';
import styles from './FeedsPage.module.css';

export interface AddFeedSourceDialogProps {
  open: boolean;
  workspaceId: string;
  onClose: () => void;
  /** After a source is added; [edit] when the workflow it reads was just drawn and is to be opened in the editor. */
  onAdded: (source: FeedSource, edit: boolean) => Promise<void> | void;
}

type Kind = 'RSS' | 'WORKFLOW';

/** How long typing an address waits before the feed is looked at, so a pasted address is one request. */
const LOOK_PAUSE_MS = 600;

/**
 * Adds a source, of either kind.
 *
 * An RSS source is an address - the feed's, or a site's that names one - and
 * the dialog reads it as it is typed, showing the feed's title and first few
 * items, so somebody knows what they are adding before they add it. A workflow
 * source is one of the workspace's workflows, those whose graph marks an output
 * offered first; or a new one from the template, opened in the editor so its
 * prompt and agent can be set.
 */
export function AddFeedSourceDialog({ open, workspaceId, onClose, onAdded }: AddFeedSourceDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<Kind>('RSS');
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [preview, setPreview] = useState<FeedPreview | null>(null);
  const [looking, setLooking] = useState(false);
  const [lookError, setLookError] = useState<string | null>(null);
  const [workflows, setWorkflows] = useState<FeedWorkflow[] | null>(null);
  const [workflowId, setWorkflowId] = useState('');
  const [fromTemplate, setFromTemplate] = useState(false);
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    if (open && !element.open) {
      setKind('RSS');
      setUrl('');
      setName('');
      setPreview(null);
      setLookError(null);
      setWorkflowId('');
      setWorkflows(null);
      setFromTemplate(false);
      setTopic('');
      setError(null);
      setBusy(false);
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open || kind !== 'WORKFLOW' || workflows !== null) return;
    fetchFeedWorkflows(workspaceId)
      .then((found) => {
        setWorkflows(found);
        // No workflow returns anything yet: the template is the suggestion.
        if (!found.some((one) => one.returnsOutput)) setFromTemplate(true);
      })
      .catch(() => setWorkflows([]));
  }, [open, kind, workspaceId, workflows]);

  // The feed, read as the address is typed.
  useEffect(() => {
    setPreview(null);
    setLookError(null);
    const wanted = url.trim();
    if (kind !== 'RSS' || !/^https?:\/\/\S+\.\S+|^https?:\/\/[^/\s]+:\d+/.test(wanted)) return;
    let left = false;
    const timer = window.setTimeout(() => {
      setLooking(true);
      previewFeed(workspaceId, wanted)
        .then((found) => {
          if (!left) setPreview(found);
        })
        .catch((cause) => {
          if (!left) setLookError(cause instanceof Error ? cause.message : t('That address could not be read as a feed.'));
        })
        .finally(() => {
          if (!left) setLooking(false);
        });
    }, LOOK_PAUSE_MS);
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
  }, [url, kind, workspaceId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (kind === 'RSS') {
        const made = await addFeedSource({ workspaceId, kind, url: preview?.url ?? url.trim(), name: name.trim() || null });
        await onAdded(made, false);
      } else if (fromTemplate) {
        const made = await createFeedWorkflow(workspaceId, name.trim() || t('News'), topic.trim() || null);
        await onAdded(made, true);
      } else {
        const made = await addFeedSource({ workspaceId, kind, workflowId, name: name.trim() || null });
        await onAdded(made, false);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That did not work.'));
      setBusy(false);
    }
  }

  const ready = kind === 'RSS' ? url.trim() !== '' : fromTemplate || workflowId !== '';

  return (
    <dialog ref={ref} className={dialog.dialog} onCancel={onClose} onClose={onClose} data-testid="feed-add-dialog">
      <form className={dialog.body} onSubmit={submit}>
        <header className={dialog.header}>
          <h2 className={dialog.title}>{t('Add a source')}</h2>
        </header>

        <div className={styles.kinds} role="radiogroup" aria-label={t('Kind of source')}>
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'RSS'}
            className={kind === 'RSS' ? styles.kindChosen : styles.kind}
            onClick={() => setKind('RSS')}
            data-testid="feed-kind-rss"
          >
            <img src={rssIcon} alt="" width={16} height={16} />
            <span className={styles.kindName}>{t('RSS feed')}</span>
            <span className={styles.kindHint}>{t('An RSS or Atom address, or a site that names one.')}</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'WORKFLOW'}
            className={kind === 'WORKFLOW' ? styles.kindChosen : styles.kind}
            onClick={() => setKind('WORKFLOW')}
            data-testid="feed-kind-workflow"
          >
            <img src={workflowIcon} alt="" width={16} height={16} />
            <span className={styles.kindName}>{t('Workflow')}</span>
            <span className={styles.kindHint}>{t('A workflow whose output is a list of items.')}</span>
          </button>
        </div>

        {kind === 'RSS' && (
          <div className={dialog.field}>
            <label className={dialog.label} htmlFor="feed-url">
              {t('Address')}
            </label>
            <div className={dialog.inputWrapper}>
              <input
                id="feed-url"
                className={dialog.input}
                type="url"
                placeholder="https://example.com/feed.xml"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                autoFocus
                data-testid="feed-url"
              />
            </div>
            {looking && <p className={dialog.fieldHint}>{t('Reading the feed…')}</p>}
            {lookError !== null && (
              <p className={dialog.error} role="alert">
                {lookError}
              </p>
            )}
            {preview !== null && (
              <div className={styles.preview} data-testid="feed-preview">
                <p className={styles.previewTitle} data-testid="feed-preview-title">
                  {preview.title ?? preview.url}
                </p>
                {preview.url !== url.trim() && <p className={styles.previewUrl}>{preview.url}</p>}
                <ul className={styles.previewItems}>
                  {preview.titles.map((title, index) => (
                    <li key={index}>{title}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {kind === 'WORKFLOW' && (
          <>
            <div className={dialog.field}>
              <label className={dialog.checkboxField}>
                <input type="radio" name="feed-workflow-from" checked={!fromTemplate} onChange={() => setFromTemplate(false)} data-testid="feed-workflow-existing" />
                {t('A workflow of this workspace')}
              </label>
              {!fromTemplate && (
                <Select value={workflowId} onChange={setWorkflowId} className={dialog.select} aria-label={t('Workflow')}>
                  <option value="">{t('Choose a workflow')}</option>
                  {(workflows ?? []).map((one) => (
                    <option key={one.workflowId} value={one.workflowId} data-hint={one.returnsOutput ? undefined : t('Marks no node as its output yet')}>
                      {one.name}
                    </option>
                  ))}
                </Select>
              )}
              <label className={dialog.checkboxField}>
                <input type="radio" name="feed-workflow-from" checked={fromTemplate} onChange={() => setFromTemplate(true)} data-testid="feed-workflow-template" />
                {t('A new workflow from the template')}
              </label>
              {fromTemplate && (
                <p className={dialog.fieldHint}>
                  {t('A schedule every morning, an agent asked for the items as JSON, and its answer marked as the workflow\'s output. It opens in the editor to set the prompt and the agent; the schedule runs it once it is published.')}
                </p>
              )}
            </div>
            {fromTemplate && (
              <div className={dialog.field}>
                <label className={dialog.label} htmlFor="feed-topic">
                  {t('What it is about')}
                </label>
                <div className={dialog.inputWrapper}>
                  <input id="feed-topic" className={dialog.input} type="text" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder={t('e.g. AI research, the local council')} />
                </div>
              </div>
            )}
          </>
        )}

        <div className={dialog.field}>
          <label className={dialog.label} htmlFor="feed-name">
            {t('Name')}
            <span className={dialog.optional}> {kind === 'RSS' ? t('(the feed\'s own title when empty)') : t('(the workflow\'s name when empty)')}</span>
          </label>
          <div className={dialog.inputWrapper}>
            <input id="feed-name" className={dialog.input} type="text" value={name} onChange={(event) => setName(event.target.value)} data-testid="feed-name" />
          </div>
        </div>

        {error !== null && (
          <p className={dialog.error} role="alert" data-testid="feed-add-error">
            {error}
          </p>
        )}

        <div className={dialog.actions}>
          <button type="button" className={dialog.ghost} onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </button>
          <button type="submit" className={dialog.filled} disabled={!ready || busy} data-testid="feed-add-submit">
            {busy ? t('Adding…') : kind === 'WORKFLOW' && fromTemplate ? t('Create and open') : t('Add')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
