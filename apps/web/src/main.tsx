/** Entry point: tokens, font, theme, router, filter URL sync, definitions store, engine, then render. */
import '@fontsource-variable/inter';
import './styles/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { tokensCss } from './theme/tokens';
import { initTheme } from './theme/themeStore';
import { applyPalette } from './theme/palette';
import { initRouter } from './router/router';
import { initFilterUrlSync } from './filters/filterStore';
import { useDefinitions } from './definitions/definitionsStore';
import { useSession } from './state/sessionStore';
import { initBeforeUnload } from './state/unsavedWork';
import { initStartupDefinitions } from './state/startup';
import { initUnsavedTracking } from './state/unsavedTracking';
import { App } from './App';

const style = document.createElement('style');
style.id = 'chartmaker-tokens';
style.textContent = tokensCss();
document.head.prepend(style);

initTheme();
applyPalette();
initRouter();
initFilterUrlSync();
initBeforeUnload();
initUnsavedTracking();
initStartupDefinitions();
void useDefinitions.getState().connect();
void useSession.getState().init();

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
