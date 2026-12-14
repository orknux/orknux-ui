import { useRef } from 'react';
import type { ReactNode } from 'react';

import styles from './RegexField.module.css';

/** One run of a pattern as it is drawn: its text and what kind of thing it is. */
export interface RegexToken {
  text: string;
  kind: 'literal' | 'escape' | 'class' | 'group' | 'quantifier' | 'anchor' | 'alternation' | 'dot' | 'error' | 'reference';
  /** How deep a group's bracket sits, so a pair is drawn in one colour. */
  depth?: number;
}

/** A pattern read for drawing and checking: its tokens, its groups, and the first thing wrong with it. */
export interface RegexReading {
  tokens: RegexToken[];
  /** How many groups capture, numbered as `$1`, `$2`... */
  groups: number;
  /** The names of the named groups, `(?<name>...)`. */
  names: string[];
  error: string | null;
}

const QUANTIFIER = /^(?:[*+?]|\{\d+(?:,\d*)?\})[?+]?/;
const ANCHORS = new Set(['b', 'B', 'A', 'z', 'Z', 'G']);

/**
 * Reads a regular expression the way Java's Pattern does, for the parts that
 * can be wrong while typing: brackets left open or closed twice, a quantifier
 * with nothing before it, a backslash at the end. What it cannot judge - a
 * Java-only construct, a bad range - the server's own Pattern judges when the
 * rules are tried, and that answer is shown under the rule.
 */
export function readRegex(pattern: string): RegexReading {
  const tokens: RegexToken[] = [];
  const open: number[] = [];
  const names: string[] = [];
  let groups = 0;
  let error: string | null = null;
  let quantifiable = false;
  const fail = (why: string) => {
    if (error === null) error = why;
  };
  let at = 0;
  while (at < pattern.length) {
    const rest = pattern.slice(at);
    const char = pattern[at];
    if (char === '\\') {
      if (at + 1 >= pattern.length) {
        tokens.push({ text: '\\', kind: 'error' });
        fail('A backslash at the end escapes nothing.');
        at += 1;
        continue;
      }
      const next = pattern[at + 1];
      const named = /^\\[kpP]\{[^}]*\}|^\\k<[^>]*>/.exec(rest)?.[0];
      const text = named ?? pattern.slice(at, at + 2);
      tokens.push({ text, kind: ANCHORS.has(next) ? 'anchor' : 'escape' });
      quantifiable = !ANCHORS.has(next);
      at += text.length;
      continue;
    }
    if (char === '[') {
      let end = at + 1;
      if (pattern[end] === '^') end += 1;
      if (pattern[end] === ']') end += 1;
      let depth = 1;
      while (end < pattern.length && depth > 0) {
        if (pattern[end] === '\\') end += 2;
        else {
          if (pattern[end] === '[') depth += 1;
          if (pattern[end] === ']') depth -= 1;
          end += 1;
        }
      }
      if (depth > 0) {
        tokens.push({ text: pattern.slice(at), kind: 'error' });
        fail('A character class [ is never closed.');
        break;
      }
      tokens.push({ text: pattern.slice(at, end), kind: 'class' });
      quantifiable = true;
      at = end;
      continue;
    }
    if (char === '(') {
      const head = /^\((?:\?(?:<([A-Za-z][A-Za-z0-9]*)>|[:=!>]|<[=!]|[a-zA-Z-]*:?))?/.exec(rest)?.[0] ?? '(';
      const name = /^\(\?<([A-Za-z][A-Za-z0-9]*)>/.exec(head)?.[1];
      if (head === '(' || name !== undefined) groups += 1;
      if (name !== undefined) names.push(name);
      // An inline flag group, (?i), closes at once and opens nothing.
      if (/^\(\?[a-zA-Z-]+$/.test(head) && pattern[at + head.length] === ')') {
        tokens.push({ text: `${head})`, kind: 'group', depth: open.length });
        at += head.length + 1;
        continue;
      }
      tokens.push({ text: head, kind: 'group', depth: open.length });
      open.push(tokens.length - 1);
      quantifiable = false;
      at += head.length;
      continue;
    }
    if (char === ')') {
      if (open.length === 0) {
        tokens.push({ text: ')', kind: 'error' });
        fail('A ) closes a group that was never opened.');
      } else {
        open.pop();
        tokens.push({ text: ')', kind: 'group', depth: open.length });
      }
      quantifiable = true;
      at += 1;
      continue;
    }
    const quantifier = QUANTIFIER.exec(rest)?.[0];
    if (quantifier !== undefined) {
      if (!quantifiable) {
        tokens.push({ text: quantifier, kind: 'error' });
        fail(`${quantifier} repeats nothing.`);
      } else tokens.push({ text: quantifier, kind: 'quantifier' });
      quantifiable = false;
      at += quantifier.length;
      continue;
    }
    if (char === '^' || char === '$') {
      tokens.push({ text: char, kind: 'anchor' });
      quantifiable = false;
    } else if (char === '|') {
      tokens.push({ text: char, kind: 'alternation' });
      quantifiable = false;
    } else if (char === '.') {
      tokens.push({ text: char, kind: 'dot' });
      quantifiable = true;
    } else {
      const last = tokens[tokens.length - 1];
      if (last?.kind === 'literal') last.text += char;
      else tokens.push({ text: char, kind: 'literal' });
      quantifiable = true;
    }
    at += 1;
  }
  if (open.length > 0) {
    for (const index of open) tokens[index] = { ...tokens[index], kind: 'error' };
    fail(open.length === 1 ? 'A ( is never closed.' : `${open.length} groups are never closed.`);
  }
  return { tokens, groups, names, error };
}

/**
 * Reads a replacement - `$1`, `${team}` - against the pattern it fills from,
 * marking a reference to a group the pattern does not have.
 */
export function readTemplate(template: string, against: RegexReading): RegexReading {
  const tokens: RegexToken[] = [];
  let error: string | null = null;
  const reference = /\$(\d+)|\$\{([A-Za-z][A-Za-z0-9]*)\}/g;
  let from = 0;
  for (const found of template.matchAll(reference)) {
    const at = found.index ?? 0;
    if (at > from) tokens.push({ text: template.slice(from, at), kind: 'literal' });
    const known = found[1] !== undefined ? Number(found[1]) <= against.groups : against.names.includes(found[2]);
    tokens.push({ text: found[0], kind: known ? 'reference' : 'error' });
    if (!known && error === null) error = `The pattern has no group ${found[0]}.`;
    from = at + found[0].length;
  }
  if (from < template.length) tokens.push({ text: template.slice(from), kind: 'literal' });
  return { tokens, groups: 0, names: [], error };
}

/** A reading drawn as coloured text, for where a pattern is shown rather than edited. */
export function RegexText({ reading, className }: { reading: RegexReading; className?: string }) {
  return (
    <span className={className}>
      {reading.tokens.map((token, index) => (
        <span key={index} className={styles[token.kind]} data-depth={token.depth === undefined ? undefined : token.depth % 3}>
          {token.text}
        </span>
      ))}
    </span>
  );
}

export interface RegexFieldProps {
  value: string;
  onChange: (value: string) => void;
  reading: RegexReading;
  ariaLabel: string;
  placeholder?: string;
  testId?: string;
}

/**
 * A one-line input whose text is drawn coloured beneath it: the input's own
 * text is transparent and its caret is not, so what is typed into is a plain
 * input - selection, undo, paste - and what is seen is the reading.
 */
export function RegexField({ value, onChange, reading, ariaLabel, placeholder, testId }: RegexFieldProps) {
  const layer = useRef<HTMLDivElement>(null);
  const drawn: ReactNode[] = reading.tokens.map((token, index) => (
    <span key={index} className={styles[token.kind]} data-depth={token.depth === undefined ? undefined : token.depth % 3}>
      {token.text}
    </span>
  ));
  return (
    <div className={reading.error === null ? styles.field : `${styles.field} ${styles.invalid}`}>
      <div ref={layer} className={styles.layer} aria-hidden="true">
        {drawn}
      </div>
      <input
        className={styles.input}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        aria-label={ariaLabel}
        aria-invalid={reading.error !== null}
        data-testid={testId}
        onChange={(event) => onChange(event.target.value)}
        onScroll={(event) => {
          if (layer.current !== null) layer.current.scrollLeft = event.currentTarget.scrollLeft;
        }}
      />
    </div>
  );
}
