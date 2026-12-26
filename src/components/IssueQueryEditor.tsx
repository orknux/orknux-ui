import { useEffect, useRef } from 'react';

import { EDITOR_FONT_FAMILY, editorTheme, monaco, overflowWidgetsNode } from './monaco';
import styles from './IssueQueryEditor.module.css';
import { t } from '../i18n';

/** The words a board's query is written in, beyond the fixed grammar: what this workspace holds. */
export interface IssueQueryVocabulary {
  statuses: string[];
  types: string[];
  labels: string[];
  people: string[];
}

export interface IssueQueryEditorProps {
  /** Where it starts. The editor holds the text after that; remount it (a `key`) to load another. */
  initial: string;
  onChange: (value: string) => void;
  vocabulary: IssueQueryVocabulary;
  ariaLabel?: string;
  /** Set where a query was refused: the character it went wrong at, marked in the text. */
  errorAt?: { position: number; message: string } | null;
}

const LANGUAGE = 'orknux-issue-query';

/** The grammar, as `IssueQuery` on the server reads it. */
const FIELDS = ['status', 'type', 'sprint', 'labels', 'assignee', 'reporter', 'text', 'title', 'description', 'number', 'created', 'updated', 'commented'];
const SORTABLE = ['number', 'title', 'created', 'updated', 'commented', 'status', 'type'];
const DATED = new Set(['created', 'updated', 'commented']);
const OPERATORS: Record<string, string[]> = {
  status: ['=', '!=', 'in', 'not in'],
  type: ['=', '!=', 'in', 'not in', 'is EMPTY', 'is not EMPTY'],
  sprint: ['=', '!=', 'in', 'not in', 'is EMPTY', 'is not EMPTY'],
  labels: ['=', '!=', 'in', 'not in', '~', '!~', 'is EMPTY', 'is not EMPTY'],
  assignee: ['=', '!=', 'in', 'not in', 'is EMPTY', 'is not EMPTY'],
  reporter: ['=', '!=', 'in', 'not in'],
  text: ['~', '!~'],
  title: ['~', '!~'],
  description: ['~', '!~'],
  number: ['=', '!=', 'in', 'not in', '<', '<=', '>', '>='],
  created: ['<', '<=', '>', '>=', '='],
  updated: ['<', '<=', '>', '>=', '='],
  commented: ['<', '<=', '>', '>=', '=', 'is EMPTY', 'is not EMPTY'],
};
const DATES = ['-1d', '-7d', '-14d', '-30d', 'startOfDay()', 'startOfWeek()', 'startOfMonth()', 'now()'];

/** The vocabulary each editor's model was given; the provider is per language, so it is shared and asks here. */
const vocabularies = new Map<string, IssueQueryVocabulary>();

let registered = false;

/**
 * The language, once for the whole application: colours for fields,
 * operators, keywords, functions, strings and numbers, and completion that
 * follows where the caret is - a field at the start of a clause, an operator
 * after a field, that field's values after an operator, AND / OR / ORDER BY
 * after a value, and the sortable fields after ORDER BY.
 */
function register(): void {
  if (registered) return;
  registered = true;
  monaco.languages.register({ id: LANGUAGE });
  monaco.languages.setMonarchTokensProvider(LANGUAGE, {
    ignoreCase: true,
    fields: FIELDS,
    keywords: ['where', 'and', 'or', 'not', 'in', 'is', 'empty', 'null', 'order', 'by', 'asc', 'desc'],
    tokenizer: {
      root: [
        [/"([^"\\]|\\.)*"?/, 'string'],
        [/'([^'\\]|\\.)*'?/, 'string'],
        [/[a-zA-Z_][\w]*(?=\s*\()/, 'number.function'],
        [/[a-zA-Z_][\w-]*/, { cases: { '@fields': 'type.identifier', '@keywords': 'keyword', '@default': 'identifier' } }],
        [/[+-]?\d+[mhdw]\b/i, 'number'],
        [/\d{4}-\d{2}-\d{2}/, 'number'],
        [/\d+/, 'number'],
        [/!~|!=|<=|>=|[=~<>]/, 'operator'],
        [/[(),]/, 'delimiter'],
        [/\s+/, 'white'],
      ],
    },
  } as monaco.languages.IMonarchLanguage);
  monaco.languages.setLanguageConfiguration(LANGUAGE, {
    brackets: [['(', ')']],
    autoClosingPairs: [{ open: '(', close: ')' }, { open: '"', close: '"' }],
    wordPattern: /[\w-]+/,
  });
  monaco.languages.registerCompletionItemProvider(LANGUAGE, {
    triggerCharacters: [' ', '(', ',', '"'],
    provideCompletionItems: (model, position) => {
      const words = vocabularies.get(model.uri.toString()) ?? { statuses: [], types: [], labels: [], people: [] };
      const before = model.getValueInRange(new monaco.Range(1, 1, position.lineNumber, position.column));
      const word = model.getWordUntilPosition(position);
      const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
      const Kind = monaco.languages.CompletionItemKind;
      const item = (label: string, kind: monaco.languages.CompletionItemKind, detail?: string, insert?: string) =>
        ({ label, kind, detail, insertText: insert ?? label, range });
      const quoted = (value: string) => (/^[\w-]+$/.test(value) ? value : `"${value.replace(/"/g, '\\"')}"`);
      const valuesOf = (field: string) => {
        switch (field) {
          case 'status': return words.statuses.map((one) => item(one, Kind.EnumMember, t('status'), quoted(one)));
          case 'type': return words.types.map((one) => item(one, Kind.EnumMember, t('type'), quoted(one)));
          case 'sprint': return [item('activeSprints()', Kind.Function, t('sprint'))];
          case 'labels': return words.labels.map((one) => item(one, Kind.Constant, t('label'), quoted(one)));
          case 'assignee':
          case 'reporter':
            return [item('currentUser()', Kind.Function, t('you')), ...words.people.map((one) => item(one, Kind.User, t('person'), quoted(one)))];
          default:
            return DATED.has(field) ? DATES.map((one) => item(one, Kind.Value, t('date'))) : [];
        }
      };

      const tokens = lexed(before.slice(0, before.length - word.word.length));
      const last = tokens.at(-1)?.toLowerCase();
      const ordering = tokens.map((one) => one.toLowerCase()).lastIndexOf('by') > -1
        && tokens.map((one) => one.toLowerCase()).lastIndexOf('order') > -1;
      const clauseField = fieldOfClause(tokens);

      let suggestions: monaco.languages.CompletionItem[];
      if (ordering) {
        suggestions = last === 'by' || last === ','
          ? SORTABLE.map((one) => item(one, Kind.Field))
          : [item('ASC', Kind.Keyword), item('DESC', Kind.Keyword), item(',', Kind.Operator)];
      } else if (last === undefined) {
        suggestions = [...FIELDS.map((one) => item(one, Kind.Field, t('field'))), item('WHERE', Kind.Keyword), item('NOT', Kind.Keyword), item('ORDER BY', Kind.Keyword)];
      } else if (last === 'where') {
        suggestions = [...FIELDS.map((one) => item(one, Kind.Field, t('field'))), item('NOT', Kind.Keyword)];
      } else if (last === 'and' || last === 'or' || last === 'not' || (last === '(' && clauseField === null)) {
        suggestions = [...FIELDS.map((one) => item(one, Kind.Field, t('field'))), item('NOT', Kind.Keyword), item('ORDER BY', Kind.Keyword)];
      } else if (FIELDS.includes(last)) {
        suggestions = (OPERATORS[last] ?? []).map((one) => item(one, Kind.Operator, undefined, one === 'in' || one === 'not in' ? `${one} (` : one));
      } else if (clauseField !== null && (isOperator(last) || last === '(' || last === ',')) {
        suggestions = valuesOf(clauseField);
      } else {
        suggestions = [item('AND', Kind.Keyword), item('OR', Kind.Keyword), item('ORDER BY', Kind.Keyword)];
      }
      return { suggestions };
    },
  });
}

/** What was typed, as the words and marks the grammar is made of. */
function lexed(text: string): string[] {
  return text.match(/"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|!~|!=|<=|>=|[=~<>(),]|[^\s=~<>!(),"']+/g) ?? [];
}

function isOperator(token: string): boolean {
  return ['=', '!=', '~', '!~', '<', '<=', '>', '>=', 'in'].includes(token);
}

/** The field of the clause the caret is in, while it still waits for its value(s); null outside one. */
function fieldOfClause(tokens: string[]): string | null {
  for (let at = tokens.length - 1; at >= 0; at -= 1) {
    const one = tokens[at].toLowerCase();
    if (FIELDS.includes(one)) return one;
    if (one === 'where' || one === 'and' || one === 'or' || one === ')') return null;
  }
  return null;
}

/**
 * A board's query, written the way Jira's JQL is, in Monaco: coloured as it is
 * typed and completed from the grammar and from what this workspace holds -
 * its statuses, types, labels and people. Ctrl+Space asks for suggestions
 * anywhere; they also open by themselves after a space.
 */
export function IssueQueryEditor({ initial, onChange, vocabulary, ariaLabel = t('Query'), errorAt = null }: IssueQueryEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;

  useEffect(() => {
    if (host.current === null) return;
    register();
    const created = monaco.editor.create(host.current, {
      value: initial,
      language: LANGUAGE,
      theme: editorTheme(),
      ariaLabel,
      automaticLayout: true,
      fontFamily: EDITOR_FONT_FAMILY,
      fontSize: 13,
      lineHeight: 20,
      minimap: { enabled: false },
      lineNumbers: 'off',
      glyphMargin: false,
      folding: false,
      lineDecorationsWidth: 8,
      renderLineHighlight: 'none',
      scrollBeyondLastLine: false,
      wordWrap: 'on',
      padding: { top: 8, bottom: 8 },
      overviewRulerLanes: 0,
      hideCursorInOverviewRuler: true,
      scrollbar: { alwaysConsumeMouseWheel: false, vertical: 'auto', horizontal: 'hidden' },
      quickSuggestions: { other: true, comments: false, strings: true },
      suggestOnTriggerCharacters: true,
      wordBasedSuggestions: 'off',
      fixedOverflowWidgets: true,
      overflowWidgetsDomNode: overflowWidgetsNode(host.current),
    });
    editor.current = created;
    const model = created.getModel();
    const key = model?.uri.toString() ?? '';
    vocabularies.set(key, vocabulary);
    const listening = created.onDidChangeModelContent(() => changed.current(created.getValue()));
    return () => {
      listening.dispose();
      vocabularies.delete(key);
      model?.dispose();
      created.dispose();
      editor.current = null;
    };
    // Created once; the vocabulary and the mark are pushed in below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const key = editor.current?.getModel()?.uri.toString();
    if (key !== undefined) vocabularies.set(key, vocabulary);
  }, [vocabulary]);

  useEffect(() => {
    const model = editor.current?.getModel();
    if (model == null) return;
    if (errorAt === null) {
      monaco.editor.setModelMarkers(model, LANGUAGE, []);
      return;
    }
    const at = model.getPositionAt(Math.max(0, Math.min(errorAt.position, model.getValueLength())));
    const word = model.getWordAtPosition(at);
    monaco.editor.setModelMarkers(model, LANGUAGE, [{
      severity: monaco.MarkerSeverity.Error,
      message: errorAt.message,
      startLineNumber: at.lineNumber,
      startColumn: word?.startColumn ?? at.column,
      endLineNumber: at.lineNumber,
      endColumn: word?.endColumn ?? at.column + 1,
    }]);
  }, [errorAt]);

  return <div className={styles.host} ref={host} data-testid="board-query" data-language={LANGUAGE} />;
}
