import tailwindcss from '@tailwindcss/vite'
import tanstackRouter from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import designInBrowser from 'design-in-browser/vite'
import path from 'node:path'
import { defineConfig } from 'vite'

/** The folder Stepradar is in, two levels over this file, unless the shell's environment names another (VITE_STEPRADAR_REPO). */
const REPO = process.env.VITE_STEPRADAR_REPO || path.resolve(import.meta.dirname, '..', '..')

export default defineConfig(({ command }) => ({
  plugins: [designInBrowser(), tailwindcss(), tanstackRouter({ autoCodeSplitting: true }), react({ compiler: true })],
  // The studio served on the operator's machine names the folder in its install commands (src/lib/plugin-install.ts); a
  // build for hosting names none, so no builder's path ships in it.
  define: command === 'serve' ? { 'import.meta.env.VITE_STEPRADAR_REPO': JSON.stringify(REPO) } : {},
  resolve: { dedupe: ['react', 'react-dom'], tsconfigPaths: true },
  server: { port: Number(process.env.PORT || 3300) },
}))
