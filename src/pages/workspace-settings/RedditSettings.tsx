import { useEffect, useMemo, useRef, useState } from 'react';

import { fetchWorkspaceReddit, saveWorkspaceReddit, type WorkspaceReddit } from '../../api/reddit';
import type { DefinitionOption } from '../../components/DefinitionPicker';
import { FieldHint } from '../../components/FieldHint';
import { SecretField, secretOptions, useSecretField } from '../../components/SecretField';
import type { SecretFieldHandle, SecretSource } from '../../components/SecretField';
import { t } from '../../i18n';
import { useWorkspaceVariables } from '../workspace/workspaceVariables';
import styles from './SearchSettings.module.css';

/** The Reddit section's draft, held by the page so Save Changes writes it with the rest - as the Search section's is. */
export interface RedditSettingsHandle {
  held: WorkspaceReddit | null;
  failure: string | null;
  clientId: string;
  secret: SecretFieldHandle;
  options: DefinitionOption[];
  dirty: boolean;
  setClientId: (next: string) => void;
  secretEdited: () => void;
  chooseSource: (next: SecretSource) => void;
  save: () => Promise<void>;
  discard: () => void;
}

export function useRedditSettings(workspaceId: string, onChange?: () => void): RedditSettingsHandle {
  const [held, setHeld] = useState<WorkspaceReddit | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [clientId, setClientIdDraft] = useState('');
  const [dirty, setDirty] = useState(false);
  /** Only a secret somebody touched is sent: an untouched field leaves the stored one alone. */
  const [secretTouched, setSecretTouched] = useState(false);
  const secret = useSecretField({ stored: false });
  const secretNow = useRef(secret);
  secretNow.current = secret;
  const { variables, refresh: refreshVariables } = useWorkspaceVariables(workspaceId);

  function apply(found: WorkspaceReddit) {
    setHeld(found);
    setClientIdDraft(found.clientId ?? '');
    secretNow.current.reset({ stored: found.secretSet, variable: found.clientSecretVariableId });
    setDirty(false);
    setSecretTouched(false);
  }

  useEffect(() => {
    let live = true;
    fetchWorkspaceReddit(workspaceId)
      .then((answer) => {
        if (live) apply(answer);
      })
      .catch((cause: unknown) => {
        if (live) setFailure(cause instanceof Error ? cause.message : t('The Reddit settings could not be read.'));
      });
    return () => {
      live = false;
    };
    // apply reads the field through a ref, so the workspace is the only thing this waits on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  function edited() {
    setDirty(true);
    setFailure(null);
    onChange?.();
  }

  const options = useMemo(() => {
    const secrets = secretOptions(variables, workspaceId);
    const reading = held?.clientSecretVariableId ?? null;
    const called = held?.clientSecretVariableName ?? null;
    if (reading === null || called === null || secrets.some((option) => option.value === reading)) return secrets;
    return [{ value: reading, label: called, hint: held?.clientSecretVariableCatalog ?? '' }, ...secrets];
  }, [variables, held, workspaceId]);

  return {
    held,
    failure,
    clientId,
    secret,
    options,
    dirty,
    setClientId(next) {
      setClientIdDraft(next);
      edited();
    },
    secretEdited() {
      setSecretTouched(true);
      edited();
    },
    chooseSource(next) {
      secret.choose(next);
      if (next === 'VARIABLE') refreshVariables();
      setSecretTouched(true);
      edited();
    },
    async save() {
      if (!dirty || held === null) return;
      if (secretTouched && secret.unchosen) throw new Error(t('Choose the workspace secret the Reddit secret is read from.'));
      const sending = secretTouched ? secret.sending : null;
      apply(
        await saveWorkspaceReddit(workspaceId, {
          ...(clientId.trim() !== (held.clientId ?? '') ? { clientId: clientId.trim() } : {}),
          ...(sending === null ? {} : 'variable' in sending ? { clientSecretVariableId: sending.variable } : { clientSecret: sending.value }),
        }),
      );
    },
    discard() {
      if (held !== null) apply(held);
      setFailure(null);
    },
  };
}

/**
 * The workspace's Reddit app, which its Reddit feed sources read with.
 *
 * Reddit answers no anonymous reader, so a Reddit source needs an app somebody
 * made on Reddit: its client id here, and its secret as a secret field like any
 * other - its own copy, or a workspace secret it reads. Saved by the page's Save
 * Changes, as the Search section beside it is.
 */
export function RedditSettings({ reddit, workspaceId }: { reddit: RedditSettingsHandle; workspaceId: string }) {
  const { held } = reddit;

  if (held === null) {
    return (
      <section className={styles.card}>
        <h2 id="reddit" className={styles.heading}>
          {t('Reddit')}
        </h2>
        <p className={styles.note}>{reddit.failure ?? t('Reading…')}</p>
      </section>
    );
  }

  return (
    <section className={styles.card} data-testid="reddit-settings">
      <h2 id="reddit" className={styles.heading}>
        {t('Reddit')}
        <FieldHint label={t('Reddit')}>
          {t('The Reddit app this workspace’s Reddit feeds read with. Make one at reddit.com/prefs/apps - a "script" app, any redirect address - and copy its client id, under its name, and its secret here.')}
        </FieldHint>
      </h2>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="reddit-client-id">
          {t('Client id')}
        </label>
        <input
          id="reddit-client-id"
          className={styles.input}
          type="text"
          value={reddit.clientId}
          onChange={(event) => reddit.setClientId(event.target.value)}
          spellCheck={false}
          autoComplete="off"
          data-testid="reddit-client-id"
        />
      </div>

      <SecretField
        id="reddit-secret"
        label={t('Secret')}
        hint={t('The server asks Reddit for a token with it; it never reaches a model or a page.')}
        field={reddit.secret}
        options={reddit.options}
        variablesPath={`/workspace/${workspaceId}/variables`}
        placeholder={t('Paste the secret')}
        onSource={reddit.chooseSource}
        onValue={reddit.secretEdited}
        onVariable={reddit.secretEdited}
        broken={held.clientSecretVariableMissing ? t('The workspace secret this was read from is gone. Choose another, or give it a secret of its own.') : null}
      />

      {reddit.failure !== null && (
        <p className={styles.error} role="alert">
          {reddit.failure}
        </p>
      )}
    </section>
  );
}
