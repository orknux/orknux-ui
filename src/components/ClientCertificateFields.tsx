import type { ReactNode } from 'react';
import { SecretField } from './SecretField';
import type { SecretFieldHandle, SecretSource } from './SecretField';
import type { DefinitionOption } from './DefinitionPicker';
import { t } from '../i18n';
import styles from './ClientCertificateFields.module.css';

export interface ClientCertificateFieldsProps {
  /**
   * The certificate. A handle like the key's, because it chooses the same way -
   * kept here, or read from a workspace secret so that renewing it is one edit -
   * though its own value is shown as typed: a certificate is not secret.
   */
  certificateField: SecretFieldHandle;
  /** Its private key, which chooses its source like any other credential. */
  keyField: SecretFieldHandle;
  /** The passphrase the key is protected with, where it is; another credential. */
  passwordField: SecretFieldHandle;
  options: DefinitionOption[];
  variablesPath: string;
  onSource: (field: SecretFieldHandle, next: SecretSource) => void;
  onChange?: () => void;
  /** Either reference pointing at nothing, in the caller's words. */
  certificateBroken?: ReactNode;
  keyBroken?: ReactNode;
  passwordBroken?: ReactNode;
  idPrefix: string;
}

/**
 * A client certificate and its private key, for a connection whose far end asks
 * the client who it is in the TLS handshake - mutual TLS, as a Kafka cluster
 * with TLS client authentication does. Drawn only for a plugin kind that says
 * its connections can show one: on any other the server would keep it and
 * nothing would ever send it.
 *
 * Both are optional. Leaving them empty is a connection that shows no
 * certificate, which is what most clusters expect.
 */
export function ClientCertificateFields({
  certificateField,
  keyField,
  passwordField,
  options,
  variablesPath,
  onSource,
  onChange,
  certificateBroken,
  keyBroken,
  passwordBroken,
  idPrefix,
}: ClientCertificateFieldsProps) {
  return (
    <div className={styles.group} data-client-certificate="">
      <SecretField
        id={`${idPrefix}-client-certificate`}
        label={t('Client certificate')}
        field={certificateField}
        multiline
        options={options}
        variablesPath={variablesPath}
        placeholder={t('-----BEGIN CERTIFICATE----- (optional)')}
        hint={t(
          'Only for a cluster that asks clients for a certificate (mutual TLS). Paste it as PEM, beginning BEGIN CERTIFICATE, with any intermediate certificates after it. It is not secret, so it is kept as typed. The cluster’s own certificate authority, if it is an internal one, is added under Admin → Networking instead.',
        )}
        onSource={(next) => onSource(certificateField, next)}
        onValue={onChange}
        onVariable={onChange}
        broken={certificateBroken}
      />
      <SecretField
        id={`${idPrefix}-client-key`}
        label={t('Client private key')}
        field={keyField}
        options={options}
        variablesPath={variablesPath}
        placeholder={t('-----BEGIN PRIVATE KEY----- (optional)')}
        hint={t(
          'The private key of the certificate above, as PEM: PKCS#8 (BEGIN PRIVATE KEY or BEGIN ENCRYPTED PRIVATE KEY), or an RSA or EC key in openssl’s older format. If it is protected by a passphrase, give that below. It is checked against the certificate before anything is sent.',
        )}
        onSource={(next) => onSource(keyField, next)}
        onValue={onChange}
        onVariable={onChange}
        broken={keyBroken}
      />
      <SecretField
        id={`${idPrefix}-client-key-password`}
        label={t('Key passphrase')}
        field={passwordField}
        options={options}
        variablesPath={variablesPath}
        placeholder={t('Only if the key has one')}
        hint={t('The passphrase the private key above is protected with. Leave it empty for a key without one.')}
        onSource={(next) => onSource(passwordField, next)}
        onValue={onChange}
        onVariable={onChange}
        broken={passwordBroken}
      />
    </div>
  );
}
