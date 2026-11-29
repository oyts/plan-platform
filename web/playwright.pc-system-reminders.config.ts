import {defineConfig} from '@playwright/test';
import base from './playwright.pc-records-followup.config';
const port=Number(process.env.PLAN_PC_SYSTEM_REMINDERS_PORT??43271);
if(!Number.isSafeInteger(port)||port<1024||port>65535)throw new Error('Invalid loopback test port');
const root='../acceptance-results/ui-pc-system-reminders-001',origin=`http://127.0.0.1:${port}`;
export default defineConfig({
 ...base,testMatch:['pc-system-reminders.spec.ts','reminders.spec.ts'],use:{...base.use,baseURL:origin},outputDir:`${root}/browser`,
 reporter:[['list'],['json',{outputFile:`${root}/browser-report.json`}]],
 webServer:[{command:`node node_modules/vite/bin/vite.js build --outDir ${root}/web-build && node node_modules/vite/bin/vite.js preview --outDir ${root}/web-build --host 127.0.0.1 --port ${port} --strictPort`,url:origin,reuseExistingServer:false,timeout:120_000}],
});
