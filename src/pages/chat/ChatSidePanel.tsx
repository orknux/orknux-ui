import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import {
  fetchChatSidePanel,
  fetchChatSubagentSteps,
  type ChatBox,
  type ChatSidePanel as Panel,
  type ChatSubagent,
  type ChatSubagentStatus,
  type ChatSubagentStep,
  type ChatSubagentStepKind,
} from '../../api/chatSidePanel';
import { formatCompact } from '../../api/models';
import { AgentAvatar } from '../../components/AgentAvatar';
import { OpenDefinitionIcon } from '../../components/OpenDefinitionIcon';
import { t, tf } from '../../i18n';
import styles from './ChatSidePanel.module.css';

/**
 * The panel on the right of a chat: the agents its conversation asked and the
 * boxes it ran commands in.
 *
 * A long agent chat - dozens of box commands, an ask or two - had no overview:
 * every call is a card in the thread, and which asked agent is still at work
 * was a question for the session page, one session at a time. This is that
 * overview, beside the conversation rather than in it.
 *
 * It takes its room from the log, never from the title bar or the composer:
 * the messages are no wider than 80ch however wide the log is, so on a wide
 * window what it covers is the empty right-hand side. Below [WIDE_QUERY] there
 * is no such side to take, so it is not drawn unless somebody opens it.
 */

/** Wide enough that the log keeps its reading width with the panel open. */
export const WIDE_QUERY = '(min-width: 1200px)';

const KEY = 'orknux.chatSidePanel';

function media(): MediaQueryList | null {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function' ? null : window.matchMedia(WIDE_QUERY);
}

function subscribe(listener: () => void): () => void {
  const list = media();
  if (list === null) return () => undefined;
  list.addEventListener('change', listener);
  return () => list.removeEventListener('change', listener);
}

function wideNow(): boolean {
  return media()?.matches ?? true;
}

function readChoice(username: string): 'open' | 'closed' | null {
  try {
    const held = window.localStorage.getItem(`${KEY}.${username}`);
    return held === 'open' || held === 'closed' ? held : null;
  } catch {
    return null;
  }
}

/** How wide the open panel is, dragged by its left edge: kept between these, 300 until somebody drags it. */
const WIDTH_LEAST = 220;
const WIDTH_MOST = 640;
const WIDTH_START = 300;

function readWidth(): number {
  try {
    const held = Number(window.localStorage.getItem(`${KEY}.width`));
    return Number.isFinite(held) && held >= WIDTH_LEAST && held <= WIDTH_MOST ? held : WIDTH_START;
  } catch {
    return WIDTH_START;
  }
}

function keepWidth(width: number): void {
  try {
    window.localStorage.setItem(`${KEY}.width`, String(Math.round(width)));
  } catch {
    // Not kept: the panel is that wide until the page is reloaded.
  }
}

const clampWidth = (width: number) => Math.min(WIDTH_MOST, Math.max(WIDTH_LEAST, width));

function keepChoice(username: string, choice: 'open' | 'closed'): void {
  try {
    window.localStorage.setItem(`${KEY}.${username}`, choice);
  } catch {
    // A browser that keeps nothing still toggles; it only forgets on reload.
  }
}

/**
 * Whether the panel is open, and the toggle the chat's header draws.
 *
 * On a wide window the choice is the person's and is remembered, per person:
 * open until they close it. On a narrower one it is closed until opened, and
 * that opening is not remembered - it was a look, on a window with no room to
 * keep it there.
 */
export function useChatSidePanel(username: string): { open: boolean; wide: boolean; filled: boolean; toggle: () => void } {
  const wide = useSyncExternalStore(subscribe, wideNow, () => true);
  const filled = useSyncExternalStore(subscribeFilled, filledNow, () => false);
  const [choice, setChoice] = useState(() => readChoice(username));
  const [looked, setLooked] = useState(false);
  useEffect(() => setChoice(readChoice(username)), [username]);
  const open = wide ? choice !== 'closed' : looked;
  const toggle = useCallback(() => {
    if (!wide) {
      setLooked((was) => !was);
      return;
    }
    const next = open ? 'closed' : 'open';
    keepChoice(username, next);
    setChoice(next);
  }, [wide, open, username]);
  return { open, wide, filled, toggle };
}

/*
 * Whether the chat on the page has anything to put in the panel - an asked
 * agent or a box. Until it has, the panel draws nothing at all, not even its
 * rail, and the header's toggle is not drawn either: a panel of two "None yet"
 * was a column of nothing beside every chat that never asked an agent. Held
 * here rather than in the page because the panel is what reads it, and the
 * header is what needs to know.
 */
let filledHeld = false;
const filledListeners = new Set<() => void>();

function subscribeFilled(listener: () => void): () => void {
  filledListeners.add(listener);
  return () => filledListeners.delete(listener);
}

function filledNow(): boolean {
  return filledHeld;
}

function setFilled(next: boolean): void {
  if (filledHeld === next) return;
  filledHeld = next;
  filledListeners.forEach((listener) => listener());
}

/** How long frames are gathered before the panel reads again. */
const THROTTLE_MS = 3000;
/** How often it reads while a turn runs and no asked agent is at work. */
const POLL_MS = 10_000;
/**
 * How often it reads while an asked agent is working or waiting. An asked
 * agent writes nothing into this chat's stream, and it goes on after the turn
 * that asked it has ended - so polling only while the turn ran left a working
 * agent's line and steps frozen at the moment the turn finished.
 */
const LIVE_POLL_MS = 2500;
/** How many of an opened row's newest steps are drawn; the list scrolls past a few of them. */
const STEPS_SHOWN = 12;

/** Said on the dot's hover; a function rather than a table so it is translated in the language of the moment. */
function statusWord(status: ChatSubagentStatus): string {
  switch (status) {
    case 'WORKING':
      return t('Working');
    case 'WAITING':
      return t('Waiting for a slot');
    case 'DONE':
      return t('Answered');
    case 'FAILED':
      return t('Could not answer');
    case 'STOPPED':
      return t('Stopped by the asker');
  }
}

const STATUS_DOTS: Record<ChatSubagentStatus, string> = {
  WORKING: styles.dotWorking,
  WAITING: styles.dotWaiting,
  DONE: styles.dotDone,
  FAILED: styles.dotFailed,
  STOPPED: styles.dotIdle,
};

/**
 * Which subagent rows are opened out, as `chatId:sessionId`: held while the
 * page is open - across a panel closed and opened, and a chat left and come
 * back to - and forgotten on a reload, because what was being watched then is
 * not what is being watched now.
 */
const EXPANDED = new Set<string>();

interface ChatSidePanelProps {
  chatId: string;
  open: boolean;
  wide: boolean;
  onToggle: () => void;
  /** Changes with every frame the chat's stream delivers; the panel reads again on it, at most every few seconds. */
  signal: unknown;
  /** Whether a turn is being answered, which is when the panel also reads on a timer. */
  running: boolean;
}

export function ChatSidePanel({ chatId, open, wide, onToggle, signal, running }: ChatSidePanelProps) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The chat a read was for, so an answer that lands after a switch is dropped. */
  const asked = useRef(chatId);
  asked.current = chatId;
  const lastRead = useRef(0);
  const pending = useRef<number | null>(null);
  const [width, setWidth] = useState(readWidth);
  /** Where a drag of the left edge began: the pointer's x and the width then. */
  const dragging = useRef<{ x: number; width: number } | null>(null);
  const resize = (next: number) => setWidth(clampWidth(next));
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(EXPANDED));
  const toggleRow = useCallback(
    (sessionId: string) => {
      const key = `${chatId}:${sessionId}`;
      if (EXPANDED.has(key)) EXPANDED.delete(key);
      else EXPANDED.add(key);
      setExpanded(new Set(EXPANDED));
    },
    [chatId],
  );

  const load = useCallback(() => {
    const forChat = chatId;
    lastRead.current = Date.now();
    fetchChatSidePanel(forChat)
      .then((read) => {
        if (asked.current !== forChat) return;
        setPanel(read);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (asked.current !== forChat) return;
        setError(cause instanceof Error ? cause.message : t('Could not read the side panel.'));
      });
  }, [chatId]);

  /*
   * A chat opened: read now, whether the panel is open or collapsed - what it
   * holds decides whether anything is drawn at all, and the rail shows counts.
   */
  useEffect(() => {
    setPanel(null);
    setError(null);
    setFilled(false);
    load();
  }, [chatId, load]);

  const subagentCount = panel?.subagents.length ?? 0;
  const boxCount = panel?.boxes.length ?? 0;
  const hasContent = subagentCount + boxCount > 0;
  useEffect(() => setFilled(hasContent), [hasContent]);
  useEffect(() => () => setFilled(false), []);

  // A frame arrived: read again, gathered so a streaming answer is one read every few seconds and not one per token.
  useEffect(() => {
    if (pending.current !== null) return;
    const wait = Math.max(0, lastRead.current + THROTTLE_MS - Date.now());
    pending.current = window.setTimeout(() => {
      pending.current = null;
      // A hidden tab reads nothing; coming back to it reads at once (below), which covers this frame too.
      if (document.visibilityState === 'hidden') {
        lastRead.current = 0;
        return;
      }
      load();
    }, wait);
    // `load` is left out on purpose: a new chat reads through the effect above.
  }, [signal]);

  useEffect(
    () => () => {
      if (pending.current !== null) window.clearTimeout(pending.current);
      pending.current = null;
    },
    [chatId],
  );

  /*
   * On a timer while there is something to keep up with: quickly while an
   * asked agent works or waits - its own session is where it writes, not this
   * chat's stream - and slowly while only the chat's turn runs. Never while
   * the tab is hidden; coming back to it reads at once.
   */
  const live = panel?.subagents.some((one) => one.status === 'WORKING' || one.status === 'WAITING') ?? false;
  useEffect(() => {
    if (!live && !running) return undefined;
    const every = live ? LIVE_POLL_MS : POLL_MS;
    const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const timer = window.setInterval(() => {
      if (visible()) load();
    }, every);
    const back = () => {
      if (visible() && Date.now() - lastRead.current >= every) load();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [live, running, load]);

  // Once more when a turn ends, for how the asked agents came out.
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) load();
    wasRunning.current = running;
  }, [running, load]);

  // Nothing asked and no box: no panel, no rail, no width taken.
  if (!hasContent) return null;

  if (!open) {
    // On a wide window a rail keeps the way back in reach, with what is behind it counted; on a narrow one the header's toggle is it.
    if (!wide) return null;
    const working = panel?.subagents.filter((one) => one.status === 'WORKING' || one.status === 'WAITING').length ?? 0;
    const said = tf('Show the panel: {subagents} subagents, {boxes} boxes', { subagents: subagentCount, boxes: boxCount });
    return (
      <aside className={styles.rail} data-chat-side-panel="collapsed">
        <button
          type="button"
          className={styles.railButton}
          onClick={onToggle}
          title={said}
          aria-label={t('Show the panel')}
          aria-expanded={false}
          data-chat-side-toggle="rail"
        >
          <span className={styles.railChevron} aria-hidden="true">
            <ChevronMark left />
          </span>
          <PanelMark />
          {subagentCount > 0 && (
            <span className={styles.railCount} data-chat-side-rail-count="subagents">
              <span className={`${styles.dot} ${working > 0 ? styles.dotWorking : styles.dotDone}`} aria-hidden="true" />
              {subagentCount}
            </span>
          )}
          {boxCount > 0 && (
            <span className={styles.railCount} data-chat-side-rail-count="boxes">
              <BoxMark />
              {boxCount}
            </span>
          )}
        </button>
      </aside>
    );
  }

  const collapse = (
    <button
      type="button"
      className={styles.collapse}
      onClick={onToggle}
      title={t('Collapse the panel')}
      aria-label={t('Collapse the panel')}
      aria-expanded
      data-chat-side-toggle="collapse"
    >
      <ChevronMark />
    </button>
  );

  return (
    <aside className={styles.panel} style={{ width }} data-chat-side-panel="open" aria-label={t('Subagents and boxes')}>
      {/* The left edge widens the panel when dragged towards the conversation; arrows and a double click do it too. */}
      <div
        className={styles.resizer}
        role="separator"
        aria-orientation="vertical"
        aria-label={t('Resize the panel')}
        aria-valuemin={WIDTH_LEAST}
        aria-valuemax={WIDTH_MOST}
        aria-valuenow={Math.round(width)}
        tabIndex={0}
        data-chat-side-resizer=""
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          dragging.current = { x: event.clientX, width };
        }}
        onPointerMove={(event) => {
          const from = dragging.current;
          if (from !== null) resize(from.width + (from.x - event.clientX));
        }}
        onPointerUp={(event) => {
          if (dragging.current === null) return;
          dragging.current = null;
          event.currentTarget.releasePointerCapture(event.pointerId);
          keepWidth(clampWidth(width));
        }}
        onDoubleClick={() => {
          resize(WIDTH_START);
          keepWidth(WIDTH_START);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          const next = clampWidth(width + (event.key === 'ArrowLeft' ? 16 : -16));
          setWidth(next);
          keepWidth(next);
        }}
      />
      {/* Only what there is: a section with nothing in it is not drawn, and the collapse button sits on the first heading. */}
      {panel !== null && subagentCount > 0 && (
        <section className={styles.section} data-chat-side-section="subagents">
          <h2 className={styles.heading}>
            {t('Subagents')}
            <span className={styles.count}>{subagentCount}</span>
            {collapse}
          </h2>
          <ul className={styles.list}>
            {panel.subagents.map((subagent) => (
              <SubagentRow
                key={subagent.sessionId}
                chatId={chatId}
                subagent={subagent}
                expanded={expanded.has(`${chatId}:${subagent.sessionId}`)}
                onToggle={toggleRow}
                refresh={panel}
              />
            ))}
          </ul>
        </section>
      )}
      {panel !== null && boxCount > 0 && (
        <section className={styles.section} data-chat-side-section="boxes">
          <h2 className={styles.heading}>
            {t('Boxes')}
            <span className={styles.count}>{boxCount}</span>
            {subagentCount === 0 && collapse}
          </h2>
          <ul className={styles.list}>
            {panel.boxes.map((box) => (
              <BoxRow key={box.id} box={box} />
            ))}
          </ul>
        </section>
      )}
      {error !== null && <p className={styles.error}>{error}</p>}
    </aside>
  );
}

interface SubagentRowProps {
  chatId: string;
  subagent: ChatSubagent;
  expanded: boolean;
  onToggle: (sessionId: string) => void;
  /** The panel's latest read: an opened row reads its steps again whenever the panel did. */
  refresh: unknown;
}

function SubagentRow({ chatId, subagent, expanded, onToggle, refresh }: SubagentRowProps) {
  const name = subagent.agentName ?? subagent.title;
  const model = [subagent.modelName, subagent.providerName].filter((part) => part !== null && part !== '').join(' · ');
  const total = subagent.inputTokens + subagent.outputTokens;
  const toggle = () => onToggle(subagent.sessionId);
  const label = expanded ? t('Hide its steps') : t('Show its steps');
  return (
    <li className={styles.subagentItem} data-chat-subagent={subagent.status} data-expanded={expanded ? 'true' : 'false'}>
      <div
        className={`${styles.row} ${styles.rowButton}`}
        style={{ paddingLeft: `calc(${subagent.depth - 1} * var(--space-12))` }}
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        title={label}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
          event.preventDefault();
          toggle();
        }}
        data-chat-subagent-row={subagent.sessionId}
      >
        <span className={`${styles.dot} ${STATUS_DOTS[subagent.status]}`} title={statusWord(subagent.status)} aria-label={statusWord(subagent.status)} role="img" />
        {/* Who it is, as the chat draws its own answerer: its icon, or its model's provider. */}
        <AgentAvatar size={24} icon={subagent.icon} providerType={subagent.providerType} testId="chat-subagent-avatar" />
        <span className={styles.rowText}>
          <span className={styles.name} title={subagent.title}>
            {name}
          </span>
          <span className={styles.secondary} title={subagent.title}>
            {model !== '' ? model : subagent.title}
          </span>
          <DoingLine subagent={subagent} />
        </span>
        {total > 0 && (
          <span
            className={styles.tokens}
            title={tf('{input} tokens read, {output} written', {
              input: subagent.inputTokens.toLocaleString(),
              output: subagent.outputTokens.toLocaleString(),
            })}
          >
            {formatCompact(total)}
          </span>
        )}
        <Link
          className={styles.open}
          to={subagent.url}
          target="_blank"
          rel="noreferrer"
          title={t('Open its session')}
          aria-label={t('Open its session')}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <OpenDefinitionIcon />
        </Link>
      </div>
      {expanded && <SubagentSteps chatId={chatId} subagent={subagent} refresh={refresh} />}
    </li>
  );
}

/** What a tool step's line separates its tool from its argument with; the server writes the same. */
const TOOL_SEPARATOR = ' · ';

/**
 * Under the name: what it is doing now, or how it ended, in one line cut with
 * an ellipsis. A call is its tool and then its argument in the code face, the
 * way a command reads everywhere else in the panel.
 */
function DoingLine({ subagent }: { subagent: ChatSubagent }) {
  if (subagent.status === 'WAITING') {
    return (
      <span className={styles.doing} data-chat-subagent-doing="WAITING">
        {t('Waiting for a slot')}
      </span>
    );
  }
  const doing = subagent.doing;
  if (doing === null || doing === '') return null;
  if (subagent.doingKind === 'TOOL') {
    const cut = doing.indexOf(TOOL_SEPARATOR);
    const tool = cut < 0 ? doing : doing.slice(0, cut);
    const argument = cut < 0 ? null : doing.slice(cut + TOOL_SEPARATOR.length);
    return (
      <span className={styles.doing} title={doing} data-chat-subagent-doing="TOOL">
        <span className={styles.doingTool}>{tool}</span>
        {argument !== null && (
          <>
            {TOOL_SEPARATOR}
            <span className={styles.doingArgument}>{argument}</span>
          </>
        )}
      </span>
    );
  }
  const said = subagent.doingKind === 'THINKING' ? `${t('Thinking')}${TOOL_SEPARATOR}${doing}` : doing;
  return (
    <span className={styles.doing} title={said} data-chat-subagent-doing={subagent.doingKind ?? ''}>
      {said}
    </span>
  );
}

/** A step's own word, where it is not a tool's name. */
function stepTitle(step: ChatSubagentStep): string {
  switch (step.kind) {
    case 'TOOL':
      return step.title;
    case 'ANSWER':
      return t('Answer');
    case 'THINKING':
      return t('Thinking');
    case 'NOTE':
      return t('Note');
  }
}

function stepTime(at: string): string {
  const when = new Date(at);
  return Number.isNaN(when.getTime()) ? '' : when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/**
 * A row opened out: its newest steps, oldest of them first, read for this row
 * alone - the panel's regular read does not carry them - and again whenever
 * the panel reads, so a working agent's list keeps up.
 */
function SubagentSteps({ chatId, subagent, refresh }: { chatId: string; subagent: ChatSubagent; refresh: unknown }) {
  const [steps, setSteps] = useState<ChatSubagentStep[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sessionId = subagent.sessionId;
  const list = useRef<HTMLOListElement | null>(null);
  /** Whether the list was scrolled to its end before a read: only then does it follow the newest step down. */
  const following = useRef(true);
  useEffect(() => {
    let current = true;
    fetchChatSubagentSteps(chatId, sessionId, STEPS_SHOWN)
      .then((read) => {
        if (!current) return;
        const box = list.current;
        following.current = box === null || box.scrollHeight - box.scrollTop - box.clientHeight <= 4;
        setSteps(read);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : t('Could not read its steps.'));
      });
    return () => {
      current = false;
    };
  }, [chatId, sessionId, refresh]);

  // The newest step is the last: kept in view while somebody is at the end, left alone while they read further up.
  useLayoutEffect(() => {
    const box = list.current;
    if (box !== null && following.current) box.scrollTop = box.scrollHeight;
  }, [steps]);

  const indent = { marginLeft: `calc(${subagent.depth - 1} * var(--space-12) + var(--space-16))` };
  if (steps === null) {
    return (
      <p className={styles.stepsNote} style={indent} data-chat-subagent-steps="loading">
        {error ?? t('Loading…')}
      </p>
    );
  }
  if (steps.length === 0) {
    return (
      <p className={styles.stepsNote} style={indent} data-chat-subagent-steps="empty">
        {t('No steps yet')}
      </p>
    );
  }
  return (
    <ol ref={list} className={styles.steps} style={indent} data-chat-subagent-steps={sessionId}>
      {steps.map((step, index) => (
        <li key={`${step.at}-${index}`} className={styles.step} data-chat-subagent-step={step.kind} data-running={step.running ? 'true' : 'false'}>
          <StepMark kind={step.kind} />
          <span className={styles.stepText}>
            <span className={styles.stepHead}>
              <span className={step.kind === 'TOOL' ? styles.stepTool : styles.stepTitle}>{stepTitle(step)}</span>
              {step.running && <span className={styles.pulse} aria-label={t('Working')} role="img" />}
              <span className={styles.stepTime}>{stepTime(step.at)}</span>
            </span>
            {step.summary !== null && step.summary !== '' && (
              <span className={`${styles.stepSummary} ${step.kind === 'TOOL' ? styles.stepSummaryCode : ''}`} title={step.summary}>
                {step.summary}
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A small mark per kind of step: a prompt for a call, a bubble for an answer, a cloud of dots for thinking, lines for a note. */
function StepMark({ kind }: { kind: ChatSubagentStepKind }) {
  return (
    <svg className={styles.stepMark} width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      {kind === 'TOOL' && <path d="M3 4.5L6.5 8L3 11.5M8 12H13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />}
      {kind === 'ANSWER' && (
        <path d="M2.5 4.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7l-3 2.5v-2.5h0.5a2 2 0 0 1-2-2z" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
      )}
      {kind === 'THINKING' && (
        <>
          <circle cx="4" cy="8" r="1.25" fill="currentColor" />
          <circle cx="8" cy="8" r="1.25" fill="currentColor" />
          <circle cx="12" cy="8" r="1.25" fill="currentColor" />
        </>
      )}
      {kind === 'NOTE' && <path d="M3.5 4.5H12.5M3.5 8H12.5M3.5 11.5H9" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />}
    </svg>
  );
}

function BoxRow({ box }: { box: ChatBox }) {
  const running = box.sessions.some((session) => session.commandRunning);
  const active = box.sessions.some((session) => session.active);
  const dot = running ? styles.dotWorking : active ? styles.dotDone : styles.dotIdle;
  const word = running ? t('A command is running') : active ? t('A session is open') : t('Every session is closed');
  return (
    <li className={styles.boxItem} data-chat-box={box.id}>
      <div className={styles.row}>
        <span className={`${styles.dot} ${dot}`} title={word} aria-label={word} role="img" />
        <span className={styles.rowText}>
          <span className={styles.name}>{box.name}</span>
          <span className={styles.secondary}>{box.label ?? t('No label')}</span>
        </span>
        <Link className={styles.open} to={box.url} target="_blank" rel="noreferrer" title={t('Open the box')} aria-label={t('Open the box')}>
          <OpenDefinitionIcon />
        </Link>
      </div>
      <ul className={styles.sessions}>
        {box.sessions.map((session) => (
          <li key={session.id} className={styles.sessionRow} data-chat-box-session={session.id}>
            <span
              className={`${styles.dot} ${styles.dotSmall} ${session.commandRunning ? styles.dotWorking : session.active ? styles.dotDone : styles.dotIdle}`}
              title={session.commandRunning ? t('A command is running') : session.status}
              aria-hidden="true"
            />
            <span className={styles.command} title={session.lastCommand ?? undefined}>
              {session.lastCommand ?? t('No command yet')}
            </span>
            <Link
              className={styles.open}
              to={session.url}
              target="_blank"
              rel="noreferrer"
              title={tf('Box session {id}, opened by {agent}', { id: session.id, agent: session.openedBy ?? '?' })}
              aria-label={t('Open this box session')}
            >
              <OpenDefinitionIcon />
            </Link>
          </li>
        ))}
      </ul>
    </li>
  );
}

/** The collapse button's chevron, pointing right (towards the edge it folds into) or, on the rail, left. */
function ChevronMark({ left = false }: { left?: boolean }) {
  return (
    <svg className={styles.mark} width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      <path
        d={left ? 'M10 3.5L5.5 8L10 12.5' : 'M6 3.5L10.5 8L6 12.5'}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The rail's mark for boxes: a small cube's face. */
function BoxMark() {
  return (
    <svg width="10" height="10" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      <rect x="2.5" y="2.5" width="11" height="11" rx="2" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** The header's and the rail's mark: a window with a column on its right. */
export function PanelMark() {
  return (
    <svg className={styles.mark} width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      <rect x="2.5" y="2.5" width="11" height="11" rx="2" stroke="currentColor" strokeWidth="1.25" />
      <path d="M9.5 2.5V13.5" stroke="currentColor" strokeWidth="1.25" />
    </svg>
  );
}
