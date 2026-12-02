import dialog from './Dialog.module.css';
import styles from './AgentHttpPathsField.module.css';
import { FieldHint } from './FieldHint';
import { t } from '../i18n';

/** The methods an agent's call through a connection may use, in the server's order. */
export const AGENT_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];

/** What a connection allows until somebody adds more: reading. */
export const READING_METHODS = ['GET', 'HEAD'];

export interface AgentHttpPathsFieldProps {
  allowed: boolean;
  onAllowed: (allowed: boolean) => void;
  methods: string[];
  onMethods: (methods: string[]) => void;
  /**
   * The dialog's form: the explanations behind a question mark, as its other
   * fields keep theirs, rather than three lines under the tick in a column
   * that is already as tall as the window allows.
   */
  compact?: boolean;
}

/**
 * Whether agents may call a connection at a path of their own through the HTTP
 * tools, and with which methods - one control for the Add Connection dialog and
 * the connection's page, so the two say the same thing and send the same field.
 * The methods are offered only while it is ticked: they mean nothing otherwise.
 */
export function AgentHttpPathsField({ allowed, onAllowed, methods, onMethods, compact = false }: AgentHttpPathsFieldProps) {
  const pathsSaid = t(
    'An agent granted it may call any path under its address with the HTTP tools, its credential added by the server and never shown to the agent. Off, agents use it only through the tools written for it. Only for an address reached over HTTP.',
  );
  const methodsSaid = t('GET and HEAD read; the others change things. An agent asking for a method left unticked is refused, and nothing is sent.');
  return (
    <>
      <label className={dialog.checkboxField}>
        <input
          type="checkbox"
          checked={allowed}
          onChange={(event) => onAllowed(event.target.checked)}
          data-testid="connection-agent-http-paths"
        />
        <span>
          {t('Agents may call it at a path')}
          {/* A button inside the label opens the note without ticking the box: a label passes on no press of an interactive child. */}
          {compact && <> <FieldHint label={t('Agents may call it at a path')}>{pathsSaid}</FieldHint></>}
          {!compact && <span className={dialog.checkboxHint}>{pathsSaid}</span>}
        </span>
      </label>
      {allowed && (
        <fieldset className={styles.methods} data-testid="connection-agent-http-methods">
          <legend className={styles.methodsLegend}>
            {t('Methods agents may use')}
            {compact && <> <FieldHint label={t('Methods agents may use')}>{methodsSaid}</FieldHint></>}
          </legend>
          {AGENT_METHODS.map((method) => (
            <label key={method} className={styles.method}>
              <input
                type="checkbox"
                checked={methods.includes(method)}
                onChange={(event) =>
                  onMethods(AGENT_METHODS.filter((one) => (one === method ? event.target.checked : methods.includes(one))))
                }
                data-method={method}
              />
              <span>{method}</span>
            </label>
          ))}
          {!compact && <span className={dialog.checkboxHint}>{methodsSaid}</span>}
        </fieldset>
      )}
    </>
  );
}
