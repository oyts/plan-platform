import {defineConfig} from '@playwright/test';
import base from './playwright.pc-help.config';
const root='../acceptance-results/ui-pc-learn-001';
export default defineConfig({...base,testMatch:['pc-learn.spec.ts','pc-help.spec.ts'],
  outputDir:`${root}/browser`,reporter:[['list'],['json',{outputFile:`${root}/browser-report.json`}]],
});
