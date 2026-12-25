import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

import '@fontsource/geist-sans/400.css';
import '@fontsource/geist-sans/500.css';
import '@fontsource/geist-sans/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';

import './styles/tokens.css';
import './styles/global.css';
import { App } from './App';
import { preloadPage } from './routes';
import { applyLanguage, currentLanguage } from './session/language';
import { applyTheme, currentTheme } from './session/theme';
import { applyAccent, currentAccent } from './session/accent';
import { shareTabShortcuts } from './session/desktop';
import { yieldHiddenStreams } from './session/visibility';
import { t } from './i18n';

// Before the first paint, so a light interface never flashes dark on its way in.
applyTheme(currentTheme());
applyAccent(currentAccent());
// And the same for the language, so `lang` is right for the first screen drawn
// rather than corrected once the session has been read.
applyLanguage(currentLanguage());
// In the desktop app, which keys move between its tabs; nothing in a browser.
shareTabShortcuts();
// Release live streams held by hidden tabs so opening a new tab never queues behind HTTP/1.1's 6-connection limit (#89).
yieldHiddenStreams();
// The code of the page asked for, fetched while the session is being read rather than after.
preloadPage(window.location.pathname);

const container = document.getElementById('root');
if (!container) throw new Error(t('Root container #root not found'));

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
