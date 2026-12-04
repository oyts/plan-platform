import {defineConfig} from '@playwright/test';
import base from './playwright.pc-admin-home.config';
const out='../acceptance-results/ui-pc-consistency-audit-001/third';
const origin='http://127.0.0.1:43325';
export default defineConfig({...base,testMatch:['pc-sync.spec.ts','pc-settings.spec.ts','pc-help.spec.ts','pc-stats.spec.ts','pc-admin-home.spec.ts','reflection.spec.ts'],
 use:{...base.use,baseURL:origin},outputDir:`${out}/browser`,reporter:[['list'],['json',{outputFile:`${out}/browser-report.json`}]],webServer:undefined,
});
