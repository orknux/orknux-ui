import type {
  AutomationAction,
  AutomationActionInput,
  AutomationActionKind,
  AutomationBy,
  AutomationFiring,
  AutomationTrigger,
  AutomationTriggerKind,
} from '../../api/automations';
import { statusLabel } from '../../api/issues';
import type { IssueStatusDefinition } from '../../api/issues';
import { t, tf } from '../../i18n';
import type { HeaderRow } from '../../components/HeaderRowsEditor';

/** One plugin parameter override pointing at a workspace object (never a raw credential). */
export interface PluginSettingRef {
  connectionId?: string;
  variableId?: string;
}

/** One action as the form holds it: every field as typed, whichever kind it is. */
export interface ActionDraft {
  kind: AutomationActionKind;
  /** run_workflow: the workflow's id. */
  workflow: string;
  /** run_action: one of the workspace's actions, by id, and what each of its parameters is given. */
  action: string;
  /** plugin_action: the plugin key, declared action name, and optional workspace-object setting overrides. */
  pluginKey: string;
  pluginAction: string;
  pluginSettings: Record<string, PluginSettingRef>;
  given: Record<string, string>;
  /** run_workflow: extra input as JSON text. */
  inputMapping: string;
  /** send_http: a workspace connection's id; empty is a call by full address. */
  connection: string;
  method: string;
  path: string;
  url: string;
  headers: HeaderRow[];
  body: string;
}

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export function blankAction(kind: AutomationActionKind = 'send_http'): ActionDraft {
  return {
    kind,
    workflow: '',
    action: '',
    pluginKey: '',
    pluginAction: '',
    pluginSettings: {},
    given: {},
    inputMapping: '',
    connection: '',
    method: 'POST',
    path: '',
    url: '',
    headers: [],
    body: '',
  };
}

function pretty(json: string | null): string {
  if (json === null || json.trim() === '') return '';
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}

function headerRows(json: string | null): HeaderRow[] {
  if (json === null || json.trim() === '') return [];
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    return Object.entries(parsed).map(([name, value]) => ({ name, value: String(value), variableId: null }));
  } catch {
    return [];
  }
}

/** What a run_action or plugin_action step gives the action, read back from the JSON it is kept as. */
function givenOf(json: string | null): Record<string, string> {
  return Object.fromEntries(headerRows(json).map((row) => [row.name, row.value]));
}

function pluginSettingsOf(json: string | null): Record<string, PluginSettingRef> {
  if (json === null || json.trim() === '') return {};
  try {
    const parsed = JSON.parse(json) as Record<string, { connectionId?: unknown; variableId?: unknown }>;
    const out: Record<string, PluginSettingRef> = {};
    for (const [name, ref] of Object.entries(parsed)) {
      if (ref !== null && typeof ref === 'object') {
        const entry: PluginSettingRef = {};
        if (ref.connectionId !== undefined && ref.connectionId !== null && String(ref.connectionId) !== '') {
          entry.connectionId = String(ref.connectionId);
        }
        if (ref.variableId !== undefined && ref.variableId !== null && String(ref.variableId) !== '') {
          entry.variableId = String(ref.variableId);
        }
        if (entry.connectionId !== undefined || entry.variableId !== undefined) out[name] = entry;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function actionDraft(action: AutomationAction): ActionDraft {
  const isParamAction = action.kind === 'run_action' || action.kind === 'plugin_action';
  return {
    kind: action.kind,
    workflow: action.workflowId ?? '',
    action: action.actionId ?? '',
    pluginKey: action.pluginKey ?? '',
    pluginAction: action.pluginAction ?? '',
    pluginSettings: action.kind === 'plugin_action' ? pluginSettingsOf(action.pluginSettings) : {},
    given: isParamAction ? givenOf(action.inputMapping) : {},
    inputMapping: isParamAction ? '' : pretty(action.inputMapping),
    connection: action.connectionId ?? '',
    method: action.method ?? 'POST',
    path: action.path ?? '',
    url: action.url ?? '',
    headers: headerRows(action.headers),
    body: action.body ?? '',
  };
}

/** What is sent for one action; the server checks it and says in its own words what is wrong. */
export function actionInput(draft: ActionDraft): AutomationActionInput {
  if (draft.kind === 'run_workflow') {
    return { kind: 'run_workflow', workflow: draft.workflow, inputMapping: draft.inputMapping.trim() === '' ? null : draft.inputMapping };
  }
  if (draft.kind === 'run_action') {
    const given = Object.entries(draft.given).filter(([, value]) => value.trim() !== '');
    return { kind: 'run_action', action: draft.action, inputMapping: given.length === 0 ? null : JSON.stringify(Object.fromEntries(given)) };
  }
  if (draft.kind === 'plugin_action') {
    const given = Object.entries(draft.given).filter(([, value]) => value.trim() !== '');
    const overrides = Object.entries(draft.pluginSettings).filter(
      ([, ref]) => (ref.connectionId !== undefined && ref.connectionId !== '') || (ref.variableId !== undefined && ref.variableId !== ''),
    );
    return {
      kind: 'plugin_action',
      pluginKey: draft.pluginKey,
      pluginAction: draft.pluginAction,
      inputMapping: given.length === 0 ? null : JSON.stringify(Object.fromEntries(given)),
      pluginSettings: overrides.length === 0 ? null : JSON.stringify(Object.fromEntries(overrides)),
    };
  }
  const named = draft.headers.filter((row) => row.name.trim() !== '');
  return {
    kind: 'send_http',
    method: draft.method,
    connection: draft.connection === '' ? null : draft.connection,
    path: draft.connection === '' ? null : draft.path.trim() === '' ? null : draft.path.trim(),
    url: draft.connection === '' ? (draft.url.trim() === '' ? null : draft.url.trim()) : null,
    headers: named.length === 0 ? null : JSON.stringify(Object.fromEntries(named.map((row) => [row.name.trim(), row.value]))),
    body: draft.body.trim() === '' ? null : draft.body,
  };
}

export function triggerKindLabel(kind: AutomationTriggerKind): string {
  switch (kind) {
    case 'issue_created': return t('An issue is created');
    case 'status_changed': return t('An issue\'s status changes');
    case 'comment_added': return t('A comment is added');
  }
}

export function byLabel(by: AutomationBy): string {
  switch (by) {
    case 'person': return t('by a person');
    case 'agent': return t('by an agent');
    default: return t('by anyone');
  }
}

/** The rule's trigger in the words the list says: "when status changes to Done". */
export function triggerSummary(trigger: AutomationTrigger, statuses: IssueStatusDefinition[]): string {
  switch (trigger.kind) {
    case 'issue_created':
      return t('when an issue is created');
    case 'status_changed': {
      const from = trigger.from === null ? null : statusLabel(trigger.from, statuses);
      const to = trigger.to === null ? null : statusLabel(trigger.to, statuses);
      if (from === null && to === null) return t('when the status changes');
      if (from === null) return tf('when the status changes to {to}', { to });
      if (to === null) return tf('when the status changes from {from}', { from });
      return tf('when the status changes from {from} to {to}', { from, to });
    }
    case 'comment_added':
      return trigger.by === 'person' ? t('when a person comments') : trigger.by === 'agent' ? t('when an agent comments') : t('when someone comments');
  }
}

/** What happened, as the history says it: "In review → Done by alice". */
export function firingEvent(firing: AutomationFiring, statuses: IssueStatusDefinition[]): string {
  const by = firing.by ?? t('the system');
  switch (firing.event) {
    case 'issue_created':
      return tf('Created by {by}', { by });
    case 'status_changed': {
      const from = firing.from === null ? '?' : statusLabel(firing.from, statuses);
      const to = firing.to === null ? '?' : statusLabel(firing.to, statuses);
      return tf('{from} → {to} by {by}', { from, to, by });
    }
    case 'comment_added':
      return tf('Comment by {by}', { by });
  }
}

/** How long ago, in the words the lists use. */
export function ago(at: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - new Date(at).getTime()) / 1000));
  if (seconds < 60) return t('just now');
  if (seconds < 3600) return tf('{count} min ago', { count: Math.floor(seconds / 60) });
  if (seconds < 86_400) return tf('{count} h ago', { count: Math.floor(seconds / 3600) });
  return tf('{count} d ago', { count: Math.floor(seconds / 86_400) });
}

export function outcomeLabel(outcome: string): string {
  switch (outcome) {
    case 'ok': return t('ok');
    case 'failed': return t('failed');
    default: return t('skipped');
  }
}
