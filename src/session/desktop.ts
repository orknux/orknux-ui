import { nextTabShortcut, nextWindowShortcut, onTabShortcuts, previousTabShortcut, previousWindowShortcut } from './shortcut';

/**
 * What the desktop app's preload puts on a page of the interface, and nothing
 * anywhere else does: a browser tab has no `orknuxDesktop`, and every call here
 * is then nothing.
 *
 * The tab strip is the app's and not the page's, so the keys that move along it
 * are heard by the app before any page sees them. Which keys those are is still
 * a shortcut like the others - chosen on Preferences, kept in this browser - so
 * the page tells the app, at its start and whenever they change.
 */
interface DesktopBridge {
  tabShortcuts(next: string, previous: string): void;
  /** Absent on an app older than this page: the server updates itself, and the app it runs in need not have. */
  windowShortcuts?(next: string, previous: string): void;
  recordingKeys(on: boolean): void;
  /** Absent on an app older than this page, as `windowShortcuts` is. */
  connectedServer?(): string | null;
  /** The desktop app's own version. Absent on an app older than 1.7.1. */
  appVersion?(): string;
  disconnect?(): void;
  /** Absent on an app older than this page, as the others are. */
  packageUpdate?: PackageUpdateBridge;
  /** Absent on an app older than this page: an app that cannot say it is simply not asked. */
  notify?(notice: DesktopNotice): void;
  /** Absent on an app older than this page: such an app never opens a chat with files. */
  openedFiles?(id: string): Promise<OpenedFiles | null>;
}

/** What the app hands over for an "Open in Orknux" batch: the files read, and what it left out and why. */
export interface OpenedFiles {
  files: { name: string; type: string; bytes: Uint8Array }[];
  left: { name: string; reason: string }[];
}

/**
 * Something new, said as the system's own notification: `id` is what makes it
 * the same item however many tabs send it, and `url` the page a click opens -
 * a path of this server's.
 */
export interface DesktopNotice {
  id: string;
  title: string;
  body: string;
  url: string | null;
}

/**
 * Where a newer package of the desktop app stands: the app's own answer, read
 * and moved by the Updates page. The app decides everything - which feed, which
 * file, whether this install can update itself - and the page only asks.
 */
export interface PackageUpdateState {
  phase: 'idle' | 'checking' | 'current' | 'none' | 'available' | 'downloading' | 'installing' | 'failed' | 'unavailable';
  /** This app's version. */
  current: string;
  /** The newer package's, once one was found. */
  version: string | null;
  notes: string | null;
  releasedAt: string | null;
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
  error: string | null;
  /** Why this install cannot update itself, when the phase is unavailable. */
  reason: string | null;
  /** Where to get a package by hand, beside that reason. */
  releases?: string;
}

interface PackageUpdateBridge {
  state(): PackageUpdateState | null;
  check(): void;
  install(): void;
  onState(listener: (state: PackageUpdateState) => void): () => void;
}

function bridge(): DesktopBridge | null {
  return (window as unknown as { orknuxDesktop?: DesktopBridge }).orknuxDesktop ?? null;
}

/** Whether this page is in the desktop app, which is the only place with tabs of its own. */
export function inDesktopApp(): boolean {
  return bridge() !== null;
}

/** Hands the app the tab and window shortcuts now and on every change. */
export function shareTabShortcuts(): void {
  const app = bridge();
  if (app === null) return;
  const share = () => {
    app.tabShortcuts(nextTabShortcut(), previousTabShortcut());
    app.windowShortcuts?.(nextWindowShortcut(), previousWindowShortcut());
  };
  share();
  onTabShortcuts(share);
}

/**
 * Says a shortcut is being recorded: the app lets every key through to this
 * page meanwhile, or the tab keys it holds could never be recorded at all.
 */
export function recordingKeys(on: boolean): void {
  bridge()?.recordingKeys(on);
}

/** The server this app is connected to, or null in a browser, in an older app, and where it runs its own. */
/** The desktop app's version, or null in a browser or on an app too old to say. */
export function desktopAppVersion(): string | null {
  try {
    return bridge()?.appVersion?.() ?? null;
  } catch {
    return null;
  }
}

export function connectedServer(): string | null {
  return bridge()?.connectedServer?.() ?? null;
}

/** Asks the app to leave that server: it asks the person, then starts again at the question of where to connect. */
export function disconnectFromServer(): void {
  bridge()?.disconnect?.();
}

/** The desktop app's package updates, or null in a browser and in an app too old to offer them. */
export function packageUpdates(): PackageUpdateBridge | null {
  return bridge()?.packageUpdate ?? null;
}

/** Whether the app this page is in can say a notification at all: false in a browser and in an app older than the bridge. */
export function desktopCanNotify(): boolean {
  return typeof bridge()?.notify === 'function';
}

/** Hands the app one notification; nothing in a browser or an older app. Whether it is news is the caller's to decide. */
export function notifyDesktop(notice: DesktopNotice): void {
  bridge()?.notify?.(notice);
}

/**
 * The files the app was asked to open in Orknux, by the batch the address
 * names - once: asked again, or in a browser, or of an older app, it is null.
 */
export async function takeOpenedFiles(id: string): Promise<{ files: File[]; left: OpenedFiles['left'] } | null> {
  const asked = bridge()?.openedFiles;
  if (typeof asked !== 'function') return null;
  const held = await asked(id).catch(() => null);
  if (held === null) return null;
  return {
    files: held.files.map((file) => new File([new Uint8Array(file.bytes)], file.name, { type: file.type })),
    left: held.left,
  };
}
