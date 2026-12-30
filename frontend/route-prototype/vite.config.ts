import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Built and served as static files; the data lie next to them in `network/`.
export default defineConfig({ plugins: [react()], base: './', server: { host: '127.0.0.1' }, build: { chunkSizeWarningLimit: 2000 } })
