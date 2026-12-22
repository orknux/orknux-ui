import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { fetchSessionTranscriptText, scratchpadExportQuery, sessionExportZipUrl, sessionScratchpadsZipUrl, sessionTranscriptCsvUrl } from '../../api/llmSessions';
import type { LlmSessionEventKind, SessionScratchpad } from '../../api/llmSessions';
import { copyText } from '../../components/clipboard';
import dialog from '../../components/Dialog.module.css';
import { MissingFields, needed } from '../../components/MissingFields';
import { t, tf } from '../../i18n';
import styles from './ScratchpadExportDialog.module.css';

/** Past this many pads the list gets a filter box: a short list is read, a long one searched. */
const FILTER_FROM = 8;

/** Past this, the choice goes as a form rather than in the address, which a server or a proxy may cut. */
const LONGEST_ADDRESS = 6000;

/** Where Copy to clipboard is: idle, fetching, done (perhaps cut), refused by the browser, or failed. */
type CopyState =
  | { at: 'idle' }
  | { at: 'copying' }
  | { at: 'copied'; leftOut: number; shortened: number }
  | { at: 'refused'; text: string; leftOut: number }
  | { at: 'failed'; message: string };

function sizeOf(bytes: number): string {
  if (bytes < 1024) return tf('{count} B', { count: bytes });
  if (bytes < 1024 * 1024) return tf('{count} KB', { count: Math.round(bytes / 102.4) / 10 });
  return tf('{count} MB', { count: Math.round(bytes / 104857.6) / 10 });
}

/**
 * The session page's one Export: the transcript as CSV - narrowed by the
 * search and kinds the page filters with - and, ticked, its scratchpads, each
 * pad listed with a box, folders kept or dropped, only the session's own or
 * its family's too. The transcript alone is the .csv it always was; the pads
 * alone a .zip of them; both one .zip with `transcript.csv` at the top and the
 * pads under `scratchpads/`. The download is a plain link the browser saves as
 * it arrives, or a form where the choice is too long for an address.
 *
 * Copy to clipboard puts the same transcript - same search, same kinds - on
 * the clipboard as text to read rather than CSV, one block per line. The text
 * is the server's (`transcript.txt`, from the CSV's own rows, so the same lines
 * are concealed); where the browser refuses the clipboard it is shown in a box
 * to copy from by hand, and where the server's cap cut it the dialog says so.
 *
 * Each opening is a dialog of its own, by the page's `key`: one that put its choices back as it opened was drawn
 * for a moment with the last export's, and a press in that moment was taken back.
 */
export function SessionExportDialog({
  open,
  sessionId,
  pads,
  search,
  kinds,
  onClose,
}: {
  open: boolean;
  sessionId: string;
  pads: SessionScratchpad[];
  /** The page's filter now: the transcript exported is what it shows. */
  search: string;
  kinds: readonly LlmSessionEventKind[];
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  /*
   * What was unticked rather than what is ticked: every pad goes unless somebody took it out, so one that
   * arrives after the dialog was opened - the list still loading, an agent writing - is in, as its count says.
   */
  const [left, setLeft] = useState<ReadonlySet<string>>(() => new Set());
  const [filter, setFilter] = useState('');
  const [keepFolders, setKeepFolders] = useState(true);
  const [ownOnly, setOwnOnly] = useState(false);
  const [withTranscript, setWithTranscript] = useState(true);
  const [withPads, setWithPads] = useState(false);
  const [copy, setCopy] = useState<CopyState>({ at: 'idle' });
  const fallbackRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const element = dialogRef.current;
    if (element === null) return;
    if (open && !element.open) {
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  // Only its own: the others are left out of the list as well as the archive, so the boxes say what is sent.
  const offered = useMemo(() => pads.filter((pad) => !ownOnly || pad.ownedHere), [pads, ownOnly]);
  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase();
    return words === '' ? offered : offered.filter((pad) => pad.name.toLowerCase().includes(words));
  }, [offered, filter]);
  const chosen = offered.filter((pad) => !left.has(pad.name));
  const bytes = chosen.reduce((sum, pad) => sum + pad.bytes, 0);
  const hasPads = pads.length > 0;
  const padsAsked = hasPads && withPads;
  const missing = needed([
    [!withTranscript && !padsAsked, t('the transcript or scratchpads')],
    [padsAsked && chosen.length === 0, t('a scratchpad')],
  ]);
  const filtered = search.trim() !== '' || kinds.length > 0;

  // Every pad of the list is the plain archive: no names in the address, as it always was.
  const choice = {
    names: chosen.length === offered.length && !ownOnly ? undefined : chosen.map((pad) => pad.name),
    flat: !keepFolders,
    own: ownOnly,
    transcript: withTranscript,
    pads: padsAsked,
    search,
    kinds,
  };
  // The transcript alone is the CSV it always was; the pads alone their own .zip; both, one export .zip.
  const address = !padsAsked
    ? sessionTranscriptCsvUrl(sessionId, search, kinds)
    : withTranscript
      ? sessionExportZipUrl(sessionId, choice)
      : sessionScratchpadsZipUrl(sessionId, { names: choice.names, flat: choice.flat, own: choice.own });
  const asForm = padsAsked && address.length > LONGEST_ADDRESS;

  // Refused by the browser: the text is in a box, selected, for Ctrl+C.
  useEffect(() => {
    if (copy.at === 'refused') fallbackRef.current?.select();
  }, [copy]);

  async function handleCopy() {
    setCopy({ at: 'copying' });
    try {
      const found = await fetchSessionTranscriptText(sessionId, search, kinds);
      if (found === null) {
        setCopy({ at: 'failed', message: t('This session is not there any more.') });
        return;
      }
      const copied = await copyText(found.text);
      setCopy(copied ? { at: 'copied', leftOut: found.leftOut, shortened: found.shortened } : { at: 'refused', text: found.text, leftOut: found.leftOut });
    } catch (cause) {
      setCopy({ at: 'failed', message: cause instanceof Error ? cause.message : String(cause) });
    }
  }

  function toggle(name: string) {
    setLeft((held) => {
      const next = new Set(held);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // A long choice goes as the form it is; a short one as a link, which the browser saves as it arrives.
    if (!asForm) {
      event.preventDefault();
      const link = document.createElement('a');
      link.href = address;
      link.download = '';
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
    onClose();
  }

  return (
    <dialog ref={dialogRef} className={dialog.dialog} onCancel={onClose} onClose={onClose} data-scratchpad-export-dialog="">
      <form
        ref={formRef}
        className={dialog.body}
        onSubmit={handleSubmit}
        method="post"
        action={`/api/sessions/${sessionId}/export.zip`}
      >
        <header className={dialog.header}>
          <h2 className={dialog.title}>{t('Export session')}</h2>
        </header>

        <label className={dialog.checkboxField}>
          <input type="checkbox" checked={withTranscript} onChange={(event) => setWithTranscript(event.target.checked)} data-session-export-transcript="" />
          {t('Transcript (.csv)')}
        </label>
        <p className={styles.note}>
          {filtered ? t('As the page is filtered now: only the lines its search and kinds show.') : t('Every line, oldest first.')}
        </p>

        {hasPads ? (
          <label className={dialog.checkboxField}>
            <input type="checkbox" checked={withPads} onChange={(event) => setWithPads(event.target.checked)} data-session-export-pads="" />
            {tf('Scratchpads ({count})', { count: pads.length })}
          </label>
        ) : (
          <p className={`${styles.note} ${styles.noteAlone}`} data-session-export-no-pads="">{t('This session has no scratchpads.')}</p>
        )}

        {padsAsked && (
          <>

        {offered.length > FILTER_FROM && (
          <div className={dialog.inputWrapper}>
            <input
              className={dialog.input}
              type="search"
              placeholder={t('Filter by name…')}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              aria-label={t('Filter by name…')}
              data-scratchpad-export-filter=""
            />
          </div>
        )}

        <div className={styles.toolbar}>
          <button type="button" className={styles.linkButton} onClick={() => setLeft(new Set())} data-scratchpad-export-all="">
            {t('Select all')}
          </button>
          <button type="button" className={styles.linkButton} onClick={() => setLeft(new Set(pads.map((pad) => pad.name)))} data-scratchpad-export-none="">
            {t('Select none')}
          </button>
          <span className={styles.summary} data-scratchpad-export-summary="">
            {tf('{count} pads, {size}', { count: chosen.length, size: sizeOf(bytes) })}
          </span>
        </div>

        <ul className={styles.list} role="list">
          {shown.map((pad) => (
            <li key={pad.name} className={styles.row}>
              <label className={styles.rowLabel}>
                <input type="checkbox" checked={!left.has(pad.name)} onChange={() => toggle(pad.name)} data-scratchpad-export-pad={pad.name} />
                <span className={styles.name} title={pad.description ?? undefined}>{pad.name}</span>
                <span className={styles.meta}>
                  {[sizeOf(pad.bytes), pad.contentType ?? null, pad.ownedHere ? null : t('from a related session')].filter(Boolean).join(' · ')}
                </span>
              </label>
            </li>
          ))}
          {shown.length === 0 && <li className={styles.meta}>{t('No scratchpad matches that.')}</li>}
        </ul>

        <label className={dialog.checkboxField}>
          <input type="checkbox" checked={keepFolders} onChange={(event) => setKeepFolders(event.target.checked)} data-scratchpad-export-folders="" />
          {t('Keep folders')}
        </label>
        <label className={dialog.checkboxField}>
          <input type="checkbox" checked={ownOnly} onChange={(event) => setOwnOnly(event.target.checked)} data-scratchpad-export-own="" />
          {t("Only this session's own scratchpads")}
        </label>
        {withTranscript && <p className={styles.meta}>{t('With the transcript, the pads go under scratchpads/ in one .zip.')}</p>}
          </>
        )}

        {/* The choice as form fields, for the POST a long choice is sent as. */}
        {asForm && [...scratchpadExportQuery(choice).entries()].map(([key, value], index) => (
          <input key={`${key}-${index}`} type="hidden" name={key} value={value} />
        ))}

        {copy.at === 'copied' && (
          <p className={`${styles.copyStatus} ${copy.leftOut > 0 ? styles.copyCut : styles.copyDone}`} role="status" data-session-export-copied="">
            {copy.leftOut > 0
              ? tf('Copied, but cut short: {count} more lines were left out. Download the transcript for all of it.', { count: copy.leftOut })
              : copy.shortened > 0
                ? tf('Copied every line. {count} long tool calls or answers were shortened; the download has them whole.', { count: copy.shortened })
                : t('Copied')}
          </p>
        )}
        {copy.at === 'refused' && (
          <div className={styles.copyFallback} data-session-export-copy-fallback="">
            <p className={styles.copyStatus} role="status">
              {copy.leftOut > 0
                ? tf('The browser would not copy. Select the text below and press Ctrl+C - {count} more lines were left out.', { count: copy.leftOut })
                : t('The browser would not copy. Select the text below and press Ctrl+C.')}
            </p>
            <textarea ref={fallbackRef} className={styles.copyArea} readOnly value={copy.text} aria-label={t('Transcript')} />
          </div>
        )}
        {copy.at === 'failed' && (
          <p className={dialog.error} role="alert" data-session-export-copy-error="">
            {tf('Could not copy the transcript: {message}', { message: copy.message })}
          </p>
        )}

        <div className={dialog.actions}>
          <button type="button" className={dialog.ghost} onClick={onClose}>
            {t('Cancel')}
          </button>
          <button
            type="button"
            className={dialog.ghost}
            onClick={() => void handleCopy()}
            disabled={copy.at === 'copying'}
            title={t('The transcript as text, filtered as the page is')}
            data-session-export-copy=""
          >
            {copy.at === 'copying' ? t('Copying…') : t('Copy to clipboard')}
          </button>
          <MissingFields missing={missing}>
            <button type="submit" className={dialog.filled} disabled={missing.length > 0} data-scratchpad-export-download="">
              {t('Download')}
            </button>
          </MissingFields>
        </div>
      </form>
    </dialog>
  );
}
