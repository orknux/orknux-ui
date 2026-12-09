import type { CSSProperties } from 'react';

import { cellAt, cellName, columnIndex, columnName } from '../../api/sheets';
import { TABLE_STYLES } from '../../api/sheets';
import type { BorderSide, CellFormat, SheetTab, SheetTable, Workbook } from '../../api/sheets';

/** A cell, by its column and row, both from 0. */
export type Cell = { column: number; row: number };

/** A block of cells, corner to corner, either way round. */
export type Range = { anchor: Cell; focus: Cell };

/** How wide a column is before anybody resizes it, and how narrow it may go. */
export const COLUMN_WIDTH = 100;
export const COLUMN_LEAST = 24;
export const COLUMN_MOST = 1200;
export const ROW_HEIGHT = 24;

/** The block a range covers, top left to bottom right. */
export function boundsOf(range: Range): { left: number; top: number; right: number; bottom: number } {
  return {
    left: Math.min(range.anchor.column, range.focus.column),
    right: Math.max(range.anchor.column, range.focus.column),
    top: Math.min(range.anchor.row, range.focus.row),
    bottom: Math.max(range.anchor.row, range.focus.row),
  };
}

/** How far the filled cells of a tab reach: the last column and row anything is in, or -1 where it is empty. */
export function extentOf(tab: SheetTab): { columns: number; rows: number } {
  let columns = -1;
  let rows = -1;
  for (const address of Object.keys(tab.cells)) {
    const at = cellAt(address);
    if (at === null) continue;
    columns = Math.max(columns, at.column);
    rows = Math.max(rows, at.row);
  }
  return { columns, rows };
}

/** A tab with some cells written: an empty text takes a cell away. */
export function withCells(workbook: Workbook, tab: number, written: Record<string, string>): Workbook {
  return {
    tabs: workbook.tabs.map((one, at) => {
      if (at !== tab) return one;
      const cells = { ...one.cells };
      for (const [address, text] of Object.entries(written)) {
        if (text === '') delete cells[address];
        else cells[address] = text;
      }
      return { ...one, cells };
    }),
  };
}

// -- Formatting -------------------------------------------------------------

/** A change to a cell's formatting: a key given a value sets it, a key given null takes it away, a key left out stays. */
export type FormatPatch = { [K in keyof CellFormat]?: CellFormat[K] | null };

/** The keys of a format, in the order the server writes them, so a format sent and a format read back are the same text. */
const FORMAT_KEYS: (keyof CellFormat)[] = [
  'bold',
  'italic',
  'underline',
  'strike',
  'color',
  'fill',
  'align',
  'wrap',
  'number',
  'decimals',
  'currency',
  'border',
  'borderColor',
  'ungrouped',
];

/** A format with what it does not set left out, in the server's order; null where it sets nothing. */
export function cleanFormat(format: FormatPatch | undefined): CellFormat | null {
  if (format === undefined) return null;
  const kept: Record<string, unknown> = {};
  for (const key of FORMAT_KEYS) {
    const value = format[key];
    if (value === undefined || value === null || value === false) continue;
    if (Array.isArray(value)) {
      // A border is kept in one order of its sides, as the server keeps it, and none is no entry.
      const sides = BORDER_SIDES.filter((side) => (value as string[]).includes(side));
      if (sides.length > 0) kept[key] = sides;
      continue;
    }
    kept[key] = value;
  }
  return Object.keys(kept).length === 0 ? null : (kept as CellFormat);
}

/** A cell's sides, in the order a border is kept in. */
export const BORDER_SIDES: BorderSide[] = ['top', 'right', 'bottom', 'left'];

/** What the border picker offers: each draws over the selection as a spreadsheet's does. */
export type BorderChoice = 'all' | 'outer' | 'top' | 'bottom' | 'left' | 'right' | 'none';

/**
 * The selection's cells with [choice] drawn over their borders: all gives every
 * cell all four sides, outer the block's edge cells their outer sides, a side
 * that side of the block's edge cells, and none takes every side away. What a
 * cell had on its other sides is kept, so an outline drawn round a ruled table
 * leaves its inner lines alone.
 */
export function borderBlock(tab: SheetTab, range: Range, choice: BorderChoice, off = false): Record<string, CellFormat | null> {
  const block = boundsOf(range);
  const written: Record<string, CellFormat | null> = {};
  for (let row = block.top; row <= block.bottom; row++) {
    for (let column = block.left; column <= block.right; column++) {
      const address = cellName(column, row);
      const had = tab.formats?.[address];
      const edges: BorderSide[] = [];
      if (row === block.top) edges.push('top');
      if (column === block.right) edges.push('right');
      if (row === block.bottom) edges.push('bottom');
      if (column === block.left) edges.push('left');
      const adding: BorderSide[] =
        choice === 'all' ? BORDER_SIDES : choice === 'outer' ? edges : choice === 'none' ? [] : edges.filter((side) => side === choice);
      // Off takes the chosen lines away again - a border button pressed a second time - and leaves the rest.
      const kept = had?.border ?? [];
      const sides =
        choice === 'none' ? [] : off ? kept.filter((side) => !adding.includes(side)) : BORDER_SIDES.filter((side) => adding.includes(side) || kept.includes(side));
      written[address] = patchFormat(had, { border: sides.length > 0 ? sides : null, ...(choice === 'none' ? { borderColor: null } : {}) });
    }
  }
  return written;
}

/** [format] with [patch] applied. */
export function patchFormat(format: CellFormat | undefined, patch: FormatPatch): CellFormat | null {
  return cleanFormat({ ...(format ?? {}), ...patch });
}

/** A tab with some cells' formatting set: null takes a cell's formatting away. */
export function withFormats(workbook: Workbook, tab: number, written: Record<string, CellFormat | null>): Workbook {
  return {
    tabs: workbook.tabs.map((one, at) => {
      if (at !== tab) return one;
      const formats = { ...(one.formats ?? {}) };
      for (const [address, format] of Object.entries(written)) {
        const clean = cleanFormat(format ?? undefined);
        if (clean === null) delete formats[address];
        else formats[address] = clean;
      }
      return { ...one, formats };
    }),
  };
}

/** Every cell of a block given [patch] over what it has; what writing it would change, by address. */
export function formatBlock(tab: SheetTab, range: Range, patch: FormatPatch | null): Record<string, CellFormat | null> {
  const block = boundsOf(range);
  const written: Record<string, CellFormat | null> = {};
  for (let row = block.top; row <= block.bottom; row++) {
    for (let column = block.left; column <= block.right; column++) {
      const address = cellName(column, row);
      written[address] = patch === null ? null : patchFormat(tab.formats?.[address], patch);
    }
  }
  return written;
}

/** Whether two formats draw a cell the same; absent is the same as nothing set. */
export function sameFormat(a: CellFormat | null | undefined, b: CellFormat | null | undefined): boolean {
  return JSON.stringify(cleanFormat(a ?? undefined)) === JSON.stringify(cleanFormat(b ?? undefined));
}

/**
 * The words drawn dark on a light fill and light on a dark one, where the format
 * names no colour of its own. Not tokens: they are read against the sheet's own
 * fill, which is the same in either theme, not against the interface.
 */
const INK_ON_LIGHT = '#1f1f23';
const INK_ON_DARK = '#f5f5f7';

function lightness(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * How a cell's format is drawn. A fill is the sheet's own colour in either
 * theme, so words on it with no colour of their own are drawn in whichever ink
 * reads on it, rather than in the theme's - pale words on a pale yellow, in the
 * dark theme, would be words nobody could read.
 */
export function cellStyleOf(format: CellFormat | undefined): CSSProperties {
  if (format === undefined) return {};
  const style: CSSProperties = {};
  if (format.bold === true) style.fontWeight = 700;
  if (format.italic === true) style.fontStyle = 'italic';
  const lines = [format.underline === true ? 'underline' : '', format.strike === true ? 'line-through' : ''].filter((one) => one !== '');
  if (lines.length > 0) style.textDecoration = lines.join(' ');
  if (format.fill !== undefined) style.background = format.fill;
  if (format.color !== undefined) style.color = format.color;
  else if (format.fill !== undefined) style.color = lightness(format.fill) > 0.55 ? INK_ON_LIGHT : INK_ON_DARK;
  if (format.align !== undefined) style.textAlign = format.align;
  if (format.border !== undefined && format.border.length > 0) {
    // The sheet's own colour where one was chosen; otherwise whichever ink the words are drawn in.
    const ink = format.borderColor ?? format.color ?? (format.fill !== undefined ? (style.color as string) : 'var(--color-text-primary)');
    const line = `1px solid ${ink}`;
    if (format.border.includes('top')) style.borderTop = line;
    if (format.border.includes('right')) style.borderRight = line;
    if (format.border.includes('bottom')) style.borderBottom = line;
    if (format.border.includes('left')) style.borderLeft = line;
  }
  if (format.wrap === true) {
    style.whiteSpace = 'normal';
    style.overflowWrap = 'anywhere';
    style.textOverflow = 'clip';
    style.lineHeight = 1.25;
  }
  return style;
}

/** Every cell of a block, by address, set to the same text. */
export function blockOf(range: Range, text: string): Record<string, string> {
  const block = boundsOf(range);
  const written: Record<string, string> = {};
  for (let row = block.top; row <= block.bottom; row++) {
    for (let column = block.left; column <= block.right; column++) written[cellName(column, row)] = text;
  }
  return written;
}

/**
 * Text copied from a spreadsheet: rows on lines, cells split by tabs, a cell
 * holding either in double quotes - what Excel, LibreOffice and Google Sheets
 * all put on the clipboard. A last empty line is the end of the last row.
 */
export function readTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let at = 0; at < text.length; at++) {
    const letter = text[at];
    if (quoted) {
      if (letter === '"' && text[at + 1] === '"') {
        cell += '"';
        at++;
      } else if (letter === '"') quoted = false;
      else cell += letter;
      continue;
    }
    if (letter === '"' && cell === '') quoted = true;
    else if (letter === '\t') {
      row.push(cell);
      cell = '';
    } else if (letter === '\n' || letter === '\r') {
      if (letter === '\r' && text[at + 1] === '\n') at++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += letter;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Rows of cells as the clipboard carries them, quoted where a cell holds a tab, a line or a quote. */
export function writeTsv(rows: string[][]): string {
  return rows
    .map((row) => row.map((cell) => (/[\t\n\r"]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join('\t'))
    .join('\n');
}

/**
 * Two people's changes to one workbook, put together: [mine] made from [base]
 * while somebody saved [theirs]. A cell I changed keeps mine and every other
 * cell is theirs, tab by tab, matched by name. Where I added, removed or renamed
 * a tab, my list of tabs stands, carrying their cell changes on the tabs it kept.
 */
export function mergeWorkbooks(base: Workbook, mine: Workbook, theirs: Workbook): Workbook {
  const names = (workbook: Workbook) => workbook.tabs.map((tab) => tab.name).join('\u0000');
  const reshaped = names(mine) !== names(base);
  const frame = reshaped ? mine : theirs;
  return {
    tabs: frame.tabs.map((tab) => {
      const was = base.tabs.find((one) => one.name === tab.name);
      const mineTab = mine.tabs.find((one) => one.name === tab.name);
      const theirTab = theirs.tabs.find((one) => one.name === tab.name);
      if (was === undefined || mineTab === undefined || theirTab === undefined) return mineTab ?? theirTab ?? tab;
      const cells = { ...theirTab.cells };
      const addresses = new Set([...Object.keys(was.cells), ...Object.keys(mineTab.cells)]);
      for (const address of addresses) {
        if (was.cells[address] === mineTab.cells[address]) continue;
        const written = mineTab.cells[address];
        if (written === undefined) delete cells[address];
        else cells[address] = written;
      }
      const widths = { ...(theirTab.widths ?? {}) };
      for (const [column, width] of Object.entries(mineTab.widths ?? {})) {
        if (was.widths?.[column] !== width) widths[column] = width;
      }
      const formats = { ...(theirTab.formats ?? {}) };
      const formatted = new Set([...Object.keys(was.formats ?? {}), ...Object.keys(mineTab.formats ?? {})]);
      for (const address of formatted) {
        const mineFormat = mineTab.formats?.[address];
        if (sameFormat(was.formats?.[address], mineFormat)) continue;
        if (mineFormat === undefined) delete formats[address];
        else formats[address] = mineFormat;
      }
      // A table or a freeze is one thing: mine where I changed it, else theirs.
      const tables = JSON.stringify(was.tables ?? []) !== JSON.stringify(mineTab.tables ?? []) ? mineTab.tables : theirTab.tables;
      const freeze = JSON.stringify(was.freeze ?? null) !== JSON.stringify(mineTab.freeze ?? null) ? mineTab.freeze : theirTab.freeze;
      return {
        name: tab.name,
        cells,
        widths,
        formats,
        ...(tables !== undefined && tables.length > 0 ? { tables } : {}),
        ...(freeze !== undefined ? { freeze } : {}),
      };
    }),
  };
}

/** A name for a new tab that no tab has yet: Sheet2, Sheet3, ... */
export function freshTabName(workbook: Workbook): string {
  const taken = new Set(workbook.tabs.map((tab) => tab.name.toLowerCase()));
  for (let at = workbook.tabs.length + 1; ; at++) {
    const name = `Sheet${at}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** Whether what was typed reads as a number, so it is drawn to the right before the server has said. */
export function looksNumeric(text: string): boolean {
  return /^[-+]?(\d+([.,]\d*)?|[.,]\d+)([eE][-+]?\d+)?%?$/.test(text.trim());
}

/** A block of this tab a formula reads, in the order it names them. */
export type FormulaRef = { left: number; top: number; right: number; bottom: number };

const REFERENCE =
  /"[^"]*"|(?<![A-Za-z0-9_.$])((?:'[^']+'|[A-Za-z0-9_.]+)!)?\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?(?![A-Za-z0-9_(.])/g;

/**
 * What a formula being typed reads on this tab. Text in quotes is passed over, a
 * name followed by a bracket is a function (LOG10), and one naming another tab
 * is left out, as it is not on the grid in front of the person.
 */
export function formulaRefs(text: string): FormulaRef[] {
  if (!text.startsWith('=')) return [];
  const found: FormulaRef[] = [];
  for (const match of text.matchAll(REFERENCE)) {
    if (match[2] === undefined || match[1] !== undefined || Number(match[3]) < 1) continue;
    const first = { column: columnIndex(match[2].toUpperCase()), row: Number(match[3]) - 1 };
    const last = match[4] === undefined
      ? first
      : { column: columnIndex(match[4].toUpperCase()), row: Number(match[5]) - 1 };
    found.push(boundsOf({ anchor: first, focus: last }));
  }
  return found;
}

function inQuotes(before: string): boolean {
  return (before.match(/"/g)?.length ?? 0) % 2 === 1;
}

/** The start of a function's name being typed at the caret, and what is typed so far. */
export function functionWordAt(text: string, caret: number): { start: number; word: string } | null {
  if (!text.startsWith('=')) return null;
  const before = text.slice(0, caret);
  if (inQuotes(before)) return null;
  const match = /(?<![A-Za-z0-9_.$!'])[A-Za-z][A-Za-z0-9_.]*$/.exec(before);
  return match === null ? null : { start: match.index, word: match[0] };
}

/** Whether the caret is where a formula expects a value, so an arrow key picks a cell. */
export function expectsReference(text: string, caret: number): boolean {
  if (!text.startsWith('=')) return false;
  const before = text.slice(0, caret);
  return !inQuotes(before) && /[=(,;+\-*/^&<>:]\s*$/.test(before);
}

const CELL_IN_FORMULA = /"[^"]*"|(?<![A-Za-z0-9_.$])(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(.])/g;

/**
 * A formula moved by so many columns and rows, as a spreadsheet moves one: a
 * name follows, a part held with $ stays, and one pushed off the sheet is #REF!.
 */
export function shiftFormula(text: string, columns: number, rows: number): string {
  if (!text.startsWith('=')) return text;
  return text.replace(CELL_IN_FORMULA, (whole, heldColumn, letters, heldRow, digits) => {
    if (letters === undefined) return whole;
    const column = columnIndex(letters) + (heldColumn === '$' ? 0 : columns);
    const row = Number(digits) + (heldRow === '$' ? 0 : rows);
    if (column < 0 || row < 1) return '#REF!';
    return `${heldColumn}${columnName(column)}${heldRow}${row}`;
  });
}

const PLAIN_NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)$/;
const NUMBERED_TEXT = /^(.*?)(\d+)$/s;

/** A number without the tail adding decimals leaves on it: 0.1 + 0.2 is written 0.3. */
const tidy = (value: number) => String(Number(value.toPrecision(12)));

/**
 * What one lane of a dragged block holds [offset] cells from its first cell,
 * going on past its end or back before its start.
 *
 * Two or more numbers go on by their step, one lone number counts up from itself,
 * and text ending in a number counts on from it. Unlike Excel, whose lone number
 * is copied: a column of the same number is rarely what a drag was for. [flipped]
 * is Ctrl held, and copies instead. Anything else repeats, a formula moved along
 * with it.
 */
function filled(lane: string[], offset: number, flipped: boolean, across: boolean): string {
  const count = lane.length;
  if (lane.every((one) => PLAIN_NUMBER.test(one.trim()))) {
    const numbers = lane.map(Number);
    if (!flipped) {
      const step = count === 1 ? 1 : (numbers[count - 1] - numbers[0]) / (count - 1);
      return tidy(numbers[0] + step * offset);
    }
  } else if (!flipped) {
    const parts = lane.map((one) => (one.startsWith('=') ? null : NUMBERED_TEXT.exec(one)));
    if (parts.every((part) => part !== null && part[1] === parts[0]?.[1])) {
      const values = parts.map((part) => Number(part?.[2]));
      const step = count === 1 ? 1 : (values[count - 1] - values[0]) / (count - 1);
      if (Number.isInteger(step)) {
        const value = Math.max(0, values[0] + step * offset);
        return `${parts[0]?.[1] ?? ''}${String(value).padStart(parts[0]?.[2].length ?? 0, '0')}`;
      }
    }
  }
  const at = ((offset % count) + count) % count;
  const moved = offset - at;
  return shiftFormula(lane[at], across ? moved : 0, across ? 0 : moved);
}

/**
 * What dragging [source]'s corner out to [target] writes: every cell of the
 * target outside the source, lane by lane along the way it was dragged. An empty
 * source cell repeats as empty, so it clears what it is dragged over, as in Excel.
 */
export function fillCells(
  read: (column: number, row: number) => string,
  source: FormulaRef,
  target: FormulaRef,
  flipped: boolean,
): Record<string, string> {
  const written: Record<string, string> = {};
  const across = target.left < source.left || target.right > source.right;
  const lanes = across ? [source.top, source.bottom] : [source.left, source.right];
  const along = across ? [source.left, source.right] : [source.top, source.bottom];
  const reach = across ? [target.left, target.right] : [target.top, target.bottom];
  for (let lane = lanes[0]; lane <= lanes[1]; lane++) {
    const held: string[] = [];
    for (let at = along[0]; at <= along[1]; at++) held.push(across ? read(at, lane) : read(lane, at));
    for (let at = reach[0]; at <= reach[1]; at++) {
      if (at >= along[0] && at <= along[1]) continue;
      const value = filled(held, at - along[0], flipped, across);
      written[across ? cellName(at, lane) : cellName(lane, at)] = value;
    }
  }
  return written;
}

/**
 * The formatting a drag of [source]'s corner out to [target] carries: each
 * cell takes the format of the source cell its lane repeats, as in a
 * spreadsheet - a bold header dragged across stays bold, a currency column
 * dragged down stays currency - and a source cell with none clears it.
 */
export function fillFormats(
  read: (column: number, row: number) => CellFormat | undefined,
  source: FormulaRef,
  target: FormulaRef,
): Record<string, CellFormat | null> {
  const written: Record<string, CellFormat | null> = {};
  const across = target.left < source.left || target.right > source.right;
  const lanes = across ? [source.top, source.bottom] : [source.left, source.right];
  const along = across ? [source.left, source.right] : [source.top, source.bottom];
  const reach = across ? [target.left, target.right] : [target.top, target.bottom];
  const count = along[1] - along[0] + 1;
  for (let lane = lanes[0]; lane <= lanes[1]; lane++) {
    for (let at = reach[0]; at <= reach[1]; at++) {
      if (at >= along[0] && at <= along[1]) continue;
      const from = along[0] + ((((at - along[0]) % count) + count) % count);
      const format = across ? read(from, lane) : read(lane, from);
      written[across ? cellName(at, lane) : cellName(lane, at)] = format ?? null;
    }
  }
  return written;
}

/** The block a drag of [source]'s corner to [cell] covers: out one way only, the longer. Null while still inside it. */
export function fillTarget(source: FormulaRef, cell: Cell): FormulaRef | null {
  const down = cell.row - source.bottom;
  const up = source.top - cell.row;
  const right = cell.column - source.right;
  const left = source.left - cell.column;
  const most = Math.max(down, up, right, left);
  if (most <= 0) return null;
  if (most === down) return { ...source, bottom: cell.row };
  if (most === up) return { ...source, top: cell.row };
  if (most === right) return { ...source, right: cell.column };
  return { ...source, left: cell.column };
}

// -- A number as its format writes it -------------------------------------------

/** The symbols written before the amount, as the server writes them; every other one goes after it. */
const CURRENCY_BEFORE = ['$', '£', '€', '¥', 'US$', 'A$', 'C$'];

/** [value] with [places] after the point and a comma between thousands, in the one locale the server writes in. */
function grouped(value: number, places: number, grouping = true): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places, useGrouping: grouping });
}

/**
 * A number as its cell's format writes it, worked out here rather than waited
 * for: the server writes it the same way, but only once it has been asked, so
 * a cell formatted a moment ago was drawn as the bare number until the answer
 * came. Null for General, which only the server's answer says how to write.
 */
export function numberShown(value: number, format: CellFormat | undefined): string | null {
  if (format?.number === undefined || !Number.isFinite(value)) return null;
  const places = format.decimals ?? (format.number === 'percent' ? 0 : 2);
  switch (format.number) {
    case 'number':
      return grouped(value, places, format.ungrouped !== true);
    case 'percent':
      return `${grouped(value * 100, places).replace(/,/g, '')}%`;
    case 'currency': {
      const symbol = format.currency ?? '$';
      const amount = grouped(Math.abs(value), places, format.ungrouped !== true);
      const sign = value < 0 ? '-' : '';
      return CURRENCY_BEFORE.includes(symbol) ? `${sign}${symbol}${amount}` : `${sign}${amount} ${symbol}`;
    }
    case 'date': {
      // Excel's day count, from the last day of 1899; the fraction is the time of day, which yyyy-mm-dd leaves out.
      const day = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000);
      return Number.isNaN(day.getTime()) ? null : day.toISOString().slice(0, 10);
    }
    default:
      return null;
  }
}

/** Whether two formats write a number the same way. */
export function sameNumberFormat(a: CellFormat | undefined, b: CellFormat | undefined): boolean {
  return a?.number === b?.number && a?.decimals === b?.decimals && a?.currency === b?.currency && a?.ungrouped === b?.ungrouped;
}

// -- Tables -----------------------------------------------------------------------

/** A block of cells by its edges, columns and rows from 0. */
export type Bounds = { left: number; top: number; right: number; bottom: number };

/** `A1:F58` as its edges; null where it is not a block. */
export function boundsOfText(range: string): Bounds | null {
  const [a, b] = range.split(':');
  const first = a === undefined ? null : cellAt(a);
  const last = b === undefined ? null : cellAt(b);
  if (first === null || last === null) return null;
  return boundsOf({ anchor: first, focus: last });
}

export function rangeText(bounds: Bounds): string {
  return `${cellName(bounds.left, bounds.top)}:${cellName(bounds.right, bounds.bottom)}`;
}

/** A tab's tables with their edges worked out once, for drawing a frame of cells. */
export type PlacedTable = { table: SheetTable; bounds: Bounds };

export function placedTables(tab: SheetTab): PlacedTable[] {
  return (tab.tables ?? []).flatMap((table) => {
    const bounds = boundsOfText(table.range);
    return bounds === null ? [] : [{ table, bounds }];
  });
}

export function holds(bounds: Bounds, column: number, row: number): boolean {
  return column >= bounds.left && column <= bounds.right && row >= bounds.top && row <= bounds.bottom;
}

function crosses(a: Bounds, b: Bounds): boolean {
  return a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;
}

/** The table a cell is in, if any. */
export function tableAt(placed: PlacedTable[], column: number, row: number): PlacedTable | undefined {
  return placed.find((one) => holds(one.bounds, column, row));
}

/** The first table of [tab] a block would overlap, but for [except]. */
export function overlapping(tab: SheetTab, bounds: Bounds, except?: string): SheetTable | undefined {
  return placedTables(tab).find((one) => one.table.name !== except && crosses(one.bounds, bounds))?.table;
}

/**
 * The filled block round a cell, as Excel's Format as Table takes it from one
 * cell: grown a row or a column at a time while anything next to it, corners
 * included, holds something.
 */
export function regionAround(tab: SheetTab, cell: Cell): Bounds {
  const filled = new Set(Object.keys(tab.cells));
  const has = (column: number, row: number) => column >= 0 && row >= 0 && filled.has(cellName(column, row));
  const block = { left: cell.column, top: cell.row, right: cell.column, bottom: cell.row };
  for (let grown = true; grown; ) {
    grown = false;
    const across = (row: number) => {
      for (let column = block.left - 1; column <= block.right + 1; column++) if (has(column, row)) return true;
      return false;
    };
    const down = (column: number) => {
      for (let row = block.top - 1; row <= block.bottom + 1; row++) if (has(column, row)) return true;
      return false;
    };
    if (block.top > 0 && across(block.top - 1)) (block.top--, (grown = true));
    if (across(block.bottom + 1)) (block.bottom++, (grown = true));
    if (block.left > 0 && down(block.left - 1)) (block.left--, (grown = true));
    if (down(block.right + 1)) (block.right++, (grown = true));
  }
  return block;
}

/** A name for a new table that no table in the workbook has: Table1, Table2, ... */
export function freshTableName(workbook: Workbook): string {
  const taken = new Set(workbook.tabs.flatMap((tab) => (tab.tables ?? []).map((table) => table.name.toLowerCase())));
  for (let at = 1; ; at++) if (!taken.has(`table${at}`)) return `Table${at}`;
}

/** Why a table cannot be called [name], in Excel's rules, or null where it can. */
export function tableNameRefusal(name: string): string | null {
  if (name === '') return 'empty';
  if (name.length > 255) return 'long';
  if (!/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(name)) return 'shape';
  if (cellAt(name) !== null || /^([RrCc]|[Rr][0-9]*[Cc][0-9]*)$/.test(name)) return 'address';
  return null;
}

/** A tab with its tables replaced. */
export function withTables(workbook: Workbook, tab: number, tables: SheetTable[]): Workbook {
  return {
    tabs: workbook.tabs.map((one, at) => {
      if (at !== tab) return one;
      const { tables: _gone, ...rest } = one;
      return tables.length > 0 ? { ...rest, tables } : rest;
    }),
  };
}

/** A tab frozen at so many rows and columns; none at all where both are 0. */
export function withFreeze(workbook: Workbook, tab: number, rows: number, columns: number): Workbook {
  return {
    tabs: workbook.tabs.map((one, at) => {
      if (at !== tab) return one;
      const { freeze: _gone, ...rest } = one;
      return rows > 0 || columns > 0 ? { ...rest, freeze: { rows, columns } } : rest;
    }),
  };
}

/** Whether body row [row] of a table is shown by its filters, [shown] giving what a cell shows. */
export function rowShown(table: SheetTable, row: number, shown: (address: string) => string): boolean {
  return Object.entries(table.filters ?? {}).every(([letters, values]) => values.includes(shown(`${letters}${row + 1}`)));
}

/** Every row a tab's filters hide, in order. */
export function hiddenRowsOf(tab: SheetTab, shown: (address: string) => string): number[] {
  const hidden = new Set<number>();
  for (const { table, bounds } of placedTables(tab)) {
    if (Object.keys(table.filters ?? {}).length === 0) continue;
    for (let row = bounds.top + 1; row <= bounds.bottom; row++) if (!rowShown(table, row, shown)) hidden.add(row);
  }
  return [...hidden].sort((a, b) => a - b);
}

/**
 * The tables of a tab grown by what was just written, as Excel's are: a cell
 * filled in the row just under a table, within its columns, takes the table
 * down a row, and one in the column just right of it, within its rows, takes
 * it a column wider - again and again, so a block pasted under one is taken in
 * whole. A table that would grow over another stays as it is. Null where none grew.
 */
export function extendTables(tab: SheetTab, written: Record<string, string>): SheetTable[] | null {
  const filled = Object.entries(written)
    .filter(([, text]) => text !== '')
    .map(([address]) => cellAt(address))
    .filter((at): at is Cell => at !== null);
  if (filled.length === 0 || (tab.tables ?? []).length === 0) return null;
  let tables = tab.tables ?? [];
  let changed = false;
  for (let again = true; again; ) {
    again = false;
    tables = tables.map((table) => {
      const bounds = boundsOfText(table.range);
      if (bounds === null) return table;
      let grown: Bounds | null = null;
      if (filled.some((at) => at.row === bounds.bottom + 1 && at.column >= bounds.left && at.column <= bounds.right)) grown = { ...bounds, bottom: bounds.bottom + 1 };
      else if (filled.some((at) => at.column === bounds.right + 1 && at.row >= bounds.top && at.row <= bounds.bottom)) grown = { ...bounds, right: bounds.right + 1 };
      if (grown === null) return table;
      const next = grown;
      const others = tables.filter((one) => one.name !== table.name).map((one) => boundsOfText(one.range));
      if (others.some((one) => one !== null && crosses(one, next))) return table;
      again = true;
      changed = true;
      return { ...table, range: rangeText(next) };
    });
  }
  return changed ? tables : null;
}

/** What a cell is sorted by: a number as one, anything else as its text, and an empty cell as nothing. */
export type SortKey = number | string | null;

/**
 * A table's body sorted on one column, as cells and formats to write: every
 * row moved whole within the table's columns, its formulas moved with it so
 * each goes on reading its own row, and its formatting with it. Numbers come
 * before text, as a spreadsheet sorts them, and empty cells last either way.
 */
export function sortedBody(
  tab: SheetTab,
  bounds: Bounds,
  column: number,
  descending: boolean,
  keyOf: (address: string) => SortKey,
): { cells: Record<string, string>; formats: Record<string, CellFormat | null> } {
  const rows: number[] = [];
  for (let row = bounds.top + 1; row <= bounds.bottom; row++) rows.push(row);
  const rank = (key: SortKey) => (key === null ? 2 : typeof key === 'number' ? 0 : 1);
  const order = [...rows].sort((a, b) => {
    const ka = keyOf(cellName(column, a));
    const kb = keyOf(cellName(column, b));
    if (rank(ka) !== rank(kb)) return rank(ka) - rank(kb);
    if (ka === null || kb === null) return a - b;
    const by = typeof ka === 'number' && typeof kb === 'number' ? ka - kb : String(ka).localeCompare(String(kb), undefined, { sensitivity: 'base', numeric: true });
    return (descending ? -by : by) || a - b;
  });
  const cells: Record<string, string> = {};
  const formats: Record<string, CellFormat | null> = {};
  order.forEach((from, at) => {
    const to = rows[at];
    for (let lane = bounds.left; lane <= bounds.right; lane++) {
      const source = cellName(lane, from);
      const target = cellName(lane, to);
      cells[target] = shiftFormula(tab.cells[source] ?? '', 0, to - from);
      formats[target] = tab.formats?.[source] ?? null;
    }
  });
  return { cells, formats };
}

/** The colour of a table's look; the first where a stored one is not known here. */
export function tableColour(table: SheetTable): string {
  return (TABLE_STYLES.find((one) => one.style === table.style) ?? TABLE_STYLES[0]).colour;
}

/**
 * How a cell of a table is drawn, beneath whatever the cell's own format says:
 * the header in the style's colour, bold, in whichever ink reads on it, and
 * every other shown body row a tint of it. The tint is the colour seen through,
 * not a colour of its own, so it reads on the dark grid and on the light one.
 * [band] is the body row's place among those shown, so a filter does not leave
 * two tinted rows together.
 */
export function tableLook(table: SheetTable, bounds: Bounds, row: number, band: number): CSSProperties {
  const colour = tableColour(table);
  if (row === bounds.top) return { background: colour, color: lightness(colour) > 0.55 ? INK_ON_LIGHT : INK_ON_DARK, fontWeight: 700 };
  if (table.bandedRows && band % 2 === 0) return { background: `${colour}38` };
  return {};
}

/** The rows of a tab some of which are hidden: where each row is drawn, and which row is at a height. */
export class RowAxis {
  constructor(private readonly hidden: number[]) {}

  /** How many hidden rows come before [row]. */
  hiddenBefore(row: number): number {
    let low = 0;
    let high = this.hidden.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.hidden[middle] < row) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  isHidden(row: number): boolean {
    const at = this.hiddenBefore(row);
    return this.hidden[at] === row;
  }

  /** Where a row starts from the grid's top; a hidden row starts where the next shown one does. */
  top(row: number): number {
    return (row - this.hiddenBefore(row)) * ROW_HEIGHT;
  }

  /** The shown row at a height from the grid's top. */
  rowAt(y: number): number {
    let row = Math.max(0, Math.floor(y / ROW_HEIGHT));
    for (const one of this.hidden) {
      if (one <= row) row++;
      else break;
    }
    return row;
  }

  get count(): number {
    return this.hidden.length;
  }
}

// -- Finding --------------------------------------------------------------------

/**
 * The cells of a tab holding [query], in reading order - row by row, then
 * column by column - matched without regard to case against what each shows
 * and what was typed into it, so a total is found by its sum and by its formula.
 */
export function findCells(tab: SheetTab, query: string, shown: (address: string) => string): string[] {
  const wanted = query.trim().toLocaleLowerCase();
  if (wanted === '') return [];
  return Object.keys(tab.cells)
    .filter((address) => shown(address).toLocaleLowerCase().includes(wanted) || (tab.cells[address] ?? '').toLocaleLowerCase().includes(wanted))
    .map((address) => ({ address, at: cellAt(address) }))
    .filter((one): one is { address: string; at: Cell } => one.at !== null)
    .sort((a, b) => a.at.row - b.at.row || a.at.column - b.at.column)
    .map((one) => one.address);
}

// -- Links ----------------------------------------------------------------------

const WEB = /^https?:\/\/[^\s/?#]+\S*$/i;
const MAIL = /^mailto:[^\s@]+@[^\s@]+$/i;
const WWW = /^www\.[^\s/?#.]+\.\S+$/i;

/**
 * Where a cell holding only [typed] leads: a web or mail address alone in it,
 * `www.` read as https. The server's rule (`SheetLinks.plain`), for a cell
 * typed a moment ago that the server has not answered for yet.
 */
export function plainLink(typed: string): string | null {
  const said = typed.trim();
  if (said === '' || /\s/.test(said)) return null;
  if (WEB.test(said) || MAIL.test(said)) return said;
  if (WWW.test(said)) return `https://${said}`;
  return null;
}

/**
 * An address as somebody types one into Insert link, made into one a cell
 * leads to: `example.com/x` gains https://, an email gains mailto:. Null for
 * anything that is not a web or mail address, which a link is not allowed to be.
 */
export function linkAddress(said: string): string | null {
  const typed = said.trim();
  if (typed === '' || /\s/.test(typed)) return null;
  const plain = plainLink(typed);
  if (plain !== null) return plain;
  if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(typed)) return `mailto:${typed}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(typed) && !/^[^:/]+\.[^:/]+:\d/.test(typed)) return null;
  return plainLink(`https://${typed}`);
}

/** A `=HYPERLINK` leading to [address] and showing [text], as the cell holds it. */
export function hyperlinkFormula(address: string, text: string): string {
  const quoted = (said: string) => `"${said.replace(/"/g, '""')}"`;
  return `=HYPERLINK(${quoted(address)},${quoted(text)})`;
}

/**
 * The address and words of a `=HYPERLINK("address","words")` written with
 * plain strings, as Insert link writes one - so the dialog opens on what is
 * there. Null for anything else, whose address is worked out and has to be
 * edited as the formula it is.
 */
export function hyperlinkParts(typed: string): { address: string; text: string } | null {
  const found = /^=\s*HYPERLINK\s*\(\s*"((?:[^"]|"")*)"\s*(?:,\s*"((?:[^"]|"")*)"\s*)?\)\s*$/i.exec(typed);
  if (found === null) return null;
  const address = found[1].replace(/""/g, '"');
  return { address, text: found[2] === undefined ? address : found[2].replace(/""/g, '"') };
}
