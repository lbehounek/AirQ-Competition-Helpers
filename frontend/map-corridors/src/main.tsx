import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { Boot } from './Boot'
import { CssBaseline, ThemeProvider } from '@mui/material'
import { I18nProvider } from './contexts/I18nContext'
import { StartingScreen } from './components/StartingScreen'
import { OneTab } from './components/OneTab'
import { prepareMap } from './config/prepareMap'
import { theme } from '@airq/shared-shell'
import { competitionTab, loadOrCreateSessionId } from '@airq/shared-storage'

const root = createRoot(document.getElementById('root')!)

/** Show `content` inside everything the whole app needs around it. */
function show(content: ReactNode) {
  root.render(
    <StrictMode>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <I18nProvider>
          <OneTab>{content}</OneTab>
        </I18nProvider>
      </ThemeProvider>
    </StrictMode>,
  )
}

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

// The app may only render once the map library is chosen; see mapEngine/index.ts.
show(<StartingScreen />)
void prepareMap().then(() => show(<Boot />))

// Outside React: once per page, also when StrictMode mounts everything twice.
void competitionTab.start('map', mapToOpen())
