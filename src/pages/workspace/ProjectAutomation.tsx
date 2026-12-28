import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import {
  createAutomation,
  deleteAutomation,
  fetchAutomationHistory,
  fetchAutomationVocabulary,
  fetchAutomations,
  readAutomationConditions,
  setAutomationEnabled,
  testAutomation,
  updateAutomation,
  writeAutomationConditions,
} from '../../api/automations';
import type {
  AutomationActionKind,
  AutomationBy,
  AutomationFiring,
  AutomationTestResult,
  AutomationTriggerKind,
  AutomationVocabulary,
  ConditionGroup,
  IssueAutomation,
} from '../../api/automations';
import { fetchPluginActions, fetchWorkspaceActions } from '../../api/actions';
import type { Action, PluginAction } from '../../api/actions';
import { fetchWorkspaceConnections } from '../../api/integrations';
import type { WorkspaceConnection } from '../../api/integrations';
import { fetchWorkspacePlugins } from '../../api/plugins';
import type { WorkspacePlugin } from '../../api/plugins';
import { fetchSharedConnections } from '../../api/sharing';
import { fetchLentVariables, fetchVariables } from '../../api/variables';
import type { Variable } from '../../api/variables';
import { fetchAssignees, fetchIssueLabels, fetchIssueStatuses, fetchIssueTypes } from '../../api/issues';
import type { IssueStatusDefinition } from '../../api/issues';
import { fetchIssueProjects } from '../../api/projects';
import type { IssueProject } from '../../api/projects';
import { fetchWorkspaceWorkflows } from '../../api/workflows';
import type { WorkspaceWorkflow } from '../../api/workflows';
import { FieldHint } from '../../components/FieldHint';
import type { FieldOption } from '../../components/FieldPicker';
import { HeaderRowsEditor } from '../../components/HeaderRowsEditor';
import { IssueQueryEditor } from '../../components/IssueQueryEditor';
import type { IssueQueryVocabulary } from '../../components/IssueQueryEditor';
import { Loader } from '../../components/Loader';
import { PlaceholderField } from '../../components/PlaceholderField';
import { Select } from '../../components/Select';
import { t, tf } from '../../i18n';
import { zoned } from '../../session/timeZone';
import { ConditionBuilder, completed, emptyGroup } from './ConditionBuilder';
import type { ConditionWords } from './ConditionBuilder';
import {
  actionDraft,
  actionInput,
  ago,
  blankAction,
  byLabel,
  firingEvent,
  METHODS,
  outcomeLabel,
  triggerKindLabel,
  triggerSummary,
} from './automationDraft';
import type { ActionDraft } from './automationDraft';
import styles from './ProjectAutomation.module.css';

export interface ProjectAutomationProps {
  workspaceId: string;
  project: IssueProject;
}

/** What the rule editors choose from: what this workspace holds. */
interface Context {
  workspaceId: string;
  project: IssueProject;
  statuses: IssueStatusDefinition[];
  workflows: WorkspaceWorkflow[];
  /** The workspace's actions a rule can run: those that perform something. One that waits or speaks needs a run. */
  actions: Action[];
  /** Enabled plugin actions that can be invoked directly in "Then…". */
  pluginActions: PluginAction[];
  /** Workspace plugin settings metadata (for per-step workspace-object overrides). */
  workspacePlugins: WorkspacePlugin[];
  /** HTTP connections for send_http. */
  connections: WorkspaceConnection[];
  /** All workspace connections (including plugin-declared types) for plugin_action overrides. */
  allConnections: WorkspaceConnection[];
  /** Workspace variables & secrets (own + lent) for plugin_action overrides. */
  variables: Variable[];
  vocabulary: AutomationVocabulary;
  words: ConditionWords;
  queryWords: IssueQueryVocabulary;
}

/** Before an action's id in the "Then…" list, whose other values are kinds of step. */
const RUN_ACTION = 'action:';
/** Before a plugin action's `pluginKey/name` in the "Then…" list. */
const PLUGIN_ACTION = 'plugin:';

/** What a step is called: the kind, or for one of the workspace's actions its own name. */
function stepTitle(action: ActionDraft, actions: Action[], pluginActions: PluginAction[]): string {
  if (action.kind === 'run_workflow') return t('Run workflow');
  if (action.kind === 'send_http') return t('Send HTTP request');
  if (action.kind === 'plugin_action') {
    const found = pluginActions.find((one) => one.pluginKey === action.pluginKey && one.name === action.pluginAction);
    if (found !== undefined) return tf('Plugin: {plugin} — {action}', { plugin: found.pluginName, action: found.label });
    return tf('Plugin: {plugin} — {action}', { plugin: action.pluginKey || '?', action: action.pluginAction || '?' });
  }
  return tf('Action: {name}', { name: actions.find((one) => one.id === action.action)?.name ?? `#${action.action}` });
}

function connectionMatchesParam(
  pluginKey: string,
  wantedType: string | null,
  connection: WorkspaceConnection,
): boolean {
  if (wantedType === null || wantedType === '') return true;
  if (connection.type === wantedType) return true;
  if (connection.pluginType === null || connection.pluginType === undefined) return false;
  return connection.pluginType === `${pluginKey}/${wantedType}` || connection.pluginType === wantedType;
}

interface PluginActionFieldsProps {
  at: number;
  action: ActionDraft;
  pluginActions: PluginAction[];
  workspacePlugins: WorkspacePlugin[];
  allConnections: WorkspaceConnection[];
  variables: Variable[];
  placeholders: FieldOption[];
  onChange: (next: ActionDraft) => void;
}

/** What a plugin_action step gives the plugin: its declared input parameters plus optional workspace-object overrides. */
function PluginActionFields({
  at,
  action,
  pluginActions,
  workspacePlugins,
  allConnections,
  variables,
  placeholders,
  onChange,
}: PluginActionFieldsProps) {
  const declared = pluginActions.find((one) => one.pluginKey === action.pluginKey && one.name === action.pluginAction);
  if (declared === undefined) {
    return <p className={styles.error} role="alert">{t('That plugin action is no longer available. Enable the plugin, remove this step, or choose another.')}</p>;
  }
  const wp = workspacePlugins.find((one) => one.plugin.key === action.pluginKey);
  const pluginParams = wp?.parameters ?? [];

  function setOverride(paramName: string, ref: { connectionId?: string; variableId?: string } | null) {
    const nextSettings = { ...action.pluginSettings };
    if (ref === null) {
      delete nextSettings[paramName];
    } else {
      nextSettings[paramName] = ref;
    }
    onChange({ ...action, pluginSettings: nextSettings });
  }

  return (
    <>
      {declared.parameters.length === 0 ? (
        <p className={styles.fieldLabel}>{t('It takes nothing.')}</p>
      ) : (
        declared.parameters.map((param) => (
          <div key={param.name} data-automation-param={param.name}>
            <label className={styles.fieldLabel} htmlFor={`plugin-param-${at}-${param.name}`}>
              {param.name} ({param.type.toLowerCase()}){param.required ? ' *' : ''}
            </label>
            <PlaceholderField
              id={`plugin-param-${at}-${param.name}`}
              value={action.given[param.name] ?? ''}
              options={placeholders}
              placeholder={param.description ?? '{{issue.title}}'}
              onChange={(next) => onChange({ ...action, given: { ...action.given, [param.name]: next } })}
            />
          </div>
        ))
      )}
      {pluginParams.length > 0 && (
        <div data-automation-plugin-settings={at}>
          <span className={styles.fieldLabel}>{t('Workspace objects (optional overrides)')}</span>
          {pluginParams.map((param) => {
            const isConn = param.type.toLowerCase() === 'connection';
            const current = action.pluginSettings[param.name];
            if (isConn) {
              const matching = allConnections.filter((conn) => connectionMatchesParam(action.pluginKey, param.connectionType, conn));
              return (
                <div key={param.name} data-automation-plugin-setting={param.name}>
                  <label className={styles.fieldLabel} htmlFor={`plugin-setting-${at}-${param.name}`}>
                    {param.name}{param.required ? ' *' : ''}
                  </label>
                  <Select
                    value={current?.connectionId ?? ''}
                    className={styles.wide}
                    aria-label={param.name}
                    data-testid={`automation-plugin-setting-${param.name}`}
                    onChange={(picked) => setOverride(param.name, picked === '' ? null : { connectionId: picked })}
                  >
                    <option value="">{t('Use workspace default')}</option>
                    {matching.map((conn) => (
                      <option key={conn.id} value={conn.id}>{conn.name}</option>
                    ))}
                  </Select>
                </div>
              );
            }
            return (
              <div key={param.name} data-automation-plugin-setting={param.name}>
                <label className={styles.fieldLabel} htmlFor={`plugin-setting-${at}-${param.name}`}>
                  {param.name}{param.secret ? ` (${t('secret')})` : ''}{param.required ? ' *' : ''}
                </label>
                <Select
                  value={current?.variableId ?? ''}
                  className={styles.wide}
                  aria-label={param.name}
                  data-testid={`automation-plugin-setting-${param.name}`}
                  onChange={(picked) => setOverride(param.name, picked === '' ? null : { variableId: picked })}
                >
                  <option value="">{t('Use workspace default')}</option>
                  {variables.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.catalogName ? `${v.catalogName} / ${v.name}` : v.name}{v.kind === 'SECRET' ? ` (${t('secret')})` : ''}
                    </option>
                  ))}
                </Select>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

interface RunActionFieldsProps {
  at: number;
  action: ActionDraft;
  actions: Action[];
  placeholders: FieldOption[];
  onChange: (next: ActionDraft) => void;
}

/** What a run_action step gives its action: a field for each parameter the action takes. */
function RunActionFields({ at, action, actions, placeholders, onChange }: RunActionFieldsProps) {
  const held = actions.find((one) => one.id === action.action);
  if (held === undefined) return <p className={styles.error} role="alert">{t('That action is not in this workspace any more. Take this step out, or choose another.')}</p>;
  if (held.inputParams.length === 0) return <p className={styles.fieldLabel}>{t('It takes nothing.')}</p>;
  return (
    <>
      {held.inputParams.map((param) => (
        <div key={param.name} data-automation-param={param.name}>
          <label className={styles.fieldLabel} htmlFor={`param-${at}-${param.name}`}>{param.display}</label>
          <PlaceholderField id={`param-${at}-${param.name}`} value={action.given[param.name] ?? ''} options={placeholders} placeholder="{{issue.title}}"
            onChange={(next) => onChange({ ...action, given: { ...action.given, [param.name]: next } })} />
        </div>
      ))}
    </>
  );
}

const NO_VOCABULARY: AutomationVocabulary = { triggers: [], fields: [], operators: [], placeholders: [] };

/**
 * A project's Automation tab: its rules - when this happens to an issue (and it
 * matches), do that - drawn as a list beside the rule being edited, with the
 * rule's own history under it.
 *
 * Everything here goes through the same service the `orknux_*` tools do, so a
 * rule made on this page and one made by an agent are the same kind of thing.
 */
async function fetchAllWorkspaceVariables(workspaceId: string): Promise<Variable[]> {
  const pageSize = 500;
  const first = await fetchVariables(workspaceId, { page: 0, size: pageSize });
  const pages: Variable[][] = [first.content];
  if (first.totalPages > 1) {
    const rest = await Promise.all(
      Array.from({ length: first.totalPages - 1 }, (_, i) =>
        fetchVariables(workspaceId, { page: i + 1, size: pageSize }).then((p) => p.content),
      ),
    );
    pages.push(...rest);
  }
  return pages.flat();
}

export function ProjectAutomation({ workspaceId, project }: ProjectAutomationProps) {
  const [params, setParams] = useSearchParams();
  const [rules, setRules] = useState<IssueAutomation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [context, setContext] = useState<Context | null>(null);
  /** The rule that was just saved: its editor is remounted on its own address, and should still say so. */
  const [justSaved, setJustSaved] = useState<string | null>(null);
  const chosen = params.get('rule');

  const openRule = useCallback((id: string | null, replace = false) => {
    setParams(id === null ? { tab: 'automation' } : { tab: 'automation', rule: id }, { replace });
  }, [setParams]);

  const reload = useCallback(async () => {
    try {
      setRules(await fetchAutomations(project.id));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not read the automation rules.'));
    }
  }, [project.id]);
  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    let current = true;
    void Promise.all([
      fetchIssueStatuses(workspaceId).catch(() => []),
      fetchIssueTypes(workspaceId).catch(() => []),
      fetchIssueLabels(workspaceId).catch(() => []),
      fetchAssignees(workspaceId).catch(() => []),
      fetchIssueProjects(workspaceId, false).catch(() => []),
      fetchWorkspaceWorkflows(workspaceId, 0, 500).then((page) => page.content).catch(() => []),
      fetchWorkspaceConnections(workspaceId).catch(() => []),
      fetchSharedConnections(workspaceId).catch(() => []),
      fetchAutomationVocabulary().catch(() => NO_VOCABULARY),
      fetchWorkspaceActions(workspaceId, 0, 500).then((page) => page.content).catch(() => []),
      fetchPluginActions(workspaceId).catch(() => []),
      fetchWorkspacePlugins(workspaceId).catch(() => []),
      fetchAllWorkspaceVariables(workspaceId).catch(() => []),
      fetchLentVariables(workspaceId).catch(() => []),
    ]).then(([statuses, types, labels, people, projects, workflows, connections, sharedConnections, vocabulary, actions, pluginActions, workspacePlugins, ownVariables, lentVariables]) => {
      if (!current) return;
      const names = [...new Set(people.map((one) => one.name))];
      const seenConns = new Set<string>();
      const allConnections = [...connections, ...sharedConnections].filter((c) => {
        if (seenConns.has(c.id)) return false;
        seenConns.add(c.id);
        return true;
      });
      const seenVars = new Set<string>();
      const allVariables = [...ownVariables, ...lentVariables].filter((v) => {
        if (seenVars.has(v.id)) return false;
        seenVars.add(v.id);
        return true;
      });
      setContext({
        workspaceId,
        project,
        statuses,
        workflows: workflows.filter((one) => !one.hidden),
        actions: actions.filter((one) => one.type === 'EXECUTE' && one.subtype !== 'SPEAK'),
        pluginActions,
        workspacePlugins,
        connections: connections.filter((one) => one.type === 'HTTP'),
        allConnections,
        variables: allVariables,
        vocabulary,
        words: {
          statuses: statuses.map((one) => one.label),
          types: types.map((one) => one.name),
          labels,
          people: names,
          projects: projects.map((one) => one.key),
        },
        queryWords: { statuses: statuses.map((one) => one.label), types: types.map((one) => one.name), labels, people: names },
      });
    });
    return () => { current = false; };
  }, [workspaceId, project]);

  const selected = chosen === 'new' ? null : rules?.find((one) => one.id === chosen) ?? null;
  const drawing = chosen === 'new' || selected !== null;

  async function toggle(rule: IssueAutomation) {
    try {
      const changed = await setAutomationEnabled(rule.id, !rule.enabled);
      setRules((was) => was?.map((one) => (one.id === changed.id ? changed : one)) ?? was);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The rule could not be changed.'));
    }
  }

  return (
    <div className={styles.tab} data-testid="project-automation">
      {error !== null && <p className={styles.error} role="alert" data-testid="automation-error">{error}</p>}
      {rules === null && error === null && <Loader />}
      {rules !== null && (
        <div className={styles.layout}>
          <aside className={styles.rules} data-testid="automation-rules">
            <div className={styles.rulesHead}>
              <span className={styles.heading}>{t('Rules')}</span>
              <span className={styles.count}>{rules.length}</span>
            </div>
            {rules.length === 0 && <p className={styles.empty}>{t('No automation rules for this project yet.')}</p>}
            <ul className={styles.ruleList}>
              {rules.map((rule) => {
                const last = rule.lastFiring;
                return (
                  <li key={rule.id} className={rule.id === selected?.id ? styles.ruleOn : styles.rule} data-automation-rule={rule.id}>
                    <button type="button" className={styles.ruleOpen} onClick={() => openRule(rule.id)} data-testid="automation-open">
                      <span className={styles.ruleWhen}>{context === null ? '' : triggerSummary(rule.trigger, context.statuses)}</span>
                      <span className={styles.ruleName}>{rule.name}</span>
                    </button>
                    <div className={styles.ruleFoot}>
                      <button type="button" className={rule.enabled ? styles.pillOn : styles.pill} aria-pressed={rule.enabled}
                        onClick={() => void toggle(rule)} data-testid="automation-toggle">
                        {rule.enabled ? t('enabled') : t('disabled')}
                      </button>
                      <span className={last !== null && last.outcome === 'failed' ? styles.lastBad : styles.last} data-testid="automation-last">
                        {last === null ? t('never fired') : `${t('last')}: ${ago(last.at)} · ${outcomeLabel(last.outcome)}${last.httpStatus !== null ? ` · HTTP ${last.httpStatus}` : ''}`}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
            <button type="button" className={styles.addRule} onClick={() => openRule('new')} data-testid="automation-add">+ {t('Add rule')}</button>
          </aside>

          <section className={styles.detail}>
            {!drawing && rules.length > 0 && <p className={styles.empty}>{t('Choose a rule, or add one.')}</p>}
            {drawing && context !== null && (
              <RuleEditor key={chosen ?? 'none'} rule={selected} context={context}
                startSaved={selected !== null && selected.id === justSaved}
                onSaved={(saved) => {
                  setJustSaved(saved.id);
                  setRules((was) => {
                    if (was === null) return [saved];
                    return was.some((one) => one.id === saved.id) ? was.map((one) => (one.id === saved.id ? saved : one)) : [...was, saved];
                  });
                  if (chosen === 'new') openRule(saved.id, true);
                }}
                onDeleted={() => { openRule(null, true); void reload(); }}
                onFired={() => void reload()} />
            )}
            {drawing && context === null && <Loader />}
          </section>
        </div>
      )}
    </div>
  );
}

const TRIGGERS: AutomationTriggerKind[] = ['issue_created', 'status_changed', 'comment_added'];
const BYS: AutomationBy[] = ['any', 'person', 'agent'];

interface RuleEditorProps {
  rule: IssueAutomation | null;
  context: Context;
  /** It was saved a moment ago, before this editor was drawn on the new rule's own address. */
  startSaved: boolean;
  onSaved: (rule: IssueAutomation) => void;
  onDeleted: () => void;
  onFired: () => void;
}

/** One rule: its name, trigger, conditions and actions, and - once saved - a dry run and its history. */
function RuleEditor({ rule, context, startSaved, onSaved, onDeleted, onFired }: RuleEditorProps) {
  const { workspaceId, project, statuses } = context;
  const [name, setName] = useState(rule?.name ?? '');
  const [enabled, setEnabled] = useState(rule?.enabled ?? true);
  const [kind, setKind] = useState<AutomationTriggerKind>(rule?.trigger.kind ?? 'comment_added');
  const [from, setFrom] = useState(rule?.trigger.from ?? '');
  const [to, setTo] = useState(rule?.trigger.to ?? '');
  const [by, setBy] = useState<AutomationBy>(rule?.trigger.by ?? 'any');
  const [actions, setActions] = useState<ActionDraft[]>(() => (rule === null ? [blankAction('send_http')] : rule.actions.map(actionDraft)));

  // The conditions: the stored query is the truth; the groups are how the builder reads it.
  const startQuery = rule?.conditions ?? '';
  const startGroups = rule === null ? emptyGroup() : rule.conditionGroups ?? (startQuery.trim() === '' ? emptyGroup() : null);
  const [mode, setMode] = useState<'builder' | 'text'>(startGroups === null ? 'text' : 'builder');
  const [query, setQuery] = useState(startQuery);
  const [groups, setGroups] = useState<ConditionGroup | null>(startGroups);
  const [note, setNote] = useState<string | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const writing = useRef<Promise<string> | null>(null);
  const stamp = useRef(0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(startSaved);

  const placeholders: FieldOption[] = useMemo(
    () => context.vocabulary.placeholders.map((field) => ({ groupKey: field.split('.')[0], groupName: field.split('.')[0], field, expression: field })),
    [context.vocabulary.placeholders],
  );

  // A query read as text says what it means to the builder, or why it cannot show it.
  useEffect(() => {
    if (mode !== 'text') return undefined;
    let current = true;
    const timer = window.setTimeout(() => {
      readAutomationConditions(project.id, query)
        .then((read) => { if (current) { setGroups(read.groups); setNote(read.note); } })
        .catch((cause: unknown) => { if (current) setNote(cause instanceof Error ? cause.message : null); });
    }, 300);
    return () => { current = false; window.clearTimeout(timer); };
  }, [mode, query, project.id]);

  /** The builder changed: the groups are held now, and the query they write is held when the parser has written it. */
  function builderChanged(next: ConditionGroup) {
    setGroups(next);
    setSaved(false);
    const mine = ++stamp.current;
    const pending = writeAutomationConditions(completed(next));
    writing.current = pending;
    pending
      .then((written) => { if (mine === stamp.current) { setQuery(written); setError(null); } })
      .catch((cause: unknown) => { if (mine === stamp.current) setError(cause instanceof Error ? cause.message : t('The conditions could not be written.')); });
  }

  async function showAsText() {
    if (writing.current !== null) await writing.current.catch(() => undefined);
    setEditorKey((was) => was + 1);
    setMode('text');
  }

  function showAsBuilder() {
    if (groups === null) return;
    setMode('builder');
  }

  async function currentQuery(): Promise<string> {
    if (mode === 'builder' && groups !== null) return writeAutomationConditions(completed(groups));
    return query;
  }

  async function save() {
    if (actions.length === 0) {
      setError(t('Choose what the rule does: add a step under Then.'));
      return;
    }
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const conditions = await currentQuery();
      const input = {
        name: name.trim(),
        enabled,
        trigger: {
          kind,
          from: kind === 'status_changed' && from !== '' ? from : null,
          to: kind === 'status_changed' && to !== '' ? to : null,
          by: kind === 'comment_added' ? by : null,
        },
        conditions,
        actions: actions.map(actionInput),
      };
      const made = rule === null ? await createAutomation(project.id, input) : await updateAutomation(rule.id, input);
      setSaved(true);
      onSaved(made);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The rule could not be saved.'));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (rule === null) return;
    if (!window.confirm(tf('Delete the rule {name}? Its history goes with it.', { name: rule.name }))) return;
    setBusy(true);
    try {
      await deleteAutomation(rule.id);
      onDeleted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The rule could not be deleted.'));
      setBusy(false);
    }
  }

  const setAction = (at: number, next: ActionDraft) => { setActions((was) => was.map((one, index) => (index === at ? next : one))); setSaved(false); };
  const moveAction = (at: number, by: number) => setActions((was) => {
    const to = at + by;
    if (to < 0 || to >= was.length) return was;
    const next = [...was];
    [next[at], next[to]] = [next[to], next[at]];
    return next;
  });

  return (
    <div className={styles.editor} data-testid="automation-editor" data-rule={rule?.id ?? 'new'}>
      <div className={styles.editorHead}>
        <input className={styles.nameInput} value={name} placeholder={t('Name this rule')} maxLength={120}
          aria-label={t('Name')} onChange={(event) => { setName(event.target.value); setSaved(false); }} data-testid="automation-name" />
        <label className={styles.enabled}>
          <input type="checkbox" checked={enabled} onChange={(event) => { setEnabled(event.target.checked); setSaved(false); }} data-testid="automation-enabled" />
          <span>{t('Enabled')}</span>
        </label>
      </div>

      <div className={styles.block}>
        <span className={styles.blockLabel}>{t('WHEN')}</span>
        <div className={styles.whenRow}>
          <Select value={kind} className={styles.trigger} aria-label={t('Trigger')} onChange={(picked) => { setKind(picked as AutomationTriggerKind); setSaved(false); }} data-testid="automation-trigger">
            {TRIGGERS.map((one) => <option key={one} value={one}>{triggerKindLabel(one)}</option>)}
          </Select>
          {kind === 'status_changed' && (
            <>
              <Select value={from} className={styles.status} prefix={<span className={styles.prefix}>{t('from')}</span>} aria-label={t('From status')}
                onChange={(picked) => { setFrom(picked); setSaved(false); }} data-testid="automation-from">
                <option value="">{t('Any')}</option>
                {statuses.map((one) => <option key={one.key} value={one.key}>{one.label}</option>)}
              </Select>
              <Select value={to} className={styles.status} prefix={<span className={styles.prefix}>{t('to')}</span>} aria-label={t('To status')}
                onChange={(picked) => { setTo(picked); setSaved(false); }} data-testid="automation-to">
                <option value="">{t('Any')}</option>
                {statuses.map((one) => <option key={one.key} value={one.key}>{one.label}</option>)}
              </Select>
            </>
          )}
          {kind === 'comment_added' && (
            <Select value={by} className={styles.status} aria-label={t('Whose comment')} onChange={(picked) => { setBy(picked as AutomationBy); setSaved(false); }} data-testid="automation-by">
              {BYS.map((one) => <option key={one} value={one}>{byLabel(one)}</option>)}
            </Select>
          )}
        </div>
      </div>

      <div className={styles.block}>
        <div className={styles.blockHead}>
          <span className={styles.blockLabel}>{t('IF')} <span className={styles.optional}>({t('optional')})</span></span>
          <FieldHint label={t('Conditions')}>
            {t('Conditions are one query in the language the boards use, for example: type in (feature, bug) AND labels = release AND (assignee = currentUser() OR priority = p1). The builder and the text are the same thing seen two ways: change one and the other follows. A query the builder has no rows for, such as one with NOT, opens as text. Besides the board\'s fields there is actor - who did it: a name, or person, agent or system.')}
          </FieldHint>
          <span className={styles.spacer} />
          {mode === 'builder' ? (
            <button type="button" className={styles.link} onClick={() => void showAsText()} data-testid="automation-as-text">{t('Write as a query instead')}</button>
          ) : (
            <button type="button" className={styles.link} onClick={showAsBuilder} disabled={groups === null} data-testid="automation-as-builder"
              title={groups === null ? note ?? undefined : undefined}>{t('Use the builder instead')}</button>
          )}
        </div>
        {mode === 'builder' && groups !== null && (
          <ConditionBuilder group={groups} onChange={builderChanged} fields={context.vocabulary.fields} words={context.words} />
        )}
        {mode === 'text' && (
          <>
            <IssueQueryEditor key={editorKey} initial={query} vocabulary={context.queryWords} ariaLabel={t('Conditions')}
              onChange={(value) => { setQuery(value); setSaved(false); }} />
            {note !== null && <p className={styles.note} role="status" data-testid="automation-conditions-note">{note}</p>}
          </>
        )}
      </div>

      <div className={styles.block}>
        <span className={styles.blockLabel}>{t('THEN')}</span>
        {actions.map((action, at) => (
          // Actions have no identity of their own until they are saved.
          // eslint-disable-next-line react/no-array-index-key
          <div key={at} className={styles.action} data-automation-action={at} data-kind={action.kind}>
            <div className={styles.actionHead}>
              <span className={styles.actionTitle}>{at + 1}&nbsp;&nbsp;{stepTitle(action, context.actions, context.pluginActions)}</span>
              <FieldHint label={stepTitle(action, context.actions, context.pluginActions)}>
                {action.kind === 'run_action'
                  ? t('One of the workspace\'s actions, run by itself as a workflow would run it. What it takes may hold {{issue.title}}-style placeholders; what is left empty is what the action itself says.')
                  : action.kind === 'plugin_action'
                  ? t('Runs a plugin action directly when the rule fires. Parameters may hold {{issue.title}}-style placeholders. Workspace objects (connections, variables and secrets) can override the plugin\'s defaults without typing credentials into the rule.')
                  : action.kind === 'run_workflow'
                  ? t('The workflow runs with an input object: { issue: { number, title, status, type, labels, assignee, url, ... }, event: { kind, from, to, comment, by } }. Extra input is a JSON object whose text values may hold {{issue.title}}-style placeholders.')
                  : t('The call goes out like any other: through a workspace connection, so its address and credential come from the connection and are never typed into a rule, or to a full address with no credential. Headers and the body may hold {{issue.title}}-style placeholders; a placeholder in the body is escaped as JSON text.')}
              </FieldHint>
              <span className={styles.spacer} />
              <button type="button" className={styles.small} onClick={() => moveAction(at, -1)} disabled={at === 0} aria-label={t('Move up')} title={t('Move up')}>↑</button>
              <button type="button" className={styles.small} onClick={() => moveAction(at, 1)} disabled={at === actions.length - 1} aria-label={t('Move down')} title={t('Move down')}>↓</button>
              <button type="button" className={styles.small} onClick={() => { setActions((was) => was.filter((_, index) => index !== at)); setSaved(false); }}
                aria-label={t('Remove action')} title={t('Remove action')} data-testid="automation-action-remove">×</button>
            </div>
            {action.kind === 'run_action' ? (
              <RunActionFields at={at} action={action} actions={context.actions} placeholders={placeholders} onChange={(next) => setAction(at, next)} />
            ) : action.kind === 'plugin_action' ? (
              <PluginActionFields
                at={at}
                action={action}
                pluginActions={context.pluginActions}
                workspacePlugins={context.workspacePlugins}
                allConnections={context.allConnections}
                variables={context.variables}
                placeholders={placeholders}
                onChange={(next) => setAction(at, next)}
              />
            ) : action.kind === 'run_workflow' ? (
              <>
                <Select value={action.workflow} className={styles.wide} aria-label={t('Workflow')} onChange={(picked) => setAction(at, { ...action, workflow: picked })} data-testid="automation-workflow">
                  <option value="">{t('Choose a workflow…')}</option>
                  {context.workflows.map((one) => <option key={one.workflowId} value={one.workflowId}>{one.name}</option>)}
                </Select>
                <label className={styles.fieldLabel} htmlFor={`mapping-${at}`}>{t('Extra input (JSON)')}</label>
                <textarea id={`mapping-${at}`} className={styles.code} rows={3} value={action.inputMapping} spellCheck={false}
                  placeholder={'{ "summary": "{{issue.title}}" }'} onChange={(event) => setAction(at, { ...action, inputMapping: event.target.value })} data-testid="automation-mapping" />
              </>
            ) : (
              <>
                <div className={styles.httpRow}>
                  <Select value={action.method} className={styles.method} aria-label={t('Method')} onChange={(picked) => setAction(at, { ...action, method: picked })} data-testid="automation-method">
                    {METHODS.map((one) => <option key={one} value={one}>{one}</option>)}
                  </Select>
                  <Select value={action.connection} className={styles.connection} aria-label={t('Connection')} onChange={(picked) => setAction(at, { ...action, connection: picked })} data-testid="automation-connection">
                    <option value="">{t('No connection (full address)')}</option>
                    {context.connections.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
                  </Select>
                  {action.connection === '' ? (
                    <input className={styles.input} value={action.url} placeholder="https://example.com/hooks/release" aria-label={t('Address')}
                      onChange={(event) => setAction(at, { ...action, url: event.target.value })} data-testid="automation-url" />
                  ) : (
                    <input className={styles.input} value={action.path} placeholder="/hooks/release" aria-label={t('Path')}
                      onChange={(event) => setAction(at, { ...action, path: event.target.value })} data-testid="automation-path" />
                  )}
                </div>
                <HeaderRowsEditor headers={action.headers} heading={t('Headers')} compact
                  onChange={(next) => setAction(at, { ...action, headers: next })} />
                <label className={styles.fieldLabel} htmlFor={`body-${at}`}>{t('Body')}</label>
                <PlaceholderField id={`body-${at}`} value={action.body} options={placeholders} placeholder={'{"text": "{{issue.title}} is done - {{issue.url}}"}'}
                  onChange={(next) => setAction(at, { ...action, body: next })} />
              </>
            )}
          </div>
        ))}
        {/*
          One "Then…" list of what can be done, chosen from, rather than a link per kind (alice, rc.19). Any step can
          be taken out, the last one too; a rule with none is refused on Save in words.
        */}
        <div className={styles.adders}>
          <Select
            value=""
            className={styles.thenPicker}
            aria-label={t('Then…')}
            data-testid="automation-then"
            onChange={(picked) => {
              if (picked === '') return;
              if (picked.startsWith(RUN_ACTION)) {
                const named = picked.slice(RUN_ACTION.length);
                setActions((was) => [...was, { ...blankAction('run_action'), action: named }]);
              } else if (picked.startsWith(PLUGIN_ACTION)) {
                const rest = picked.slice(PLUGIN_ACTION.length);
                const slash = rest.indexOf('/');
                const pluginKey = slash === -1 ? rest : rest.slice(0, slash);
                const pluginAction = slash === -1 ? '' : rest.slice(slash + 1);
                setActions((was) => [...was, { ...blankAction('plugin_action'), pluginKey, pluginAction }]);
              } else {
                setActions((was) => [...was, blankAction(picked as AutomationActionKind)]);
              }
              setSaved(false);
            }}
          >
            <option value="">{actions.length === 0 ? t('Then…') : t('And then…')}</option>
            <option value="run_workflow">{t('Run workflow')}</option>
            <option value="send_http">{t('Send HTTP request')}</option>
            {/* The workspace's own actions, each by its name (alice #977). */}
            {context.actions.map((one) => <option key={one.id} value={`${RUN_ACTION}${one.id}`}>{tf('Action: {name}', { name: one.name })}</option>)}
            {/* Enabled plugin actions (#93). */}
            {context.pluginActions.map((one) => (
              <option key={`${one.pluginKey}/${one.name}`} value={`${PLUGIN_ACTION}${one.pluginKey}/${one.name}`}>
                {tf('Plugin: {plugin} — {action}', { plugin: one.pluginName, action: one.label })}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {error !== null && <p className={styles.error} role="alert" data-testid="automation-save-error">{error}</p>}
      {saved && error === null && <p className={styles.saved} role="status" data-testid="automation-saved">{t('Saved.')}</p>}

      <div className={styles.buttons}>
        {rule !== null && <RuleTest rule={rule} />}
        <span className={styles.spacer} />
        {rule !== null && <button type="button" className={styles.danger} onClick={() => void remove()} disabled={busy} data-testid="automation-delete">{t('Delete rule')}</button>}
        <button type="button" className={styles.primary} onClick={() => void save()} disabled={busy || name.trim() === ''} data-testid="automation-save">{t('Save')}</button>
      </div>

      {rule !== null && <RuleHistory rule={rule} workspaceId={workspaceId} statuses={statuses} onLoaded={onFired} />}
    </div>
  );
}

/** A dry run of a saved rule against an issue number: which conditions held and what each action would send. Nothing is sent. */
function RuleTest({ rule }: { rule: IssueAutomation }) {
  const [number, setNumber] = useState('');
  const [result, setResult] = useState<AutomationTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await testAutomation(rule.id, Number(number)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The test could not be run.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.test}>
      <div className={styles.testRow}>
        <input className={styles.testNumber} inputMode="numeric" value={number} placeholder="#" aria-label={t('Issue number')}
          onChange={(event) => setNumber(event.target.value.replace(/\D/g, ''))} data-testid="automation-test-number" />
        <button type="button" className={styles.secondary} disabled={busy || number === ''} onClick={() => void run()} data-testid="automation-test">
          {number === '' ? t('Test on an issue') : tf('Test on #{number}', { number })}
        </button>
        <FieldHint label={t('Test')}>
          {t('A dry run against the issue as it is now: which conditions hold and what each action would send. Nothing is sent and nothing is started. The rule is read as saved.')}
        </FieldHint>
      </div>
      {error !== null && <p className={styles.error} role="alert">{error}</p>}
      {result !== null && (
        <div className={styles.testResult} data-testid="automation-test-result">
          <p className={styles.testLine}>
            {result.skippedBecause !== null
              ? result.skippedBecause
              : result.conditionsHeld === false
                ? t('The conditions do not hold for this issue, so nothing would be done.')
                : t('The conditions hold. These would be done:')}
          </p>
          {result.actions.map((action, at) => (
            // eslint-disable-next-line react/no-array-index-key
            <div key={at} className={styles.planned}>
              <strong>{action.summary}</strong>
              {action.problem !== null && <span className={styles.lastBad}> — {action.problem}</span>}
              {action.input !== null && <pre className={styles.pre}>{action.input}</pre>}
              {action.headers !== null && <pre className={styles.pre}>{action.headers}</pre>}
              {action.connectionHeaders.length > 0 && <p className={styles.testLine}>{tf('The connection adds: {names}', { names: action.connectionHeaders.join(', ') })}</p>}
              {action.body !== null && <pre className={styles.pre}>{action.body}</pre>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** A rule's firings, newest first: for which issue, on what, and what came of it - a failure shows in red. */
function RuleHistory({ rule, workspaceId, statuses, onLoaded }: { rule: IssueAutomation; workspaceId: string; statuses: IssueStatusDefinition[]; onLoaded: () => void }) {
  const [firings, setFirings] = useState<AutomationFiring[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef(onLoaded);
  loaded.current = onLoaded;

  const load = useCallback(async () => {
    try {
      setFirings(await fetchAutomationHistory(rule.id, 50));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not read the history.'));
    }
  }, [rule.id]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className={styles.history} data-testid="automation-history">
      <div className={styles.historyHead}>
        <span className={styles.blockLabel}>{t('HISTORY')} · {rule.name}</span>
        <span className={styles.spacer} />
        <button type="button" className={styles.link} onClick={() => { void load(); loaded.current(); }} data-testid="automation-history-refresh">{t('Refresh')}</button>
      </div>
      {error !== null && <p className={styles.error} role="alert">{error}</p>}
      {firings !== null && firings.length === 0 && <p className={styles.empty}>{t('This rule has not fired yet.')}</p>}
      {firings !== null && firings.length > 0 && (
        <ul className={styles.firings}>
          {firings.map((firing) => (
            <li key={firing.id} className={styles.firing} data-firing={firing.id} data-outcome={firing.outcome}>
              <span className={styles.firingAt} title={new Date(firing.at).toLocaleString(undefined, zoned())}>{ago(firing.at)}</span>
              {firing.issueNumber === null ? <span className={styles.firingIssue}>–</span> : (
                <Link className={styles.firingIssue} to={`/workspace/${workspaceId}/issues/${firing.issueNumber}`}>#{firing.issueNumber}</Link>
              )}
              <span className={styles.firingEvent}>{firingEvent(firing, statuses)}</span>
              <span className={firing.outcome === 'failed' ? styles.lastBad : styles.last}>
                {outcomeLabel(firing.outcome)}
                {firing.executionId !== null && (
                  <> · <Link className={styles.firingIssue} to={`/workspace/${workspaceId}/executions/${firing.executionId}`}>{tf('run #{id}', { id: firing.executionId })}</Link></>
                )}
                {firing.httpStatus !== null && <> · HTTP {firing.httpStatus}</>}
                {firing.detail !== null && firing.detail !== '' && <> · {firing.detail}</>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
