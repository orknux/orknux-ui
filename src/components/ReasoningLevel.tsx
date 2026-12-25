import { effortLabel } from './ModelForm';
import { Select } from './Select';
import { t, tf } from '../i18n';

interface Props {
  id: string;
  className?: string;
  /** The levels the model has, least thinking first; with none, nothing is drawn: there is nothing to choose. */
  levels: string[];
  /** What Default comes to: the agent's own level, else its model's; null where neither says. */
  own: string | null;
  /** '' is Default. */
  value: string;
  onChange: (level: string) => void;
  disabled?: boolean;
  label: string;
}

/**
 * How hard the model thinks on one task, chosen as it is started. Issue #149.
 *
 * On Default to begin with, which says what that is, so it need not be looked
 * up. The task keeps the level to its end.
 */
export function ReasoningLevel({ id, className, levels, own, value, onChange, disabled, label }: Props) {
  if (levels.length === 0) return null;
  return (
    <Select
      id={id}
      className={className}
      // A level picked for one agent is not another's: what its model does not have is Default again.
      value={levels.includes(value) ? value : ''}
      onChange={onChange}
      disabled={disabled}
      aria-label={label}
      chevron={false}
    >
      <option value="">{own === null ? t('Default') : tf('Default ({level})', { level: effortLabel(own) })}</option>
      {levels.map((level) => (
        <option key={level} value={level}>
          {effortLabel(level)}
        </option>
      ))}
    </Select>
  );
}
