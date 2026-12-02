import {expect,test,type Page} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';

const origin='http://127.0.0.1:43297';
type Identity={email:string;password:string;id:string};
type Role='admin'|'member'|'secondAdmin';
const handles=['/access','/overview','/invitations','/ai/runtime','/operations/status','/feedback','/metrics/growth?from=2026-12-01&to=2026-12-01'] as const;
const destinations=[
  ['成员与邀请','/admin/members'],['反馈处理','/admin/feedback'],
  ['AI资源与用量','/admin/ai'],['运行与安全','/admin/operations'],
] as const;
const locate=(page:Page,path:string)=>page.evaluate(dest=>{location.hash=dest;},path);
const entries=(page:Page)=>page.getByRole('navigation',{name:'管理导航'});
const actions=(page:Page)=>page.getByRole('region',{name:'当前事项'});
const summary=(page:Page)=>page.getByRole('region',{name:'当前概况'});

async function setup(page:Page,role:Role,theme='simple') {
 const file=process.env.PLAN_ADMIN_HOME_FIXTURE;
 if(!file)throw Error('An isolated admin fixture is required');
 const who=(JSON.parse(await readFile(file,'utf8')) as Record<Role,Identity>)[role];
 const state={headers:{} as Record<string,string>,loginStatus:0,requests:[] as {path:string;status:number}[],
  overviewFailure:false,hold:null as Promise<void>|null};
 await page.exposeBinding('adminHomeBridge',async(_source,command:string,args:{request?:{path:string;method:string;query?:string;headers:Record<string,string>;body?:string}})=>{
   if(command==='desktop_info')return {serverUrl:origin,version:'0.1.30',updatesEnabled:false};
   if(command==='reminder_status')return {enabled:false};
   if(command!=='desktop_request')return null;
   const req=args.request!;
   if(!req.path.startsWith('/api/')||new URL(req.path,origin).origin!==origin)throw Error('Unexpected fixture route');
   if(req.path==='/api/admin/overview'){
     if(state.hold)await state.hold;
     if(state.overviewFailure)return {status:503,headers:{'content-type':'application/json'},body:'{"message":"合成服务暂不可用"}'};
   }
   const response=await page.request.fetch(origin+req.path+(req.query?'?'+req.query:''),{
     method:req.method,headers:req.headers,data:req.body??undefined,timeout:10000,
   });
   const status=response.status(),body=await response.text();
   state.requests.push({path:req.path,status});
   if(req.path==='/api/auth/login'&&status===200){
     state.loginStatus=status;
     state.headers={Authorization:'Bearer '+JSON.parse(body).accessToken};
   }
   return {status,headers:response.headers(),body};
 });
 await page.addInitScript(({id,origin,theme})=>{
   localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(origin)}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
   localStorage.setItem('plan-platform:release-highlights-seen',JSON.stringify([JSON.stringify(['native','0.1.30',''])]));
   const win=window as unknown as {adminHomeBridge:(cmd:string,args:unknown)=>unknown};
   Object.assign(win,{isTauri:true,__TAURI_INTERNALS__:{invoke:(cmd:string,args:unknown)=>win.adminHomeBridge(cmd,args)}});
 },{id:who.id,origin,theme});
 await page.goto('/#/login');
 await page.getByLabel('邮箱',{exact:true}).fill(who.email,{timeout:10000});
 await page.getByLabel('密码',{exact:true}).fill(who.password,{timeout:10000});
 await page.getByRole('button',{name:'登录',exact:true}).click();
 await expect.poll(()=>state.loginStatus).toBe(200);
 await expect(page.getByRole('button',{name:'更多',exact:true})).toBeVisible();
 async function api(path:string){
  return page.request.get(origin+'/api/admin'+path,{headers:state.headers,timeout:10000});
 }
 return {live:state,api};
}

test('real administrator sees the desktop overview, live data, and four working shortcuts',async({page},info)=>{
 const f=await setup(page,'admin');
 await page.getByRole('button',{name:'更多',exact:true}).click();
 await page.getByRole('link',{name:'管理中心',exact:true}).click();
 await expect(page).toHaveURL(/#\/admin$/);
 await expect(page.getByRole('heading',{name:'管理总览',exact:true})).toBeVisible();
 const reply=await f.api('/overview');expect(reply.status()).toBe(200);
 expect(reply.headers()['cache-control']).toContain('no-store');
 const data=await reply.json();
 await expect(summary(page).locator('dd')).toHaveText([
  data.members,data.enabledMembers,data.activeInvitations,data.queuedAi,data.runningAi,data.openFeedback,
 ].map(String));
 expect(data.members).toBe(3);expect(data.queuedAi).toBe(0);expect(data.openFeedback).toBe(0);
 await expect(summary(page).locator('time')).toHaveAttribute('datetime',/T/);
 const growth=page.getByRole('region',{name:'注册增长与官网访问'});
 await expect(growth.getByText(/累计注册账号/)).toBeVisible();
 const entryBounds=(await actions(page).boundingBox())!,growthBounds=(await growth.boundingBox())!;
 expect(entryBounds.y+entryBounds.height).toBeLessThan(growthBounds.y);
 await expect(actions(page).getByText(/当前没有待处理反馈/)).toBeVisible();
 await expect(actions(page).getByRole('link')).toHaveCount(0);
 await expect(entries(page).getByRole('link')).toHaveCount(5);
 const [preset,dateInput]=await Promise.all([growth.getByRole('button',{name:'近7日'}).boundingBox(),growth.getByLabel('指标开始日期').boundingBox()]);
 expect(Math.abs(preset!.y+preset!.height-dateInput!.y-dateInput!.height)).toBeLessThan(3);
 for(const [label,path] of destinations)await expect(entries(page).getByRole('link',{name:new RegExp('^'+label)})).toHaveAttribute('href','#'+path);
 await expect(entries(page).getByRole('link').last()).toBeInViewport({ratio:1});
 await page.screenshot({path:info.outputPath('admin-home-wide.png')});
 for(const [label,path] of destinations){
  const focus=entries(page).getByRole('link',{name:new RegExp('^'+label)});
  await focus.focus();await focus.press('Enter');
  await expect(page.getByRole('heading',{name:label,exact:true})).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#'+path);
  const home=page.getByRole('navigation',{name:'管理导航'}).getByRole('link',{name:/^管理总览/});
  await home.click();await expect(page).toHaveURL(/#\/admin$/);await expect(summary(page)).toBeVisible();
 }
 await page.setViewportSize({width:410,height:730});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 for(const link of await entries(page).getByRole('link').all())await expect(link).toBeInViewport({ratio:1});
 await page.screenshot({path:info.outputPath('admin-home-narrow.png'),fullPage:true});
 const codes=Object.fromEntries(await Promise.all(handles.map(async path=>[path,(await f.api(path)).status()])));
 expect(Object.values(codes)).toEqual(handles.map(()=>200));
 await writeFile(info.outputPath('real-admin-permissions.json'),JSON.stringify({login:200,viaMenu:true,statuses:codes}));
});

test('real member gets no management shortcut, direct routes or admin API access',async({page},info)=>{
 const f=await setup(page,'member');
 await page.getByRole('button',{name:'更多',exact:true}).click();
 await expect(page.getByRole('link',{name:'管理中心',exact:true})).toHaveCount(0);
 await page.keyboard.press('Escape');
 for(const path of ['/admin',...destinations.map(d=>d[1])]){
   await page.goto('/#'+path);
   await expect(page.getByRole('heading',{name:'管理中心暂不可访问',exact:true})).toBeVisible();
   await expect(page.getByRole('navigation',{name:'管理导航'})).toHaveCount(0);
   await expect(actions(page)).toHaveCount(0);
 }
 const codes=Object.fromEntries(await Promise.all(handles.map(async path=>[path,(await f.api(path)).status()])));
 expect(Object.values(codes)).toEqual(handles.map(()=>403));
 expect(f.live.requests.filter(req=>req.path==='/api/admin/access').some(req=>req.status===403)).toBe(true);
 expect(f.live.requests.some(req=>req.path==='/api/admin/overview')).toBe(false);
 await writeFile(info.outputPath('real-member-permissions.json'),JSON.stringify({login:200,roleGate:403,visibleShortcut:false,checkedRoutes:5,statuses:codes}));
});

test('summary loading and offline failure stay distinct and retry independently of growth',async({page})=>{
 const f=await setup(page,'admin');
 let release!:()=>void;f.live.hold=new Promise<void>(resolve=>{release=resolve;});f.live.overviewFailure=true;
 await locate(page,'/admin');
 await expect(summary(page).getByText('正在读取管理摘要…')).toBeVisible();
 await expect(summary(page).locator('dd')).toHaveCount(0);
 await expect(entries(page).getByRole('link')).toHaveCount(5);
 await expect(actions(page)).toHaveCount(0);
 await expect(page.getByRole('region',{name:'注册增长与官网访问'}).getByText(/累计注册账号/)).toBeVisible();
 release();f.live.hold=null;
 await expect(summary(page).getByRole('alert')).toContainText('合成服务暂不可用');
 await expect(summary(page).locator('dd')).toHaveCount(0);
 f.live.overviewFailure=false;
 await page.getByRole('button',{name:'重新读取总览'}).press('Enter');
 await expect(summary(page).locator('time')).toBeVisible();
 await expect(summary(page).locator('dd').first()).toHaveText('3');
 const before=f.live.requests.filter(req=>req.path==='/api/admin/overview').length;
 await page.getByRole('button',{name:'刷新总览'}).click();
 await expect.poll(()=>f.live.requests.filter(req=>req.path==='/api/admin/overview').length).toBe(before+1);
});

test('star theme retains its original admin overview and entry order',async({page})=>{
 await setup(page,'admin','stars');await locate(page,'/admin');
 await expect(page.getByRole('heading',{name:'管理总览',exact:true})).toBeVisible();
 await expect(page.locator('.pc-admin-home')).toHaveCount(0);
 await expect(page.locator('.admin-entries a')).toHaveCount(4);
 await expect(page.locator('.admin-metrics dd').first()).toHaveText('3');
});

test('real feedback pages five rows, preserves a reply on 409 and reads the latest version before retry',async({page,context},info)=>{
 const admin=await setup(page,'admin');
 const baseURL=new URL(page.url()).origin;
 const memberPage=await context.browser()!.newPage({baseURL});
 const secondPage=await context.browser()!.newPage({baseURL});
 try{
  const member=await setup(memberPage,'member');
  const second=await setup(secondPage,'secondAdmin');
  for(let i=1;i<=7;i++){
   const response=await memberPage.request.post(origin+'/api/feedback',{headers:member.live.headers,data:{
     operationKey:crypto.randomUUID(),category:'USABILITY',title:`合成反馈 ${i}`,steps:'打开合成列表并选中一条。',
     expectedResult:'显示反馈详情。',actualResult:'窗口没有变化。',
     diagnostic:{schemaVersion:1,clientVersion:'0.1.30',platform:'WINDOWS',occurredAt:new Date().toISOString(),errorKind:'NONE',queueCount:0,conflictCount:0},
   }});
   expect(response.status()).toBe(201);
  }
  await locate(page,'/admin');
  const show=actions(page).getByRole('link',{name:/处理反馈.*7 条/});
  await expect(show).toBeVisible();await show.press('Enter');await expect(page).toHaveURL(/#\/admin\/feedback$/);
  const list=page.getByRole('region',{name:'反馈列表'});
  const rows=list.locator('[data-feedback-item]'),pager=list.getByRole('group',{name:'反馈记录分页'});
  await expect(rows).toHaveCount(5);
  await page.setViewportSize({width:1282,height:891});
  const [layout,inbox]=await Promise.all([page.locator('.pc-admin-feedback .feedback-layout').boundingBox(),list.boundingBox()]);
  expect(layout!.width).toBeGreaterThan(950);
  expect(Math.abs(layout!.width-inbox!.width)).toBeLessThan(1);
  await page.screenshot({path:info.outputPath('admin-feedback-full-width.png')});
  await expect(pager).toContainText('第 1 / 2 页');await pager.getByRole('button',{name:'下一页'}).press('Enter');
  await expect(rows).toHaveCount(2);
  await expect(pager).toContainText('第 2 / 2 页');
  await list.getByRole('combobox',{name:'处理状态'}).click();
  await page.getByRole('option',{name:'待处理',exact:true}).click();
  await expect(rows).toHaveCount(5);await expect(pager).toContainText('第 1 / 2 页');
  const id=(await rows.first().getAttribute('data-feedback-item'))!;
  await rows.first().press('Enter');
  const sheet=page.getByRole('dialog',{name:'处理反馈'});
  await expect(sheet.getByRole('heading',{name:'用户报告'})).toBeVisible();
  await expect(sheet.getByRole('heading',{name:'更新状态与回复'})).toBeVisible();
  await expect(sheet.getByText('窗口没有变化。',{exact:true})).toBeVisible();
  const diag=sheet.locator('summary').filter({hasText:'已提交的诊断摘要'});
  await expect(sheet.getByText(/"clientVersion"/)).toBeHidden();
  await diag.press('Enter');await expect(sheet.getByText(/"clientVersion"/)).toBeVisible();
  const draft=sheet.getByRole('textbox',{name:'处理说明'});
  const save=sheet.getByRole('button',{name:'保存处理记录'});
  async function choose(name:string){
   await sheet.getByRole('combobox',{name:'更新状态'}).click();
   await sheet.getByRole('option',{name,exact:true}).click();
  }
  await choose('已解决');await expect(save).toBeDisabled();
  await draft.fill('合成管理员输入，应在冲突后保留。');
  const latest=await admin.api('/feedback/'+id);
  expect(latest.status()).toBe(200);
  expect((await secondPage.request.put(origin+'/api/admin/feedback/'+id,{headers:second.live.headers,data:{
    status:'IN_PROGRESS',body:'另一位合成管理员已开始处理。',version:(await latest.json()).ticket.version,
  }})).status()).toBe(200);
  await save.click();
  await expect(sheet.getByRole('alert')).toContainText('当前文字仍保留');
  await expect(draft).toHaveValue('合成管理员输入，应在冲突后保留。');await expect(save).toBeDisabled();
  await sheet.getByRole('button',{name:'读取最新记录（保留输入）'}).click();
  await expect(sheet.getByRole('status').filter({hasText:'处理说明已保留'})).toBeVisible();
  await expect(sheet.getByText('另一位合成管理员已开始处理。')).toBeVisible();
  await expect(draft).toHaveValue('合成管理员输入，应在冲突后保留。');
  await choose('已解决');await save.click();
  await expect(sheet.getByText('处理记录已保存。')).toBeVisible();
  await expect(sheet.getByText('合成管理员输入，应在冲突后保留。')).toBeVisible();
  await page.setViewportSize({width:410,height:730});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('admin-feedback-detail-narrow.png')});
  await page.keyboard.press('Escape');await expect(sheet).toBeHidden();await expect(list.getByRole('heading',{name:'反馈列表'})).toBeFocused();
  await expect(rows).toHaveCount(5);await expect(list.getByText('共 6 条')).toBeVisible();
  await page.screenshot({path:info.outputPath('admin-feedback-list.png'),fullPage:true});
  const states=admin.live.requests.filter(item=>item.path==='/api/admin/feedback/'+id).map(item=>item.status);
  expect(states).toContain(409);
  await writeFile(info.outputPath('real-feedback-handling.json'),JSON.stringify({created:7,pageSize:5,scope:'isolated',conflict:409,replyRetained:true,finalStatus:'RESOLVED'}));
 }finally{await memberPage.close();await secondPage.close();}
});
