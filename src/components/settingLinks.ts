import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Where one setting is: Admin Settings at that setting's own field, scrolled to
 * and marked. A message that names a setting links here rather than saying
 * "Admin Settings → Attachments", which left the reader to find one field among
 * a hundred.
 */
export function settingUrl(id: string): string {
  return `/admin/settings#${encodeURIComponent(id)}`;
}

/** The address of a setting under Limits, by its key (`zip.mb`). */
export function tunableUrl(key: string): string {
  return settingUrl(`tunable-${key}`);
}

/** The upload limit: Largest file, under Attachments. */
export const UPLOAD_LIMIT_SETTING = settingUrl('attachment-max-file-size-mb');

/**
 * On the settings page: brings the field the address names into view, marks
 * its row for a moment and puts the caret in it. The sections load on their
 * own, so the field is looked for until it is drawn.
 */
export function useSettingInView(): void {
  const { hash } = useLocation();
  useEffect(() => {
    if (hash.length < 2) return;
    const id = decodeURIComponent(hash.slice(1));
    let tries = 0;
    let unmark: number | undefined;
    const look = window.setInterval(() => {
      tries += 1;
      const field = document.getElementById(id);
      if (field === null) {
        if (tries > 40) window.clearInterval(look);
        return;
      }
      window.clearInterval(look);
      const row = field.closest<HTMLElement>('[data-tunable], [data-setting-row]') ?? field.parentElement?.closest<HTMLElement>('div') ?? field;
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      row.setAttribute('data-linked', 'true');
      if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) {
        field.focus({ preventScroll: true });
      }
      unmark = window.setTimeout(() => row.removeAttribute('data-linked'), 4000);
    }, 150);
    return () => {
      window.clearInterval(look);
      if (unmark !== undefined) window.clearTimeout(unmark);
    };
  }, [hash]);
}
