import { defineConfig } from '@playwright/test';
import base from './playwright.config';

export default defineConfig({
  ...base,
  testMatch: 'pc-today.spec.ts',
  outputDir: '../acceptance-results/ui-pc-today-001/browser',
  reporter: [['list'], ['json', { outputFile: '../acceptance-results/ui-pc-today-001/browser-report.json' }]],
  use: { ...base.use, baseURL: 'http://127.0.0.1:43193' },
  projects: [{ name: 'pc-today', use: { browserName: 'chromium', viewport: { width: 1282, height: 632 } } }],
  webServer: [{ command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 43193 --strictPort', url: 'http://127.0.0.1:43193', reuseExistingServer: false }],
});
