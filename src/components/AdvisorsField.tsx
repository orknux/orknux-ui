import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import type { AdvisorMoment, Agent, AgentAdvisor } from '../api/agents';
import type { Model } from '../api/models';
import toggleOffIcon from '../assets/toggle-off.svg';
import toggleOnIcon from '../assets/toggle-on.svg';
import { t, tf } from '../i18n';
import { AgentAvatar } from './AgentAvatar';
import styles from './AdvisorsField.module.css';
import { CatalogueNote } from './Catalogue';
import type { Catalogue } from './Catalogue';
import { FieldHint } from './FieldHint';
import { Select } from './Select';

/** As the server holds it: longer is refused there. */
const SENTENCE_LENGTH = 1000;

export const MOST_QUESTIONS = 20;

/** What each moment is called in the list; the server's own are the same three. */
function momentLabel(moment: AdvisorMoment): string {
  switch (moment) {
    case 'BEFORE_FINISHING':
      return t('Before finishing a task');
    case 'BEFORE_PULL_REQUEST':
      return t('Before opening a pull request');
    default:
      return t('When it decides');
  }
}

/**
 * The agents this one may ask for advice, one card each: when to ask it, when
 * it has to, and whether it is shown the conversation. Issue #87.
 *
 * Cards and not another ticked list, because each one is a small agreement
 * with three terms of its own rather than a yes or a no.
 */
export function AdvisorsField({
  workspaceId,
  catalogue,
  models,
  advisors,
  onChange,
  questions,
  onQuestions,
  labelClass,
  fieldClass,
}: {
  workspaceId: string;
  /** The agents there are to choose from: this workspace's, without the one being edited. */
  catalogue: Catalogue<Agent>;
  /** Read for where an advisor's model is, which is where the conversation goes. */
  models: Model[];
  advisors: AgentAdvisor[];
  onChange: (advisors: AgentAdvisor[]) => void;
  questions: string;
  onQuestions: (questions: string) => void;
  labelClass: string;
  fieldClass: string;
}) {
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const picker = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!adding) return;
    const outside = (event: MouseEvent) => {
      if (picker.current !== null && !picker.current.contains(event.target as Node)) setAdding(false);
    };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [adding]);

  const change = (agentId: string, terms: Partial<AgentAdvisor>) =>
    onChange(advisors.map((one) => (one.agentId === agentId ? { ...one, ...terms } : one)));

  const left = catalogue.items.filter((one) => !advisors.some((held) => held.agentId === one.id));
  const needle = search.trim().toLowerCase();
  const offered = left.filter((one) => needle === '' || one.name.toLowerCase().includes(needle));
  const add = (one: Agent) => {
    onChange([...advisors, { agentId: one.id, whenToAsk: null, seesConversation: true, mustAsk: 'WHEN_IT_DECIDES' }]);
    setSearch('');
    setAdding(false);
  };

  return (
    <div className={fieldClass} id="agent-advisors" data-menu-entry={t('Advisors')}>
      <div className={styles.head}>
        <span className={styles.labelWithHint}>
          <span className={labelClass}>{t('Advisors')}</span>
          <FieldHint label={t('Advisors')}>
            {t('Agents this one can ask for advice while it works. An advisor only answers: it uses no tools and asks nobody else. This agent still does the work and decides.')}
          </FieldHint>
        </span>
        <div className={styles.adding} ref={picker}>
          <button
            type="button"
            className={styles.button}
            data-testid="add-advisor"
            aria-expanded={adding}
            disabled={catalogue.items.length > 0 && left.length === 0}
            title={catalogue.items.length > 0 && left.length === 0 ? t('Every agent in this workspace is an advisor already.') : undefined}
            onClick={() => setAdding((open) => !open)}
          >
            + {t('Add advisor')}
          </button>
          {adding && (
            <div className={styles.picker} data-testid="advisor-picker">
              <input
                className={styles.input}
                autoFocus
                value={search}
                placeholder={t('Search agents…')}
                aria-label={t('Search agents…')}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.stopPropagation();
                    setAdding(false);
                  }
                  if (event.key === 'Enter') {
                    // The form's own Enter is Save.
                    event.preventDefault();
                    if (offered.length > 0) add(offered[0]);
                  }
                }}
              />
              <ul className={styles.choices}>
                {offered.map((one) => (
                  <li key={one.id}>
                    <button type="button" className={styles.choice} data-advisor-choice={one.name} onClick={() => add(one)}>
                      <AgentAvatar size={24} icon={one.icon} providerType={one.providerType} />
                      <span className={styles.name}>{one.name}</span>
                      <span className={styles.model}>{one.modelName ?? t('no model')}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {offered.length === 0 && (
                <p className={styles.note}>
                  {catalogue.items.length === 0 ? t('No other agents in this workspace yet.') : t('No agent matches.')}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
      <CatalogueNote catalogue={catalogue} />

      {advisors.map((terms) => {
        const agent = catalogue.items.find((one) => one.id === terms.agentId);
        const model = models.find((one) => one.id === agent?.modelId);
        const name = agent?.name ?? `#${terms.agentId}`;
        const id = `advisor-${terms.agentId}`;
        return (
          <section key={terms.agentId} className={styles.card} data-advisor={name} aria-label={name}>
            <div className={styles.cardHead}>
              <AgentAvatar size={32} icon={agent?.icon} providerType={agent?.providerType} />
              <div className={styles.who}>
                <Link className={styles.name} to={`/workspace/${workspaceId}/agents/${terms.agentId}/settings`}>
                  {name}
                </Link>
                {agent !== undefined && (
                  <span className={styles.model}>
                    {agent.modelName === null ? t('no model') : [agent.modelName, model?.providerName].filter(Boolean).join(' · ')}
                  </span>
                )}
              </div>
              <button
                type="button"
                className={`${styles.button} ${styles.remove}`}
                aria-label={tf('Remove {name}', { name })}
                onClick={() => onChange(advisors.filter((one) => one.agentId !== terms.agentId))}
              >
                {t('Remove')}
              </button>
            </div>
            {agent !== undefined && (!agent.enabled || agent.modelId === null) && (
              <p className={styles.warning}>
                {agent.enabled ? t('It has no model, so it cannot be asked.') : t('It is switched off, so it cannot be asked.')}
              </p>
            )}
            <div className={styles.terms}>
              <div className={styles.when}>
                <label className={styles.label} htmlFor={`${id}-when`}>
                  {t('When to ask')}
                </label>
                <input
                  id={`${id}-when`}
                  className={styles.input}
                  value={terms.whenToAsk ?? ''}
                  maxLength={SENTENCE_LENGTH}
                  placeholder={t('For example: before changing the database, or when the same error comes back twice')}
                  onChange={(event) => change(terms.agentId, { whenToAsk: event.target.value })}
                />
              </div>
              <div className={styles.must}>
                <span className={styles.labelWithHint}>
                  <span className={styles.label} id={`${id}-must`}>
                    {t('Must ask')}
                  </span>
                  <FieldHint label={t('Must ask')}>
                    {t('When to ask is a sentence the agent reads and judges for itself. This one Orknux checks: until the advisor was asked once in the conversation, finishing the task, or pushing or opening a pull request from a box, is refused and the agent is told to ask first. It still decides what to do with the advice.')}
                  </FieldHint>
                </span>
                <Select
                  className={styles.input}
                  value={terms.mustAsk}
                  aria-labelledby={`${id}-must`}
                  data-testid="advisor-must-ask"
                  onChange={(value) => change(terms.agentId, { mustAsk: value as AdvisorMoment })}
                >
                  {(['WHEN_IT_DECIDES', 'BEFORE_FINISHING', 'BEFORE_PULL_REQUEST'] as const).map((moment) => (
                    <option key={moment} value={moment}>
                      {momentLabel(moment)}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className={styles.sees}>
              <button
                type="button"
                className={styles.toggle}
                role="switch"
                aria-checked={terms.seesConversation}
                aria-labelledby={`${id}-sees`}
                onClick={() => change(terms.agentId, { seesConversation: !terms.seesConversation })}
              >
                <img src={terms.seesConversation ? toggleOnIcon : toggleOffIcon} alt="" width={36} height={20} data-keeps-colour />
              </button>
              <span id={`${id}-sees`}>{t('Sees the conversation')}</span>
              <span className={styles.model} data-testid="advisor-sees-note">
                {!terms.seesConversation
                  ? t('Gets the question alone.')
                  : model === undefined
                    ? agent?.modelId === null ? '' : t('The conversation goes to its model with the question.')
                    : tf('The conversation goes to {provider} with the question.', { provider: model.providerName })}
              </span>
            </div>
          </section>
        );
      })}

      {advisors.length > 0 && (
        <div className={styles.limit}>
          <label htmlFor="agent-advisor-questions">{t('Questions in one turn, at most')}</label>
          <input
            id="agent-advisor-questions"
            className={`${styles.input} ${styles.number}`}
            type="number"
            min={1}
            max={MOST_QUESTIONS}
            required
            value={questions}
            onChange={(event) => onQuestions(event.target.value)}
          />
        </div>
      )}
    </div>
  );
}
