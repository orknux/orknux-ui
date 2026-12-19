/**
 * Which time zone times are drawn in.
 *
 * The person's own choice, kept with their account and handed over with the
 * session - like the language, it follows them between machines, and a
 * borrowed browser's clock is not something they chose. Null while they have
 * not chosen, and every time is drawn in the browser's own zone, which is what
 * the formatters do when given no zone at all.
 */
let chosen: string | null = null;

/** Takes the zone the session carries. A name this browser does not know is ignored rather than thrown on. */
export function adoptTimeZone(name: string | null | undefined): void {
  chosen = name != null && known(name) ? name : null;
}

/** The zone they chose, or null where the browser's own is used. */
export function chosenTimeZone(): string | null {
  return chosen;
}

/** The browser's own zone, for the picker to name as the default. */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Every zone this browser can draw in, by IANA name. */
export function timeZones(): string[] {
  const all = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone');
  return all ?? [browserTimeZone(), 'UTC'];
}

/**
 * Formatter options with the chosen zone in them. Every date the interface
 * shows goes through this - `at.toLocaleString(undefined, zoned())`,
 * `new Intl.DateTimeFormat('en-US', zoned({ ... }))` - so one choice moves
 * them all, and a formatter that skips it is drawn in the browser's zone.
 */
export function zoned(options: Intl.DateTimeFormatOptions = {}): Intl.DateTimeFormatOptions {
  return chosen === null ? options : { ...options, timeZone: chosen };
}

function known(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/**
 * A moment as the reader reads it, date and time in their zone - what a
 * timestamp says on hover. An ISO string there ended in Z and was read as
 * local time. Anything that does not parse is shown as it came.
 */
export function moment(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : formatAt(at, DATE_AND_TIME);
}

/**
 * One formatter per set of options and zone, kept. `toLocaleString` with
 * options builds a new `Intl.DateTimeFormat` on every call, about a
 * millisecond each on a slow laptop - and the chat drew a time on every line
 * and every tool call on every keystroke, which is what made typing in a long
 * chat lag. A formatter made once formats in microseconds.
 */
const formatters = new Map<string, Intl.DateTimeFormat>();

/** [at] formatted with [options] in the chosen zone, through a kept formatter. */
export function formatAt(at: Date, options: Intl.DateTimeFormatOptions): string {
  const key = `${chosen ?? ''}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(undefined, zoned(options));
    formatters.set(key, formatter);
  }
  return formatter.format(at);
}

/** What `toLocaleString()` with no options draws: the date and the time to the second. */
const DATE_AND_TIME: Intl.DateTimeFormatOptions = {
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit',
};
