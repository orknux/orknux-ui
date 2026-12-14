import { graphql } from './client';

/** What a rule places: mounted files, matched by path, or named environment variables, matched by name. */
export type ExternalSecretSource = 'FILES' | 'ENVIRONMENT';

/** How a rule says where a mounted secret file goes. */
export type FileSecretRuleKind = 'REGEX' | 'SCRIPT';

export interface FileSecretRule {
  /** Files or environment variables; each list is tried on its own kind only. */
  source: ExternalSecretSource;
  kind: FileSecretRuleKind;
  /** What the rule is for, in the administrator's words. */
  description: string | null;
  /** The whole path's pattern, for REGEX. */
  pattern: string | null;
  /** Replacements - `$1`, `${team}` - giving the workspace's id or name, the catalog and the name, for REGEX. */
  workspace: string | null;
  catalog: string | null;
  name: string | null;
  /** The TypeScript, for SCRIPT. */
  script: string | null;
}

/** What is sent: a script rule also carries the JavaScript the page compiled from it. */
export interface FileSecretRuleInput extends FileSecretRule {
  scriptJs: string | null;
}

/** Where one file goes, or why not. Never its value. */
export interface FileSecretPlacement {
  /** The file's path, or the variable's name. */
  path: string;
  source: ExternalSecretSource;
  rule: number | null;
  workspaceId: string | null;
  workspaceName: string | null;
  catalog: string | null;
  name: string | null;
  skipped: string | null;
}

export interface FileSecrets {
  /** The directory ORKNUX_FILE_SECRETS_DIR names, or null where it names none. */
  directory: string | null;
  /** What ORKNUX_ENV_SECRETS names, as written. */
  environmentNamed: string[];
  /** The environment variables it names that are set, by name; never a value. Placed by the rules as env:NAME. */
  environment: string[];
  available: boolean;
  rules: FileSecretRule[];
  lastSyncedAt: string | null;
  files: number;
  added: string[];
  changed: string[];
  removed: string[];
  notes: string[];
  failure: string | null;
}

const FIELDS = `directory environmentNamed environment available rules { source kind description pattern workspace catalog name script }
  lastSyncedAt files added changed removed notes failure`;

export async function fetchFileSecrets(): Promise<FileSecrets> {
  const data = await graphql<{ fileSecrets: FileSecrets }>(`query FileSecrets { fileSecrets { ${FIELDS} } }`);
  return data.fileSecrets;
}

/** Where every file would go under these rules, unsaved. */
export async function previewFileSecretRules(rules: FileSecretRuleInput[]): Promise<FileSecretPlacement[]> {
  const data = await graphql<{ previewFileSecretRules: FileSecretPlacement[] }>(
    `mutation PreviewFileSecretRules($rules: [FileSecretRuleInput!]!) {
       previewFileSecretRules(rules: $rules) { path source rule workspaceId workspaceName catalog name skipped }
     }`,
    { rules },
  );
  return data.previewFileSecretRules;
}

/** Replaces the rules and syncs at once. */
export async function saveFileSecretRules(rules: FileSecretRuleInput[]): Promise<FileSecrets> {
  const data = await graphql<{ saveFileSecretRules: FileSecrets }>(
    `mutation SaveFileSecretRules($rules: [FileSecretRuleInput!]!) { saveFileSecretRules(rules: $rules) { ${FIELDS} } }`,
    { rules },
  );
  return data.saveFileSecretRules;
}

export async function syncFileSecrets(): Promise<FileSecrets> {
  const data = await graphql<{ syncFileSecrets: FileSecrets }>(`mutation SyncFileSecrets { syncFileSecrets { ${FIELDS} } }`);
  return data.syncFileSecrets;
}
