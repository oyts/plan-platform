import {defineConfig} from '@playwright/test';
import base from './playwright.pc-todos.config';
const output=process.env.PLAN_PC_HELP_RESULTS||'../acceptance-results/ui-pc-offline-learning-notices-001';
export default defineConfig({...base,testMatch:['pc-todos.spec.ts','pc-ai.spec.ts','pc-route-continue.spec.ts'],outputDir:`${output}/browser`,
 reporter:[['list'],['json',{outputFile:`${output}/browser-report.json`}]],
});
