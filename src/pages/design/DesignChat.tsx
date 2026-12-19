import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react';

import { attachmentUrl, isShowable, selectionLines, uploadAttachments } from '../../api/attachments';
import type { Attachment, EditorTurn, TurnSelection } from '../../api/attachments';
import { askClaudeCode, fetchClaudeCodeChat } from '../../api/chat';
import { fetchModels } from '../../api/models';
import type { Model } from '../../api/models';
import paperclipIcon from '../../assets/paperclip.svg';
import rotateIcon from '../../assets/rotate-cw.svg';
import sendIcon from '../../assets/send.svg';
import { Loader } from '../../components/Loader';
import { Markdown } from '../../components/Markdown';
import { pasteAsCode } from '../../components/pastedCode';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { CopyButton } from '../../components/CopyButton';
import { Select } from '../../components/Select';
import form from '../../components/Dialog.module.css';
import { t, tf } from '../../i18n';
import { useInstallation } from '../../session/installation';
import styles from './WireframeEditorPage.module.css';

/** What an empty chat offers: a pressed card is sent as it is, so each prompt is whole on its own. */
export interface ChatIdea {
  icon: string;
  title: () => string;
  line: () => string;
  prompt: () => string;
}

export type ChatTurnShown = EditorTurn;

/**
 * The files waiting in an editor chat's composer, from [useChatFiles]: uploaded
 * the moment they are dropped or picked, as the main chat uploads them, so a
 * failure is a chip that did not appear rather than a message that would not go.
 */
export interface ChatFiles {
  /** Whether this installation takes attachments at all; nothing is offered where it does not. */
  allowed: boolean;
  attached: Attachment[];
  attaching: boolean;
  error: string | null;
  add: (files: File[]) => void;
  remove: (id: string) => void;
  /** What is attached, handed over for the turn being sent and cleared from the composer. */
  take: () => Attachment[];
}

export interface DesignChatProps {
  /** What the test ids start with - `wireframe`, `document` - so each editor's checks find their own. */
  prefix: string;
  firstName: string;
  /** The welcome's second line: "What shall we sketch?". */
  question: string;
  ideas: ChatIdea[];
  /** Whether there is anything to talk about yet: the drawing or the document has loaded. */
  ready: boolean;
  talk: ChatTurnShown[];
  answering: boolean;
  talkError: string | null;
  /** What is said while the model works: "Drawing…", "Writing…". */
  working: string;
  asking: string;
  onAsking: (text: string) => void;
  /**
   * Send what is typed, or a card's prompt - or, with `againAt`, the person's turn at that index once more:
   * what came after it is dropped and the same words, files and selection go again.
   */
  onAsk: (event?: FormEvent<HTMLFormElement>, idea?: string, againAt?: number) => void;
  models: Model[] | null;
  modelId: string;
  onModel: (id: string) => void;
  placeholder: string;
  inputLabel: string;
  /** Files dropped on the chat or picked with its paperclip, sent with the next turn. */
  files: ChatFiles;
  /** Under the box: the editor's own error and counts. */
  footer?: ReactNode;
  /** Clear conversation: offered over the turns where an editor passes it. */
  onClear?: () => void;
  /** What is selected in the editor, going with the next turn: shown quoted above the box. */
  selection?: TurnSelection | null;
  /** Leaves the selection out of the next turn. */
  onDropSelection?: () => void;
  /** The selection's chip is under the pointer, or no longer: the editor draws what it means stronger. */
  onSelectionHover?: (on: boolean) => void;
  /** The selection's chip was pressed: the editor scrolls to what it means. */
  onShowSelection?: () => void;
}

/** How many of a selection's lines are shown before "…N more". */
const QUOTE_LINES = 3;

/**
 * The lines selected in the editor, quoted: above the box while they wait to
 * go with the next turn, and above the person's words in the turn they went
 * with, so the conversation keeps saying what "these" were. The first few
 * lines, and the rest a press away.
 */
export function SelectionQuote({
  selection,
  testId,
  onDrop,
  onHover,
  onShow,
}: {
  selection: TurnSelection;
  testId: string;
  onDrop?: () => void;
  onHover?: (on: boolean) => void;
  onShow?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const lines = selectionLines(selection);
  const shown = open ? lines : lines.slice(0, QUOTE_LINES);
  const more = lines.length - shown.length;
  // Where it can be gone to, the whole chip is the way there - all but its own buttons, × and "…N more".
  const onOwnButton = (target: EventTarget) => target instanceof Element && target.closest('button') !== null;
  const going =
    onShow === undefined
      ? {}
      : {
          role: 'button',
          tabIndex: 0,
          title: t('Show the selected lines in the document'),
          'data-goes': '',
          onClick: (event: ReactMouseEvent) => {
            if (!onOwnButton(event.target)) onShow();
          },
          // The chat box keeps the focus: pressing the chip is a look at the document, not a move to it.
          onMouseDown: (event: ReactMouseEvent) => {
            if (!onOwnButton(event.target)) event.preventDefault();
          },
          onKeyDown: (event: ReactKeyboardEvent) => {
            if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault();
              onShow();
            }
          },
        };
  return (
    <div
      className={onShow === undefined ? styles.quote : `${styles.quote} ${styles.quoteGoes}`}
      data-testid={testId}
      onMouseEnter={onHover === undefined ? undefined : () => onHover(true)}
      onMouseLeave={onHover === undefined ? undefined : () => onHover(false)}
      onFocus={onHover === undefined ? undefined : (event) => event.target === event.currentTarget && onHover(true)}
      onBlur={onHover === undefined ? undefined : (event) => event.target === event.currentTarget && onHover(false)}
      {...going}
    >
      <div className={styles.quoteHead}>
        <span className={styles.quoteTitle} data-testid={`${testId}-count`}>
          {lines.length === 1 ? t('Selected: 1 line') : tf('Selected: {count} lines', { count: lines.length })}
        </span>
        {onDrop !== undefined && (
          <button
            type="button"
            className={styles.fileRemove}
            onClick={onDrop}
            aria-label={t('Leave the selection out')}
            title={t('Leave the selection out')}
            data-testid={`${testId}-remove`}
          >
            ×
          </button>
        )}
      </div>
      <div className={styles.quoteLines} data-testid={`${testId}-lines`}>
        {shown.map((line, index) => (
          <span key={index} className={styles.quoteLine}>
            {line}
          </span>
        ))}
      </div>
      {(more > 0 || open) && lines.length > QUOTE_LINES && (
        <button type="button" className={styles.quoteMore} onClick={() => setOpen(!open)} data-testid={`${testId}-more`}>
          {open ? t('Show fewer') : tf('…{count} more', { count: more })}
        </button>
      )}
    </div>
  );
}

/**
 * The conversation down the right of a Design editor: a welcome with ideas
 * while it is empty, the turns once it is not, and the box to ask in with the
 * model and Send along its foot. One chat for the wireframe, document and
 * diagram editors, so files dropped on any of them are taken the same way.
 */
export function DesignChat(props: DesignChatProps) {
  const { prefix, talk, answering, files } = props;
  const talkEnd = useRef<HTMLDivElement | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);
  // Asked first: a chat cleared by a stray click is a conversation nobody can get back.
  const [clearing, setClearing] = useState(false);
  // The person's last turn: the one Retry asks again, whether it was answered, failed or was answered badly.
  const lastMine = talk.map((turn) => turn.role).lastIndexOf('user');

  /** Files dropped or picked, and the box focused with the caret at the end, so the words about them come next. */
  function attach(picked: File[]) {
    if (picked.length === 0) return;
    files.add(picked);
    const field = box.current;
    if (field === null) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }
  const [dropping, setDropping] = useState(false);

  useEffect(() => {
    talkEnd.current?.scrollIntoView({ block: 'end' });
  }, [talk, answering]);

  const nothingToSend = props.asking.trim() === '' && files.attached.length === 0;

  return (
    /*
      Files dropped anywhere on the conversation are attached, as the main chat
      takes them. Without this a dropped file was the browser's to handle: it
      opened the file in place of the editor and the drawing was gone.
    */
    <div
      className={styles.chatArea}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = files.allowed ? 'copy' : 'none';
        if (files.allowed) setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDropping(false);
        if (files.allowed) attach(Array.from(event.dataTransfer.files));
      }}
      data-testid={`${prefix}-chat-area`}
    >
      {dropping && (
        <div className={styles.dropZone} data-testid={`${prefix}-chat-drop-zone`} aria-hidden="true">
          {t('Drop to attach')}
        </div>
      )}
      <div className={styles.talk} data-testid={`${prefix}-chat`}>
        {talk.length === 0 && !answering && (
          <div className={styles.welcome} data-testid={`${prefix}-welcome`}>
            <h2 className={styles.hello}>
              {tf('Hi {name}!', { name: props.firstName })}
              <span>{props.question}</span>
            </h2>
            <div className={styles.ideas}>
              {props.ideas.map((idea) => (
                <button
                  key={idea.icon + idea.title()}
                  type="button"
                  className={styles.idea}
                  disabled={props.modelId === '' || !props.ready || files.attaching}
                  onClick={() => props.onAsk(undefined, idea.prompt())}
                  data-testid={`${prefix}-idea`}
                >
                  <span className={styles.ideaIcon}>
                    <img src={idea.icon} alt="" width={15} height={15} />
                  </span>
                  <span className={styles.ideaText}>
                    <span className={styles.ideaTitle}>{idea.title()}</span>
                    <span className={styles.ideaLine}>{idea.line()}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        {talk.map((turn, index) => (
          <div
            key={index}
            className={turn.role === 'user' ? styles.mine : styles.theirs}
            data-testid={`${prefix}-chat-message`}
            data-role={turn.role}
          >
            {turn.summarised !== undefined && (
              <p className={styles.summarised} data-testid={`${prefix}-chat-summarised`}>
                {tf('{count} earlier messages were summarised to keep the conversation within the model\'s window.', {
                  count: turn.summarised,
                })}
              </p>
            )}
            {turn.selection !== undefined && <SelectionQuote selection={turn.selection} testId={`${prefix}-chat-message-quote`} />}
            {turn.role === 'user' ? turn.content : <Markdown>{turn.content}</Markdown>}
            <div className={styles.turnActions}>
              <CopyButton text={turn.content} label={t('Copy this message')} testId={`${prefix}-chat-message-copy`} />
              {index === lastMine && !answering && (
                <button
                  type="button"
                  className={styles.turnRetry}
                  title={t('Retry')}
                  aria-label={t('Ask this again')}
                  onClick={() => props.onAsk(undefined, undefined, index)}
                  data-testid={`${prefix}-chat-message-retry`}
                >
                  <img src={rotateIcon} alt="" width={14} height={14} />
                </button>
              )}
            </div>
            {(turn.attachments ?? []).length > 0 && (
              <span className={styles.sentFiles}>
                {(turn.attachments ?? []).map((file) => (
                  <a
                    key={file.id}
                    className={styles.sentFile}
                    href={attachmentUrl(file.id)}
                    download={file.filename}
                    title={file.filename}
                    data-testid={`${prefix}-chat-message-file`}
                  >
                    {isShowable(file.contentType) && <img className={styles.fileThumb} src={attachmentUrl(file.id)} alt="" />}
                    <span className={styles.fileName}>{file.filename}</span>
                  </a>
                ))}
              </span>
            )}
          </div>
        ))}
        {answering && (
          <div className={styles.theirs} data-testid={`${prefix}-chat-working`}>
            <Loader label={props.working} delay={0} size={16} />
          </div>
        )}
        {props.talkError !== null && (
          <p className={form.error} role="alert" data-testid={`${prefix}-chat-error`}>
            {props.talkError}
            {lastMine >= 0 && !answering && (
              <>
                {' '}
                <button
                  type="button"
                  className={styles.errorRetry}
                  onClick={() => props.onAsk(undefined, undefined, lastMine)}
                  data-testid={`${prefix}-chat-error-retry`}
                >
                  {t('Retry')}
                </button>
              </>
            )}
          </p>
        )}
        <div ref={talkEnd} />
      </div>

      <form className={styles.composer} onSubmit={(event) => props.onAsk(event)}>
        <div className={styles.askBox}>
          {/* What is going with the message, above the box it is going from. */}
          {props.selection != null && (
            <SelectionQuote
              selection={props.selection}
              testId={`${prefix}-chat-selection`}
              onDrop={props.onDropSelection}
              onHover={props.onSelectionHover}
              onShow={props.onShowSelection}
            />
          )}
          {files.attached.length > 0 && (
            <div className={styles.files}>
              {files.attached.map((file) => (
                <span key={file.id} className={styles.file} data-testid={`${prefix}-chat-attachment`}>
                  {isShowable(file.contentType) && <img className={styles.fileThumb} src={attachmentUrl(file.id)} alt="" />}
                  <span className={styles.fileName} title={file.filename}>
                    {file.filename}
                  </span>
                  <button
                    type="button"
                    className={styles.fileRemove}
                    onClick={() => files.remove(file.id)}
                    aria-label={tf('Remove {name}', { name: file.filename })}
                    title={tf('Remove {name}', { name: file.filename })}
                    data-testid={`${prefix}-chat-attachment-remove`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          <textarea
            ref={box}
            className={styles.ask}
            value={props.asking}
            onChange={(event) => props.onAsking(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            /*
              A pasted picture is attached the way a dropped one is. Only a paste
              that carries files and no text is taken over, so copying a cell
              from a spreadsheet - which carries both - still pastes the words.
            */
            onPaste={(event) => {
              if (pasteAsCode(event)) return;
              if (!files.allowed) return;
              const pasted = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'));
              if (pasted.length === 0 || event.clipboardData.getData('text/plain') !== '') return;
              event.preventDefault();
              files.add(pasted);
            }}
            placeholder={props.placeholder}
            aria-label={props.inputLabel}
            data-testid={`${prefix}-chat-input`}
          />
          {files.error !== null && (
            <p className={form.error} role="alert" data-testid={`${prefix}-chat-attach-error`}>
              {files.error}
            </p>
          )}
          <div className={styles.askBar}>
            {files.allowed && (
              <>
                <button
                  type="button"
                  className={styles.attach}
                  onClick={() => picker.current?.click()}
                  disabled={files.attaching}
                  aria-label={t('Attach files')}
                  title={files.attaching ? t('Uploading…') : t('Attach files')}
                  data-testid={`${prefix}-chat-attach`}
                >
                  {files.attaching ? <Loader label="" delay={0} size={14} /> : <img src={paperclipIcon} alt="" width={16} height={16} />}
                </button>
                <input
                  ref={picker}
                  className={styles.filePicker}
                  type="file"
                  multiple
                  onChange={(event) => {
                    attach(Array.from(event.target.files ?? []));
                    // Cleared so the same file can be picked twice in a row.
                    event.target.value = '';
                  }}
                  aria-hidden="true"
                  tabIndex={-1}
                  data-testid={`${prefix}-chat-file-input`}
                />
              </>
            )}
            <Select
              className={`${form.input} ${form.select} ${styles.modelPill}`}
              value={props.modelId}
              onChange={props.onModel}
              disabled={props.models === null || props.models.length === 0}
              aria-label={t('Model')}
              title={t('Model')}
              data-testid={`${prefix}-chat-model`}
            >
              {props.models !== null && props.models.length === 0 && <option value="">{t('This workspace has no chat model')}</option>}
              {(props.models ?? []).map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name} · {model.providerName}
                </option>
              ))}
            </Select>
            <button
              type="submit"
              className={styles.send}
              disabled={nothingToSend || props.modelId === '' || answering || !props.ready || files.attaching}
              title={answering ? props.working : t('Send')}
              aria-label={t('Send')}
              data-testid={`${prefix}-chat-send`}
            >
              {answering ? <Loader label="" delay={0} size={14} /> : <img src={sendIcon} alt="" width={16} height={16} data-keeps-colour="" />}
            </button>
          </div>
        </div>
        {/* Under the box with the rest of the chat's small print, rather than over the turns it would clear. */}
        {(props.footer !== undefined || (props.onClear !== undefined && talk.length > 0)) && (
          <div className={styles.talkFoot}>
            {props.onClear !== undefined && talk.length > 0 && (
              <button
                type="button"
                className={styles.talkClear}
                onClick={() => setClearing(true)}
                disabled={answering}
                data-testid={`${prefix}-chat-clear`}
              >
                {t('Clear chat')}
              </button>
            )}
            {props.footer}
          </div>
        )}
      </form>
      <ConfirmDialog
        subject={clearing ? 'chat' : null}
        kind="clearChat"
        onClose={() => setClearing(false)}
        onConfirm={async () => {
          props.onClear?.();
        }}
      />
    </div>
  );
}

/**
 * The files an editor chat's composer holds. Uploaded through the same door,
 * and to the same limits, as the main chat's; offered only where this
 * installation takes attachments.
 */
export function useChatFiles(workspaceId: string): ChatFiles {
  const installation = useInstallation();
  const [attached, setAttached] = useState<Attachment[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allowed = installation?.attachmentsEnabled === true && workspaceId !== '';

  function add(picked: File[]) {
    if (picked.length === 0 || !allowed) return;
    setAttaching(true);
    setError(null);
    uploadAttachments(workspaceId, picked)
      .then((held) => setAttached((current) => [...current, ...held]))
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Those files could not be uploaded.')))
      .finally(() => setAttaching(false));
  }

  return {
    allowed,
    attached,
    attaching,
    error,
    add,
    remove: (id) => setAttached((current) => current.filter((file) => file.id !== id)),
    take: () => {
      const sending = attached;
      setAttached([]);
      setError(null);
      return sending;
    },
  };
}

/**
 * The workspace's chat models, and the one this person last picked here -
 * remembered per workspace under [key], as the wireframe editor remembers its.
 */
/**
 * The model picker's entry for "My Claude Code": the person's own Claude Code
 * session, through the Orknux channel plugin, where it is offered. Never a
 * model's id, which are numbers.
 */
export const CLAUDE_CODE_MODEL = 'claude-code';

/** The picker entry for My Claude Code, shaped like a model so every picker can draw it. */
export function claudeCodeModel(models: Model[]): Model {
  return { ...(models[0] ?? {}), id: CLAUDE_CODE_MODEL, name: t('My Claude Code'), kind: 'CHAT', enabled: true } as Model;
}

export function useChatModels(
  workspaceId: string,
  key: (workspaceId: string) => string,
  /** Whether this editor can ask the person's own Claude Code; only those that route it through askThroughClaudeCode. */
  offerClaudeCode = false,
) {
  const [models, setModels] = useState<Model[] | null>(null);
  const [modelId, setModelId] = useState('');
  useEffect(() => {
    if (workspaceId === '') return;
    Promise.all([fetchModels(workspaceId), offerClaudeCode ? fetchClaudeCodeChat().catch(() => null) : Promise.resolve(null)])
      .then(([all, claudeCode]) => {
        const chat = all.filter((one) => one.kind === 'CHAT' && one.enabled !== false);
        // First where it is offered: it is the person's own, not one of the workspace's models.
        if (claudeCode?.available === true) chat.unshift(claudeCodeModel(chat));
        setModels(chat);
        let remembered: string | null = null;
        try {
          remembered = localStorage.getItem(key(workspaceId));
        } catch {
          remembered = null;
        }
        const firstModel = chat.find((one) => one.id !== CLAUDE_CODE_MODEL) ?? chat[0];
        setModelId(chat.some((one) => one.id === remembered) ? (remembered ?? '') : (firstModel?.id ?? ''));
      })
      .catch(() => setModels([]));
    // `key` names a place in storage; a new function for the same name is not a new place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);
  const choose = (picked: string) => {
    setModelId(picked);
    try {
      localStorage.setItem(key(workspaceId), picked);
    } catch {
      // Remembered for this visit only.
    }
  };
  return { models, modelId, choose };
}

/**
 * One turn of an editor's assistant asked of the person's own Claude Code
 * rather than a model: the question goes with the page, Claude Code changes the
 * item through the Orknux tools its plugin brings, and the item is read again
 * to find out whether it did. Shaped like the editors' own answers.
 */
export async function askThroughClaudeCode<T extends { revision: number | string }>(
  workspaceId: string,
  label: string,
  turns: { role: string; content: string }[],
  revision: number | string,
  reload: () => Promise<T | null>,
): Promise<{ answer: string; changed: boolean; item: T }> {
  const answer = await askClaudeCode(workspaceId, { label, path: window.location.pathname }, turns);
  const item = await reload().catch(() => null);
  return { answer, changed: item !== null && item.revision !== revision, item: item as T };
}
