import { useCallback, useEffect, useState } from 'react';
import { deleteApprovedMcpServer, fetchApprovedMcpServers, saveApprovedMcpServer } from '../../api/personalMcp';
import type { ApprovedMcpServer, McpAuthType } from '../../api/personalMcp';
import { Select } from '../../components/Select';
import { t } from '../../i18n';
import own from '../preferences/MyMcpServers.module.css';

const AUTH: McpAuthType[] = ['NONE', 'BEARER_TOKEN', 'API_KEY', 'BASIC'];
const EMPTY = { name: '', address: '', description: '', authType: 'BEARER_TOKEN' as McpAuthType };

/**
 * The MCP servers people may add with their own credential (Orknux Personal):
 * each with the address and the auth kind it is reached by, which a person
 * cannot change. Taking one off the list takes every person's copy with it.
 */
export function ApprovedMcpServers() {
  const [servers, setServers] = useState<ApprovedMcpServer[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => setServers(await fetchApprovedMcpServers()), []);
  useEffect(() => {
    load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not load the approved MCP servers.')));
  }, [load]);

  async function guard(work: () => Promise<unknown>) {
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    }
  }

  async function save() {
    await guard(async () => {
      await saveApprovedMcpServer(editing, { ...form, description: form.description.trim() || null });
      setForm(EMPTY);
      setEditing(null);
      await load();
    });
  }

  return (
    <div className={own.list} data-testid="approved-mcp-servers">
      {error !== null && (
        <p className={own.error} role="alert">
          {error}
        </p>
      )}
      {servers?.length === 0 && <p className={own.note}>{t('No MCP servers are approved yet.')}</p>}
      {servers?.map((server) => (
        <div className={own.server} key={server.id} data-approved-mcp={server.name}>
          <div className={own.head}>
            <span className={own.name}>{server.name}</span>
            <span className={own.note}>{server.address}</span>
            <span className={own.note}>{server.authType}</span>
          </div>
          {server.description && <p className={own.note}>{server.description}</p>}
          <div className={own.row}>
            <button
              type="button"
              className={own.small}
              onClick={() => {
                setEditing(server.id);
                setForm({ name: server.name, address: server.address, description: server.description ?? '', authType: server.authType });
              }}
            >
              {t('Edit')}
            </button>
            <button
              type="button"
              className={own.small}
              onClick={() => {
                if (window.confirm(t('Take {name} off the list? Everybody who added it loses it.').replace('{name}', server.name))) {
                  void guard(async () => {
                    await deleteApprovedMcpServer(server.id);
                    await load();
                  });
                }
              }}
            >
              {t('Remove')}
            </button>
          </div>
        </div>
      ))}
      <div className={own.add}>
        <input className={own.input} placeholder={t('Name')} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} aria-label={t('Name')} />
        <input className={own.input} placeholder="https://mcp.example.com/mcp" value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} aria-label={t('Address')} />
        <input className={own.input} placeholder={t('What it is for, in a sentence')} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} aria-label={t('Description')} />
        <Select className={own.input} value={form.authType} onChange={(picked) => setForm({ ...form, authType: picked as McpAuthType })} aria-label={t('Authentication')}>
          {AUTH.map((one) => (
            <option key={one} value={one}>
              {one}
            </option>
          ))}
        </Select>
        <div className={own.row}>
          <button type="button" className={own.small} onClick={() => void save()} disabled={form.name.trim() === '' || form.address.trim() === ''} data-testid="approved-mcp-save">
            {editing === null ? t('Approve') : t('Save')}
          </button>
          {editing !== null && (
            <button type="button" className={own.small} onClick={() => { setEditing(null); setForm(EMPTY); }}>
              {t('Cancel')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
