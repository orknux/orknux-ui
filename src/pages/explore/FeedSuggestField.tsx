import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

import { suggestFeedFediverse } from '../../api/feeds';
import type { FeedFediverseSuggestion, FeedFediverseSuggestionKind, FeedFediverseSuggestionWhat } from '../../api/feeds';
import dialog from '../../components/Dialog.module.css';
import { Marked } from '../../components/DefinitionPicker';
import { t, tf } from '../../i18n';
import own from './FeedSuggestField.module.css';

/** How long typing waits before the server is asked: one request per pause, not one per letter. */
export const SUGGEST_PAUSE_MS = 250;

export interface FeedSuggestFieldProps {
  id: string;
  workspaceId: string;
  /** The server as typed; nothing is asked until it looks like one. */
  instance: string;
  what: FeedFediverseSuggestionWhat;
  /** Which kind of server is asked, where a field is asked differently there: Pixelfed or PeerTube. Left out, Lemmy or Mastodon. */
  kind?: FeedFediverseSuggestionKind | null;
  /** Whether communities and feeds the server marks NSFW are offered too: a Lemmy or PieFed source reading such posts. */
  sensitive?: boolean;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  testid: string;
  /** Told whether the list is showing: a preview of a half-typed name would only say it does not exist. */
  onPicking?: (picking: boolean) => void;
  /** Told whether the field has the focus: while somebody is typing in it, a preview finding nothing is no news yet. */
  onTyping?: (typing: boolean) => void;
}

/**
 * A Lemmy community, a hashtag or an account, typed - with what the server
 * holds offered underneath as somebody types, and its biggest or busiest with
 * nothing typed yet.
 *
 * Modelled on `SlackTargetField`, and for the same reasons it **suggests and
 * never gates**: the field is an ordinary text field, a pick puts the row's text
 * in it and nothing else, and what is typed is checked where it always was - by
 * the preview under the form and by Add. A community a server has never heard
 * of yet, or an account it has not seen, are right answers no list holds.
 *
 * A server that cannot be reached or says no answers no rows, which is drawn as
 * no list at all; a field being typed into is no place for an error a keystroke
 * would replace. Each list is kept with the question it answers, so one that
 * arrives after the next keystroke is never offered.
 */
export function FeedSuggestField({ id, workspaceId, instance, what, kind = null, sensitive = false, value, onChange, placeholder, testid, onPicking, onTyping }: FeedSuggestFieldProps) {
  const [open, setOpen] = useState(false);
  /** Which row the arrows are on; -1 while on none, so Enter still belongs to the form. */
  const [at, setAt] = useState(-1);
  const [offered, setOffered] = useState<{ question: string; rows: FeedFediverseSuggestion[] } | null>(null);
  const [above, setAbove] = useState(false);
  /** Where the list is drawn, fixed to the window: inside a dialog that scrolls, a list hung under the field is cut off. */
  const [place, setPlace] = useState<{ top: number; left: number; width: number } | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const server = instance.trim();
  const typed = value.trim();
  const asking = open && server.length >= 4;
  const question = asking ? [kind ?? '', what, server, typed, sensitive ? 'sensitive' : ''].join(' ') : null;

  useEffect(() => {
    if (question === null) return;
    let current = true;
    const timer = window.setTimeout(() => {
      suggestFeedFediverse(workspaceId, what, server, typed, kind, sensitive)
        .then((rows) => {
          if (current) setOffered({ question, rows });
        })
        .catch(() => {
          if (current) setOffered(null);
        });
    }, SUGGEST_PAUSE_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [question, workspaceId, what, server, typed, kind, sensitive]);

  const rows = offered !== null && offered.question === question ? offered.rows : [];
  const showing = open && rows.length > 0;
  // What the rows are matched against, without the sigil somebody may have typed first.
  const needle = typed.replace(/^[#@!]/, '').split('@')[0];

  useEffect(() => {
    setAt(-1);
  }, [question]);

  useEffect(() => {
    onPicking?.(showing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showing]);

  // Turned over where there is no room under the field and more above it, before it is painted.
  useLayoutEffect(() => {
    if (!showing) {
      setAbove(false);
      return;
    }
    const measure = () => {
      const field = anchor.current?.getBoundingClientRect();
      const height = menu.current?.offsetHeight ?? 0;
      if (field === undefined) return;
      const under = window.innerHeight - field.bottom;
      const turned = under < height + 8 && field.top > under;
      setAbove(turned);
      setPlace({ top: turned ? field.top - height - 4 : field.bottom + 4, left: field.left, width: field.width });
    };
    measure();
    // Followed while the dialog scrolls or the window changes, so the list stays under its field.
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [showing, rows.length]);

  function take(row: FeedFediverseSuggestion) {
    onChange(row.value);
    setOpen(false);
    setAt(-1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' && !showing) {
      event.preventDefault();
      setOpen(true);
      return;
    }
    if (!showing) return;
    if (event.key === 'Escape') {
      // Stopped: in a <dialog>, an Escape that carried on would close the whole form.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setAt((held) => (held + 1 > rows.length - 1 ? 0 : held + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setAt((held) => (held - 1 < 0 ? rows.length - 1 : held - 1));
    } else if (event.key === 'Enter') {
      const row = rows[at];
      if (row === undefined) return;
      event.preventDefault();
      take(row);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div className={own.field} ref={anchor}>
      <div className={dialog.inputWrapper}>
        <input
          id={id}
          className={dialog.input}
          type="text"
          value={value}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-expanded={showing}
          aria-controls={`${id}-listbox`}
          aria-autocomplete="list"
          aria-activedescendant={showing && rows[at] !== undefined ? `${id}-suggestion-${at}` : undefined}
          onFocus={() => {
            setOpen(true);
            onTyping?.(true);
          }}
          onBlur={() => {
            setOpen(false);
            onTyping?.(false);
          }}
          onKeyDown={onKeyDown}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
          }}
          data-testid={testid}
        />
      </div>
      {showing && (
        <div
          className={above ? `${own.menu} ${own.menuAbove}` : own.menu}
          ref={menu}
          style={place === null ? undefined : { position: 'fixed', top: place.top, left: place.left, width: place.width, right: 'auto', bottom: 'auto', margin: 0 }}
          // The field keeps the focus through a click, or the list is gone before the click lands.
          onMouseDown={(event) => event.preventDefault()}
          data-testid={`${testid}-suggestions`}
        >
          <div id={`${id}-listbox`} className={own.rows} role="listbox" aria-label={t('Suggestions')}>
            {rows.map((row, index) => {
              const counted =
                typeof row.videos === 'number'
                  ? tf('Videos: {count}', { count: row.videos.toLocaleString() })
                  : row.uses !== null
                  ? tf('Posts this week: {count}', { count: row.uses.toLocaleString() })
                  : row.followers !== null
                  ? what === 'COMMUNITY'
                    ? tf('Subscribers: {count}', { count: row.followers.toLocaleString() })
                    : tf('Followers: {count}', { count: row.followers.toLocaleString() })
                  : null;
              // Found on another server, and said so: this one could not be asked whether it knows it.
              const found = row.elsewhere ? tf('Found on {server}', { server: row.elsewhere }) : null;
              return (
                <button
                  key={row.value}
                  id={`${id}-suggestion-${index}`}
                  type="button"
                  role="option"
                  aria-selected={index === at}
                  className={index === at ? `${own.option} ${own.optionAt}` : own.option}
                  ref={(node) => {
                    if (index === at) node?.scrollIntoView({ block: 'nearest' });
                  }}
                  onMouseMove={() => setAt(index)}
                  onClick={() => take(row)}
                  data-testid={`${testid}-suggestion`}
                  data-value={row.value}
                >
                  <span className={own.optionText}>
                    <span className={own.optionName}>
                      {what === 'HASHTAG' ? '#' : what === 'ACCOUNT' ? '@' : ''}
                      <Marked text={row.value} needle={needle} />
                    </span>
                    {(row.title !== null || counted !== null || found !== null) && (
                      <span className={own.optionReal}>{[row.title, counted, found].filter((part) => part !== null).join(' · ')}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
