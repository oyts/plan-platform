import {defineConfig,devices} from '@playwright/test';
import acceptanceConfig from './playwright.config';

const externalOrigin=process.env.PLAN_WEB_SIMPLE_ORIGIN;
const origin=externalOrigin ?? 'http://127.0.0.1:43130';
process.env.PLAN_WEB_SIMPLE_ORIGIN=origin;
const affected=process.env.PLAN_WEB_SIMPLE_AFFECTED==='1';
const related=process.env.PLAN_WEB_SIMPLE_RELATED==='1';
const starRoutes=process.env.PLAN_WEB_SIMPLE_STAR_ROUTES==='1';
const out=`../acceptance-results/ui-cross-platform-delivery-001/web/${starRoutes?'star-routes':related?'related':affected?'affected':'core'}`;
const ordinaryWebTests=externalOrigin?'web-simple-core.spec.ts':['web-simple-core.spec.ts','web-simple-related.spec.ts'];
export default defineConfig({
 testDir:'./e2e',testMatch:starRoutes?'pc-route-continue.spec.ts':related?'web-simple-related.spec.ts':affected?['pc-today.spec.ts','pc-todos.spec.ts','pc-sync.spec.ts','pc-plan.spec.ts','pc-schedule.spec.ts']:ordinaryWebTests,grep:starRoutes?/star-themed browser/:undefined,workers:1,timeout:65_000,expect:{timeout:12_000},
 outputDir:`${out}/browser`,reporter:[['list'],['json',{outputFile:`${out}/browser-report.json`}]],
 use:{baseURL:origin,serviceWorkers:affected||starRoutes?'block':'allow',screenshot:'only-on-failure'},
 webServer:externalOrigin?undefined:acceptanceConfig.webServer,
 projects:[{name:'desktop-web',use:{...devices['Desktop Chrome'],viewport:{width:1280,height:860}}},...(!affected?[{name:'mobile-web',use:{...devices['Pixel 7'],viewport:{width:393,height:746}}}]:[])],
});
