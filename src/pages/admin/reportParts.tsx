import { useEffect, useRef, useState } from 'react';

import { costAmount, tokenCount } from '../../api/chat';
import { graphql } from '../../api/client';
import { Loader } from '../../components/Loader';
import { t } from '../../i18n';
import chevronDown12Icon from '../../assets/chevron-down-12.svg';
import { zoned } from '../../session/timeZone';
import styles from './AdminReportsPage.module.css';
import { Select } from '../../components/Select';

/** What every report on Admin > Reports draws alike: its pickers, its tiles, its dates. */

export function Picker({ label, value, onChange, children }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className={styles.picker}>
      <span className={styles.pickerLabel}>{label}</span>
      <span className={styles.pickerBox}>
        <Select className={styles.pickerSelect} value={value} onChange={(picked) => onChange(picked)} chevron={false}>
          {children}
        </Select>
        <img className={styles.pickerChevron} src={chevronDown12Icon} alt="" width={12} height={12} />
      </span>
    </label>
  );
}

export function Tile({ label, value, exact, children }: { label: string; value: string; exact?: number; children: React.ReactNode }) {
  return (
    <div className={styles.tile}>
      <span className={styles.tileLabel}>{label}</span>
      <span className={styles.tileValue} title={exact === undefined ? undefined : tokenCount(exact)}>{value}</span>
      <span className={styles.tileNote}>{children}</span>
    </div>
  );
}

export function costOf(cost: string | null, partly: boolean): string {
  if (cost === null) return '—';
  return `${costAmount(Number(cost))}${partly ? '+' : ''}`;
}

export function share(part: number, whole: number): string {
  if (whole === 0) return '0%';
  return `${Math.round((part / whole) * 100)}%`;
}

export function dayOf(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', zoned({ month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })).format(date);
}

/** A cell of an exported report: text, a number, or nothing. */
export type ExportCell = string | number | null | undefined;

/** Every page of a paged report, read [size] at a time until [total] is reached: what Export writes, rather than the page on screen. */
export async function everyPage<Row>(read: (page: number, size: number) => Promise<{ total: number; rows: Row[] }>, size = 200): Promise<Row[]> {
  const held: Row[] = [];
  for (let page = 0; ; page += 1) {
    const { total, rows } = await read(page, size);
    held.push(...rows);
    if (rows.length === 0 || held.length >= total || page > 500) return held;
  }
}

/** [rows] under [columns] as CSV: every cell quoted where it has to be, a BOM first so a spreadsheet reads it as UTF-8. */
export function csvOf(columns: string[], rows: ExportCell[][]): string {
  const cell = (value: ExportCell) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `﻿${[columns, ...rows].map((line) => line.map(cell).join(',')).join('\r\n')}\r\n`;
}

function save(blob: Blob, file: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Export on a report: its rows under the filters it shows - every page of
 * them, not only the one on screen - as .csv, written here, or .xlsx, which
 * the server writes from the same rows.
 */
export function ReportExport({
  name,
  columns,
  rows,
  csv,
  xlsx,
  json,
  testId,
  className,
  buttonClassName,
}: {
  name: string;
  columns: string[];
  rows: () => Promise<ExportCell[][]>;
  /** The server's own CSV of the report, where it writes one, used instead of one made from [rows]. */
  csv?: () => Promise<string>;
  /** The server's own workbook of the report, base64, where it writes one, used instead of one made from [rows] - for an export that is not the administrators' alone. */
  xlsx?: () => Promise<string>;
  /** A restorable JSON definition (e.g. a board's title, query, columns and card order), offered as a third export option. */
  json?: () => Promise<string>;
  /** Kept on the CSV button, for a report whose CSV a check already downloads by it. */
  testId?: string;
  /** For a page that is not a report: how the control sits there, and its button drawn as that page's own buttons are. */
  className?: string;
  buttonClassName?: string;
}) {
  const [busy, setBusy] = useState<'csv' | 'xlsx' | 'json' | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  // Closed by a press anywhere else, as every menu is.
  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => {
      if (!(event.target instanceof Node) || !menu.current?.contains(event.target)) setOpen(false);
    };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [open]);
  const file = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${dayOf(new Date())}`;

  async function run(format: 'csv' | 'xlsx' | 'json') {
    setBusy(format);
    setFailed(null);
    try {
      if (format === 'json' && json !== undefined) {
        const text = await json();
        save(new Blob([text], { type: 'application/json;charset=utf-8' }), `${file}.json`);
      } else if (format === 'csv') {
        const text = csv === undefined ? csvOf(columns, await rows()) : await csv();
        save(new Blob([text], { type: 'text/csv;charset=utf-8' }), `${file}.csv`);
      } else {
        const held = xlsx === undefined ? await rows() : [];
        const text = held.map((line) => line.map((value) => (value === null || value === undefined ? null : String(value))));
        const encoded = xlsx !== undefined ? await xlsx() : (
          await graphql<{ reportWorkbook: string }>('query ($n: String!, $c: [String!]!, $r: [[String]!]!) { reportWorkbook(name: $n, columns: $c, rows: $r) }', {
            n: name,
            c: columns,
            r: text,
          })
        ).reportWorkbook;
        const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
        save(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${file}.xlsx`);
      }
    } catch (cause) {
      setFailed(cause instanceof Error ? cause.message : t('Could not export the report.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={className ?? styles.exportMenu} ref={menu} data-report-export="">
      <button
        type="button"
        className={buttonClassName ?? styles.exportButton}
        disabled={busy !== null}
        onClick={() => setOpen((held) => !held)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-busy={busy !== null}
        title={failed ?? undefined}
        data-report-export-open=""
      >
        {busy !== null ? <Loader /> : `${t('Export')} ▾`}
      </button>
      {open && (
        <div className={styles.exportItems} role="menu">
          {(json !== undefined ? (['csv', 'xlsx', 'json'] as const) : (['csv', 'xlsx'] as const)).map((format) => (
            <button
              key={format}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void run(format);
              }}
              data-report-export-format={format}
              data-testid={format === 'csv' ? testId : undefined}
            >
              {format === 'csv'
                ? t('CSV, plain text')
                : format === 'xlsx'
                  ? t('Excel workbook (.xlsx)')
                  : t('Board definition (.json)')}
            </button>
          ))}
        </div>
      )}
      {failed !== null && (
        <span className={styles.exportFailed} role="alert">
          {failed}
        </span>
      )}
    </div>
  );
}
