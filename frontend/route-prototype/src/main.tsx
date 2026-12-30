import { CssBaseline, ThemeProvider, createTheme } from '@mui/material'
import { createRoot } from 'react-dom/client'
import 'maplibre-gl/dist/maplibre-gl.css'
import { App } from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <ThemeProvider theme={createTheme({ palette: { primary: { main: '#1565c0' } }, shape: { borderRadius: 8 } })}>
    <CssBaseline />
    <App />
  </ThemeProvider>,
)
