import {defineConfig} from '@playwright/test';
import base from './playwright.pc-day-week-reflection.config';

// Supply the final desktop bundle through an isolated loopback preview.
const root='../acceptance-results/ui-pc-data-center-followup-001',origin='http://127.0.0.1:43290';
export default defineConfig({...base,testMatch:'pc-data-center.spec.ts',
  use:{...base.use,baseURL:origin},
  projects:base.projects?.map(project=>({...project,name:'pc-data-center'})),
  outputDir:`${root}/browser`,
  reporter:[['list'],['json',{outputFile:`${root}/browser-report.json`}]],
  webServer:undefined,
});
