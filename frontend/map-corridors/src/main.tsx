import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { CssBaseline, ThemeProvider } from '@mui/material'
import { I18nProvider } from './contexts/I18nContext'
import { StartingScreen } from './components/StartingScreen'
import { prepareMap } from './config/prepareMap'
import { theme } from '@airq/shared-shell'

const root = createRoot(document.getElementById('root')!)

/** Show `content` inside everything the whole app needs around it. */
function show(content: ReactNode) {
  root.render(
    <StrictMode>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <I18nProvider>{content}</I18nProvider>
      </ThemeProvider>
    </StrictMode>,
  )
}

// The app may only render once the map library is chosen; see mapEngine/index.ts.
show(<StartingScreen />)
void prepareMap().then(() => show(<App />))
