import { useEffect, useRef, useState } from 'react';

import { memoryExportUrl } from '../../api/memory';
import type { MemoryExportFormat } from '../../api/memory';
import downloadIcon from '../../assets/download.svg';
import { t } from '../../i18n';
import styles from './WorkspaceMemoryPage.module.css';

const FORMATS: { format: MemoryExportFormat; label: () => string }[] = [
  { format: 'zip', label: () => t('Markdown files (.zip)') },
  { format: 'csv', label: () => t('Spreadsheet (.csv)') },
];

/**
 * A download button that asks which format first. Each choice is a plain
 * download link, so the browser saves the file itself however large it is.
 * Without a catalog it exports every catalog the person opens.
 *
 * The Skills page draws the same menu over its own export: `hrefFor` says
 * where a format is downloaded from, and `kind` names the menu for a check.
 */
export function MemoryExportMenu({
  workspaceId,
  catalogId,
  label,
  buttonClass,
  iconSize,
  testId,
  hrefFor,
  kind = 'memory',
}: {
  workspaceId: string;
  catalogId?: string;
  label: string;
  buttonClass: string;
  iconSize: number;
  testId: string;
  /** Where a format is downloaded from; the memory export where nobody says. */
  hrefFor?: (format: MemoryExportFormat) => string;
  /** What is exported, as the menu's `data-<kind>-export-menu` and `-format` attributes say it. */
  kind?: string;
}) {
  const [open, setOpen] = useState(false);
  const held = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => {
      if (!(event.target instanceof Node) || !held.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div className={styles.exportMenu} ref={held}>
      <button
        type="button"
        className={buttonClass}
        onClick={() => setOpen((was) => !was)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        {...{ [`data-${testId}`]: '' }}
      >
        <img src={downloadIcon} alt="" width={iconSize} height={iconSize} />
      </button>
      {open && (
        <div className={styles.exportItems} role="menu" {...{ [`data-${kind}-export-menu`]: '' }}>
          {FORMATS.map((one) => (
            <a
              key={one.format}
              role="menuitem"
              href={hrefFor !== undefined ? hrefFor(one.format) : memoryExportUrl(workspaceId, catalogId, one.format)}
              download
              onClick={() => setOpen(false)}
              {...{ [`data-${kind}-export-format`]: one.format }}
            >
              {one.label()}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
