import { withName } from '../../api/functions';
import type { ComponentKind } from '../../api/transfer';

/**
 * A template's file, read and changed as the parts it holds.
 *
 * The file's text stays the one thing that is edited: the visual editor and the JSON editor are two ways into the
 * same text, and everything here takes that text and answers it changed. What a part has that no field here names
 * is carried through as it was.
 */
export type Json = Record<string, unknown>;

/** What a part is, for its label: a component's kind, or a row of a models or an integrations file. */
export type PartKind = ComponentKind | 'PROVIDER' | 'MODEL' | 'CONNECTION' | 'MCP_SERVER';

export interface Part {
  /** Where it is in the file: `components.2`, `modelProviders.0.models.1`. Stays the same while it is renamed. */
  path: string;
  kind: PartKind;
  name: string;
  node: Json;
}

export function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function listOf(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

export function readTemplate(text: string): Json | null {
  try {
    const read: unknown = JSON.parse(text);
    return isRecord(read) ? read : null;
  } catch {
    return null;
  }
}

export function writeTemplate(root: Json): string {
  return JSON.stringify(root, null, 2);
}

/** Every part of the file, the workflows first: they are what the rest is there for. */
export function partsOf(root: Json): Part[] {
  const parts: Part[] = [];
  const add = (path: string, kind: PartKind, node: unknown) => {
    if (isRecord(node)) parts.push({ path, kind, name: String(node.name ?? ''), node });
  };
  const rows = (key: string) => (Array.isArray(root[key]) ? (root[key] as unknown[]) : []);
  rows('components').forEach((one, at) => { if (isRecord(one)) add(`components.${at}`, one.kind as PartKind, one); });
  rows('modelProviders').forEach((one, at) => {
    add(`modelProviders.${at}`, 'PROVIDER', one);
    if (isRecord(one) && Array.isArray(one.models)) one.models.forEach((model, row) => add(`modelProviders.${at}.models.${row}`, 'MODEL', model));
  });
  rows('connections').forEach((one, at) => add(`connections.${at}`, 'CONNECTION', one));
  rows('mcpServers').forEach((one, at) => add(`mcpServers.${at}`, 'MCP_SERVER', one));
  return [...parts.filter((one) => one.kind === 'WORKFLOW'), ...parts.filter((one) => one.kind !== 'WORKFLOW')];
}

/** The text with the value at [path] replaced; everything beside it as it was. */
export function withValue(text: string, path: string, value: unknown): string {
  const root = readTemplate(text);
  if (root === null) return text;
  const steps = path.split('.');
  const last = steps.pop() as string;
  let into: unknown = root;
  for (const step of steps) into = (into as Json)[step];
  (into as Json)[last] = value;
  return writeTemplate(root);
}

/** The fields one component points at another with, by the kind they point at. References in a file are bare names. */
const POINTS_AT: Partial<Record<ComponentKind, string[]>> = {
  FUNCTION: ['functionRef', 'authFunctionRef'],
  CONDITION: ['conditionRef', 'memberRefs'],
  TOOL: ['toolRefs', 'delegatedTools', 'blockedTools', 'requiredTools'],
  ACTION: ['actionRef'],
  TRIGGER: ['triggerRef'],
  AGENT: ['agentRef', 'agentRefs'],
  WORKFLOW: ['calledWorkflowRef'],
};

/**
 * The text with the part at [path] renamed, and everything in the file that points at it by name pointed at the
 * new one: a reference left on the old name is a file that cannot be used. A function's or a tool's code says its
 * name as well, and follows where `withName` finds it safe, as in their own editors.
 */
export function renamed(text: string, path: string, to: string): string {
  const root = readTemplate(text);
  if (root === null) return text;
  const part = partsOf(root).find((one) => one.path === path);
  if (part === undefined || part.name === to) return text;
  const from = part.name;
  const fields = path.startsWith('components.') ? (POINTS_AT[part.kind as ComponentKind] ?? []) : [];
  const follow = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(follow); return; }
    if (!isRecord(value)) return;
    for (const [key, held] of Object.entries(value)) {
      if (!fields.includes(key)) follow(held);
      else if (held === from) value[key] = to;
      else if (Array.isArray(held)) value[key] = held.map((one) => (one === from ? to : one));
    }
  };
  if (fields.length > 0) follow(root.components);
  part.node.name = to;
  if (isRecord(root.root) && root.root.kind === part.kind && root.root.name === from) root.root.name = to;
  if ((part.kind === 'FUNCTION' || part.kind === 'TOOL') && typeof part.node.typescript === 'string') {
    part.node.typescript = withName(part.node.typescript, from, to);
  }
  return writeTemplate(root);
}

/** What a function and a tool require of a name, as the server's importer does. */
export const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/;

/** A part's code, and the language it is in. Null where the part has none. */
export function isPython(node: Json): boolean {
  return node.language === 'PYTHON';
}

/**
 * The file as it is saved: a function or tool whose code was edited gets the JavaScript that code compiles to.
 *
 * The file holds both, and the JavaScript is what runs. Edited alone, the code a reader sees and the code a
 * workspace would run are two different functions. [before] is what the template held, so only what was edited is
 * compiled. [compile] refuses by throwing, with the part named.
 */
export async function compiledParts(
  text: string,
  before: string | null,
  compile: (code: string, name: string) => Promise<string>,
): Promise<string> {
  const root = readTemplate(text);
  if (root === null) return text;
  const held = before === null ? null : readTemplate(before);
  const known = new Set(
    (held === null ? [] : partsOf(held)).filter((one) => typeof one.node.typescript === 'string')
      .map((one) => `${String(one.node.typescript)}\u0000${String(one.node.source)}`),
  );
  let touched = false;
  for (const part of partsOf(root)) {
    if (part.kind !== 'FUNCTION' && part.kind !== 'TOOL') continue;
    const code = part.node.typescript;
    if (typeof code !== 'string' || known.has(`${code}\u0000${String(part.node.source)}`)) continue;
    part.node.source = isPython(part.node) ? code : await compile(code, part.name);
    touched = true;
  }
  return touched ? writeTemplate(root) : text;
}
