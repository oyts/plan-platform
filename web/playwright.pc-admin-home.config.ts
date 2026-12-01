import {defineConfig} from '@playwright/test';
import base from './playwright.pc-todos.config';
const root=process.env.PLAN_PC_HELP_RESULTS||'../acceptance-results/ui-pc-admin-home-001';
export default defineConfig({...base,testMatch:'pc-admin-home.spec.ts',outputDir:`${root}/browser`,
 use:{...base.use,trace:'off',video:'off',screenshot:'off'},
 projects:base.projects?.map(project=>({...project,use:{...project.use,trace:'off',video:'off',screenshot:'off'}})),
 reporter:[['list'],['json',{outputFile:`${root}/browser-report.json`}]],
});
