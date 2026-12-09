import { useEffect, useRef, useState } from 'react';
import { OpenFullPageLink } from './OpenFullPageLink';
import type { FormEvent } from 'react';

import { createAgent } from '../api/agents';
import type { Agent } from '../api/agents';
import { AgentForm } from './AgentForm';
import type { AgentFormStyles } from './AgentForm';
import { DrawerEdge } from './DrawerWidth';
import { PanelClose, panelEscape } from './PanelClose';
import styles from './Dialog.module.css';
import { t } from '../i18n';
import { MissingFields, Required, needed } from './MissingFields';

export interface CreateAgentDialogProps {
  /**
   * Whether this stands over the page or beside it.
   *
   * A modal is right when what somebody is doing has nothing to do with what
   * is behind it; making a component for the node they are editing is the
   * opposite, so the workflow editor asks for a panel and keeps its graph.
   */
  placement?: 'modal' | 'panel';
  open: boolean;
  workspaceId: string;
  /**
   * Null makes one; an agent opens its definition as it stands.
   *
   * Making an agent asks for a name and a description and nothing else - there
   * is no model to choose for something that does not exist yet, and no grant
   * to give it. Everything else an agent is arrives the moment it does, which
   * is why the two are not the same form.
   */
  agent?: Agent | null;
  onClose: () => void;
  /** What was made, or what was saved with the form's own Save. */
  onCreated: (agent: Agent) => void;
  /**
   * What a save the panel made by itself handed back - a moment after an
   * edit, or with the page's own save - which keeps the panel open where
   * [onCreated] puts it away. Left out, those saves are reported to
   * [onCreated] as well.
   */
  onKept?: (agent: Agent) => void;
  /**
   * Set, while an agent's settings are open and edited, to what saves them -
   * so a page with a Save of its own (the workflow editor) saves the agent
   * beside it too, rather than leaving the edit in a panel nobody pressed
   * Save in. Null while nothing here is edited.
   */
  pendingSave?: { current: (() => void) | null };
}

/** How long after the last edit an agent open beside a graph is saved. */
const SAVE_AFTER_MS = 1000;

/** The dialog's own names for what the form needs. */
const FORM_STYLES: AgentFormStyles = {
  // The padding belongs to the panel around it, which also holds the title.
  body: styles.fields,
  fields: styles.fields,
  field: styles.field,
  label: styles.label,
  input: styles.input,
  select: styles.select,
  inputWrapper: styles.inputWrapper,
  inputWrapperTall: styles.inputWrapperTall,
  textarea: styles.textarea,
  labelRow: styles.labelRow,
  jump: styles.jump,
  error: styles.error,
  actions: styles.actions,
  ghost: styles.ghost,
  filled: styles.filled,
};

/**
 * Create agent, from the agent list — and the whole of an agent's definition
 * again for one that exists, where the frame around it is a panel rather than a
 * modal.
 *
 * A modal still only creates: settings for something real want a URL, room, and
 * somewhere to keep a Danger Zone, which is what the agent's own page is for.
 * Beside a workflow graph the bargain is different — the reason somebody is
 * reading an agent there is the node in front of them, and a page would take
 * that off the screen to show a form this one already holds.
 */
export function CreateAgentDialog({ open, workspaceId, agent = null, onClose, onCreated, onKept, placement = 'modal', pendingSave }: CreateAgentDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  /** The edit waiting for its save, in a panel that saves as it goes. */
  const waiting = useRef<number | null>(null);
  const pending = useRef<(() => void) | null>(null);
  /** Whether the save under way is one the panel made by itself, rather than its Save button. */
  const byItself = useRef(false);

  /*
   * Beside a workflow graph the editor saves as it goes, so the agent does
   * too: a second after the last edit, from whatever control made it - a model
   * picked or a tool switched sends no `input` event, which is all this used to
   * listen for, so such an edit was left in the panel and lost. The editor's
   * own save still takes a waiting one with it, and closing the panel saves it
   * at once.
   */
  function changedNow(changed: boolean) {
    if (waiting.current !== null) window.clearTimeout(waiting.current);
    waiting.current = null;
    if (!changed) {
      pending.current = null;
      if (pendingSave !== undefined) pendingSave.current = null;
      return;
    }
    const submit = () => {
      if (waiting.current !== null) window.clearTimeout(waiting.current);
      waiting.current = null;
      pending.current = null;
      byItself.current = true;
      settingsRef.current?.querySelector('form')?.requestSubmit();
    };
    pending.current = submit;
    if (pendingSave !== undefined) pendingSave.current = submit;
    if (placement === 'panel') waiting.current = window.setTimeout(submit, SAVE_AFTER_MS);
  }

  /** Closed from its own X or Escape: what is waiting is saved first, not dropped. */
  function closeSaving() {
    pending.current?.();
    onClose();
  }

  useEffect(() => () => {
    if (waiting.current !== null) window.clearTimeout(waiting.current);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;

    if (open && !dialog.open) {
      setName('');
      setDescription('');
      setError(null);
      setSubmitting(false);
      if (placement === 'panel') dialog.show();
      else dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim() === '' || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      onCreated(
        await createAgent({ workspaceId, name: name.trim(), type: 'LLM', description: description.trim() || undefined }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not create the agent.'));
      setSubmitting(false);
    }
  }

  // What the button waits for, read out beside it; the same list greys it.
  const missing = needed([[name.trim() === '', t('an agent name')]]);

  return (
    <dialog ref={dialogRef} className={`${styles.dialog} ${styles.dialogWide} ${placement === 'panel' ? styles.dialogPanel : ''}`} onCancel={onClose} onClose={onClose} onKeyDown={panelEscape(placement, agent !== null ? closeSaving : onClose)}>
      <DrawerEdge placement={placement} />
      {agent !== null ? (
        <div className={styles.body} ref={settingsRef}>
          <header className={styles.header}>
            <h2 className={styles.title}>{t('Agent Settings')}</h2>
            <OpenFullPageLink to={`/workspace/${workspaceId}/agents/${agent.id}/settings`} />
            {placement === 'panel' && <PanelClose onClose={closeSaving} />}
          </header>

          {/*
            Mounted only while this is open, and keyed by which agent it holds,
            which is what resets it: the form reads its fields as it mounts, so
            opening the panel on a second agent starts it over without anything
            having to empty it.
          */}
          {open && (
            <AgentForm
              key={agent.id}
              workspaceId={workspaceId}
              agent={agent}
              styles={FORM_STYLES}
              onSaved={(saved) => {
                if (pendingSave !== undefined) pendingSave.current = null;
                const quietly = byItself.current;
                byItself.current = false;
                if (quietly && onKept !== undefined) onKept(saved);
                else onCreated(saved);
              }}
              onChanged={changedNow}
              onCancel={onClose}
            />
          )}
        </div>
      ) : (
        <form className={styles.body} onSubmit={handleSubmit}>
          <header className={styles.header}>
            <h2 className={styles.title}>{t('Create agent')}</h2>
            {placement === 'panel' && <PanelClose onClose={onClose} />}
          </header>

          <div className={styles.fields}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="create-agent-name">{t('Agent name')}<Required /></label>
              <div className={styles.inputWrapper}>
                <input
                  id="create-agent-name"
                  name="agentName"
                  className={styles.input}
                  type="text"
                  placeholder={t('e.g. Research Agent')}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoFocus
                  required
                />
              </div>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="create-agent-description">
                {t('Description')}
              </label>
              <div className={`${styles.inputWrapper} ${styles.inputWrapperTall}`}>
                <textarea
                  id="create-agent-description"
                  name="agentDescription"
                  className={`${styles.input} ${styles.textarea}`}
                  placeholder={t('What this agent does.')}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </div>
            </div>
          </div>

          {error !== null && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}

          <div className={styles.actions}>
            <button type="button" className={styles.ghost} onClick={onClose} disabled={submitting}>
              {t('Cancel')}
            </button>
            <MissingFields missing={missing}>
              <button type="submit" className={styles.filled} disabled={missing.length > 0 || submitting}>
                {submitting ? t('Creating…') : 'Create'}
              </button>
            </MissingFields>
          </div>
        </form>
      )}
    </dialog>
  );
}
