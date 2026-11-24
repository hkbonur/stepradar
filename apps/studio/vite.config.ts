import tailwindcss from '@tailwindcss/vite'
import tanstackRouter from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import designInBrowser from 'design-in-browser/vite'
import { defineConfig } from 'vite'

export default defineConfig(() => ({
  plugins: [designInBrowser(), tailwindcss(), tanstackRouter({ autoCodeSplitting: true }), react({ compiler: true })],
  resolve: { dedupe: ['react', 'react-dom'], tsconfigPaths: true },
  server: { port: Number(process.env.PORT || 3300) },
}))
