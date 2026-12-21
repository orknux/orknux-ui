import { useEffect, useRef, useState } from 'react';
import { createComponentTemplate, fetchMarketRelease, fetchMarketTemplates } from '../../api/templates';
import type { MarketRelease, MarketTemplate } from '../../api/templates';
import dialog from '../../components/Dialog.module.css';
import { t } from '../../i18n';
import { WorkflowPreview } from './WorkflowPreview';
import styles from './TemplateMarketplace.module.css';

function Release({ listing, onInstalled, busy, setBusy }: {
  listing: MarketTemplate;
  onInstalled: () => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const [version, setVersion] = useState(listing.version);
  const [release, setRelease] = useState<MarketRelease | null>(null);
  const [name, setName] = useState(listing.name);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetchMarketRelease(listing.slug, version, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setRelease(result);
      setName(result.name);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : t('Could not load the templates.'));
    });
    return () => controller.abort();
  }, [listing.slug, version]);

  async function install() {
    if (!release || busy || !name.trim()) return;
    setBusy(true);
    setError('');
    try {
      await createComponentTemplate({ name: name.trim(), description: release.description, envelope: release.envelope });
      onInstalled();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not install the template.'));
    } finally {
      setBusy(false);
    }
  }

  const details = release ?? listing;
  const history = listing.versions.find(item => item.version === version);
  return (
    <section className={styles.detail}>
      <strong>{details.name} · {details.author}</strong>
      <span>{details.tags.join(' · ')}</span>
      <p>{details.description}</p>
      <label>{t('Version')}
        <select disabled={busy} value={version} onChange={event => {
          setRelease(null);
          setError('');
          setVersion(event.target.value);
        }}>
          {listing.versions.map(item => (
            <option key={item.version} value={item.version}>{item.version} · {item.published.slice(0, 10)}</option>
          ))}
        </select>
      </label>
      {history?.notes && <p>{history.notes}</p>}
      {error && <p role="alert" className={dialog.error}>{error}</p>}
      {!release && !error && <p>{t('Loading…')}</p>}
      {release && <>
        <WorkflowPreview envelope={release.envelope} />
        <label>{t('Local name')}
          <input value={name} disabled={busy} maxLength={120} onChange={event => setName(event.target.value)} />
        </label>
        <button className={dialog.filled} disabled={busy || !name.trim()} onClick={install}>{t('Install')}</button>
        <a
          href={details.url}
          target="_blank"
          rel="noopener noreferrer"
          className={dialog.ghost}
          data-testid="market-template-manage"
        >
          {t('Manage / unpublish on marketplace')}
        </a>
      </>}
    </section>
  );
}

export function TemplateMarketplace({ onClose, onInstalled }: { onClose: () => void; onInstalled: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<MarketTemplate[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [slug, setSlug] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    fetchMarketTemplates().then(setItems).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : t('Could not load the templates.')),
    );
    return () => element.close();
  }, []);

  const matches = items?.filter(item =>
    [item.name, item.author, item.summary, item.description, ...item.tags].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  const selected = matches?.find(item => item.slug === slug) ?? matches?.[0];
  return (
    <dialog ref={ref} className={dialog.dialog + ' ' + styles.market} aria-label={t('Marketplace')}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
      <div className={dialog.body}>
        <header className={dialog.header}>
          <h2 className={dialog.title}>{t('Marketplace')}</h2>
          <button className={dialog.ghost} disabled={busy} onClick={onClose}>{t('Close')}</button>
        </header>
        {error && <p role="alert" className={dialog.error}>{error}</p>}
        {!items && !error && <p>{t('Loading…')}</p>}
        {matches && <div className={styles.columns}>
          <div className={styles.list}>
            <input type="search" aria-label={t('Search templates')} placeholder={t('Search templates')}
              disabled={busy} value={query} onChange={event => setQuery(event.target.value)} />
            {matches.map(item => (
              <button key={item.slug} aria-pressed={item === selected} disabled={busy} onClick={() => setSlug(item.slug)}>
                <strong>{item.name}</strong>
                <span>{item.summary}</span>
                <span>{item.author} · {item.version}</span>
              </button>
            ))}
            {!selected && <p>{query.trim() === '' && items?.length === 0 ? t('orknux.ai offers no templates yet.') : t('No matching templates.')}</p>}
          </div>
          {selected && <Release key={selected.slug} listing={selected} onInstalled={onInstalled} busy={busy} setBusy={setBusy} />}
        </div>}
      </div>
    </dialog>
  );
}
