import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import {
  checkIssueQuery,
  createIssueBoard,
  deleteIssueBoard,
  fetchIssueBoard,
  fetchIssueBoards,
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
import type { IssueStatusDefinition, Issue } from '../../api/issues';
import { projectPath } from '../../api/projects';
import type { IssueProject } from '../../api/projects';
import { initialsOf } from '../../api/users';
import { FieldHint } from '../../components/FieldHint';
import { IssueQueryEditor } from '../../components/IssueQueryEditor';
import type { IssueQueryVocabulary } from '../../components/IssueQueryEditor';
import { Loader } from '../../components/Loader';
import { Select } from '../../components/Select';
import { t, tf } from '../../i18n';
import styles from './ProjectBoard.module.css';

export interface ProjectBoardProps {
  workspaceId: string;
  /** The project whose boards these are: a board shows this project's issues, and its query never says so. */
  project: IssueProject;
  /** Every project of the workspace, for moving a board to another. */
  projects: IssueProject[];
}

/** What a new board starts with: everything not done, newest first - a board somebody can read straight away. */
const STARTING_QUERY = 'ORDER BY updated DESC';

/**
 * A project's Board tab: its boards, and the open one as columns of cards, a
 * column per status, holding what a query finds - written the way Jira's JQL
 * is. A card dragged to another column is that issue moved to that status, so a
 * board is a way of working the tracker rather than a copy of it.
 *
 * A board lives in one project and shows that project's issues; the query
 * is confined to it without saying so, so `project = ORK` is implied and never
 * typed.
 */
export function ProjectBoard({ workspaceId, project, projects }: ProjectBoardProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const chosen = searchParams.get('board');
  const asksNew = searchParams.get('new') === '1';
  /** Opens a board on this tab - or none - keeping the project page on its Board tab. */
  const openBoard = useCallback((id: string | null, replace = false) => {
    setSearchParams(id === null ? { tab: 'board' } : { tab: 'board', board: id }, { replace });
  }, [setSearchParams]);
  const [boards, setBoards] = useState<IssueBoard[] | null>(null);
  const [drawn, setDrawn] = useState<IssueBoardDrawn | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; name: string; query: string; projectId: string } | null>(null);
  const [check, setCheck] = useState<IssueQueryCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<IssueCard | null>(null);
  const [over, setOver] = useState<string | null>(null);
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
    setCheck(null);
    setError(null);
    setEditing({ id: null, name: '', query: STARTING_QUERY, projectId: project.id });
  }

  const loadBoards = useCallback(async () => {
    const held = await fetchIssueBoards(workspaceId, project.id).catch(() => []);
    setBoards(held);
    return held;
  }, [workspaceId, project.id]);

  const loadBoard = useCallback(async (id: string): Promise<IssueBoardDrawn | null> => {
    setError(null);
    try {
      const next = await fetchIssueBoard(id);
      setDrawn(next);
      return next;
    } catch (cause) {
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
        openBoard(held[0].id, true);
      }
    });
    // Only when the project changes; the chosen board is followed below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadBoards]);

  useEffect(() => {
    setAddingIssue(null);
    setNotice(null);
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
      const saved = editing.id === null
        ? await createIssueBoard(workspaceId, editing.name, editing.query, project.id)
        : await updateIssueBoard(editing.id, editing.name, editing.query, editing.projectId);
      setEditing(null);
      if (saved.projectId !== null && saved.projectId !== project.id) {
        // Moved to another project: it is in that project's Board tab now.
        navigate(`${projectPath(workspaceId, saved.projectId, 'board')}&board=${saved.id}`);
        return;
      }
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
    const held = await loadBoards();
    openBoard(held.length > 0 ? held[0].id : null);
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

  async function drop(status: string) {
    const card = dragging;
    setDragging(null);
    setOver(null);
    if (card === null || card.status === status || drawn === null) return;
    // Moved at once on the page, then on the server; read again either way, so the board is what the tracker holds.
    setDrawn({
      ...drawn,
      columns: drawn.columns.map((column) => ({
        ...column,
        issues: column.status === status
          ? [{ ...card, status }, ...column.issues]
          : column.issues.filter((one) => one.id !== card.id),
        total: column.status === status ? column.total + 1 : column.status === card.status ? column.total - 1 : column.total,
      })),
    });
    try {
      await moveIssueTo(card.id, status);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The issue could not be moved.'));
    }
    await loadBoard(drawn.board.id);
  }

  const board = drawn?.board ?? null;

  const settingsOpen = editing !== null && editing.id !== null;
  const heading = editing !== null && editing.id === null ? t('New board') : board?.name ?? t('Boards');

  return (
      <div className={styles.card} data-testid="boards">
        <header className={styles.header}>
          <div className={styles.boardList} role="tablist" aria-label={t('Boards')} data-testid="board-list">
            {(boards ?? []).map((one) => (
              <button key={one.id} type="button" role="tab" aria-selected={chosen === one.id && !(editing !== null && editing.id === null)}
                className={chosen === one.id && !(editing !== null && editing.id === null) ? styles.boardTabOn : styles.boardTab}
                data-board-tab={one.id} title={one.name}
                onClick={() => { setEditing(null); openBoard(one.id); }}>{one.name}</button>
            ))}
            <button type="button" className={styles.boardNew} onClick={startNew} data-testid="board-new">{t('+ New board')}</button>
          </div>
          {board !== null && drawn !== null && !(editing !== null && editing.id === null) && (
            <div className={styles.headerActions}>
              <span className={styles.count} data-testid="board-count">
                {drawn.cut ? tf('Showing the first 500 of {total} - narrow the query.', { total: String(drawn.total) }) : tf('{total} issue(s)', { total: String(drawn.total) })}
              </span>
              <button type="button" className={settingsOpen ? styles.secondaryOn : styles.secondary} aria-expanded={settingsOpen}
                onClick={() => {
                  if (settingsOpen) { setEditing(null); return; }
                  setCheck(null);
                  setEditing({ id: board.id, name: board.name, query: board.query, projectId: board.projectId ?? project.id });
                }} data-testid="board-settings">{t('Board settings')}</button>
            </div>
          )}
        </header>
        {editing !== null && editing.id === null && <h2 className={styles.title} data-testid="board-title">{heading}</h2>}
        {board !== null && !(editing !== null && editing.id === null) && <h2 className={styles.title} data-testid="board-title">{board.name}</h2>}

        {editing !== null && (
          <div className={styles.editor} data-testid="board-editor">
            <label className={styles.label} htmlFor="board-name">{t('Name')}</label>
            <input id="board-name" className={styles.input} value={editing.name} placeholder={t('My work')}
              onChange={(event) => setEditing({ ...editing, name: event.target.value })} />
            {editing.id !== null && projects.length > 1 && (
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
                {t('Written the way Jira’s JQL is. Fields: status, type, labels, assignee, reporter, text, title, number, created, updated, commented. The board’s own project is implied: there is no need to write a project clause. Operators: = != ~ in, not in, is EMPTY, < <= > >=. Optional leading WHERE; combine with AND, OR, NOT and brackets; ORDER BY sorts. Dates: 2026-12-01, -7d, startOfWeek(). Examples: status in (Open, "In progress") AND assignee = currentUser() · labels = p1 ORDER BY updated DESC · text ~ login AND created >= -14d')}
              </FieldHint>
            </span>
            <IssueQueryEditor key={editing.id ?? 'new'} initial={editing.query} vocabulary={vocabulary}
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
              {editing.id !== null && board !== null && (
                <button type="button" className={styles.danger} onClick={() => { setEditing(null); void remove(board); }}
                  data-testid="board-remove">{t('Remove board')}</button>
              )}
            </div>
          </div>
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

        {boards === null ? (
          <Loader />
        ) : boards.length === 0 && editing === null ? (
          <p className={styles.empty}>{t('No boards in this project yet. A board is a query over its issues - make one with + New board.')}</p>
        ) : editing !== null && editing.id === null ? null : board !== null && drawn !== null ? (
          <>
            <div className={styles.columns} data-testid="board-columns">
              {drawn.columns.map((column) => (
                <div key={column.status}
                  className={over === column.status ? `${styles.column} ${styles.columnOver}` : styles.column}
                  data-board-column={column.status}
                  onDragOver={(event) => { if (dragging !== null || movingColumn !== null) { event.preventDefault(); setOver(column.status); } }}
                  onDragLeave={() => setOver((was) => (was === column.status ? null : was))}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (movingColumn !== null) {
                      const moved = movingColumn;
                      setMovingColumn(null);
                      setOver(null);
                      void moveColumn(moved, statuses.findIndex((one) => one.key === column.status));
                    } else {
                      void drop(column.status);
                    }
                  }}
                >
                  <div className={styles.columnHead} draggable={renaming?.status !== column.status}
                    data-column-head={column.status}
                    onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', column.status); setMovingColumn(column.status); }}
                    onDragEnd={() => { setMovingColumn(null); setOver(null); }}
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
                    <span className={styles.columnCount}>{column.total}</span>
                    <span className={styles.columnMenuHolder} data-column-menu-holder>
                      <button type="button" className={styles.columnMenuButton} aria-label={tf('Column {name}', { name: column.label })}
                        aria-expanded={menuFor === column.status} data-column-menu={column.status}
                        onClick={() => setMenuFor((was) => (was === column.status ? null : column.status))}>⋯</button>
                      {menuFor === column.status && (
                        <span className={styles.columnMenu} role="menu">
                          <button type="button" role="menuitem" data-column-menu-add-issue={column.status}
                            onClick={() => openAddIssue(column.status)}>{t('Add issue')}</button>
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
                  <div className={styles.cards}>
                    {column.issues.map((card) => (
                      <Link key={card.id} to={`/workspace/${workspaceId}/issues/${card.number}`}
                        className={dragging?.id === card.id ? `${styles.cardItem} ${styles.cardDragging}` : styles.cardItem}
                        draggable data-board-card={card.number}
                        onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', card.id); setDragging(card); }}
                        onDragEnd={() => { setDragging(null); setOver(null); }}
                      >
                        <span className={styles.cardTop}>
                          <span className={styles.number}>#{card.number}</span>
                          {card.type !== null && <span className={styles.type}>{card.type}</span>}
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
                                <span className={styles.assigneeAvatar} aria-hidden="true">
                                  {initialsOf(card.assignee)}
                                </span>
                                <span className={styles.assigneeName}>{card.assignee}</span>
                              </span>
                            )}
                          </span>
                        )}
                      </Link>
                    ))}
                    {column.issues.length === 0 && addingIssue?.status !== column.status && <span className={styles.none}>{t('Nothing here')}</span>}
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
          </>
        ) : chosen !== null && error === null ? (
          <Loader />
        ) : null}
      </div>
  );
}
