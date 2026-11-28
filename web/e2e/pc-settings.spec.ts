import {test,expect,type Page} from '@playwright/test';

const server='http://127.0.0.1:43243',owner={id:'settings-fixture',email:'settings@example.test',displayName:'设置合成账号',role:'USER',emailVerified:true};
const date='2026-11-28T04:00:00Z';
const completed='fixture-legacy-completed';
const legacyRows=[
  {importId:completed,sourceVersion:'示例 · 已完成批次',status:'COMPLETED',createdAt:date,completedAt:date,rolledBackAt:null},
  {importId:'fixture-legacy-rolled-back',sourceVersion:'示例 · 已回滚批次',status:'ROLLED_BACK',createdAt:date,completedAt:date,rolledBackAt:'2026-11-28T05:00:00Z'},
  {importId:'fixture-legacy-snapshot',sourceVersion:'示例 · 原始快照',status:'SNAPSHOT',createdAt:date,completedAt:null,rolledBackAt:null},
];
type Req={path:string;method:string;body:string|null};
async function fixture(page:Page,{withRecords=false,restoreError=false}={}){
  let resolveHistory=()=>{},historyFailed=false;
  const waiting=new Promise<void>(resolve=>{resolveHistory=resolve;});
  const writes:Req[]=[],reads:Req[]=[];
  const response=(value:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(value)});
  await page.exposeBinding('syntheticSettingsApi',async(_,r:Req)=>{
    // The app shell may claim a reflection guide independently of this settings page.
    if(r.path==='/api/reflection/guides/claim')return response(null);
    if(r.method==='GET')reads.push(r);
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
        await waiting;return historyFailed?response({message:'迁移历史暂时无法读取'},503):response(withRecords?legacyRows:[]);
      case '/api/data/restores':
        await waiting;
        return restoreError?response({message:'恢复记录暂时无法读取'},503):response({
          page:0,size:10,totalElements:withRecords?2:0,totalPages:withRecords?1:0,content:withRecords?[
            {batchId:'fixture-new',createdAt:date,counts:{plans:1,mainlines:1,todos:2},planIds:[],routeIds:[]},
            {batchId:'fixture-old',createdAt:'2026-11-25T03:00:00Z',counts:{todos:19},planIds:[],routeIds:[]},
          ]:[],
        });
      case '/api/migrations/legacy/'+completed+'/recycling-preview':
        return response({importId:completed,fingerprint:'a'.repeat(64),alreadyIncluded:false,writeSupported:true,
          retainedPermanentMarkers:1,entries:[{type:'plan',legacyId:'合成待补项目',legacyParentId:'',deletedAt:date,action:'PARENT_SNAPSHOT',targetParentId:null,parentVersion:null}],notice:'模拟预检：待补一项。'});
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
  return {writes,reads,open,allowRestore:()=>{restoreError=false;},release:(failed=false)=>{historyFailed=failed;resolveHistory();}};
}
const tab=(page:Page,name:string)=>page.getByRole('tab',{name,exact:true});
test('PC settings appearance, keyboard tab sequence, profile and reload',async({page},info)=>{
  const f=await fixture(page);f.release();
  const ip=page.getByRole('checkbox',{name:'显示双灵视觉元素'});await ip.check();
  const simple=page.locator('.theme-preview[data-preview-theme="simple"]'),stars=page.locator('.theme-preview[data-preview-theme="stars"]');
  await expect(simple).toBeVisible();await expect(stars).toBeVisible();
  expect((await simple.boundingBox())!.height).toBeGreaterThanOrEqual(140);
  expect((await stars.boundingBox())!.height).toBeGreaterThanOrEqual(140);
  await expect(stars).toHaveCSS('background-color','rgb(244, 240, 250)');
  const simpleTint=await page.locator('html').evaluate(el=>getComputedStyle(el).getPropertyValue('--blue').trim().toLowerCase());
  await expect(simple.locator('.preview-current')).toHaveCSS('color',simpleTint==='#3659a8'?'rgb(54, 89, 168)':'rgb(0, 47, 167)');
  await page.screenshot({path:info.outputPath('settings-appearance.png')});
  await page.setViewportSize({width:430,height:800});
  await expect.poll(async()=>((await stars.boundingBox())?.y??0)>((await simple.boundingBox())?.y??0)).toBe(true);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('settings-narrow-appearance.png'),fullPage:true});
  await page.setViewportSize({width:1280,height:840});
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
  const restore=page.getByRole('region',{name:'最近恢复记录'}),legacy=page.locator('.pc-settings-legacy > summary');
  await expect(restore.getByText('正在读取恢复记录…')).toBeVisible();
  await expect(page.getByLabel('旧版备份文件')).toHaveCount(0);
  expect(f.reads.filter(r=>r.path==='/api/migrations/legacy')).toHaveLength(0);
  await legacy.focus();await legacy.press('Enter');
  const history=page.getByRole('region',{name:'迁移历史'});
  await expect(history.getByText('正在读取迁移历史…')).toBeVisible();
  await expect(history.getByText('还没有迁移记录。')).toHaveCount(0);
  await expect(page.getByText('正在读取已完成的批次…')).toBeVisible();
  f.release(true);await expect(history.getByRole('alert')).toHaveText('迁移历史暂时无法读取');
  await expect(history.getByText('还没有迁移记录。')).toHaveCount(0);
  f.release();await history.getByRole('button',{name:'重新读取历史'}).click();
  await expect(restore.getByText('还没有备份恢复记录。')).toBeVisible();
  await expect(history.getByText('还没有迁移记录。')).toBeVisible();
  const recycling=page.getByRole('region',{name:'补迁旧版回收站'});
  await expect(recycling.getByRole('alert')).toHaveText('迁移历史暂时无法读取');
  await expect(recycling.getByText('暂无已完成的旧版迁移批次。')).toHaveCount(0);
  await recycling.getByRole('button',{name:'重新读取批次'}).click();
  await expect(recycling.getByText('暂无已完成的旧版迁移批次。')).toBeVisible();
  await expect(page.getByRole('link',{name:'备份与恢复',exact:true})).toHaveAttribute('href','#/exports');
  const file=page.getByLabel('旧版备份文件'),execute=page.getByRole('button',{name:'确认迁移'});
  await file.focus();await expect(file).toBeFocused();await expect(execute).toBeDisabled();
  await file.setInputFiles({name:'synthetic-old.json',mimeType:'application/json',buffer:Buffer.from('{"synthetic":true}')});
  await expect(page.getByRole('heading',{name:'预检结果'})).toBeVisible();await expect(execute).toBeEnabled();
  await expect(page.getByText('合成预检提示')).toBeVisible();
  await legacy.press('Enter');await expect(file).toBeHidden();
  await legacy.press('Enter');await expect(file).toBeVisible();
  await tab(page,'账号与安全').click();await tab(page,'数据管理').click();
  await expect(file).toBeVisible();await expect(execute).toBeEnabled();
  expect(await file.evaluate(input=>(input as HTMLInputElement).files?.[0].name)).toBe('synthetic-old.json');
  expect(f.writes.map(r=>r.path)).toEqual(['/api/migrations/legacy/preview']);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('settings-narrow-migration.png')});
});

test('PC settings populated backup and legacy records stay independent and recycling is read-only until confirmation',async({page},info)=>{
  const f=await fixture(page,{withRecords:true,restoreError:true});
  await tab(page,'数据管理').click();
  const backup=page.getByRole('region',{name:'备份与回收'}),latest=page.getByRole('region',{name:'最近恢复记录'});
  const legacy=page.locator('.pc-settings-legacy > summary');
  await expect(backup.getByRole('link',{name:'打开编排工具'})).toHaveAttribute('href','#/organize');
  await expect(latest.getByText('正在读取恢复记录…')).toBeVisible();
  await legacy.click();f.release();
  await expect(latest.getByRole('alert')).toHaveText('恢复记录暂时无法读取');
  await expect(latest.getByText('还没有备份恢复记录。')).toHaveCount(0);
  const history=page.getByRole('region',{name:'迁移历史'});
  for(const status of ['已完成','已回滚','仅保存快照'])await expect(history.getByText(status,{exact:true})).toBeVisible();
  await expect(history.getByRole('button',{name:'回滚本批'})).toHaveCount(1);
  await expect(history.getByText(/回滚于/)).toBeVisible();
  f.allowRestore();await latest.getByRole('button',{name:'重新读取恢复记录'}).click();
  await expect(latest.locator('time')).toHaveAttribute('datetime',date);
  await expect(latest.getByText(/共 2 批/)).toBeVisible();
  await expect(latest.getByRole('listitem')).toHaveText(['周期计划 1','目标路线 1','今日待办 2']);
  await page.screenshot({path:info.outputPath('settings-populated.png'),fullPage:true});
  const recycling=page.getByRole('region',{name:'补迁旧版回收站'});
  const batch=recycling.getByRole('combobox',{name:/已完成批次/});
  await expect(batch.locator('option')).toHaveCount(2);
  await batch.selectOption(completed);await recycling.getByRole('button',{name:'只读预检'}).click();
  await expect(recycling.getByText('合成待补项目')).toBeVisible();
  await expect(recycling.getByRole('button',{name:'确认补迁回收站'})).toBeDisabled();
  await expect(recycling.getByText(/另保留 1 项/)).toBeVisible();
  await legacy.click();await legacy.click();
  await expect(recycling.getByText('合成待补项目')).toBeVisible();
  expect(f.reads.filter(r=>r.path.includes('/recycling-preview'))).toHaveLength(1);
  expect(f.writes).toHaveLength(0);
});
