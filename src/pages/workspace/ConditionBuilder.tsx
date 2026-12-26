import { useId } from 'react';

import { CONDITION_DEPTH } from '../../api/automations';
import type { ConditionGroup, ConditionMode, ConditionRow } from '../../api/automations';
import { Select } from '../../components/Select';
import { t } from '../../i18n';
import styles from './ConditionBuilder.module.css';

/** The words the value boxes suggest: what this workspace holds. */
export interface ConditionWords {
  statuses: string[];
  types: string[];
  labels: string[];
  people: string[];
  projects: string[];
}

export interface ConditionBuilderProps {
  group: ConditionGroup;
  onChange: (group: ConditionGroup) => void;
  /** The fields the server offers, in its order. */
  fields: string[];
  words: ConditionWords;
  disabled?: boolean;
}

/** What a field is called on the page. */
function fieldLabel(field: string): string {
  switch (field) {
    case 'status': return t('Status');
    case 'type': return t('Type');
    case 'project': return t('Project');
    case 'sprint': return t('Sprint');
    case 'labels': return t('Labels');
    case 'assignee': return t('Assignee');
    case 'reporter': return t('Reporter');
    case 'text': return t('Text');
    case 'title': return t('Title');
    case 'description': return t('Description');
    case 'number': return t('Number');
    case 'created': return t('Created');
    case 'updated': return t('Updated');
    case 'commented': return t('Last commented');
    case 'actor': return t('Who acted');
    default: return field;
  }
}

/** The operators a field takes, as `IssueQuery` reads them; the same table the board's editor completes from. */
const OPERATORS: Record<string, string[]> = {
  status: ['=', '!=', 'in', 'not in'],
  type: ['=', '!=', 'in', 'not in', 'is', 'is not'],
  project: ['=', '!=', 'in', 'not in'],
  sprint: ['=', '!=', 'in', 'not in', 'is', 'is not'],
  labels: ['=', '!=', 'in', 'not in', '~', '!~', 'is', 'is not'],
  assignee: ['=', '!=', 'in', 'not in', 'is', 'is not'],
  reporter: ['=', '!=', 'in', 'not in'],
  actor: ['=', '!=', 'in', 'not in'],
  text: ['~', '!~'],
  title: ['~', '!~'],
  description: ['~', '!~'],
  number: ['=', '!=', 'in', 'not in', '<', '<=', '>', '>='],
  created: ['<', '<=', '>', '>=', '='],
  updated: ['<', '<=', '>', '>=', '='],
  commented: ['<', '<=', '>', '>=', '=', 'is', 'is not'],
};

function operatorLabel(op: string): string {
  switch (op) {
    case '=': return t('is');
    case '!=': return t('is not');
    case '~': return t('contains');
    case '!~': return t('does not contain');
    case 'in': return t('is any of');
    case 'not in': return t('is none of');
    case 'is': return t('is empty');
    case 'is not': return t('is not empty');
    default: return op;
  }
}

const DATES = ['-1d', '-7d', '-30d', 'startOfDay()', 'startOfWeek()', 'now()'];

/** A row with nothing to say yet: left out of the query until it says something. */
export function isIncomplete(row: ConditionRow): boolean {
  if (row.op === 'is' || row.op === 'is not') return false;
  return row.values.every((value) => value.trim() === '');
}

/** The group without its half-filled rows, which is what is written to the query. */
export function completed(group: ConditionGroup): ConditionGroup {
  return {
    mode: group.mode,
    rows: group.rows
      .filter((row) => !isIncomplete(row))
      .map((row) => (row.op === 'is' || row.op === 'is not' ? { ...row, values: ['EMPTY'] } : { ...row, values: row.values.map((one) => one.trim()).filter((one) => one !== '') })),
    groups: group.groups.map(completed),
  };
}

export function emptyGroup(mode: ConditionMode = 'all'): ConditionGroup {
  return { mode, rows: [], groups: [] };
}

export function newRow(field = 'type'): ConditionRow {
  return { field, op: (OPERATORS[field] ?? ['='])[0], values: [''] };
}

/** `in` takes a list, written between commas in one box. */
function valueText(row: ConditionRow): string {
  return row.values.join(', ');
}

function suggestionsFor(field: string, words: ConditionWords): string[] {
  switch (field) {
    case 'status': return words.statuses;
    case 'type': return words.types;
    case 'project': return words.projects;
    case 'sprint': return ['activeSprints()'];
    case 'labels': return words.labels;
    case 'assignee':
    case 'reporter': return ['currentUser()', ...words.people];
    case 'actor': return ['person', 'agent', 'system', ...words.people];
    case 'created':
    case 'updated':
    case 'commented': return DATES;
    default: return [];
  }
}

/**
 * The condition builder: groups matched on All (AND) or Any (OR) of their rows,
 * a row being field, operator, value. Groups nest inside groups.
 *
 * It holds no query. What it draws is the groups the server read out of the
 * stored query through the board's parser; what it changes is written back
 * through the same parser by the form around it, so the builder and the text
 * are one thing seen two ways.
 */
export function ConditionBuilder({ group, onChange, fields, words, disabled = false }: ConditionBuilderProps) {
  return (
    <div className={styles.builder} data-testid="condition-builder">
      <GroupBox group={group} depth={0} onChange={onChange} onRemove={null} fields={fields} words={words} disabled={disabled} />
    </div>
  );
}

interface GroupBoxProps {
  group: ConditionGroup;
  depth: number;
  onChange: (group: ConditionGroup) => void;
  /** Null for the top group, which is not taken away. */
  onRemove: (() => void) | null;
  fields: string[];
  words: ConditionWords;
  disabled: boolean;
}

function GroupBox({ group, depth, onChange, onRemove, fields, words, disabled }: GroupBoxProps) {
  const listId = useId();
  const setRow = (at: number, row: ConditionRow) => onChange({ ...group, rows: group.rows.map((one, index) => (index === at ? row : one)) });
  const setGroup = (at: number, next: ConditionGroup) => onChange({ ...group, groups: group.groups.map((one, index) => (index === at ? next : one)) });
  const word = group.mode === 'all' ? t('AND') : t('OR');

  return (
    <div className={depth === 0 ? styles.group : `${styles.group} ${styles.nested}`} data-condition-group={depth} data-mode={group.mode}>
      <div className={styles.groupHead}>
        <span className={styles.matchWord}>{t('Match')}</span>
        <Select value={group.mode} className={styles.modeSelect} aria-label={t('Match all or any of these')}
          onChange={(picked) => onChange({ ...group, mode: picked === 'any' ? 'any' : 'all' })} disabled={disabled}
          data-testid="condition-mode">
          <option value="all">{t('All')}</option>
          <option value="any">{t('Any')}</option>
        </Select>
        <span className={styles.matchWord}>{t('of these')}</span>
        {onRemove !== null && (
          <button type="button" className={styles.remove} onClick={onRemove} disabled={disabled}
            aria-label={t('Remove group')} title={t('Remove group')} data-testid="condition-group-remove">×</button>
        )}
      </div>

      {group.rows.map((row, at) => {
        const takes = OPERATORS[row.field] ?? ['='];
        const options = fields.includes(row.field) ? fields : [row.field, ...fields];
        const noValue = row.op === 'is' || row.op === 'is not';
        const listing = row.op === 'in' || row.op === 'not in';
        return (
          // Rows have no identity of their own: they are the query's, and it holds none.
          // eslint-disable-next-line react/no-array-index-key
          <div key={at} className={styles.row} data-condition-row={at}>
            {at > 0 && <span className={styles.joiner}>{word}</span>}
            <Select value={row.field} className={styles.fieldSelect} aria-label={t('Field')} disabled={disabled}
              onChange={(picked) => {
                const ops = OPERATORS[picked] ?? ['='];
                setRow(at, { field: picked, op: ops.includes(row.op) ? row.op : ops[0], values: ops.includes(row.op) ? row.values : [''] });
              }} data-testid="condition-field">
              {options.map((one) => <option key={one} value={one}>{fieldLabel(one)}</option>)}
            </Select>
            <Select value={row.op} className={styles.opSelect} aria-label={t('Operator')} disabled={disabled}
              onChange={(picked) => setRow(at, { ...row, op: picked, values: picked === 'is' || picked === 'is not' ? ['EMPTY'] : row.values[0] === 'EMPTY' ? [''] : row.values })}
              data-testid="condition-op">
              {(takes.includes(row.op) ? takes : [row.op, ...takes]).map((one) => <option key={one} value={one}>{operatorLabel(one)}</option>)}
            </Select>
            {noValue ? <span className={styles.valueNone} /> : (
              <>
                <input className={styles.value} value={valueText(row)} disabled={disabled} list={`${listId}-${at}`}
                  aria-label={t('Value')} data-testid="condition-value"
                  placeholder={listing ? t('one, two') : t('value')}
                  onChange={(event) => setRow(at, { ...row, values: listing ? event.target.value.split(',').map((one) => one.replace(/^\s+/, '')) : [event.target.value] })} />
                <datalist id={`${listId}-${at}`}>
                  {suggestionsFor(row.field, words).map((one) => <option key={one} value={one} />)}
                </datalist>
              </>
            )}
            <button type="button" className={styles.remove} disabled={disabled} aria-label={t('Remove condition')} title={t('Remove condition')}
              onClick={() => onChange({ ...group, rows: group.rows.filter((_, index) => index !== at) })} data-testid="condition-row-remove">×</button>
          </div>
        );
      })}

      {group.groups.map((inner, at) => (
        // eslint-disable-next-line react/no-array-index-key
        <div key={at} className={styles.innerGroup}>
          {(group.rows.length > 0 || at > 0) && <span className={styles.joiner}>{word}</span>}
          <GroupBox group={inner} depth={depth + 1} fields={fields} words={words} disabled={disabled}
            onChange={(next) => setGroup(at, next)}
            onRemove={() => onChange({ ...group, groups: group.groups.filter((_, index) => index !== at) })} />
        </div>
      ))}

      <div className={styles.adders}>
        <button type="button" className={styles.add} disabled={disabled} data-testid="condition-add"
          onClick={() => onChange({ ...group, rows: [...group.rows, newRow()] })}>+ {t('Condition')}</button>
        {depth < CONDITION_DEPTH && (
          <button type="button" className={styles.add} disabled={disabled} data-testid="condition-add-group"
            onClick={() => onChange({ ...group, groups: [...group.groups, { mode: group.mode === 'all' ? 'any' : 'all', rows: [newRow()], groups: [] }] })}>+ {t('Group')}</button>
        )}
      </div>
    </div>
  );
}
