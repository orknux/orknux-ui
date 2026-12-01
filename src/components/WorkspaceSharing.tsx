import { useCallback, useEffect, useState } from 'react';

import { fetchProviders } from '../api/models';
import { fetchSharesGiven, fetchSharesReceived, removeWorkspaceShare, shareWithWorkspace } from '../api/sharing';
import type { ShareKind, WorkspaceShare } from '../api/sharing';
import { fetchVariableCatalogs } from '../api/variables';
import { fetchWorkspaceConnections } from '../api/integrations';
import { fetchWorkspaces } from '../api/workspaces';
import chevronDown12Icon from '../assets/chevron-down-12.svg';
import { t } from '../i18n';
import { FieldHint } from './FieldHint';
import table from './WorkspaceMembers.module.css';
import styles from './WorkspaceSharing.module.css';
import { Select } from './Select';

interface Choice {
  id: string;
  name: string;
}

const KINDS: ShareKind[] = ['VARIABLE_CATALOG', 'MODEL_PROVIDER', 'CONNECTION'];

/** The picker's value for every workspace, those made later included: one share, not one per workspace. */
const ALL = '*';

function kindName(kind: ShareKind): string {
  if (kind === 'CONNECTION') return t('Connection');
  return kind === 'VARIABLE_CATALOG' ? t('Variable catalog') : t('Model provider');
}

/**
 * The share being chosen in the section's three pickers, held by the page so
 * its Save Changes writes it with everything else.
 *
 * The section's own Share button still shares at once. But the page has one
 * Save, and a share chosen and then left for it was dropped without a word -
 * the pickers were the only fields on the page that Save did not read.
 */
export interface SharingDraft {
  kind: ShareKind;
  component: string;
  grantee: string;
  choose: (next: Partial<Pick<SharingDraft, 'kind' | 'component' | 'grantee'>>) => void;
  /** Shares what is chosen, if anything; refuses in words when it is only half chosen. */
  save: () => Promise<void>;
  /** Back to nothing chosen. */
  discard: () => void;
  /** Bumped whenever a share is made, so the lists read again. */
  version: number;
}

export function useSharingDraft(workspaceId: string, onChange: () => void, onSettled: () => void): SharingDraft {
  const [kind, setKind] = useState<ShareKind>('VARIABLE_CATALOG');
  const [component, setComponent] = useState('');
  const [grantee, setGrantee] = useState('');
  const [version, setVersion] = useState(0);

  function discard() {
    setKind('VARIABLE_CATALOG');
    setComponent('');
    setGrantee('');
  }

  return {
    kind,
    component,
    grantee,
    version,
    choose(next) {
      if (next.kind !== undefined) {
        setKind(next.kind);
        setComponent('');
      }
      if (next.component !== undefined) setComponent(next.component);
      if (next.grantee !== undefined) setGrantee(next.grantee);
      onChange();
    },
    async save() {
      if (component === '' && grantee === '') return;
      if (component === '') throw new Error(t('Sharing: choose what to share, or discard the workspace chosen to share it with.'));
      if (grantee === '') throw new Error(t('Sharing: choose the workspace to share it with, or every workspace.'));
      // Every workspace is one share, which reaches workspaces made later as well.
      if (grantee === ALL) await shareWithWorkspace(workspaceId, null, kind, component, true);
      else await shareWithWorkspace(workspaceId, grantee, kind, component);
      discard();
      setVersion((held) => held + 1);
      onSettled();
    },
    discard,
  };
}

/**
 * Workspace Settings > Sharing: what this workspace lends other workspaces,
 * and what they lend it.
 *
 * Lent, not copied - the borrower's agents use the one catalog or provider,
 * so what its owner changes is what they use next. And used, not seen: the
 * borrower's people still cannot open this workspace. Each change is made the
 * moment it is pressed, as an issue type is, since taking a share back takes
 * the borrower's agents off it and that is not something to leave pending
 * behind a Save. A share chosen and not pressed is the page's: its Save
 * Changes makes it, and Discard clears it - see [useSharingDraft].
 */
export function WorkspaceSharing({ workspaceId, draft }: { workspaceId: string; draft: SharingDraft }) {
  const [given, setGiven] = useState<WorkspaceShare[] | null>(null);
  const [received, setReceived] = useState<WorkspaceShare[]>([]);
  const [catalogs, setCatalogs] = useState<Choice[]>([]);
  const [providers, setProviders] = useState<Choice[]>([]);
  const [connections, setConnections] = useState<Choice[]>([]);
  const [workspaces, setWorkspaces] = useState<Choice[]>([]);
  const { kind, component, grantee } = draft;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetchSharesGiven(workspaceId)
      .then(setGiven)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not load what is shared.')));
    fetchSharesReceived(workspaceId).then(setReceived).catch(() => setReceived([]));
  }, [workspaceId]);

  // Again whenever the page's Save made a share.
  useEffect(() => {
    load();
  }, [load, draft.version]);

  useEffect(() => {
    fetchVariableCatalogs(workspaceId)
      .then((held) => setCatalogs(held.map((one) => ({ id: one.id, name: one.name }))))
      .catch(() => setCatalogs([]));
    fetchProviders(workspaceId)
      .then((held) => setProviders(held.map((one) => ({ id: one.id, name: one.name }))))
      .catch(() => setProviders([]));
    // Its own connections: an inherited one is the installation's default, not this workspace's to lend.
    fetchWorkspaceConnections(workspaceId)
      .then((held) => setConnections(held.filter((one) => !one.inherited && one.workspaceId === workspaceId).map((one) => ({ id: one.id, name: one.name }))))
      .catch(() => setConnections([]));
    // Only the workspaces the person here can see: a picker is no way to learn another's name.
    fetchWorkspaces(0, 200)
      .then((held) => setWorkspaces(held.content.filter((one) => one.id !== workspaceId).map((one) => ({ id: one.id, name: one.name }))))
      .catch(() => setWorkspaces([]));
  }, [workspaceId]);

  const choices = kind === 'VARIABLE_CATALOG' ? catalogs : kind === 'CONNECTION' ? connections : providers;

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      load();
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : t('Could not change what is shared.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={table.card} data-testid="workspace-sharing">
      <span className={table.heading}>
        <h2 id="sharing" className={table.title}>{t('Sharing')}</h2>
        <FieldHint label={t('Sharing')}>
          {t("Lends this workspace's variable catalogs, model providers and connections to other workspaces, or to every workspace - those made later too. Their agents use them as they are here; their people still cannot open this workspace, and a lent connection's credentials stay here. Taking a share back takes it from their agents at once.")}
        </FieldHint>
      </span>

      <div className={styles.add}>
        <Picker label={t('Share')} value={kind} onChange={(value) => draft.choose({ kind: value as ShareKind })}>
          {KINDS.map((one) => <option key={one} value={one}>{kindName(one)}</option>)}
        </Picker>
        <Picker label={kindName(kind)} value={component} onChange={(value) => draft.choose({ component: value })} testId="share-component">
          <option value="">{t('Choose…')}</option>
          {choices.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </Picker>
        <Picker label={t('With workspace')} value={grantee} onChange={(value) => draft.choose({ grantee: value })} testId="share-workspace">
          <option value="">{t('Choose…')}</option>
          <option value={ALL}>{t('Every workspace')}</option>
          {workspaces.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </Picker>
        <button
          type="button"
          className={styles.share}
          disabled={busy || component === '' || grantee === ''}
          onClick={() => void act(() => draft.save())}
        >
          {t('Share')}
        </button>
      </div>

      {error !== null && <p className={table.error} role="alert">{error}</p>}

      {given !== null && given.length > 0 && (
        <div className={table.tableBox}>
          <table className={table.table} data-testid="shares-given">
            <thead>
              <tr>
                <th>{t('Shared')}</th>
                <th>{t('With workspace')}</th>
                <th>{t('By')}</th>
                <th aria-label={t('Actions')} />
              </tr>
            </thead>
            <tbody>
              {given.map((share) => (
                <tr key={share.id} data-testid="share-given">
                  <td>
                    <span className={table.person}>
                      <span className={table.name}>{share.componentName ?? t('Removed')}</span>
                      <span className={table.detail}>{kindName(share.kind)}</span>
                    </span>
                  </td>
                  <td>{share.everyWorkspace ? t('Every workspace') : share.granteeWorkspaceName ?? t('Removed workspace')}</td>
                  <td className={table.through}>{share.createdBy}</td>
                  <td className={styles.actions}>
                    <button
                      type="button"
                      className={styles.unshare}
                      disabled={busy}
                      onClick={() => void act(() => removeWorkspaceShare(share.id))}
                    >
                      {t('Stop sharing')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {received.length > 0 && (
        <div className={table.tableBox}>
          <table className={table.table} data-testid="shares-received">
            <thead>
              <tr>
                <th>{t('Shared with this workspace')}</th>
                <th>{t('From workspace')}</th>
              </tr>
            </thead>
            <tbody>
              {received.map((share) => (
                <tr key={share.id} data-testid="share-received">
                  <td>
                    <span className={table.person}>
                      <span className={table.name}>{share.componentName ?? t('Removed')}</span>
                      <span className={table.detail}>{kindName(share.kind)}</span>
                    </span>
                  </td>
                  <td>{share.ownerWorkspaceName ?? t('Removed workspace')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Picker({ label, value, onChange, children, testId }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <label className={styles.field}>
      <span className={styles.label}>{label}</span>
      <span className={table.pickerBox}>
        <Select className={table.picker} value={value} onChange={(picked) => onChange(picked)} data-testid={testId} chevron={false}>
          {children}
        </Select>
        <img className={table.chevron} src={chevronDown12Icon} alt="" width={12} height={12} />
      </span>
    </label>
  );
}
