import type { ReactNode } from 'react';

import type { FeedSummaryDepth } from '../../api/feeds';
import chevronIcon from '../../assets/chevron-down.svg';
import sparklesIcon from '../../assets/sparkles.svg';
import volumeIcon from '../../assets/volume-2.svg';
import { Markdown } from '../../components/Markdown';
import { Select } from '../../components/Select';
import { t } from '../../i18n';
import styles from './FeedsPage.module.css';

export interface SummarizeControlsProps {
  /** The prefix of the button's and the answerer's test ids: `feed` for an entry's summary, `feed-digest` for the list's. */
  testId: string;
  /** The length picker's test id, which predates the prefix on an entry's summary. */
  depthTestId: string;
  answeredBy: string;
  onAnswerer: (value: string) => void;
  /** The `<option>`s of who can summarize: the workspace's agents with a model, and its chat models. */
  answerers: ReactNode;
  depth: FeedSummaryDepth;
  onDepth: (value: FeedSummaryDepth) => void;
  summarizing: boolean;
  /** Whether one is shown already, so the button offers to ask again. */
  shown: boolean;
  onSummarize: () => void;
  /** What the length picker's tooltip adds about where else the choice applies. */
  depthHint: string;
}

/**
 * Summarize, who writes it, and how long it is: the one row both summaries
 * are asked with - an entry's in the reading pane, the list's in its digest -
 * so the two cannot drift apart into two ways of doing one thing.
 */
export function SummarizeControls({ testId, depthTestId, answeredBy, onAnswerer, answerers, depth, onDepth, summarizing, shown, onSummarize, depthHint }: SummarizeControlsProps) {
  return (
    <>
      <button type="button" className={styles.summarize} onClick={onSummarize} disabled={summarizing} data-testid={`${testId}-summarize`}>
        <img src={sparklesIcon} alt="" width={14} height={14} className={summarizing ? styles.spinning : undefined} />
        {summarizing ? t('Summarizing…') : shown ? t('Summarize again') : t('Summarize')}
      </button>
      <Select value={answeredBy} onChange={onAnswerer} className={styles.answerer} aria-label={t('Who summarizes')} title={t('Who summarizes')} data-testid={`${testId}-answerer`}>
        {answerers}
      </Select>
      <Select
        value={depth}
        onChange={(value) => onDepth(value as FeedSummaryDepth)}
        className={styles.depth}
        aria-label={t('How long the summary is')}
        title={depthHint}
        data-testid={depthTestId}
      >
        <option value="GIST">{t('Gist')}</option>
        <option value="BRIEF">{t('Brief')}</option>
        <option value="DETAILED">{t('Detailed')}</option>
      </Select>
    </>
  );
}

export interface SummaryBoxProps {
  /** The prefix of every test id, as [SummarizeControls] takes it. */
  testId: string;
  /** The header's word: Summary, or Digest for the list's. */
  label: string;
  text: string;
  folded: boolean;
  onFold: (folded: boolean) => void;
  /** Reading it aloud, where the workspace has a speech model: the speaker in its header. */
  listen?: { state: 'idle' | 'preparing' | 'playing'; onToggle: () => void };
}

/**
 * A summary as it is drawn: its header the fold's switch - with a chevron,
 * `aria-expanded`, and Enter or Space as any button takes them - and folded,
 * the header alone with the summary's first words trailing after it.
 */
/** Where a summary is about to be: its header, and lines shimmering while it is written. */
export function SummaryPending({ testId, label }: { testId: string; label: string }) {
  return (
    <section className={styles.summary} data-testid={`${testId}-pending`} aria-busy="true" aria-label={t('Writing the summary…')}>
      <div className={styles.summaryHead}>
        <span className={styles.summaryLabel}>
          <img src={sparklesIcon} alt="" width={12} height={12} className={styles.spinning} />
          <span>{label}</span>
        </span>
      </div>
      <div className={styles.pendingLines} aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </section>
  );
}

export function SummaryBox({ testId, label, text, folded, onFold, listen }: SummaryBoxProps) {
  const body = `${testId}-body`;
  return (
    <section className={folded ? styles.summaryFolded : styles.summary} data-testid={testId} data-folded={folded ? 'true' : 'false'}>
      <div className={styles.summaryHead}>
      <button
        type="button"
        className={styles.summaryLabel}
        aria-expanded={!folded}
        aria-controls={body}
        onClick={() => onFold(!folded)}
        title={folded ? t('Show the summary') : t('Hide the summary')}
        data-testid={`${testId}-toggle`}
      >
        <img src={chevronIcon} alt="" width={14} height={14} className={folded ? styles.summaryChevronFolded : styles.summaryChevron} />
        <img src={sparklesIcon} alt="" width={12} height={12} />
        <span>{label}</span>
        {folded && <span className={styles.summaryFirstLine}>{firstLineOf(text)}</span>}
      </button>
      {listen !== undefined && (
        <button
          type="button"
          className={styles.summaryListen}
          onClick={listen.onToggle}
          aria-pressed={listen.state !== 'idle'}
          aria-label={listen.state === 'idle' ? t('Read it aloud') : t('Stop reading')}
          title={listen.state === 'idle' ? t('Read it aloud') : listen.state === 'preparing' ? t('Getting the voice ready… press to stop') : t('Stop reading')}
          data-testid={`${testId}-listen`}
          data-state={listen.state}
        >
          <img src={volumeIcon} alt="" width={14} height={14} />
        </button>
      )}
      </div>
      {!folded && (
        <div id={body} data-testid={body}>
          <Markdown>{text}</Markdown>
        </div>
      )}
    </section>
  );
}

/** The summary's first line as plain words, for the folded header to trail off with. */
function firstLineOf(markdown: string): string {
  const line = markdown.split('\n').find((one) => one.trim() !== '') ?? '';
  return line.replace(/^\s*([#>*-]+|\d+\.)\s*/, '').replace(/[*_`]/g, '').trim();
}
