import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { authLabel, authTypeLabel, secretPlaceholder } from '../../api/integrations';
import {
  addMyMcpServer,
  checkMyMcpServer,
  fetchApprovedMcpServers,
  fetchMyMcpServers,
  removeMyMcpServer,
  revealMyMcpServerSecret,
  updateMyMcpServer,
} from '../../api/personalMcp';
import type { ApprovedMcpServer, McpAuthType, PersonalMcpServer } from '../../api/personalMcp';
import chevronDown12Icon from '../../assets/chevron-down-12.svg';
import settingsIcon from '../../assets/settings-14.svg';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import dialog from '../../components/Dialog.module.css';
import { useHoverHint } from '../../components/HoverHint';
import { Loader } from '../../components/Loader';
import { MissingFields, Required, needed } from '../../components/MissingFields';
import { RevealToggle } from '../../components/RevealToggle';
import { Select } from '../../components/Select';
import { t } from '../../i18n';
import styles from './WorkspaceIntegrationsPage.module.css';

const AUTH_TYPES: McpAuthType[] = ['NONE', 'BEARER_TOKEN', 'API_KEY', 'BASIC'];

/** Where the last Check left a server, kept on this page only: the server keeps no record of a person's own checks. */
interface Checked {
  reachable: boolean;
  detail: string;
}

/**
 * The signed-in person's own MCP servers (Orknux Personal), on the Integrations
 * page beside the workspace's: the same card and table, so one kind of thing
 * looks like one kind of thing. Added from the administrator's approved list -
 * or by address, where that is allowed - with the person's own credential, and
 * used only in their own chats and Slack direct messages, in every workspace.
 */
export function PrivateMcpServers({ admin = false }: { admin?: boolean }) {
  const { hintFor, hint } = useHoverHint();
  const [servers, setServers] = useState<PersonalMcpServer[] | null>(null);
  const [approved, setApproved] = useState<ApprovedMcpServer[]>([]);
  const [anyAllowed, setAnyAllowed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<string, Checked>>({});
  const [checking, setChecking] = useState<string | null>(null);
  /** The dialog: 'new' to add one, a server to change it, null while closed. */
  const [editing, setEditing] = useState<PersonalMcpServer | 'new' | null>(null);

  const load = useCallback(async () => {
    const [mine, list] = await Promise.all([fetchMyMcpServers(), fetchApprovedMcpServers()]);
    setServers(mine.servers);
    setAnyAllowed(mine.anyAllowed);
    setApproved(list);
  }, []);

  useEffect(() => {
    load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not load your MCP servers.')));
  }, [load]);

  async function check(server: PersonalMcpServer) {
    setChecking(server.id);
    setError(null);
    try {
      const said = await checkMyMcpServer(server.id);
      setChecked((held) => ({ ...held, [server.id]: { reachable: said.reachable, detail: said.detail } }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    } finally {
      setChecking(null);
    }
  }

  // Nothing to choose from and nothing to type: said in words, with who can change it.
  const closed = approved.length === 0 && !anyAllowed;

  return (
    <section className={styles.card} data-testid="private-mcp-servers">
      <div className={styles.cardHeader}>
        <div className={styles.cardTitles}>
          <h2 id="private-mcp-servers" className={styles.cardTitle}>{t('Private MCP Servers')}</h2>
          <p className={styles.cardSubtitle}>
            {t('Yours alone, in every workspace, with your own token or key. Agents use them only in your own chats and Slack direct messages.')}
          </p>
        </div>
        <span className={styles.headerButtons}>
          {/*
            Nothing approved and no address allowed: the button is drawn switched off, and resting on it says why and
            who can change that. On the wrapper, because a disabled button gets no pointer events of its own.
          */}
          <span
            className={styles.addButtonHold}
            data-testid="private-mcp-add-hold"
            {...(closed
              ? hintFor(
                  admin
                    ? t('No server can be added yet: approve one, or allow any server, under Admin → Settings → Personal MCP servers.')
                    : t('No server can be added yet: an administrator approves servers under Admin → Settings → Personal MCP servers.'),
                )
              : {})}
          >
          <button
            type="button"
            className={styles.addButton}
            onClick={() => setEditing('new')}
            disabled={closed}
            data-testid="private-mcp-add"
          >
            {t('+ Add Server')}
          </button>
          </span>
          {hint}
        </span>
      </div>

      {error !== null && (
        <p className={styles.pageError} role="alert">
          {error}
        </p>
      )}

      <div className={styles.tableHeader}>
        <span className={styles.colName}>{t('Name')}</span>
        <span className={styles.colGrow}>{t('Address')}</span>
        <span className={styles.colMeta}>{t('Auth')}</span>
        <span className={styles.colMeta}>{t('Status')}</span>
        <span className={styles.colActions}>{t('Actions')}</span>
      </div>

      {servers === null && error === null && <p className={styles.notice}><Loader /></p>}
      {servers?.length === 0 && (
        <p className={styles.notice} data-testid="private-mcp-empty">
          {closed
            ? t('No MCP servers of your own yet, and none can be added: an administrator approves servers under Admin → Settings → Personal MCP servers.')
            : t('No MCP servers of your own yet.')}
        </p>
      )}

      {servers?.map((server) => {
        const last = checked[server.id];
        const state = !server.usable
          ? { dot: styles.dotIdle, label: server.enabled ? t('Not used: only approved servers are allowed now') : t('Switched off') }
          : last === undefined
            ? { dot: styles.dotIdle, label: t('Not checked') }
            : last.reachable
              ? { dot: styles.dotConnected, label: t('Reachable') }
              : { dot: styles.dotFailed, label: t('Unreachable') };
        return (
          <div key={server.id} className={styles.row} data-private-mcp={server.name}>
            <span className={`${styles.colName} ${styles.serverName}`}>{server.name}</span>
            <span className={`${styles.colGrow} ${styles.serverWhere}`} title={server.address}>
              <span className={styles.address}>{server.address}</span>
            </span>
            <span className={`${styles.colMeta} ${styles.meta}`}>{authLabel(server.authType, server.secretSet)}</span>
            <span className={`${styles.colMeta} ${styles.status}`} title={last?.detail}>
              <span className={state.dot} aria-hidden="true" />
              {state.label}
            </span>
            <span className={styles.colActions}>
              <button
                type="button"
                className={styles.ghostButton}
                onClick={() => void check(server)}
                disabled={checking !== null}
                aria-busy={checking === server.id}
              >
                {checking === server.id ? t('Checking…') : t('Check')}
              </button>
              <button
                type="button"
                className={styles.rowAction}
                onClick={() => setEditing(server)}
                aria-label={`${t('Settings')}: ${server.name}`}
                title={`${t('Settings')}: ${server.name}`}
                data-private-mcp-edit=""
              >
                <img src={settingsIcon} alt="" width={14} height={14} />
              </button>
            </span>
          </div>
        );
      })}

      <PrivateMcpServerDialog
        server={editing}
        approved={approved}
        anyAllowed={anyAllowed}
        onClose={() => setEditing(null)}
        onSaved={async () => {
          setEditing(null);
          await load();
        }}
      />
    </section>
  );
}

/**
 * Adding one of your own MCP servers, or changing one: which server, its name,
 * and your credential - hidden, with its eye, and a stored one fetched (and
 * audited) only when the eye is pressed.
 */
function PrivateMcpServerDialog({
  server,
  approved,
  anyAllowed,
  onClose,
  onSaved,
}: {
  server: PersonalMcpServer | 'new' | null;
  approved: ApprovedMcpServer[];
  anyAllowed: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const existing = server !== null && server !== 'new' ? server : null;
  const [choice, setChoice] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [authType, setAuthType] = useState<McpAuthType>('BEARER_TOKEN');
  const [secret, setSecret] = useState('');
  const [shown, setShown] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    if (server !== null && !element.open) {
      setChoice(approved.length > 0 ? approved[0].id : anyAllowed ? 'address' : '');
      setName(existing?.name ?? '');
      setAddress('');
      setAuthType('BEARER_TOKEN');
      setSecret('');
      setShown(false);
      setEnabled(existing?.enabled ?? true);
      setError(null);
      setSubmitting(false);
      element.showModal();
    } else if (server === null && element.open) {
      element.close();
    }
  }, [server, existing, approved, anyAllowed]);

  const picked = approved.find((one) => one.id === choice) ?? null;
  const byAddress = existing === null && choice === 'address';
  const asks = existing?.authType ?? (byAddress ? authType : picked?.authType ?? 'NONE');
  const stored = existing?.secretSet === true;

  async function toggle() {
    // A stored credential is read back only when somebody asks to see it, and the server records that they did.
    if (!shown && existing !== null && stored && secret === '') {
      try {
        setSecret((await revealMyMcpServerSecret(existing.id)) ?? '');
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('That could not be done.'));
        return;
      }
    }
    setShown(!shown);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      if (existing !== null) {
        await updateMyMcpServer(existing.id, {
          name: name.trim() === '' ? undefined : name.trim(),
          secret: secret === '' ? undefined : secret,
          enabled,
        });
      } else {
        await addMyMcpServer(
          byAddress
            ? { name: name.trim(), address: address.trim(), authType, secret: secret || undefined }
            : { approvedId: choice, name: name.trim() || undefined, secret: secret || undefined },
        );
      }
      await onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
      setSubmitting(false);
    }
  }

  const missing = needed([
    [existing === null && choice === '', t('a server')],
    [byAddress && name.trim() === '', t('a name')],
    [byAddress && address.trim() === '', t('an address')],
  ]);

  return (
    <dialog ref={ref} className={dialog.dialog} onCancel={onClose} onClose={onClose} data-testid="private-mcp-dialog">
      <form className={dialog.body} onSubmit={handleSubmit}>
        <header className={dialog.header}>
          <h2 className={dialog.title}>{existing !== null ? existing.name : t('Add a private MCP server')}</h2>
        </header>
        <p className={dialog.dialogMessage}>
          {existing !== null
            ? existing.address
            : t('Used with your own token or key, only in your own chats and Slack direct messages.')}
        </p>

        <div className={dialog.fields}>
          {existing === null && (
            <div className={dialog.field}>
              <label className={dialog.label} htmlFor="private-mcp-server">{t('Server')}<Required /></label>
              <div className={dialog.inputWrapper}>
                <Select
                  id="private-mcp-server"
                  className={`${dialog.input} ${dialog.select}`}
                  value={choice}
                  onChange={setChoice}
                  chevron={false}
                >
                  {approved.map((one) => (
                    <option key={one.id} value={one.id}>
                      {one.description ? `${one.name} - ${one.description}` : one.name}
                    </option>
                  ))}
                  {anyAllowed && <option value="address">{t('Another server, by its address')}</option>}
                </Select>
                <img src={chevronDown12Icon} alt="" width={12} height={12} />
              </div>
            </div>
          )}

          <div className={dialog.field}>
            <label className={dialog.label} htmlFor="private-mcp-name">{t('Name')}{byAddress && <Required />}</label>
            <div className={dialog.inputWrapper}>
              <input
                id="private-mcp-name"
                className={dialog.input}
                value={name}
                placeholder={picked?.name ?? ''}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          </div>

          {byAddress && (
            <>
              <div className={dialog.field}>
                <label className={dialog.label} htmlFor="private-mcp-address">{t('Address')}<Required /></label>
                <div className={dialog.inputWrapper}>
                  <input
                    id="private-mcp-address"
                    className={`${dialog.input} ${dialog.inputMono}`}
                    placeholder="https://mcp.example.com/mcp"
                    value={address}
                    onChange={(event) => setAddress(event.target.value)}
                  />
                </div>
              </div>
              <div className={dialog.field}>
                <label className={dialog.label} htmlFor="private-mcp-auth">{t('Auth Type')}</label>
                <div className={dialog.inputWrapper}>
                  <Select
                    id="private-mcp-auth"
                    className={`${dialog.input} ${dialog.select}`}
                    value={authType}
                    onChange={(value) => setAuthType(value as McpAuthType)}
                    chevron={false}
                  >
                    {AUTH_TYPES.map((one) => (
                      <option key={one} value={one}>
                        {authTypeLabel(one)}
                      </option>
                    ))}
                  </Select>
                  <img src={chevronDown12Icon} alt="" width={12} height={12} />
                </div>
              </div>
            </>
          )}

          {asks !== 'NONE' && (
            <div className={dialog.field}>
              <label className={dialog.label} htmlFor="private-mcp-secret">{t('Your token or key')}</label>
              <div className={dialog.inputWrapper}>
                <input
                  id="private-mcp-secret"
                  className={dialog.input}
                  type={shown ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder={stored ? t('Stored - leave empty to keep it') : secretPlaceholder(asks)}
                  value={secret}
                  onChange={(event) => setSecret(event.target.value)}
                  data-testid="private-mcp-secret"
                />
                <RevealToggle shown={shown} onToggle={() => void toggle()} label={t('Your token or key')} />
              </div>
            </div>
          )}

          {existing !== null && (
            <label className={dialog.checkboxField}>
              <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
              {t('Agents may use it')}
            </label>
          )}
        </div>

        {error !== null && (
          <p className={dialog.error} role="alert">
            {error}
          </p>
        )}

        <div className={dialog.actions}>
          {existing !== null && (
            <button type="button" className={dialog.ghost} onClick={() => setRemoving(existing.name)} disabled={submitting}>
              {t('Remove')}
            </button>
          )}
          <button type="button" className={dialog.ghost} onClick={onClose} disabled={submitting}>
            {t('Cancel')}
          </button>
          <MissingFields missing={missing}>
            <button type="submit" className={dialog.filled} disabled={missing.length > 0 || submitting}>
              {submitting ? t('Saving…') : existing !== null ? t('Save') : t('Add Server')}
            </button>
          </MissingFields>
        </div>
      </form>

      <ConfirmDialog
        subject={removing}
        kind="removePersonalMcpServer"
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (existing === null) return;
          await removeMyMcpServer(existing.id);
          setRemoving(null);
          await onSaved();
        }}
      />
    </dialog>
  );
}
