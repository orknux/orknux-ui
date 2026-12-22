import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { useLocation } from 'react-router-dom';

import { awaitQuickChat, beginQuickChat, clearQuickChatThread, fetchQuickChatThread, stopQuickChat } from '../api/quickChat';
import type { QuickChatAsked } from '../api/quickChat';
import { fetchClaudeCodeChat } from '../api/chat';
import type { QuickChatSuggestion } from '../api/quickChat';
import type { QuickChatToolSuggestion, QuickChatTurn } from '../api/quickChat';
import { fetchWorkspace } from '../api/workspaces';
import { fetchModels } from '../api/models';
import type { Model } from '../api/models';
import { fetchWorkspaceAgents } from '../api/agents';
import type { Agent } from '../api/agents';
import activityIcon from '../assets/activity.svg';
import alertIcon from '../assets/alert-triangle.svg';
import botIcon from '../assets/bot.svg';
import helpIcon from '../assets/circle-help.svg';
import scanIcon from '../assets/scan-search.svg';
import type { MarkdownProps } from './Markdown';
import { CopyButton } from './CopyButton';
import { SaidByPerson } from '../pages/chat/SaidByPerson';
import { pasteAsCode } from './pastedCode';
import { ResizeHandle, useDragSize, useWindowHeight } from './DragSize';
import { PAGES } from '../navigation';
import { pageSubject } from '../session/pageSubject';
import styles from './QuickChat.module.css';
import { t, tf } from '../i18n';
import eraserIcon from '../assets/eraser.svg';

/*
 * What an answer is drawn with, fetched once the panel is first opened. This
 * panel sits in the corner of every page, and with these imported it brought
 * the markdown renderer, KaTeX, highlight.js and Monaco into the first
 * download of every page - several megabytes for a phone that had not asked a
 * question.
 */
const loadMarkdown = () => import('./Markdown');
const Markdown = lazy(() => loadMarkdown().then(({ Markdown: Drawn }) => ({ default: (props: MarkdownProps) => <Drawn {...props} /> })));
const CodeSuggestion = lazy(() => import('./CodeSuggestion').then((module) => ({ default: module.CodeSuggestion })));
const ToolSuggestion = lazy(() => import('./ToolSuggestion').then((module) => ({ default: module.ToolSuggestion })));

export interface QuickChatProps {
  /** The workspace it asks about, or undefined while none is known. */
  workspacePath?: string;
  /** Who is asking, for the greeting; the first word is used. */
  userName?: string;
}

/** A question somebody is likely to have on any page, offered before they have typed one. */
interface Idea {
  icon: string;
  title: () => string;
  line: () => string;
  prompt: () => string;
}

const IDEAS: Idea[] = [
  {
    icon: helpIcon,
    title: () => t('What is this page for?'),
    line: () => t('What it shows and what I can do here'),
    prompt: () => t('What is this page for, and what can I do on it?'),
  },
  {
    icon: scanIcon,
    title: () => t('Explain what I see'),
    line: () => t('What is on screen, in plain words'),
    prompt: () => t('Explain what is on this page right now, in plain words.'),
  },
  {
    icon: alertIcon,
    title: () => t('What went wrong lately?'),
    line: () => t('Recent failed runs and why'),
    prompt: () => t('Which runs failed in this workspace recently, and why?'),
  },
  {
    icon: activityIcon,
    title: () => t('Sum up this workspace'),
    line: () => t('Workflows, agents and what they did'),
    prompt: () => t('Sum up this workspace: its workflows, its agents and what ran recently.'),
  },
];

/**
 * What the interface calls the page somebody is on.
 *
 * Read from the same list the router and Quick actions read, matched by shape rather
 * than by string: `/workspace/12/executions/9` is the run page, and the label
 * that page carries is what the model should be told. A page with no label of
 * its own — a particular run, a particular function — borrows the label of the
 * list it belongs to, which is still the right word for where somebody is.
 */
function labelFor(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);

  const matches = PAGES.filter((page) => {
    const shape = page.path.split('/').filter(Boolean);
    if (shape.length !== parts.length) return false;
    return shape.every((piece, at) => piece.startsWith(':') || piece === parts[at]);
  });

  const exact = matches.find((page) => page.goTo !== false);
  if (exact?.goTo) return exact.goTo.label;

  // Nothing with a label of its own: walk up to the list it came from.
  for (let depth = parts.length - 1; depth > 0; depth -= 1) {
    const found = PAGES.find((page) => {
      const shape = page.path.split('/').filter(Boolean);
      if (shape.length !== depth) return false;
      return shape.every((piece, at) => piece.startsWith(':') || piece === parts[at]) && page.goTo !== false;
    });
    if (found?.goTo !== undefined && found.goTo !== false) return found.goTo.label;
  }
  return null;
}

/**
 * A small chat that opens over whatever is on screen.
 *
 * Not the Chat page shrunk: there is one conversation, kept on the server and
 * drawn again wherever the panel opens, a choice of who answers rather than of a chat, no files and no voice. It is for the question somebody has *while looking at something* —
 * why did this fail, what is this page for — so the one thing it carries that
 * the Chat page does not is where they are.
 *
 * It appears only where the workspace has chosen a model for it. A button that
 * opens onto an apology is worse than no button.
 */
/**
 * Where this browser remembered that Quick Chat is answered by the person's own
 * Claude Code, for every workspace at once. Still read where a workspace has no
 * choice of its own yet, so a choice made before there was one is kept.
 */
const BY_CLAUDE_KEY = 'orknux.quickChat.claudeCode';
/** Where this browser remembers who answers Quick Chat, per workspace: the key, a dot, the workspace's id. */
const ANSWERER_KEY = 'orknux.quickChat.answeredBy';
/** The answerer that is the person's own Claude Code, as the server spells it. */
const CLAUDE_CODE = 'CLAUDE_CODE';
/** The workspace's own quick chat model: what is sent is no answerer at all, which every server reads as that. */
const WORKSPACE_MODEL = '';

/** Who answers in [workspaceId], as this browser last chose it; the workspace's model where it never chose. */
function rememberedAnswerer(workspaceId: string | undefined): string {
  if (workspaceId === undefined) return WORKSPACE_MODEL;
  try {
    const held = localStorage.getItem(`${ANSWERER_KEY}.${workspaceId}`);
    if (held !== null) return held;
    return localStorage.getItem(BY_CLAUDE_KEY) === 'true' ? CLAUDE_CODE : WORKSPACE_MODEL;
  } catch {
    return WORKSPACE_MODEL;
  }
}

export function QuickChat({ workspacePath, userName }: QuickChatProps) {
  const firstName = userName?.trim().split(/\s+/)[0] ?? '';
  const { pathname } = useLocation();
  const workspaceId = workspacePath?.split('/').filter(Boolean)[1];

  const [offered, setOffered] = useState(false);
  /** Whether the workspace has a quick chat model of its own; My Claude Code alone can still offer the panel. */
  const [modelOffered, setModelOffered] = useState(false);
  /** Whether My Claude Code is offered to this person. */
  const [claudeOffered, setClaudeOffered] = useState(false);
  /** The workspace's chat models and its agents that are switched on and have a model: what else may answer. */
  const [models, setModels] = useState<Model[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  /** Who this person chose to answer here, as remembered: `model:<id>`, `agent:<id>`, CLAUDE_CODE, or '' for the workspace's model. */
  const [chosen, setChosen] = useState<string>(() => rememberedAnswerer(workspaceId));
  useEffect(() => setChosen(rememberedAnswerer(workspaceId)), [workspaceId]);
  /*
   * What may answer, in the picker's order: the workspace's own model, its
   * other chat models, its agents - only where the workspace offers Ask AI on
   * its models at all - and My Claude Code where that is offered.
   */
  const choices: string[] = [
    ...(modelOffered
      ? [WORKSPACE_MODEL, ...models.map((model) => `model:${model.id}`), ...agents.map((agent) => `agent:${agent.id}`)]
      : []),
    ...(claudeOffered ? [CLAUDE_CODE] : []),
  ];
  /*
   * Who answers: the one value the picker shows and every question is sent
   * with. They were two readings of a flag and what was offered, and a choice
   * that is not offered here - a model since removed, an agent switched off,
   * Claude Code in a workspace that lost it - falls back to the first choice
   * in both places at once rather than in one of them.
   */
  const answeredBy = choices.includes(chosen) ? chosen : (choices[0] ?? WORKSPACE_MODEL);
  function choose(answerer: string) {
    setChosen(answerer);
    try {
      if (workspaceId !== undefined) localStorage.setItem(`${ANSWERER_KEY}.${workspaceId}`, answerer);
      // Kept up for a workspace with no choice of its own, as it always was.
      localStorage.setItem(BY_CLAUDE_KEY, answerer === CLAUDE_CODE ? 'true' : 'false');
    } catch {
      // Remembered for this visit only.
    }
  }
  /** Whether this workspace lets it start things; only wording depends on it here. */
  const [mayWrite, setMayWrite] = useState(false);
  const [open, setOpen] = useState(false);
  // Its answers' renderer, on its way as soon as there may be an answer to draw.
  useEffect(() => {
    if (open) void loadMarkdown().catch(() => undefined);
  }, [open]);
  const [said, setSaid] = useState<QuickChatTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [asking, setAsking] = useState(false);
  /** The wait for an answer, so Stop and leaving can end it. Null when nothing is asking. */
  const inFlight = useRef<AbortController | null>(null);
  /** The question being answered, by its id on the server, so Stop can drop it there. */
  const pending = useRef<string | null>(null);
  /*
   * The changes offered, by the turn each was offered in.
   *
   * Beside the conversation rather than in it: a turn is text, and this is a
   * thing with two buttons whose answer goes back into the conversation as the
   * next thing said. Kept after it has been answered, because a card that
   * disappears the moment it is accepted leaves somebody scrolling back for
   * what they just agreed to.
   */
  const [offers, setOffers] = useState<Record<number, { suggestion: QuickChatSuggestion; inEditor: boolean }>>({});
  /** The same, for a change offered to a tool: same rule, different editor. */
  const [toolOffers, setToolOffers] = useState<
    Record<number, { suggestion: QuickChatToolSuggestion; inEditor: boolean }>
  >({});
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (workspaceId === undefined) {
      setOffered(false);
      return;
    }
    let live = true;
    Promise.all([
      fetchWorkspace(workspaceId),
      fetchClaudeCodeChat().catch(() => null),
      // The same choices a chat and a feed summary are held with.
      fetchModels(workspaceId).catch(() => [] as Model[]),
      fetchWorkspaceAgents(workspaceId, 0, 200).then((found) => found.content).catch(() => [] as Agent[]),
    ])
      .then(([held, claudeCode, foundModels, foundAgents]) => {
        if (!live) return;
        const claude = claudeCode?.available === true;
        setModels(foundModels.filter((one) => one.kind === 'CHAT' && one.enabled));
        setAgents(foundAgents.filter((one) => one.enabled && one.modelId !== null));
        setModelOffered(held?.quickChatAvailable === true);
        setClaudeOffered(claude);
        setOffered(held?.quickChatAvailable === true || claude);
        setMayWrite(held?.quickChatMayWrite ?? false);
      })
      .catch(() => {
        if (live) setOffered(false);
      });
    return () => {
      live = false;
    };
  }, [workspaceId]);

  // The newest answer, and the box, without hunting for either.
  useEffect(() => {
    if (!open) return;
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
    inputRef.current?.focus();
  }, [open, said, asking]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  async function ask(event: FormEvent) {
    event.preventDefault();
    const question = draft.trim();
    if (question === '' || asking || workspaceId === undefined) return;
    setDraft('');
    await send(question);
  }

  /**
   * One turn, from wherever it came.
   *
   * Accepting or rejecting a change is a thing said in the conversation, not a
   * side channel: the model is told in the same place it is told everything
   * else, so its next answer is about what actually happened rather than about
   * what it offered.
   */
  async function send(question: string, before: QuickChatTurn[] = said) {
    if (asking || workspaceId === undefined) return;

    const conversation: QuickChatTurn[] = [...before, { role: 'user', content: question }];
    setSaid(conversation);
    setAsking(true);
    setError(null);
    try {
      // The page is read at the moment of asking rather than when the panel
      // opened: somebody can navigate with it open, and "this" then means the
      // page they are looking at now.
      // And what the page has open inside it - the article in the reading
      // pane - which the path does not say; sent only where a page says one.
      const subject = pageSubject();
      const asked = await beginQuickChat(workspaceId, conversation, {
        label: labelFor(pathname),
        path: pathname,
        ...(subject !== null ? { subject } : {}),
      }, answeredBy === WORKSPACE_MODEL ? undefined : answeredBy);
      await follow(workspaceId, asked.id, conversation);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be answered.'));
      setAsking(false);
    }
  }

  /**
   * Waits for a question's answer, which the server works out whoever is
   * waiting: the panel can be closed, the page reloaded or the server
   * restarted in between, and the answer is still there to be drawn. Called by
   * a send, and on opening for a question that was still being answered.
   */
  async function follow(workspace: string, id: string, conversation: QuickChatTurn[]) {
    const controller = new AbortController();
    inFlight.current?.abort();
    inFlight.current = controller;
    pending.current = id;
    setAsking(true);
    try {
      received(await awaitQuickChat(workspace, id, controller.signal), conversation);
    } catch (cause) {
      // Stop, or the panel let go of: the user turn stays - it is what they
      // asked - and the answer that never came is simply absent.
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) {
        setError(cause instanceof Error ? cause.message : t('That could not be answered.'));
      }
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null;
        pending.current = null;
        setAsking(false);
      }
    }
  }

  /** A settled question, drawn: its answer and any change it offers, or why there is none. */
  function received(answer: QuickChatAsked, conversation: QuickChatTurn[]) {
    if (answer.status === 'STOPPED') return;
    if (answer.status === 'FAILED') {
      setError(answer.error ?? t('That could not be answered.'));
      return;
    }
    const grown: QuickChatTurn[] = [...conversation, { role: 'assistant', content: answer.answer ?? '' }];
    setSaid(grown);
    if (answer.suggestion !== undefined) {
      const suggestion = answer.suggestion;
      /*
       * Offered to the editor first. A page showing the function claims the
       * event, and then the diff is drawn there - in the editor's own terms,
       * where the code is - and this panel only points at it. Unclaimed, the
       * change is shown here, because a suggestion can be made from any page
       * and it still has to land somewhere.
       */
      const announced = new CustomEvent('orknux:function-suggestion', {
        detail: suggestion,
        cancelable: true,
      });
      const unclaimed = window.dispatchEvent(announced);
      setOffers((held) => ({ ...held, [grown.length - 1]: { suggestion, inEditor: !unclaimed } }));
    }
    // A change to a tool, announced the same way and to the same rule: the
    // tool editor claims one for the tool it has open, and anything it does
    // not claim is drawn here.
    if (answer.toolSuggestion !== undefined) {
      const suggestion = answer.toolSuggestion;
      const announced = new CustomEvent('orknux:tool-suggestion', { detail: suggestion, cancelable: true });
      const unclaimed = window.dispatchEvent(announced);
      setToolOffers((held) => ({ ...held, [grown.length - 1]: { suggestion, inEditor: !unclaimed } }));
    }
  }

  /** The question that went unanswered, when the conversation ends on one: what Send again asks. */
  const unanswered = !asking && said.length > 0 && said[said.length - 1].role === 'user' ? said[said.length - 1] : null;

  /** Send again: the same question in its own place, not a second copy of it under the first. */
  function sendAgain() {
    if (unanswered === null) return;
    void send(unanswered.content, said.slice(0, -1));
  }

  /** Stop: the server drops the question, and this stops waiting for it. */
  function stop() {
    const id = pending.current;
    if (id !== null && workspaceId !== undefined) void stopQuickChat(workspaceId, id);
    inFlight.current?.abort();
  }

  /** New conversation: what was said is put away on the server too, so it does not come back on the next page. */
  async function startAfresh() {
    if (workspaceId === undefined) return;
    // Cleared while an answer is still coming: that answer is stopped first, or it would land in the empty panel.
    if (asking) stop();
    try {
      await clearQuickChatThread(workspaceId);
      setSaid([]);
      setOffers({});
      setToolOffers({});
      setError(null);
      inputRef.current?.focus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That could not be done.'));
    }
  }

  /*
   * The conversation as the server keeps it, drawn whenever the panel is
   * offered in a workspace - after a reload, on another tab, on another
   * computer - and the question still being answered, waited for again.
   * Offers of a change are not drawn again: whether one was accepted is in
   * the conversation, and a card that came back would offer it twice.
   */
  useEffect(() => {
    if (workspaceId === undefined || !offered) return undefined;
    let live = true;
    fetchQuickChatThread(workspaceId)
      .then((held) => {
        if (!live) return;
        setSaid(held.messages);
        setOffers({});
        setToolOffers({});
        setError(held.error);
        if (held.pending !== null) void follow(workspaceId, held.pending, held.messages);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      // Only the waiting stops: the question goes on being answered on the server.
      inFlight.current?.abort();
    };
    // `follow` reads refs and setters only, so the one this render made is as good as any later one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, offered]);

  /*
   * A page asking for this panel to open.
   *
   * The wand on the function editor sends this. The opener is only asked on a
   * conversation that has not started: somebody who has already been talking
   * to the panel is joined, not talked over with a scripted question.
   */
  useEffect(() => {
    function onAsked(event: Event) {
      const opener = (event as CustomEvent<{ opener?: string }>).detail?.opener;
      setOpen(true);
      if (typeof opener === 'string' && said.length === 0) void send(opener);
    }
    window.addEventListener('orknux:quick-chat', onAsked);
    return () => window.removeEventListener('orknux:quick-chat', onAsked);
  });

  /*
   * The editor settling an offer this panel handed it.
   *
   * Re-bound every render on purpose: `send` closes over the conversation as
   * it stands, and answering into last render's conversation would drop turns.
   */
  useEffect(() => {
    function onSettled(event: Event) {
      const said = (event as CustomEvent<{ said: string }>).detail?.said;
      if (typeof said === 'string') void send(said);
    }
    window.addEventListener('orknux:function-suggestion-settled', onSettled);
    // The tool editor settles its own the same way, under its own name: the
    // two editors know nothing about each other, and both answers are just the
    // next thing said in this conversation.
    window.addEventListener('orknux:tool-suggestion-settled', onSettled);
    return () => {
      window.removeEventListener('orknux:function-suggestion-settled', onSettled);
      window.removeEventListener('orknux:tool-suggestion-settled', onSettled);
    };
  });

  /** Enter sends, Shift+Enter is a new line — the way the Chat page does it. */
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void ask(event as unknown as FormEvent);
    }
  }

  /*
   * The window's tail: a point from its bottom edge down at the AI button that
   * opened it, so the window reads as that button's and not as a page dialog.
   * Measured rather than placed in the stylesheet, because the window is not
   * centred on the button and either can move with the window's size.
   */
  const panel = useRef<HTMLElement>(null);
  /*
   * Dragged from the two edges away from its corner, as it is anchored to the
   * button. A table in an answer needs more room than a question does, and which
   * is asked is somebody's own habit, so it is remembered.
   */
  const windowTall = useWindowHeight();
  const [windowWide, setWindowWide] = useState(() => window.innerWidth);
  useEffect(() => {
    const seen = () => setWindowWide(window.innerWidth);
    window.addEventListener('resize', seen);
    return () => window.removeEventListener('resize', seen);
  }, []);
  const panelWidth = useDragSize({ storageKey: 'orknux.quickChat.width', initial: 380, min: 320, max: windowWide - 48, edge: 'left' });
  const panelHeight = useDragSize({ storageKey: 'orknux.quickChat.height', initial: 460, min: 300, max: windowTall - 140, edge: 'top' });
  const launcher = useRef<HTMLButtonElement>(null);

  // How far the corner reaches in from the right is measured by CornerButtons, which this launcher sits in.
  const [tail, setTail] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) {
      setTail(null);
      return undefined;
    }
    const place = () => {
      const window_ = panel.current?.getBoundingClientRect();
      const button = launcher.current?.getBoundingClientRect();
      if (window_ === undefined || button === undefined) return;
      setTail({ left: button.left + button.width / 2, top: window_.bottom });
    };
    place();
    const watcher = new ResizeObserver(place);
    if (panel.current !== null) watcher.observe(panel.current);
    if (launcher.current !== null) watcher.observe(launcher.current);
    window.addEventListener('resize', place);
    return () => {
      watcher.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [open, offered]);

  if (!offered) return null;

  return (
    <>
      {open && (
        <section
          ref={panel}
          className={styles.panel}
          aria-label={t('Quick chat')}
          style={{ width: panelWidth.size, height: panelHeight.size }}
          data-testid="quick-chat-panel"
        >
          <ResizeHandle
            orientation="vertical"
            className={styles.resizeLeft}
            label={t('Width of the quick chat')}
            valueNow={panelWidth.size}
            valueMin={320}
            valueMax={windowWide - 48}
            title={t('Drag to change the width; double-click to put it back')}
            dragging={panelWidth.dragging}
            handlers={panelWidth.handlers}
          />
          <ResizeHandle
            orientation="horizontal"
            className={styles.resizeTop}
            label={t('Height of the quick chat')}
            valueNow={panelHeight.size}
            valueMin={300}
            valueMax={windowTall - 140}
            title={t('Drag to change the height; double-click to put it back')}
            dragging={panelHeight.dragging}
            handlers={panelHeight.handlers}
          />
          {/* Both at once, from the corner a window is usually taken by. Decoration to a keyboard, which has the two above. */}
          <div
            className={styles.resizeCorner}
            aria-hidden="true"
            data-testid="quick-chat-resize-corner"
            title={t('Drag to resize; double-click to put it back')}
            onPointerDown={(event) => {
              panelWidth.handlers.onPointerDown(event);
              panelHeight.handlers.onPointerDown(event);
            }}
            onPointerMove={(event) => {
              panelWidth.handlers.onPointerMove(event);
              panelHeight.handlers.onPointerMove(event);
            }}
            onPointerUp={(event) => {
              panelWidth.handlers.onPointerUp(event);
              panelHeight.handlers.onPointerUp(event);
            }}
            onPointerCancel={(event) => {
              panelWidth.handlers.onPointerCancel(event);
              panelHeight.handlers.onPointerCancel(event);
            }}
            onDoubleClick={() => {
              panelWidth.reset();
              panelHeight.reset();
            }}
          />
          {/*
            One row: the title, New conversation and Close. Who answers sits on
            a row of its own under it - in one row at this width every part of
            it wrapped, and the close button was pushed off the edge.
          */}
          <header className={styles.header} data-testid="quick-chat-header">
            <span className={styles.title}>{t('Ask AI')}</span>
            {said.length > 0 && (
              <button
                type="button"
                className={styles.fresh}
                onClick={() => void startAfresh()}
                title={t('Clear the conversation and start a new one')}
                data-testid="quick-chat-new"
              >
                <img src={eraserIcon} alt="" width={14} height={14} />
                {t('Clear')}
              </button>
            )}
            <button type="button" className={styles.close} onClick={() => setOpen(false)} aria-label={t('Close')}>
              ×
            </button>
          </header>
          {choices.length > 1 && (
            <label className={styles.answeredBy} data-testid="quick-chat-answered-by-row">
              <span>{t('Answered by')}</span>
              <select value={answeredBy} onChange={(event) => choose(event.target.value)} data-testid="quick-chat-answered-by">
                {modelOffered && <option value={WORKSPACE_MODEL}>{t("The workspace's model")}</option>}
                {modelOffered && models.length > 0 && (
                  <optgroup label={t('Models')}>
                    {models.map((model) => (
                      <option key={model.id} value={`model:${model.id}`}>
                        {`${model.name} · ${model.providerName}`}
                      </option>
                    ))}
                  </optgroup>
                )}
                {modelOffered && agents.length > 0 && (
                  <optgroup label={t('Agents')}>
                    {agents.map((agent) => (
                      <option key={agent.id} value={`agent:${agent.id}`}>
                        {agent.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {claudeOffered && <option value={CLAUDE_CODE}>{t('My Claude Code')}</option>}
              </select>
            </label>
          )}
          {choices.length === 1 && answeredBy === CLAUDE_CODE && (
            <p className={styles.answeredBy} data-testid="quick-chat-answered-by-row">
              {t('Answered by')} <strong>{t('My Claude Code')}</strong>
            </p>
          )}

          <div className={styles.log} ref={logRef}>
            {said.length === 0 && !asking && (
              <div className={styles.welcome} data-testid="quick-chat-welcome">
                <h2 className={styles.hello}>
                  {firstName === '' ? t('Hi!') : tf('Hi {name}!', { name: firstName })}
                  <span>{t('How can I help?')}</span>
                </h2>
                <div className={styles.ideas}>
                  {IDEAS.map((idea) => (
                    <button
                      key={idea.icon}
                      type="button"
                      className={styles.idea}
                      onClick={() => void send(idea.prompt())}
                      data-testid="quick-chat-idea"
                    >
                      <span className={styles.ideaIcon}>
                        <img src={idea.icon} alt="" width={16} height={16} />
                      </span>
                      <span className={styles.ideaText}>
                        <span className={styles.ideaTitle}>{idea.title()}</span>
                        <span className={styles.ideaLine}>{idea.line()}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <p className={styles.empty}>
                  {mayWrite
                    ? t('It can look things up in this workspace, and change things if you ask it to.')
                    : t('It can look things up in this workspace; it cannot change anything.')}
                </p>
              </div>
            )}
            <Suspense fallback={null}>
            {said.map((turn, index) =>
              turn.role === 'user' ? (
                <div key={index} className={styles.asked}>
                  <div className={styles.askedText}><SaidByPerson text={turn.content} /></div>
                  <span className={`${styles.messageCopy} ${styles.askedCopy}`}>
                    <CopyButton text={turn.content} label={t('Copy this message')} testId="quick-chat-message-copy" />
                  </span>
                </div>
              ) : (
                <div key={index} className={styles.answered}>
                  <Markdown pictureLinks>{turn.content}</Markdown>
                  <div className={styles.messageCopy}>
                    <CopyButton text={turn.content} label={t('Copy this message')} testId="quick-chat-message-copy" />
                  </div>
                  {/* Under the answer that offered it, where it was explained. */}
                  {offers[index] !== undefined &&
                    (offers[index].inEditor ? (
                      <p className={styles.inEditor}>
                        {t('The change is shown in the editor, against the code it would change.')}
                      </p>
                    ) : (
                      <CodeSuggestion suggestion={offers[index].suggestion} onSettled={(detail) => void send(detail)} />
                    ))}
                  {toolOffers[index] !== undefined &&
                    (toolOffers[index].inEditor ? (
                      <p className={styles.inEditor}>
                        {t('The change is shown in the editor, against the code it would change.')}
                      </p>
                    ) : (
                      <ToolSuggestion
                        suggestion={toolOffers[index].suggestion}
                        onSettled={(detail) => void send(detail)}
                      />
                    ))}
                </div>
              ),
            )}
            </Suspense>
            {asking && <p className={styles.thinking}>{t('Looking…')}</p>}
            {error !== null && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
            {unanswered !== null && (
              <button type="button" className={styles.again} onClick={sendAgain} data-testid="quick-chat-send-again">
                {t('Send again')}
              </button>
            )}
          </div>

          <form className={styles.composer} onSubmit={ask}>
            <textarea
              ref={inputRef}
              className={styles.input}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              onPaste={pasteAsCode}
              placeholder={t('Ask about this page…')}
              rows={2}
              aria-label={t('Ask about this page')}
            />
            {asking ? (
              <button type="button" className={styles.send} onClick={stop} aria-label={t('Stop')}>
                {t('Stop')}
              </button>
            ) : (
              <button type="submit" className={styles.send} disabled={draft.trim() === ''}>
                {t('Ask')}
              </button>
            )}
          </form>
        </section>
      )}

      {open && tail !== null && (
        <span className={styles.tail} style={{ left: tail.left, top: tail.top }} aria-hidden="true" data-testid="quick-chat-tail" />
      )}

      <button
        ref={launcher}
        type="button"
        className={open ? `${styles.launcher} ${styles.launcherOpen}` : styles.launcher}
        onClick={() => setOpen((was) => !was)}
        aria-expanded={open}
        aria-label={open ? t('Close the quick chat') : t('Ask AI')}
        title={open ? t('Close') : t('Ask AI')}
      >
        <img src={botIcon} alt="" width={18} height={18} />
        <span className={styles.launcherLabel}>{t('Ask AI')}</span>
      </button>
    </>
  );
}
