import { graphql } from './client';

/** One file the person chose or pasted: its name where it has one, and its text. */
export interface ClaudeMemoryFileInput {
  name: string | null;
  text: string;
}

/**
 * One memory Claude's files hold, as the preview lists it.
 *
 * `sourceType` is what the file itself called it (`user`, `feedback`, `project`,
 * `reference`, or the section it sat under); `kind` is the Orknux kind it is
 * filed as - the one kind there is.
 */
export interface ClaudeMemoryEntry {
  title: string;
  content: string;
  sourceType: string;
  kind: string;
  /** `CLAUDE_AI` or `CLAUDE_CODE`. */
  shape: string;
  /** The file it was read from, where it had one. */
  file: string | null;
}

export interface ClaudeMemoryImportResult {
  catalog: string;
  imported: number;
  skipped: number;
}

const ENTRY_FIELDS = 'title content sourceType kind shape file';

/** Reads the files and says what they hold, writing nothing. */
export async function previewClaudeMemories(workspaceId: string, files: ClaudeMemoryFileInput[]): Promise<ClaudeMemoryEntry[]> {
  const data = await graphql<{ previewClaudeMemories: ClaudeMemoryEntry[] }>(
    `query PreviewClaudeMemories($workspaceId: ID!, $files: [ClaudeMemoryFileInput!]!) { previewClaudeMemories(workspaceId: $workspaceId, files: $files) { ${ENTRY_FIELDS} } }`,
    { workspaceId, files },
  );
  return data.previewClaudeMemories;
}

/** Writes the ticked memories into the catalog, skipping text it already holds. */
export async function importClaudeMemories(catalogId: string, memories: ClaudeMemoryEntry[]): Promise<ClaudeMemoryImportResult> {
  const data = await graphql<{ importClaudeMemories: ClaudeMemoryImportResult }>(
    'mutation ImportClaudeMemories($catalogId: ID!, $memories: [ClaudeMemoryEntryInput!]!) { importClaudeMemories(catalogId: $catalogId, memories: $memories) { catalog imported skipped } }',
    {
      catalogId,
      memories: memories.map(({ title, content, sourceType, kind, shape }) => ({ title, content, sourceType, kind, shape })),
    },
  );
  return data.importClaudeMemories;
}
