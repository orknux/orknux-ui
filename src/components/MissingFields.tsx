import type { ReactNode } from 'react';
import styles from './MissingFields.module.css';
import { t } from '../i18n';

/**
 * What a form's submit button is waiting for, said on hover over it.
 *
 * A greyed-out button with nothing to say for itself is a puzzle: the person
 * filling the form in has to guess which of a dozen fields the code considers
 * required, and the user who reported it could not, either. So a form computes
 * one list - `missing`, a short phrase per thing still needed - and derives
 * every half from it: the button is disabled exactly when the list is not
 * empty, and this wrapper's title reads the list out. The fields themselves
 * carry a red star ([Required]) while they are among those that must be filled.
 *
 * Always drawn, so the button is not remounted as the list empties and fills.
 * `data-missing-fields` holds the same text, empty when nothing is missing.
 */
export function MissingFields({ missing, children }: { missing: readonly string[]; children: ReactNode }) {
  const text = missingText(missing);
  return (
    <span
      className={styles.wrap}
      title={text === '' ? undefined : text}
      data-missing-fields={text}
      data-blocked={text === '' ? undefined : ''}
    >
      {children}
    </span>
  );
}

/** "Still needed: a, b", or nothing at all when nothing is. */
export function missingText(missing: readonly string[]): string {
  return missing.length === 0 ? '' : `${t('Still needed:')} ${missing.join('; ')}`;
}

/**
 * The red star after a label whose field must be filled. Hidden from assistive
 * technology, so a label is still read - and found - by its words alone.
 */
export function Required({ when = true }: { when?: boolean }) {
  if (!when) return null;
  return (
    <span className={styles.required} aria-hidden="true" data-required>
      {' *'}
    </span>
  );
}

/**
 * The usual list: a phrase per condition that is not met, in the order the
 * fields are drawn. `needed([[name.trim() === '', t('a name')], ...])`.
 */
export function needed(checks: ReadonlyArray<readonly [boolean, string]>): string[] {
  return checks.filter(([lacking]) => lacking).map(([, phrase]) => phrase);
}
