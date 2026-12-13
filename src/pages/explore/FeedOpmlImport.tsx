import { useEffect, useState } from 'react';
import type { ChangeEvent } from 'react';

import { readFeedOpml } from '../../api/feeds';
import type { FeedOpmlEntry, FeedOpmlSkipReason } from '../../api/feeds';
import dialog from '../../components/Dialog.module.css';
import { t, tf } from '../../i18n';
import styles from './FeedsPage.module.css';

/** How long pasting waits before the text is read, so a paste arriving in pieces is one request. */
const READ_PAUSE_MS = 400;

export interface FeedOpmlImportProps {
  workspaceId: string;
  /** The file's text and the addresses ticked, as the dialog will import them; null text before a file is read. */
  onChange: (opml: string | null, urls: string[]) => void;
}

function said(problem: FeedOpmlSkipReason): string {
  switch (problem) {
    case 'ALREADY_A_SOURCE':
      return t('Added');
    case 'DUPLICATE':
      return t('Listed twice');
    case 'INVALID_ADDRESS':
      return t('Not a web address');
    case 'BLOCKED':
      return t("Blocked by the installation's feed policy");
  }
}

/**
 * Import OPML: a file another reader exported - picked, or pasted as text - read
 * by the server, which lists the feeds in it before anything is kept.
 *
 * Every feed that would be added starts ticked; one the workspace already reads,
 * one listed twice or one with no usable address is shown with why and cannot
 * be ticked, so the count on the button is the number that will be added.
 */
export function FeedOpmlImport({ workspaceId, onChange }: FeedOpmlImportProps) {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [entries, setEntries] = useState<FeedOpmlEntry[] | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);

  useEffect(() => {
    setEntries(null);
    setReadError(null);
    const opml = text.trim();
    if (opml === '') return;
    let left = false;
    const timer = window.setTimeout(() => {
      setReading(true);
      readFeedOpml(workspaceId, opml)
        .then((found) => {
          if (left) return;
          setEntries(found);
          setTicked(new Set(found.filter((entry) => entry.problem === null).map((entry) => entry.url)));
        })
        .catch((cause) => {
          if (!left) setReadError(cause instanceof Error ? cause.message : t('That did not work.'));
        })
        .finally(() => {
          if (!left) setReading(false);
        });
    }, READ_PAUSE_MS);
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
  }, [text, workspaceId]);

  useEffect(() => {
    onChange(entries === null ? null : text.trim(), entries === null ? [] : entries.filter((entry) => entry.problem === null && ticked.has(entry.url)).map((entry) => entry.url));
  }, [entries, ticked, text, onChange]);

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file === undefined) return;
    setFileName(file.name);
    setText(await file.text());
  }

  function toggle(url: string, on: boolean) {
    setTicked((was) => {
      const next = new Set(was);
      if (on) next.add(url);
      else next.delete(url);
      return next;
    });
  }

  const addable = entries?.filter((entry) => entry.problem === null) ?? [];
  const all = addable.length > 0 && addable.every((entry) => ticked.has(entry.url));

  return (
    <div className={styles.discover} data-testid="feed-opml">
      <div className={dialog.field}>
        <label className={dialog.label} htmlFor="feed-opml-file">
          {t('An OPML file another reader exported')}
        </label>
        <input id="feed-opml-file" className={styles.opmlFile} type="file" accept=".opml,.xml,text/xml,text/x-opml,application/xml" onChange={(event) => void pick(event)} data-testid="feed-opml-file" />
        <textarea
          className={styles.opmlText}
          placeholder={t('…or paste its text here')}
          value={fileName === null ? text : ''}
          onChange={(event) => {
            setFileName(null);
            setText(event.target.value);
          }}
          rows={fileName === null && text !== '' ? 3 : 2}
          aria-label={t('OPML text')}
          data-testid="feed-opml-text"
        />
        {fileName !== null && <p className={dialog.fieldHint}>{tf('Read from {name}.', { name: fileName })}</p>}
        {reading && <p className={dialog.fieldHint}>{t('Reading the file…')}</p>}
        {readError !== null && (
          <p className={dialog.error} role="alert" data-testid="feed-opml-error">
            {readError}
          </p>
        )}
      </div>

      {entries !== null && entries.length === 0 && <p className={dialog.fieldHint}>{t('The file lists no feeds.')}</p>}
      {entries !== null && entries.length > 0 && (
        <>
          <label className={styles.opmlAll}>
            <input
              type="checkbox"
              checked={all}
              disabled={addable.length === 0}
              onChange={(event) => setTicked(event.target.checked ? new Set(addable.map((entry) => entry.url)) : new Set())}
              data-testid="feed-opml-all"
            />
            {entries.length === 1 ? t('1 feed found') : tf('{count} feeds found', { count: entries.length })}
          </label>
          <ul className={styles.discoverList} data-testid="feed-opml-list">
            {entries.map((entry, index) => (
              <li key={`${index} ${entry.url}`} className={styles.opmlRow} data-testid="feed-opml-row" data-url={entry.url}>
                <label className={styles.opmlPick}>
                  <input
                    type="checkbox"
                    checked={entry.problem === null && ticked.has(entry.url)}
                    disabled={entry.problem !== null}
                    onChange={(event) => toggle(entry.url, event.target.checked)}
                    data-testid="feed-opml-tick"
                  />
                  <span className={styles.discoverPickText}>
                    <span className={styles.discoverTitle}>{entry.title}</span>
                    <span className={styles.discoverMeta}>
                      <span className={styles.discoverHost}>{entry.url}</span>
                      {entry.category !== null && <span className={styles.discoverCategory}>{entry.category}</span>}
                    </span>
                  </span>
                </label>
                {entry.problem !== null && (
                  <span className={entry.problem === 'ALREADY_A_SOURCE' ? styles.discoverAdded : styles.opmlProblem} data-testid="feed-opml-problem">
                    {said(entry.problem)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
