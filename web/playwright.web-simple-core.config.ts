import {defineConfig,devices} from '@playwright/test';
const affected=process.env.PLAN_WEB_SIMPLE_AFFECTED==='1';
const related=process.env.PLAN_WEB_SIMPLE_RELATED==='1';
const starRoutes=process.env.PLAN_WEB_SIMPLE_STAR_ROUTES==='1';
const out=`../acceptance-results/ui-cross-platform-delivery-001/web/${starRoutes?'star-routes':related?'related':affected?'affected':'core'}`;
export default defineConfig({
 testDir:'./e2e',testMatch:starRoutes?'pc-route-continue.spec.ts':related?'web-simple-related.spec.ts':affected?['pc-today.spec.ts','pc-todos.spec.ts','pc-sync.spec.ts','pc-plan.spec.ts','pc-schedule.spec.ts']:'web-simple-core.spec.ts',grep:starRoutes?/star-themed browser/:undefined,workers:1,timeout:65_000,expect:{timeout:12_000},
 outputDir:`${out}/browser`,reporter:[['list'],['json',{outputFile:`${out}/browser-report.json`}]],
 use:{baseURL:process.env.PLAN_WEB_SIMPLE_ORIGIN,serviceWorkers:affected||starRoutes?'block':'allow',screenshot:'only-on-failure'},
 projects:[{name:'desktop-web',use:{...devices['Desktop Chrome'],viewport:{width:1280,height:860}}},...(!affected?[{name:'mobile-web',use:{...devices['Pixel 7'],viewport:{width:393,height:746}}}]:[])],
});
