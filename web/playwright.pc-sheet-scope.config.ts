import {defineConfig} from '@playwright/test';
import base from './playwright.pc-admin-home.config';
export default defineConfig({...base,testMatch:['pc-plan.spec.ts','pc-route-continue.spec.ts']});
