import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeProvider } from '@mui/material/styles'
import CssBaseline from '@mui/material/CssBaseline'
import { competitionTab } from '@airq/shared-storage'
import { theme } from '@airq/shared-shell'
import './index.css'
import { Boot } from './Boot'
import { OneTab } from './components/OneTab'
import { I18nProvider } from './contexts/I18nContext'
import { competitionToOpen } from './utils/competitionToOpen'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <I18nProvider>
        <OneTab>
          <Boot />
        </OneTab>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
)

// Outside React: once per page, also when StrictMode mounts everything twice.
void competitionToOpen(window.location.search)
  .then((id) => competitionTab.start('editor', id))
