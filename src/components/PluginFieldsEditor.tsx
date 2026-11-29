import type { ConnectionFieldValue, PluginConnectionField } from '../api/integrations';
import { FieldHint } from './FieldHint';

/** The form's own classes, so the boxes look like every other box on it. */
export interface PluginFieldsStyles {
  field: string;
  label: string;
  /** The row a label and its (?) sit in, with the gap between them. */
  labelWithHint: string;
  inputWrapper: string;
  input: string;
}

export interface PluginFieldsEditorProps {
  /** What the connection's plugin kind declares; nothing is drawn when it declares none. */
  fields: PluginConnectionField[];
  values: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  styles: PluginFieldsStyles;
  idPrefix: string;
}

/**
 * The values a plugin's kind of connection asks for beyond the address and the
 * credential - GitHub's default organization - one box each, in the plugin's
 * order. Plain text: what the plugin declares here is shown and kept as typed.
 */
export function PluginFieldsEditor({ fields, values, onChange, styles, idPrefix }: PluginFieldsEditorProps) {
  if (fields.length === 0) return null;
  return (
    <>
      {fields.map((field) => {
        const id = `${idPrefix}-${field.name}`;
        return (
          <div key={field.name} className={styles.field} data-plugin-field={field.name}>
            <span className={styles.labelWithHint}>
              <label className={styles.label} htmlFor={id}>
                {field.label}
              </label>
              {field.description !== null && <FieldHint label={field.label}>{field.description}</FieldHint>}
            </span>
            <div className={styles.inputWrapper}>
              <input
                id={id}
                className={styles.input}
                type="text"
                placeholder={field.placeholder ?? undefined}
                value={values[field.name] ?? ''}
                onChange={(event) => onChange({ ...values, [field.name]: event.target.value })}
              />
            </div>
          </div>
        );
      })}
    </>
  );
}

/** The values as the server takes them: every declared field, blanks included, so clearing a box clears it. */
export function pluginFieldValues(fields: PluginConnectionField[], values: Record<string, string>): ConnectionFieldValue[] {
  return fields.map((field) => ({ name: field.name, value: (values[field.name] ?? '').trim() }));
}

/** A connection's stored values as the editor holds them. */
export function pluginFieldMap(stored: ConnectionFieldValue[] | undefined): Record<string, string> {
  return Object.fromEntries((stored ?? []).map((one) => [one.name, one.value]));
}
