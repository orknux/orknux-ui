import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, DragEvent, MouseEvent as ReactMouseEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { fetchPagePins, pinPage, renamePagePin, reorderPagePins, unpinPage } from '../api/pins';
import type { PagePin } from '../api/pins';
import type { Workspace } from '../api/workspaces';
import pinIcon from '../assets/pin.svg';
import { sectionAt, switchedOffAt } from '../navigation';
import { useModulesOff } from '../session/modules';
import { pageSubject } from '../session/pageSubject';
import { cachedWorkspaces, loadWorkspaces, onWorkspacesChanged } from '../session/workspaces';
import { t, tf } from '../i18n';
import styles from './FooterPins.module.css';

/**
 * The person's pinned pages, at the left end of the footer: a chip per page,
 * the button that pins the page they are on, and a "+N" menu for what does
 * not fit.
 *
 * Kept on the server (`pagePins`), so the same row is there on every browser
 * and device the person signs in on, and held here between pages - every page
 * draws its own shell, and a row that emptied and refilled on each navigation
 * would flicker under the cursor of somebody reaching for it.
 */
let cached: PagePin[] | null = null;
const listeners = new Set<(pins: PagePin[]) => void>();

function remember(pins: PagePin[]) {
  cached = pins;
  listeners.forEach((listener) => listener(pins));
}

function usePins(): PagePin[] | null {
  const [pins, setPins] = useState(cached);
  useEffect(() => {
    listeners.add(setPins);
    // Asked again on every page, quietly: another device may have pinned something since.
    fetchPagePins().then(remember).catch(() => undefined);
    return () => {
      listeners.delete(setPins);
    };
  }, []);
  return pins;
}

/** How many workspaces are asked for when deciding whether a pin's workspace can still be opened; the shell's own number. */
const WORKSPACE_LOOKUP = 100;

/** The workspaces this person can open, or null while unknown - or while there are more than one page of them, when nothing is dimmed for it. */
function useOpenWorkspaces(): Set<string> | null {
  const known = (list: Workspace[] | null) => (list === null || list.length >= WORKSPACE_LOOKUP ? null : new Set(list.map((one) => String(one.id))));
  const [open, setOpen] = useState(() => known(cachedWorkspaces()));
  useEffect(() => {
    const ask = () => {
      loadWorkspaces(WORKSPACE_LOOKUP).then((list) => setOpen(known(list))).catch(() => undefined);
    };
    ask();
    return onWorkspacesChanged(ask);
  }, []);
  return open;
}

/** The path of an address, without its query or fragment. */
function pathOf(address: string): string {
  return address.replace(/[?#].*$/, '');
}

/** An address without its fragment: what decides whether a pin is the page open now. */
function withoutFragment(address: string): string {
  return address.replace(/#.*$/, '');
}

/** The longest name a new pin is given; renaming can say more, up to the server's 120. */
const TITLE_SEED = 60;

/**
 * What a new pin is called: what the page has open - the name the browser tab
 * shows (a document's, a workflow's), or else what the page told Quick Chat it
 * has open (an article, a feed source) - and otherwise the page's own name in
 * the navigation.
 */
export function pinTitle(pathname: string, title: string | undefined): string {
  const named = title ?? pageSubject()?.title ?? sectionAt(pathname)?.goTo.label ?? 'Orknux';
  const trimmed = named.trim() === '' ? 'Orknux' : named.trim();
  return trimmed.length > TITLE_SEED ? `${trimmed.slice(0, TITLE_SEED - 1)}…` : trimmed;
}

/** Why a pin cannot be opened now, or null where it can. */
function unavailable(pin: PagePin, openWorkspaces: Set<string> | null, off: ReturnType<typeof useModulesOff>): string | null {
  const path = pathOf(pin.address);
  const workspace = /^\/workspace\/([^/]+)/.exec(path)?.[1];
  if (workspace !== undefined && openWorkspaces !== null && !openWorkspaces.has(workspace)) {
    return t('This page is in a workspace you can no longer open.');
  }
  if (off !== null && switchedOffAt(path, off)) return t('This page is switched off on this server.');
  return null;
}

/** The space between chips, as the stylesheet has it; read here to add up what fits. */
const GAP = 6;

interface Menu {
  pin: PagePin;
  x: number;
  y: number;
  renaming: string | null;
}

export function FooterPins({ title, inline = false }: { title?: string; inline?: boolean }) {
  const pins = usePins();
  const openWorkspaces = useOpenWorkspaces();
  const off = useModulesOff();
  const { pathname, search, hash } = useLocation();
  const here = `${pathname}${search}`;
  const current = pins?.find((pin) => withoutFragment(pin.address) === here) ?? null;

  const [menu, setMenu] = useState<Menu | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  /* ---------------------------------------------------------- what fits */

  const box = useRef<HTMLDivElement>(null);
  const measuring = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(Number.MAX_SAFE_INTEGER);

  useLayoutEffect(() => {
    const container = box.current;
    const ruler = measuring.current;
    if (container === null || ruler === null) return undefined;
    const fit = () => {
      const chips = [...ruler.querySelectorAll<HTMLElement>('[data-measure-chip]')].map((one) => one.getBoundingClientRect().width);
      const button = ruler.querySelector<HTMLElement>('[data-measure-button]')?.getBoundingClientRect().width ?? 0;
      const more = ruler.querySelector<HTMLElement>('[data-measure-more]')?.getBoundingClientRect().width ?? 0;
      const room = container.getBoundingClientRect().width - button;
      const all = chips.reduce((sum, width) => sum + GAP + width, 0);
      if (all <= room + 0.5) {
        setShown(chips.length);
        return;
      }
      let used = GAP + more;
      let count = 0;
      for (const width of chips) {
        if (used + GAP + width > room + 0.5) break;
        used += GAP + width;
        count += 1;
      }
      setShown(count);
    };
    fit();
    const watching = new ResizeObserver(fit);
    watching.observe(container);
    watching.observe(ruler);
    return () => watching.disconnect();
  }, [pins]);

  /* ---------------------------------------------------------- doing */

  const act = (doing: Promise<PagePin[]>) => {
    setProblem(null);
    doing.then(remember).catch((cause: unknown) => setProblem(cause instanceof Error ? cause.message : String(cause)));
  };

  const pinHere = () => {
    if (current !== null) act(unpinPage(current.id));
    else act(pinPage(`${pathname}${search}${hash}`, pinTitle(pathname, title)));
  };

  const move = (pin: PagePin, by: number) => {
    if (pins === null) return;
    const ids = pins.map((one) => one.id);
    const from = ids.indexOf(pin.id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(from, 1);
    ids.splice(to, 0, pin.id);
    act(reorderPagePins(ids));
  };

  const dropOn = (target: PagePin) => (event: DragEvent) => {
    event.preventDefault();
    const moving = dragging;
    setDragging(null);
    if (pins === null || moving === null || moving === target.id) return;
    const ids = pins.map((one) => one.id).filter((id) => id !== moving);
    ids.splice(ids.indexOf(target.id), 0, moving);
    act(reorderPagePins(ids));
  };

  const openMenu = (pin: PagePin) => (event: ReactMouseEvent) => {
    event.preventDefault();
    setMoreOpen(false);
    setMenu({ pin, x: event.clientX, y: event.clientY, renaming: null });
  };

  // Escape and a click anywhere else close whichever menu is open.
  useEffect(() => {
    if (menu === null && !moreOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenu(null);
        setMoreOpen(false);
      }
    };
    const onDown = (event: MouseEvent) => {
      if (!(event.target instanceof Node) || box.current?.contains(event.target) !== true) {
        setMenu(null);
        setMoreOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [menu, moreOpen]);
  useEffect(() => {
    setMenu(null);
    setMoreOpen(false);
  }, [pathname, search]);

  /* ---------------------------------------------------------- drawing */

  const chip = (pin: PagePin, inMenu: boolean) => {
    const why = unavailable(pin, openWorkspaces, off);
    const icon = sectionAt(pathOf(pin.address))?.goTo.icon ?? pinIcon;
    const lit = pin.id === current?.id;
    const className = [inMenu ? styles.moreItem : styles.chip, lit ? styles.current : '', why !== null ? styles.dimmed : '', dragging === pin.id ? styles.dragged : '']
      .filter(Boolean)
      .join(' ');
    const common = {
      className,
      'data-testid': 'footer-pin',
      'data-pin-id': pin.id,
      'data-current': lit ? 'true' : undefined,
      title: why === null ? pin.title : `${pin.title} - ${why}`,
      onContextMenu: openMenu(pin),
      draggable: !inMenu,
      onDragStart: (event: DragEvent) => {
        event.dataTransfer.effectAllowed = 'move';
        setDragging(pin.id);
      },
      onDragEnd: () => setDragging(null),
      onDragOver: (event: DragEvent) => {
        if (dragging !== null) event.preventDefault();
      },
      onDrop: dropOn(pin),
    };
    const body = (
      <>
        <img className={styles.icon} src={icon} alt="" aria-hidden="true" />
        <span className={styles.label}>{pin.title}</span>
      </>
    );
    if (why !== null) {
      return (
        <span key={pin.id} {...common} role="link" aria-disabled="true" aria-label={`${pin.title} - ${why}`}>
          {body}
        </span>
      );
    }
    return (
      <Link key={pin.id} {...common} to={pin.address} aria-current={lit ? 'page' : undefined} aria-label={pin.title}>
        {body}
      </Link>
    );
  };

  const list = pins ?? [];
  const visible = list.slice(0, shown);
  const hidden = list.slice(shown);
  const index = menu === null ? -1 : list.findIndex((one) => one.id === menu.pin.id);
  const menuStyle: CSSProperties | undefined =
    menu === null ? undefined : { left: Math.min(menu.x, window.innerWidth - 200), bottom: Math.max(window.innerHeight - menu.y + 4, 8) };

  return (
    <div ref={box} className={inline ? `${styles.pins} ${styles.inline}` : styles.pins} data-testid="footer-pins">
      <button
        type="button"
        className={current !== null ? `${styles.pinButton} ${styles.pinButtonOn}` : styles.pinButton}
        onClick={pinHere}
        title={current !== null ? t('Unpin this page') : t('Pin this page')}
        aria-label={current !== null ? t('Unpin this page') : t('Pin this page')}
        aria-pressed={current !== null}
        data-testid="footer-pin-button"
      >
        <img src={pinIcon} alt="" aria-hidden="true" />
      </button>

      {visible.map((pin) => chip(pin, false))}

      {hidden.length > 0 && (
        <button
          type="button"
          className={hidden.some((pin) => pin.id === current?.id) ? `${styles.more} ${styles.current}` : styles.more}
          onClick={() => {
            setMenu(null);
            setMoreOpen((was) => !was);
          }}
          aria-expanded={moreOpen}
          title={tf('{count} more pinned pages', { count: hidden.length })}
          data-testid="footer-pins-more"
        >
          +{hidden.length}
        </button>
      )}

      {moreOpen && hidden.length > 0 && (
        <div className={styles.popup} style={{ left: 0, bottom: 'calc(100% + 6px)' }} role="menu" data-testid="footer-pins-more-menu">
          {hidden.map((pin) => chip(pin, true))}
        </div>
      )}

      {menu !== null && (
        <div className={`${styles.popup} ${styles.popupFixed}`} style={menuStyle} role="menu" data-testid="footer-pin-menu">
          {menu.renaming === null ? (
            <>
              <button type="button" role="menuitem" className={styles.menuItem} onClick={() => setMenu({ ...menu, renaming: menu.pin.title })} data-testid="footer-pin-rename">
                {t('Rename')}
              </button>
              <button type="button" role="menuitem" className={styles.menuItem} disabled={index <= 0} onClick={() => { move(menu.pin, -1); setMenu(null); }} data-testid="footer-pin-left">
                {t('Move left')}
              </button>
              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                disabled={index < 0 || index >= list.length - 1}
                onClick={() => { move(menu.pin, 1); setMenu(null); }}
                data-testid="footer-pin-right"
              >
                {t('Move right')}
              </button>
              <button type="button" role="menuitem" className={styles.menuItem} onClick={() => { act(unpinPage(menu.pin.id)); setMenu(null); }} data-testid="footer-pin-unpin">
                {t('Unpin')}
              </button>
            </>
          ) : (
            <form
              className={styles.rename}
              onSubmit={(event) => {
                event.preventDefault();
                const named = (menu.renaming ?? '').trim();
                if (named !== '') act(renamePagePin(menu.pin.id, named));
                setMenu(null);
              }}
            >
              <input
                className={styles.renameInput}
                value={menu.renaming}
                maxLength={120}
                autoFocus
                aria-label={t('Pin title')}
                onChange={(event) => setMenu({ ...menu, renaming: event.target.value })}
                data-testid="footer-pin-rename-input"
              />
              <button type="submit" className={styles.menuItem} data-testid="footer-pin-rename-save">
                {t('Save')}
              </button>
            </form>
          )}
        </div>
      )}

      {problem !== null && (
        <span className={styles.problem} role="alert" title={problem} data-testid="footer-pins-problem" onClick={() => setProblem(null)}>
          {problem}
        </span>
      )}

      {/* Every chip drawn once more, out of sight, so what fits is added up from real widths rather than guessed. */}
      <div ref={measuring} className={styles.ruler} aria-hidden="true">
        <span className={styles.pinButton} data-measure-button="">
          <img src={pinIcon} alt="" />
        </span>
        {list.map((pin) => (
          <span key={pin.id} className={styles.chip} data-measure-chip="">
            <img className={styles.icon} src={sectionAt(pathOf(pin.address))?.goTo.icon ?? pinIcon} alt="" />
            <span className={styles.label}>{pin.title}</span>
          </span>
        ))}
        <span className={styles.more} data-measure-more="">
          +{list.length}
        </span>
      </div>
    </div>
  );
}
