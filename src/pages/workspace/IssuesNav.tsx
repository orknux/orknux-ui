import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { fetchIssueBoards } from '../../api/boards';
import type { IssueBoard } from '../../api/boards';
import { t } from '../../i18n';
import styles from './IssuesNav.module.css';

/** What a move inside the tracker carries, so the page arriving draws without its entrance. */
export const WITHIN_ISSUES = { withinIssues: true };

/** Whether this page was reached from the tracker's own menu. */
export function useArrivedWithinIssues(): boolean {
  const state: unknown = useLocation().state;
  return typeof state === 'object' && state !== null && (state as { withinIssues?: boolean }).withinIssues === true;
}

/**
 * The boards last read, per workspace, so the menu is drawn whole the moment
 * a page opens rather than growing a line after the read - which moved New
 * board down under the pointer.
 */
const remembered = new Map<string, IssueBoard[]>();

/** Keeps what a page read, for the next page's menu. */
export function rememberBoards(workspaceId: string, boards: IssueBoard[]): void {
  remembered.set(workspaceId, boards);
}

/** What the menu last knew for this workspace, or null before the first read. */
export function rememberedBoards(workspaceId: string): IssueBoard[] | null {
  return remembered.get(workspaceId) ?? null;
}

export interface IssuesNavProps {
  workspaceId: string;
  /** Which view is open: the issue list, or a board by its id. */
  current: 'issues' | string;
  /** The boards where the page already holds them, so a save shows here at once; read here otherwise. */
  boards?: IssueBoard[] | null;
  /** What New board does where the page can open its own editor; elsewhere it goes to the boards page to do it. */
  onNew?: () => void;
}

/**
 * The menu to the left of the tracker: the issue list first, then every board
 * under it, and New board at the end - so a board is one click from the list
 * and from every other board, and making one is where the boards are.
 */
export function IssuesNav({ workspaceId, current, boards, onNew }: IssuesNavProps) {
  const [read, setRead] = useState<IssueBoard[] | null>(() => rememberedBoards(workspaceId));
  useEffect(() => {
    if (boards !== undefined) {
      if (boards !== null) rememberBoards(workspaceId, boards);
      return;
    }
    void fetchIssueBoards(workspaceId).then((held) => { rememberBoards(workspaceId, held); setRead(held); }, () => setRead([]));
  }, [workspaceId, boards]);
  const shown = boards ?? read ?? rememberedBoards(workspaceId);
  const base = `/workspace/${workspaceId}/issues`;

  return (
    <nav className={styles.nav} aria-label={t('Issues')} data-testid="issues-nav">
      <Link to={base} state={WITHIN_ISSUES} className={current === 'issues' ? styles.itemActive : styles.item}
        aria-current={current === 'issues' ? 'page' : undefined} data-testid="issues-nav-issues">
        {t('All issues')}
      </Link>
      {/* A line between the list of every issue and the boards, which are views of some of them. */}
      <hr className={styles.divider} data-testid="issues-nav-divider" />
      <span className={styles.heading}>{t('Boards')}</span>
      {(shown ?? []).map((board) => (
        <Link key={board.id} to={`${base}/boards?board=${board.id}`} state={WITHIN_ISSUES} title={board.name}
          className={current === board.id ? styles.itemActive : styles.item}
          aria-current={current === board.id ? 'page' : undefined} data-issues-nav-board={board.id}>
          {board.name}
        </Link>
      ))}
      {onNew !== undefined ? (
        <button type="button" className={styles.add} onClick={onNew} data-testid="board-new">{t('+ New board')}</button>
      ) : (
        <Link to={`${base}/boards?new=1`} state={WITHIN_ISSUES} className={styles.add} data-testid="board-new">{t('+ New board')}</Link>
      )}
    </nav>
  );
}
