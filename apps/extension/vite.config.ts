import { resolve } from 'node:path'
import { defineConfig } from 'vite'

/** The extension as Chrome loads it from dist/: the background worker and the options page, named as the manifest names them. */
export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: { background: resolve(import.meta.dirname, 'src/background.ts'), options: resolve(import.meta.dirname, 'options.html') },
      output: { entryFileNames: '[name].js', chunkFileNames: 'chunks/[name].js', assetFileNames: 'assets/[name][extname]' },
    },
  },
})
