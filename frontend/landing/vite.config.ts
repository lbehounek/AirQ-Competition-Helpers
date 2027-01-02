import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { privacyPagePlugin } from '../shared-drive/privacyPage'
import { pageTag } from '../shared-usage/vitePlugin'

const ENV_DIR = path.resolve(__dirname, '../..')

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ENV_DIR, '')
  const isDesktop = env.VITE_DESKTOP_BUILD === 'true'
  return {
    envDir: ENV_DIR,
    base: isDesktop ? './' : '/',
    // The landing is the app at the site root, so /t.js ships with it.
    plugins: [
      react(),
      pageTag({ isDesktop, ownsSiteRoot: true }),
      // Only a web with the sign-in to Google has the page; see the plugin for why it may stop the build.
      privacyPagePlugin({ isDesktop, hasGoogleSignIn: Boolean(env.VITE_GOOGLE_CLIENT_ID_WEB), env: process.env }),
    ],
    server: {
      host: 'localhost',
      fs: {
        deny: ['.env*', '../../**', '../**', '**/.git/**', '**/.ssh/**', '**/.*'],
      },
      cors: {
        origin: [
          'http://localhost:5173',
          'http://localhost:3000',
          'http://127.0.0.1:5173',
          'http://[::1]:5173',
          'http://[::1]:3000',
        ],
        credentials: false,
      },
    },
    preview: {
      host: 'localhost',
    },
  }
})
