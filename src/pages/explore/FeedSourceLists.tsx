import { useState } from 'react';
import type { DragEvent, KeyboardEvent, ReactNode } from 'react';
import type { FeedList, FeedSource } from '../../api/feeds';
import chevronIcon from '../../assets/chevron-down.svg';
import folderIcon from '../../assets/folder.svg';
import usersIcon from '../../assets/users.svg';
import lockIcon from '../../assets/lock.svg';
import plusIcon from '../../assets/plus.svg';
import { t, tf } from '../../i18n';
import rail from '../workspace/WorkspaceMemoryPage.module.css';
import styles from './FeedsPage.module.css';

/** The group a source someone else shared, and nobody here has placed, sits in: not a list, so it has no id of its own. */
export const SHARED_GROUP = 'shared';

/**
 * Which of [lists] a source is drawn in: its own list where that is one of
 * them, and Shared in this workspace otherwise - so a source never drops out
 * of the rail because its list is gone or the answer did not say.
 */
export function placeOf(source: FeedSource, lists: FeedList[]): string {
  return source.listId != null && lists.some((one) => one.mine !== false && one.id === source.listId) ? source.listId : SHARED_GROUP;
}

/**
 * The sources a list or group in the rail holds: one of the person's own
 * lists, what they filed there; somebody else's shared list, every source in
 * it they may read - whether or not they also filed it among their own; and
 * Shared in this workspace, the shared sources of others they have filed
 * nowhere and no shared list holds.
 */
export function membersOf(key: string, sources: FeedSource[], lists: FeedList[]): FeedSource[] {
  const theirs = lists.find((one) => one.id === key && one.mine === false);
  if (theirs !== undefined) {
    const held = new Set(theirs.sourceIds);
    return sources.filter((one) => held.has(one.id));
  }
  if (key !== SHARED_GROUP) return sources.filter((one) => placeOf(one, lists) === key);
  const listed = new Set(lists.filter((one) => one.mine === false).flatMap((one) => one.sourceIds));
  return sources.filter((one) => placeOf(one, lists) === SHARED_GROUP && !listed.has(one.id));
}

/** What the drag of a source carries: its id, under a type of our own so nothing else dropped here is read as one. */
const DRAGGED = 'application/x-orknux-feed-source';

/** What a source's row needs to be dragged, spread onto it by whoever draws it. */
export interface Draggable {
  draggable: true;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
}

export interface FeedSourceListsProps {
  sources: FeedSource[];
  lists: FeedList[];
  /** The list or group being read, or null where a single source, or All, is. */
  chosenList: string | null;
  onChooseList: (id: string) => void;
  onToggle: (list: FeedList) => void;
  onMove: (sourceId: string, listId: string | null) => void;
  onCreate: (name: string) => Promise<void>;
  /** A source's row, as the page draws one; nested under its list. */
  renderSource: (source: FeedSource, drag: Draggable) => ReactNode;
}

/**
 * The person's lists down the Feed Sources rail, each a folder with its
 * sources under it: their default list first, named after them, the others by
 * name; then the lists other people share, with their owner's name, read but
 * not filled from here; and - where somebody else's shared sources sit in no
 * list drawn here - Shared in this workspace last. A list is chosen to read all of its sources
 * together, folded by its chevron, and filled by dragging a source onto it
 * (or by Move to list over the entries, which is the way on a phone).
 *
 * Somebody else's shared sources get a group of their own rather than joining
 * the default list: that list carries the person's name, and a source turning
 * up in it because a colleague shared it would read as one they had added.
 */
export function FeedSourceLists({ sources, lists, chosenList, onChooseList, onToggle, onMove, onCreate, renderSource }: FeedSourceListsProps) {
  const [over, setOver] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [sharedFolded, setSharedFolded] = useState(sharedFoldedBefore);
  /** Somebody else's shared lists folded by this person, kept in this browser: the list's own fold is its owner's. */
  const [theirsFolded, setTheirsFolded] = useState<string[]>(theirsFoldedBefore);
  const unplaced = membersOf(SHARED_GROUP, sources, lists);
  const mine = lists.filter((one) => one.mine !== false);
  const theirs = lists.filter((one) => one.mine === false);

  function drag(source: FeedSource): Draggable {
    return {
      draggable: true,
      onDragStart: (event) => {
        event.dataTransfer.setData(DRAGGED, source.id);
        event.dataTransfer.effectAllowed = 'move';
      },
    };
  }

  function dropProps(key: string, listId: string | null) {
    return {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!event.dataTransfer.types.includes(DRAGGED)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setOver(key);
      },
      onDragLeave: () => setOver((was) => (was === key ? null : was)),
      onDrop: (event: DragEvent<HTMLElement>) => {
        const id = event.dataTransfer.getData(DRAGGED);
        setOver(null);
        if (id === '') return;
        event.preventDefault();
        onMove(id, listId);
      },
    };
  }

  function group(
    key: string,
    name: string,
    icon: string,
    folded: boolean,
    toggle: () => void,
    held: FeedSource[],
    listId: string | null,
    isDefault: boolean,
    seen: { shared: boolean; owner: string | null; droppable: boolean },
  ) {
    const unread = held.reduce((sum, one) => sum + one.unreadCount, 0);
    const chosen = chosenList === key;
    return (
      <div key={`list-${key}`} className={styles.listGroup}>
        <div
          className={`${styles.listRow} ${over === key ? styles.listRowOver : ''}`}
          data-testid="feed-list-row"
          data-list={name}
          data-default={isDefault ? 'true' : undefined}
          data-shared={seen.shared ? 'true' : undefined}
          data-owner={seen.owner ?? undefined}
          title={seen.owner !== null ? tf('Shared by {person}', { person: seen.owner }) : undefined}
          {...(seen.droppable ? dropProps(key, listId) : {})}
        >
          <button
            type="button"
            className={styles.listToggle}
            onClick={toggle}
            aria-expanded={!folded}
            aria-label={folded ? t('Show the sources in the list') : t('Hide the sources in the list')}
            title={folded ? t('Show the sources in the list') : t('Hide the sources in the list')}
            data-testid="feed-list-toggle"
          >
            <img src={chevronIcon} alt="" width={12} height={12} className={folded ? styles.listChevronFolded : styles.listChevron} />
          </button>
          <button
            type="button"
            className={chosen ? rail.catalogCurrent : rail.catalog}
            onClick={() => onChooseList(key)}
            aria-current={chosen ? 'true' : undefined}
            data-testid="feed-list-choose"
          >
            <img src={icon} alt="" width={14} height={14} />
            <span className={rail.catalogName}>
              {name}
              {seen.owner !== null && <span className={styles.listOwner}> · {seen.owner}</span>}
            </span>
            {/* A private list says so with a lock; a shared one carries no mark, as most things in the workspace are seen by it. */}
            {!seen.shared && key !== SHARED_GROUP && (
              <img src={lockIcon} alt={t('Private')} title={t('Private: only you see this list')} width={12} height={12} data-testid="feed-list-private" />
            )}
            {unread > 0 && <span className={chosen ? rail.countCurrent : rail.count}>{unread}</span>}
          </button>
        </div>
        {!folded && (
          <div className={styles.listSources} data-testid="feed-list-sources" data-list={name}>
            {held.length === 0 ? (
              seen.droppable && <p className={`${rail.sidebarNote} ${styles.listEmpty}`}>{t('Drag a source here')}</p>
            ) : (
              held.map((one) => renderSource(one, drag(one)))
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      {mine.map((list) =>
        group(list.id, list.name, folderIcon, list.collapsed, () => onToggle(list), membersOf(list.id, sources, lists), list.id, list.isDefault, {
          shared: list.shared,
          owner: null,
          droppable: true,
        }),
      )}
      {theirs.map((list) => {
        const folded = theirsFolded.includes(list.id);
        return group(
          list.id,
          list.name,
          folderIcon,
          folded,
          () => {
            const next = folded ? theirsFolded.filter((one) => one !== list.id) : [...theirsFolded, list.id];
            setTheirsFolded(next);
            rememberTheirsFolded(next);
          },
          membersOf(list.id, sources, lists),
          list.id,
          false,
          { shared: true, owner: list.ownerName, droppable: false },
        );
      })}
      {unplaced.length > 0 &&
        group(SHARED_GROUP, t('Shared in this workspace'), usersIcon, sharedFolded, () => {
          setSharedFolded(!sharedFolded);
          rememberSharedFolded(!sharedFolded);
        }, unplaced, null, false, { shared: true, owner: null, droppable: true })}
      {naming ? (
        <NewListName
          onCancel={() => setNaming(false)}
          onSave={async (name) => {
            await onCreate(name);
            setNaming(false);
          }}
        />
      ) : (
        <button type="button" className={`${rail.catalog} ${styles.newList}`} onClick={() => setNaming(true)} data-testid="feed-new-list">
          <img src={plusIcon} alt="" width={12} height={12} />
          <span className={rail.catalogName}>{t('New list')}</span>
        </button>
      )}
    </>
  );
}

/** A name typed in place: Enter keeps it, Escape or leaving the box lets it go. */
export function NewListName({ initial = '', onSave, onCancel, testId = 'feed-new-list-name' }: { initial?: string; onSave: (name: string) => Promise<void>; onCancel: () => void; testId?: string }) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function save() {
    const name = value.trim();
    if (name === '' || busy) return onCancel();
    setBusy(true);
    try {
      await onSave(name);
    } finally {
      setBusy(false);
    }
  }

  function key(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      void save();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  }

  return (
    <input
      className={styles.listName}
      autoFocus
      value={value}
      placeholder={t('Name of the list')}
      aria-label={t('Name of the list')}
      maxLength={200}
      disabled={busy}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={key}
      onBlur={() => void save()}
      data-testid={testId}
    />
  );
}

/** Which of other people's shared lists this browser has folded. */
const THEIRS_FOLDED_KEY = 'orknux.feeds.theirsFolded';

function theirsFoldedBefore(): string[] {
  try {
    const held: unknown = JSON.parse(window.localStorage.getItem(THEIRS_FOLDED_KEY) ?? '[]');
    return Array.isArray(held) ? held.filter((one): one is string => typeof one === 'string') : [];
  } catch {
    return [];
  }
}

function rememberTheirsFolded(folded: string[]) {
  try {
    window.localStorage.setItem(THEIRS_FOLDED_KEY, JSON.stringify(folded));
  } catch {
    // A browser that keeps nothing unfolds them again on every visit.
  }
}

/** Whether Shared in this workspace is folded, per browser; a group, not a list, so it has no row to keep it on. */
const SHARED_FOLDED_KEY = 'orknux.feeds.sharedFolded';

function sharedFoldedBefore(): boolean {
  try {
    return window.localStorage.getItem(SHARED_FOLDED_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberSharedFolded(folded: boolean) {
  try {
    window.localStorage.setItem(SHARED_FOLDED_KEY, folded ? '1' : '0');
  } catch {
    // A browser that keeps nothing folds it again on every visit; nothing else depends on it.
  }
}
