import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import styles from './Dialog.module.css';
import { t } from '../i18n';
import { MissingFields, Required, needed } from './MissingFields';
import { FieldHint } from './FieldHint';
import { RevealToggle } from './RevealToggle';
import { Select } from './Select';
import chevronDown12Icon from '../assets/chevron-down-12.svg';
import type { VariableVault, VariableVaultInput, VaultAuthMethod } from '../api/variables';

export interface VaultSyncDialogProps {
  open: boolean;
  /** The catalog being linked, for the title. */
  catalogName: string;
  /** The link as it stands, or null for a catalog not synced yet. */
  vault: VariableVault | null;
  onClose: () => void;
  /** Saves and syncs; throwing shows the reason in the dialog and leaves it open. */
  onSubmit: (input: VariableVaultInput) => Promise<void>;
  /** Takes the catalog off Vault; offered only where it is on it. */
  onRemove: () => Promise<void>;
  /** Fetches the stored token or secret id, which the server writes to the audit log. */
  onReveal: () => Promise<string | null>;
}

const METHODS: { method: VaultAuthMethod; label: string }[] = [
  { method: 'TOKEN', label: 'Token' },
  { method: 'APPROLE', label: 'AppRole' },
  { method: 'KUBERNETES', label: 'Kubernetes' },
];

/**
 * Where a catalog's secrets come from in HashiCorp Vault, and how this server
 * signs in to read them.
 *
 * One KV secret per catalog: each of its keys is one of the catalog's secrets.
 * Saving syncs at once, so a wrong address or token is said here, on the form,
 * rather than found later. A token or secret id is never sent back; left
 * empty on a change, the stored one is kept.
 */
export function VaultSyncDialog({ open, catalogName, vault, onClose, onSubmit, onRemove, onReveal }: VaultSyncDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [address, setAddress] = useState('');
  const [namespace, setNamespace] = useState('');
  const [mount, setMount] = useState('secret');
  const [path, setPath] = useState('');
  const [kvVersion, setKvVersion] = useState(2);
  const [method, setMethod] = useState<VaultAuthMethod>('TOKEN');
  const [role, setRole] = useState('');
  const [authMount, setAuthMount] = useState('');
  const [secret, setSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  /** The stored secret, once fetched: shown in the box until it is covered again or typed over. */
  const [stored, setStored] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      setAddress(vault?.address ?? '');
      setNamespace(vault?.namespace ?? '');
      setMount(vault?.mount ?? 'secret');
      setPath(vault?.path ?? '');
      setKvVersion(vault?.kvVersion ?? 2);
      setMethod(vault?.authMethod ?? 'TOKEN');
      setRole(vault?.role ?? '');
      setAuthMount(vault?.authMount ?? '');
      setSecret('');
      setShowSecret(false);
      setStored(null);
      setError(null);
      setBusy(false);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, vault]);

  // A stored secret counts only for the way of signing in it was stored for.
  const secretKept = vault !== null && vault.secretSet && vault.authMethod === method;
  const missing = needed([
    [address.trim() === '', t('an address')],
    [path.trim() === '', t('a secret path')],
    [method === 'TOKEN' && secret.trim() === '' && !secretKept, t('a token')],
    [method !== 'TOKEN' && role.trim() === '', method === 'APPROLE' ? t('a role id') : t('a role')],
  ]);

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That did not work.'));
    } finally {
      setBusy(false);
    }
  }

  /** The eye: a typed secret is uncovered here; a stored one is asked of the server first. */
  async function toggleSecret() {
    if (showSecret) {
      setShowSecret(false);
      if (stored !== null && secret === stored) setSecret('');
      setStored(null);
      return;
    }
    if (secret === '' && secretKept) {
      try {
        const held = await onReveal();
        setStored(held ?? '');
        setSecret(held ?? '');
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('That did not work.'));
        return;
      }
    }
    setShowSecret(true);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (missing.length > 0) return;
    void run(() =>
      onSubmit({
        address: address.trim(),
        namespace: namespace.trim() || null,
        mount: mount.trim() || null,
        path: path.trim(),
        kvVersion,
        authMethod: method,
        role: method === 'TOKEN' ? null : role.trim() || null,
        authMount: method === 'TOKEN' ? null : authMount.trim() || null,
        secret: method === 'KUBERNETES' || (stored !== null && secret === stored) ? null : secret.trim() === '' ? null : secret.trim(),
      }),
    );
  }

  const secretLabel = method === 'APPROLE' ? t('Secret ID') : t('Token');

  return (
    <dialog ref={dialogRef} className={styles.dialog} onCancel={onClose} onClose={onClose} data-testid="vault-dialog">
      <form className={styles.body} onSubmit={handleSubmit}>
        <header className={styles.header}>
          <h2 className={styles.title}>{t('Sync from Vault')}</h2>
        </header>

        <p className={styles.dialogMessage}>
          {t('Each key of one HashiCorp Vault KV secret becomes a secret of {catalog}, and follows Vault: added, changed and removed as Vault\'s are. Variables made here by hand are never touched.').replace('{catalog}', catalogName)}
        </p>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="vault-address">
            {t('Address')}<Required />
          </label>
            <FieldHint label={t('Address')}>{t('Where Vault answers, with its scheme and port: https://vault.example.com:8200. The server must be able to reach it, under the installation\'s proxy rules.')}</FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <input id="vault-address" className={styles.input} type="url" placeholder="https://vault.example.com:8200"
              value={address} onChange={(event) => setAddress(event.target.value)} autoFocus />
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="vault-mount">{t('KV mount')}</label>
            <FieldHint label={t('KV mount')}>{t('The path the key-value secrets engine is enabled at in Vault. It is "secret" unless whoever runs Vault chose another; left empty, "secret" is used.')}</FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <input id="vault-mount" className={styles.input} type="text" placeholder="secret"
              value={mount} onChange={(event) => setMount(event.target.value)} />
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="vault-path">
            {t('Secret path')}<Required />
          </label>
            <FieldHint label={t('Secret path')}>{t('The secret inside the mount whose keys are synced, without the mount: for secret/orknux/production write orknux/production. Each key of it becomes one secret of this catalog.')}</FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <input id="vault-path" className={styles.input} type="text" placeholder="orknux/production"
              value={path} onChange={(event) => setPath(event.target.value)} />
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="vault-kv">{t('KV version')}</label>
            <FieldHint label={t('KV version')}>{t('Which kind of key-value engine the mount is. Version 2 keeps a history of every change and is Vault\'s default; version 1 keeps only the latest value. Vault\'s UI says which a mount is.')}</FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <Select id="vault-kv" className={`${styles.input} ${styles.select}`} chevron={false} value={String(kvVersion)} onChange={(value) => setKvVersion(Number(value))}>
              <option value="2">{t('2 - versioned')}</option>
              <option value="1">{t('1 - unversioned')}</option>
            </Select>
            <img src={chevronDown12Icon} alt="" width={12} height={12} />
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="vault-namespace">{t('Namespace')}</label>
            <FieldHint label={t('Namespace')}>{t('Vault Enterprise and HCP only: the namespace the mount lives in, such as admin/team. Leave it empty on open-source Vault.')}</FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <input id="vault-namespace" className={styles.input} type="text"
              value={namespace} onChange={(event) => setNamespace(event.target.value)} />
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.labelWithHint}>
            <label className={styles.label} htmlFor="vault-method">{t('Sign in with')}</label>
            <FieldHint label={t('Sign in with')}>{t('How this server proves who it is to Vault. A token is pasted here. An AppRole is a role id and a secret id. Kubernetes uses the service account the server runs as, so nothing secret is stored here.')}</FieldHint>
          </span>
          <div className={styles.inputWrapper}>
            <Select id="vault-method" className={`${styles.input} ${styles.select}`} chevron={false} value={method} onChange={(value) => setMethod(value as VaultAuthMethod)}>
              {METHODS.map((one) => (
                <option key={one.method} value={one.method}>{t(one.label)}</option>
              ))}
            </Select>
            <img src={chevronDown12Icon} alt="" width={12} height={12} />
          </div>
          {method === 'KUBERNETES' && (
            <p className={styles.fieldHint}>
              {t('The service account this server runs as signs in, with the token Kubernetes mounts in its pod.')}
            </p>
          )}
        </div>

        {method !== 'TOKEN' && (
          <>
            <div className={styles.field}>
              <span className={styles.labelWithHint}>
                <label className={styles.label} htmlFor="vault-role">
                  {method === 'APPROLE' ? t('Role ID') : t('Role')}<Required />
                </label>
                <FieldHint label={method === 'APPROLE' ? t('Role ID') : t('Role')}>
                  {method === 'APPROLE'
                    ? t('The AppRole\'s role id, as Vault gives it: vault read auth/approle/role/NAME/role-id. It is not secret on its own; the secret id below is.')
                    : t('The Vault role this server\'s service account is bound to, set up in Vault\'s Kubernetes auth method. Its policies decide which secrets can be read.')}
                </FieldHint>
              </span>
              <div className={styles.inputWrapper}>
                <input id="vault-role" className={styles.input} type="text"
                  value={role} onChange={(event) => setRole(event.target.value)} />
              </div>
            </div>
            <div className={styles.field}>
              <span className={styles.labelWithHint}>
                <label className={styles.label} htmlFor="vault-auth-mount">{t('Sign-in mount')}</label>
                <FieldHint label={t('Sign-in mount')}>
                  {t('The path the auth method is enabled at in Vault. Leave it empty for the usual one, shown in grey; fill it in only if Vault\'s administrator enabled it somewhere else.')}
                </FieldHint>
              </span>
              <div className={styles.inputWrapper}>
                <input id="vault-auth-mount" className={styles.input} type="text"
                  placeholder={method === 'APPROLE' ? 'approle' : 'kubernetes'}
                  value={authMount} onChange={(event) => setAuthMount(event.target.value)} />
              </div>
            </div>
          </>
        )}

        {method !== 'KUBERNETES' && (
          <div className={styles.field}>
            <span className={styles.labelWithHint}>
              <label className={styles.label} htmlFor="vault-secret">
              {secretLabel}{method === 'TOKEN' && !secretKept && <Required />}
            </label>
              <FieldHint label={secretLabel}>
                {method === 'APPROLE'
                  ? t('The AppRole\'s secret id: vault write -f auth/approle/role/NAME/secret-id. Kept encrypted. Left empty on a change, the stored one is kept.')
                  : t('A Vault token whose policy can read the secret path above. Kept encrypted. Left empty on a change, the stored one is kept; the eye shows it, and the audit log records that.')}
              </FieldHint>
            </span>
            <div className={styles.inputWrapper}>
              <input id="vault-secret" className={styles.input} type={showSecret ? 'text' : 'password'} autoComplete="off"
                placeholder={secretKept ? t('Stored - leave empty to keep it') : ''}
                value={secret} onChange={(event) => setSecret(event.target.value)} />
              {(secret !== '' || secretKept) && (
                <RevealToggle shown={showSecret} label={secretLabel} onToggle={() => void toggleSecret()} />
              )}
            </div>
          </div>
        )}

        {error !== null && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.actions}>
          {vault !== null && (
            <button type="button" className={styles.destructiveGhost} disabled={busy} style={{ whiteSpace: 'nowrap' }}
              onClick={() => void run(onRemove)} data-testid="vault-remove">
              {t('Stop syncing')}
            </button>
          )}
          <button type="button" className={styles.ghost} onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </button>
          <MissingFields missing={missing}>
            <button type="submit" className={styles.filled} disabled={missing.length > 0 || busy} data-testid="vault-save">
              {busy ? t('Syncing…') : t('Save and sync')}
            </button>
          </MissingFields>
        </div>
      </form>
    </dialog>
  );
}
