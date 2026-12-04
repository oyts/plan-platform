import {defineConfig,devices} from '@playwright/test';
const out='../acceptance-results/ui-cross-platform-delivery-001/web/core';
export default defineConfig({
 testDir:'./e2e',testMatch:'web-simple-core.spec.ts',workers:1,timeout:65_000,expect:{timeout:12_000},
 outputDir:`${out}/browser`,reporter:[['list'],['json',{outputFile:`${out}/browser-report.json`}]],
 use:{baseURL:process.env.PLAN_WEB_SIMPLE_ORIGIN,serviceWorkers:'allow',screenshot:'only-on-failure'},
 projects:[{name:'desktop-web',use:{...devices['Desktop Chrome'],viewport:{width:1280,height:860}}},{name:'mobile-web',use:{...devices['Pixel 7'],viewport:{width:393,height:746}}}],
});
