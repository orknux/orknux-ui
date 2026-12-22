import { useEffect, useRef, useState } from 'react';

import { copyText } from './clipboard';
import { t } from '../i18n';
import styles from './SharePopover.module.css';

/**
 * Reusable Share popover (#98, #104): opens a small menu with "Copy link"
 * (structured to host future sharing options) and shows a brief "Link copied"
 * status notice. Closes on outside click or Escape.
 */
export function SharePopover({
  url,
  disabled = false,
  buttonClassName,
  testIdPrefix,
}: {
  /** Absolute URL to copy, or null while the resource has not loaded yet. */
  url: string | null;
  disabled?: boolean;
  buttonClassName?: string;
  /** Prefix for data-testid attributes (`${prefix}-share`, `${prefix}-share-menu`, `${prefix}-copy-link`, `${prefix}-share-notice`). */
  testIdPrefix: string;
}) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const holderRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (holderRef.current !== null && event.target instanceof Node && !holderRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(() => setNotice(null), 2500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <span ref={holderRef} className={styles.holder}>
      <button
        type="button"
        className={buttonClassName}
        disabled={disabled || url === null}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid={`${testIdPrefix}-share`}
        onClick={() => setOpen((was) => !was)}
      >
        {t('Share')}
      </button>
      {open && url !== null && (
        <span className={styles.menu} role="menu" data-testid={`${testIdPrefix}-share-menu`}>
          <button
            type="button"
            role="menuitem"
            className={styles.item}
            data-testid={`${testIdPrefix}-copy-link`}
            onClick={() => {
              setOpen(false);
              void copyText(url).then((ok) => setNotice(ok ? t('Link copied') : url));
            }}
          >
            {t('Copy link')}
          </button>
        </span>
      )}
      {notice !== null && (
        <span className={styles.notice} role="status" data-testid={`${testIdPrefix}-share-notice`}>
          {notice}
        </span>
      )}
    </span>
  );
}
