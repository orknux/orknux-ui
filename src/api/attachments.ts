import { graphql } from './client';
import { t } from '../i18n';
import { refuseOversized, sendUpload } from './uploads';

/**
 * Files attached to a chat.
 *
 * REST, because what crosses is bytes: a multipart form is what a browser makes
 * of a file picker, and JSON would mean base64 in both directions.
 *
 * Where they are kept is the installation's business — a directory per
 * workspace, on whatever storage was configured — so nothing here says anything
 * about it beyond which workspace is asking.
 */
export interface Attachment {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
}

/**
 * Checked against the installation's limit first, then sent one file per
 * request: a request is then never larger than its file, which is what the
 * server's multipart cap is sized for.
 */
export async function uploadAttachments(
  workspaceId: string,
  files: File[],
  /** Each file's bytes sent so far, as it goes; a file is reported done once the server has kept it. */
  onProgress?: (file: File, sent: number) => void,
): Promise<Attachment[]> {
  await refuseOversized(files);
  const kept: Attachment[] = [];
  for (const file of files) {
    const form = new FormData();
    form.append('files', file, file.name);
    const said = await sendUpload<{ attachments?: Attachment[] }>(
      `/api/workspaces/${workspaceId}/attachments`,
      form,
      t('Those files could not be uploaded.'),
      onProgress === undefined ? undefined : (sent, total) => onProgress(file, Math.min(file.size, Math.round((sent / total) * file.size))),
    );
    kept.push(...(said.attachments ?? []));
  }
  return kept;
}

/**
 * Says which chat these belong to.
 *
 * Sent once the message is, because a first message is what makes the chat: the
 * files went up while the sentence was being typed and had nowhere to belong
 * until then.
 */
export async function attachToChat(chatId: string, attachmentIds: string[]): Promise<void> {
  await graphql<{ attachToChat: unknown }>(
    `mutation AttachToChat($chatId: ID!, $attachmentIds: [ID!]!) {
       attachToChat(chatId: $chatId, attachmentIds: $attachmentIds) { id }
     }`,
    { chatId, attachmentIds },
  );
}

/** What was attached to one chat, oldest first. */
export async function fetchChatAttachments(chatId: string): Promise<Attachment[]> {
  const data = await graphql<{ chatAttachments: Attachment[] }>(
    `query ChatAttachments($chatId: ID!) {
       chatAttachments(chatId: $chatId) { id filename contentType sizeBytes }
     }`,
    { chatId },
  );
  return data.chatAttachments;
}

/** Where the browser downloads one from; checked against the workspace on the way. */
export function attachmentUrl(id: string): string {
  return `/api/attachments/${id}`;
}

/**
 * Whether the chat may show it rather than only offer it.
 *
 * The same list the server serves inline — raster pictures, and not SVG, which
 * is a document that can carry script.
 */
export function isShowable(contentType: string): boolean {
  return ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'].includes(
    contentType.toLowerCase(),
  );
}

/**
 * Whether the chat may play it under the message in a `<video>`.
 *
 * The containers the server serves inline, and every browser's media element
 * plays; anything else is still a chip that downloads.
 */
export function isPlayable(contentType: string): boolean {
  return ['video/mp4', 'video/webm', 'video/ogg'].includes(contentType.toLowerCase());
}

/**
 * Whether the chat may play it under the message in an `<audio>`.
 *
 * The sounds the server serves inline: mp3, flac, wav, ogg and m4a/aac. MIDI is
 * notes rather than sound, and has [isMidi]'s Play instead.
 */
export function isAudible(contentType: string): boolean {
  return ['audio/mpeg', 'audio/flac', 'audio/wav', 'audio/ogg', 'audio/mp4', 'audio/aac'].includes(
    contentType.toLowerCase(),
  );
}

/** Whether it is a MIDI file: a score no browser plays, which the server renders to sound when Play is pressed. */
export function isMidi(contentType: string): boolean {
  return ['audio/midi', 'audio/mid', 'audio/x-midi', 'audio/x-mid'].includes(contentType.toLowerCase());
}

/** Where a MIDI attachment is served as sound: rendered by the server the first time, kept after. */
export function attachmentAudioUrl(id: string): string {
  return `/api/attachments/${id}/audio`;
}

/**
 * A MIDI attachment as sound, for Play.
 *
 * Fetched rather than handed to an `<audio>` as its address, because rendering
 * takes seconds the first time and the page says so while it does - and an
 * element given the address would say nothing until it played or failed.
 */
export function fetchAttachmentAudio(id: string): Promise<Blob> {
  return fetchSound(attachmentAudioUrl(id));
}

/**
 * A sound the server serves - an attachment, or a MIDI file's rendering - as
 * bytes to play, with the server's own sentence where it refused.
 */
export async function fetchSound(url: string): Promise<Blob> {
  const answer = await fetch(url, { credentials: 'include' });
  if (!answer.ok) {
    const said = (await answer.json().catch(() => null)) as { error?: string } | null;
    throw new Error(said?.error ?? t('That could not be played.'));
  }
  return answer.blob();
}

/** "2.4 MB", for a chip that has to fit beside a filename. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A turn of an editor's chat - the document, wireframe and diagram chats - with the files sent on it. */
export interface EditorTurn {
  role: 'user' | 'assistant';
  content: string;
  /** What was attached to this turn; the server is sent their ids and reads them for the model. */
  attachments?: Attachment[];
  /** Set on the summary a compaction put in place of the older turns: how many it stands in for. */
  summarised?: number;
  /** What was selected in the document when this turn was sent: the lines it is about, shown quoted above it. */
  selection?: TurnSelection;
}

/**
 * A selection in a document, as its chat sends it with a turn. The server
 * tells the model the person is referring to these lines and which blocks
 * hold them; the chat shows them quoted above the words.
 */
export interface TurnSelection {
  /** The selected words, a block to a line. */
  text: string;
  /** The selected blocks as the editor slices them, as JSON. */
  content?: string;
  /** The top-level blocks it reaches into, from 0, as the server's document tools number them. */
  firstBlock?: number;
  lastBlock?: number;
  /** The heading it stands under, where there is one. */
  section?: string;
}

/** A selection's lines, as the chat shows them. */
export function selectionLines(selection: TurnSelection): string[] {
  return selection.text.split('\n').filter((line) => line.trim() !== '');
}

/**
 * The conversation an editor keeps once the server compacted it: the summary,
 * the turns it kept of what was sent, and the answer. Without a compaction,
 * what was sent and the answer.
 */
export function afterAnswer(
  sent: EditorTurn[],
  answer: string,
  compacted?: { summary: string; replaced: number; kept: number } | null,
): EditorTurn[] {
  const answered: EditorTurn = { role: 'assistant', content: answer };
  if (compacted === undefined || compacted === null) return [...sent, answered];
  const summary: EditorTurn = { role: 'assistant', content: compacted.summary, summarised: compacted.replaced };
  return [summary, ...sent.slice(Math.max(0, sent.length - compacted.kept)), answered];
}

/** The turns as an editor's ask mutation takes them: each turn's files by id. */
export function editorTurnsInput(
  turns: EditorTurn[],
): { role: string; content: string; attachmentIds: string[]; selection?: TurnSelection }[] {
  // A selection only where a turn has one: only the document's chat takes it, and the other editors' inputs have no such field.
  return turns.map((turn) => ({
    role: turn.role,
    content: turn.content,
    attachmentIds: (turn.attachments ?? []).map((file) => file.id),
    ...(turn.selection !== undefined ? { selection: turn.selection } : {}),
  }));
}

/**
 * The turns with each selection written into the words, for a reader that
 * takes words alone - the person's own Claude Code.
 */
export function withSelectionsSaid(turns: EditorTurn[]): EditorTurn[] {
  return turns.map((turn) =>
    turn.selection === undefined
      ? turn
      : {
          ...turn,
          content: `${turn.content}\n\nThe lines of the document I selected, which I am referring to:\n${selectionLines(turn.selection)
            .map((line) => `> ${line}`)
            .join('\n')}`,
        },
  );
}
