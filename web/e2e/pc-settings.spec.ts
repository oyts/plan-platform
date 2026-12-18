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
async function fixture(page:Page,{withRecords=false,restoreError=false,securityCase=false,android=false}={}){
  let resolveHistory=()=>{},historyFailed=false;
  const waiting=new Promise<void>(resolve=>{resolveHistory=resolve;});
  const writes:Req[]=[],reads:Req[]=[];
  let anotherDevice=securityCase,emailChangePending=false;
  const profile=securityCase?{...owner,email:'long-address-for-layout-test-in-pc-settings@example.test',emailVerified:false}:owner;
  const changeStatus=()=>({enabled:securityCase,configured:securityCase,state:emailChangePending?'PENDING':'NONE',requestId:emailChangePending?'fixture-email-request':null,newEmail:emailChangePending?'replacement@example.test':null,oldVerified:false,newVerified:false,expiresAt:date,retryAfterSeconds:0});
  const response=(value:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(value)});
  await page.exposeBinding('syntheticSettingsApi',async(_,r:Req)=>{
    // The app shell may claim a reflection guide independently of this settings page.
    if(r.path==='/api/reflection/guides/claim')return response(null);
    if(r.method==='GET')reads.push(r);
    if(r.method!=='GET'&&!r.path.startsWith('/api/auth/refresh'))writes.push(r);
    switch(r.path){
      case '/api/auth/config':return response({registrationEnabled:false,invitationEnabled:true,todoEnabled:true});
      case '/api/health':return response({ok:true,service:'plan-platform-api',version:'0.1.30',apiVersion:1});
      case '/api/auth/refresh':return response({accessToken:'synthetic-settings-session',expiresInSeconds:3600,user:profile});
      case '/api/auth/me':return response(r.method==='PATCH'?{...profile,...JSON.parse(r.body??'{}')}:profile);
      case '/api/auth/sessions':return response([
        {id:'simulated-browser',createdAt:date,expiresAt:date,current:true},
        ...anotherDevice?[{id:'synthetic-other-device',createdAt:'2026-11-27T04:00:00Z',expiresAt:date,current:false}]:[],
      ]);
      case '/api/auth/sessions/synthetic-other-device':anotherDevice=false;return response(null,204);
      case '/api/auth/email-verification/status':return response({enabled:true,configured:true,verified:!securityCase,retryAfterSeconds:0});
      case '/api/auth/email-verification/request':return response(null,204);
      case '/api/auth/email-verification/confirm':return response(null,204);
      case '/api/auth/email-change/status':return response(changeStatus());
      case '/api/auth/email-change/request':emailChangePending=true;return response(changeStatus());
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
  await page.addInitScript(({server,owner,android})=>{
    const key=`plan-platform:ui:v1:${encodeURIComponent(server)}:${owner.id}`;
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({version:1,theme:'simple',showIp:false,chosen:true}));
    const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;syntheticSettingsApi:(r:Req)=>Promise<unknown>};
    const reply=async(command:string,args:{request:Req})=>command==='desktop_info'?{version:'0.1.30',serverUrl:server,updatesEnabled:false}:command==='desktop_request'?w.syntheticSettingsApi(args.request):command==='reminder_status'?{enabled:false}:null;
    if(android){Object.assign(w,{CapacitorCustomPlatform:{name:'android'},Capacitor:{PluginHeaders:[{name:'PlanNative',methods:[{name:'execute',rtype:'promise'}]}],nativePromise:async(_plugin:string,_method:string,payload:{command:string;args:{request:Req}})=>({value:await reply(payload.command,payload.args)})}});}
    else {w.isTauri=true;w.__TAURI_INTERNALS__={invoke:reply};}
  },{server,owner,android});
  const open=async()=>{await page.evaluate(()=>{location.hash='/settings';});await expect(page.getByRole('heading',{name:'设置',exact:true})).toBeVisible();};
  await page.goto('/#/');await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();await open();
  return {writes,reads,open,allowRestore:()=>{restoreError=false;},release:(failed=false)=>{historyFailed=failed;resolveHistory();}};
}
const tab=(page:Page,name:string)=>page.getByRole('tab',{name,exact:true});

test('Starbound settings surfaces preserve three sections and settings boundaries',async({page},info)=>{
 const f=await fixture(page,{withRecords:true});f.release();
 await expect(page.locator('.pc-settings--star')).toHaveCount(0);
 const simple=page.getByRole('radio',{name:/简约/}),stars=page.getByRole('radio',{name:/星下同路/});
 await simple.focus();await page.keyboard.press('ArrowRight');
 await expect(stars).toBeChecked();
 const root=page.locator('.pc-settings--star');
 await expect(root).toBeVisible();
 const tabAppearance=tab(page,'外观偏好');
 await expect(tabAppearance).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(tabAppearance).toHaveCSS('background-color','rgb(83, 52, 135)');
 await tabAppearance.hover();await expect(tabAppearance).toHaveCSS('background-color','rgb(67, 39, 111)');
 await expect(tabAppearance).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(root.locator('.appearance-choice:has(input:checked)')).toHaveCSS('background-color','rgb(238, 227, 247)');
 await expect(root.locator('[data-preview-theme=simple] .preview-current')).toHaveCSS('color','rgb(54, 89, 168)');
 await expect(root.locator('[data-preview-theme=stars] .preview-orbit')).toBeVisible();
 const pet=root.getByRole('switch',{name:'显示桌宠'});
 await expect(pet).toBeDisabled();await expect(pet).not.toBeChecked();
 await page.mouse.move(0,0);
 await page.screenshot({path:info.outputPath('star-settings-appearance-wide.png')});
 await tabAppearance.focus();await page.keyboard.press('ArrowRight');
 const securityTab=tab(page,'账号与安全');
 await expect(securityTab).toBeFocused();await expect(securityTab).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await expect(securityTab).toHaveCSS('color','rgb(255, 255, 255)');
 const security=root.getByRole('tabpanel',{name:'账号与安全'}), password=security.locator('summary').filter({hasText:'修改密码'});
 await expect(security.getByText('已验证',{exact:true})).toBeVisible();
 await expect(security.getByRole('button',{name:'退出当前设备'})).toHaveCSS('color','rgb(173, 40, 75)');
 await password.press('Enter');await expect(password).toBeFocused();
 await expect(security.getByLabel('确认新密码')).toBeVisible();
 await password.press('Enter');await expect(security.getByLabel('确认新密码')).toBeHidden();
 await page.setViewportSize({width:410,height:810});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('star-settings-security-410.png')});
 await securityTab.focus();await page.keyboard.press('End');
 await expect(tab(page,'数据管理')).toBeFocused();
 await expect(root.getByRole('link',{name:'备份与恢复',exact:true})).toHaveCSS('background-color','rgb(83, 52, 135)');
 const legacy=root.locator('.pc-settings-legacy>summary');
 await legacy.press('Enter');await expect(legacy).toBeFocused();
 await expect(root.getByRole('region',{name:'迁移历史'}).getByText('已完成',{exact:true})).toBeVisible();
 await expect(root.locator('.pc-migration-status[data-status=COMPLETED]')).toHaveCSS('color','rgb(37, 100, 81)');
 await page.screenshot({path:info.outputPath('star-settings-data-410.png')});
 expect(f.writes).toEqual([]);
});

test('Starbound settings surfaces do not activate in Android even after switching the theme',async({page})=>{
 const f=await fixture(page,{android:true});f.release();
 await page.getByRole('radio',{name:/星下同路/}).check();
 await expect(page.locator('html')).toHaveClass(/android-client/);
 await expect(page.locator('html')).toHaveAttribute('data-ui-theme','stars');
 await expect(page.locator('.pc-settings--star')).toHaveCount(0);
 expect(f.writes).toEqual([]);
});

test('legacy-layout appearance only chooses theme and remembers it on reopen',async({page})=>{
  const f=await fixture(page,{android:true});f.release();
  await expect(page.locator('html')).toHaveClass(/android-client/);
  const themes=page.getByRole('group',{name:'界面主题'});
  await expect(themes.getByRole('checkbox')).toHaveCount(0);
  await themes.getByRole('radio',{name:/星下同路/}).check();
  await expect(page.locator('html')).toHaveAttribute('data-ui-ip','on');
  await page.goto('/#/');await page.reload();
  await expect(page.getByRole('heading',{name:'今日控制台',exact:true})).toBeVisible();await f.open();
  await expect(themes.getByRole('radio',{name:/星下同路/})).toBeChecked();
  await expect(page.locator('.starbound-today-page')).toHaveCount(0);
});
test('PC settings appearance, keyboard tab sequence, profile and reload',async({page},info)=>{
  const f=await fixture(page);f.release();
  const retired=page.getByRole('checkbox',{name:/双灵|桌宠/});await expect(retired).toHaveCount(0);
  const simple=page.locator('.theme-preview[data-preview-theme="simple"]'),stars=page.locator('.theme-preview[data-preview-theme="stars"]');
  await expect(simple).toBeVisible();await expect(stars).toBeVisible();
  expect((await simple.boundingBox())!.height).toBeGreaterThanOrEqual(140);
  expect((await stars.boundingBox())!.height).toBeGreaterThanOrEqual(140);
  await expect(stars).toHaveCSS('background-color','rgb(244, 240, 250)');
  const simpleTint=await page.locator('html').evaluate(el=>getComputedStyle(el).getPropertyValue('--blue').trim().toLowerCase());
  await expect(simple.locator('.preview-current')).toHaveCSS('color',simpleTint==='#3659a8'?'rgb(54, 89, 168)':'rgb(0, 47, 167)');
  await expect(simple.locator('.preview-task-grid .preview-progress')).toHaveCount(3);
  await expect(simple.locator('img')).toHaveCount(0);
  await expect(stars.locator('.preview-orbit')).toBeVisible();
  await expect(stars.locator('.preview-task-grid .preview-progress')).toHaveCount(3);
  await expect(stars.locator('img')).toHaveCount(2);
  await expect.poll(()=>stars.locator('img').evaluateAll(images=>images.every(el=>(el as HTMLImageElement).naturalWidth>0))).toBe(true);
  await page.screenshot({path:info.outputPath('settings-appearance.png')});
  await page.setViewportSize({width:430,height:800});
  await expect.poll(async()=>((await stars.boundingBox())?.y??0)>((await simple.boundingBox())?.y??0)).toBe(true);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('settings-narrow-appearance.png'),fullPage:true});
  await page.setViewportSize({width:1280,height:840});
  await page.getByRole('radio',{name:/简约/}).focus();await page.keyboard.press('ArrowRight');
  await expect(page.locator('html')).toHaveAttribute('data-ui-theme','stars');await expect(page.locator('html')).toHaveAttribute('data-ui-ip','on');
  await page.getByRole('radio',{name:/简约/}).check();
  await expect(page.locator('html')).toHaveAttribute('data-ui-theme','simple');
  await page.goto('/#/');await page.reload();await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();await f.open();await expect(retired).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-ui-ip','off');
  await tab(page,'外观偏好').focus();
  await page.keyboard.press('ArrowRight');await expect(tab(page,'账号与安全')).toBeFocused();
  const security=page.getByRole('tabpanel',{name:'账号与安全'});
  await expect(security.getByRole('heading',{level:2})).toHaveText(['个人资料','登录与验证','邮箱验证','已登录设备']);
  await expect(security.locator('summary')).toHaveText(['更改登录邮箱','修改密码']);
  await expect(security.getByText('当前设备',{exact:true})).toBeVisible();
  await expect(security.locator('.panel-number')).toHaveCount(0);
  await security.getByLabel('显示名称').fill('合成更新名称');await security.getByRole('button',{name:'保存资料'}).click();
  await expect(page.getByText('个人资料已保存。')).toBeVisible();
  expect(f.writes.map(r=>[r.path,r.method])).toEqual([['/api/auth/me','PATCH']]);
  await page.screenshot({path:info.outputPath('settings-security.png')});
});

test('PC settings security groups actions and keeps confirmation and device revocation distinct in a narrow window',async({page},info)=>{
  const f=await fixture(page,{securityCase:true});f.release();
  await tab(page,'账号与安全').click();
  const profile=page.getByRole('region',{name:'个人资料'}),login=page.getByRole('region',{name:'登录与验证'}),devices=page.getByRole('region',{name:'已登录设备'});
  await expect(profile.getByRole('button',{name:'保存资料'})).toBeVisible();
  const bounds=async()=>Promise.all([profile,login,devices].map(async panel=>(await panel.boundingBox())!));
  for(const width of [1280,390]){
    await page.setViewportSize({width,height:840});const [a,b,c]=await bounds();
    expect(Math.abs(a.width-b.width)).toBeLessThanOrEqual(1);expect(Math.abs(a.width-c.width)).toBeLessThanOrEqual(1);
    expect(b.y).toBeGreaterThanOrEqual(a.y+a.height);expect(c.y).toBeGreaterThanOrEqual(b.y+b.height);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:info.outputPath(`settings-security-${width}.png`),fullPage:true});
  }
  const summary=(name:string)=>login.locator('summary').filter({hasText:name});
  const sendVerification=login.getByRole('button',{name:'发送验证邮件'});
  const sendChange=login.getByRole('button',{name:'发送两封验证邮件'});
  const update=login.getByRole('button',{name:'更新密码并退出'});
  await expect(sendVerification).toBeVisible();await expect(sendChange).toBeHidden();await expect(update).toBeHidden();
  await sendVerification.click();await expect(login.getByText(/发件服务器已接受验证邮件/)).toBeVisible();
  const change=summary('更改登录邮箱');await change.focus();await change.press('Enter');await expect(change).toBeFocused();await expect(sendChange).toBeVisible();
  const email=login.getByRole('region',{name:'更改登录邮箱'});
  await email.getByLabel('新邮箱',{exact:true}).fill('replacement@example.test');
  await email.getByLabel('再次输入新邮箱',{exact:true}).fill('replacement@example.test');
  await email.getByLabel('当前密码',{exact:true}).fill('SyntheticOnly123');
  await sendChange.click();await expect(email.getByText('等待邮件确认')).toHaveCount(2);
  await expect(email.getByRole('button',{name:'确认变更并退出全部设备'})).toBeDisabled();
  await change.press('Enter');await expect(sendChange).toBeHidden();
  const password=summary('修改密码');await password.focus();await password.press('Enter');await expect(password).toBeFocused();
  const passwordForm=password.locator('..').locator('form');
  await passwordForm.getByLabel('当前密码',{exact:true}).fill('SyntheticOnly123');
  await passwordForm.getByLabel('新密码',{exact:true}).fill('SyntheticNew123');
  await passwordForm.getByLabel('确认新密码',{exact:true}).fill('SyntheticOther123');
  await update.click();await expect(page.getByRole('alert')).toContainText('两次输入的新密码不一致');
  await expect(devices.getByRole('button',{name:'退出当前设备'})).toBeVisible();
  page.once('dialog',d=>d.dismiss());await devices.getByRole('button',{name:'退出全部设备',exact:true}).click();
  await devices.getByRole('button',{name:'退出这台设备',exact:true}).click();
  await expect(devices.getByText('其他设备',{exact:true})).toHaveCount(0);
  await expect(devices.getByText('当前设备',{exact:true})).toBeVisible();
  expect(f.writes.map(r=>[r.path,r.method])).toEqual([
    ['/api/auth/email-verification/request','POST'],['/api/auth/email-change/request','POST'],['/api/auth/sessions/synthetic-other-device','DELETE'],
  ]);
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
  const file=page.getByRole('button',{name:'选择旧版备份文件'}),input=page.locator('input[type=file][aria-label="选择旧版备份文件"]'),execute=page.getByRole('button',{name:'确认迁移'});
  await file.focus();await expect(file).toBeFocused();await expect(execute).toBeDisabled();
  const sample={name:'synthetic-old.json',mimeType:'application/json',buffer:Buffer.from('{"synthetic":true}')};
  const chooser=page.waitForEvent('filechooser');await file.press('Enter');await (await chooser).setFiles(sample);
  await expect(page.getByRole('heading',{name:'预检结果'})).toBeVisible();await expect(execute).toBeEnabled();
  await expect(page.getByText('合成预检提示')).toBeVisible();
  await legacy.press('Enter');await expect(file).toBeHidden();
  await legacy.press('Enter');await expect(file).toBeVisible();
  await tab(page,'账号与安全').click();await tab(page,'数据管理').click();
  await expect(file).toBeVisible();await expect(execute).toBeEnabled();
  await expect(page.getByText('synthetic-old.json',{exact:true})).toBeVisible();
  await input.setInputFiles(sample);
  await expect.poll(()=>f.writes.map(r=>r.path)).toEqual(Array(2).fill('/api/migrations/legacy/preview'));
  await page.evaluate(()=>{location.hash='/settings?tab=security';});await expect(tab(page,'账号与安全')).toHaveAttribute('aria-selected','true');
  await page.evaluate(()=>{location.hash='/settings?tab=unknown';});await expect(tab(page,'外观偏好')).toHaveAttribute('aria-selected','true');
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('settings-narrow-migration.png')});
});

test('PC consistency: email verification returns to the security tab by keyboard',async({page})=>{
 const f=await fixture(page);await page.evaluate(()=>{location.hash='/verify-email?token=synthetic-local-token';});
 await page.getByRole('button',{name:'确认验证'}).click();
 const back=page.getByRole('link',{name:'返回账号设置'});
 await expect(back).toHaveAttribute('href','#/settings?tab=security');
 await expect(back).toHaveCSS('text-decoration-line','none');await back.focus();await back.press('Enter');
 await expect(tab(page,'账号与安全')).toHaveAttribute('aria-selected','true');
 expect(f.writes.map(write=>write.path)).toEqual(['/api/auth/email-verification/confirm']);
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
  await batch.press('Enter');
  await expect(recycling.getByRole('option')).toHaveCount(2);
  await recycling.getByRole('option',{name:/示例 · 已完成批次/}).click();await recycling.getByRole('button',{name:'只读预检'}).click();
  await expect(recycling.getByText('合成待补项目')).toBeVisible();
  await expect(recycling.getByRole('button',{name:'确认补迁回收站'})).toBeDisabled();
  await expect(recycling.getByText(/另保留 1 项/)).toBeVisible();
  await legacy.click();await legacy.click();
  await expect(recycling.getByText('合成待补项目')).toBeVisible();
  expect(f.reads.filter(r=>r.path.includes('/recycling-preview'))).toHaveLength(1);
  expect(f.writes).toHaveLength(0);
});
