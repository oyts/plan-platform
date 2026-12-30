import {afterEach,describe,expect,it,vi} from 'vitest';
import {usesAndroidPilotLayout,usesDesktopWorkspaceLayout,usesWebPilotLayout,usesWebWorkspaceLayout,usesWorkspaceLayout} from './workspaceLayout';
import {uiPreferences} from './uiPreferences';
import {compileStyle,parse} from '@vue/compiler-sfc';
import notice from './components/PcWorkNotice.vue?raw';

const platform=vi.hoisted(()=>({windows:false,android:false}));
vi.mock('./desktop',()=>({isAndroid:()=>platform.android,isDesktop:()=>platform.windows,isNativeClient:()=>platform.windows||platform.android}));
const previous=uiPreferences.theme;
afterEach(()=>{platform.windows=false;platform.android=false;uiPreferences.theme=previous;});

describe('shared workspace platform boundaries',()=>{
  it('scopes the themed notice icon without changing the document root',()=>{
    const {descriptor}=parse(notice);
    const output=compileStyle({source:descriptor.styles[0].content,filename:'PcWorkNotice.vue',id:'data-v-notice-test',scoped:true});
    expect(output.errors).toEqual([]);
    expect(output.code).not.toMatch(/html\[data-ui-theme="stars"\]\s*\{/);
    expect(output.code).toContain('html[data-ui-theme="stars"] .pc-work-notice-icon>.theme-status-icon+svg');
  });
  it.each([
    {windows:true,android:false,expected:[true,false,true]},
    {windows:false,android:false,expected:[false,true,true]},
    {windows:false,android:true,expected:[false,false,false]},
  ])('keeps layout and native capability decisions independent of appearance: $windows/$android',({windows,android,expected})=>{
    Object.assign(platform,{windows,android});
    for(const theme of ['simple','stars'] as const){
      uiPreferences.theme=theme;
      expect([usesDesktopWorkspaceLayout(),usesWebWorkspaceLayout(),usesWorkspaceLayout()]).toEqual(expected);
      const paths=['/', '/todos', '/schedule', '/plans', '/plans/example/studio', '/routes', '/mainlines', '/route-progress',
        '/ai', '/stats', '/records', '/route-records', '/reviews', '/reflection', '/weekly-review', '/exports',
        '/settings', '/sync', '/offline', '/overview', '/reminders',
        '/templates', '/organize', '/feedback', '/help', '/help/demo', '/desktop', '/learn', '/learn/ai'];
      const web=!android&&!windows;
      expect(paths.map(usesAndroidPilotLayout)).toEqual(paths.map(() => android));
      expect(paths.map(usesWebPilotLayout)).toEqual(paths.map(() => web));
      expect(usesAndroidPilotLayout('/login')).toBe(false);
      expect(usesWebPilotLayout('/login')).toBe(false);
    }
  });
});
