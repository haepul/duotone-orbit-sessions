import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  worker: { format: 'iife' },
  build: { target: 'es2022', outDir: 'dist-pages', assetsInlineLimit: 0, chunkSizeWarningLimit: 1000 },
})
