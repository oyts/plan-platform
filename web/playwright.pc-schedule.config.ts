import { defineConfig } from '@playwright/test';
import base from './playwright.pc-today.config';

export default defineConfig({
  ...base,
  testMatch: ['pc-schedule.spec.ts','pc-today.spec.ts'],
  use:{...base.use,baseURL:'http://127.0.0.1:43197'},
  webServer:[{
    command:'node node_modules/vite/bin/vite.js build --outDir ../acceptance-results/ui-pc-schedule-followup-001/web-build && node node_modules/vite/bin/vite.js preview --outDir ../acceptance-results/ui-pc-schedule-followup-001/web-build --host 127.0.0.1 --port 43197 --strictPort',
    url:'http://127.0.0.1:43197',reuseExistingServer:false,timeout:120_000,
  }],
  outputDir:'../acceptance-results/ui-pc-schedule-followup-001/browser',
  reporter:[['list'],['json',{outputFile:'../acceptance-results/ui-pc-schedule-followup-001/browser-report.json'}]],
});
