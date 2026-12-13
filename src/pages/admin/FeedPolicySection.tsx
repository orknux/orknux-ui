import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { checkFeedPolicy, feedPolicyImpact, fetchFeedPolicy, saveFeedPolicy } from '../../api/feedPolicy';
import type { FeedPolicy, FeedPolicyCheck, FeedPolicyImpact, FeedPolicyInput, FeedPolicyMatch, FeedPolicyMode } from '../../api/feedPolicy';
import type { FeedSourceKind } from '../../api/feeds';
import trashIcon from '../../assets/trash-2.svg';
import { FieldHint } from '../../components/FieldHint';
import { Select } from '../../components/Select';
import { useInterruptible } from '../../components/useInterruptible';
import { t, tf } from '../../i18n';
import page from './AdminSettingsPage.module.css';
import type { PendingWrite } from './LogLevelsSection';
import styles from './FeedPolicySection.module.css';

export interface FeedPolicySectionProps {
  /** Told whether the policy on screen differs from the server's, so the page's Save can send it. */
  onPending: (writes: PendingWrite[]) => void;
}

/** A rule as the page holds it: the key is the page's own, so a removed row does not hand its input to the next. */
interface DraftRule {
  key: number;
  match: FeedPolicyMatch;
  value: string;
  kind: FeedSourceKind | '';
  note: string;
}

/** The kinds a rule can be narrowed to: those that read a server somebody names. Names, not words: the same in every language. */
const KINDS: { kind: FeedSourceKind; name: string; fediverse: boolean }[] = [
  { kind: 'RSS', name: 'RSS / Atom', fediverse: false },
  { kind: 'MASTODON', name: 'Mastodon', fediverse: true },
  { kind: 'LEMMY', name: 'Lemmy', fediverse: true },
  { kind: 'PIXELFED', name: 'Pixelfed', fediverse: true },
  { kind: 'PEERTUBE', name: 'PeerTube', fediverse: true },
  { kind: 'PIEFED', name: 'PieFed', fediverse: true },
];

function kindName(kind: FeedSourceKind): string {
  return KINDS.find((one) => one.kind === kind)?.name ?? kind;
}

/**
 * Admin -> Settings -> Feed sources: an installation-wide block list or allow
 * list of where the Feeds page may read from.
 *
 * Built as HTTP tools is: the mode and the rules go out with the page's one
 * Save, and the tester and the count of sources it stops ask the server about
 * the rules as they stand on screen, saved or not - by the matcher every door
 * asks, so the page cannot be confident about an answer Add would give
 * differently.
 */
export function FeedPolicySection({ onPending }: FeedPolicySectionProps) {
  const [held, setHeld] = useState<FeedPolicy | null>(null);
  const [mode, setMode] = useState<FeedPolicyMode>('OFF');
  const [rules, setRules] = useState<DraftRule[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [impact, setImpact] = useState<FeedPolicyImpact | null>(null);
  const [impactError, setImpactError] = useState<string | null>(null);
  const [testAddress, setTestAddress] = useState('');
  const [testKind, setTestKind] = useState<FeedSourceKind>('RSS');
  const [testing, setTesting] = useState(false);
  const [answer, setAnswer] = useState<FeedPolicyCheck | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const tests = useInterruptible();
  const next = useRef(0);

  function hold(policy: FeedPolicy) {
    setHeld(policy);
    setMode(policy.mode);
    setImpact(policy.impact);
    setRules(policy.rules.map((rule) => ({ key: next.current++, match: rule.match, value: rule.value, kind: rule.kind ?? '', note: rule.note ?? '' })));
  }

  useEffect(() => {
    let abandoned = false;
    fetchFeedPolicy()
      .then((policy) => {
        if (!abandoned) hold(policy);
      })
      .catch((cause: unknown) => {
        if (!abandoned) setError(cause instanceof Error ? cause.message : t('Could not read the feed source policy.'));
      });
    return () => {
      abandoned = true;
    };
  }, []);

  const draft: FeedPolicyInput = {
    mode,
    rules: rules.map((rule) => ({
      match: rule.match,
      value: rule.value.trim(),
      kind: rule.kind === '' ? null : rule.kind,
      note: rule.note.trim() === '' ? null : rule.note.trim(),
    })),
  };
  const draftText = JSON.stringify(draft);
  const savedText = held === null ? null : JSON.stringify({ mode: held.mode, rules: held.rules });

  useEffect(() => {
    if (held === null || draftText === savedText) {
      onPending([]);
      return;
    }
    const input = JSON.parse(draftText) as FeedPolicyInput;
    onPending([
      async () => {
        setError(null);
        try {
          hold(await saveFeedPolicy(input));
        } catch (cause: unknown) {
          // Said here as well as at the top of the page: the rule it names is down here.
          setError(cause instanceof Error ? cause.message : t('That could not be saved.'));
          throw cause;
        }
      },
    ]);
  }, [held, draftText, savedText, onPending]);

  /* An answer about rules that have since changed is an answer about other rules. */
  useEffect(() => {
    setAnswer(null);
    setTestError(null);
  }, [draftText]);

  /* What the rules on screen would stop, asked a moment after the last keystroke. */
  useEffect(() => {
    if (held === null) return;
    if (draftText === savedText) {
      setImpact(held.impact);
      setImpactError(null);
      return;
    }
    const input = JSON.parse(draftText) as FeedPolicyInput;
    if (input.rules.some((rule) => rule.value === '')) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      feedPolicyImpact(input, controller.signal)
        .then((found) => {
          setImpact(found);
          setImpactError(null);
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted) setImpactError(cause instanceof Error ? cause.message : t('Could not count the sources it stops.'));
        });
    }, 400);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [held, draftText, savedText]);

  function change(key: number, edit: (rule: DraftRule) => DraftRule) {
    setRules((all) => all.map((rule) => (rule.key === key ? edit(rule) : rule)));
  }

  async function test(event: FormEvent) {
    event.preventDefault();
    if (testing) {
      tests.stop();
      return;
    }
    if (testAddress.trim() === '') return;
    const signal = tests.begin();
    setTesting(true);
    setTestError(null);
    setAnswer(null);
    try {
      const found = await checkFeedPolicy(testAddress.trim(), testKind, draft, signal);
      if (tests.current(signal)) setAnswer(found);
    } catch (cause: unknown) {
      if (!tests.stopped(signal)) setTestError(cause instanceof Error ? cause.message : t('Could not check that address.'));
    } finally {
      setTesting(false);
    }
  }

  return (
    <>
      <h2 id="feed-sources" className={page.sectionHeading}>
        <span className={page.headingWithHint}>
          {t('Feed sources')}
          <FieldHint label={t('Feed sources')}>
            {t('Where Explore → Feeds may read from, in every workspace: RSS and Atom addresses and fediverse servers. Workflow and web search sources name no server and are never affected. The proxy rules still apply on top of this.')}
          </FieldHint>
        </span>
      </h2>

      {error !== null && (
        <p className={styles.error} role="alert" data-feed-policy-error="">
          {error}
        </p>
      )}

      {held !== null && (
        <>
          <div className={page.setting}>
            <div className={page.settingText}>
              <span className={page.labelWithHint}>
                <p className={page.settingLabel}>{t('Which sources may be read')}</p>
                <FieldHint label={t('Which sources may be read')}>
                  {t('Adding, editing, previewing and reading a source all ask this. A source already kept that a rule stops is no longer read and says why; the entries it read stay readable.')}
                </FieldHint>
              </span>
            </div>
            <div className={styles.policy} role="radiogroup" aria-label={t('Which sources may be read')}>
              {(
                [
                  ['OFF', t('Any source')],
                  ['BLOCK', t('Block list')],
                  ['ALLOW', t('Allow list')],
                ] as [FeedPolicyMode, string][]
              ).map(([value, label]) => (
                <label key={value} className={styles.choice}>
                  <input type="radio" name="feed-policy-mode" value={value} checked={mode === value} onChange={() => setMode(value)} data-feed-policy-mode={value} />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <div className={styles.rules} data-feed-rules="">
            <p className={page.settingNote}>
              {mode === 'OFF'
                ? t('The rules are kept and do nothing while any source may be read.')
                : mode === 'BLOCK'
                  ? t('Every source may be read except those a rule matches.')
                  : t('Only the sources a rule matches may be read.')}
            </p>
            {rules.length === 0 && mode === 'ALLOW' && <p className={page.settingNote}>{t('No rules yet, so no RSS or fediverse source may be read.')}</p>}
            {rules.map((rule, at) => {
              const position = at + 1;
              const deciding = answer?.matchedRule === position;
              const fediverseOnly = rule.match === 'SERVER';
              return (
                <div
                  key={rule.key}
                  className={deciding ? `${styles.rule} ${answer?.allowed ? styles.ruleAllowing : styles.ruleBlocking}` : styles.rule}
                  data-feed-rule={position}
                  data-feed-rule-decides={deciding ? 'true' : undefined}
                >
                  <span className={styles.position}>{position}</span>
                  <Select
                    id={`feed-rule-match-${position}`}
                    className={styles.match}
                    value={rule.match}
                    onChange={(picked) =>
                      change(rule.key, (one) => ({
                        ...one,
                        match: picked as FeedPolicyMatch,
                        // A server rule is about fediverse servers; an RSS one under it would match nothing.
                        kind: picked === 'SERVER' && one.kind === 'RSS' ? '' : one.kind,
                      }))
                    }
                    aria-label={tf('What rule {position} matches', { position })}
                  >
                    <option value="HOST">{t('Domain')}</option>
                    <option value="SERVER">{t('Fediverse server')}</option>
                    <option value="ADDRESS">{t('Address starting with')}</option>
                  </Select>
                  <input
                    className={styles.value}
                    value={rule.value}
                    placeholder={rule.match === 'HOST' ? 'example.com' : rule.match === 'SERVER' ? 'mastodon.social' : 'https://example.com/feeds/'}
                    spellCheck={false}
                    maxLength={250}
                    onChange={(event) => change(rule.key, (one) => ({ ...one, value: event.target.value }))}
                    aria-label={tf('Domain, server or address of rule {position}', { position })}
                    data-feed-rule-value=""
                  />
                  <Select
                    id={`feed-rule-kind-${position}`}
                    className={styles.kind}
                    value={rule.kind}
                    onChange={(picked) => change(rule.key, (one) => ({ ...one, kind: picked as FeedSourceKind | '' }))}
                    aria-label={tf('Which sources rule {position} is about', { position })}
                  >
                    <option value="">{fediverseOnly ? t('Every fediverse kind') : t('Every kind')}</option>
                    {KINDS.filter((one) => !fediverseOnly || one.fediverse).map((one) => (
                      <option key={one.kind} value={one.kind}>
                        {one.name}
                      </option>
                    ))}
                  </Select>
                  <input
                    className={styles.note}
                    value={rule.note}
                    placeholder={t('Why (shown to whoever is refused)')}
                    maxLength={160}
                    onChange={(event) => change(rule.key, (one) => ({ ...one, note: event.target.value }))}
                    aria-label={tf('Why rule {position} is there', { position })}
                    data-feed-rule-note=""
                  />
                  <button
                    type="button"
                    className={styles.remove}
                    onClick={() => setRules((all) => all.filter((one) => one.key !== rule.key))}
                    aria-label={tf('Remove rule {position}', { position })}
                  >
                    <img src={trashIcon} alt="" width={16} height={16} />
                  </button>
                </div>
              );
            })}
            <div>
              <button
                type="button"
                id="feed-policy-add-rule"
                className={styles.secondaryButton}
                onClick={() => setRules((all) => [...all, { key: next.current++, match: 'HOST', value: '', kind: '', note: '' }])}
              >
                {t('Add rule')}
              </button>
            </div>
          </div>

          {impactError !== null && (
            <p className={styles.error} data-feed-policy-impact-error="">
              {impactError}
            </p>
          )}
          {impact !== null && impactError === null && (
            <div className={styles.impact} data-feed-policy-impact={impact.sources}>
              <p className={impact.sources > 0 ? styles.stops : page.settingNote}>
                {impact.sources === 0
                  ? draftText === savedText
                    ? t('It stops no source that exists now.')
                    : t('As on this page, it would stop no source that exists now.')
                  : draftText === savedText
                    ? tf('This blocks {sources} existing sources in {workspaces} workspaces.', { sources: impact.sources, workspaces: impact.workspaces })
                    : tf('As on this page, this blocks {sources} existing sources in {workspaces} workspaces.', { sources: impact.sources, workspaces: impact.workspaces })}
              </p>
              {impact.affected.length > 0 && (
                <details className={styles.affected}>
                  <summary>{t('Which sources')}</summary>
                  <ul>
                    {impact.affected.map((one, at) => (
                      <li key={at} data-feed-policy-affected="">
                        <span className={styles.affectedWhere}>{one.workspaceName}</span> · {kindName(one.kind)} ·{' '}
                        <span className={styles.affectedAddress}>{one.name ?? t('a private source')}</span> · <code>{one.address}</code>
                        {one.rule !== null && <> · {tf('rule {position}', { position: one.rule })}</>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          {/*
            The question somebody has the moment there is a rule, answered by the
            server's matcher - the one Add asks - about the rules as they are here.
          */}
          <section className={styles.testCard} data-feed-policy-tester="">
            <h3 className={styles.testTitle}>
              <span className={page.labelWithHint}>
                {t('Whether a source would be allowed')}
                <FieldHint label={t('Whether a source would be allowed')}>
                  {t('Checks the rules as they are on this page, before they are saved. For a fediverse kind, give the server, or an account or community as name@server.')}
                </FieldHint>
              </span>
            </h3>
            <form className={styles.testRow} onSubmit={(event) => void test(event)}>
              <Select
                id="feed-policy-test-kind"
                className={styles.testKind}
                value={testKind}
                onChange={(picked) => setTestKind(picked as FeedSourceKind)}
                aria-label={t('Kind of source to check')}
              >
                {KINDS.map((one) => (
                  <option key={one.kind} value={one.kind}>
                    {one.name}
                  </option>
                ))}
              </Select>
              <input
                id="feed-policy-test-address"
                className={styles.testInput}
                type="text"
                placeholder={testKind === 'RSS' ? 'https://example.com/feed.xml' : 'mastodon.social'}
                value={testAddress}
                spellCheck={false}
                onChange={(event) => setTestAddress(event.target.value)}
                aria-label={t('An address or server to check against the feed source policy')}
              />
              <button type="submit" id="feed-policy-test" className={styles.testButton} disabled={!testing && testAddress.trim() === ''} aria-busy={testing}>
                {testing ? t('Stop checking') : t('Check')}
              </button>
            </form>

            {testError !== null && (
              <p className={styles.refused} data-feed-policy-test-error="">
                {testError}
              </p>
            )}

            {answer !== null && (
              <div className={styles.testAnswer} data-feed-policy-test-outcome={answer.outcome}>
                <p className={answer.allowed ? styles.allowed : styles.refused}>{said(answer)}</p>
                {answer.message !== null && (
                  <p className={page.settingNote}>
                    {t('Whoever adds it is told:')} <code>{answer.message}</code>
                  </p>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

/** The tester's answer in the reader's language; what a refused person is told is shown beside it as the server says it. */
function said(answer: FeedPolicyCheck): string {
  switch (answer.outcome) {
    case 'OFF':
      return t('Allowed: any source may be read.');
    case 'NOT_GOVERNED':
      return t('Allowed: the policy is not about this kind of source.');
    case 'NOT_BLOCKED':
      return t('Allowed: no rule blocks it.');
    case 'ALLOWED':
      return tf('Allowed by rule {position}.', { position: answer.matchedRule ?? '' });
    case 'BLOCKED':
      return tf('Blocked by rule {position}.', { position: answer.matchedRule ?? '' });
    case 'NOT_LISTED':
      return t('Blocked: no rule on the allow list matches it.');
  }
}
