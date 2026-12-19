import type { RecipeParameterKind } from '../../api/recipes';

/**
 * What the recipe editor reads in a recipe's text: where a parameter is being
 * written, for completion, and what is wrong with the ones written, for the
 * line under the editor.
 *
 * The spelling is the server's - `RecipeVariables.PLACEHOLDER`, `{{param:name}}`
 * or the older `{{var:name}}` - and only text that starts like one is read as
 * one: a recipe is full of other people's braces, `docker ps --format
 * '{{.Names}}'` among them, and none of those is this one's business.
 */

/** A parameter the text may name: declared here or up the chain, and how it is given. */
export interface KnownParameter {
  name: string;
  kind: RecipeParameterKind;
  label: string | null;
}

export interface RecipeTextProblem {
  /** 1-based. */
  line: number;
  /** Error: it will not be filled as written. Warning: it works, but probably not as meant. */
  severity: 'error' | 'warning';
  message: string;
  /** Where it is in the text, for a press to go to. */
  start: number;
  end: number;
  /** The text it is about, as written: what the problem is shown by, since a wrapped line has no number to count. */
  text: string;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PLACEHOLDER = /\{\{\s*(?:var|param):\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/y;
/** Something that starts as a parameter does, closed or not. */
const OPENING = /\{\{\s*(?:var|params?)\b/g;

/** The environment variable a secret parameter is read as: the server's `RecipeVariables.envName`. */
export function envName(name: string): string {
  return name.toUpperCase();
}

function lineOf(text: string, at: number): number {
  let line = 1;
  for (let index = 0; index < at && index < text.length; index += 1) if (text.charCodeAt(index) === 10) line += 1;
  return line;
}

export function recipeTextProblems(text: string, known: KnownParameter[]): RecipeTextProblem[] {
  return problemsOf(text, known).map((one) => ({ ...one, text: text.slice(one.start, one.end) }));
}

function problemsOf(text: string, known: KnownParameter[]): Omit<RecipeTextProblem, 'text'>[] {
  const byName = new Map(known.map((one) => [one.name, one]));
  const problems: Omit<RecipeTextProblem, 'text'>[] = [];
  OPENING.lastIndex = 0;
  for (let found = OPENING.exec(text); found !== null; found = OPENING.exec(text)) {
    const start = found.index;
    PLACEHOLDER.lastIndex = start;
    const whole = PLACEHOLDER.exec(text);
    const line = lineOf(text, start);
    if (whole === null) {
      // As far as the line goes: a placeholder never spans two.
      const lineEnd = text.indexOf('\n', start);
      const rest = text.slice(start, lineEnd === -1 ? text.length : lineEnd);
      const close = rest.indexOf('}}');
      const written = close === -1 ? rest : rest.slice(0, close + 2);
      const inner = written.replace(/^\{\{\s*/, '').replace(/\s*\}\}$/, '');
      const name = inner.replace(/^(?:var|params?)\s*:?\s*/, '');
      const message =
        close === -1
          ? `${written.trim()} is not closed: write {{param:name}}.`
          : /^params\b/.test(inner)
            ? `${written} - it is {{param:name}}, without the s.`
            : !inner.includes(':')
              ? `${written} has no colon: write {{param:name}}.`
              : name === ''
                ? `${written} names no parameter.`
                : !NAME.test(name)
                  ? `${written}: a parameter's name is letters, digits and _, starting with a letter or _.`
                  : `${written} is not how a parameter is written: {{param:name}}.`;
      problems.push({ line, severity: 'error', message, start, end: start + written.length });
      OPENING.lastIndex = start + Math.max(written.length, 2);
      continue;
    }
    const name = whole[1];
    const end = start + whole[0].length;
    const declared = byName.get(name);
    if (declared === undefined) {
      problems.push({
        line,
        severity: 'warning',
        message: `${name} is not one of this recipe's parameters, so it has no label and every agent is asked for it. Add it under Parameters.`,
        start,
        end,
      });
    } else if (declared.kind === 'SECRET') {
      problems.push({
        line,
        severity: 'warning',
        message: `${name} is a secret, and a secret is never written into the text: write $${envName(name)}, the environment variable it is set as.`,
        start,
        end,
      });
    }
    OPENING.lastIndex = end;
  }
  return problems;
}

/** What is being written at the caret: where it began, and the part of a name typed so far. */
export interface Completing {
  from: number;
  typed: string;
}

/** A parameter being written just before [caret] - `{{`, `{{param:`, `{{param:gi` - or null. */
export function completingAt(text: string, caret: number): Completing | null {
  const before = text.slice(Math.max(0, caret - 80), caret);
  const found = /\{\{\s*(?:(?:param|var):\s*)?([A-Za-z0-9_]*)$/.exec(before);
  if (found === null) return null;
  return { from: caret - found[0].length, typed: found[1] };
}

/** What a choice puts in the text: a placeholder, or the environment variable a secret is read as. */
export function written(parameter: KnownParameter): string {
  return parameter.kind === 'SECRET' ? `$${envName(parameter.name)}` : `{{param:${parameter.name}}}`;
}

/** The parameters to offer for [typed], those starting with it first. */
export function offered(known: KnownParameter[], typed: string): KnownParameter[] {
  const needle = typed.toLowerCase();
  const matching = known.filter((one) => one.name.toLowerCase().includes(needle));
  return matching.sort((a, b) => Number(!a.name.toLowerCase().startsWith(needle)) - Number(!b.name.toLowerCase().startsWith(needle)) || a.name.localeCompare(b.name));
}

/**
 * Where the caret of [area] is drawn, relative to the area's box: a copy of
 * its text up to the caret in a hidden element styled like it, ended by a
 * marker whose place is read. A textarea says where its caret is in
 * characters and nowhere else.
 */
export function caretPoint(area: HTMLTextAreaElement, at: number): { top: number; left: number; height: number } {
  const copy = document.createElement('div');
  const style = window.getComputedStyle(area);
  for (const property of [
    'boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth',
    'borderBottomWidth', 'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight',
    'textTransform', 'wordSpacing', 'tabSize', 'whiteSpace', 'wordWrap', 'overflowWrap', 'wordBreak',
  ] as const) {
    copy.style[property] = style[property];
  }
  copy.style.position = 'absolute';
  copy.style.visibility = 'hidden';
  copy.style.top = '0';
  copy.style.left = '-9999px';
  copy.style.overflow = 'hidden';
  if (style.whiteSpace === 'normal') copy.style.whiteSpace = 'pre-wrap';
  copy.textContent = area.value.slice(0, at);
  const marker = document.createElement('span');
  marker.textContent = '​';
  copy.appendChild(marker);
  document.body.appendChild(copy);
  const height = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4;
  const point = { top: marker.offsetTop - area.scrollTop, left: marker.offsetLeft - area.scrollLeft, height };
  copy.remove();
  return point;
}

const MARKED = /\{\{\s*(?:var|param):\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}|\$([A-Z_][A-Z0-9_]*)\b/g;
/** Stand-ins for a parameter while Markdown is read: characters no text holds, and none Markdown reads. */
const HEAD = '\uE000';
const BODY = '\uE001';
const STAND_IN = /\uE000\uE001*/g;

/**
 * Colours the parameters in a recipe's text, as [highlight] colours the rest:
 * a `{{param:name}}` the recipe knows, and a secret's `$NAME`, in one colour,
 * a `{{param:name}}` it does not know in another. The parameters are stood in
 * for while [highlight] reads the text - their underscores would otherwise be
 * read as italics and split them - and put back, wrapped, afterwards. Each
 * stand-in is as long as what it stands for, so the coloured copy keeps lying
 * exactly under the textarea.
 */
export function highlightRecipe(
  source: string,
  known: KnownParameter[],
  highlight: (text: string) => string,
  classes: { known: string; unknown: string; problem?: string },
  /** Where each problem starts: a placeholder starting at one is underlined where it stands, not only listed under the text. */
  problemStarts: ReadonlySet<number> = new Set(),
): string {
  const names = new Set(known.map((one) => one.name));
  const secrets = new Set(known.filter((one) => one.kind === 'SECRET').map((one) => envName(one.name)));
  const found: { text: string; known: boolean; problem: boolean }[] = [];
  const masked = source.replace(MARKED, (text: string, name: string | undefined, env: string | undefined, at: number) => {
    if (env !== undefined && !secrets.has(env)) return text;
    found.push({ text, known: env !== undefined || names.has(name ?? ''), problem: problemStarts.has(at) });
    return HEAD + BODY.repeat(text.length - 1);
  });
  let next = 0;
  return highlight(masked).replace(STAND_IN, () => {
    const one = found[next++];
    if (one === undefined) return '';
    const escaped = one.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const kind = one.known ? classes.known : classes.unknown;
    return `<span class="${one.problem && classes.problem ? `${kind} ${classes.problem}` : kind}">${escaped}</span>`;
  });
}
