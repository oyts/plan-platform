import {defineConfig} from '@playwright/test';
import base from './playwright.pc-plan-followup.config';

const port=43212, root='../acceptance-results/ui-pc-plan-round3-001', origin=`http://127.0.0.1:${port}`;
export default defineConfig({
  ...base,
  use:{...base.use,baseURL:origin},
  outputDir:`${root}/browser`,
  reporter:[['list'],['json',{outputFile:`${root}/browser-report.json`}]],
  webServer:[{command:`node node_modules/vite/bin/vite.js build --outDir ${root}/web-build && node node_modules/vite/bin/vite.js preview --outDir ${root}/web-build --host 127.0.0.1 --port ${port} --strictPort`,url:origin,reuseExistingServer:false,timeout:120_000}],
});
