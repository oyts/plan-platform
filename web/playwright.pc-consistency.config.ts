import {defineConfig} from '@playwright/test';
import base from './playwright.pc-admin-home.config';
const output=process.env.PLAN_PC_HELP_RESULTS||'../acceptance-results/ui-pc-consistency-audit-001';
export default defineConfig({...base,testMatch:['pc-more.spec.ts','pc-schedule.spec.ts','pc-admin-home.spec.ts'],
 outputDir:`${output}/browser`,reporter:[['list'],['json',{outputFile:`${output}/browser-report.json`}]],
});
