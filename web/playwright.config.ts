import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 35000,
  use: {
    baseURL: 'http://127.0.0.1:4287',
    channel: 'chrome',
    headless: true,
    viewport: { width: 1366, height: 768 },
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4287 --strictPort',
    url: 'http://127.0.0.1:4287',
    reuseExistingServer: true,
  },
})
