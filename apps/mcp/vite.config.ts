import { resolve } from 'node:path'
import { defineConfig } from 'vite'

/**
 * The server and the Stop hook as files the plugin runs with node
 * (plugin/.mcp.json, plugin/hooks/hooks.json), their dependencies bundled.
 */
export default defineConfig({
  build: {
    ssr: true,
    outDir: 'plugin/dist',
    emptyOutDir: true,
    target: 'node24',
    rollupOptions: {
      input: { server: resolve(import.meta.dirname, 'src/server.ts'), 'stop-hook': resolve(import.meta.dirname, 'src/stop-hook.ts') },
      output: { entryFileNames: '[name].mjs', format: 'es' },
    },
  },
  ssr: { noExternal: true },
})
