import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { createConnection, deleteConnection, updateConnection } from '../api/integrations';
import type { Connection, ConnectionType } from '../api/integrations';
import chevronDown12Icon from '../assets/chevron-down-12.svg';
import { FieldHint } from './FieldHint';
import styles from './Dialog.module.css';
import { t } from '../i18n';
import { MissingFields, Required, needed } from './MissingFields';
import { withScheme } from './address';
import { Select } from './Select';

export interface ConnectionDialogProps {
  /** True to add a default; a connection to edit the one given. */
  open: boolean | Connection;
  onClose: () => void;
  onSaved: (connection: Connection) => void;
}

/**
 * What can be created, which is what a connection can be used for.
 *
 * HTTP is missing on purpose. An admin default carries a name, a type and a URL,
 * and the whole point of a generic HTTP endpoint is that the URL is the workspace's
 * own — so a default would be one shared address that no two workspaces want, while
 * the workspace's own form offers the same type with somewhere to put the address.
 *
 * Email is offered because a mail action sends through one. A default carries the
 * host and nothing else, which is the part a company's relay has in common across
 * every workspace; the login and the from-address are each workspace's own.
 */
const TYPES: ConnectionType[] = ['SLACK', 'SMTP'];

const TYPE_LABELS: Record<ConnectionType, string> = {
  SLACK: 'Slack',
  SMTP: t('Email (SMTP)'),
  IMAP: t('Email inbox (IMAP)'),
  SMPP: t('Text messages (SMPP)'),
  REDDIT: 'Reddit',
  TEAMS: t('Microsoft Teams bot'),
  HTTP: t('HTTP endpoint'),
};

/** Add / Edit Default Connection, from the connection modals frame. */
export function ConnectionDialog({ open, onClose, onSaved }: ConnectionDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const editing = typeof open === 'object' ? open : null;

  const [name, setName] = useState('');
  const [type, setType] = useState<ConnectionType | ''>('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [addToExistingWorkspaces, setAddToExistingWorkspaces] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;

    if (open !== false && !dialog.open) {
      setName(editing?.name ?? '');
      setType(editing?.type ?? '');
      setUrl(editing?.url ?? '');
      setDescription(editing?.description ?? '');
      setAddToExistingWorkspaces(false);
      setConfirmingDelete(false);
      setError(null);
      setSubmitting(false);
      dialog.showModal();
    } else if (open === false && dialog.open) {
      dialog.close();
    }
    // `editing` is derived from `open`, so one dependency is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // What the button waits for, read out beside it; the same list greys it.
  const missing = needed([
    [name.trim() === '', t('a connection name')],
    [type === '', t('a type')],
    [url.trim() === '', t('a URL')],
  ]);
  const complete = missing.length === 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // `type === ''` again so the compiler narrows it; `missing` already says so.
    if (!complete || submitting || type === '') return;

    setSubmitting(true);
    setError(null);
    const input = { name: name.trim(), type, url: url.trim(), description: description.trim() };
    try {
      const saved =
        editing === null
          ? await createConnection({ ...input, addToExistingWorkspaces })
          : await updateConnection(editing.id, input);
      onSaved(saved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the connection.'));
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (editing === null || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      await deleteConnection(editing.id);
      onSaved(editing);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not delete the connection.'));
      setSubmitting(false);
    }
  }

  return (
    <dialog ref={dialogRef} className={`${styles.dialog} ${styles.dialogWide}`} onCancel={onClose} onClose={onClose}>
      <form className={styles.body} onSubmit={handleSubmit}>
        <header className={styles.header}>
          <h2 className={styles.title}>{editing === null ? t('Add Default Connection') : t('Edit Default Connection')}</h2>
        </header>

        <p className={styles.dialogMessage}>
          {editing === null
            ? t('Define a connection that will be automatically assigned to new workspaces')
            : t('Update the default connection settings for all workspaces')}
        </p>

        <div className={styles.fields}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="connection-name">{t('Name')}<Required /></label>
            <div className={styles.inputWrapper}>
              <input
                id="connection-name"
                name="connectionName"
                className={styles.input}
                type="text"
                placeholder={t('e.g. Production Slack')}
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoFocus
                required
              />
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="connection-description">{t('Description')}</label>
            <div className={styles.inputWrapper}>
              <input
                id="connection-description"
                name="connectionDescription"
                className={styles.input}
                type="text"
                maxLength={500}
                placeholder={t('What it is for, e.g. production Jira, the support project')}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="connection-type">{t('Type')}<Required /></label>
            <div className={styles.inputWrapper}>
              <Select
                id="connection-type"
                name="connectionType"
                className={`${styles.input} ${styles.select}`}
                value={type}
                onChange={(picked) => setType(picked as ConnectionType | '')}
                required
                chevron={false}
              >
                <option value="" disabled>{t('Select type...')}</option>
                {TYPES.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {TYPE_LABELS[candidate]}
                  </option>
                ))}
              </Select>
              <img src={chevronDown12Icon} alt="" width={12} height={12} />
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="connection-url">
              {/* A mail server is named, not addressed: there is no URL to type. */}
              {type === 'SMTP' ? 'Host' : 'URL'}<Required />
            </label>
            <div className={styles.inputWrapper}>
              <input
                id="connection-url"
                name="connectionUrl"
                className={`${styles.input} ${styles.inputMono}`}
                type="text"
                placeholder={type === 'SMTP' ? 'smtp.example.com' : 'api.example.com'}
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                onBlur={() => {
                  if (type !== 'SMTP') setUrl(withScheme(url));
                }}
                required
              />
            </div>
          </div>
          {editing === null && (
            <span className={styles.checkboxWithHint}>
              <label className={styles.checkboxField}>
                <input
                  type="checkbox"
                  name="addToExistingWorkspaces"
                  checked={addToExistingWorkspaces}
                  onChange={(event) => setAddToExistingWorkspaces(event.target.checked)}
                />
                <span>{t('Also add to existing workspaces')}</span>
              </label>
              {/*
                Beside the box, not inside its label: the (?) is a button, and a
                button inside a <label> would tick the box on its way to opening.
              */}
              <FieldHint label={t('Also add to existing workspaces')}>
                {t('Otherwise only workspaces created from now on receive it.')}
              </FieldHint>
            </span>
          )}
        </div>

        {confirmingDelete && (
          <p className={styles.warningMessage}>
            Delete <strong>{editing?.name}</strong> from the admin defaults? Workspaces already using it keep
            their own copy, credentials included.
          </p>
        )}

        {error !== null && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.actions}>
          {editing !== null && !confirmingDelete && (
            <button
              type="button"
              className={styles.destructiveGhost}
              onClick={() => setConfirmingDelete(true)}
              disabled={submitting}
            >{t('Delete')}</button>
          )}
          {confirmingDelete ? (
            <>
              <button
                type="button"
                className={styles.ghost}
                onClick={() => setConfirmingDelete(false)}
                disabled={submitting}
              >{t('Keep')}</button>
              <button type="button" className={styles.destructive} onClick={handleDelete} disabled={submitting}>
                {submitting ? t('Deleting…') : t('Delete Connection')}
              </button>
            </>
          ) : (
            <>
              <button type="button" className={styles.ghost} onClick={onClose} disabled={submitting}>
                {t('Cancel')}
              </button>
              <MissingFields missing={missing}>
                <button type="submit" className={styles.filled} disabled={!complete || submitting}>
                  {submitting ? t('Saving…') : editing === null ? t('Add Connection') : t('Save Changes')}
                </button>
              </MissingFields>
            </>
          )}
        </div>
      </form>
    </dialog>
  );
}
