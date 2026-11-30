import {defineConfig} from '@playwright/test';
import base from './playwright.pc-day-week-reflection.config';

const root='../acceptance-results/ui-pc-client-followup-001',origin='http://127.0.0.1:43296';
export default defineConfig({...base,testMatch:'pc-client.spec.ts',
  use:{...base.use,baseURL:origin},
  projects:base.projects?.map(project=>({...project,name:'pc-client'})),
  outputDir:`${root}/browser`,
  reporter:[['list'],['json',{outputFile:`${root}/browser-report.json`}]],
  webServer:undefined,
});
