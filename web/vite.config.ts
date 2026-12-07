import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig({
  base: './',
  optimizeDeps: { include: ['fflate', 'json5', 'pixi.js'] },
  plugins: [
    viteSingleFile(),
    {
      name: 'offline-license-notices',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          const notices = readFileSync(new URL('./THIRD-PARTY-NOTICES.txt', import.meta.url), 'utf8')
          return html.replace('</html>', () => '<!--\n' + notices.replaceAll('-->', '-- >') + '\n-->\n</html>')
        }
      }
    }
  ],
  worker: { format: 'iife' },
  test: { include: ['src/**/*.test.ts'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 1800 },
})
