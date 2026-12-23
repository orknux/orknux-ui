import type { Editor } from '@tiptap/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, RefObject } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { usePageSubject } from '../../session/pageSubject';

import { importDesignImage } from '../../api/artifacts';
import type { Artifact } from '../../api/artifacts';
import {
  PAGE_SIZES,
  checkGrammar,
  contentOf,
  createDocument,
  documentPath,
  fetchDocument,
  fetchDocumentCompletion,
  fetchDocumentMentions,
  fetchGrammarSettings,
  renameDocument,
  saveDocument,
} from '../../api/documents';
import type { DesignDocument, DocumentReference, DocumentSettings, DocumentTurn, GrammarMatch, GrammarSettings, Margins, Orientation, PageSize } from '../../api/documents';
import { restoreComponentRevision } from '../../api/revisions';
import type { SessionUser } from '../../api/session';
import { fetchWorkspace } from '../../api/workspaces';
import { CompletionSwitch } from '../../components/CompletionSwitch';
import { refuseOversized } from '../../api/uploads';
import boldIcon from '../../assets/bold.svg';
import codeIcon from '../../assets/code.svg';
import eyeIcon from '../../assets/eye.svg';
import fileTextIcon from '../../assets/file-text.svg';
import imageIcon from '../../assets/image.svg';
import italicIcon from '../../assets/italic.svg';
import linkIcon from '../../assets/link.svg';
import listOrderedIcon from '../../assets/list-ordered.svg';
import listIcon from '../../assets/list.svg';
import listTodoIcon from '../../assets/list-todo.svg';
import minusIcon from '../../assets/minus.svg';
import pageBreakIcon from '../../assets/page-break.svg';
import pencilIcon from '../../assets/pencil.svg';
import quoteIcon from '../../assets/quote.svg';
import redoIcon from '../../assets/redo.svg';
import moonIcon from '../../assets/moon.svg';
import strikeIcon from '../../assets/strikethrough.svg';
import tableIcon from '../../assets/table.svg';
import underlineIcon from '../../assets/underline.svg';
import undoIcon from '../../assets/undo.svg';
import listChecksIcon from '../../assets/list-checks.svg';
import notebookIcon from '../../assets/notebook-pen.svg';
import polishIcon from '../../assets/wand-sparkles.svg';
import { ApiError } from '../../api/client';
import { AppShell } from '../../components/AppShell';
import { LivePointers, mergeLines, Presence, useAutosave, useLiveRoom } from '../../components/LiveRoom';
import { DocumentDeleteDialog } from './DocumentDeleteDialog';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import form from '../../components/Dialog.module.css';
import { useInlineCompletion } from '../../components/inlineCompletion';
import { askBeforeLeaving, useLeaveGuard } from '../../components/leaveGuard';
import { Loader } from '../../components/Loader';
import { useSieve } from '../../components/sieve';
import { UnsavedWorkDialog } from '../../components/UnsavedWorkDialog';
import { t, tf } from '../../i18n';
import { currentLanguage } from '../../session/language';
import { matches, useSaveShortcut } from '../../session/shortcut';
import { shellUser } from '../../session/user';
import shell from './DesignImageEditorPage.module.css';
import { CLAUDE_CODE_MODEL, DesignChat, askThroughClaudeCode, useChatFiles, useChatModels } from './DesignChat';
import { afterAnswer, selectionLines, withSelectionsSaid } from '../../api/attachments';
import type { TurnSelection } from '../../api/attachments';
import { awaitEditorAsk, beginDocumentAsk } from '../../api/editorAsks';
import { askClaudeCode } from '../../api/chat';
import type { ChatIdea } from './DesignChat';
import { DesignPicturePickerDialog } from './DesignPicturePickerDialog';
import { DocumentColour } from './DocumentColour';
import { DocumentExportMenu } from './DocumentExportMenu';
import { SharePopover } from '../../components/SharePopover';
import { DocumentImportMenu } from './DocumentImportMenu';
import { DocumentFind } from './DocumentFind';
import { DocumentHistory, DocumentVersionView } from './DocumentHistory';
import type { OpenVersion } from './DocumentHistory';
import { DocumentPaper, geometryOf, useDocumentEditor, WritingPill } from './DocumentPaper';
import { DocumentSelectionTools, chatSelectionOf } from './DocumentSelectionTools';
import { DocumentLinkPickerDialog } from './DocumentLinkPickerDialog';
import { DocumentSide } from './DocumentSide';
import type { ChangedRange } from './DocumentPaper';
import {
  aroundCaret,
  documentImageSource,
  holdSelection,
  markGrammar,
  showHeldSelection,
  heldSelectionSpan,
  strengthenHeldSelection,
  suggest,
  textblocks,
  toggleListKind,
} from './documentExtensions';
import type { GrammarMark } from './documentExtensions';
import { MARGIN_SETTINGS, ORIENTATIONS, pageOf, settingsOf } from './documentSettings';
import styles from './DocumentEditorPage.module.css';
import wire from './WireframeEditorPage.module.css';

export interface DocumentEditorPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/** What an empty chat offers to write. */
const IDEAS: ChatIdea[] = [
  {
    icon: notebookIcon,
    title: () => t('Draft a brief'),
    line: () => t('Goals, scope, timeline and risks'),
    prompt: () => t('Draft a one-page project brief with sections for goals, scope, timeline and risks.'),
  },
  {
    icon: fileTextIcon,
    title: () => t('Meeting notes'),
    line: () => t('Attendees, decisions and actions'),
    prompt: () => t('Write a template for meeting notes: attendees, agenda, decisions and a table of actions with owners and dates.'),
  },
  {
    icon: listChecksIcon,
    title: () => t('Summarise'),
    line: () => t('A short summary at the top'),
    prompt: () => t('Read the document and add a short summary of it at the top, under a heading.'),
  },
  {
    icon: polishIcon,
    title: () => t('Polish the writing'),
    line: () => t('Clearer, shorter, the same meaning'),
    prompt: () => t('Rewrite the document so it reads more clearly and concisely, keeping its meaning, structure and pictures.'),
  },
];

/** The conversation is kept for the length of the browser tab, so a reload does not lose it. */
const talkKey = (id: string) => `orknux.document.talk.${id}`;
/** The question being answered for this tab, so a reload waits for its answer rather than losing it. */
const askKey = (id: string) => `orknux.document.ask.${id}`;
const modelKey = (workspaceId: string) => `orknux.document.model.${workspaceId}`;

/** How often the document is read again while a model writes in it, so its changes appear as they are saved. */
const FOLLOW_MS = 1500;

/** How much of a selection Ask AI's page subject carries; the server keeps a thousand characters of it in all. */
const SUBJECT_SELECTION = 800;

/** How much of the text before the caret is sent for a suggestion; the server cuts it to its own Tunable. */
const SENT_BEFORE = 20_000;

/** The editor as the routes hold it: one page per document, so another one opens afresh. */
export function DocumentEditorRoute(props: DocumentEditorPageProps) {
  const { documentId = '' } = useParams();
  return <DocumentEditorPage key={documentId} {...props} />;
}

/** Turns a picked file into a data URL, which `importDesignImage` takes. */
function dataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(file);
  });
}

/**
 * A document as it is compared for unsaved changes: without the empty
 * paragraphs at its end. The editor adds one after a closing code block or
 * table so the caret has somewhere to go, and counted, that alone made a
 * document opened and left untouched save itself - a new revision each visit.
 */
function settled<T extends { content?: unknown[] }>(doc: T): T {
  const blocks = [...(doc.content ?? [])] as { type?: string; content?: unknown[] }[];
  while (blocks.length > 1) {
    const last = blocks[blocks.length - 1];
    if (last.type !== 'paragraph' || (last.content?.length ?? 0) > 0) break;
    blocks.pop();
  }
  return { ...doc, content: blocks };
}

/**
 * Where a document is written: its pages on a desk, a bar of what can be done
 * to the words above them, and down the right a conversation with a chat model
 * that writes in it - the wireframe editor's shell and its chat, so the two
 * editors in Design read as one product.
 *
 * Saved by Save, as the wireframe editor's drawing is; leaving with changes
 * asks first. What a model writes it saves itself, through the orknux_*
 * document tools; the page follows while it works, each change one more step
 * undo goes back over. While typing, the workspace's completion model suggests
 * how the sentence goes on and the paragraphs changed are checked for grammar -
 * each with a switch in the bar, remembered for the person.
 *
 * History, in the bar, puts the document's versions down the right in place of
 * the chat: every save keeps the version it replaced, whichever door it came
 * through. A version opens over the desk with what it changed marked, and
 * Restore puts it back as a save of its own - what is on screen saved first, so
 * nothing typed is lost, and asked about before it is done.
 */
export function DocumentEditorPage({ session, onSignOut }: DocumentEditorPageProps) {
  const firstName = (session.displayName?.trim() || session.username).split(/\s+/)[0];
  const { workspaceId = '', documentId = '' } = useParams();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const [held, setHeld] = useState<DesignDocument | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [settings, setSettings] = useState<DocumentSettings>({ pageSize: 'A4', orientation: 'PORTRAIT', margins: 'NORMAL', language: '' });
  /** The content and settings as last saved, to compare against. */
  const [saved, setSaved] = useState('');
  const [tick, setTick] = useState(0);
  const [finding, setFinding] = useState(false);
  /** Where in the toolbar the find box is drawn. */
  const [findSlot, setFindSlot] = useState<HTMLSpanElement | null>(null);
  const [picking, setPicking] = useState(false);
  /** The window a link to another document is chosen in. */
  const [linking, setLinking] = useState(false);
  /** The documents that link to this one; null until asked. */
  const [mentions, setMentions] = useState<DocumentReference[] | null>(null);
  const [pageMenu, setPageMenu] = useState(false);
  /** The versions down the right, in place of the chat. */
  const [historyOpen, setHistoryOpen] = useState(false);
  /** A version opened over the desk. */
  const [version, setVersion] = useState<OpenVersion | null>(null);
  /** The version Restore is asking about. */
  const [restoring, setRestoring] = useState<OpenVersion | null>(null);
  /** New or Save as copy, asked about before either is done. */
  const [starting, setStarting] = useState<'new' | 'copy' | null>(null);
  /** Whether what is unsaved came in by Import, which the history says of the save that keeps it. */
  const imported = useRef(false);

  // The page's settings close on a press anywhere else, or on Escape, as the export menu's do.
  useEffect(() => {
    if (!pageMenu) return;
    const away = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || event.target.closest('[data-testid="document-page-menu"], [data-testid="document-page-settings"]') === null) {
        setPageMenu(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPageMenu(false);
    };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', escape);
    };
  }, [pageMenu]);
  const [completionPause, setCompletionPause] = useState<number | null>(null);
  const [autocomplete, setAutocomplete] = useSieve('document-editor.autocomplete');
  const [grammarSieve, setGrammarSieve] = useSieve('document-editor.grammar');
  /* The sheets drawn dark: how the page is shown here, never the document or what it exports. */
  const [pageShade, setPageShade] = useSieve('document-editor.page-shade');
  const darkPage = pageShade === 'dark';
  const completing = autocomplete !== 'off';
  const grammarOn = grammarSieve !== 'off';
  const [grammar, setGrammar] = useState<GrammarSettings | null>(null);
  const [picked, setPicked] = useState<{ mark: GrammarMark; left: number; top: number } | null>(null);

  // The spelling card closes on a press anywhere else, or on Escape, as the editor's other cards do.
  useEffect(() => {
    if (picked === null) return;
    const away = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || event.target.closest('[data-testid="document-grammar-card"]') === null) setPicked(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPicked(null);
    };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', escape);
    };
  }, [picked]);
  const ignored = useRef(new Set<string>());
  const checked = useRef(new Map<string, GrammarMatch[]>());

  const { models, modelId, choose } = useChatModels(workspaceId, modelKey, true);
  const [talk, setTalk] = useState<DocumentTurn[]>([]);
  const [asking, setAsking] = useState('');
  const files = useChatFiles(workspaceId);
  const [answering, setAnswering] = useState(false);
  /** What the model has changed in this turn, so the page marks it rather than the whole text. */
  const [changed, setChanged] = useState<ChangedRange | null>(null);
  const writingNow = useRef(false);
  const [talkError, setTalkError] = useState<string | null>(null);
  /** The chat answering about the document - Explain, Summarise - which writes nothing, so the page stays editable. */
  const [consulting, setConsulting] = useState(false);
  /**
   * What is selected in the document, for the chat's next turn: the lines "these" means. Kept when the
   * focus moves to the chat box - which is where the person goes next - and changed only by a selection
   * made in the document, or cleared by a caret put down there, the × over the box, or the turn it went with.
   */
  const [chatSelection, setChatSelection] = useState<TurnSelection | null>(null);

  const scope = useRef<HTMLDivElement | null>(null);
  const upload = useRef<HTMLInputElement | null>(null);
  const saveKey = useSaveShortcut();

  const page = useMemo(() => pageOf(settings), [settings]);
  const geometry = useMemo(() => geometryOf({ page }), [page]);
  const fit = usePaperFit(scope, geometry.width);

  const { editor, pages } = useDocumentEditor({
    document: held,
    geometry,
    editable: !answering,
    onChange: () => setTick((at) => at + 1),
    onGrammarPick: (mark, at) => setPicked({ mark, left: at.left, top: at.bottom + 4 }),
    onFiles: (files, at) => void insertFiles(files, at),
    documentLinks: {
      href: (id, editing) => documentPath(workspaceId, id, !editing),
      open: (id, editing) => openDocument(id, !editing),
    },
  });
  const fitted = useRef<HTMLDivElement | null>(null);
  const fittedHeight = useDrawnHeight(fitted, fit, held !== null && editor !== null);

  /** Another document, its editor or its view, asked about first where something here is unsaved. */
  function openDocument(id: string, view = false) {
    const to = documentPath(workspaceId, id, view);
    if (!askBeforeLeaving(to)) navigate(to);
  }

  const fingerprint = (editorNow: Editor | null, now: DocumentSettings) =>
    editorNow === null ? '' : JSON.stringify({ content: settled(editorNow.getJSON()), settings: now });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const unsaved = useMemo(() => held !== null && editor !== null && fingerprint(editor, settings) !== saved, [held, editor, settings, saved, tick]);

  // The document on screen is what "this" means to Ask AI; the server can read it through its own tools. What is selected in it goes with it.
  const selectedForAsk = chatSelection === null ? '' : selectionLines(chatSelection).join(' / ');
  usePageSubject(
    held === null
      ? null
      : {
          kind: 'document',
          id: held.id,
          title: held.name,
          detail:
            `In the catalog "${held.catalogName}".` +
            (selectedForAsk === ''
              ? ''
              : ` They have selected these lines in it, which are what "this" and "these" mean: "${selectedForAsk.length > SUBJECT_SELECTION ? `${selectedForAsk.slice(0, SUBJECT_SELECTION)}…` : selectedForAsk}".`),
        },
  );

  // -- Loading ------------------------------------------------------------

  useEffect(() => {
    if (documentId === '') return;
    let left = false;
    fetchDocument(documentId)
      .then((found) => {
        if (left) return;
        if (found === null) {
          setMissing(true);
          return;
        }
        setHeld(found);
        setSettings(settingsOf(found));
      })
      .catch((cause: unknown) => {
        if (!left) setError(cause instanceof Error ? cause.message : t('Could not load the document.'));
      });
    setMentions(null);
    fetchDocumentMentions(documentId)
      .then((found) => {
        if (!left) setMentions(found);
      })
      .catch(() => {
        if (!left) setMentions([]);
      });
    try {
      const kept = sessionStorage.getItem(talkKey(documentId));
      if (kept !== null) setTalk(JSON.parse(kept) as DocumentTurn[]);
    } catch {
      // Nothing kept: the conversation starts empty.
    }
    return () => {
      left = true;
    };
  }, [documentId]);

  // What was loaded is what is saved, once the editor holds it.
  useEffect(() => {
    if (editor !== null && held !== null && saved === '') setSaved(fingerprint(editor, settingsOf(held)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, held]);

  useEffect(() => {
    if (workspaceId === '') return;
    fetchWorkspace(workspaceId)
      .then((found) => setCompletionPause(found?.completionAvailable !== true ? null : found.completionPauseMillis))
      .catch(() => setCompletionPause(null));
    fetchGrammarSettings().then(setGrammar).catch(() => setGrammar(null));
  }, [workspaceId]);

  useEffect(() => {
    try {
      if (documentId !== '') sessionStorage.setItem(talkKey(documentId), JSON.stringify(talk));
    } catch {
      // A conversation that cannot be kept is still a conversation.
    }
  }, [talk, documentId]);

  /*
   * What is selected, held for the chat: only a selection the person made in the document, with it
   * focused - the page following a model's saves moves the selection too, and that is not theirs.
   */
  useEffect(() => {
    if (editor === null) return;
    const chosen = () => {
      if (editor.isFocused) setChatSelection(chatSelectionOf(editor));
    };
    editor.on('selectionUpdate', chosen);
    return () => {
      editor.off('selectionUpdate', chosen);
    };
  }, [editor]);

  /*
   * What the chat holds stays drawn in the document once the focus has left it - for the chat box, where
   * the browser stops drawing it. Only then: while the document has the focus its own selection shows, and
   * redrawing the words under a selection still being dragged out would be redrawing under the pointer.
   */
  useEffect(() => {
    if (editor === null) return;
    const sync = () => holdSelection(editor, chatSelection !== null && !editor.isFocused);
    sync();
    editor.on('focus', sync);
    editor.on('blur', sync);
    return () => {
      editor.off('focus', sync);
      editor.off('blur', sync);
    };
  }, [editor, chatSelection]);

  // Follow the editor's selection, so the suggestion and the bar's states are drawn for where the caret is.
  useEffect(() => {
    if (editor === null) return;
    const moved = () => setTick((at) => at + 1);
    editor.on('selectionUpdate', moved);
    editor.on('focus', moved);
    editor.on('blur', moved);
    return () => {
      editor.off('selectionUpdate', moved);
      editor.off('focus', moved);
      editor.off('blur', moved);
    };
  }, [editor]);

  // -- Saving -------------------------------------------------------------

  /*
   * Working on it together, as the workflow editor does: who else is here,
   * where they point on the paper, and their saves taken in as they land.
   * Issue #683. A document is merged block by block - a paragraph changed on
   * one side only is taken from that side, and one changed on both keeps
   * theirs and then this one's - never inside a paragraph. Read through refs,
   * because what lands reads the page as it is then.
   */
  const now = useRef({ held, unsaved, saved, settings });
  now.current = { held, unsaved, saved, settings };
  const saving = useRef(false);
  const live = useLiveRoom('document', held?.id ?? null, () => void catchUp());

  type Doc = { type: string; content?: unknown[] };
  /** A document as the page itself would write it, so two of them compare block by block. */
  const normal = (doc: unknown): Doc => (editor === null ? (doc as Doc) : (editor.schema.nodeFromJSON(doc).toJSON() as Doc));
  const blocksOf = (doc: Doc): unknown[] => doc.content ?? [];
  const baseOf = (): Doc => {
    try {
      return (JSON.parse(now.current.saved) as { content: Doc }).content;
    } catch {
      return { type: 'doc', content: [] };
    }
  };

  /** Puts [doc] on the page without moving the caret further than the page now reaches. */
  function show(doc: Doc) {
    if (editor === null) return;
    const { from, to } = editor.state.selection;
    editor.commands.setContent(doc as Record<string, unknown>, { emitUpdate: false });
    const most = editor.state.doc.content.size;
    editor.commands.setTextSelection({ from: Math.min(from, most), to: Math.min(to, most) });
    setTick((at) => at + 1);
  }

  /** Somebody else saved: theirs taken in, and anything unsaved here merged into it. */
  async function catchUp() {
    const was = now.current.held;
    if (was === null || editor === null || saving.current || answering) return;
    const found = await fetchDocument(was.id).catch(() => null);
    if (found === null || found.revision === now.current.held?.revision) return;
    if (!now.current.unsaved) {
      const { from, to } = editor.state.selection;
      take(found);
      const most = editor.state.doc.content.size;
      editor.commands.setTextSelection({ from: Math.min(from, most), to: Math.min(to, most) });
      return;
    }
    const theirs = normal(contentOf(found));
    const mine = editor.getJSON() as Doc;
    const merged: Doc = { type: 'doc', content: mergeLines(blocksOf(baseOf()), blocksOf(mine), blocksOf(theirs)) };
    setHeld(found);
    setSaved(JSON.stringify({ content: settled(theirs), settings: now.current.settings }));
    show(merged);
  }

  /**
   * Saves the page over the revision it was written from. Refused because
   * somebody saved first, theirs is read, this page is merged into it block by
   * block, and it is sent again; what was typed while the save was on its way
   * stays on the page, for the next one.
   */
  async function save(): Promise<boolean> {
    if (held === null || editor === null) return false;
    if (!unsaved) return true;
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    setError(null);
    const sentSettings = settings;
    const first = editor.getJSON() as Doc;
    let over = held;
    let base = baseOf();
    let mine = first;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const written = await saveDocument(over.id, mine, over.revision, sentSettings, imported.current ? 'IMPORT' : undefined, live.viewer);
          imported.current = false;
          setHeld(written);
          setSaved(JSON.stringify({ content: settled(mine), settings: sentSettings }));
          if (mine !== first) {
            // Merged with somebody else's: the page shows the merge, with anything typed meanwhile kept on top.
            const current = editor.getJSON() as Doc;
            show(JSON.stringify(current) === JSON.stringify(first) ? mine : { type: 'doc', content: mergeLines(blocksOf(first), blocksOf(current), blocksOf(mine)) });
          }
          return true;
        } catch (cause) {
          if (!(cause instanceof ApiError && cause.code === 'DocumentChanged')) throw cause;
          const found = await fetchDocument(over.id);
          if (found === null) throw cause;
          const theirs = normal(contentOf(found));
          mine = { type: 'doc', content: mergeLines(blocksOf(base), blocksOf(mine), blocksOf(theirs)) };
          base = theirs;
          over = found;
        }
      }
      return false;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the document.'));
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  // Saved as it is written, once it has been still for Admin Settings' pause; not while a model writes in it.
  useAutosave(unsaved, `${tick}|${JSON.stringify(settings)}`, answering, save);

  async function rename() {
    if (naming === null || held === null) return;
    const called = naming.trim();
    setNaming(null);
    if (called === '' || called === held.name) return;
    try {
      const renamed = await renameDocument(held.id, called);
      setHeld({ ...held, name: renamed.name, revision: renamed.revision });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not rename the document.'));
    }
  }

  const back = `/workspace/${workspaceId}/design/documents`;
  const guard = useLeaveGuard({ unsaved, backTo: back, save });

  const keys = useRef({ save });
  keys.current = { save };
  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      if (matches(event, saveKey)) {
        event.preventDefault();
        void keys.current.save();
      }
    };
    document.addEventListener('keydown', pressed);
    return () => document.removeEventListener('keydown', pressed);
  }, [saveKey]);

  /** A document as the server holds it now, taken onto the page as one step undo goes back over. */
  function take(found: DesignDocument) {
    if (editor === null) return;
    const before = editor.state.doc;
    editor.commands.setContent(contentOf(found), { emitUpdate: false });
    if (writingNow.current) {
      const after = editor.state.doc;
      const start = before.content.findDiffStart(after.content);
      const end = before.content.findDiffEnd(after.content);
      if (start !== null) setChanged({ from: start, to: Math.max(start, end?.b ?? start) });
    }
    setHeld(found);
    setSettings(settingsOf(found));
    setSaved(fingerprint(editor, settingsOf(found)));
  }

  /**
   * Puts the version Restore asked about back. What is on screen is saved first,
   * so it is a version too and nothing typed is lost; then the server writes the
   * version as a save of its own and the page takes the document up as it now is.
   */
  async function restore(asked: OpenVersion) {
    if (held === null || editor === null || asked.entry.id === null) return;
    if (unsaved && !(await save())) throw new Error(t('Could not save the document.'));
    await restoreComponentRevision(asked.entry.id);
    const now = await fetchDocument(held.id);
    if (now !== null) {
      take(now);
      setTick((at) => at + 1);
    }
    setVersion(null);
    setRestoring(null);
  }

  /** An empty document in this one's catalog, opened; what is not saved here is left behind, as the question said. */
  async function startNew() {
    if (held === null) return;
    const made = await createDocument(workspaceId, t('Untitled document'), held.catalogId);
    setStarting(null);
    guard.leaveTo(documentPath(workspaceId, made.id));
  }

  /**
   * What is on screen made a document of its own beside this one, and opened:
   * the content and page as they are now, saved or not, while this document
   * stays as it was last saved. Made holding the content, so the copy's history
   * does not start with an empty version; saved once more only for the settings
   * `createDocument` does not take.
   */
  async function saveCopy() {
    if (held === null || editor === null) return;
    const content = editor.getJSON();
    let copy = await createDocument(workspaceId, tf('{name} (copy)', { name: held.name }), held.catalogId, { content, pageSize: settings.pageSize });
    if (copy.orientation !== settings.orientation || copy.margins !== settings.margins || (copy.language ?? '') !== settings.language) {
      copy = await saveDocument(copy.id, content, copy.revision, settings);
    }
    setStarting(null);
    guard.leaveTo(documentPath(workspaceId, copy.id));
  }

  // -- Pictures -------------------------------------------------------------

  function insertPicture(artifact: string, name: string | null, at: number | null) {
    if (editor === null) return;
    const node = { type: 'image', attrs: { artifact, src: documentImageSource(workspaceId, artifact), alt: name } };
    if (at === null) editor.chain().focus().insertContent(node).run();
    else editor.chain().focus().insertContentAt(at, node).run();
  }

  async function insertFiles(files: File[], at: number | null) {
    setError(null);
    for (const file of files) {
      try {
        await refuseOversized([file]);
        const kept = await importDesignImage({ workspaceId, image: await dataUrl(file), name: file.name.replace(/\.[^.]+$/, '') });
        insertPicture(kept.id, kept.name, at);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('Could not keep the picture.'));
      }
    }
  }

  // -- The conversation ----------------------------------------------------

  async function ask(event?: FormEvent<HTMLFormElement>, idea?: string, againAt?: number) {
    event?.preventDefault();
    // Retry: the person's turn at that index goes again, with its files and selection, and what came after it dropped.
    const again = againAt === undefined ? null : (talk[againAt] ?? null);
    const said = (again?.content ?? idea ?? asking).trim();
    if ((said === '' && files.attached.length === 0) || modelId === '' || held === null || answering || files.attaching) return;
    setTalkError(null);
    // The model writes in what is saved, so what is on screen is saved first.
    if (unsaved && !(await save())) return;
    const attachments = again !== null ? (again.attachments ?? []) : files.take();
    // What is selected goes with what is typed; an idea's card speaks of the whole document.
    const selection = again !== null ? (again.selection ?? null) : idea === undefined ? chatSelection : null;
    const sent: DocumentTurn[] = [
      ...(again !== null && againAt !== undefined ? talk.slice(0, againAt) : talk),
      { role: 'user', content: said, ...(attachments.length > 0 ? { attachments } : {}), ...(selection !== null ? { selection } : {}) },
    ];
    setTalk(sent);
    if (again === null) {
      setAsking('');
      if (selection !== null) setChatSelection(null);
    }
    setAnswering(true);
    // Marked where it was asked to work: the selected lines, until a save shows where it really wrote. Without
    // one it may write anywhere, so the whole text is.
    setChanged(selection !== null && editor !== null ? heldSelectionSpan(editor) : null);
    writingNow.current = true;
    let revision = held.revision;
    // The page follows the model while it works: each save it makes appears as it is made.
    const following = window.setInterval(() => {
      fetchDocument(held.id)
        .then((now) => {
          if (now !== null && now.revision !== revision) {
            revision = now.revision;
            take(now);
          }
        })
        .catch(() => undefined);
    }, FOLLOW_MS);
    try {
      const answered =
        modelId === CLAUDE_CODE_MODEL
          ? await askThroughClaudeCode(workspaceId, `the document ${held.name}`, withSelectionsSaid(sent), revision, () => fetchDocument(held.id)).then(
              (asked) => ({ answer: asked.answer, changed: asked.changed, document: asked.item, compacted: null }),
            )
          : await askKept(held.id, sent, false);
      setTalk(afterAnswer(sent, answered.answer, answered.compacted));
      if (answered.changed && answered.document !== null && answered.document.revision !== revision) take(answered.document);
    } catch (cause) {
      setTalkError(cause instanceof Error ? cause.message : t('The model could not answer.'));
      const now = await fetchDocument(held.id).catch(() => null);
      if (now !== null && now.revision !== revision) take(now);
    } finally {
      window.clearInterval(following);
      writingNow.current = false;
      setAnswering(false);
    }
  }

  /**
   * Asks through a kept question: the server answers it whoever is waiting,
   * and its id is held for this tab until the answer is drawn, so a reload in
   * the middle waits for the same answer rather than losing it.
   */
  async function askKept(id: string, sent: DocumentTurn[], readOnly: boolean) {
    const askId = await beginDocumentAsk(id, modelId, sent, readOnly);
    try {
      sessionStorage.setItem(askKey(id), askId);
    } catch {
      // Not kept: a reload then loses this answer, as every answer used to.
    }
    try {
      return await settledAsk(id, askId);
    } finally {
      try {
        sessionStorage.removeItem(askKey(id));
      } catch {
        // Nothing to let go of.
      }
    }
  }

  /** A kept question's answer, and the document again where the answer changed it. */
  async function settledAsk(id: string, askId: string) {
    const settled = await awaitEditorAsk(askId);
    if (settled.status === 'FAILED') throw new Error(settled.error ?? t('The model could not answer.'));
    const document = settled.changed === true ? await fetchDocument(id).catch(() => null) : null;
    return { answer: settled.answer ?? '', changed: document !== null, document, compacted: settled.compacted ?? null };
  }

  /*
   * A question asked before this page was loaded again - a reload in the
   * middle of an answer - is waited for as though it had just been sent: the
   * working row, the page following the model's saves, and the answer under
   * the question when it comes.
   */
  const resumed = useRef(false);
  useEffect(() => {
    if (held === null || resumed.current) return;
    resumed.current = true;
    let askId: string | null = null;
    try {
      askId = sessionStorage.getItem(askKey(held.id));
    } catch {
      askId = null;
    }
    if (askId === null) return;
    const waitingFor = askId;
    const id = held.id;
    let revision = held.revision;
    setAnswering(true);
    writingNow.current = true;
    const following = window.setInterval(() => {
      fetchDocument(id)
        .then((now) => {
          if (now !== null && now.revision !== revision) {
            revision = now.revision;
            take(now);
          }
        })
        .catch(() => undefined);
    }, FOLLOW_MS);
    settledAsk(id, waitingFor)
      .then((answered) => {
        setTalk((was) => afterAnswer(was, answered.answer, answered.compacted));
        if (answered.document !== null && answered.document.revision !== revision) take(answered.document);
      })
      .catch((cause: unknown) => setTalkError(cause instanceof Error ? cause.message : t('The model could not answer.')))
      .finally(() => {
        window.clearInterval(following);
        writingNow.current = false;
        setAnswering(false);
        try {
          sessionStorage.removeItem(askKey(id));
        } catch {
          // Nothing to let go of.
        }
      });
    // Once, for the document this page opened on; `take` and the setters are the page's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held]);

  /**
   * A turn that asks about the document rather than in it: Explain and
   * Summarise. The model is offered only the tools that read it, so nothing is
   * saved, the page is not followed and stays editable, and the answer is in
   * the chat. The whole document is summarised as it is saved, so what is on
   * screen is saved first; a selection travels in the turn itself.
   */
  async function consult(said: string, wholeDocument: boolean) {
    if (modelId === '' || held === null || answering || consulting) return;
    setTalkError(null);
    if (wholeDocument && unsaved && !(await save())) return;
    const sent: DocumentTurn[] = [...talk, { role: 'user', content: said }];
    setTalk(sent);
    setConsulting(true);
    try {
      const answered =
        modelId === CLAUDE_CODE_MODEL
          ? { answer: await askClaudeCode(workspaceId, { label: `the document ${held.name}`, path: window.location.pathname }, sent), compacted: null }
          : await askKept(held.id, sent, true);
      setTalk(afterAnswer(sent, answered.answer, answered.compacted));
    } catch (cause) {
      setTalkError(cause instanceof Error ? cause.message : t('The model could not answer.'));
    } finally {
      setConsulting(false);
    }
  }

  const quoted = (words: string) => `“${words.trim()}”`;

  // -- The suggestion while typing -------------------------------------------

  const caret = editor === null ? null : aroundCaret(editor.state);
  const inCode = editor?.isActive('codeBlock') ?? false;
  const typed = caret === null ? '' : `${caret.blockStart}\u0000${caret.inBlock}`;
  const sheetOfCaret = () => {
    if (editor === null) return 1;
    const paper = editor.view.dom.closest('[data-testid="document-paper"]')?.getBoundingClientRect();
    if (paper === undefined) return 1;
    const top = editor.view.coordsAtPos(editor.state.selection.head).top;
    return Math.max(1, Math.floor((top - paper.top) / fit / (geometry.height + geometry.gap)) + 1);
  };
  const { rest } = useInlineCompletion({
    pause: completing ? completionPause : null,
    text: typed,
    ready:
      editor !== null &&
      held !== null &&
      !answering &&
      editor.isFocused &&
      editor.state.selection.empty &&
      caret !== null &&
      caret.atEnd &&
      caret.inBlock.trim() !== '' &&
      !inCode,
    scope: held?.id ?? null,
    ask: (_asked, signal) =>
      held === null || editor === null
        ? Promise.resolve(null)
        : fetchDocumentCompletion(
            held.id,
            { before: aroundCaret(editor.state).before.slice(-SENT_BEFORE), after: aroundCaret(editor.state).after.slice(0, SENT_BEFORE / 4), page: sheetOfCaret() },
            signal,
          ),
  });
  const ghost = completing && caret !== null && caret.atEnd && !inCode ? rest(typed) : null;
  useEffect(() => {
    if (editor === null || editor.isDestroyed) return;
    suggest(editor, ghost);
  }, [editor, ghost]);

  // -- Grammar -----------------------------------------------------------------

  const language = settings.language !== '' ? settings.language : currentLanguage();

  const applyGrammar = useCallback(() => {
    if (editor === null) return;
    const marks: GrammarMark[] = [];
    for (const block of textblocks(editor.state.doc)) {
      const found = checked.current.get(`${language}\u0000${block.text}`);
      if (found === undefined) continue;
      for (const match of found) {
        const from = block.positions[match.offset];
        const last = block.positions[match.offset + match.length - 1];
        if (from === undefined || last === undefined) continue;
        // A finding wholly inside a link's name is about another document's name, which nobody can correct here.
        if (block.standIns.slice(match.offset, match.offset + match.length).every((one) => one)) continue;
        const word = block.text.slice(match.offset, match.offset + match.length);
        if (ignored.current.has(`${match.rule}\u0000${word}`)) continue;
        marks.push({ from, to: last + 1, message: match.message, replacements: match.replacements, rule: match.rule, spelling: match.spelling });
      }
    }
    markGrammar(editor, marks);
  }, [editor, language]);

  useEffect(() => {
    if (editor === null || held === null) return;
    if (!grammarOn || grammar === null) {
      markGrammar(editor, []);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        // Only paragraphs not checked as they now read: an unchanged one is not asked about again.
        for (const block of textblocks(editor.state.doc)) {
          if (controller.signal.aborted) return;
          const key = `${language}\u0000${block.text}`;
          if (checked.current.has(key) || block.text.length > grammar.textMost) continue;
          try {
            checked.current.set(key, await checkGrammar(language, block.text, controller.signal));
          } catch {
            if (controller.signal.aborted) return;
          }
        }
        if (!controller.signal.aborted) applyGrammar();
      })();
    }, grammar.pauseMillis);
    applyGrammar();
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // The tick is every change to the document.
  }, [editor, held, grammarOn, grammar, language, tick, applyGrammar]);

  // -- Formatting --------------------------------------------------------------

  const can = editor !== null && !answering;
  const run = (go: (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => {
    if (editor === null) return;
    go(editor.chain().focus()).run();
  };
  const active = (name: string, attrs?: Record<string, unknown>) => editor?.isActive(name, attrs) ?? false;
  const blockStyle = active('heading', { level: 1 })
    ? 'h1'
    : active('heading', { level: 2 })
      ? 'h2'
      : active('heading', { level: 3 })
        ? 'h3'
        : 'p';

  function link() {
    if (editor === null) return;
    const was = (editor.getAttributes('link').href as string | undefined) ?? '';
    const href = window.prompt(t('Link address'), was);
    if (href === null) return;
    if (href.trim() === '') run((chain) => chain.extendMarkRange('link').unsetLink());
    else run((chain) => chain.extendMarkRange('link').setLink({ href: href.trim() }));
  }

  const tool = (label: string, icon: string, on: boolean, act: () => void, testid: string, disabled = !can) => (
    <button
      type="button"
      className={`${shell.tool} ${on ? wire.toolOn : ''}`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={act}
      disabled={disabled}
      aria-pressed={on}
      title={label}
      aria-label={label}
      data-testid={testid}
    >
      <img src={icon} alt="" width={16} height={16} />
    </button>
  );

  if (missing) {
    return (
      <AppShell title={t('Document editor')} user={shellUser(session)} workspacePath={`/workspace/${workspaceId}`} showAdmin={session.admin} onSignOut={onSignOut} sidebar={null} hideSidebar>
        <p className={styles.missing}>
          {t('There is no such document here.')}{' '}
          <Link to={`/workspace/${workspaceId}/design/documents`} data-testid="missing-back">
            {t('Back to documents')}
          </Link>
        </p>
      </AppShell>
    );
  }

  return (
    <AppShell
      title={held?.name || t('Document editor')}
      user={shellUser(session)}
      workspacePath={`/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={null}
      hideSidebar
      fills
    >
      <div className={shell.toolbar}>
        <button
          type="button"
          className={shell.back}
          onClick={() => {
            if (!askBeforeLeaving(back)) navigate(back);
          }}
          data-testid="document-back"
        >
          ← {t('Documents')}
        </button>
        {naming !== null ? (
          <input
            className={shell.titleInput}
            value={naming}
            onChange={(event) => setNaming(event.target.value)}
            onBlur={() => void rename()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void rename();
              if (event.key === 'Escape') setNaming(null);
            }}
            aria-label={t('Name')}
            autoFocus
            data-testid="document-title-input"
          />
        ) : (
          <button type="button" className={shell.toolbarTitle} onClick={() => setNaming(held?.name ?? '')} title={t('Rename the document')} data-testid="document-title">
            {held?.name ?? ''}
          </button>
        )}
        {naming === null && (
          <button type="button" className={shell.tool} onClick={() => setNaming(held?.name ?? '')} title={t('Rename the document')} aria-label={t('Rename the document')}>
            <img src={pencilIcon} alt="" width={14} height={14} />
          </button>
        )}
        {unsaved && (
          <span className={shell.unsavedMark} data-testid="document-unsaved">
            {t('Unsaved')}
          </span>
        )}
        <Presence others={live.others} />
        <div className={shell.toolbarRight}>
          <div className={styles.modes} role="group" aria-label={t('Mode')}>
            <span className={`${styles.mode} ${styles.modeOn}`} aria-current="true">
              {t('Edit')}
            </span>
            <Link
              className={styles.mode}
              to={held === null ? '#' : documentPath(workspaceId, held.id, true)}
              onClick={(event) => {
                if (held === null) return;
                const to = documentPath(workspaceId, held.id, true);
                event.preventDefault();
                if (!askBeforeLeaving(to)) navigate(to);
              }}
              data-testid="document-to-view"
            >
              <img src={eyeIcon} alt="" width={14} height={14} />
              {t('View')}
            </Link>
          </div>
          <span className={shell.toolbarGap} aria-hidden="true" />
          <CompletionSwitch
            workspaceId={workspaceId}
            completing={completing}
            pause={completionPause}
            onToggle={() => setAutocomplete(completing ? 'off' : '')}
            onChosen={setCompletionPause}
            className={styles.switch}
            onClassName={styles.switchOn}
            testId="document-autocomplete"
          />
          <button
            type="button"
            className={`${styles.switch} ${grammarOn ? styles.switchOn : ''}`}
            onClick={() => setGrammarSieve(grammarOn ? 'off' : '')}
            aria-pressed={grammarOn}
            title={t('Grammar')}
            data-testid="document-grammar"
          >
            {t('Grammar')}
          </button>
          <span className={shell.toolbarGap} aria-hidden="true" />
          <button
            type="button"
            className={form.ghost}
            onClick={() => void consult(t('Summarise the whole document.'), true)}
            disabled={held === null || modelId === '' || answering || consulting}
            title={t('Summarise the document in the chat')}
            data-testid="document-summarise"
          >
            {t('Summarise')}
          </button>
          <div className={styles.menuHolder}>
            <button type="button" className={form.ghost} onClick={() => setPageMenu((open) => !open)} aria-expanded={pageMenu} data-testid="document-page-settings">
              {t('Page')}
            </button>
            {pageMenu && (
              <div className={styles.menu} data-testid="document-page-menu">
                <label className={styles.menuField}>
                  <span>{t('Size')}</span>
                  <select
                    value={settings.pageSize}
                    onChange={(event) => setSettings({ ...settings, pageSize: event.target.value as PageSize })}
                    data-testid="document-page-size"
                  >
                    {PAGE_SIZES.map((one) => (
                      <option key={one.value} value={one.value}>
                        {one.value === 'LETTER' ? t('Letter') : one.value === 'LEGAL' ? t('Legal') : one.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={styles.menuField}>
                  <span>{t('Orientation')}</span>
                  <select
                    value={settings.orientation}
                    onChange={(event) => setSettings({ ...settings, orientation: event.target.value as Orientation })}
                    data-testid="document-orientation"
                  >
                    {ORIENTATIONS.map((one) => (
                      <option key={one} value={one}>
                        {one === 'PORTRAIT' ? t('Portrait') : t('Landscape')}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={styles.menuField}>
                  <span>{t('Margins')}</span>
                  <select
                    value={settings.margins}
                    onChange={(event) => setSettings({ ...settings, margins: event.target.value as Margins })}
                    data-testid="document-margins"
                  >
                    {MARGIN_SETTINGS.map((one) => (
                      <option key={one} value={one}>
                        {one === 'NORMAL' ? t('Normal') : one === 'NARROW' ? t('Narrow') : t('Wide')}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={styles.menuField}>
                  <span>{t('Language')}</span>
                  <select value={settings.language} onChange={(event) => setSettings({ ...settings, language: event.target.value })} data-testid="document-language">
                    <option value="">{t('Your language')}</option>
                    <option value="en">{t('English')}</option>
                    <option value="pl">{t('Polish')}</option>
                  </select>
                </label>
              </div>
            )}
          </div>
          <button
            type="button"
            className={`${form.ghost} ${historyOpen ? wire.toolOn : ''}`}
            onClick={() => {
              setHistoryOpen((was) => !was);
              setVersion(null);
            }}
            aria-pressed={historyOpen}
            disabled={held === null}
            data-testid="document-history"
          >
            {t('History')}
          </button>
          <DocumentImportMenu documentId={held?.id ?? null} editor={answering ? null : editor} onImported={() => (imported.current = true)} />
          <DocumentExportMenu documentId={held?.id ?? null} name={held?.name ?? ''} beforeExport={save} />
          <SharePopover
            url={held === null ? null : `${window.location.origin}/workspace/${workspaceId}/design/documents/${held.id}`}
            disabled={held === null}
            buttonClassName={`${form.ghost} ${shell.toolbarButton}`}
            testIdPrefix="document"
          />
          {/* A new document, and this one saved as a new one, beside Save as the image editor has them; each asked about first. */}
          <button type="button" className={form.ghost} onClick={() => (unsaved ? setStarting('new') : void startNew())} disabled={held === null || answering} title={t('Start a new document')} data-testid="document-new">
            {t('New')}
          </button>
          <button
            type="button"
            className={form.ghost}
            onClick={() => (unsaved ? setStarting('copy') : void saveCopy())}
            disabled={held === null || editor === null || answering || busy}
            title={t('Saves what is on screen as a new document and leaves this one as it was')}
            data-testid="document-save-copy"
          >
            {t('Save as copy')}
          </button>
          <button type="button" className={form.ghost} onClick={() => held !== null && setDeleting({ id: held.id, name: held.name })} disabled={held === null || answering} data-testid="document-delete">
            {t('Delete')}
          </button>
        </div>
      </div>

      <div className={shell.editor}>
        <div className={styles.column} data-testid="document-canvas">
          <div className={styles.formatBar} role="toolbar" aria-label={t('Formatting')} data-testid="document-toolbar">
            {tool(t('Undo'), undoIcon, false, () => run((chain) => chain.undo()), 'document-undo', !can || !(editor?.can().undo() ?? false))}
            {tool(t('Redo'), redoIcon, false, () => run((chain) => chain.redo()), 'document-redo', !can || !(editor?.can().redo() ?? false))}
            <span className={shell.toolbarGap} aria-hidden="true" />
            <select
              className={styles.blockStyle}
              value={blockStyle}
              onChange={(event) => {
                const chosen = event.target.value;
                if (chosen === 'p') run((chain) => chain.setParagraph());
                else run((chain) => chain.setHeading({ level: Number(chosen.slice(1)) as 1 | 2 | 3 }));
              }}
              disabled={!can}
              aria-label={t('Text style')}
              data-testid="document-block-style"
            >
              <option value="p">{t('Paragraph')}</option>
              <option value="h1">{t('Heading 1')}</option>
              <option value="h2">{t('Heading 2')}</option>
              <option value="h3">{t('Heading 3')}</option>
            </select>
            <span className={shell.toolbarGap} aria-hidden="true" />
            {tool(t('Bold'), boldIcon, active('bold'), () => run((chain) => chain.toggleBold()), 'document-bold')}
            {tool(t('Italic'), italicIcon, active('italic'), () => run((chain) => chain.toggleItalic()), 'document-italic')}
            {tool(t('Underline'), underlineIcon, active('underline'), () => run((chain) => chain.toggleUnderline()), 'document-underline')}
            {tool(t('Strikethrough'), strikeIcon, active('strike'), () => run((chain) => chain.toggleStrike()), 'document-strike')}
            {tool(t('Inline code'), codeIcon, active('code'), () => run((chain) => chain.toggleCode()), 'document-code')}
            {tool(t('Link'), linkIcon, active('link'), link, 'document-link')}
            <DocumentColour editor={editor} disabled={!can} />
            <span className={shell.toolbarGap} aria-hidden="true" />
            {tool(t('Bulleted list'), listIcon, active('bulletList'), () => editor !== null && toggleListKind(editor, 'bulletList'), 'document-bullets')}
            {tool(t('Numbered list'), listOrderedIcon, active('orderedList'), () => editor !== null && toggleListKind(editor, 'orderedList'), 'document-numbers')}
            {tool(t('To-do list'), listTodoIcon, active('taskList'), () => editor !== null && toggleListKind(editor, 'taskList'), 'document-todo')}
            {tool(t('Quote'), quoteIcon, active('blockquote'), () => run((chain) => chain.toggleBlockquote()), 'document-quote')}
            <button
              type="button"
              className={`${shell.tool} ${styles.wordTool} ${active('codeBlock') ? wire.toolOn : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => run((chain) => chain.toggleCodeBlock())}
              disabled={!can}
              aria-pressed={active('codeBlock')}
              title={t('Code block')}
              aria-label={t('Code block')}
              data-testid="document-code-block-tool"
            >
              {'{ }'}
            </button>
            <span className={shell.toolbarGap} aria-hidden="true" />
            {tool(t('Table'), tableIcon, active('table'), () => run((chain) => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true })), 'document-table')}
            {tool(t('Upload a picture'), imageIcon, false, () => upload.current?.click(), 'document-image-upload')}
            <button
              type="button"
              className={`${shell.tool} ${styles.wordTool}`}
              onClick={() => setPicking(true)}
              disabled={!can}
              title={t('A picture from Orknux')}
              aria-label={t('A picture from Orknux')}
              data-testid="document-image-pick"
            >
              {t('Pictures')}
            </button>
            <button
              type="button"
              className={`${shell.tool} ${styles.wordTool}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setLinking(true)}
              disabled={!can}
              title={t('Link a document')}
              aria-label={t('Link a document')}
              data-testid="document-link-document"
            >
              {t('Documents')}
            </button>
            {tool(t('Horizontal line'), minusIcon, false, () => run((chain) => chain.setHorizontalRule()), 'document-rule')}
            {tool(t('Page break'), pageBreakIcon, false, () => run((chain) => chain.setPageBreak()), 'document-page-break-tool')}
            <span className={shell.toolbarGap} aria-hidden="true" />
            {tool(t('Dark page'), moonIcon, darkPage, () => setPageShade(darkPage ? '' : 'dark'), 'document-dark-page', false)}
            <span ref={setFindSlot} className={styles.findSlot} data-testid="document-find-slot" />
            <span className={styles.pageCount} data-testid="document-page-count">
              {tf('{count} pages', { count: pages })}
            </span>
            <input
              ref={upload}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              hidden
              multiple
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = '';
                if (files.length > 0) void insertFiles(files, null);
              }}
              data-testid="document-image-file"
            />
          </div>
        <div className={styles.body}>
        {version !== null && (
          <DocumentVersionView
            version={version}
            onRestore={version.entry.id === null || answering ? undefined : () => setRestoring(version)}
            onClose={() => setVersion(null)}
          />
        )}
        {editor !== null && <DocumentSide editor={editor} scope={scope} tick={tick} mentionedBy={mentions ?? undefined} onOpen={(id) => openDocument(id)} />}
        <div className={styles.canvas} ref={scope}>
          <DocumentFind editor={editor} replacing scope={scope} open={finding} onOpen={setFinding} slot={findSlot} />
          {held === null || editor === null ? (
            <div className={styles.loading}>{error === null ? <Loader /> : <p role="alert">{error}</p>}</div>
          ) : (
            <>
            {fit < 1 && answering && <WritingPill><Loader label={t('Writing…')} delay={0} size={20} /></WritingPill>}
            <div className={styles.desk} data-document-page={darkPage ? 'dark' : undefined} data-testid="document-desk">
              {/* The room the shrunk paper takes on the desk; a transform alone leaves the full-size room behind it. */}
              <div style={fit === 1 ? undefined : { width: geometry.width * fit, height: fittedHeight }} data-testid="document-paper-fit" data-fit={fit}>
              <div
                ref={fitted}
                style={{ position: 'relative', ...(fit === 1 ? {} : { width: geometry.width, transform: `scale(${fit})`, transformOrigin: '0 0' }) }}
                onMouseMove={(event) => {
                  // In the paper's own pixels, so somebody else's pointer lands on the same word whatever either is shrunk to.
                  const box = event.currentTarget.getBoundingClientRect();
                  live.point((event.clientX - box.left) / fit, (event.clientY - box.top) / fit);
                }}
                onMouseLeave={() => live.point(null, null)}
              >
                <DocumentPaper
                  editor={editor}
                  geometry={geometry}
                  pages={pages}
                  writing={answering ? <Loader label={t('Writing…')} delay={0} size={20} /> : null}
                  changed={changed}
                  pillApart={fit < 1}
                />
                <LivePointers pointers={live.pointers} place={(x, y) => ({ left: x, top: y })} />
              </div>
              </div>
            </div>
            </>
          )}
          {editor !== null && held !== null && (
            <DocumentSelectionTools
              editor={editor}
              documentId={held.id}
              modelId={modelId}
              canAsk={modelId !== '' && !answering && !consulting}
              language={settings.language !== '' ? settings.language : currentLanguage()}
              scope={scope}
              onExplain={(words) => void consult(`${t('Explain this, as it is used in the document:')}\n${quoted(words)}`, false)}
              onSummarise={(words) => void consult(`${t('Summarise this part of the document:')}\n${quoted(words)}`, false)}
            />
          )}
          {picked !== null && (
            <div className={styles.grammarCard} style={{ left: picked.left, top: picked.top }} role="dialog" data-testid="document-grammar-card">
              <p className={styles.grammarMessage}>{picked.mark.message}</p>
              <div className={styles.grammarFixes}>
                {picked.mark.replacements.map((replacement) => (
                  <button
                    key={replacement}
                    type="button"
                    className={styles.grammarFix}
                    onClick={() => {
                      if (editor === null) return;
                      editor.chain().focus().insertContentAt({ from: picked.mark.from, to: picked.mark.to }, replacement).run();
                      setPicked(null);
                    }}
                    data-testid="document-grammar-replacement"
                  >
                    {replacement}
                  </button>
                ))}
              </div>
              <div className={styles.grammarActions}>
                <button
                  type="button"
                  className={form.ghost}
                  onClick={() => {
                    if (editor === null) return;
                    ignored.current.add(`${picked.mark.rule}\u0000${editor.state.doc.textBetween(picked.mark.from, picked.mark.to)}`);
                    setPicked(null);
                    applyGrammar();
                  }}
                  data-testid="document-grammar-ignore"
                >
                  {t('Ignore')}
                </button>
                <button type="button" className={form.ghost} onClick={() => setPicked(null)}>
                  {t('Close')}
                </button>
              </div>
            </div>
          )}
        </div>
        </div>
        </div>

        <div className={`${shell.panel} ${wire.panel}`} data-testid="document-panel">
          {historyOpen && held !== null ? (
            <DocumentHistory
              documentId={held.id}
              revision={held.revision}
              openKey={version === null ? null : (version.entry.id ?? 'current')}
              onOpen={setVersion}
            />
          ) : (
          <DesignChat
            prefix="document"
            firstName={firstName}
            question={t('What shall we write?')}
            ideas={IDEAS}
            ready={held !== null}
            talk={talk}
            answering={answering || consulting}
            talkError={talkError}
            onClear={() => {
              setTalk([]);
              setTalkError(null);
            }}
            working={consulting ? t('Thinking…') : t('Writing…')}
            asking={asking}
            onAsking={setAsking}
            onAsk={(event, idea, againAt) => void ask(event, idea, againAt)}
            models={models}
            modelId={modelId}
            onModel={choose}
            placeholder={t('Describe what to write')}
            inputLabel={t('What to write')}
            files={files}
            selection={chatSelection}
            onDropSelection={() => setChatSelection(null)}
            onSelectionHover={(on) => editor !== null && strengthenHeldSelection(editor, on)}
            onShowSelection={() => editor !== null && showHeldSelection(editor)}
            footer={
              <>
                {error !== null && held !== null && (
                  <p className={form.error} role="alert">
                    {error}
                  </p>
                )}
                <span className={wire.count}>{tf('{count} words', { count: held?.words ?? 0 })}</span>
              </>
            }
          />
          )}
        </div>
      </div>

      <DocumentLinkPickerDialog
        open={linking}
        workspaceId={workspaceId}
        exceptId={documentId}
        onClose={() => setLinking(false)}
        onPick={(picked) => {
          setLinking(false);
          run((chain) => chain.insertContent({ type: 'documentLink', attrs: { document: Number(picked.id), name: picked.name } }));
        }}
      />
      <DesignPicturePickerDialog
        open={picking}
        workspaceId={workspaceId}
        title={t('A picture from Orknux')}
        onClose={() => setPicking(false)}
        onPick={(picture: Artifact) => {
          setPicking(false);
          insertPicture(picture.id, picture.name ?? picture.prompt, null);
        }}
      />
      <DocumentDeleteDialog
        workspaceId={workspaceId}
        document={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => navigate(`/workspace/${workspaceId}/design/documents`)}
      />
      <ConfirmDialog
        subject={restoring === null ? null : new Date(restoring.entry.savedAt).toLocaleString()}
        kind="restoreDocumentVersion"
        onClose={() => setRestoring(null)}
        onConfirm={() => (restoring === null ? Promise.resolve() : restore(restoring))}
      />
      <ConfirmDialog
        subject={starting === 'new' ? (held?.name ?? '') : null}
        kind="newDocument"
        onClose={() => setStarting(null)}
        onConfirm={startNew}
      />
      <ConfirmDialog
        subject={starting === 'copy' ? (held?.name ?? '') : null}
        kind="copyDocument"
        onClose={() => setStarting(null)}
        onConfirm={saveCopy}
      />
      <UnsavedWorkDialog
        subject={guard.asking ? (held?.name ?? t('This document')) : null}
        creating={false}
        onStay={guard.stay}
        onLeave={guard.leave}
        onSaveAndLeave={guard.saveAndLeave}
      />
    </AppShell>
  );
}

/** The desk's padding each side, as `.desk` sets it: the paper fits inside it. */
const DESK_PADDING = 24;

/** Below this the paper is not shrunk further: the desk scrolls sideways instead, as it always did. */
const SMALLEST_FIT = 0.6;

/**
 * How much the paper is shrunk to fit the desk beside the outline and the
 * writing panel: one where it fits, less where it does not.
 *
 * A sheet is as wide as the paper it is set to - A4 is 794px - and at 1280
 * with the outline and the panel open the desk had about 700, so the right of
 * every page, paragraph ends and a table's last column, ran under the panel's
 * edge and was reached only by scrolling sideways. The sheet is not narrowed
 * instead, because its width is what the text wraps and the pages break at,
 * and those have to be what an export prints. It is drawn smaller with a
 * transform rather than CSS `zoom`: zoom lays the text out again at the
 * smaller size, where the glyphs round differently, and a paragraph of six
 * lines became five - the pages broke somewhere else at every window width.
 * What measures the paper on the screen divides by `drawnScale`.
 */
function usePaperFit(desk: RefObject<HTMLDivElement | null>, paperWidth: number): number {
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const element = desk.current;
    if (element === null) return;
    const measure = () => {
      const room = element.clientWidth - 2 * DESK_PADDING;
      if (room <= 0) return;
      // Two decimals, so a scrollbar coming and going does not redraw the paper by a hair each time.
      const next = Math.max(SMALLEST_FIT, Math.min(1, Math.floor((room / paperWidth) * 100) / 100));
      setFit(next);
    };
    measure();
    const watching = new ResizeObserver(measure);
    watching.observe(element);
    return () => watching.disconnect();
  }, [desk, paperWidth]);
  return fit;
}

/**
 * How tall the shrunk paper is drawn, followed as pages come and go; nothing to
 * say at full size. `drawn` is whether the paper is on the desk yet: the fit is
 * known before the document arrives, and an effect that ran then would find no
 * paper and never look again.
 */
function useDrawnHeight(paper: RefObject<HTMLDivElement | null>, fit: number, drawn: boolean): number | undefined {
  const [height, setHeight] = useState<number | undefined>(undefined);
  useEffect(() => {
    const element = paper.current;
    if (element === null || fit === 1 || !drawn) {
      setHeight(undefined);
      return;
    }
    const measure = () => setHeight(Math.ceil(element.offsetHeight * fit));
    measure();
    const watching = new ResizeObserver(measure);
    watching.observe(element);
    return () => watching.disconnect();
  }, [paper, fit, drawn]);
  return height;
}
