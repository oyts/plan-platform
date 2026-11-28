import {test,expect,type Page} from '@playwright/test';

const server='http://127.0.0.1:43243',owner={id:'settings-fixture',email:'settings@example.test',displayName:'设置合成账号',role:'USER',emailVerified:true};
const date='2026-11-28T04:00:00Z';
type Req={path:string;method:string;body:string|null};
async function fixture(page:Page){
  let resolveHistory=()=>{},historyFailed=false;
  const waiting=new Promise<void>(resolve=>{resolveHistory=resolve;});
  const writes:Req[]=[];
  const response=(value:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(value)});
  await page.exposeBinding('syntheticSettingsApi',async(_,r:Req)=>{
    // The app shell may claim a reflection guide independently of this settings page.
    if(r.path==='/api/reflection/guides/claim')return response(null);
    if(r.method!=='GET'&&!r.path.startsWith('/api/auth/refresh'))writes.push(r);
    switch(r.path){
      case '/api/auth/config':return response({registrationEnabled:false,invitationEnabled:true,todoEnabled:true});
      case '/api/health':return response({ok:true,service:'plan-platform-api',version:'0.1.30',apiVersion:1});
      case '/api/auth/refresh':return response({accessToken:'synthetic-settings-session',expiresInSeconds:3600,user:owner});
      case '/api/auth/me':return response(r.method==='PATCH'?{...owner,...JSON.parse(r.body??'{}')}:owner);
      case '/api/auth/sessions':return response([{id:'simulated-browser',createdAt:date,expiresAt:date,current:true}]);
      case '/api/auth/email-verification/status':return response({enabled:true,configured:true,verified:true,retryAfterSeconds:0});
      case '/api/auth/email-change/status':return response({enabled:false,configured:false,retryAfterSeconds:0});
      case '/api/migrations/legacy':
        await waiting;return historyFailed?response({message:'迁移历史暂时无法读取'},503):response([]);
      case '/api/migrations/legacy/preview':
        return response({checksum:'a'.repeat(64),sourceVersion:'合成旧版',ready:true,plans:2,tasks:4,mainlines:1,mainlineItems:3,reflections:0,timeEntries:1,warnings:['合成预检提示'],errors:[]});
      case '/api/dashboard/today':return response({date:'2026-11-28',tasks:[],total:0,completed:0,actualSeconds:0,plannedMinutes:0});
      default:return response([]);
    }
  });
  await page.route('**/api/**',route=>route.abort());
  await page.addInitScript(({server,owner})=>{
    const key=`plan-platform:ui:v1:${encodeURIComponent(server)}:${owner.id}`;
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({version:1,theme:'simple',showIp:false,chosen:true}));
    const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;syntheticSettingsApi:(r:Req)=>Promise<unknown>};
    w.isTauri=true;w.__TAURI_INTERNALS__={invoke:async(command:string,args:{request:Req})=>command==='desktop_info'?{version:'0.1.30',serverUrl:server,updatesEnabled:false}:command==='desktop_request'?w.syntheticSettingsApi(args.request):command==='reminder_status'?{enabled:false}:null};
  },{server,owner});
  const open=async()=>{await page.evaluate(()=>{location.hash='/settings';});await expect(page.getByRole('heading',{name:'设置',exact:true})).toBeVisible();};
  await page.goto('/#/');await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();await open();
  return {writes,open,release:(failed=false)=>{historyFailed=failed;resolveHistory();}};
}
const tab=(page:Page,name:string)=>page.getByRole('tab',{name,exact:true});
test('PC settings appearance, keyboard tab sequence, profile and reload',async({page},info)=>{
  const f=await fixture(page);f.release();
  const ip=page.getByRole('checkbox',{name:'显示双灵视觉元素'});await ip.check();
  await page.screenshot({path:info.outputPath('settings-appearance.png')});
  await page.getByRole('radio',{name:/星下同路/}).check();
  await expect(page.locator('html')).toHaveAttribute('data-ui-theme','stars');await expect(ip).toBeChecked();
  await page.getByRole('radio',{name:/简约/}).check();
  await expect(page.locator('html')).toHaveAttribute('data-ui-theme','simple');
  await page.goto('/#/');await page.reload();await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();await f.open();await expect(ip).toBeChecked();
  await tab(page,'外观偏好').focus();
  await page.keyboard.press('ArrowRight');await expect(tab(page,'账号与安全')).toBeFocused();
  const security=page.getByRole('tabpanel',{name:'账号与安全'});
  for(const title of ['个人资料','邮箱验证','更改登录邮箱','修改密码','登录会话'])await expect(security.getByRole('heading',{name:title,exact:true})).toBeVisible();
  await expect(security.getByText('当前设备',{exact:true})).toBeVisible();
  await expect(security.locator('.panel-number')).toHaveCount(0);
  await security.getByLabel('显示名称').fill('合成更新名称');await security.getByRole('button',{name:'保存资料'}).click();
  await expect(page.getByText('个人资料已保存。')).toBeVisible();
  expect(f.writes.map(r=>[r.path,r.method])).toEqual([['/api/auth/me','PATCH']]);
  await page.screenshot({path:info.outputPath('settings-security.png')});
});

test('PC settings narrow migration is keyboard reachable and never imports before confirmation',async({page},info)=>{
  await page.setViewportSize({width:430,height:820});
  const f=await fixture(page);
  await tab(page,'外观偏好').focus();await page.keyboard.press('End');
  await expect(tab(page,'数据管理')).toBeFocused();
  const history=page.getByRole('region',{name:'迁移历史'});
  await expect(history.getByText('正在读取迁移历史…')).toBeVisible();
  await expect(history.getByText('还没有迁移记录。')).toHaveCount(0);
  await expect(page.getByText('正在读取已完成的批次…')).toBeVisible();
  f.release(true);await expect(history.getByRole('alert')).toHaveText('迁移历史暂时无法读取');
  await expect(history.getByText('还没有迁移记录。')).toHaveCount(0);
  f.release();await history.getByRole('button',{name:'重新读取历史'}).click();
  await expect(history.getByText('还没有迁移记录。')).toBeVisible();
  const recycling=page.getByRole('region',{name:'补迁旧版回收站'});
  await expect(recycling.getByRole('alert')).toHaveText('迁移历史暂时无法读取');
  await expect(recycling.getByText('暂无已完成的旧版迁移批次。')).toHaveCount(0);
  await recycling.getByRole('button',{name:'重新读取批次'}).click();
  await expect(recycling.getByText('暂无已完成的旧版迁移批次。')).toBeVisible();
  await expect(page.getByRole('link',{name:'备份与恢复',exact:true})).toHaveAttribute('href','#/exports');
  await page.getByRole('button',{name:'查看补迁入口'}).click();await expect(page.locator('#pc-settings-recycling')).toBeFocused();
  const file=page.getByLabel('旧版备份文件'),execute=page.getByRole('button',{name:'确认迁移'});
  await file.focus();await expect(file).toBeFocused();await expect(execute).toBeDisabled();
  await file.setInputFiles({name:'synthetic-old.json',mimeType:'application/json',buffer:Buffer.from('{"synthetic":true}')});
  await expect(page.getByRole('heading',{name:'预检结果'})).toBeVisible();await expect(execute).toBeEnabled();
  await expect(page.getByText('合成预检提示')).toBeVisible();
  expect(f.writes.map(r=>r.path)).toEqual(['/api/migrations/legacy/preview']);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('settings-narrow-migration.png')});
});
