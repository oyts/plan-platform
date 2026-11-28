import {defineConfig} from '@playwright/test';
import base from './playwright.pc-templates.config';
const port=Number(process.env.PLAN_PC_SETTINGS_PORT??43241);
if(!Number.isSafeInteger(port)||port<1024||port>65535)throw new Error('Invalid loopback test port');
const root='../acceptance-results/ui-pc-settings-001', origin=`http://127.0.0.1:${port}`;
export default defineConfig({
  ...base,testMatch:['pc-templates.spec.ts','pc-settings.spec.ts'],grep:/filter controls align|PC settings/,
  use:{...base.use,baseURL:origin},outputDir:`${root}/browser`,
  reporter:[['list'],['json',{outputFile:`${root}/browser-report.json`}]],
  webServer:[{command:`node node_modules/vite/bin/vite.js build --outDir ${root}/web-build && node node_modules/vite/bin/vite.js preview --outDir ${root}/web-build --host 127.0.0.1 --port ${port} --strictPort`,url:origin,reuseExistingServer:false,timeout:120_000}],
});
