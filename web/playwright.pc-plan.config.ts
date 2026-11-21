import {defineConfig} from '@playwright/test';
import base from './playwright.pc-schedule.config';

export default defineConfig({
  ...base,
  testMatch:['pc-plan.spec.ts','pc-schedule.spec.ts'],
  use:{...base.use,baseURL:'http://127.0.0.1:43207'},
  outputDir:'../acceptance-results/ui-pc-plan-001/browser',
  reporter:[['list'],['json',{outputFile:'../acceptance-results/ui-pc-plan-001/browser-report.json'}]],
  webServer:[{command:'node node_modules/vite/bin/vite.js build --outDir ../acceptance-results/ui-pc-plan-001/web-build && node node_modules/vite/bin/vite.js preview --outDir ../acceptance-results/ui-pc-plan-001/web-build --host 127.0.0.1 --port 43207 --strictPort',url:'http://127.0.0.1:43207',reuseExistingServer:false,timeout:120_000}],
});
