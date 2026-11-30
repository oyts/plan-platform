import {defineConfig} from '@playwright/test';
import base from './playwright.pc-system-reminders.config';
const root='../acceptance-results/ui-pc-day-week-reflection-001';
const origin='http://127.0.0.1:43275';
export default defineConfig({...base,testMatch:'reflection.spec.ts',use:{...base.use,baseURL:origin},
 outputDir:`${root}/browser`,reporter:[['list'],['json',{outputFile:`${root}/browser-report.json`}]],
 webServer:[{command:`node node_modules/vite/bin/vite.js build --outDir ${root}/web-build && node node_modules/vite/bin/vite.js preview --outDir ${root}/web-build --host 127.0.0.1 --port 43275 --strictPort`,url:origin,reuseExistingServer:false,timeout:120_000}],
});
