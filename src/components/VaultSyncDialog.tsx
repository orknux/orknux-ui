import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import styles from './Dialog.module.css';
import { t } from '../i18n';
import { MissingFields, Required, needed } from './MissingFields';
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
export function VaultSyncDialog({ open, catalogName, vault, onClose, onSubmit, onRemove }: VaultSyncDialogProps) {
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
        secret: method === 'KUBERNETES' ? null : secret.trim() === '' ? null : secret.trim(),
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
          <label className={styles.label} htmlFor="vault-address">
            {t('Address')}<Required />
          </label>
          <div className={styles.inputWrapper}>
            <input id="vault-address" className={styles.input} type="url" placeholder="https://vault.example.com:8200"
              value={address} onChange={(event) => setAddress(event.target.value)} autoFocus />
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="vault-mount">{t('KV mount')}</label>
          <div className={styles.inputWrapper}>
            <input id="vault-mount" className={styles.input} type="text" placeholder="secret"
              value={mount} onChange={(event) => setMount(event.target.value)} />
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="vault-path">
            {t('Secret path')}<Required />
          </label>
          <div className={styles.inputWrapper}>
            <input id="vault-path" className={styles.input} type="text" placeholder="orknux/production"
              value={path} onChange={(event) => setPath(event.target.value)} />
          </div>
          <p className={styles.fieldHint}>{t('The secret inside the mount whose keys are synced, without the mount.')}</p>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="vault-kv">{t('KV version')}</label>
          <div className={styles.inputWrapper}>
            <Select id="vault-kv" className={`${styles.input} ${styles.select}`} chevron={false} value={String(kvVersion)} onChange={(value) => setKvVersion(Number(value))}>
              <option value="2">{t('2 - versioned')}</option>
              <option value="1">{t('1 - unversioned')}</option>
            </Select>
            <img src={chevronDown12Icon} alt="" width={12} height={12} />
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="vault-namespace">{t('Namespace')}</label>
          <div className={styles.inputWrapper}>
            <input id="vault-namespace" className={styles.input} type="text"
              value={namespace} onChange={(event) => setNamespace(event.target.value)} />
          </div>
          <p className={styles.fieldHint}>{t('Vault Enterprise only; leave it empty otherwise.')}</p>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="vault-method">{t('Sign in with')}</label>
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
              <label className={styles.label} htmlFor="vault-role">
                {method === 'APPROLE' ? t('Role ID') : t('Role')}<Required />
              </label>
              <div className={styles.inputWrapper}>
                <input id="vault-role" className={styles.input} type="text"
                  value={role} onChange={(event) => setRole(event.target.value)} />
              </div>
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="vault-auth-mount">{t('Sign-in mount')}</label>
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
            <label className={styles.label} htmlFor="vault-secret">
              {secretLabel}{method === 'TOKEN' && !secretKept && <Required />}
            </label>
            <div className={styles.inputWrapper}>
              <input id="vault-secret" className={styles.input} type="password" autoComplete="off"
                placeholder={secretKept ? t('Stored - leave empty to keep it') : ''}
                value={secret} onChange={(event) => setSecret(event.target.value)} />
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
