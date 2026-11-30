import {defineConfig} from '@playwright/test';
import base from './playwright.pc-day-week-reflection.config';

// A separately managed loopback preview serves the exact desktop bundle.
const origin='http://127.0.0.1:43284',out='../acceptance-results/ui-pc-organize-001';
export default defineConfig({...base,testMatch:'pc-organize.spec.ts',use:{...base.use,baseURL:origin},
 projects:base.projects?.map(project=>({...project,name:'pc-organize'})),
 outputDir:`${out}/browser`,reporter:[['list'],['json',{outputFile:`${out}/browser-report.json`}]],
 webServer:undefined,
});
