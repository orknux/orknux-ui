import { useIssueFaces } from '../../components/IssueFaces';
import type { IssueFaces } from '../../components/IssueFaces';
import { AgentAvatar } from '../../components/AgentAvatar';
import { colourOf } from '../../api/workflowLive';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';

import {
  checkIssueQuery,
  deleteIssueBoard,
  fetchIssueBoard,
  fetchIssueBoardDefinition,
  fetchIssueBoardRows,
  fetchIssueBoardWorkbook,
  fetchIssueBoards,
  importIssueBoard,
  moveIssueOnBoard,
  moveIssueTo,
  updateIssueBoard,
} from '../../api/boards';
import type { IssueBoard, IssueBoardDrawn, IssueCard, IssueQueryCheck } from '../../api/boards';
import {
  ASSIGNEE_KIND_LABEL,
  addIssueStatus,
  createIssue,
  fetchAssignees,
  fetchIssue,
  fetchIssueLabels,
  fetchIssueStatuses,
  fetchIssueTypes,
  fetchIssues,
  removeIssueStatus,
  reorderIssueStatuses,
  statusLabel,
  updateIssueStatus,
} from '../../api/issues';
import type { IssueStatusDefinition, Issue, IssueStatus } from '../../api/issues';
import { projectPath } from '../../api/projects';
import type { IssueProject } from '../../api/projects';
import type { SessionUser } from '../../api/session';
import { IssueTypeBadge } from '../../components/IssueTypeBadge';
import { initialsOf } from '../../api/users';
import { ResizeHandle, useDragSize, useRoom } from '../../components/DragSize';
import { FieldHint } from '../../components/FieldHint';
import { IssueQueryEditor } from '../../components/IssueQueryEditor';
import type { IssueQueryVocabulary } from '../../components/IssueQueryEditor';
import { Loader } from '../../components/Loader';
import { t, tf } from '../../i18n';
import { ReportExport } from '../admin/reportParts';
import { BOARDS_CHANGED } from './IssuesNav';
import { NewBoardDialog } from './NewBoardDialog';
import { Select } from '../../components/Select';
import styles from './ProjectBoard.module.css';
import { AutoRefresh } from '../../components/AutoRefresh';
import refreshIcon from '../../assets/refresh-cw.svg';
import settingsIcon from '../../assets/settings-14.svg';
import { WorkspaceIssuePanel } from './WorkspaceIssuePage';

export interface ProjectBoardProps {
  session: SessionUser;
  workspaceId: string;
  /** The project whose boards these are: a board shows this project's issues, and its query never says so. */
  project: IssueProject;
  /** Every project of the workspace, for moving a board to another. */
  projects: IssueProject[];
  /** Drawn on its own at `.../issues/boards`, not as a project's Board tab: its own addresses are the boards page's. */
  standalone?: boolean;
}

/** What a new board starts with: everything not done, newest first - a board somebody can read straight away. */

/** An exported board's headings, in the order the server writes a row, in the page's language. */
const exportColumns = () => [t('Number'), t('Title'), t('Type'), t('Status'), t('Assignee'), t('Reporter'), t('Labels'), t('Created'), t('Updated'), t('URL')];

/**
 * How wide the issue panel opens, how narrow it may be dragged, and how much of
 * the row it must leave the board. The board is columns of 280px, so a board
 * pushed below one column and a bit is a board nobody can use beside a panel.
 */
const PANEL_OPENS_AT = 520;
const PANEL_NARROWEST = 360;
const BOARD_NARROWEST = 340;
/** Width for two full 280px columns, the 12px gap, and the board card's padding/border so dragging works on open. */
const BOARD_TWO_COLUMNS = 280 * 2 + 12 + 48 + 4;
/** The vertical ResizeHandle (24px); .boardRow.layoutWithPanel sets gap: 0 and removes the extra margin. */
const ROW_FURNITURE = 24;

/**
 * The board after one of its issues was changed in the panel.
 *
 * A card shows a number, a type, a title, labels and an assignee, and it sits
 * in the column of its status - so a change made beside it is a change to the
 * card, and a new status is a card moved to the head of another column, the way
 * a drop moves it. The same object comes back when nothing the board draws
 * differs, so a panel that reports every time it loads does not redraw it.
 */
function boardWith(drawn: IssueBoardDrawn, issue: Issue): IssueBoardDrawn {
  const held = drawn.columns.find((column) => column.issues.some((card) => card.id === issue.id));
  const card = held?.issues.find((one) => one.id === issue.id);
  if (held === undefined || card === undefined) return drawn;
  const next: IssueCard = {
    ...card,
    title: issue.title,
    status: issue.status,
    type: issue.type?.name ?? null,
    labels: issue.labels,
    assignee: issue.assignee?.name ?? null,
    assigneeKind: issue.assignee?.kind ?? null,
  };
  const same =
    next.title === card.title &&
    next.status === card.status &&
    next.type === card.type &&
    next.assignee === card.assignee &&
    next.assigneeKind === card.assigneeKind &&
    next.labels.length === card.labels.length &&
    next.labels.every((label, at) => label === card.labels[at]);
  if (same) return drawn;
  const moved = next.status !== card.status;
  const target = moved ? drawn.columns.find((column) => column.status === next.status) : undefined;
  return {
    ...drawn,
    columns: drawn.columns.map((column) => {
      if (column.status === held.status && (!moved || target !== undefined)) {
        return moved
          ? { ...column, issues: column.issues.filter((one) => one.id !== card.id), total: column.total - 1 }
          : { ...column, issues: column.issues.map((one) => (one.id === card.id ? next : one)) };
      }
      if (moved && column.status === next.status) return { ...column, issues: [next, ...column.issues], total: column.total + 1 };
      return column;
    }),
  };
}

/**
 * Issues -> Boards: the workspace's issues as columns of cards, a column per
 * status, holding what a query finds - written the way Jira's JQL is. A card
 * dragged to another column is that issue moved to that status, so a board is
 * a way of working the tracker rather than a copy of it.
 */
export function ProjectBoard({ session, workspaceId, project, projects, standalone = false }: ProjectBoardProps) {
  const navigate = useNavigate();
  // Who each card's assignee is, so a card draws an agent's own face and a person's own colour.
  const faces = useIssueFaces(workspaceId);
  const [searchParams, setSearchParams] = useSearchParams();
  /*
   * Search on the board: narrows the cards it already drew - by title, number, label,
   * type or assignee, every word having to match - without changing its query. Kept in
   * the address with the board, so a reload or a link keeps it.
   */
  const searching = searchParams.get('search') ?? '';
  const setSearching = useCallback((typed: string) => {
    setSearchParams((was) => {
      const next = new URLSearchParams(was);
      if (typed.trim() === '') next.delete('search'); else next.set('search', typed);
      return next;
    }, { replace: true });
  }, [setSearchParams]);
  const words = searching.trim().toLowerCase().split(/\s+/).filter((one) => one !== '');
  const matches = (card: { number: number; title: string; labels: string[]; type: string | null; assignee: string | null }) => {
    if (words.length === 0) return true;
    const said = [`#${card.number}`, String(card.number), card.title, ...card.labels, card.type ?? '', card.assignee ?? ''].join(' ').toLowerCase();
    return words.every((word) => said.includes(word));
  };
  const chosen = searchParams.get('board');
  const asksNew = searchParams.get('new') === '1';
  /*
   * The issue open beside the board, which is in the address and nowhere else.
   *
   * So a reload, Back and Forward and a link pasted to somebody all keep it,
   * with nothing to keep in step: closing the panel is taking this off, and
   * every other way of changing what is open is a change to the address.
   */
  const issueParam = searchParams.get('issue');
  const openNumber = issueParam !== null && /^[1-9]\d{0,9}$/.test(issueParam) ? Number(issueParam) : null;
  /** Whether the panel holds writing that closing it would lose, as the panel last said. */
  const panelDirty = useRef(false);
  const openBoard = useCallback((id: string | null, replace = false) => {
    if (standalone) setSearchParams(id === null ? {} : { board: id }, { replace });
    else setSearchParams(id === null ? { tab: 'board' } : { tab: 'board', board: id }, { replace });
  }, [setSearchParams, standalone]);
  /** Where a board of another project opens: on its own where this one is on its own, else in its project. */
  const boardAddress = (projectId: string, id: string) =>
    standalone ? `/workspace/${workspaceId}/issues/boards?board=${encodeURIComponent(id)}` : `${projectPath(workspaceId, projectId, 'board')}&board=${id}`;
  const boardsChanged = () => window.dispatchEvent(new Event(BOARDS_CHANGED));
  const [boards, setBoards] = useState<IssueBoard[] | null>(null);
  const [drawn, setDrawn] = useState<IssueBoardDrawn | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string; query: string; projectId: string } | null>(null);
  /** A new board being made, in a window over this one. */
  const [making, setMaking] = useState(false);
  const [check, setCheck] = useState<IssueQueryCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState<IssueCard | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkMoving, setBulkMoving] = useState(false);
  const [bulkTarget, setBulkTarget] = useState<string>('');
  const lastSelected = useRef<{ status: string; id: string } | null>(null);
  const activeBoardIdRef = useRef<string | null>(chosen);
  activeBoardIdRef.current = chosen;
  const columnsRef = useRef<HTMLDivElement | null>(null);
  const hScrollRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef<'columns' | 'bar' | null>(null);
  const [hScrollWidth, setHScrollWidth] = useState(0);
  /** Where the dragged card will go: the column, the place among its other cards, and the line's height in the card list. */
  const [slot, setSlot] = useState<{ status: string; index: number; top: number } | null>(null);
  /** Where the dragged column will go: the gap between columns it is over (0 is before the first), and the line's left edge. */
  const [columnSlot, setColumnSlot] = useState<{ index: number; left: number } | null>(null);
  /** What a screen reader is told after a card is moved from the keyboard, and which card gets the focus back once it is redrawn. */
  const [announced, setAnnounced] = useState('');
  const refocus = useRef<number | null>(null);
  // A card's menu, opened by a right-click or the context-menu key on it: the card and where the menu opens.
  const [cardMenu, setCardMenu] = useState<{ card: IssueCard; x: number; y: number } | null>(null);
  const cardMenuRef = useRef<HTMLDivElement | null>(null);
  // A long press on a card opens its menu; the click that ends it must not open the issue.
  const pressTimer = useRef<number | null>(null);
  const pressedLong = useRef(false);
  const [vocabulary, setVocabulary] = useState<IssueQueryVocabulary>({ statuses: [], types: [], labels: [], people: [] });

  // What the query editor completes with: this workspace's statuses, types, labels and people.
  useEffect(() => {
    void Promise.all([
      fetchIssueStatuses(workspaceId).catch(() => []),
      fetchIssueTypes(workspaceId).catch(() => []),
      fetchIssueLabels(workspaceId).catch(() => []),
      fetchAssignees(workspaceId).catch(() => []),
    ]).then(([statuses, types, labels, people]) => {
      setStatuses(statuses);
      setVocabulary({
      statuses: statuses.map((one) => one.label),
      types: types.map((one) => one.name),
      labels,
      people: [...new Set(people.map((one) => one.name))],
      });
    });
  }, [workspaceId]);

  /*
   * The columns are the workspace's statuses - a card dropped in one is its
   * issue moved to that status - so editing a column edits the status: its
   * name, its place, a new one, one taken away. The tracker and every board
   * see the change; what the server will not allow (the status new issues
   * start in, the last closed one, one issues still hold) is refused in its
   * own words.
   */
  const [statuses, setStatuses] = useState<IssueStatusDefinition[]>([]);
  const [renaming, setRenaming] = useState<{ status: string; label: string } | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [movingColumn, setMovingColumn] = useState<string | null>(null);
  const [addingIssue, setAddingIssue] = useState<{ status: string; mode: 'new' | 'existing' } | null>(null);
  const [newIssueTitle, setNewIssueTitle] = useState('');
  const [existingSearch, setExistingSearch] = useState('');
  const [existingFound, setExistingFound] = useState<Issue[]>([]);
  const [existingLoading, setExistingLoading] = useState(false);
  const [addingBusy, setAddingBusy] = useState(false);
  const [notice, setNotice] = useState<{ number: number; columnLabel: string } | null>(null);

  const definitionOf = (status: string) => statuses.find((one) => one.key === status) ?? null;

  // A column's menu closes on a press anywhere outside it, or Escape, as a menu does.
  useEffect(() => {
    if (menuFor === null) return;
    const away = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || event.target.closest('[data-column-menu-holder]') === null) setMenuFor(null);
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuFor(null); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [menuFor]);

  async function columnsChanged(work: () => Promise<unknown>, failed: string) {
    setError(null);
    setMenuFor(null);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : failed);
    }
    setStatuses(await fetchIssueStatuses(workspaceId).catch(() => statuses));
    if (drawn !== null) await loadBoard(drawn.board.id);
  }

  async function renameColumn() {
    const held = renaming;
    setRenaming(null);
    if (held === null) return;
    const definition = definitionOf(held.status);
    const label = held.label.trim();
    if (definition === null || label === '' || label === definition.label) return;
    await columnsChanged(() => updateIssueStatus(definition.id, { label }), t('The column could not be renamed.'));
  }

  async function moveColumn(status: string, to: number) {
    const order = statuses.map((one) => one.key);
    const from = order.indexOf(status);
    if (from === -1 || to < 0 || to >= order.length || to === from) return;
    order.splice(to, 0, ...order.splice(from, 1));
    const ids = order.map((key) => definitionOf(key)?.id).filter((id): id is string => id !== undefined);
    await columnsChanged(() => reorderIssueStatuses(workspaceId, ids), t('The columns could not be reordered.'));
  }

  async function addColumn() {
    const label = (adding ?? '').trim();
    setAdding(null);
    if (label === '') return;
    // The key a status is stored by: upper snake case, starting with a letter, at most 32 - made from the name.
    const shaped = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const base = (/^[A-Z]/.test(shaped) ? shaped : `C_${shaped}`).replace(/_+$/, '').slice(0, 28) || 'COLUMN';
    const taken = new Set(statuses.map((one) => one.key));
    let key = base;
    for (let n = 2; taken.has(key); n += 1) key = `${base}_${n}`;
    await columnsChanged(() => addIssueStatus(workspaceId, key, label), t('The column could not be added.'));
  }

  async function removeColumn(status: string) {
    const definition = definitionOf(status);
    if (definition === null) return;
    if (!window.confirm(tf('Remove the column {name}? It is the status {name}, for the whole tracker; it can only go once no issue is in it.', { name: definition.label }))) return;
    await columnsChanged(() => removeIssueStatus(definition.id), t('The column could not be removed.'));
  }

  function startNew() {
    setEditing(null);
    setMaking(true);
  }

  const loadBoards = useCallback(async () => {
    const held = await fetchIssueBoards(workspaceId, project.id).catch(() => []);
    setBoards(held);
    return held;
  }, [workspaceId, project.id]);

  // One made from the menu is this page's to list as well.
  useEffect(() => {
    const read = () => void loadBoards();
    window.addEventListener(BOARDS_CHANGED, read);
    return () => window.removeEventListener(BOARDS_CHANGED, read);
  }, [loadBoards]);

  const loadBoard = useCallback(async (id: string): Promise<IssueBoardDrawn | null> => {
    setError(null);
    try {
      const next = await fetchIssueBoard(id);
      if (activeBoardIdRef.current !== id) return null;
      setDrawn(next);
      return next;
    } catch (cause) {
      if (activeBoardIdRef.current !== id) return null;
      setDrawn(null);
      setError(cause instanceof Error ? cause.message : t('The board could not be read.'));
      return null;
    }
  }, []);

  useEffect(() => {
    void loadBoards().then((held) => {
      if (asksNew) {
        startNew();
        openBoard(chosen === null && held.length > 0 ? held[0].id : chosen, true);
      } else if (chosen === null && held.length > 0) {
        // The issue a shared link names goes with it: this only fills in which board.
        setSearchParams((was) => {
          const next = new URLSearchParams(was);
          next.set('board', held[0].id);
          return next;
        }, { replace: true });
      }
    });
    // Only when the workspace changes; the chosen board is followed below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadBoards]);

  useEffect(() => {
    setAddingIssue(null);
    setNotice(null);
    setSelectedIds(new Set());
    lastSelected.current = null;
    if (chosen !== null) void loadBoard(chosen);
    else setDrawn(null);
  }, [chosen, loadBoard]);

  // Search existing workspace issues when moving one into a column, checking #number directly too.
  useEffect(() => {
    if (addingIssue === null || addingIssue.mode !== 'existing') return;
    let current = true;
    const term = existingSearch.trim();
    const numericMatch = /^#?(\d+)$/.exec(term);
    setExistingLoading(true);
    const timer = window.setTimeout(() => {
      Promise.all([
        fetchIssues(workspaceId, { search: term || undefined, size: 10, order: 'UPDATED', ascending: false }),
        numericMatch !== null ? fetchIssue(workspaceId, Number(numericMatch[1])).catch(() => null) : Promise.resolve(null),
      ])
        .then(([page, byNumber]) => {
          if (!current) return;
          const combined: Issue[] = [];
          const seen = new Set<string>();
          if (byNumber !== null) {
            combined.push(byNumber);
            seen.add(byNumber.id);
          }
          for (const one of page.content) {
            if (!seen.has(one.id)) {
              combined.push(one);
              seen.add(one.id);
            }
          }
          setExistingFound(combined.filter((one) => one.status !== addingIssue.status).slice(0, 8));
        })
        .catch((cause) => {
          if (!current) return;
          setExistingFound([]);
          setError(cause instanceof Error ? cause.message : t('Could not search issues.'));
        })
        .finally(() => {
          if (current) setExistingLoading(false);
        });
    }, 200);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [addingIssue, existingSearch, workspaceId]);

  // The query checked as it is typed: whether it reads, and how many issues it finds.
  const checking = useRef(0);
  useEffect(() => {
    if (editing === null) return;
    const mine = ++checking.current;
    const timer = window.setTimeout(() => {
      void checkIssueQuery(workspaceId, editing.query, editing.projectId)
        .then((said) => { if (checking.current === mine) setCheck(said); })
        .catch(() => undefined);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [editing, workspaceId]);

  async function save() {
    if (editing === null) return;
    setError(null);
    try {
      const saved = await updateIssueBoard(editing.id, editing.name, editing.query, editing.projectId);
      setEditing(null);
      if (saved.projectId !== null && saved.projectId !== project.id) {
        boardsChanged();
        navigate(boardAddress(saved.projectId, saved.id));
        return;
      }
      boardsChanged();
      await loadBoards();
      openBoard(saved.id);
      await loadBoard(saved.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The board could not be saved.'));
    }
  }

  async function remove(board: IssueBoard) {
    if (!window.confirm(tf('Remove the board {name}? The issues on it stay as they are.', { name: board.name }))) return;
    await deleteIssueBoard(board.id).catch(() => false);
    boardsChanged();
    const held = await loadBoards();
    openBoard(held.length > 0 ? held[0].id : null);
  }

  async function importFromFile(file: File) {
    setError(null);
    try {
      const json = await file.text();
      const saved = await importIssueBoard(workspaceId, json, project.id);
      setEditing(null);
      if (saved.projectId !== null && saved.projectId !== project.id) {
        boardsChanged();
        navigate(boardAddress(saved.projectId, saved.id));
        return;
      }
      boardsChanged();
      await loadBoards();
      openBoard(saved.id);
      await loadBoard(saved.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The board could not be imported.'));
    }
  }

  function openAddIssue(status: string, mode: 'new' | 'existing' = 'new') {
    setMenuFor(null);
    setAdding(null);
    setRenaming(null);
    setError(null);
    setNotice(null);
    setNewIssueTitle('');
    setExistingSearch('');
    setExistingFound([]);
    setExistingLoading(false);
    setAddingIssue({ status, mode });
  }

  function closeAddIssue() {
    setAddingIssue(null);
    setNewIssueTitle('');
    setExistingSearch('');
    setExistingFound([]);
    setExistingLoading(false);
  }

  async function revealAdded(boardId: string, status: string, columnLabel: string, issue: { id: string; number: number }) {
    const next = await loadBoard(boardId);
    const visible = next?.columns.find((col) => col.status === status)?.issues.some((card) => card.id === issue.id) ?? true;
    if (!visible) setNotice({ number: issue.number, columnLabel });
  }

  async function submitNewIssue(status: string, columnLabel: string) {
    const title = newIssueTitle.trim();
    if (title === '' || drawn === null || addingBusy) return;
    setError(null);
    setNotice(null);
    setAddingBusy(true);
    try {
      const made = await createIssue({ workspaceId, title, status });
      closeAddIssue();
      await revealAdded(drawn.board.id, status, columnLabel, made);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The issue could not be added.'));
    } finally {
      setAddingBusy(false);
    }
  }

  async function pickExistingIssue(issue: Issue, status: string, columnLabel: string) {
    if (drawn === null || addingBusy) return;
    setError(null);
    setNotice(null);
    setAddingBusy(true);
    try {
      await moveIssueTo(issue.id, status);
      closeAddIssue();
      await revealAdded(drawn.board.id, status, columnLabel, issue);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The issue could not be moved.'));
    } finally {
      setAddingBusy(false);
    }
  }

  function isBulkDragInto(held: IssueCard | null, targetStatus: string) {
    return held !== null && selectedSet.size > 1 && selectedSet.has(held.id) && held.status !== targetStatus;
  }

  /**
   * Where in a column a card held at this height would go, counted among the
   * column's other cards, and where its line is drawn: just above the card it
   * goes before, or just below the last one - in the gap, so nothing moves.
   */
  function slotIn(column: HTMLElement, clientY: number, held: IssueCard | null) {
    const list = column.querySelector<HTMLElement>('[data-board-cards]');
    if (list === null) return null;
    const targetStatus = column.getAttribute('data-board-column') ?? '';
    const excludeNumbers = isBulkDragInto(held, targetStatus)
      ? new Set(selectedCards.map((one) => String(one.number)))
      : new Set(held === null ? [] : [String(held.number)]);
    const others = [...list.querySelectorAll<HTMLElement>('[data-board-card]')].filter((one) => !excludeNumbers.has(one.getAttribute('data-board-card') ?? ''));
    const index = others.filter((one) => { const box = one.getBoundingClientRect(); return clientY > box.top + box.height / 2; }).length;
    const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
    const listTop = list.getBoundingClientRect().top;
    const next = others[index];
    const previous = others[index - 1];
    const top = next !== undefined ? next.getBoundingClientRect().top - gap / 2 - listTop
      : previous !== undefined ? previous.getBoundingClientRect().bottom + gap / 2 - listTop
      : 0;
    return { index, top };
  }

  /** The gap between columns a column held at this x would go into, and where its line is drawn. */
  function columnSlotAt(container: HTMLElement, clientX: number) {
    const heads = [...container.querySelectorAll<HTMLElement>('[data-board-column]')];
    const index = heads.filter((one) => { const box = one.getBoundingClientRect(); return clientX > box.left + box.width / 2; }).length;
    const gap = parseFloat(getComputedStyle(container).columnGap) || 0;
    const origin = container.getBoundingClientRect().left - container.scrollLeft;
    const left = heads[index] !== undefined ? heads[index].getBoundingClientRect().left - gap / 2 - origin
      : heads.length > 0 ? heads[heads.length - 1].getBoundingClientRect().right + gap / 2 - origin
      : 0;
    return { index, left };
  }

  /**
   * A card put at a place in a column - the column's own other cards, by
   * `index` - moves its issue there, to another status as well when the column
   * is another. Shown at once, then written; the board the server answers with
   * is the one drawn, so what the person sees is what it holds.
   */
  async function placeCard(card: IssueCard, status: string, index: number) {
    if (drawn === null) return;
    const target = drawn.columns.find((one) => one.status === status);
    if (target === undefined) return;
    const others = target.issues.filter((one) => one.id !== card.id);
    const at = Math.max(0, Math.min(index, others.length));
    const were = target.issues.map((one) => one.id).join();
    const would = [...others.slice(0, at), card, ...others.slice(at)];
    if (card.status === status && would.map((one) => one.id).join() === were) return;
    const next = others[at];
    const previous = others[at - 1];
    setDrawn({
      ...drawn,
      columns: drawn.columns.map((column) => ({
        ...column,
        issues: column.status === status ? would.map((one) => (one.id === card.id ? { ...one, status } : one)) : column.issues.filter((one) => one.id !== card.id),
        total: column.status === status && card.status !== status ? column.total + 1 : column.status === card.status && card.status !== status ? column.total - 1 : column.total,
      })),
    });
    try {
      setDrawn(await moveIssueOnBoard(drawn.board.id, card.id, {
        status: status !== card.status ? status : undefined,
        beforeIssueId: next?.id,
        afterIssueId: next === undefined ? previous?.id : undefined,
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The issue could not be moved.'));
      await loadBoard(drawn.board.id);
    }
  }

  /**
   * What a card menu's Move to does: the card goes to the top of the column it is
   * moved to (#53), through the same placing a drop uses (#31).
   */
  async function moveCard(card: IssueCard, status: string) {
    if (card.status === status) return;
    await placeCard(card, status, 0);
  }

  const selectedCards: IssueCard[] = drawn === null
    ? []
    : drawn.columns.flatMap((column) => column.issues.filter((card) => selectedIds.has(card.id)));
  const selectedSet = new Set(selectedCards.map((card) => card.id));
  const bulkDragging = dragging !== null && selectedSet.size > 1 && selectedSet.has(dragging.id);

  // Keep the bulk target selector pointed at a valid column on the active board.
  useEffect(() => {
    if (drawn === null || drawn.columns.length === 0) return;
    if (drawn.columns.some((column) => column.status === bulkTarget)) return;
    setBulkTarget(drawn.columns[0].status);
  }, [drawn, bulkTarget]);

  function toggleSelectCard(card: IssueCard, visibleInColumn: IssueCard[], range: boolean) {
    setSelectedIds((was) => {
      const next = new Set(was);
      if (range && lastSelected.current !== null && lastSelected.current.status === card.status) {
        const from = visibleInColumn.findIndex((one) => one.id === lastSelected.current?.id);
        const to = visibleInColumn.findIndex((one) => one.id === card.id);
        if (from !== -1 && to !== -1) {
          const [lo, hi] = from <= to ? [from, to] : [to, from];
          for (let i = lo; i <= hi; i += 1) next.add(visibleInColumn[i].id);
          lastSelected.current = { status: card.status, id: card.id };
          return next;
        }
      }
      if (next.has(card.id)) next.delete(card.id);
      else next.add(card.id);
      lastSelected.current = { status: card.status, id: card.id };
      return next;
    });
  }

  function selectAllInColumn(cards: IssueCard[]) {
    setMenuFor(null);
    if (cards.length === 0) return;
    setSelectedIds((was) => {
      const next = new Set(was);
      for (const card of cards) next.add(card.id);
      return next;
    });
    const tail = cards[cards.length - 1];
    lastSelected.current = { status: tail.status, id: tail.id };
  }

  // Keep a synchronized horizontal scrollbar pinned to the bottom of the viewport whenever the board overflows horizontally (#132).
  useEffect(() => {
    const cols = columnsRef.current;
    if (cols === null) {
      setHScrollWidth(0);
      return;
    }
    const measure = () => {
      const overflowing = cols.scrollWidth > cols.clientWidth + 1;
      setHScrollWidth(overflowing ? cols.scrollWidth : 0);
      if (overflowing && hScrollRef.current !== null && syncingScrollRef.current !== 'bar') {
        hScrollRef.current.scrollLeft = cols.scrollLeft;
      }
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(cols);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [drawn, adding, openNumber]);

  useEffect(() => {
    if (hScrollWidth > 0 && columnsRef.current !== null && hScrollRef.current !== null) {
      hScrollRef.current.scrollLeft = columnsRef.current.scrollLeft;
    }
  }, [hScrollWidth]);

  function onColumnsScroll(event: React.UIEvent<HTMLDivElement>) {
    const bar = hScrollRef.current;
    if (bar === null || syncingScrollRef.current === 'bar') return;
    syncingScrollRef.current = 'columns';
    bar.scrollLeft = event.currentTarget.scrollLeft;
    window.requestAnimationFrame(() => {
      if (syncingScrollRef.current === 'columns') syncingScrollRef.current = null;
    });
  }

  function onHScrollBarScroll(event: React.UIEvent<HTMLDivElement>) {
    const cols = columnsRef.current;
    if (cols === null || syncingScrollRef.current === 'columns') return;
    syncingScrollRef.current = 'bar';
    cols.scrollLeft = event.currentTarget.scrollLeft;
    window.requestAnimationFrame(() => {
      if (syncingScrollRef.current === 'bar') syncingScrollRef.current = null;
    });
  }

  function clearSelection() {
    setSelectedIds(new Set());
    lastSelected.current = null;
  }

  async function moveSelectedTo(targetStatus: string, insertIndex?: number) {
    if (drawn === null || bulkMoving) return;
    const sourceBoardId = drawn.board.id;
    const targetColumn = drawn.columns.find((column) => column.status === targetStatus);
    if (targetColumn === undefined) return;
    const toMove = insertIndex !== undefined
      ? selectedCards
      : selectedCards.filter((card) => card.status !== targetStatus);
    if (toMove.length === 0) {
      clearSelection();
      return;
    }
    const others = targetColumn.issues.filter((one) => matches(one) && !selectedSet.has(one.id));
    const at = insertIndex === undefined ? null : Math.max(0, Math.min(insertIndex, others.length));
    const nextCard = at === null ? undefined : others[at];
    const prevCard = at === null ? undefined : others[at - 1];

    setBulkMoving(true);
    setError(null);
    const movedIds = new Set<string>();
    let lastDrawn: IssueBoardDrawn | null = null;
    let firstError: string | null = null;
    let anchorAfterId: string | undefined;
    try {
      for (const card of toMove) {
        try {
          const place = at === null
            ? { status: targetStatus }
            : anchorAfterId !== undefined
              ? { status: card.status !== targetStatus ? targetStatus : undefined, afterIssueId: anchorAfterId }
              : {
                  status: card.status !== targetStatus ? targetStatus : undefined,
                  beforeIssueId: nextCard?.id,
                  afterIssueId: nextCard === undefined ? prevCard?.id : undefined,
                };
          lastDrawn = await moveIssueOnBoard(sourceBoardId, card.id, place);
          movedIds.add(card.id);
          anchorAfterId = card.id;
        } catch (cause) {
          if (firstError === null) firstError = cause instanceof Error ? cause.message : t('The issue could not be moved.');
        }
      }
      // If the user switched to another board while mutations were in flight, never overwrite the new board's state.
      if (activeBoardIdRef.current !== sourceBoardId) return;
      if (lastDrawn !== null) setDrawn(lastDrawn);
      else await loadBoard(sourceBoardId);
      // Recheck after awaiting the fallback reload so a failed move's error never leaks onto a newly selected board.
      if (activeBoardIdRef.current !== sourceBoardId) return;
      if (movedIds.size > 0) {
        setSelectedIds((was) => {
          const next = new Set(was);
          for (const id of movedIds) next.delete(id);
          return next;
        });
        if (movedIds.size === toMove.length) lastSelected.current = null;
        setAnnounced(tf('Moved {count} issue(s) to {column}.', { count: String(movedIds.size), column: targetColumn.label }));
      }
      if (firstError !== null) setError(firstError);
    } finally {
      setBulkMoving(false);
    }
  }

  function dragEnded() {
    setDragging(null);
    setOver(null);
    setSlot(null);
  }

  function drop(column: HTMLElement, status: string, clientY: number) {
    const card = dragging;
    const isBulk = isBulkDragInto(card, status);
    const where = card === null ? null : slotIn(column, clientY, card);
    dragEnded();
    if (card === null) return;
    if (isBulk) {
      void moveSelectedTo(status, where?.index);
      return;
    }
    if (where === null) return;
    void placeCard(card, status, where.index);
  }

  function dropColumn(container: HTMLElement, clientX: number) {
    const moved = movingColumn;
    const where = columnSlotAt(container, clientX);
    setMovingColumn(null);
    setColumnSlot(null);
    if (moved === null) return;
    const from = statuses.findIndex((one) => one.key === moved);
    if (from === -1) return;
    // The line stands in a gap of the columns as they are; the column leaves its own place, so a gap after it is one less.
    void moveColumn(moved, where.index > from ? where.index - 1 : where.index);
  }

  /** Alt+Up and Alt+Down move the focused card one place within its column. */
  function moveFromKeyboard(event: React.KeyboardEvent, card: IssueCard, column: { status: string; label: string; issues: IssueCard[] }) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const at = column.issues.findIndex((one) => one.id === card.id);
    const to = event.key === 'ArrowUp' ? at - 1 : at + 1;
    if (at === -1 || to < 0 || to >= column.issues.length) {
      setAnnounced(to < 0
        ? tf('Issue #{number} is already first in {column}.', { number: String(card.number), column: column.label })
        : tf('Issue #{number} is already last in {column}.', { number: String(card.number), column: column.label }));
      return;
    }
    refocus.current = card.number;
    window.setTimeout(() => { if (refocus.current === card.number) refocus.current = null; }, 2000);
    setAnnounced(tf('Issue #{number} moved to position {position} of {total} in {column}.', {
      number: String(card.number), position: String(to + 1), total: String(column.issues.length), column: column.label,
    }));
    void placeCard(card, column.status, to);
  }

  // A card moved from the keyboard is drawn again in its new place, and a node that moved may have lost the focus: it is given back.
  useEffect(() => {
    if (refocus.current === null) return;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>(`[data-board-card="${refocus.current}"]`)?.focus();
  }, [drawn]);
  /**
   * A card's menu opens at the pointer - or, from the keyboard, at the card - and
   * is kept on screen. It takes the same moves a drop does; the card goes to the top
   * of the column it is moved to, as a drop puts it.
   */
  function openCardMenu(at: { clientX?: number; clientY?: number; currentTarget: Element }, card: IssueCard) {
    let x = at.clientX ?? 0;
    let y = at.clientY ?? 0;
    if (x === 0 && y === 0) {
      const box = at.currentTarget.getBoundingClientRect();
      x = box.left + 12;
      y = box.top + 12;
    }
    const width = 200;
    const height = (drawn?.columns.length ?? 1) * 34 + 80;
    setCardMenu({
      card,
      x: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    });
  }

  // The menu takes the focus on its first item, and arrow keys go through it.
  const cardMenuOpen = cardMenu !== null;
  useEffect(() => {
    if (!cardMenuOpen) return;
    cardMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const away = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !(cardMenuRef.current?.contains(event.target) ?? false)) setCardMenu(null);
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setCardMenu(null); };
    const close = () => setCardMenu(null);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [cardMenuOpen]);

  function cardMenuKeys(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    event.preventDefault();
    items[next]?.focus();
  }

  const board = drawn?.board ?? null;

  /*
   * The panel: opening, switching, closing.
   *
   * Opened from nothing is a step in the history, so Back is how it is put away
   * again; switching from one card to another replaces the step, so going down a
   * column of twenty is not twenty presses of Back to get off the board.
   */
  const setOpenIssue = useCallback((number: number | null) => {
    setSearchParams((was) => {
      const next = new URLSearchParams(was);
      if (number === null) next.delete('issue');
      else next.set('issue', String(number));
      return next;
    }, { replace: number !== null && openNumber !== null });
  }, [setSearchParams, openNumber]);

  /** Asked before the panel is closed or given to another issue while it holds what nobody has saved. */
  const mayLeavePanel = useCallback(() => {
    if (!panelDirty.current) return true;
    if (!window.confirm(t('The panel holds changes that are not saved. Leave them behind?'))) return false;
    panelDirty.current = false;
    return true;
  }, []);

  const closePanel = useCallback(() => {
    if (mayLeavePanel()) setOpenIssue(null);
  }, [mayLeavePanel, setOpenIssue]);

  /** A plain click opens the card in the panel; a modified one, and the middle button, are the link's own. */
  function openCard(event: ReactMouseEvent<HTMLAnchorElement>, card: IssueCard, visibleInColumn: IssueCard[]) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.shiftKey) {
      event.preventDefault();
      toggleSelectCard(card, visibleInColumn, true);
      return;
    }
    event.preventDefault();
    if (card.number === openNumber || !mayLeavePanel()) return;
    setOpenIssue(card.number);
  }

  /*
   * Escape clears an active multi-selection first, or closes the panel - unless it was meant for something else. A list
   * that is open (the assignee box, a type, a hint, the board's own column menu
   * or add box) takes the key first and says so by preventing it; a dialog and
   * the picture viewer are in front of the page and are theirs.
   */
  const escapable = menuFor === null && renaming === null && adding === null && addingIssue === null && editing === null && cardMenu === null;
  useEffect(() => {
    if ((openNumber === null && selectedCards.length === 0) || !escapable) return undefined;
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('dialog[open]') !== null) return;
      if (document.querySelector('[data-testid="board-issue-panel"] [aria-expanded="true"]') !== null) return;
      event.preventDefault();
      if (selectedCards.length > 0) {
        clearSelection();
        return;
      }
      closePanel();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [openNumber, selectedCards.length, escapable, closePanel]);

  /** What the panel reports: the card is what it says, at once. */
  const panelChanged = useCallback((issue: Issue) => {
    setDrawn((was) => (was === null ? was : boardWith(was, issue)));
  }, []);
  const panelHolds = useCallback((dirty: boolean) => {
    panelDirty.current = dirty;
  }, []);
  /** Where the board says the open issue is, which is not where the panel last put it when a card was dragged. */
  const openStatus: IssueStatus | null =
    openNumber === null ? null : drawn?.columns.flatMap((column) => column.issues).find((card) => card.number === openNumber)?.status ?? null;

  /*
   * Room: the panel is dragged by its left edge, and the board gives way. The
   * ceiling is what the row has less what the menu, the gaps and a board worth
   * looking at need, so the board cannot be dragged away; measured from the row
   * and not the window, because the shell's sidebar takes a width of its own.
   */
  const [rowRef, rowWidth] = useRoom('width');
  const panelInitial = rowWidth > 0 ? Math.max(PANEL_NARROWEST, Math.min(PANEL_OPENS_AT, rowWidth - ROW_FURNITURE - BOARD_TWO_COLUMNS)) : PANEL_OPENS_AT;
  const panelWidest = rowWidth > 0 ? Math.max(PANEL_NARROWEST, rowWidth - ROW_FURNITURE - BOARD_NARROWEST) : null;
  const panelWidth = useDragSize({ storageKey: 'orknux.board.issue-panel-width', initial: panelInitial, min: PANEL_NARROWEST, max: panelWidest, edge: 'left' });

  // Fit the sticky panel cleanly inside the scroll viewport and inside ProjectPage's card border.
  const panelRef = useRef<HTMLElement>(null);
  const boardCardRef = useRef<HTMLElement>(null);
  const [panelHeight, setPanelHeight] = useState<number | null>(null);
  useEffect(() => {
    if (openNumber === null) { setPanelHeight(null); return; }
    const panelEl = panelRef.current;
    const scroller = panelEl?.closest('main') ?? null;
    if (panelEl === null || scroller === null) return;
    const measure = () => {
      if (window.innerWidth <= 900) { setPanelHeight(null); return; }
      const mainBox = scroller.getBoundingClientRect();
      const panelTop = Math.max(mainBox.top, panelEl.getBoundingClientRect().top);
      const boardBox = boardCardRef.current?.getBoundingClientRect() ?? null;
      const tallBoard = boardBox !== null && boardBox.height > mainBox.height - 80;
      const maxBottom = tallBoard ? Math.min(mainBox.bottom - 16, Math.floor(boardBox.bottom)) : mainBox.bottom - 16;
      setPanelHeight(Math.max(320, Math.floor(maxBottom - panelTop)));
    };
    measure();
    scroller.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      scroller.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [openNumber]);

  const settingsOpen = editing !== null;

  return (
    <div className={openNumber === null ? styles.boardRow : `${styles.boardRow} ${styles.layoutWithPanel}`} ref={rowRef}>
      <section ref={boardCardRef} className={styles.card} data-testid="boards">
        <div className={styles.stickyHeader} data-testid="board-header">
        <header className={styles.header}>
          <div className={styles.boardList} role="tablist" aria-label={t('Boards')} data-testid="board-list">
            {(boards ?? []).map((one) => (
              <button key={one.id} type="button" role="tab" aria-selected={chosen === one.id}
                className={chosen === one.id ? styles.boardTabOn : styles.boardTab}
                data-board-tab={one.id} title={one.name}
                onClick={() => { setEditing(null); openBoard(one.id); }}>{one.name}</button>
            ))}
            <span className={styles.boardListActions}>
              <button type="button" className={styles.boardNew} onClick={startNew} data-testid="board-new">{t('+ New board')}</button>
              <button type="button" className={styles.boardImport} onClick={() => importInputRef.current?.click()} data-testid="board-import">{t('Import board')}</button>
            </span>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              data-testid="board-import-input"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file !== undefined) void importFromFile(file);
              }}
            />
          </div>
          {board !== null && drawn !== null && (
            <div className={styles.headerActions}>
              <span className={styles.searchGroup}>
                <input
                  type="search"
                  className={styles.boardSearch}
                  value={searching}
                  onChange={(event) => setSearching(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Escape') setSearching(''); }}
                  placeholder={t('Search the board...')}
                  aria-label={t('Search the board')}
                  data-testid="board-search"
                />
                {/* Searching, it says how many are left as each column does: the board's total alone read as if the search had found nothing to hide. */}
                <span className={styles.count} data-testid="board-count">
                  {words.length > 0
                    ? tf('{shown} of {total} issue(s)', { shown: String(drawn.columns.reduce((sum, column) => sum + column.issues.filter(matches).length, 0)), total: String(drawn.total) })
                    : drawn.cut ? tf('Showing the first 500 of {total} - narrow the query.', { total: String(drawn.total) }) : tf('{total} issue(s)', { total: String(drawn.total) })}
                </span>
              </span>
              {/* The board changes while it is open - agents move issues, people comment - so it reads
                  itself again every 5 seconds unless chosen otherwise, and by hand. Not while a card is in
                  the air: a reload under a drag would draw the card back where it came from. */}
              <AutoRefresh onRefresh={() => { if (dragging === null && !bulkMoving) void loadBoard(board.id); }} defaultSeconds={5} />
              <button type="button" className={styles.secondary} onClick={() => void loadBoard(board.id)} disabled={dragging !== null || bulkMoving} data-testid="board-refresh"
                aria-label={t('Refresh')} title={t('Refresh')}>
                <img src={refreshIcon} alt="" width={14} height={14} />
                <span className={styles.wordy}>{t('Refresh')}</span>
              </button>
              {/* Export: the issues this board's query finds, as a file - the reports' control, on the board's own rows. */}
              <span data-testid="board-export">
                <ReportExport
                  name={`board ${board.name}`}
                  columns={exportColumns()}
                  rows={() => fetchIssueBoardRows(board.id, exportColumns())}
                  xlsx={() => fetchIssueBoardWorkbook(board.id, exportColumns())}
                  json={() => fetchIssueBoardDefinition(board.id)}
                  className={styles.exportHolder}
                  buttonClassName={styles.secondary}
                />
              </span>
              <button type="button" className={settingsOpen ? styles.secondaryOn : styles.secondary} aria-expanded={settingsOpen}
                onClick={() => {
                  if (settingsOpen) { setEditing(null); return; }
                  setCheck(null);
                  setEditing({ id: board.id, name: board.name, query: board.query, projectId: board.projectId ?? project.id });
                }} data-testid="board-settings" aria-label={t('Board settings')} title={t('Board settings')}>
                <img src={settingsIcon} alt="" width={14} height={14} />
                <span className={styles.wordy}>{t('Board settings')}</span>
              </button>
            </div>
          )}
        </header>

        {board !== null && <h2 className={styles.title} data-testid="board-title">{board.name}</h2>}
        {drawn !== null && selectedCards.length > 0 && (
          <div className={styles.bulkBar} data-testid="board-bulk-bar" role="region" aria-label={t('Bulk actions')}>
            <span className={styles.bulkCount} data-testid="board-bulk-count">
              {tf('{count} selected', { count: String(selectedCards.length) })}
            </span>
            <label className={styles.bulkLabel} htmlFor="board-bulk-target">{t('Move to')}</label>
            <Select
              id="board-bulk-target"
              className={styles.bulkSelect}
              value={bulkTarget}
              disabled={bulkMoving}
              onChange={(picked) => setBulkTarget(picked)}
              data-testid="board-bulk-target"
            >
              {drawn.columns.map((column) => (
                <option key={column.status} value={column.status}>{column.label}</option>
              ))}
            </Select>
            <button
              type="button"
              className={styles.create}
              disabled={bulkMoving || bulkTarget === '' || selectedCards.every((card) => card.status === bulkTarget)}
              onClick={() => void moveSelectedTo(bulkTarget)}
              data-testid="board-bulk-move"
            >
              {bulkMoving ? t('Moving…') : t('Move')}
            </button>
            <button
              type="button"
              className={styles.secondary}
              disabled={bulkMoving}
              onClick={clearSelection}
              data-testid="board-bulk-clear"
            >
              {t('Clear')}
            </button>
          </div>
        )}
        </div>

        {editing !== null && (
          <div className={styles.editor} data-testid="board-editor">
            <label className={styles.label} htmlFor="board-name">{t('Name')}</label>
            <input id="board-name" className={styles.input} value={editing.name} placeholder={t('My work')}
              onChange={(event) => setEditing({ ...editing, name: event.target.value })} />
            {projects.length > 1 && (
              <>
                <label className={styles.label} htmlFor="board-project">{t('Project')}</label>
                <Select id="board-project" className={styles.input} value={editing.projectId}
                  onChange={(picked) => setEditing((was) => (was === null ? was : { ...was, projectId: picked }))} data-testid="board-project">
                  {projects.filter((one) => !one.archived || one.id === editing.projectId).map((one) => (
                    <option key={one.id} value={one.id}>{one.key} · {one.name}</option>
                  ))}
                </Select>
              </>
            )}
            <span className={styles.labelWithHint}>
              <span className={styles.label}>{t('Query')}</span>
              <FieldHint label={t('Query')}>
                {t('Written the way Jira’s JQL is. Fields: status, type, sprint, labels, assignee, reporter, text, title, number, created, updated, commented. Operators: = != ~ in, not in, is EMPTY, < <= > >=. Optional leading WHERE; combine with AND, OR, NOT and brackets; ORDER BY sorts. Dates: 2026-12-01, -7d, startOfWeek(). Sprints: a name, activeSprints(), or sprint is EMPTY for the backlog. Examples: status in (Open, "In progress") AND assignee = currentUser() · labels = p1 ORDER BY updated DESC · text ~ login AND created >= -14d')}
              </FieldHint>
            </span>
            <IssueQueryEditor key={editing.id} initial={editing.query} vocabulary={vocabulary}
              onChange={(query) => setEditing((was) => (was === null ? was : { ...was, query }))}
              errorAt={check !== null && !check.valid ? { position: check.position ?? 0, message: check.message ?? '' } : null} />
            <p className={check !== null && !check.valid ? styles.checkBad : styles.checkGood} data-testid="board-query-check" role="status">
              {check === null ? ' ' : check.valid
                ? tf('Finds {count} issue(s).', { count: String(check.count ?? 0) })
                : tf('{message} - at character {position}.', { message: check.message ?? '', position: String(check.position ?? 0) })}
            </p>
            <div className={styles.editorActions}>
              <button type="button" className={styles.create} disabled={editing.name.trim() === '' || (check !== null && !check.valid)}
                onClick={() => void save()} data-testid="board-save">{t('Save board')}</button>
              <button type="button" className={styles.secondary} onClick={() => setEditing(null)}>{t('Cancel')}</button>
              {board !== null && (
                <button type="button" className={styles.danger} onClick={() => { setEditing(null); void remove(board); }}
                  data-testid="board-remove">{t('Remove board')}</button>
              )}
            </div>
          </div>
        )}

        {making && (
          <NewBoardDialog workspaceId={workspaceId} projects={[project]} projectId={project.id}
            onClose={() => setMaking(false)}
            onMade={(made) => { setMaking(false); boardsChanged(); openBoard(made.id); }} />
        )}

        {error !== null && <p className={styles.error} role="alert">{error}</p>}
        {notice !== null && (
          <p className={styles.notice} role="status" data-testid="board-notice">
            <span>
              {tf('Issue #{number} was added to {column}, but does not match this board’s query.', {
                number: String(notice.number),
                column: notice.columnLabel,
              })}
            </span>
            <Link to={`/workspace/${workspaceId}/issues/${notice.number}`} className={styles.noticeLink}>
              {tf('Open #{number}', { number: String(notice.number) })}
            </Link>
            <button type="button" className={styles.noticeDismiss} onClick={() => setNotice(null)} aria-label={t('Dismiss')}>×</button>
          </p>
        )}

        <p className={styles.srOnly} role="status" aria-live="polite" data-testid="board-announce">{announced}</p>

        {boards === null ? (
          <Loader />
        ) : boards.length === 0 && editing === null ? (
          <p className={styles.empty}>{t('No boards in this project yet. A board is a query over its issues - make one with + New board.')}</p>
        ) : board !== null && drawn !== null ? (
          <>
            <div
              ref={columnsRef}
              className={hScrollWidth > 0 ? `${styles.columns} ${styles.columnsHiddenBar}` : styles.columns}
              data-testid="board-columns"
              onScroll={onColumnsScroll}
              onDragOver={(event) => {
                if (movingColumn === null) return;
                event.preventDefault();
                const next = columnSlotAt(event.currentTarget, event.clientX);
                setColumnSlot((was) => (was !== null && was.index === next.index && was.left === next.left ? was : next));
              }}
              onDragLeave={(event) => {
                if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setColumnSlot(null);
              }}
              onDrop={(event) => {
                if (movingColumn === null) return;
                event.preventDefault();
                dropColumn(event.currentTarget, event.clientX);
              }}
            >
              {movingColumn !== null && columnSlot !== null && (
                <span className={styles.columnDropLine} style={{ left: columnSlot.left }} data-column-drop-line={columnSlot.index} aria-hidden="true" />
              )}
              {drawn.columns.map((column) => (
                <div key={column.status}
                  className={over === column.status ? `${styles.column} ${styles.columnOver}` : styles.column}
                  data-board-column={column.status}
                  onDragOver={(event) => {
                    if (dragging === null) return;
                    event.preventDefault();
                    setOver(column.status);
                    const next = slotIn(event.currentTarget, event.clientY, dragging);
                    if (next !== null) setSlot((was) => (was !== null && was.status === column.status && was.index === next.index && was.top === next.top ? was : { status: column.status, ...next }));
                  }}
                  onDragLeave={(event) => {
                    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
                    setOver((was) => (was === column.status ? null : was));
                    setSlot((was) => (was !== null && was.status === column.status ? null : was));
                  }}
                  onDrop={(event) => {
                    if (dragging === null) return;
                    event.preventDefault();
                    drop(event.currentTarget, column.status, event.clientY);
                  }}
                >
                  <div className={styles.columnHead} draggable={renaming?.status !== column.status}
                    data-column-head={column.status}
                    onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', column.status); setMovingColumn(column.status); }}
                    onDragEnd={() => { setMovingColumn(null); setColumnSlot(null); setOver(null); }}
                  >
                    <span className={styles.dot} style={column.color ? { background: column.color } : undefined} aria-hidden="true" />
                    {renaming?.status === column.status ? (
                      <input className={styles.columnRename} value={renaming.label} autoFocus aria-label={t('Column name')}
                        data-testid="column-rename"
                        onChange={(event) => setRenaming({ status: column.status, label: event.target.value })}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') { event.preventDefault(); void renameColumn(); }
                          if (event.key === 'Escape') setRenaming(null);
                        }}
                        onBlur={() => void renameColumn()} />
                    ) : (
                      <span className={styles.columnName} title={t('Double-click to rename')}
                        onDoubleClick={() => setRenaming({ status: column.status, label: column.label })}>{column.label}</span>
                    )}
                    <span className={styles.columnCount}>
                      {words.length === 0 ? column.total : `${column.issues.filter(matches).length}/${column.total}`}
                    </span>
                    <span className={styles.columnMenuHolder} data-column-menu-holder>
                      <button type="button" className={styles.columnMenuButton} aria-label={tf('Column {name}', { name: column.label })}
                        aria-expanded={menuFor === column.status} data-column-menu={column.status}
                        onClick={() => setMenuFor((was) => (was === column.status ? null : column.status))}>⋯</button>
                      {menuFor === column.status && (
                        <span className={styles.columnMenu} role="menu">
                          <button type="button" role="menuitem" data-column-menu-add-issue={column.status}
                            onClick={() => openAddIssue(column.status)}>{t('Add issue')}</button>
                          <button type="button" role="menuitem" data-column-menu-select-all={column.status}
                            disabled={column.issues.filter(matches).length === 0}
                            onClick={() => selectAllInColumn(column.issues.filter(matches))}>{t('Select all')}</button>
                          <button type="button" role="menuitem" onClick={() => { setMenuFor(null); setRenaming({ status: column.status, label: column.label }); }}>{t('Rename')}</button>
                          <button type="button" role="menuitem" disabled={statuses.findIndex((one) => one.key === column.status) <= 0}
                            onClick={() => void moveColumn(column.status, statuses.findIndex((one) => one.key === column.status) - 1)}>{t('Move left')}</button>
                          <button type="button" role="menuitem" disabled={statuses.findIndex((one) => one.key === column.status) >= statuses.length - 1}
                            onClick={() => void moveColumn(column.status, statuses.findIndex((one) => one.key === column.status) + 1)}>{t('Move right')}</button>
                          <button type="button" role="menuitem" className={styles.columnMenuDanger} data-testid="column-remove"
                            onClick={() => void removeColumn(column.status)}>{t('Remove column')}</button>
                        </span>
                      )}
                    </span>
                  </div>
                  {addingIssue?.status === column.status ? (
                    <div className={styles.addIssueBox} data-column-add-issue-form={column.status}>
                      <div className={styles.addIssueModes} role="tablist" aria-label={t('Add issue')}>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={addingIssue.mode === 'new'}
                          className={addingIssue.mode === 'new' ? styles.addIssueModeOn : styles.addIssueMode}
                          data-testid="column-add-issue-mode-new"
                          onClick={() => setAddingIssue({ status: column.status, mode: 'new' })}
                        >{t('New')}</button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={addingIssue.mode === 'existing'}
                          className={addingIssue.mode === 'existing' ? styles.addIssueModeOn : styles.addIssueMode}
                          data-testid="column-add-issue-mode-existing"
                          onClick={() => {
                            setExistingSearch('');
                            setExistingFound([]);
                            setAddingIssue({ status: column.status, mode: 'existing' });
                          }}
                        >{t('Existing')}</button>
                      </div>
                      {addingIssue.mode === 'new' ? (
                        <form
                          className={styles.addIssueForm}
                          onSubmit={(event) => {
                            event.preventDefault();
                            void submitNewIssue(column.status, column.label);
                          }}
                        >
                          <input
                            className={styles.addIssueInput}
                            value={newIssueTitle}
                            autoFocus
                            disabled={addingBusy}
                            placeholder={t('Issue title')}
                            aria-label={t('Issue title')}
                            data-testid="column-add-issue-title"
                            onChange={(event) => setNewIssueTitle(event.target.value)}
                            onKeyDown={(event) => { if (event.key === 'Escape') closeAddIssue(); }}
                          />
                          <div className={styles.addIssueActions}>
                            <button
                              type="submit"
                              className={styles.addIssueSubmit}
                              disabled={addingBusy || newIssueTitle.trim() === ''}
                              data-testid="column-add-issue-submit"
                            >{t('Add')}</button>
                            <button type="button" className={styles.addIssueCancel} disabled={addingBusy}
                              onClick={closeAddIssue}>{t('Cancel')}</button>
                          </div>
                        </form>
                      ) : (
                        <div className={styles.addIssueForm}>
                          <input
                            className={styles.addIssueInput}
                            value={existingSearch}
                            autoFocus
                            disabled={addingBusy}
                            placeholder={t('Search by # or title')}
                            aria-label={t('Search by # or title')}
                            data-testid="column-add-issue-search"
                            onChange={(event) => setExistingSearch(event.target.value)}
                            onKeyDown={(event) => { if (event.key === 'Escape') closeAddIssue(); }}
                          />
                          <div className={styles.addIssueResults} data-testid="column-add-issue-results">
                            {existingLoading ? (
                              <span className={styles.addIssueHint}>{t('Searching…')}</span>
                            ) : existingFound.length === 0 ? (
                              <span className={styles.addIssueHint}>{t('No matching issues outside this column.')}</span>
                            ) : (
                              existingFound.map((one) => (
                                <button
                                  key={one.id}
                                  type="button"
                                  className={styles.addIssueResult}
                                  disabled={addingBusy}
                                  data-column-add-issue-pick={one.number}
                                  onClick={() => void pickExistingIssue(one, column.status, column.label)}
                                >
                                  <span className={styles.addIssueResultTop}>
                                    <span className={styles.number}>#{one.number}</span>
                                    <span className={styles.addIssueResultStatus}>{statusLabel(one.status, statuses)}</span>
                                  </span>
                                  <span className={styles.addIssueResultTitle}>{one.title}</span>
                                </button>
                              ))
                            )}
                          </div>
                          <div className={styles.addIssueActions}>
                            <button type="button" className={styles.addIssueCancel} disabled={addingBusy}
                              onClick={closeAddIssue}>{t('Cancel')}</button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className={styles.addIssue}
                      data-column-add-issue={column.status}
                      onClick={() => openAddIssue(column.status)}
                    >{t('+ Add issue')}</button>
                  )}
                  <div className={styles.cards} data-board-cards={column.status}>
                    {slot !== null && slot.status === column.status && dragging !== null && (
                      <span className={styles.dropLine} style={{ top: slot.top }} data-drop-line={slot.index} aria-hidden="true" />
                    )}
                    {(() => {
                      const visibleCards = column.issues.filter(matches);
                      return visibleCards.map((card) => {
                        const isSelected = selectedSet.has(card.id);
                        const isBeingDragged = dragging?.id === card.id || (bulkDragging && isSelected);
                        return (
                      <Link key={card.id} to={`/workspace/${workspaceId}/issues/${card.number}`}
                        className={[
                          styles.cardItem,
                          isBeingDragged ? styles.cardDragging : '',
                          openNumber === card.number ? styles.cardOpen : '',
                          isSelected ? styles.cardSelected : '',
                          selectedSet.size > 0 ? styles.cardSelectable : '',
                        ].filter(Boolean).join(' ')}
                        draggable data-board-card={card.number}
                        data-board-card-selected={isSelected ? '' : undefined}
                        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                        data-board-card-open={openNumber === card.number ? '' : undefined}
                        aria-current={openNumber === card.number ? 'true' : undefined}
                        onClick={(event) => {
                          // The click that ends a long press opened the card's menu; it must not open the issue too.
                          if (pressedLong.current) { event.preventDefault(); pressedLong.current = false; return; }
                          openCard(event, card, visibleCards);
                        }}
                        onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', card.id); setDragging(card); }}
                        onDragEnd={dragEnded}
                        onContextMenu={(event) => { event.preventDefault(); openCardMenu(event, card); }}
                        onKeyDown={(event) => {
                          if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
                            event.preventDefault();
                            openCardMenu(event, card);
                            return;
                          }
                          moveFromKeyboard(event, card, column);
                        }}
                        onTouchStart={(event) => {
                          const touch = event.touches[0];
                          const target = event.currentTarget;
                          if (touch === undefined) return;
                          pressTimer.current = window.setTimeout(() => {
                            pressTimer.current = null;
                            pressedLong.current = true;
                            openCardMenu({ clientX: touch.clientX, clientY: touch.clientY, currentTarget: target }, card);
                          }, 500);
                        }}
                        onTouchMove={() => { if (pressTimer.current !== null) { window.clearTimeout(pressTimer.current); pressTimer.current = null; } }}
                        onTouchEnd={(event) => {
                          if (pressTimer.current !== null) { window.clearTimeout(pressTimer.current); pressTimer.current = null; }
                          if (pressedLong.current) { event.preventDefault(); pressedLong.current = false; }
                        }}
                      >
                        <span className={styles.cardTop}>
                          <span className={styles.number}>#{card.number}</span>
                          {card.type !== null && <IssueTypeBadge name={card.type} />}
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isSelected}
                            aria-label={tf('Select issue #{number}', { number: String(card.number) })}
                            className={isSelected ? `${styles.cardCheck} ${styles.cardCheckOn}` : styles.cardCheck}
                            data-board-card-select={card.number}
                            onMouseDown={(event) => event.stopPropagation()}
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              toggleSelectCard(card, visibleCards, event.shiftKey);
                            }}
                          >
                            {isSelected ? '✓' : ''}
                          </button>
                        </span>
                        <span className={styles.cardTitle}>{card.title}</span>
                        {(card.labels.length > 0 || card.assignee !== null) && (
                          <span className={styles.cardFoot}>
                            {card.labels.map((label) => <span key={label} className={styles.label2}>{label}</span>)}
                            {card.assignee !== null && (
                              <span
                                className={styles.assignee}
                                data-board-card-assignee
                                title={card.assigneeKind !== null ? `${card.assignee} · ${t(ASSIGNEE_KIND_LABEL[card.assigneeKind])}` : card.assignee}
                              >
                                <BoardFace name={card.assignee} faces={faces} />
                                <span className={styles.assigneeName}>{card.assignee}</span>
                              </span>
                            )}
                          </span>
                        )}
                      </Link>
                        );
                      });
                    })()}
                    {column.issues.length === 0 && addingIssue?.status !== column.status && <span className={styles.none}>{t('Nothing here')}</span>}
                    {column.issues.length > 0 && words.length > 0 && !column.issues.some(matches) && <span className={styles.none}>{t('Nothing matches')}</span>}
                  </div>
                </div>
              ))}
              {adding === null ? (
                <button type="button" className={styles.addColumn} onClick={() => setAdding('')} data-testid="column-add">{t('+ Add column')}</button>
              ) : (
                <div className={styles.column}>
                  <input className={styles.columnRename} value={adding} autoFocus placeholder={t('Column name')} aria-label={t('Column name')}
                    data-testid="column-add-name"
                    onChange={(event) => setAdding(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') { event.preventDefault(); void addColumn(); }
                      if (event.key === 'Escape') setAdding(null);
                    }}
                    onBlur={() => void addColumn()} />
                  <span className={styles.none}>{t('A new status, at the end. Enter adds it.')}</span>
                </div>
              )}
            </div>
            {hScrollWidth > 0 && (
              <div
                ref={hScrollRef}
                className={styles.hScrollSticky}
                data-testid="board-hscroll"
                aria-label={t('Board horizontal scroll')}
                onScroll={onHScrollBarScroll}
              >
                <div className={styles.hScrollSpacer} style={{ width: hScrollWidth }} />
              </div>
            )}
            {cardMenu !== null && drawn !== null && createPortal(
              (() => {
                const menuBulk = selectedSet.size > 1 && selectedSet.has(cardMenu.card.id);
                const moveTargets = menuBulk
                  ? drawn.columns.filter((column) => selectedCards.some((card) => card.status !== column.status))
                  : drawn.columns.filter((column) => column.status !== cardMenu.card.status);
                return (
              <div ref={cardMenuRef} className={styles.cardMenu} role="menu" data-testid="card-menu"
                style={{ left: cardMenu.x, top: cardMenu.y }} onKeyDown={cardMenuKeys}>
                <span className={styles.cardMenuHead}>
                  {menuBulk ? tf('Move {count} selected to', { count: String(selectedSet.size) }) : t('Move to')}
                </span>
                {moveTargets.map((column) => (
                  <button key={column.status} type="button" role="menuitem" className={styles.cardMenuItem}
                    data-card-menu-move={column.status}
                    onClick={() => {
                      const card = cardMenu.card;
                      setCardMenu(null);
                      if (menuBulk) void moveSelectedTo(column.status);
                      else void moveCard(card, column.status);
                    }}>
                    <span className={styles.dot} style={column.color ? { background: column.color } : undefined} aria-hidden="true" />
                    {column.label}
                  </button>
                ))}
                <span className={styles.cardMenuRule} aria-hidden="true" />
                <button type="button" role="menuitem" className={styles.cardMenuItem} data-card-menu-open
                  onClick={() => { const number = cardMenu.card.number; setCardMenu(null); navigate(`/workspace/${workspaceId}/issues/${number}`); }}>
                  {t('Open')}
                </button>
              </div>
                );
              })(),
              document.body,
            )}
          </>
        ) : chosen !== null && error === null ? (
          <Loader />
        ) : null}
      </section>
      {openNumber !== null && (
        <>
          <ResizeHandle orientation="vertical" label={t('Resize the issue panel')} valueNow={panelWidth.size} valueMin={PANEL_NARROWEST}
            valueMax={panelWidest ?? PANEL_OPENS_AT} title={t('Drag to resize; double-click to put it back')} dragging={panelWidth.dragging}
            handlers={panelWidth.handlers} className={styles.panelHandle} />
          <aside ref={panelRef} className={styles.panel} style={{ width: panelWidth.size, ...(panelHeight !== null ? { height: panelHeight } : {}) }} data-testid="board-issue-panel" aria-label={tf('Issue #{number}', { number: String(openNumber) })}>
            <WorkspaceIssuePanel
              session={session}
              workspaceId={workspaceId}
              number={openNumber}
              panel={{
                fullPage: `/workspace/${workspaceId}/issues/${openNumber}`,
                onClose: closePanel,
                onChanged: panelChanged,
                onDirty: panelHolds,
                status: openStatus,
              }}
            />
          </aside>
        </>
      )}
      </div>
  );
}

/**
 * An assignee on a card, drawn as who they are: an agent or a model as the face
 * every chat gives it (its provider's mark), a person as initials on their own
 * colour - the one live editing draws their pointer in, keyed by username, so the
 * same person is the same colour wherever they appear. It used to be grey
 * initials for everybody, an agent included.
 */
function BoardFace({ name, faces }: { name: string; faces: IssueFaces }) {
  const agent = faces.agentNamed(name);
  if (agent !== undefined) {
    return (
      <AgentAvatar
        className={styles.assigneeAvatar}
        size={18}
        title={name}
        testId="board-card-face"
        providerType={agent.providerType}
        icon={agent.icon}
      />
    );
  }
  const person = faces.personNamed(name);
  return (
    <span
      className={`${styles.assigneeAvatar} ${styles.personAvatar}`}
      style={{ background: colourOf(person?.hint ?? name) }}
      aria-hidden="true"
      data-testid="board-card-face"
      data-face="person"
    >
      {initialsOf(name)}
    </span>
  );
}
