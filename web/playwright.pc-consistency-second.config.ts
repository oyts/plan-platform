import {defineConfig} from '@playwright/test';
import base from './playwright.pc-admin-home.config';
const out='../acceptance-results/ui-pc-consistency-audit-001/second';
const port=Number(process.env.PLAN_CONSISTENCY_SECOND_PORT||43322), origin=`http://127.0.0.1:${port}`;
export default defineConfig({...base,testMatch:['pc-today.spec.ts','pc-todos.spec.ts','pc-route-continue.spec.ts','pc-records.spec.ts','update-experience.spec.ts'],
 use:{...base.use,baseURL:origin},outputDir:`${out}/browser`,reporter:[['list'],['json',{outputFile:`${out}/browser-report.json`}]],
 webServer:undefined,
});
