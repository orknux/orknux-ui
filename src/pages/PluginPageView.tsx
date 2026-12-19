import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';

import type { SessionUser } from '../api/session';
import { callPluginPage, pluginPageFrameAddress } from '../api/pluginPages';
import { AdminSidebar } from '../components/AdminSidebar';
import { AppShell } from '../components/AppShell';
import { WorkspaceSidebar } from '../components/WorkspaceSidebar';
import { tf } from '../i18n';
import { usePluginPages } from '../session/pluginPages';
import { useTheme } from '../session/useTheme';
import { shellUser } from '../session/user';
import styles from './PluginPageView.module.css';

/** The interface's colours, handed to the frame so what a plugin draws matches what is around it. */
const TOKENS = [
  '--color-bg',
  '--color-surface',
  '--color-surface-raised',
  '--color-surface-hover',
  '--color-border',
  '--color-text-primary',
  '--color-text-body',
  '--color-text-secondary',
  '--color-text-muted',
  '--color-accent',
  '--color-accent-foreground',
  '--color-accent-brand',
  '--color-danger',
  '--font-sans',
  '--font-mono',
];

/** What the frame may send up; anything else, or from anywhere else, is ignored. */
type FromFrame =
  | { orknuxPage: 'ready' }
  | { orknuxPage: 'height'; height: number }
  | { orknuxPage: 'call'; id: number; action: string; data: unknown }
  | { orknuxPage: 'download'; filename: string; base64: string; contentType: string };

/**
 * A page a plugin added: the interface's own shell, menu, card and heading, and
 * inside the card the plugin's document in a frame with no origin of its own -
 * so it holds no cookie and can call nothing. What it may do goes through here:
 * `orknux.call` becomes `callPluginPage`, checked by the server as opening the
 * page was, and `orknux.download` saves a file from this document, which is the
 * one a browser will save from.
 */
export function PluginPageView({ session, onSignOut }: { session: SessionUser; onSignOut: () => void }) {
  const { workspaceId: workspaceParam, plugin = '', page = '' } = useParams();
  const workspaceId = workspaceParam === undefined ? null : Number(workspaceParam);
  const admin = workspaceId === null;
  const declared = usePluginPages().find((one) => one.plugin === plugin && one.name === page);
  const theme = useTheme();
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(120);

  const sendTheme = useCallback(() => {
    const root = getComputedStyle(document.documentElement);
    const tokens = Object.fromEntries(TOKENS.map((name) => [name, root.getPropertyValue(name).trim()]).filter(([, value]) => value !== ''));
    frame.current?.contentWindow?.postMessage({ orknuxPage: 'theme', theme, tokens }, '*');
  }, [theme]);

  useEffect(() => {
    sendTheme();
  }, [sendTheme]);

  useEffect(() => {
    function heard(event: MessageEvent) {
      const own = frame.current?.contentWindow;
      // Only the frame this page made; its origin is opaque ("null"), so the window is what identifies it.
      if (own === null || own === undefined || event.source !== own) return;
      const message = event.data as FromFrame | null;
      if (message === null || typeof message !== 'object') return;
      // Posted to '*' because a frame with no origin can be addressed no other way; it is this page's own frame.
      const answer = (reply: object) => own.postMessage({ orknuxPage: 'answer', ...reply }, '*');
      switch (message.orknuxPage) {
        case 'ready':
          sendTheme();
          break;
        case 'height':
          if (Number.isFinite(message.height)) setHeight(Math.max(120, Math.ceil(message.height)));
          break;
        case 'call':
          callPluginPage(plugin, page, workspaceId, String(message.action), message.data)
            .then((value) => answer({ id: message.id, value }))
            .catch((failure: unknown) => answer({ id: message.id, error: failure instanceof Error ? failure.message : String(failure) }));
          break;
        case 'download':
          save(message.filename, message.base64, message.contentType);
          break;
      }
    }
    window.addEventListener('message', heard);
    return () => window.removeEventListener('message', heard);
  }, [plugin, page, workspaceId, sendTheme]);

  const title = declared?.title ?? page;

  return (
    <AppShell
      user={shellUser(session)}
      workspacePath={admin ? undefined : `/workspace/${workspaceId}`}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      title={title}
      sidebar={admin ? <AdminSidebar active={`plugin:${plugin}/${page}`} /> : <WorkspaceSidebar workspaceId={String(workspaceId)} />}
    >
      <section className={styles.card} data-testid="plugin-page">
        <header className={styles.header}>
          <div className={styles.titleGroup}>
            <h1 className={styles.title}>{title}</h1>
            {declared?.description && <p className={styles.subtitle}>{declared.description}</p>}
          </div>
          <span className={styles.headerSpacer} />
          {declared && <span className={styles.from}>{tf('From the {plugin} plugin', { plugin: declared.pluginName })}</span>}
        </header>
        <iframe
          ref={frame}
          key={`${plugin}/${page}/${workspaceId ?? ''}`}
          className={styles.frame}
          title={title}
          src={pluginPageFrameAddress(plugin, page, workspaceId)}
          sandbox="allow-scripts allow-forms"
          style={{ height }}
          onLoad={sendTheme}
          data-testid="plugin-page-frame"
        />
      </section>
    </AppShell>
  );
}

/** Saves what a page handed over, as a file named as it said. */
function save(filename: string, base64: string, contentType: string): void {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const address = URL.createObjectURL(new Blob([bytes], { type: contentType || 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = address;
  link.download = filename.replace(/[\\/]/g, '_') || 'download';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 10_000);
}
