import { useEffect, useRef, useState } from 'react';
import searchIcon from '../assets/search.svg';
import type { RefObject } from 'react';

import { ResizeHandle, useDragSize } from './DragSize';
import styles from './SectionMenu.module.css';
import { t } from '../i18n';

export interface SectionMenuProps {
  /** The element whose `h2[id]` headings are the sections. */
  within: RefObject<HTMLElement | null>;
  /**
   * Where the sections are not headings: a selector for elements carrying an
   * `id` and their menu label in `data-menu-entry`. A form drawn as one card -
   * an agent's - has fields, not sections, and each named field is then an
   * entry and its own block for the search.
   */
  entries?: string;
  /**
   * The levels under a section, for a page whose sections hold groups and
   * settings: [group] is what heads a group of settings inside a section, and
   * [row] one setting, named by its [label]. The section the reader is in
   * opens to show them - groups, and the settings of the group they are in -
   * so a long page is three steps deep in the menu rather than one.
   */
  nested?: { group: string; row: string; label: string };
}

interface Entry {
  id: string;
  label: string;
  /** The groups and settings under this section, in page order; empty without [SectionMenuProps.nested]. */
  children: Sub[];
}

/** A group or a setting inside a section: the element is what is scrolled to and measured. */
interface Sub {
  key: string;
  label: string;
  element: HTMLElement;
  children: Sub[];
}

/** The room left between the menu's last entry and the Save bar under it. */
const MENU_FOOT_GAP_PX = 16;

/** How far under the top of its scrolling frame a heading lands when its entry is pressed. */
const HEADING_GAP_PX = 24;

/** The menu's width: as it always was until dragged, and how far a drag may take it. */
const MENU_WIDTH = 240;
const MENU_MIN = 140;
const MENU_MAX = 520;

/**
 * The box the page's content scrolls in: the main area where the shell scrolls
 * the content under its top bar, else the window. Where a heading lands, and
 * which one counts as current, are measured from its top, not the window's.
 */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  let held: HTMLElement | null = element.parentElement;
  while (held !== null) {
    const overflow = getComputedStyle(held).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return held;
    held = held.parentElement;
  }
  return null;
}

/**
 * The sections of a long settings page, down the side of it.
 *
 * Read off the page rather than declared beside it: every `h2` with an id
 * inside [within] is an entry, in page order, so a section added or taken
 * away - or shown only to some people - is in the menu or not without anybody
 * remembering a second list. Pressing one scrolls to it; the one in view is
 * marked as the page scrolls.
 */
/**
 * The blocks a section is made of, for the search: on a page whose headings
 * are siblings inside one card, what follows a heading up to the next; on a
 * page of one card per section, the card's children besides the title.
 */
function blocksOf(heading: HTMLElement, headings: HTMLElement[]): HTMLElement[] {
  const parent = heading.parentElement;
  if (parent === null) return [];
  const siblings = headings.filter((one) => one.parentElement === parent).length > 1;
  if (siblings) {
    const held: HTMLElement[] = [];
    let next = heading.nextElementSibling;
    while (next !== null && !(next instanceof HTMLHeadingElement && next.id !== '')) {
      if (next instanceof HTMLElement) held.push(next);
      next = next.nextElementSibling;
    }
    return held;
  }
  const card = heading.closest<HTMLElement>('section, form') ?? parent;
  return [...card.children].filter((one): one is HTMLElement => one instanceof HTMLElement && !one.contains(heading));
}

/** How long a section an address named is kept in view while what loads above it settles. */
const SETTLE_MS = 3_000;

export function SectionMenu({ within, entries: selector, nested }: SectionMenuProps) {
  const which = selector ?? 'h2[id]';
  const [entries, setEntries] = useState<Entry[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  /** The group and the setting under the reading line, inside the current section. */
  const [currentSub, setCurrentSub] = useState<string[]>([]);
  /** What is typed into the menu's search: a setting is kept where its words match, a section where any setting is. */
  const [looking, setLooking] = useState('');
  const [matching, setMatching] = useState<Set<string> | null>(null);
  /*
   * The entry last pressed, held as current while it is in view. Near the
   * foot of a page the frame cannot scroll a section up to the line, so the
   * one pressed never became current and the mark stayed on whatever had
   * last reached the top. Let go of the moment the reader scrolls themselves.
   */
  const pressed = useRef<string | null>(null);
  /** Whether the address's #section has been honoured; once, so later scrolling is the reader's own. */
  const arrived = useRef(false);
  /** Lets go of a section an address named, once it has been held in view while the page settled. */
  const holding = useRef<(() => void) | null>(null);

  useEffect(() => {
    const root = within.current;
    if (root === null) return undefined;

    const scan = () => {
      const headings = [...root.querySelectorAll<HTMLElement>(which)].filter((one) => one.id !== '');
      headings.forEach((heading) => {
        heading.style.scrollMarginTop = `${HEADING_GAP_PX}px`;
      });
      const found = headings.map((heading) => ({
        id: heading.id,
        label: heading.dataset.menuEntry ?? labelOf(heading),
        children: nested === undefined ? [] : subsOf(heading, blocksOf(heading, headings), nested),
      }));
      setEntries((held) => (sameEntries(held, found) ? held : found));
    };
    scan();
    // Sections arrive with the data, after the first paint.
    const watcher = new MutationObserver(scan);
    watcher.observe(root, { childList: true, subtree: true });
    return () => watcher.disconnect();
    // `nested` is a literal at the call site; its selectors are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [within, which, nested?.group, nested?.row, nested?.label]);

  /*
   * An address naming a section - Go to's rows, a link from elsewhere - lands
   * on it. The browser's own jump happened before the section existed, and
   * looks at the window while the page scrolls in its frame; so once the
   * entries have arrived the named one is brought up here, and marked.
   */
  useEffect(() => {
    if (arrived.current || entries.length === 0) return;
    const wanted = decodeURIComponent(window.location.hash.slice(1));
    if (wanted === '') return;
    const target = within.current?.querySelector<HTMLElement>(`[id="${CSS.escape(wanted)}"]`);
    if (target === null || target === undefined) return;
    arrived.current = true;
    pressed.current = wanted;
    setCurrent(wanted);
    target.scrollIntoView({ block: 'start' });
    /*
     * Sections that load after it - drawn with their own data - grow the page
     * above it and push it out of view. For a few seconds it is held where it
     * landed as the page settles, until the person scrolls for themselves.
     */
    const root = within.current;
    if (root === null) return;
    let held = true;
    const letGo = () => {
      held = false;
    };
    const keep = new ResizeObserver(() => {
      if (held && target.isConnected) target.scrollIntoView({ block: 'start' });
    });
    keep.observe(root);
    const events = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
    events.forEach((name) => window.addEventListener(name, letGo, { passive: true }));
    const done = window.setTimeout(() => holding.current?.(), SETTLE_MS);
    // Let go on unmount or after the settling time, not when the entries change: they change as the very sections it waits for arrive.
    holding.current = () => {
      letGo();
      keep.disconnect();
      window.clearTimeout(done);
      events.forEach((name) => window.removeEventListener(name, letGo));
      holding.current = null;
    };
  }, [within, entries]);

  useEffect(() => () => holding.current?.(), []);

  useEffect(() => {
    const root = within.current;
    if (root === null || entries.length === 0) return undefined;
    const headings = entries
      .map((entry) => root.querySelector<HTMLElement>(`[id="${CSS.escape(entry.id)}"]`))
      .filter((one): one is HTMLElement => one !== null);
    /*
     * The current section is the last heading above the clearance line - the
     * one whose settings are under the reader's eye - rather than whichever
     * heading happens to cross the viewport, which marks two at once and none
     * while a long section fills the screen.
     */
    const scroller = scrollerOf(root);
    const mark = () => {
      const top = scroller?.getBoundingClientRect().top ?? 0;
      const bottom = scroller?.getBoundingClientRect().bottom ?? window.innerHeight;
      const line = top + HEADING_GAP_PX + 8;
      const held = pressed.current === null ? null : headings.find((one) => one.id === pressed.current) ?? null;
      if (held !== null) {
        const at = held.getBoundingClientRect().top;
        if (at >= top - 1 && at < bottom) {
          setCurrent(held.id);
          setCurrentSub([]);
          return;
        }
      }
      let chosen: string | null = headings[0]?.id ?? null;
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top <= line) chosen = heading.id;
      }
      setCurrent(chosen);
      // Inside it, the group and then the setting last above the line.
      const subs = entries.find((entry) => entry.id === chosen)?.children ?? [];
      const path: string[] = [];
      let level = subs;
      while (level.length > 0) {
        const above = level.filter((one) => one.element.offsetParent !== null && one.element.getBoundingClientRect().top <= line + 40);
        const at = above.at(-1);
        if (at === undefined) break;
        path.push(at.key);
        level = at.children;
      }
      setCurrentSub((held) => (held.join('/') === path.join('/') ? held : path));
    };
    const letGo = () => {
      pressed.current = null;
    };
    mark();
    window.addEventListener('scroll', mark, { passive: true, capture: true });
    window.addEventListener('resize', mark);
    // What the reader does to scroll, as against the scroll a pressed entry asked for.
    window.addEventListener('wheel', letGo, { passive: true });
    window.addEventListener('touchmove', letGo, { passive: true });
    window.addEventListener('keydown', letGo);
    return () => {
      window.removeEventListener('scroll', mark, { capture: true });
      window.removeEventListener('resize', mark);
      window.removeEventListener('wheel', letGo);
      window.removeEventListener('touchmove', letGo);
      window.removeEventListener('keydown', letGo);
    };
  }, [within, entries]);

  /*
   * The search hides what does not match and shows it again when the box is
   * cleared: a block is kept where its own words hold what was typed, a
   * heading where any of its blocks is, and the menu lists what is left.
   */
  useEffect(() => {
    const root = within.current;
    if (root === null) return undefined;
    const headings = [...root.querySelectorAll<HTMLElement>(which)].filter((one) => one.id !== '');
    const query = looking.trim().toLowerCase();
    const kept = new Set<string>();
    /** What was hidden inside a block, setting by setting, to be shown again. */
    const touched: HTMLElement[] = [];
    // An entry that is a field rather than a heading is the whole of its own block.
    const asFields = selector !== undefined;
    headings.forEach((heading) => {
      if (asFields) {
        const named = [...heading.querySelectorAll('[id], [name], [aria-label]')]
          .map((one) => `${one.id} ${one.getAttribute('name') ?? ''} ${one.getAttribute('aria-label') ?? ''}`)
          .join(' ');
        const hit = query === '' || `${heading.dataset.menuEntry ?? ''} ${heading.textContent ?? ''} ${named}`.toLowerCase().includes(query);
        heading.style.display = hit ? '' : 'none';
        if (hit) kept.add(heading.id);
        return;
      }
      const blocks = blocksOf(heading, headings);
      let any = false;
      const sectionHit = query !== '' && (heading.textContent ?? '').toLowerCase().includes(query);
      blocks.forEach((block) => {
        // What a block says, and what its controls are called underneath: a box named
        // revisionRetentionDays answers to "retention" though its label says "kept for".
        const named = [...block.querySelectorAll('[id], [name], [aria-label]')]
          .map((one) => `${one.id} ${one.getAttribute('name') ?? ''} ${one.getAttribute('aria-label') ?? ''}`)
          .join(' ');
        const words = `${block.textContent ?? ''} ${named}`.toLowerCase();
        const hit = query === '' || words.includes(query) || (heading.textContent ?? '').toLowerCase().includes(query);
        block.style.display = hit ? '' : 'none';
        if (hit) any = true;
        /*
         * Inside a block that holds several settings - a group of forty under
         * Limits - each setting is kept or hidden on its own words, and a group
         * left with none goes too. Kept whole, "zip" left all forty on the page
         * and in the menu for the two that said it.
         */
        if (hit && nested !== undefined && query !== '' && !sectionHit) {
          const rows = [...(block.matches(nested.row) ? [block] : []), ...block.querySelectorAll<HTMLElement>(nested.row)];
          if (rows.length > 1) {
            rows.forEach((row) => {
              const said = [...row.querySelectorAll('[id], [name], [aria-label]')]
                .map((one) => `${one.id} ${one.getAttribute('name') ?? ''} ${one.getAttribute('aria-label') ?? ''}`)
                .join(' ');
              const rowHit = `${row.textContent ?? ''} ${said}`.toLowerCase().includes(query);
              row.style.display = rowHit ? '' : 'none';
              touched.push(row);
            });
            block.querySelectorAll<HTMLElement>(nested.group).forEach((group) => {
              // The group's settings are what its own container holds; where that container is the
              // block itself, the heading alone is what to hide.
              const scope = group.parentElement ?? block;
              const hidden = scope === block ? group : scope;
              const groupHit = (group.textContent ?? '').toLowerCase().includes(query);
              const shown = [...scope.querySelectorAll<HTMLElement>(nested.row)].some((row) => row.style.display !== 'none');
              if (groupHit) scope.querySelectorAll<HTMLElement>(nested.row).forEach((row) => { row.style.display = ''; });
              hidden.style.display = shown || groupHit ? '' : 'none';
              touched.push(hidden);
            });
          }
        }
      });
      const title = heading.closest<HTMLElement>('section, form') === heading.parentElement?.closest('section, form') && blocks.length > 0 && headings.filter((one) => one.parentElement === heading.parentElement).length > 1
        ? heading
        : (heading.closest<HTMLElement>('section, form') ?? heading);
      title.style.display = any || query === '' ? '' : 'none';
      if (any || query === '') kept.add(heading.id);
    });
    setMatching(query === '' ? null : kept);
    return () => {
      touched.forEach((one) => { one.style.display = ''; });
      headings.forEach((heading) => {
        if (asFields) {
          heading.style.display = '';
          return;
        }
        blocksOf(heading, headings).forEach((block) => { block.style.display = ''; });
        heading.style.display = '';
        const card = heading.closest<HTMLElement>('section, form');
        if (card !== null) card.style.display = '';
      });
    };
  // `nested` is a literal at the call site; its selectors are what matter.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [within, looking, entries, which, selector, nested?.row, nested?.group]);

  /*
   * The menu ends above the floating Save bar, or the foot of its frame where
   * a page has none, and scrolls inside itself past that. Sticky and taller
   * than the window, its last entries could only be reached by scrolling the
   * whole page to its end - and the Save bar sat over them even then.
   */
  const menu = useRef<HTMLElement>(null);
  const shownCount = entries.length;
  /*
   * Its width, dragged at its right edge and kept for every settings page:
   * three levels deep, a setting's name is longer than the 176 pixels a list
   * of sections needed - 240 to start, and the reader's own after a drag.
   */
  const width = useDragSize({ storageKey: 'orknux.section-menu.width', initial: MENU_WIDTH, min: MENU_MIN, max: MENU_MAX, edge: 'right' });
  useEffect(() => {
    const held = menu.current;
    if (held === null) return undefined;
    const fit = () => {
      const column = held.parentElement ?? held;
      if (getComputedStyle(column).position !== 'sticky') {
        held.style.maxHeight = '';
        return;
      }
      const scroller = scrollerOf(held);
      const frame = scroller?.getBoundingClientRect();
      const bar = [...document.querySelectorAll<HTMLElement>('[data-save-bar]')]
        .map((one) => one.getBoundingClientRect().top)
        .filter((top) => top > 0);
      const floor = Math.min(frame?.bottom ?? window.innerHeight, ...bar) - MENU_FOOT_GAP_PX;
      /*
       * Where it rests while the page scrolls under it. At the end of a page the sections stop above the
       * floor, and a menu reaching to the floor was pushed up out of the frame by its own height, its search
       * and first entries with it: there it ends where the sections do.
       */
      const inset = scroller === null ? 0 : parseFloat(getComputedStyle(scroller).paddingTop) || 0;
      const rest = (frame?.top ?? 0) + inset + (parseFloat(getComputedStyle(column).top) || 0);
      const top = held.getBoundingClientRect().top;
      const ends = within.current?.getBoundingClientRect().bottom ?? floor;
      const room = top <= rest + 1 ? Math.min(floor, ends) - rest : floor - top;
      held.style.maxHeight = `${Math.max(120, room)}px`;
    };
    fit();
    window.addEventListener('scroll', fit, { passive: true, capture: true });
    window.addEventListener('resize', fit);
    return () => {
      window.removeEventListener('scroll', fit, { capture: true });
      window.removeEventListener('resize', fit);
    };
  }, [within, shownCount]);

  /*
   * The marked entry kept in the menu's view. Three levels deep the menu is
   * taller than the window, and the section being read - and the group and
   * setting under it - could be below its fold, marked where nobody saw it.
   * The menu's own scroll only: the page is where the reader is.
   */
  useEffect(() => {
    const held = menu.current;
    if (held === null) return;
    const marked = [...held.querySelectorAll<HTMLElement>('[aria-current="location"]')].at(-1);
    if (marked === undefined) return;
    const box = held.getBoundingClientRect();
    const at = marked.getBoundingClientRect();
    if (at.top < box.top + 40) held.scrollTop -= box.top + 40 - at.top;
    else if (at.bottom > box.bottom - 16) held.scrollTop += at.bottom - (box.bottom - 16);
  }, [current, currentSub]);

  if (entries.length < 2) return null;
  const shown = matching === null ? entries : entries.filter((entry) => matching.has(entry.id));

  return (
    <div className={styles.menuColumn} style={{ width: width.size }} data-testid="section-menu-column">
    <nav ref={menu} className={styles.menu} aria-label={t('Sections')} data-testid="section-menu">
      <label className={styles.search}>
        <img src={searchIcon} alt="" width={14} height={14} />
        <input
          type="search"
          className={styles.searchInput}
          value={looking}
          onChange={(event) => setLooking(event.target.value)}
          placeholder={t('Search settings…')}
          aria-label={t('Search settings')}
          data-testid="settings-search"
        />
      </label>
      {matching !== null && shown.length === 0 && <span className={styles.nothing}>{t('No setting matches.')}</span>}
      {shown.map((entry) => (
        <div key={entry.id} className={styles.entryGroup}>
        <a
          href={`#${entry.id}`}
          className={entry.id === current ? `${styles.entry} ${styles.entryCurrent}` : styles.entry}
          aria-current={entry.id === current ? 'location' : undefined}
          onClick={(event) => {
            event.preventDefault();
            pressed.current = entry.id;
            setCurrent(entry.id);
            within.current?.querySelector<HTMLElement>(`[id="${CSS.escape(entry.id)}"]`)?.scrollIntoView({ block: 'start' });
            history.replaceState(null, '', `#${entry.id}`);
          }}
        >
          {entry.label}
        </a>
        {/* The section being read opens to its groups and settings; while searching, every section kept shows what matched. */}
        {(entry.id === current || matching !== null) && entry.children.length > 0 && (
          <SubEntries subs={entry.children} depth={2} path={entry.id === current ? currentSub : []} onPick={(sub) => {
            pressed.current = null;
            sub.element.scrollIntoView({ block: 'center' });
          }} />
        )}
        </div>
      ))}
    </nav>
    <ResizeHandle
      orientation="vertical"
      className={styles.menuResize}
      label={t('Width of the settings menu')}
      valueNow={width.size}
      valueMin={MENU_MIN}
      valueMax={MENU_MAX}
      title={t('Drag to change the width; double-click to put it back')}
      dragging={width.dragging}
      handlers={width.handlers}
    />
    </div>
  );
}

/**
 * A section's groups and settings, a level at a time: a group shows its own
 * settings when the reader is in it, or while a search is narrowing them.
 * What the search hid on the page is left out here too.
 */
function SubEntries({ subs, depth, path, onPick }: { subs: Sub[]; depth: 2 | 3; path: string[]; onPick: (sub: Sub) => void }) {
  const visible = subs.filter((one) => one.element.style.display !== 'none' && one.element.closest<HTMLElement>('[style*="display: none"]') === null);
  if (visible.length === 0) return null;
  return (
    <div className={styles.subs} data-menu-depth={depth}>
      {visible.map((sub) => {
        const here = path[0] === sub.key;
        return (
          <div key={sub.key}>
            <button
              type="button"
              className={here ? `${styles.sub} ${styles.subCurrent}` : styles.sub}
              aria-current={here ? 'location' : undefined}
              data-menu-sub={sub.key}
              title={sub.label}
              onClick={() => onPick(sub)}
            >
              {sub.label}
            </button>
            {depth === 2 && sub.children.length > 0 && (here || path.length === 0 && visible.length === 1) && (
              <SubEntries subs={sub.children} depth={3} path={path.slice(1)} onPick={onPick} />
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * A section's groups and settings in page order: a [group] heading collects
 * the [row]s after it until the next group; a row before any group stands on
 * its own at the second level.
 */
function subsOf(heading: HTMLElement, blocks: HTMLElement[], nested: { group: string; row: string; label: string }): Sub[] {
  const found: HTMLElement[] = [];
  blocks.forEach((block) => {
    if (block.matches(nested.group) || block.matches(nested.row)) found.push(block);
    block.querySelectorAll<HTMLElement>(`${nested.group}, ${nested.row}`).forEach((one) => found.push(one));
  });
  const subs: Sub[] = [];
  let group: Sub | null = null;
  found.forEach((element, at) => {
    if (element.matches(nested.group)) {
      group = { key: `${heading.id}/g${at}`, label: labelOf(element), element, children: [] };
      subs.push(group);
      return;
    }
    // A row inside a row - a nested setting - is its parent's business.
    if (element.parentElement?.closest(nested.row) !== null && element.parentElement?.closest(nested.row) !== undefined) return;
    const named = element.querySelector<HTMLElement>(nested.label);
    const label = named === null ? '' : labelOf(named);
    if (label === '') return;
    const sub: Sub = { key: `${heading.id}/r${at}`, label, element, children: [] };
    if (group !== null) (group as Sub).children.push(sub);
    else subs.push(sub);
  });
  return subs;
}

/**
 * What a heading says, without what sits beside it: the (?) of a hint is a
 * button in the heading, and "Chat?" is not the section's name.
 */
function labelOf(heading: HTMLElement): string {
  const copy = heading.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('button, [role="tooltip"], [role="button"]').forEach((one) => one.remove());
  return copy.textContent?.trim() || heading.id;
}

function sameEntries(a: Entry[], b: Entry[]): boolean {
  return a.length === b.length && a.every((one, at) => one.id === b[at].id && one.label === b[at].label && sameSubs(one.children, b[at].children));
}

function sameSubs(a: Sub[], b: Sub[]): boolean {
  return a.length === b.length && a.every((one, at) => one.key === b[at].key && one.label === b[at].label && one.element === b[at].element && sameSubs(one.children, b[at].children));
}
