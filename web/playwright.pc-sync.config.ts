import { defineConfig } from '@playwright/test';
import base from './playwright.config';

const port = Number(process.env.PLAN_PC_SYNC_TEST_PORT ?? 43215);
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid loopback test port');
const root = '../acceptance-results/ui-pc-sync-001';
const origin = `http://127.0.0.1:${port}`;
export default defineConfig({
  ...base,
  testMatch: 'pc-sync.spec.ts',
  projects: [{ name: 'pc-sync', use: { browserName: 'chromium', viewport: { width: 1280, height: 840 } } }],
  use: { ...base.use, baseURL: origin },
  outputDir: `${root}/browser`,
  reporter: [['list'], ['json', { outputFile: `${root}/browser-report.json` }]],
  webServer: [{ command: `node node_modules/vite/bin/vite.js build --outDir ${root}/web-build && node node_modules/vite/bin/vite.js preview --outDir ${root}/web-build --host 127.0.0.1 --port ${port} --strictPort`, url: origin, reuseExistingServer: false, timeout: 120_000 }],
});
