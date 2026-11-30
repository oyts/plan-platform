import {defineConfig} from '@playwright/test';
import base from './playwright.pc-day-week-reflection.config';

// Supply the final desktop bundle through an isolated loopback preview.
const root='../acceptance-results/ui-pc-offline-followup-001',origin='http://127.0.0.1:43294';
export default defineConfig({...base,testMatch:['pc-offline.spec.ts','pc-schedule.spec.ts'],
  grep:/PC previews one ISO week|PC over-cap|PC inventory distinguishes|star theme keeps|PC preloads and opens|PC today milestone stays/,
  use:{...base.use,baseURL:origin},
  projects:base.projects?.map(project=>({...project,name:'pc-offline'})),
  outputDir:`${root}/browser`,
  reporter:[['list'],['json',{outputFile:`${root}/browser-report.json`}]],
  webServer:undefined,
});
