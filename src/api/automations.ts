import { graphql } from './client';

/** What a rule waits for; the server's registry, so a later trigger is one more word here. */
export type AutomationTriggerKind = 'issue_created' | 'status_changed' | 'comment_added';

/** Whose comment a comment rule wants. */
export type AutomationBy = 'any' | 'person' | 'agent';

export type AutomationActionKind = 'run_workflow' | 'run_action' | 'plugin_action' | 'send_http';

export interface AutomationTrigger {
  kind: AutomationTriggerKind;
  /** status_changed: the status key it moved from; null is any. */
  from: string | null;
  to: string | null;
  by: AutomationBy;
}

export interface AutomationAction {
  kind: AutomationActionKind;
  workflowId: string | null;
  workflowName: string | null;
  /** run_action: one of the workspace's own actions. */
  actionId: string | null;
  actionName: string | null;
  /** plugin_action: the plugin key and declared action name it runs, plus optional workspace-object overrides. */
  pluginKey: string | null;
  pluginName: string | null;
  pluginAction: string | null;
  pluginActionLabel: string | null;
  pluginSettings: string | null;
  /** run_workflow: a JSON object of extra input; run_action/plugin_action: what the action's parameters are given. String values are templates. */
  inputMapping: string | null;
  connectionId: string | null;
  connectionName: string | null;
  method: string | null;
  url: string | null;
  path: string | null;
  /** A JSON object of header name to template. Never a credential. */
  headers: string | null;
  body: string | null;
}

export type FiringOutcome = 'ok' | 'failed' | 'skipped';

export interface AutomationFiring {
  id: string;
  automationId: string;
  issueNumber: number | null;
  event: AutomationTriggerKind;
  from: string | null;
  to: string | null;
  by: string | null;
  outcome: FiringOutcome;
  detail: string | null;
  executionId: string | null;
  httpStatus: number | null;
  at: string;
}

export type ConditionMode = 'all' | 'any';

/** One row of the condition builder: field, operator, value(s). */
export interface ConditionRow {
  field: string;
  op: string;
  values: string[];
}

/** A group matched on All (AND) or Any (OR) of its rows and groups; groups nest. */
export interface ConditionGroup {
  mode: ConditionMode;
  rows: ConditionRow[];
  groups: ConditionGroup[];
}

export interface IssueAutomation {
  id: string;
  projectId: string;
  name: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  /** The conditions as a query in the board's language: the one thing stored. */
  conditions: string;
  /** The same as the builder's groups; null where the query is too complex to show as rows. */
  conditionGroups: ConditionGroup | null;
  actions: AutomationAction[];
  lastFiring: AutomationFiring | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationPlanned {
  kind: AutomationActionKind;
  summary: string;
  workflowName: string | null;
  actionName: string | null;
  pluginKey: string | null;
  pluginAction: string | null;
  pluginActionLabel: string | null;
  input: string | null;
  method: string | null;
  url: string | null;
  headers: string | null;
  connectionHeaders: string[];
  body: string | null;
  problem: string | null;
}

/** A dry run: which conditions held and what each action would send. Nothing is sent. */
export interface AutomationTestResult {
  triggerMatched: boolean;
  conditionsHeld: boolean | null;
  skippedBecause: string | null;
  actions: AutomationPlanned[];
}

export interface AutomationVocabulary {
  triggers: string[];
  fields: string[];
  operators: string[];
  /** The fields a {{placeholder}} in an action may name. */
  placeholders: string[];
}

export interface AutomationConditionsRead {
  groups: ConditionGroup | null;
  /** Why there are no groups: the page opens the query as text with this note. */
  note: string | null;
}

/** What is sent to make or change a rule. What is absent is left alone; actions, where given, replace the list. */
export interface AutomationActionInput {
  kind: AutomationActionKind;
  workflow?: string | null;
  action?: string | null;
  pluginKey?: string | null;
  pluginAction?: string | null;
  pluginSettings?: string | null;
  inputMapping?: string | null;
  connection?: string | null;
  method?: string | null;
  path?: string | null;
  url?: string | null;
  headers?: string | null;
  body?: string | null;
}

export interface AutomationInput {
  name?: string;
  enabled?: boolean;
  trigger?: { kind: AutomationTriggerKind; from?: string | null; to?: string | null; by?: AutomationBy | null };
  conditions?: string;
  actions?: AutomationActionInput[];
}

/** How deep a group may sit in another: what the page draws and what a read asks for. */
export const CONDITION_DEPTH = 6;

/** `mode rows { ... } groups { ... }`, nested [levels] deep: GraphQL has no recursion, so the fragment is unrolled. */
function groupFields(levels: number): string {
  const rows = 'rows { field op values }';
  return levels <= 0 ? `mode ${rows}` : `mode ${rows} groups { ${groupFields(levels - 1)} }`;
}

const GROUP = groupFields(CONDITION_DEPTH + 1);
const FIRING = 'id automationId issueNumber event from to by outcome detail executionId httpStatus at';
const RULE =
  `id projectId name enabled trigger { kind from to by } conditions conditionGroups { ${GROUP} } ` +
  'actions { kind workflowId workflowName actionId actionName pluginKey pluginName pluginAction pluginActionLabel pluginSettings inputMapping connectionId connectionName method url path headers body } ' +
  `lastFiring { ${FIRING} } createdBy createdAt updatedAt`;

export async function fetchAutomations(projectId: string): Promise<IssueAutomation[]> {
  return (await graphql<{ issueAutomations: IssueAutomation[] }>(
    `query ($p: ID!) { issueAutomations(projectId: $p) { ${RULE} } }`,
    { p: projectId },
  )).issueAutomations;
}

export async function createAutomation(projectId: string, input: AutomationInput): Promise<IssueAutomation> {
  return (await graphql<{ createIssueAutomation: IssueAutomation }>(
    `mutation ($p: ID!, $i: IssueAutomationInput!) { createIssueAutomation(projectId: $p, input: $i) { ${RULE} } }`,
    { p: projectId, i: input },
  )).createIssueAutomation;
}

export async function updateAutomation(id: string, input: AutomationInput): Promise<IssueAutomation> {
  return (await graphql<{ updateIssueAutomation: IssueAutomation }>(
    `mutation ($id: ID!, $i: IssueAutomationInput!) { updateIssueAutomation(id: $id, input: $i) { ${RULE} } }`,
    { id, i: input },
  )).updateIssueAutomation;
}

export async function setAutomationEnabled(id: string, enabled: boolean): Promise<IssueAutomation> {
  return (await graphql<{ setIssueAutomationEnabled: IssueAutomation }>(
    `mutation ($id: ID!, $e: Boolean!) { setIssueAutomationEnabled(id: $id, enabled: $e) { ${RULE} } }`,
    { id, e: enabled },
  )).setIssueAutomationEnabled;
}

export async function deleteAutomation(id: string): Promise<boolean> {
  return (await graphql<{ deleteIssueAutomation: boolean }>('mutation ($id: ID!) { deleteIssueAutomation(id: $id) }', { id })).deleteIssueAutomation;
}

/** A rule's firings, newest first. */
export async function fetchAutomationHistory(id: string, most = 50): Promise<AutomationFiring[]> {
  return (await graphql<{ issueAutomationHistory: AutomationFiring[] }>(
    `query ($id: ID!, $n: Int) { issueAutomationHistory(id: $id, most: $n) { ${FIRING} } }`,
    { id, n: most },
  )).issueAutomationHistory;
}

/** A dry run against an issue number: nothing is sent. */
export async function testAutomation(id: string, issueNumber: number): Promise<AutomationTestResult> {
  return (await graphql<{ testIssueAutomation: AutomationTestResult }>(
    `query ($id: ID!, $n: Int!) { testIssueAutomation(id: $id, issueNumber: $n) {
      triggerMatched conditionsHeld skippedBecause
      actions { kind summary workflowName actionName pluginKey pluginAction pluginActionLabel input method url headers connectionHeaders body problem }
    } }`,
    { id, n: issueNumber },
  )).testIssueAutomation;
}

/** A condition query read through the board's parser: the builder's groups for it, or a note on why none. */
export async function readAutomationConditions(projectId: string, query: string): Promise<AutomationConditionsRead> {
  return (await graphql<{ readIssueAutomationConditions: AutomationConditionsRead }>(
    `query ($p: ID!, $q: String!) { readIssueAutomationConditions(projectId: $p, query: $q) { groups { ${GROUP} } note } }`,
    { p: projectId, q: query },
  )).readIssueAutomationConditions;
}

/** The builder's groups written as the query that is stored, through the same parser. */
export async function writeAutomationConditions(group: ConditionGroup): Promise<string> {
  return (await graphql<{ writeIssueAutomationConditions: string }>(
    'query ($g: IssueConditionGroupInput!) { writeIssueAutomationConditions(group: $g) }',
    { g: group },
  )).writeIssueAutomationConditions;
}

export async function fetchAutomationVocabulary(): Promise<AutomationVocabulary> {
  return (await graphql<{ issueAutomationVocabulary: AutomationVocabulary }>(
    'query { issueAutomationVocabulary { triggers fields operators placeholders } }',
  )).issueAutomationVocabulary;
}
