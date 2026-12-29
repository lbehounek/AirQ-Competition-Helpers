// Side effect, and it must come first: points MapLibre at the worker asset this
// build emitted, before <Map> or mapCapture construct one. See initMapWorker.ts.
import './config/initMapWorker'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { CssBaseline, ThemeProvider } from '@mui/material'
import { I18nProvider } from './contexts/I18nContext'
import { OneTab } from './components/OneTab'
import { theme } from '@airq/shared-shell'
import { competitionTab, loadOrCreateSessionId } from '@airq/shared-storage'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <I18nProvider>
        <OneTab><App /></OneTab>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
)

/**
 * What this tab is going to open. Without a competition the map works in a place of
 * its own, as old bookmarks do. A browser that refuses localStorage fails here as in
 * the app, which shows it, so the start must not stop on it.
 */
function mapToOpen(): string {
  try {
    return new URLSearchParams(window.location.search).get('competitionId') || loadOrCreateSessionId()
  } catch {
    return 'none'
  }
}

// Outside React: once per page, also when StrictMode mounts everything twice.
void competitionTab.start('map', mapToOpen())
