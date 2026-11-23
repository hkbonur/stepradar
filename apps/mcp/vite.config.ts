import { resolve } from 'node:path'
import { defineConfig } from 'vite'

/** The server as one file the plugin runs with node (plugin/.mcp.json), its dependencies bundled. */
export default defineConfig({
  build: {
    ssr: resolve(import.meta.dirname, 'src/server.ts'),
    outDir: 'plugin/dist',
    emptyOutDir: true,
    target: 'node24',
    rollupOptions: { output: { entryFileNames: 'server.mjs', format: 'es' } },
  },
  ssr: { noExternal: true },
})
