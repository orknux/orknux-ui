import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { CodeEditor } from '../../components/CodeEditor';
import { KIND_LABEL } from '../../api/transfer';
import { t, tf } from '../../i18n';
import { IDENTIFIER, isPython, listOf, partsOf, readTemplate, renamed, withValue } from './templateParts';
import type { Json, Part, PartKind } from './templateParts';
import { Drawing } from './WorkflowPreview';
import styles from './TemplateVisualEditor.module.css';

export interface TemplateVisualEditorProps {
  /** The template's file, as text: the same text the JSON editor edits. */
  value: string;
  onChange: (text: string) => void;
  /** Why what is typed cannot be kept yet - a name left empty or taken - or null. */
  onProblem: (problem: string | null) => void;
}

const kindLabel = (kind: PartKind): string => {
  if (kind === 'PROVIDER') return t('Provider');
  if (kind === 'MODEL') return t('Model');
  if (kind === 'CONNECTION') return t('Connection');
  if (kind === 'MCP_SERVER') return t('MCP server');
  return t(KIND_LABEL[kind] ?? String(kind));
};

interface FieldSpec {
  key: string;
  label: () => string;
  as: 'line' | 'text' | 'number' | 'switch' | 'lines';
  /** Drawn even when the part has none yet. The others are drawn only where the part uses them. */
  always?: boolean;
}

const DESCRIPTION: FieldSpec = { key: 'description', label: () => t('Description'), as: 'text', always: true };

/** The fields each kind is edited with. What is not here is kept as it is, and is reached in the JSON editor. */
const FIELDS: Partial<Record<PartKind, FieldSpec[]>> = {
  OBJECT: [DESCRIPTION],
  FUNCTION: [DESCRIPTION],
  TOOL: [DESCRIPTION, { key: 'enabled', label: () => t('Enabled'), as: 'switch' }],
  SKILL: [
    DESCRIPTION,
    { key: 'catalog', label: () => t('Catalog'), as: 'line' },
    { key: 'content', label: () => t('Content'), as: 'text', always: true },
    { key: 'enabled', label: () => t('Enabled'), as: 'switch' },
  ],
  CONDITION: [
    { key: 'values', label: () => t('Values, one on each line'), as: 'lines' },
    { key: 'negate', label: () => t('Negate'), as: 'switch' },
  ],
  ACTION: [
    { key: 'content', label: () => t('Content'), as: 'text' },
    { key: 'targetName', label: () => t('Target'), as: 'line' },
    { key: 'emailTo', label: () => t('To'), as: 'line' },
    { key: 'emailCc', label: () => t('Cc'), as: 'line' },
    { key: 'emailReplyTo', label: () => t('Reply to'), as: 'line' },
    { key: 'emailSubject', label: () => t('Subject'), as: 'line' },
    { key: 'method', label: () => t('Method'), as: 'line' },
    { key: 'url', label: () => t('URL'), as: 'line' },
    { key: 'headers', label: () => t('Headers'), as: 'text' },
    { key: 'conditionExpression', label: () => t('Condition'), as: 'text' },
    { key: 'speechText', label: () => t('Text to speak'), as: 'text' },
    { key: 'speechVoice', label: () => t('Voice'), as: 'line' },
    { key: 'timeoutSeconds', label: () => t('Timeout (seconds)'), as: 'number' },
    { key: 'retryIntervalSeconds', label: () => t('Retry interval (seconds)'), as: 'number' },
    { key: 'durationSeconds', label: () => t('Duration (seconds)'), as: 'number' },
  ],
  TRIGGER: [
    { key: 'cron', label: () => t('Schedule (cron)'), as: 'line' },
    { key: 'timezone', label: () => t('Time zone'), as: 'line' },
    { key: 'webhookPath', label: () => t('Webhook path'), as: 'line' },
    { key: 'payload', label: () => t('Payload'), as: 'text' },
    { key: 'showWorking', label: () => t('Show that it is working'), as: 'switch' },
  ],
  AGENT: [
    DESCRIPTION,
    { key: 'systemPrompt', label: () => t('System prompt'), as: 'text', always: true },
    { key: 'maxRounds', label: () => t('Most rounds'), as: 'number' },
    { key: 'enabled', label: () => t('Enabled'), as: 'switch' },
  ],
  WORKFLOW: [DESCRIPTION],
  PROVIDER: [{ key: 'endpoint', label: () => t('Endpoint'), as: 'line' }],
  MODEL: [{ key: 'modelId', label: () => t('Model id'), as: 'line' }],
  CONNECTION: [{ key: 'url', label: () => t('URL'), as: 'line' }],
  MCP_SERVER: [{ key: 'address', label: () => t('Address'), as: 'line' }],
};

const STEP_FIELDS: FieldSpec[] = [
  { key: 'name', label: () => t('Name'), as: 'line', always: true },
  DESCRIPTION,
  { key: 'yesLabel', label: () => t('Label of Yes'), as: 'line' },
  { key: 'noLabel', label: () => t('Label of No'), as: 'line' },
  { key: 'timeoutSeconds', label: () => t('Timeout (seconds)'), as: 'number' },
  { key: 'enabled', label: () => t('Enabled'), as: 'switch' },
];

function Labelled({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

/**
 * The fields of one node of the file.
 *
 * Which are drawn is settled when the node is opened and kept while it is: a field emptied is a null in the file,
 * and one that went away under the caret could not be filled in again.
 */
function Fields({ node, specs, id, onField }: { node: Json; specs: FieldSpec[]; id: string; onField: (key: string, value: unknown) => void }) {
  const [shown] = useState(() => specs.filter((one) => {
    const held = node[one.key];
    return one.always === true || (held !== null && held !== undefined && !(one.as === 'lines' && (held as unknown[]).length === 0));
  }));
  return shown.map((one) => {
    const held = node[one.key];
    const field = `${id}-${one.key}`;
    if (one.as === 'switch') {
      return (
        <label key={one.key} className={styles.check}>
          <input id={field} type="checkbox" checked={held === true} data-template-field={one.key} onChange={(event) => onField(one.key, event.target.checked)} />
          <span>{one.label()}</span>
        </label>
      );
    }
    if (one.as === 'number') {
      return (
        <Labelled key={one.key} label={one.label()} id={field}>
          <input id={field} className={`${styles.input} ${styles.number}`} type="number" min={0} step={1} data-template-field={one.key}
            value={typeof held === 'number' ? held : ''}
            onChange={(event) => onField(one.key, event.target.value === '' ? null : Math.trunc(Number(event.target.value)))} />
        </Labelled>
      );
    }
    if (one.as === 'lines') {
      return (
        <Labelled key={one.key} label={one.label()} id={field}>
          <textarea id={field} className={styles.input} rows={3} data-template-field={one.key}
            value={(Array.isArray(held) ? held : []).join('\n')}
            onChange={(event) => onField(one.key, event.target.value === '' ? [] : event.target.value.split('\n'))} />
        </Labelled>
      );
    }
    const text = typeof held === 'string' ? held : '';
    const write = (said: string) => onField(one.key, said === '' ? null : said);
    return (
      <Labelled key={one.key} label={one.label()} id={field}>
        {one.as === 'line'
          ? <input id={field} className={styles.input} type="text" value={text} data-template-field={one.key} onChange={(event) => write(event.target.value)} />
          : <textarea id={field} className={styles.input} rows={one.key === 'description' ? 2 : 10} value={text} data-template-field={one.key} onChange={(event) => write(event.target.value)} />}
      </Labelled>
    );
  });
}

/**
 * A part's name, and everything that points at it following along.
 *
 * Each letter typed is a rename of the file as it was when the field was entered, not of the one the letter before
 * left: on its way to a new name the text can pass through another part's, and references that met there could not
 * be told apart again. A name that is empty, taken or unusable is said and the file keeps the last good one.
 */
function NameField({ part, parts, value, onChange, onProblem }: TemplateVisualEditorProps & { part: Part; parts: Part[] }) {
  const [draft, setDraft] = useState(part.name);
  const [problem, setProblem] = useState<string | null>(null);
  const entered = useRef(value);
  // An object's name is also a type in the code that uses it, which no rename here could follow.
  const fixed = part.kind === 'OBJECT';

  function said(to: string): string | null {
    const clean = to.trim();
    if (clean === '') return t('A name is needed.');
    if ((part.kind === 'FUNCTION' || part.kind === 'TOOL') && !IDENTIFIER.test(clean)) {
      return t('Use letters, digits, _ and $ only, and do not start with a digit.');
    }
    const beside = part.path.slice(0, part.path.lastIndexOf('.'));
    const taken = parts.some((one) => one.path !== part.path && one.kind === part.kind && one.name === clean
      && one.path.slice(0, one.path.lastIndexOf('.')) === beside);
    return taken ? tf('This template already has a {kind} called {name}.', { kind: kindLabel(part.kind).toLowerCase(), name: clean }) : null;
  }

  return (
    <Labelled label={t('Name')} id="template-part-name">
      <input id="template-part-name" className={styles.input} type="text" value={draft} readOnly={fixed} maxLength={120}
        aria-invalid={problem !== null} data-testid="template-part-name"
        onFocus={() => { if (problem === null) entered.current = value; }}
        onChange={(event) => {
          setDraft(event.target.value);
          const refused = said(event.target.value);
          setProblem(refused);
          onProblem(refused);
          if (refused === null) onChange(renamed(entered.current, part.path, event.target.value.trim()));
        }} />
      {problem !== null && <p className={styles.problem} role="alert">{problem}</p>}
      {fixed && <p className={styles.note}>{t('The code that uses an object names it too, so an object is not renamed here.')}</p>}
    </Labelled>
  );
}

/** A workflow: its drawing, a press on a step of which opens that step's own fields under it. */
function WorkflowSteps({ part, value, onChange }: { part: Part; value: string; onChange: (text: string) => void }) {
  const nodes = Array.isArray(part.node.nodes) ? (part.node.nodes as Json[]) : [];
  const [open, setOpen] = useState<string | null>(() => (nodes.length > 0 ? String(nodes[0].key) : null));
  const at = nodes.findIndex((one) => String(one.key) === open);
  const step = nodes[at];
  if (step === undefined) return null;
  const path = `${part.path}.nodes.${at}`;
  return (
    <>
      <Drawing workflow={part.node} picked={open} onPick={setOpen} />
      <div className={styles.step} data-testid="template-step">
        <h4 className={styles.stepTitle}>{tf('Step: {name}', { name: String(step.name ?? step.key) })}</h4>
        <Fields key={path} node={step} specs={STEP_FIELDS} id="template-step-field"
          onField={(key, said) => onChange(withValue(value, `${path}.${key}`, said))} />
        {listOf(step.mappings).map((mapping, row) => (
          <Labelled key={`${path}.${row}`} label={tf('Passes {name}', { name: String(mapping.name ?? '') })} id={`template-step-mapping-${row}`}>
            <input id={`template-step-mapping-${row}`} className={styles.input} type="text" value={String(mapping.expression ?? '')}
              onChange={(event) => onChange(withValue(value, `${path}.mappings.${row}.expression`, event.target.value))} />
          </Labelled>
        ))}
      </div>
      <p className={styles.note}>{t('Steps are added, moved and connected in the workflow editor: use the template in a workspace, change the workflow there and save it as a template again.')}</p>
    </>
  );
}

/**
 * What a template holds, edited in ordinary fields: its parts on the left, the chosen one's fields beside them.
 *
 * It edits the file's text, as the JSON editor beside it does, so either can be left for the other at any moment.
 */
export function TemplateVisualEditor({ value, onChange, onProblem }: TemplateVisualEditorProps) {
  const root = useMemo(() => readTemplate(value), [value]);
  const parts = useMemo(() => (root === null ? [] : partsOf(root)), [root]);
  const [chosen, setChosen] = useState<string | null>(null);
  const part = parts.find((one) => one.path === chosen) ?? parts[0];
  if (part === undefined) return <p className={styles.note}>{t('Nothing here can be edited in fields. Use the JSON editor.')}</p>;

  const code = part.node.typescript;
  const change = (key: string, said: unknown) => onChange(withValue(value, `${part.path}.${key}`, said));

  return (
    <div className={styles.columns} data-testid="template-visual">
      <ul className={styles.parts} aria-label={t('What is inside')}>
        {parts.map((one) => (
          <li key={one.path}>
            <button type="button" className={styles.part} aria-pressed={one.path === part.path} data-template-part={one.path}
              onClick={() => { setChosen(one.path); onProblem(null); }}>
              <span className={styles.kind}>{kindLabel(one.kind)}</span>
              <span className={styles.name}>{one.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className={styles.fields} key={part.path} data-testid="template-part">
        <NameField part={part} parts={parts} value={value} onChange={onChange} onProblem={onProblem} />
        <Fields node={part.node} specs={FIELDS[part.kind] ?? []} id="template-part-field" onField={change} />
        {part.kind === 'ACTION' && listOf(part.node.mappings).map((mapping, row) => (
          <Labelled key={row} label={tf('Passes {name}', { name: String(mapping.argument ?? '') })} id={`template-part-mapping-${row}`}>
            <input id={`template-part-mapping-${row}`} className={styles.input} type="text" value={String(mapping.expression ?? '')}
              onChange={(event) => change(`mappings.${row}.expression`, event.target.value)} />
          </Labelled>
        ))}
        {part.kind === 'OBJECT' && listOf(part.node.properties).map((property, row) => (
          <Labelled key={row} label={tf('Description of {name}', { name: String(property.name ?? '') })} id={`template-part-property-${row}`}>
            <input id={`template-part-property-${row}`} className={styles.input} type="text" value={String(property.description ?? '')}
              onChange={(event) => change(`properties.${row}.description`, event.target.value === '' ? null : event.target.value)} />
          </Labelled>
        ))}
        {part.kind === 'WORKFLOW' && <WorkflowSteps part={part} value={value} onChange={onChange} />}
        {typeof code === 'string' && (
          <div className={styles.field}>
            <span className={styles.label}>{t('Code')}</span>
            <div className={styles.code} data-testid="template-part-code">
              <CodeEditor value={code} onChange={(said) => change('typescript', said)} language={isPython(part.node) ? 'python' : 'typescript'} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
