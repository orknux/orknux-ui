import { forgetPluginPages } from '../../session/pluginPages';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import {
  PluginPermissionsRequired,
  fetchMarketplace,
  fetchPluginSource,
  fetchPlugins,
  installFromMarketplace,
  loadPlugin,
  loadPluginFromUrl,
  pluginSize,
  pluginSourceUrl,
  pluginTemplate,
  setPluginEnabled,
  unloadPlugin,
  uploadPlugin,
} from '../../api/plugins';
import type { Loaded, MarketplaceListing, Plugin, PluginPermission } from '../../api/plugins';
import type { SessionUser } from '../../api/session';
import { timeAgo } from '../../api/tools';
import chevronDownIcon from '../../assets/chevron-down-12.svg';
import downloadIcon from '../../assets/download.svg';
import fileCodeIcon from '../../assets/file-code.svg';
import plusIcon from '../../assets/plus.svg';
import puzzleIcon from '../../assets/puzzle.svg';
import refreshIcon from '../../assets/refresh-cw.svg';
import toggleOffIcon from '../../assets/toggle-off.svg';
import toggleOnIcon from '../../assets/toggle-on.svg';
import trashIcon from '../../assets/trash-2.svg';
import { AdminSidebar } from '../../components/AdminSidebar';
import { AppShell } from '../../components/AppShell';
import { ColumnHeader } from '../../components/ColumnHeader';
import { ordered, useTableSort } from '../../components/tableSort';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { Markdown } from '../../components/Markdown';
import { shellUser } from '../../session/user';
import { useTheme } from '../../session/useTheme';
import styles from './AdminPluginsPage.module.css';
import { t } from '../../i18n';
import { zoned } from '../../session/timeZone';

export interface AdminPluginsPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/**
 * The load, stopped at the question.
 *
 * What was being loaded is held rather than fetched again, so accepting is the
 * same load carried on — a file edited, or a URL that has changed since,
 * cannot become a different plugin between the list being read and the list
 * being agreed to. Which of the four doors it came through is what the held
 * fields say.
 */
interface Asking {
  /** The name it arrived as: what was picked, or the last part of the URL. */
  name: string;
  /** The text of a single-file plugin; absent for a zip or a fetched load. */
  source?: string;
  /** The archive itself, for a zip: accepting re-sends the same bytes. */
  archive?: File;
  /** The address, for a load the server fetches: accepting fetches it again. */
  address?: string;
  /** The catalog key, for an install: accepting installs it again. */
  catalogKey?: string;
  /** The server's lists, in the server's words. */
  libraries: string[];
  permissions: PluginPermission[];
  capabilities: PluginPermission[];
}

/**
 * A plugin's face, drawn safely.
 *
 * An SVG from a marketplace is somebody else's markup, and markup put into a
 * page can carry a script. An `<img>` cannot: a browser renders an SVG behind
 * one as a picture and runs nothing in it, so the drawing arrives as a data
 * URI rather than as elements. An emoji is a character and stands as itself;
 * a URL is drawn from where it is, the way any other picture is.
 */
function Face({ icon, iconDark, size }: { icon: string | null; iconDark?: string | null; size: number }) {
  /*
   * Which glyph, decided by the ground it is being drawn on.
   *
   * The cascade cannot reach inside an `<img>`: an SVG behind one is its own
   * document, inherits nothing from this page, and resolves `currentColor` to
   * black - which on the dark theme is a square of nothing. So the catalog
   * ships two files and the choice is made here.
   *
   * A plugin with only the one gets it on both grounds. That is the plugin's
   * decision - an icon in real colours needs no second - and it is why the
   * fallback is `icon` rather than the placeholder.
   */
  const theme = useTheme();
  const chosen = theme === 'dark' ? (iconDark ?? icon) : icon;

  if (chosen === null || chosen === undefined || chosen.trim() === '') {
    return <span aria-hidden="true">🧩</span>;
  }
  const held = chosen.trim();
  if (isDrawing(held)) {
    return (
      <img
        src={`data:image/svg+xml;utf8,${encodeURIComponent(held)}`}
        alt=""
        width={size}
        height={size}
      />
    );
  }
  if (held.startsWith('http://') || held.startsWith('https://')) {
    return <img src={held} alt="" width={size} height={size} />;
  }
  return <span aria-hidden="true">{held}</span>;
}

/**
 * Whether this is an SVG rather than an emoji.
 *
 * Not `startsWith('<svg')`: a real SVG file may open with anything a document
 * is allowed to open with before its root element - whitespace, an XML
 * declaration, a doctype, a licence comment - and one that did was drawn as
 * its own source, a paragraph of markup where a glyph should have been.
 *
 * A sanity check rather than a safety one. What makes somebody else's markup
 * safe to draw is the `<img>` below: a browser renders an SVG behind one as a
 * picture and runs nothing in it.
 */
function isDrawing(held: string): boolean {
  let at = 0;
  while (at < held.length) {
    if (/\s/.test(held[at] ?? '')) {
      at += 1;
    } else if (held.startsWith('<?', at)) {
      const ends = held.indexOf('?>', at);
      if (ends < 0) return false;
      at = ends + 2;
    } else if (held.startsWith('<!--', at)) {
      const ends = held.indexOf('-->', at);
      if (ends < 0) return false;
      at = ends + 3;
    } else if (held.startsWith('<!', at)) {
      const ends = held.indexOf('>', at);
      if (ends < 0) return false;
      at = ends + 1;
    } else {
      return held.startsWith('<svg', at);
    }
  }
  return false;
}

/** Which half of the screen is being read. */
type Tab = 'installed' | 'catalog';

/**
 * How many releases a listing shows before it offers the rest.
 *
 * Enough to read the shape of a history - roughly how often, and how recently -
 * without the list pushing the description it sits under off the screen.
 */
const SHOW_RELEASES = 5;


/**
 * How many tags a row wears before it says how many more there are.
 *
 * A plugin may carry eight, and a row wearing all of them is tags with a name
 * attached. Three is enough to say what kind of thing it is.
 */
const ROW_TAGS = 3;

/**
 * A tag as the catalog holds it, written the way a person reads it.
 *
 * The marketplace's words are lowercase and sometimes hyphenated -
 * `source-control`, `observability` - because they are keys on the other side.
 * Printed raw they read as data somebody forgot to format, and printed as this
 * they are still the catalog's words: only the hyphens and the first letter
 * change, so a tag invented tomorrow needs no entry anywhere.
 */
function readable(tag: string): string {
  const spaced = tag.replace(/[-_]+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** And which shelf of the catalog: what is offered, or what you brought. */
type Source = 'marketplace' | 'local';

/**
 * The plugins loaded into this installation, and where more come from.
 *
 * Two tabs, because they answer two questions. **Installed** is what is
 * running here and what can be done to it — switched off, updated, unloaded.
 * **Catalog** is where a plugin comes from: the marketplace, or a file of
 * your own.
 *
 * Loading is the same act whichever door it arrives by, and refused the same
 * way: a plugin that needs something nobody has agreed to comes back with the
 * lists rather than with the plugin, and that question is put in front of
 * somebody here before the sandbox is relaxed for it.
 */
export function AdminPluginsPage({ session, onSignOut }: AdminPluginsPageProps) {
  const [plugins, setPlugins] = useState<Plugin[] | null>(null);
  /* An order per table: the installed ones and the files loaded by hand. Issue #358. */
  const [order, ascending, sortBy] = useTableSort<'NAME' | 'VERSION' | 'AUTHOR' | 'SOURCE'>(
    'admin-plugins',
    'NAME',
  );
  const [localOrder, localAscending, sortLocal] = useTableSort<'NAME' | 'API' | 'SIZE' | 'LOADED'>(
    'admin-plugin-files',
    'NAME',
    true,
    ['SIZE', 'LOADED', 'API'],
  );

  /** The installed plugins in the order a heading asked for. */
  const arranged =
    plugins === null
      ? null
      : ordered(
          plugins,
          (one) => {
            if (order === 'VERSION') return one.marketplaceVersion ?? one.version ?? '';
            if (order === 'AUTHOR') return one.author ?? '';
            if (order === 'SOURCE') return one.marketplaceKey !== null ? 'marketplace' : 'local';
            return one.name;
          },
          ascending,
          (one) => one.name,
        );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** The plugin whose unload is waiting to be confirmed. */
  const [confirming, setConfirming] = useState<string | null>(null);
  /** The load waiting on somebody agreeing to what the plugin asked for. */
  const [asking, setAsking] = useState<Asking | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** A plugin somewhere on the web, by its URL. */
  const [url, setUrl] = useState('');

  /*
   * Which tab and which shelf, kept in the address.
   *
   * So a link lands where it was sent from, and a refresh does not throw
   * somebody back to Installed while they were reading the catalog. The
   * address is the state rather than a copy of it - there is no `useState`
   * beside this to drift out of step with what the URL says.
   *
   * Replaced rather than pushed: switching tabs is looking around one screen,
   * not going somewhere, and a Back button that walks through every tab
   * somebody glanced at is a Back button nobody can use to leave.
   */
  const [addressed, setAddressed] = useSearchParams();
  const tab: Tab = addressed.get('tab') === 'catalog' ? 'catalog' : 'installed';
  const source: Source = addressed.get('source') === 'local' ? 'local' : 'marketplace';

  /** One of the two, written into the address without disturbing the other. */
  function show(what: { tab?: Tab; source?: Source }) {
    const next = new URLSearchParams(addressed);
    if (what.tab !== undefined) next.set('tab', what.tab);
    if (what.source !== undefined) {
      next.set('source', what.source);
      // A shelf is a fact about the Catalog tab, so naming one means that tab.
      next.set('tab', 'catalog');
    }
    setAddressed(next, { replace: true });
  }
  /** The catalog, read once the shelf is opened rather than on arrival. */
  const [listings, setListings] = useState<MarketplaceListing[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  /** Whether the catalog has been asked for at all; see the effect below. */
  const asked = useRef(false);
  /** Which offering's details are open, by key. */
  const [reading, setReading] = useState<string | null>(null);
  /** What somebody typed to narrow the shelf. */
  const [hunting, setHunting] = useState('');

  /**
   * Which tags the shelf is narrowed to. Empty is all of them.
   *
   * Several at once, and a listing matching *any* of them stays: the question
   * somebody has is "show me the chat and the files ones", not "show me what
   * is both at once" - a plugin is usually more than one thing, and the tag
   * that hid it was the whole reason there is a list here rather than a word.
   *
   * The choices are whatever the catalog answered with rather than anything
   * fixed here, so a tag invented on the other side appears without this
   * screen changing.
   */
  const [filed, setFiled] = useState<string[]>([]);

  /** Whether the tag list is open. It covers the shelf, so it closes easily. */
  const [picking, setPicking] = useState(false);

  /** The tag list itself, for the press-elsewhere that closes it. */
  const tagList = useRef<HTMLDivElement | null>(null);

  /**
   * The catalog's two panes, so their height can be measured rather than
   * counted.
   *
   * See `--catalog-room` in the stylesheet: the height used to be `100vh`
   * less a constant standing for everything above and below, and twice a row
   * was added above it and the constant quietly stopped being true - the
   * panes grew, `main` grew past the window, and the footer went off the
   * bottom of a page that could not be scrolled down to it.
   */
  const catalogBox = useRef<HTMLDivElement | null>(null);

  /** Whether the open listing's history is shown whole. */
  const [showingAll, setShowingAll] = useState(false);

  /**
   * Which half of a listing is being read: what it is, or what it changed.
   *
   * Reset to About as the listing changes, because a tab is a question about
   * *this* plugin - carrying "changelog" onto the next one lands somebody on
   * release notes for something they have not read the description of yet.
   */
  const [half, setHalf] = useState<'about' | 'changelog'>('about');
  /** Whether the whole changelog is open, or the newest few of it. */


  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    fetchPlugins()
      .then((found) => {
        setPlugins(found);
        setLoading(false);
        // A plugin loaded, switched or removed may have added or taken away a page the menus list.
        forgetPluginPages();
      })
      .catch((cause: unknown) => {
        setPlugins(null);
        setError(cause instanceof Error ? cause.message : t('Could not load the plugins.'));
        setLoading(false);
      });
  }, []);

  useEffect(load, [load]);

  /**
   * The catalog, asked for when somebody opens the shelf.
   *
   * Not on arrival: reading it is a call to another service, and most visits
   * to this screen are about what is already installed.
   */
  const browse = useCallback(() => {
    setCatalogLoading(true);
    setCatalogError(null);
    fetchMarketplace()
      .then((found) => {
        setListings(found);
        setCatalogLoading(false);
      })
      .catch((cause: unknown) => {
        setListings(null);
        setCatalogError(cause instanceof Error ? cause.message : t('Could not read the marketplace.'));
        setCatalogLoading(false);
      });
  }, []);

  /*
   * How much room the catalog's panes have, written onto the element itself.
   *
   * Measured from where the panes actually begin and how much the shell keeps
   * under every page, so nothing here has to know what is above them. A row
   * of tags, a second line in the header, a wider window: the number moves
   * and the panes fit, where the constant this replaces had to be found and
   * edited - and twice was not, which is how the footer ended up off the
   * bottom of the screen.
   *
   * On every render and on resize. Reading a rect is cheap and this is a
   * screen somebody is looking at, not a loop.
   */
  useEffect(() => {
    function measure() {
      const box = catalogBox.current;
      if (box === null) return;
      const here = box.getBoundingClientRect();

      /*
       * Everything that comes after the panes: the room the stylesheet leaves
       * under them (`--catalog-under`, the clearance taken back) and the footer.
       *
       * Taken from those two rather than from where the footer happens to be
       * sitting. It floats to the bottom of a window taller than the page, so
       * the distance down to it is not a fact about the layout - measuring
       * that was the first attempt here, and it made the panes stop growing as
       * soon as they fitted. A height and a padding do not move. Reading the
       * shell's padding instead counted the launcher's 112px clearance, which
       * this page gives back, so the panes stopped that far above the footer.
       */
      const under = Number.parseFloat(getComputedStyle(box).getPropertyValue('--catalog-under')) || 24;
      const foot = document.querySelector('footer');
      const tail = under + (foot?.getBoundingClientRect().height ?? 0);

      // A floor, so a short window leaves a pane somebody can still read
      // rather than a sliver - a page taller than its window scrolls, which is
      // the ordinary way out of that.
      const room = Math.max(window.innerHeight - here.top - tail, 320);
      box.style.setProperty('--catalog-room', `${Math.round(room)}px`);
    }

    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });

  useEffect(() => {
    /*
     * Once per visit to the shelf, and the flag is what makes it once.
     *
     * Asking on "we have no listings yet" instead would read as satisfied
     * again the moment a failed attempt cleared its own error — so a
     * marketplace that is down was asked in a tight loop, and the message
     * saying so was wiped by the next attempt before anybody could read it.
     * Asking again is a button.
     */
    // The Local shelf asks too: a plugin the marketplace no longer lists is
    // found by its listing being gone, and is unloaded from there. #616.
    if (tab === 'catalog' && !asked.current) {
      asked.current = true;
      browse();
    }
  }, [tab, source, browse]);

  /**
   * One load, however the plugin arrived, refused the one way.
   *
   * A refusal is not an error to reprint: it is a decision nobody has made
   * yet. What was being loaded is held on the ask, so accepting is the same
   * load carried on.
   */
  async function attempted(
    what: Omit<Asking, 'permissions' | 'capabilities' | 'libraries'>,
    attempt: () => Promise<Loaded>,
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    setAsking(null);
    try {
      const loaded = await attempt();
      const named = loaded.replaced ? `Replaced ${loaded.plugin.key}` : `Loaded ${loaded.plugin.key}`;
      // Saying what it provides is the useful half: those names are what a
      // workflow will pick, and they are prefixed, so they are not what the
      // plugin author typed.
      setNotice(
        loaded.provides.length === 0
          ? `${named}. It declares no functions.`
          : `${named}. Provides ${loaded.provides.join(', ')}.`,
      );
      load();
      // The catalog's own idea of what is installed has just moved.
      if (listings !== null) browse();
    } catch (cause: unknown) {
      if (cause instanceof PluginPermissionsRequired) {
        setAsking({
          ...what,
          permissions: cause.permissions,
          capabilities: cause.capabilities,
          libraries: cause.libraries,
        });
      } else {
        setError(cause instanceof Error ? cause.message : t('Could not load that plugin.'));
      }
    } finally {
      setBusy(false);
      // Cleared so choosing the same file again still counts as a change.
      if (picker.current !== null) picker.current.value = '';
    }
  }

  async function loadSource(name: string, text: string, accept?: string[]) {
    await attempted({ name, source: text }, () => loadPlugin(name, text, accept));
  }

  /** A zip: the plugin and its libraries, sent as the archive they came as. */
  async function loadArchive(archive: File, accept?: string[]) {
    await attempted({ name: archive.name, archive }, () => uploadPlugin(archive, undefined, accept));
  }

  /** A URL the server fetches from, imports and all. */
  async function loadAddress(address: string, accept?: string[]) {
    const name = address.substring(address.lastIndexOf('/') + 1);
    await attempted({ name, address }, () => loadPluginFromUrl(address, accept));
  }

  /**
   * The catalog's own door. Installing and updating are one call because they
   * are one act: what is installed under that key is replaced by what the
   * catalog offers now.
   */
  async function install(listing: MarketplaceListing, accept?: string[]) {
    await attempted({ name: listing.name, catalogKey: listing.key }, async () => {
      const answer = await installFromMarketplace(listing.key, accept);
      if (answer.plugin === null) {
        throw new PluginPermissionsRequired(
          answer.message ?? t('This plugin needs to be accepted.'),
          answer.needsPermissions,
          answer.needsCapabilities,
          answer.needsLibraries,
        );
      }
      return { plugin: answer.plugin, replaced: listing.installed, provides: [], tools: [] };
    });
  }

  async function onPicked(file: File | undefined) {
    if (file === undefined) return;
    // An archive is the plugin and its libraries; a bare file is the plugin.
    if (file.name.endsWith('.zip')) {
      await loadArchive(file);
    } else {
      await loadSource(file.name, await file.text());
    }
  }

  /**
   * Loads a plugin from a URL.
   *
   * Two fetchers, because they can reach different things. TypeScript needs
   * the compiler, which is here — so a .ts URL is fetched by the browser,
   * compiled, and uploaded, under the other site's CORS policy. Everything
   * else the server fetches itself: no CORS in the way, the installation's
   * proxy rules in force, and the plugin's imports fetched from beside it,
   * which is the whole of how a multi-file plugin loads from where it lives.
   */
  async function onUrl() {
    const address = url.trim();
    if (address === '') return;

    if (address.endsWith('.ts') || address.endsWith('.mts')) {
      setBusy(true);
      setError(null);
      setNotice(null);
      setAsking(null);
      try {
        const { name, source: text } = await fetchPluginSource(address);
        setUrl('');
        await loadSource(name, text);
      } catch (cause: unknown) {
        setError(cause instanceof Error ? cause.message : t('Could not fetch that URL.'));
        setBusy(false);
      }
    } else {
      setUrl('');
      await loadAddress(address);
    }
  }

  async function onTemplate() {
    setBusy(true);
    setError(null);
    try {
      const { filename, source: text } = await pluginTemplate();
      const file = new Blob([text], { type: 'text/plain' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = filename;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : t('Could not fetch the template.'));
    } finally {
      setBusy(false);
    }
  }

  /**
   * Accepting is the same load again, with the names that were shown.
   *
   * The names go back as they came, so what is granted is what was read. A
   * file edited in the meantime to ask for more is refused again with the new
   * list rather than landing under this answer.
   */
  async function onAccept(pending: Asking) {
    // Every list goes back in one answer; the server reads each by its own
    // names — and a library's name is its path.
    const names = [
      ...[...pending.permissions, ...pending.capabilities].map((one) => one.name),
      ...pending.libraries,
    ];
    if (pending.archive !== undefined) {
      await loadArchive(pending.archive, names);
    } else if (pending.address !== undefined) {
      await loadAddress(pending.address, names);
    } else if (pending.catalogKey !== undefined) {
      const listing = listings?.find((one) => one.key === pending.catalogKey);
      if (listing !== undefined) await install(listing, names);
    } else {
      await loadSource(pending.name, pending.source ?? '', names);
    }
  }

  async function onUnload(plugin: Plugin) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await unloadPlugin(plugin.id);
      setNotice(`Unloaded ${plugin.name}.`);
      setConfirming(null);
      load();
      if (listings !== null) browse();
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : t('Could not unload that plugin.'));
      /*
       * Said twice on purpose, to two different readers. The banner is for
       * the button on the marketplace pane; the throw is for the dialog,
       * which draws the message inside itself and stays open - a modal sits
       * over the banner, so a refusal that only set it would be a dialog
       * that closed and a page that looked unchanged.
       */
      throw cause;
    } finally {
      setBusy(false);
    }
  }

  /** Switched off keeps everything and offers nothing; on puts it back. */
  async function onEnabled(plugin: Plugin, enabled: boolean) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const changed = await setPluginEnabled(plugin.id, enabled);
      forgetPluginPages();
      setPlugins((current) =>
        current === null ? current : current.map((one) => (one.id === changed.id ? changed : one)),
      );
      setNotice(enabled ? `${plugin.name} is on.` : `${plugin.name} is off. Nothing it offers is available.`);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : t('Could not switch that plugin.'));
    } finally {
      setBusy(false);
    }
  }

  /** What the catalog says about a plugin loaded here, where it says anything. */
  const listingFor = (plugin: Plugin) =>
    plugin.marketplaceKey === null
      ? undefined
      : listings?.find((one) => one.key === plugin.marketplaceKey);

  const installedOf = (listing: MarketplaceListing) =>
    plugins?.find((one) => one.marketplaceKey === listing.key || one.key === listing.key);

  /*
   * What the details pane is showing: the one somebody picked, or the first
   * on the shelf.
   *
   * Opening on the first rather than on an invitation to choose. The pane is
   * the larger half of the screen and a shelf nobody has clicked yet left it
   * empty - which reads as something that failed to load rather than as a
   * prompt, and costs a click to learn otherwise. `reading` stays null until
   * somebody picks, so the fallback follows a refreshed list to its new first
   * entry instead of pinning whatever happened to be first when the page
   * opened.
   */
  /*
   * The shelf, narrowed by what was typed.
   *
   * Filtered here rather than asked of the marketplace: the catalog arrives
   * whole and is a screenful, so a round trip per keystroke would buy a wait
   * and nothing else. Over the name, the key, the summary and the author,
   * because "the Slack one", "slack", "posts messages" and "who wrote the
   * Jira plugin" are all the same question asked four ways.
   */
  const wanted = hunting.trim().toLowerCase();
  const shelf =
    listings === null
      ? null
      : listings
          .filter((one) => filed.length === 0 || one.tags.some((tag) => filed.includes(tag)))
          .filter(
            (one) =>
              wanted === '' ||
              `${one.name} ${one.key} ${one.summary} ${one.author} ${one.tags.join(' ')}`
                .toLowerCase()
                .includes(wanted),
          );

  /*
   * The tags the catalog actually used, in the order it listed them.
   *
   * Read from the listings rather than kept as a list here, so the choices are
   * always ones that match something - a filter offering a tag no plugin
   * carries is a filter that can only empty the screen. Sorted by nothing on
   * purpose: the catalog's order puts the tags of the plugins it thinks matter
   * first, and alphabetising that is a decision made here about somebody
   * else's list.
   */
  const tags = [...new Set((listings ?? []).flatMap((one) => one.tags))];

  /*
   * What the details pane shows: the one picked, or the first on the shelf.
   * The shelf rather than the whole catalog, so narrowing to one plugin opens
   * it - and so the pane never goes on showing something the list no longer
   * has.
   */
  const open = shelf?.find((one) => one.key === reading) ?? shelf?.[0];

  /*
   * A history opens folded on every listing.
   *
   * Tied to which plugin is open rather than to the click that opened it,
   * because the pane also follows the list: typing in the box moves it to a
   * different plugin without anybody pressing a row, and carrying an unfolded
   * history across that would show one plugin's shape under another's name.
   */
  useEffect(() => setShowingAll(false), [open?.key]);

  // And back to About; see `reading`.
  useEffect(() => setHalf('about'), [open?.key]);

  /**
   * The releases that say what changed in them, newest first as answered.
   *
   * What the Changelog tab holds, and what decides whether there is a tab at
   * all: most plugins shipped every release they have without notes, and a tab
   * that always says "nothing here" teaches people not to open it.
   */
  const noted = useMemo(
    () => (open?.versions ?? []).filter((one) => one.notes.trim() !== ''),
    [open?.versions],
  );

  /**
   * A tag, added to the filter or taken out of it.
   *
   * The pane's tag buttons and the list's ticks are the same act, so they are
   * the same function - and both move the shelf, which is why the open listing
   * is let go of: a choice made before the list moved is a choice about a row
   * that may no longer be on it.
   */
  const toggle = useCallback((tag: string) => {
    setFiled((held) => (held.includes(tag) ? held.filter((one) => one !== tag) : [...held, tag]));
    setReading(null);
  }, [setReading]);

  /*
   * Pressing anywhere else closes the list, and so does Escape.
   *
   * It hangs over the shelf, so leaving it open while somebody reaches for a
   * listing underneath means the listing is not there to press. Only bound
   * while it is open: a document listener for a panel nobody opened is a
   * listener on every click this screen ever sees.
   */
  useEffect(() => {
    if (!picking) return;
    const elsewhere = (event: MouseEvent) => {
      if (!tagList.current?.contains(event.target as Node)) setPicking(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPicking(false);
    };
    document.addEventListener('mousedown', elsewhere);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', elsewhere);
      document.removeEventListener('keydown', escape);
    };
  }, [picking]);

  /** One plugin as a row: what it is, and what can be done to it. */
  function pluginRow(plugin: Plugin, where: Source | 'installed' = 'installed') {
    /*
     * Two tables, two sets of columns, because they answer two questions.
     *
     * Installed is read to know what this installation *has*: what each
     * plugin is called, what it is for, whose it is, which version. Local is
     * read while loading files by hand, where the questions are the file's —
     * which API it targets, how large it is, when it came in and from whom.
     * One table carrying both was five columns of which two mattered
     * wherever you happened to be standing.
     */
    const asFile = where === 'local';
    const listing = listingFor(plugin);
    return (
      <div key={plugin.id} className={plugin.enabled ? styles.row : `${styles.row} ${styles.rowOff}`}>
        <span className={styles.colName}>
          {/* The face it came with, or the shape every plugin shares. */}
          <span className={styles.icon}>
            {plugin.icon === null ? (
              <img src={puzzleIcon} alt="" width={16} height={16} />
            ) : (
              <Face icon={plugin.icon} iconDark={plugin.iconDark} size={18} />
            )}
          </span>
          <span className={styles.nameBlock}>
            <span className={styles.name}>
              {plugin.name}
              {!plugin.enabled && <span className={styles.offMark}>{t('off')}</span>}
              {/*
                Beside the name only where nothing else carries them: the
                Installed table gives the version and the author columns of
                their own, and saying a thing twice on one row is a row that
                has to be read twice.
              */}
              {asFile && (plugin.marketplaceVersion ?? plugin.version) !== null && (
                <span className={styles.fromMarket}>{plugin.marketplaceVersion ?? plugin.version}</span>
              )}
              {asFile && plugin.author !== null && <span className={styles.byline}>{plugin.author}</span>}
            </span>
            {/*
              The line the plugin wrote about itself, above what it declares:
              a list of signatures says what it offers and never what it is
              for, and "for" is what somebody scanning this list wants.
            */}
            {plugin.summary !== null && <span className={styles.summary}>{plugin.summary}</span>}
            {/*
             * What it declares is not here.
             *
             * A row of signatures is reference rather than reading: fourteen
             * of them on one line, clipped where the column ends, told nobody
             * what the plugin is - and the summary above already does. Where
             * the signatures are actually wanted is the Functions list, which
             * shows them whole and can be sieved to one plugin.
             */}
            {/*
              What it asks to be told. Listed here because it is the whole of
              what a plugin can reach, which is the thing an operator wants to
              read before loading one. What each workspace sets it to is the
              workspace's own screen; this is only the question.
            */}
            {plugin.declaredParameters.length > 0 && (
              <span className={styles.declares}>
                needs{' '}
                {plugin.declaredParameters
                  .map((one) => `${one.name}${one.required ? '' : '?'}: ${one.type.toLowerCase()}`)
                  .join('  ·  ')}
              </span>
            )}
            {/* The files it brought, which somebody allowed when it was loaded. */}
            {plugin.libraries.length > 0 && (
              <span className={styles.declares}>
                ships {plugin.libraries.length === 1 ? '1 file' : `${plugin.libraries.length} files`}
                {'  ·  '}
                {plugin.libraries.join('  ·  ')}
              </span>
            )}
            {/*
              The instruction sets it brings, under the name an agent is
              granted them by. Said as the grant rather than as a count,
              because the question somebody reading this row has is what to
              type on an agent's settings page — and the answer is the key.
            */}
            {plugin.skills.length > 0 && (
              <span className={styles.declares}>
                teaches {plugin.skills.map((one) => one.name).join('  ·  ')}
                {'  ·  grant "'}
                {plugin.key}
                {'"'}
              </span>
            )}
            {/*
              The blocks a workflow's Action node can be pointed at, each as
              the picker names it and, in brackets, as the action stores it -
              the second is what a row on the Actions list is matched by when
              the plugin stops offering one. Issue #438.
            */}
            {plugin.actions.length > 0 && (
              <span className={styles.declares} data-plugin-actions={plugin.key}>
                runs {plugin.actions.map((one) => `${one.label} (${one.name})`).join('  ·  ')}
              </span>
            )}
            {/*
              What the sandbox was relaxed to allow it, and on whose word.
              Only where there is any: a plugin that asked for nothing would
              otherwise grow a line saying so under every row, the way the
              parameters above are drawn only when there are some.
            */}
            {plugin.permissions.length > 0 && (
              <span className={styles.allows}>
                allows {plugin.permissions.map((one) => one.name).join('  ·  ')}
                {plugin.permissionsAcceptedAt !== null &&
                  `  ·  accepted ${timeAgo(plugin.permissionsAcceptedAt)}`}
                {plugin.permissionsAcceptedBy !== null &&
                  plugin.permissionsAcceptedBy !== '' &&
                  ` by ${plugin.permissionsAcceptedBy}`}
              </span>
            )}
          </span>
        </span>
        {asFile ? (
          <>
            {/* The plugin API it asked for, which the server agreed to. */}
            <span className={styles.colApi}>
              <span className={styles.api}>v{plugin.apiVersion}</span>
            </span>
            <span className={`${styles.colSize} ${styles.muted}`}>{pluginSize(plugin.sizeBytes)}</span>
            <span className={`${styles.colWhen} ${styles.muted}`}>
              {timeAgo(plugin.uploadedAt)}
              {plugin.uploadedBy !== '' && ` by ${plugin.uploadedBy}`}
            </span>
          </>
        ) : (
          <>
            {/*
              What it calls itself and whose it is — the catalog's version
              where there is one, because that is what an update is measured
              against. An em dash where a plugin says nothing, rather than a
              blank that reads as a column that failed to load.
            */}
            <span className={`${styles.colVersion} ${styles.muted}`}>
              {plugin.marketplaceVersion ?? plugin.version ?? '—'}
            </span>
            <span className={`${styles.colAuthor} ${styles.muted}`}>{plugin.author ?? '—'}</span>
            <span className={`${styles.colSource} ${styles.muted}`}>
              {/* Where it came from: the catalogue, or somebody's file. */}
              {plugin.marketplaceKey !== null ? t('Marketplace') : t('Local')}
            </span>
          </>
        )}
        <span className={styles.colActions}>
          {/*
            An update, where the catalog has moved on and this installation
            has not. Only for a plugin that came from the catalog: there is
            nothing to compare a hand-loaded file against.
          */}
          {listing?.updatable === true && (
            <button
              type="button"
              className={styles.update}
              disabled={busy}
              onClick={() => void install(listing)}
              title={`Update ${plugin.name} to ${listing.version}`}
            >{t('Update')}</button>
          )}
          {/*
            On and off, as one control that says which it is — and the same
            control a trigger has, because it is the same act: switched off, a
            plugin keeps its rows, its edits and every workspace's answers,
            and offers nothing. The reversible half of unloading.
          */}
          <button
            type="button"
            className={styles.toggle}
            role="switch"
            aria-checked={plugin.enabled}
            disabled={busy}
            onClick={() => void onEnabled(plugin, !plugin.enabled)}
            aria-label={`${plugin.enabled ? 'Disable' : 'Enable'} ${plugin.name}`}
            title={plugin.enabled ? `Switch ${plugin.name} off` : `Switch ${plugin.name} on`}
          >
            <img
              src={plugin.enabled ? toggleOnIcon : toggleOffIcon}
              data-keeps-colour
              alt=""
              width={36}
              height={20}
            />
          </button>
          {/*
            What was written, not what runs: TypeScript where there is any. A
            plain link, so the browser saves it and the session cookie goes
            with the request.

            On the Local shelf only, beside the other things a file raises.
            Installed answers what is running here and whether it is on;
            taking a copy of the source is a question about the file, and the
            file's questions live where files are loaded.
          */}
          {asFile && (
            <a
              className={styles.rowAction}
              href={pluginSourceUrl(plugin.id)}
              title={`Download ${plugin.name}`}
              aria-label={`Download ${plugin.name}`}
            >
              <img src={downloadIcon} alt="" width={14} height={14} />
            </a>
          )}
          {/*
           * Unloading belongs where loading does, which is the catalog — a
           * plugin from the marketplace is uninstalled there, one of your own
           * is removed from the shelf it was loaded onto. Installed is what
           * runs here and what can be done to it while it stays.
           *
           * The bin asks in a modal rather than turning the row into a second
           * pair of buttons. This takes every workspace's answers with it and
           * cannot be undone by pressing it again, and a row has no space to
           * say so - the confirm was the word "Unload" beside "Cancel", which
           * is the shape of a question nobody reads.
           */}
          {asFile && (
            <button
              type="button"
              className={styles.rowAction}
              disabled={busy}
              onClick={() => setConfirming(plugin.id)}
              aria-label={`Unload ${plugin.name}`}
              title={`Unload ${plugin.name}`}
            >
              <img src={trashIcon} alt="" width={14} height={14} />
            </button>
          )}
        </span>
      </div>
    );
  }

  /** What is installed here: the plugin's own account of itself. */
  const installedHead = (
    <div className={styles.tableHeader}>
      {/* Pressable. Issue #358; the plugins arrive whole, so the order is here. */}
      <ColumnHeader
        label={t('Plugin')}
        order="NAME"
        current={order}
        ascending={ascending}
        onSort={sortBy}
        className={styles.colName}
      />
      <ColumnHeader
        label={t('Version')}
        order="VERSION"
        current={order}
        ascending={ascending}
        onSort={sortBy}
        className={styles.colVersion}
      />
      <ColumnHeader
        label={t('Author')}
        order="AUTHOR"
        current={order}
        ascending={ascending}
        onSort={sortBy}
        className={styles.colAuthor}
      />
      <ColumnHeader
        label={t('Source')}
        order="SOURCE"
        current={order}
        ascending={ascending}
        onSort={sortBy}
        className={styles.colSource}
      />
      <span className={styles.colActions}>{t('Actions')}</span>
    </div>
  );

  /** And what was loaded by hand: the questions a file raises. */
  const localHead = (
    <div className={styles.tableHeader}>
      {/*
        Its own order, because it is its own table: the files somebody loaded by
        hand are the same rows described by what a file has rather than by what a
        catalog says about it.
      */}
      <ColumnHeader
        label={t('Name')}
        order="NAME"
        current={localOrder}
        ascending={localAscending}
        onSort={sortLocal}
        className={styles.colName}
      />
      <ColumnHeader
        label="API"
        order="API"
        current={localOrder}
        ascending={localAscending}
        onSort={sortLocal}
        className={styles.colApi}
      />
      <ColumnHeader
        label={t('Size')}
        order="SIZE"
        current={localOrder}
        ascending={localAscending}
        onSort={sortLocal}
        className={styles.colSize}
      />
      <ColumnHeader
        label={t('Loaded')}
        order="LOADED"
        current={localOrder}
        ascending={localAscending}
        onSort={sortLocal}
        className={styles.colWhen}
      />
      <span className={styles.colActions}>{t('Actions')}</span>
    </div>
  );

  const hand = ordered(
    /*
     * Your own files, and anything installed from the marketplace that it no
     * longer lists. Those used to be unloadable nowhere: the bin for a
     * marketplace plugin is on its listing, and a plugin moved into the server
     * - PlantUML, its 4 MB bundle read on every page - has no listing left.
     */
    plugins?.filter(
      (one) => one.marketplaceKey === null || (listings !== null && !listings.some((listing) => listing.key === one.marketplaceKey)),
    ) ?? [],
    (one) => {
      if (localOrder === 'API') return one.apiVersion;
      if (localOrder === 'SIZE') return one.sizeBytes;
      if (localOrder === 'LOADED') return one.uploadedAt;
      return one.name;
    },
    localAscending,
    (one) => one.name,
  );

  return (
    <AppShell scrollContent
      user={shellUser(session)}
      onSignOut={onSignOut}
      sidebar={<AdminSidebar active="plugins" />}
    >
      <header className={styles.titleBar}>
        <div className={styles.titleBlock}>
          <h1 className={styles.title}>
            <span className={styles.titleWithHint}>
              {t('Plugins')}
              <FieldHint label={t('Plugins')}>
                {t('A plugin\'s functions are available in every workspace, and run out of the plugin\'s own text in its own sandbox. What a plugin needs to be told is set per workspace, on that workspace\'s Plugins page. Loading a file with a name already in the list replaces it.')}
              </FieldHint>
            </span>
          </h1>
          <p className={styles.subtitle}>
            JavaScript plugins loaded into this installation.{' '}
            Write one against{' '}
            <a
              className={styles.subtitleLink}
              href="https://github.com/michjak-szymanski/orknux-extension"
              target="_blank"
              rel="noreferrer noopener"
            >@orknux/plugin</a>
            {t(', which bundles a project into the single file this page takes.')}
          </p>
        </div>
      </header>

      {/*
        Two questions, two tabs. What is running here and what can be done to
        it is one; where a plugin comes from is the other, and mixing them is
        what made this screen a list with a toolbar bolted to the top.
      */}
      <div className={styles.tabs} role="tablist" aria-label={t('Plugins')}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'installed'}
          className={tab === 'installed' ? `${styles.tab} ${styles.tabOn}` : styles.tab}
          onClick={() => show({ tab: 'installed' })}
        >
          {t('Installed')}
          {plugins !== null && <span className={styles.tabCount}>{plugins.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'catalog'}
          className={tab === 'catalog' ? `${styles.tab} ${styles.tabOn}` : styles.tab}
          onClick={() => show({ tab: 'catalog' })}
        >{t('Catalog')}</button>
      </div>

      {/*
        The load, stopped at the question.

        Inline and in the page rather than in a modal, the way unloading is
        confirmed in its row: this screen has no dialog idiom, and the thing
        being decided about is on the screen already. Nothing has been stored
        at this point; the plugin is loaded by the button below or by nothing.
      */}
      {asking !== null && (
        <section className={styles.asking}>
          <p className={styles.askingLine}>
            <span className={styles.askingName}>{asking.name}</span> needs these to run.
            <FieldHint label={t('Permissions')}>
              {t('The sandbox a plugin runs in switches these off for everything, because a plugin is somebody else\'s code running on this installation. Accepting turns them on for this plugin alone, and records who agreed and when. A plugin edited later to need something more is refused again, with the new list, rather than arriving under this answer.')}
            </FieldHint>
          </p>
          {/*
            Named and explained in the server's own words. This build's
            vocabulary is the server's, so a list written here would explain a
            permission it has since renamed - or miss one it has added.
          */}
          {asking.permissions.length > 0 && (
            <ul className={styles.permissions}>
              {asking.permissions.map((one) => (
                <li key={one.name} className={styles.permission}>
                  <span className={styles.permissionName}>{one.name}</span>
                  <span className={styles.permissionSummary}>{one.summary}</span>
                </li>
              ))}
            </ul>
          )}
          {/*
            The files it ships with, folded shut by default: what matters at
            this distance is that there are files and how many, and the paths
            are one click away for whoever wants to read them. Allowing covers
            them either way - the count is part of the sentence, so nothing is
            agreed to unseen-and-unsaid.
          */}
          {asking.libraries.length > 0 && (
            <details className={styles.askingFiles}>
              <summary className={styles.askingLine}>
                {asking.libraries.length === 1
                  ? t('It ships 1 library file of its own.')
                  : `It ships ${asking.libraries.length} library files of its own.`}
              </summary>
              <ul className={styles.permissions}>
                {asking.libraries.map((path) => (
                  <li key={path} className={styles.permission}>
                    <span className={styles.permissionName}>{path}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {/*
            Its own list under its own sentence, never folded into the one
            above: a permission turns a language feature back on inside the
            sandbox, a capability has the server act on the plugin's behalf,
            and those are not decisions of the same size.
          */}
          {asking.capabilities.length > 0 && (
            <>
              <p className={styles.askingLine}>
                {t('It asks the server to do these on its behalf.')}
              </p>
              <ul className={styles.permissions}>
                {asking.capabilities.map((one) => (
                  <li key={one.name} className={styles.permission}>
                    <span className={styles.permissionName}>{one.name}</span>
                    <span className={styles.permissionSummary}>{one.summary}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className={styles.askingActions}>
            {/*
              The decision, worded as one. "OK" beside a list of what a stranger's
              code may reach reads as a way of making the list go away.
            */}
            <button
              type="button"
              className={styles.accept}
              disabled={busy}
              onClick={() => void onAccept(asking)}
            >{t('Allow and Load')}</button>
            <button
              type="button"
              className={styles.cancel}
              disabled={busy}
              onClick={() => {
                setNotice(`${asking.name} was not loaded.`);
                setAsking(null);
              }}
            >{t('Cancel')}</button>
          </div>
        </section>
      )}

      {tab === 'installed' && (
        <section className={styles.card}>
          {installedHead}

          {loading && (
            <p className={styles.notice}>
              <Loader />
            </p>
          )}
          {error !== null && <p className={`${styles.notice} ${styles.noticeError}`}>{error}</p>}
          {notice !== null && error === null && <p className={styles.notice}>{notice}</p>}
          {!loading && error === null && plugins?.length === 0 && (
            <p className={styles.notice}>
              {t('No plugins loaded yet. The Catalog tab is where they come from.')}
            </p>
          )}

          {arranged?.map((one) => pluginRow(one, 'installed'))}
        </section>
      )}

      {tab === 'catalog' && (
        <div className={styles.catalog} ref={catalogBox}>
          {/*
            Two shelves, named for where a plugin comes from rather than for
            what the screen does: the marketplace offers them, and Local is
            the file on your own machine.
          */}
          <nav className={styles.rail} aria-label={t('Catalog')}>
            {/*
              Marketplace first, and it opens here: it is where most plugins
              come from, so it is what somebody opening the catalog is looking
              for. Local is the file of your own, one click away, and still
              works when the marketplace does not.
            */}
            <button
              type="button"
              className={source === 'marketplace' ? `${styles.railItem} ${styles.railItemOn}` : styles.railItem}
              onClick={() => show({ source: 'marketplace' })}
            >{t('Marketplace')}</button>
            <button
              type="button"
              className={source === 'local' ? `${styles.railItem} ${styles.railItemOn}` : styles.railItem}
              onClick={() => show({ source: 'local' })}
            >{t('Local')}</button>
          </nav>

          {/*
            A marketplace that cannot be read takes the whole shelf, not a
            corner of it: a sliver of red beside an empty list and a pane
            inviting somebody to choose from nothing is three states of
            confusion where there is one fact. Said plainly, with what is not
            affected beside it — everything installed goes on running,
            because a plugin is stored here, source, libraries and the face it
            wears, and nothing asks the marketplace again until somebody asks.
          */}
          {source === 'marketplace' && catalogError !== null && (
            <div className={styles.catalogBody}>
              <div className={styles.catalogDown}>
                <span className={styles.catalogDownFace} aria-hidden="true">🛒</span>
                <p className={styles.catalogDownLine}>{t('The marketplace cannot be reached right now.')}</p>
                <p className={styles.catalogDownNote}>
                  {t('Only this list is affected. Every plugin already installed keeps running, and Local still loads a file of your own.')}
                </p>
                <p className={styles.catalogDownWhy}>{catalogError}</p>
                <button
                  type="button"
                  className={styles.accept}
                  disabled={catalogLoading}
                  onClick={() => browse()}
                >{catalogLoading ? t('Trying…') : t('Try again')}</button>
              </div>
            </div>
          )}

          {/*
            And the same rule while the answer is still on its way. A shelf
            drawn before anything has arrived is two empty columns that turn
            out, a moment later, to have been the wrong thing to draw — the
            marketplace was down all along. Nothing is laid out until there is
            something to lay out.
          */}
          {source === 'marketplace' && catalogError === null && listings === null && (
            <div className={styles.catalogBody}>
              <div className={styles.catalogWaiting}>
                <Loader />
              </div>
            </div>
          )}

          {source === 'marketplace' && catalogError === null && listings !== null && (
            <div className={styles.catalogBody}>
              <div className={styles.listingList}>
                <div className={styles.listingHead}>
                  <span>{t('From the marketplace')}</span>
                  {/*
                    An icon, like the other things that act rather than
                    navigate. The word sat in a header that is otherwise a
                    title, and read as the shelf's name having two halves.
                  */}
                  <button
                    type="button"
                    className={styles.refresh}
                    disabled={catalogLoading || busy}
                    onClick={() => browse()}
                    aria-label={t('Refresh the marketplace')}
                    title={t('Refresh the marketplace')}
                  >
                    <img src={refreshIcon} alt="" width={14} height={14} />
                  </button>
                </div>

                {/*
                  Under the head rather than in it: the head is a title and a
                  button, and a third thing in that row squeezed both.
                */}
                <div className={styles.hunt}>
                  <input
                    className={styles.huntInput}
                    type="search"
                    value={hunting}
                    placeholder={t('Search the marketplace...')}
                    aria-label={t('Search the marketplace')}
                    onChange={(event) => {
                      setHunting(event.target.value);
                      /*
                       * The pane follows the list. A choice made before the
                       * box was typed into is a choice about a row that may
                       * no longer be there, and leaving it set would show a
                       * plugin the list has just stopped offering.
                       */
                      setReading(null);
                    }}
                  />
                  {/*
                    Only where the catalog tags things at all. A list with one
                    choice in it is a control that cannot do anything, and an
                    older marketplace answers no tags.

                    Ticks rather than a native select: several at once is the
                    point, and a multiple `<select>` asks somebody to hold
                    control while they click, which is a thing nobody does on
                    purpose.
                  */}
                  {tags.length > 0 && (
                    <div className={styles.tagPicker} ref={tagList}>
                      <button
                        type="button"
                        className={filed.length > 0 ? `${styles.huntPick} ${styles.huntPickOn}` : styles.huntPick}
                        aria-label={t('Filter by tag')}
                        aria-expanded={picking}
                        aria-haspopup="true"
                        onClick={() => setPicking((was) => !was)}
                      >
                        {/*
                          What is chosen, said as shortly as it can be: the tag
                          itself while there is one, a count once there are
                          more - three tags spelled out is a button as wide as
                          the shelf it narrows.
                        */}
                        {filed.length === 0
                          ? t('All tags')
                          : filed.length === 1
                            ? readable(filed[0])
                            : `${filed.length} tags`}
                        <img src={chevronDownIcon} alt="" width={12} height={12} />
                      </button>

                      {picking && (
                        <div className={styles.tagPanel} role="group" aria-label={t('Tags')}>
                          {/*
                            Taking them all off, at the top where it is found
                            rather than under however many tags the catalog
                            happens to use - with eight of them the way back to
                            the whole shelf was below the fold.

                            Always drawn and switched off while there is
                            nothing to clear: a control that appears once
                            something is ticked moves every row under it at the
                            moment somebody is aiming at one.
                          */}
                          <button
                            type="button"
                            className={styles.tagClear}
                            disabled={filed.length === 0}
                            onClick={() => { setFiled([]); setReading(null); }}
                          >{t('Clear all')}</button>
                          {tags.map((one) => (
                            <label key={one} className={styles.tagChoice}>
                              <input
                                type="checkbox"
                                checked={filed.includes(one)}
                                onChange={() => toggle(one)}
                              />
                              {readable(one)}
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/*
                  The rows scroll, the search above them does not.
                  
                  A shelf of forty plugins used to make the pane itself forty
                  rows tall, which made `main` taller than the window and put
                  the footer off the bottom of the screen - and the page could
                  not be scrolled down to it, because what had overflowed was
                  a flex item rather than the document. The list is the part
                  with an unknown amount in it, so the list is the part that
                  scrolls.
                */}
                <div className={styles.listingScroll}>
                {catalogLoading && (
                  <p className={styles.notice}>
                    <Loader />
                  </p>
                )}
                {!catalogLoading && listings?.length === 0 && (
                  <p className={styles.notice}>{t('The marketplace offers nothing yet.')}</p>
                )}
                {!catalogLoading && listings !== null && listings.length > 0 && shelf?.length === 0 && (
                  <p className={styles.notice}>{t('Nothing here matches that.')}</p>
                )}

                {shelf?.map((listing) => {
                  const here = installedOf(listing);
                  return (
                    <button
                      key={listing.key}
                      type="button"
                      className={
                        open?.key === listing.key
                          ? `${styles.listing} ${styles.listingOn}`
                          : styles.listing
                      }
                      aria-pressed={open?.key === listing.key}
                      onClick={() => setReading(listing.key)}
                    >
                      <span className={styles.listingIcon}>
                        <Face icon={listing.icon} iconDark={listing.iconDark} size={22} />
                      </span>
                      <span className={styles.listingBody}>
                        <span className={styles.listingName}>
                          {listing.name}
                          {/*
                            What is here, where anything is - and what is on
                            offer otherwise.

                            The row used to print the catalog's number under
                            every state, so an installed plugin wore the
                            version it could move to rather than the one it is
                            on: "0.13.1" beside "update", both of them the
                            marketplace's, and nothing on the row saying what
                            was actually installed.
                          */}
                          <span className={styles.listingVersion}>
                            {listing.installed ? (listing.installedVersion ?? listing.version) : listing.version}
                          </span>
                          {listing.installed && !listing.updatable && (
                            <span className={styles.installedMark}>{t('installed')}</span>
                          )}
                          {listing.updatable && (
                            <span className={styles.updateMark}>{t('update')}</span>
                          )}
                          {here?.enabled === false && <span className={styles.offMark}>{t('off')}</span>}
                        </span>
                        <span className={styles.listingSummary}>{listing.summary}</span>
                        <span className={styles.listingMeta}>
                          {listing.author}
                          {/*
                            The first few, and a count of what is left rather
                            than a quiet truncation: a plugin may carry eight
                            and a row that wore all of them would be tags with
                            a name attached. The rest are on the details pane,
                            and every one of them is in the filter.
                          */}
                          {listing.tags.slice(0, ROW_TAGS).map((tag) => (
                            <span key={tag} className={styles.tagMark}>{readable(tag)}</span>
                          ))}
                          {listing.tags.length > ROW_TAGS && (
                            <span className={styles.tagMore}>{`+${listing.tags.length - ROW_TAGS}`}</span>
                          )}
                        </span>
                      </span>
                    </button>
                  );
                })}
                </div>
              </div>

              {/*
                The details, to the right of the list rather than over it: the
                question somebody is answering is "which of these", and a pane
                that covers the list takes the comparison away.
              */}
              <div className={styles.details}>
                {open === undefined ? (
                  /*
                    Only when the shelf itself is empty, now that the pane
                    opens on the first listing. It used to say "choose a
                    plugin" beside a list somebody had not clicked, which was
                    a prompt where the screen could simply have shown one.
                  */
                  <p className={styles.notice}>{t('The marketplace offers nothing yet.')}</p>
                ) : (
                  <>
                    <div className={styles.detailsHead}>
                      <div className={styles.detailsTitle}>
                        <span className={styles.listingIcon}>
                          <Face icon={open.icon} iconDark={open.iconDark} size={26} />
                        </span>
                        <span>
                          <span className={styles.detailsName}>{open.name}</span>
                          <span className={styles.detailsMeta}>
                            {open.author}
                            {'  ·  '}
                            {open.version}
                            {open.installed && open.installedVersion !== null &&
                              open.installedVersion !== open.version &&
                              `  ·  installed ${open.installedVersion}`}
                            {/*
                              On the same line as who wrote it and which
                              version, because they answer one question
                              together: what is this, and is it the thing I
                              want. A row of their own under the buttons put
                              them after the decision they inform.

                              Still buttons: pressing one narrows the shelf by
                              it, which is what a tag raises - what else is
                              this - and the same act as ticking it in the
                              filter above.
                            */}
                            {open.tags.length > 0 && (
                              <span className={styles.detailsTags}>
                                {open.tags.map((tag) => (
                                  <button
                                    key={tag}
                                    type="button"
                                    className={
                                      filed.includes(tag)
                                        ? `${styles.tagButton} ${styles.tagButtonOn}`
                                        : styles.tagButton
                                    }
                                    aria-pressed={filed.includes(tag)}
                                    onClick={() => toggle(tag)}
                                  >{readable(tag)}</button>
                                ))}
                              </span>
                            )}
                          </span>
                        </span>
                      </div>
                      <div className={styles.detailsActions}>
                        {/*
                          Install, update and uninstall in one place at the
                          top, because the decision is made from the name and
                          the first line — not after reading to the bottom.
                        */}
                        {!open.installed && (
                          <button
                            type="button"
                            className={styles.primaryAction}
                            disabled={busy}
                            onClick={() => void install(open)}
                          >{t('Install')}</button>
                        )}
                        {open.updatable && (
                          <button
                            type="button"
                            className={styles.primaryAction}
                            disabled={busy}
                            onClick={() => void install(open)}
                          >{`Update to ${open.version}`}</button>
                        )}
                        {open.installed && (() => {
                          const here = installedOf(open);
                          if (here === undefined) return null;
                          return (
                            <button
                              type="button"
                              className={styles.dangerAction}
                              disabled={busy}
                              /*
                                The refusal is drawn under this button rather
                                than only in the banner at the top. Issue #511:
                                a plugin whose functions a workflow still calls
                                is refused - rightly, since removing one out
                                from under a running workflow fails at the
                                moment it runs - and the server says which
                                functions and who calls them. But this pane
                                scrolls on its own and the banner is most of a
                                screen above it, so pressing this produced a
                                sentence nobody could see and a button that
                                looked like it did nothing.
                              */
                              onClick={() => void onUnload(here).catch(() => {})}
                            >{t('Uninstall')}</button>
                          );
                        })()}
                      </div>
                      {/*
                        Said here as well as in the banner, because this is
                        where the press was. Only a refusal about *this*
                        listing: an error left over from installing something
                        else would read as a reason this one cannot be removed.
                      */}
                      {error !== null && open.installed && (
                        <p className={styles.paneError} role="alert">{error}</p>
                      )}
                    </div>
                    {/*
                      Two questions about a listing, two tabs.

                      What a plugin *is* and what it has *changed* are read at
                      different moments - one before installing, the other
                      before updating - and the second is release notes, which
                      are paragraphs. Under the description they pushed it off
                      the screen; beside it they are a tab somebody opens when
                      that is the question.

                      Drawn only where there is something to read. Most plugins
                      ship no notes, and a tab that always says "nothing here"
                      teaches people not to open it.
                    */}
                    {noted.length > 0 && (
                      <div className={styles.detailsTabs} role="tablist" aria-label={t('About this plugin')}>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={half === 'about'}
                          className={
                            half === 'about'
                              ? `${styles.detailsTab} ${styles.detailsTabOn}`
                              : styles.detailsTab
                          }
                          onClick={() => setHalf('about')}
                        >{t('About')}</button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={half === 'changelog'}
                          className={
                            half === 'changelog'
                              ? `${styles.detailsTab} ${styles.detailsTabOn}`
                              : styles.detailsTab
                          }
                          onClick={() => setHalf('changelog')}
                        >
                          {t('Changelog')}
                          <span className={styles.detailsTabCount}>{noted.length}</span>
                        </button>
                      </div>
                    )}

                    <div className={styles.detailsBody}>
                      {half === 'changelog' && noted.length > 0 ? (
                        <div className={styles.changelog}>
                          {/*
                            What changed, version by version, in the order the
                            marketplace answered - which is not ours to sort:
                            `2.0.0`, `2026.1` and `v3-beta` are all somebody's
                            idea of a version and nothing here parses them.

                            Only the releases that say something. One published
                            before the notes existed has nothing to show, and a
                            row saying so is a row about our history rather
                            than the plugin's.
                          */}
                          {noted.map((release) => (
                            <div key={release.version} className={styles.changeEntry}>
                              <p className={styles.historyRow}>
                                <span className={styles.historyVersion}>{release.version}</span>
                                <span className={styles.historyAt}>
                                  {new Date(release.published).toLocaleDateString(undefined, zoned())}
                                </span>
                                {!release.available && (
                                  <span
                                    className={styles.goneMark}
                                    title={t('The marketplace no longer holds this version’s files.')}
                                  >
                                    {t('not held')}
                                  </span>
                                )}
                              </p>
                              {/* Somebody's prose from a public repository,
                                  through the renderer that sanitises it. */}
                              <div className={styles.releaseNotes}>
                                <Markdown>{release.notes}</Markdown>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <>
                          {/*
                            Somebody else's prose from a public repository, so it
                            is rendered by the same component the documentation
                            and the chat use - which is where the sanitising is.
                          */}
                          <Markdown>{open.description}</Markdown>

                          {/*
                            What it has shipped, under the prose rather than over
                            it: somebody opens a listing to learn what the plugin
                            is, and the release history is the second question.

                            Folded to a handful, because the interesting part of
                            a history is its shape - how recent, how often - and
                            twenty rows of it push the description off the
                            screen. What each release *says* is the other tab.
                          */}
                          {open.versions.length > 0 && (
                            <div className={styles.history}>
                              <p className={styles.historyHead}>{t('Releases')}</p>
                              {(showingAll ? open.versions : open.versions.slice(0, SHOW_RELEASES)).map((release) => (
                                <p key={release.version} className={styles.historyRow}>
                                  <span className={styles.historyVersion}>{release.version}</span>
                                  <span className={styles.historyAt}>
                                    {new Date(release.published).toLocaleDateString(undefined, zoned())}
                                  </span>
                                  {/*
                                    Said on the row it is true of. The bytes of
                                    an old release are gone and the record of it
                                    is not, so the honest thing is a version
                                    that is listed and marked rather than one
                                    quietly left out.
                                  */}
                                  {!release.available && (
                                    <span
                                      className={styles.goneMark}
                                      title={t('The marketplace no longer holds this version’s files.')}
                                    >
                                      {t('not held')}
                                    </span>
                                  )}
                                </p>
                              ))}
                              {open.versions.length > SHOW_RELEASES && (
                                <button
                                  type="button"
                                  className={styles.historyMore}
                                  onClick={() => setShowingAll((held) => !held)}
                                >
                                  {showingAll
                                    ? t('Show fewer')
                                    : `Show all ${open.versions.length} releases`}
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {source === 'local' && (
            <div className={styles.catalogBody}>
              <div className={styles.localPane}>
                <div className={styles.listingHead}>
                  <span>{t('From a file of your own')}</span>
                </div>
                <p className={styles.localNote}>
                  {t('A single .js or .ts file, or a .zip holding the plugin and the libraries it ships with. A URL loads the same way: the server fetches the plugin and whatever it imports from beside it.')}
                </p>

                {/*
                 * The real input is hidden and driven by the button: a file input
                 * styles differently in every browser, and this one has to sit
                 * beside the other admin screens' buttons and look like them.
                 */}
                <input
                  ref={picker}
                  className={styles.picker}
                  type="file"
                  accept=".js,.mjs,.ts,.mts,.py,.zip,text/javascript,text/x-python,text/plain,application/zip"
                  onChange={(event) => void onPicked(event.target.files?.[0])}
                />
                <div className={styles.actions}>
                  {/* A plugin that already answers both questions, so it loads unchanged. */}
                  <button type="button" className={styles.template} disabled={busy} onClick={() => void onTemplate()}>
                    <img src={fileCodeIcon} alt="" width={14} height={14} />
                    {t('Get Template')}
                  </button>
                  <span className={styles.divider} aria-hidden="true" />
                  <button
                    type="button"
                    className={styles.load}
                    disabled={busy}
                    onClick={() => picker.current?.click()}
                  >
                    <img src={plusIcon} alt="" width={14} height={14} />
                    {t('Load Plugin')}
                  </button>
                </div>

                <div className={styles.fromUrl}>
                  <input
                    className={styles.urlInput}
                    type="url"
                    value={url}
                    placeholder="https://raw.githubusercontent.com/…/plugin.js"
                    aria-label={t('Plugin URL')}
                    onChange={(event) => setUrl(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void onUrl();
                    }}
                  />
                  <button
                    type="button"
                    className={styles.template}
                    disabled={busy || url.trim() === ''}
                    onClick={() => void onUrl()}
                  >{t('Load from URL')}</button>
                </div>

                {error !== null && <p className={`${styles.notice} ${styles.noticeError}`}>{error}</p>}
                {notice !== null && error === null && <p className={styles.notice}>{notice}</p>}

                {/*
                  What was brought by hand, kept apart from what the catalog
                  offers: these are the ones nothing will ever offer to update,
                  so the list that shows them is the list that says so.
                */}
                <div className={styles.card}>
                  {localHead}
                  {loading && (
                    <p className={styles.notice}>
                      <Loader />
                    </p>
                  )}
                  {!loading && hand.length === 0 && (
                    <p className={styles.notice}>{t('Nothing has been loaded from a file or a URL.')}</p>
                  )}
                  {hand.map((one) => pluginRow(one, 'local'))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/*
        What unloading costs, said before it happens.

        `confirming` holds the id and the dialog looks the row up, so a list
        that refreshes underneath cannot leave the question pointing at a
        plugin that is no longer there — it simply closes.
      */}
      <ConfirmDialog
        subject={plugins?.find((one) => one.id === confirming)?.name ?? null}
        kind="unloadPlugin"
        onClose={() => setConfirming(null)}
        onConfirm={async () => {
          const held = plugins?.find((one) => one.id === confirming);
          if (held !== undefined) await onUnload(held);
        }}
      />
    </AppShell>
  );
}
