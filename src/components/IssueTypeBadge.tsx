import { t } from '../i18n';
import styles from './IssueTypeBadge.module.css';

/*
 * An issue's type, drawn as a badge in the colour its name is given.
 *
 * Issue #29. The type was a small grey word beside an issue's number, easy to
 * miss on a board. Types are free text per workspace, so the colour cannot be
 * a column on the type: it is derived from the name, the same on every screen
 * and after every reload, with no state to keep.
 *
 * The palette lives in tokens.css (`--issue-type-<tone>-bg` and `-fg`), with
 * the light theme redefining each pair. A tone is a pair of tokens, so the word
 * on the badge is always the ink that reads on its fill in that theme.
 *
 * The well-known names are fixed, so `bug` is red on every workspace that has
 * one: a reader who has learnt that red means bug should not have to learn it
 * again per workspace. Anything else is hashed onto the remaining hues. Those
 * are kept apart from the fixed ones, so a made-up type cannot come out the
 * colour of `bug` by accident and be read as one.
 *
 * The colour is never the only signal: the name is the badge's text.
 */
const FIXED: Record<string, string> = {
  bug: 'red',
  feature: 'green',
  task: 'blue',
  chore: 'grey',
  docs: 'purple',
  question: 'amber',
  security: 'orange',
};

const HASHED = ['teal', 'pink', 'indigo', 'lime', 'sky'];

/** FNV-1a, 32 bits: small, stable, and the same in every browser. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** The palette tone for a type's name. Case and surrounding spaces do not change it. */
export function issueTypeTone(name: string): string {
  const key = name.trim().toLowerCase();
  return FIXED[key] ?? HASHED[hash(key) % HASHED.length];
}

export function IssueTypeBadge({ name, className }: { name: string; className?: string }) {
  const tone = issueTypeTone(name);
  return (
    <span
      className={className ? `${styles.badge} ${className}` : styles.badge}
      data-issue-type={name}
      data-issue-type-tone={tone}
      title={t('Issue type')}
      style={{
        background: `var(--issue-type-${tone}-bg)`,
        color: `var(--issue-type-${tone}-fg)`,
      }}
    >
      {name}
    </span>
  );
}
