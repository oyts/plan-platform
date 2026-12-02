import {expect,test,type Page} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

const origin='http://127.0.0.1:43297';
type Identity={email:string;password:string;id:string};
type Role='admin'|'member'|'secondAdmin';
const handles=['/access','/overview','/invitations','/governance/members','/governance/audit','/ai/runtime','/operations/status','/feedback','/metrics/growth?from=2026-12-01&to=2026-12-01'] as const;
const destinations=[
  ['成员与邀请','/admin/members'],['反馈处理','/admin/feedback'],
  ['AI资源与用量','/admin/ai'],['运行与安全','/admin/operations'],
] as const;
const locate=(page:Page,path:string)=>page.evaluate(dest=>{location.hash=dest;},path);
const entries=(page:Page)=>page.getByRole('navigation',{name:'管理导航'});
const actions=(page:Page)=>page.getByRole('region',{name:'当前事项'});
const summary=(page:Page)=>page.getByRole('region',{name:'当前概况'});
const dayOffset=(day:string,delta:number)=>new Date(Date.parse(day)+delta*86400000).toISOString().slice(0,10);
function syntheticMetrics(path:string,q:{from:string;to:string}){
 const days=Array.from({length:Math.round((Date.parse(q.to)-Date.parse(q.from))/86400000)+1},(_,i)=>({date:dayOffset(q.from,i),registered:i%3===0?0:2}));
 const common={...q,observedAt:'2026-12-01T16:15:00Z'};
 if(path.endsWith('/growth'))return {...common,timezone:'Asia/Shanghai',totalRegistered:200,disabled:1,registeredInRange:days.reduce((n,d)=>n+d.registered,0),days,meaning:'真实契约合成注册口径'};
 const samples=days.filter((_,i)=>i%3!==1).map((d,i)=>({date:d.date,pv:i===0?0:4,dailyVisitors:i===0?0:2,withoutVisitorEstimate:0}));
 return {...common,enabled:true,days:samples,pv:samples.reduce((n,d)=>n+d.pv,0),dailyVisitorSum:samples.reduce((n,d)=>n+d.dailyVisitors,0),withoutVisitorEstimate:0,visitorMeaning:'真实契约合成访客口径'};
}

async function setup(page:Page,role:Role,theme='simple',useMetricsFixture=false) {
 const file=process.env.PLAN_ADMIN_HOME_FIXTURE;
 if(!file)throw Error('An isolated admin fixture is required');
 const who=(JSON.parse(await readFile(file,'utf8')) as Record<Role,Identity>)[role];
 const state={headers:{} as Record<string,string>,loginStatus:0,requests:[] as {path:string;status:number}[],
  overviewFailure:false,hold:null as Promise<void>|null,metricsFailure:false,metricQueries:[] as {path:string;from:string;to:string}[],
  invitationRows:null as Record<string,unknown>[]|null,invitationReadFailure:false,loseCreateReplyOnce:false,createBodies:[] as unknown[],
  governanceFailure:false};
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
   if(role==='admin'&&req.path==='/api/admin/invitations'&&req.method==='GET'){
     if(state.invitationReadFailure)return {status:503,headers:{'content-type':'application/json'},body:'{"message":"合成邀请暂不可用"}'};
     if(state.invitationRows)return {status:200,headers:{'content-type':'application/json'},body:JSON.stringify(state.invitationRows)};
   }
   if(state.governanceFailure&&req.path==='/api/admin/governance/members'&&req.method==='GET')
     return {status:503,headers:{'content-type':'application/json'},body:'{"message":"合成成员读取暂不可用"}'};
   if(useMetricsFixture&&role==='admin'&&(req.path==='/api/admin/metrics/growth'||req.path==='/api/admin/metrics/website')){
     const query=new URLSearchParams(req.query??'');
     const dates={from:query.get('from')??'',to:query.get('to')??''};
     state.metricQueries.push({path:req.path,...dates});
     const {from,to}=dates,today='2026-12-02';
     const invalid=!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to||from<dayOffset(today,-89)||to>today;
     const data=invalid?{message:'合成范围无效'}:state.metricsFailure?{message:'合成统计暂不可用'}:syntheticMetrics(req.path,dates);
     return {status:invalid?400:state.metricsFailure?503:200,headers:{'content-type':'application/json'},body:JSON.stringify(data)};
   }
   const response=await page.request.fetch(origin+req.path+(req.query?'?'+req.query:''),{
     method:req.method,headers:req.headers,data:req.body??undefined,timeout:10000,
   });
   const status=response.status(),body=await response.text();
   state.requests.push({path:req.path,status});
   if(req.path==='/api/admin/invitations'&&req.method==='POST'){
     state.createBodies.push(JSON.parse(req.body??'{}'));
     if(state.loseCreateReplyOnce&&status===201){state.loseCreateReplyOnce=false;return {status:503,headers:{'content-type':'application/json'},body:'{"message":"测试：首次响应丢失"}'};}
   }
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

test('members: dense invitation list, all statuses, read retry, re-invite draft and narrow layout',async({page},info)=>{
 const f=await setup(page,'admin');
 const update=(offset:number)=>new Date(Date.now()+offset).toISOString();
 f.live.invitationRows=Array.from({length:15},(_,i)=>({
   id:'example-'+i,email:'review-'+String(i+1).padStart(2,'0')+'@example.test',createdBy:'合成管理员',
   expiresAt:update(i%4===2?-86400000:86400000),revokedAt:i%4===3?update(-5000):null,acceptedAt:i%4===1?update(-5000):null,
   deliveryStatus:i%2===0?'SENT':'FALLBACK',retryAt:i===0?update(60000):null,
 }));
 f.live.invitationReadFailure=true;
 await locate(page,'/admin/members');
 const ledger=page.getByRole('region',{name:'最近邀请记录'});
 await expect(ledger.getByRole('alert')).toContainText('读取邀请失败');
 await expect(ledger.getByText('还没有邀请记录。')).toHaveCount(0);
 f.live.invitationReadFailure=false;
 await ledger.getByRole('button',{name:'重试读取邀请'}).click();
 const list=ledger.getByRole('list',{name:'邀请列表'});
 await expect(list.getByRole('listitem')).toHaveCount(6);
 for(const label of ['有效','已接受','已过期','已撤销'])await expect(list.getByText(label,{exact:true}).first()).toBeVisible();
 await expect(list.locator('.plan-tag-pill[style]')).toHaveCount(6);
 await expect(list.getByRole('button',{name:'重新邀请 review-01@example.test'})).toBeDisabled();
 const renew=list.getByRole('button',{name:'重新邀请 review-03@example.test'});
 await renew.click();
 await expect(page.getByRole('dialog').getByLabel('受邀邮箱')).toHaveValue('review-03@example.test');
 await expect(page.getByRole('dialog').getByText(/旧链接会失效/)).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(renew).toBeFocused();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 const next=ledger.getByRole('button',{name:'下一页'});
 await next.click();await expect(list.getByText('review-07@example.test')).toBeVisible();
 await next.click();await expect(list.getByRole('listitem')).toHaveCount(3);await expect(next).toBeDisabled();
 const filter=ledger.getByRole('combobox',{name:'邀请状态'});
 await filter.click();await page.getByRole('option',{name:'已接受'}).click();
 await expect(list.getByRole('listitem')).toHaveCount(4);
 await expect(list.getByText('review-02@example.test')).toBeVisible();
 await expect(list.getByRole('button',{name:/重新邀请/})).toHaveCount(0);
 await filter.click();await page.getByRole('option',{name:'全部状态'}).click();
 await expect(list.getByText('review-01@example.test')).toBeVisible();
 await expect(page.getByLabel('一次性注册链接')).toBeHidden();
 await page.getByRole('heading',{name:'成员与邀请',exact:true}).click();
 await page.screenshot({path:info.outputPath('admin-members-invitations-wide.png'),fullPage:true});
 await page.setViewportSize({width:410,height:740});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await expect(ledger.getByRole('button',{name:'下一页'})).toBeVisible();
 await expect(page.getByRole('navigation',{name:'成员与邀请功能'}).getByRole('button')).toHaveCount(3);
});

test('members: real invitation retry and revoke, member confirmation and audit history',async({page},info)=>{
 const f=await setup(page,'admin');
 await locate(page,'/admin/members');
 await page.getByRole('button',{name:'创建邀请',exact:true}).click();
 const sheet=page.getByRole('dialog'),email='invite-ui-'+randomUUID()+'@example.test';
 await expect(sheet.getByLabel('受邀邮箱')).toBeFocused();
 await sheet.getByLabel('受邀邮箱').fill(email);
 f.live.loseCreateReplyOnce=true;
 await sheet.getByRole('button',{name:'创建邀请',exact:true}).click();
 await expect(sheet.getByRole('alert')).toContainText('原请求编号保留');
 await expect(sheet.getByLabel('受邀邮箱')).toBeDisabled();
 await sheet.getByRole('button',{name:'按原编号重试'}).click();
 await expect(sheet.getByRole('status')).toContainText('未再次发信');
 expect(f.live.createBodies[0]).toEqual(f.live.createBodies[1]);
 await expect(sheet.getByLabel('一次性注册链接')).toHaveCount(0);
 await sheet.getByRole('button',{name:'关闭',exact:true}).click();
 const row=page.getByRole('listitem').filter({hasText:email});
 await expect(row.getByRole('button',{name:'重新邀请 '+email})).toBeDisabled();
 const revoke=row.getByRole('button',{name:/^撤销/});
 await revoke.click();await page.getByRole('dialog',{name:'撤销邀请'}).getByRole('button',{name:'取消'}).click();
 await expect(revoke).toBeFocused();await expect(row.getByText('有效',{exact:true})).toBeVisible();
 await revoke.click();await page.getByRole('dialog',{name:'撤销邀请'}).getByRole('button',{name:'撤销邀请'}).click();
 await expect(row.getByText('已撤销',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'创建邀请',exact:true}).click();
 await sheet.getByLabel('受邀邮箱').fill('new-invite-'+randomUUID()+'@example.test');
 await sheet.getByRole('button',{name:'创建邀请',exact:true}).click();
 await expect(sheet.getByLabel('一次性注册链接')).not.toHaveValue('');
 await sheet.getByRole('button',{name:'关闭',exact:true}).click();
 expect((await (await f.api('/invitations')).json()).every((inv:{registrationUrl?:string|null})=>!inv.registrationUrl)).toBe(true);
 await page.getByRole('button',{name:'成员状态',exact:true}).click();
 await expect(page.getByRole('heading',{name:'成员停用与恢复'})).toBeVisible();
 await page.getByRole('button',{name:'停用成员',exact:true}).click();
 const confirm=page.getByRole('dialog',{name:'确认成员状态变更'});
 await expect(confirm.getByRole('button',{name:'确认变更成员状态'})).toBeDisabled();
 await confirm.getByLabel('变更原因').fill('合成界面验收');
 await confirm.getByRole('checkbox').check();
 await confirm.getByRole('button',{name:'确认变更成员状态'}).click();
 await expect(page.getByRole('button',{name:'恢复成员',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'操作记录',exact:true}).click();
 await expect(page.getByRole('heading',{name:'成员状态操作记录'})).toBeVisible();
 await expect(page.getByText('合成界面验收')).toBeVisible();
 await writeFile(info.outputPath('real-invite-governance.json'),JSON.stringify({sameRequest:true,replayRedacted:true,revoked:true,oneTimeLink:true,reloadRedactsLinks:true,memberAudit:true}));
 await page.getByRole('button',{name:'成员状态',exact:true}).click();
 await page.getByRole('button',{name:'恢复成员',exact:true}).click();
 await confirm.getByLabel('变更原因').fill('恢复合成验收账号');
 await confirm.getByRole('checkbox').check();
 await confirm.getByRole('button',{name:'确认变更成员状态'}).click();
 await expect(page.getByRole('button',{name:'停用成员',exact:true})).toBeVisible();
});

test('members: star theme keeps embedded governance and operations keeps its own navigation',async({page})=>{
 await setup(page,'secondAdmin','stars');await locate(page,'/admin/members');
 await expect(page.getByRole('heading',{name:'成员状态与审计'})).toBeVisible();
 await expect(page.getByRole('navigation',{name:'成员与邀请功能'})).toHaveCount(0);
 await locate(page,'/admin/operations');await expect(page.getByRole('navigation',{name:'治理功能'}).getByRole('button',{name:'保留预览'})).toBeVisible();
});

test('members: real filtered governance pages, search, failure retry and audit',async({page},info)=>{
 await page.setViewportSize({width:1282,height:891});
 const f=await setup(page,'admin');
 for(let i=1;i<=8;i++){
   const account=await page.request.post(origin+'/api/auth/register',{data:{email:`review-member-${i}@example.test`,password:'Synthetic-Browser-Only-123!',displayName:`合成验收成员 ${i}`}});
   expect(account.status()).toBe(201);
   const {user}=await account.json();
   const result=await page.request.put(origin+'/api/admin/governance/members/'+user.id,{headers:f.live.headers,data:{enabled:false,version:0,reason:i===8?'合成长原因 '+('audit'.repeat(55)):`合成停用原因 ${i}`}});
   expect(result.status()).toBe(200);
   if(i===8)expect((await page.request.put(origin+'/api/admin/governance/members/'+user.id,{headers:f.live.headers,data:{enabled:true,version:(await result.json()).version,reason:'合成恢复原因'}})).status()).toBe(200);
 }
 await locate(page,'/admin/members');
 const invites=page.getByRole('region',{name:'最近邀请记录'});
 await expect(invites).toBeVisible();
 const inviteBounds=(await invites.boundingBox())!;
 const geometry:Record<string,{x:number;width:number;bottomDelta:number}>={};
 const verifyWide=async(panel:typeof invites,key:string,controls:typeof invites[])=>{
   const box=(await panel.boundingBox())!;
   const controlBoxes=await Promise.all(controls.map(control=>control.boundingBox()));
   const bases=controlBoxes.map(box=>box!.y+box!.height);
   const bottomDelta=Math.max(...bases)-Math.min(...bases);
   expect(Math.abs(box.x-inviteBounds.x)).toBeLessThanOrEqual(2);
   expect(Math.abs(box.width-inviteBounds.width)).toBeLessThanOrEqual(2);
   expect(box.width).toBeGreaterThan(900);
   expect(bottomDelta,JSON.stringify(controlBoxes)).toBeLessThanOrEqual(2);
   geometry[key]={x:box.x,width:box.width,bottomDelta};
 };
 await page.getByRole('button',{name:'成员状态',exact:true}).click();
 const members=page.getByRole('region',{name:'成员停用与恢复'}),rows=members.getByRole('listitem');
 const choose=async(label:string,option:string)=>{await page.getByRole('combobox',{name:label}).click();await page.getByRole('option',{name:option,exact:true}).click();};
 await choose('成员登录状态','停用');await expect(members.getByText('共 7 人')).toBeVisible();
 await expect(rows).toHaveCount(6);
 await expect(members.locator('.governance-columns')).toHaveText('成员资料角色状态操作');
 await verifyWide(members,'members',[members.getByLabel('搜索成员'),members.getByRole('combobox',{name:'成员登录状态'}),members.getByRole('button',{name:'查询成员'}),members.getByRole('button',{name:'下一页'})]);
 await page.screenshot({path:info.outputPath('admin-member-status.png')});
 const next=members.getByRole('button',{name:'下一页'});
 f.live.governanceFailure=true;await next.click();await expect(members.getByRole('alert')).toContainText('读取失败');
 await expect(rows).toHaveCount(0);
 f.live.governanceFailure=false;await members.getByRole('button',{name:'重试读取'}).click();
 await expect(members.getByText('2 / 2 页')).toBeVisible();await expect(rows).toHaveCount(1);await expect(next).toBeDisabled();
 await members.getByLabel('搜索成员').fill('review-member-8@example.test');
 await members.getByRole('button',{name:'查询成员'}).click();await expect(members.getByText('没有符合条件的成员。')).toBeVisible();
 await choose('成员登录状态','启用');await expect(rows).toHaveCount(1);
 await expect(rows.first()).toContainText('合成验收成员 8');
 await page.getByRole('button',{name:'操作记录',exact:true}).click();
 const audit=page.getByRole('region',{name:'成员状态操作记录'}),records=audit.getByRole('listitem');
 const auditCount=(await (await f.api('/governance/audit?action=DISABLE')).json()).totalElements;
 await choose('操作类型','停用');await expect(audit.getByText(`共 ${auditCount} 条`)).toBeVisible();await expect(records).toHaveCount(6);
 await expect(audit.locator('.governance-columns')).toHaveText('动作／时间原因／账号编号');
 await verifyWide(audit,'audit',[audit.getByRole('combobox',{name:'操作类型'}),audit.getByRole('button',{name:'下一页'})]);
 await page.screenshot({path:info.outputPath('admin-member-audit.png')});
 await audit.getByRole('button',{name:'下一页'}).click();await expect(audit.getByText('2 / 2 页')).toBeVisible();
 await choose('操作类型','恢复');await expect(records.first().getByText('合成恢复原因')).toBeVisible();
 await expect(audit.getByRole('button',{name:'上一页'})).toHaveCount(0);
 await page.setViewportSize({width:410,height:740});
 await choose('操作类型','停用');
 await expect(records.first().getByText(/^合成长原因/)).toBeVisible();
 await expect(audit.locator('.governance-columns')).toBeHidden();
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('admin-member-audit-narrow.png'),fullPage:true});
 await page.getByRole('button',{name:'成员状态',exact:true}).click();
 await expect(rows.first()).toContainText('合成验收成员 8');
 await expect(members.locator('.governance-columns')).toBeHidden();
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await writeFile(info.outputPath('governance-layout-geometry.json'),JSON.stringify({viewport:1282,invite:{x:inviteBounds.x,width:inviteBounds.width},...geometry,narrow:410}));
});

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
 expect(data.members).toBeGreaterThanOrEqual(3);expect(data.queuedAi).toBe(0);expect(data.openFeedback).toBe(0);
 await expect(summary(page).locator('time')).toHaveAttribute('datetime',/T/);
 const growth=page.getByRole('region',{name:'注册增长与官网访问'});
 await expect(growth.getByText(/累计注册账号/)).toBeVisible();
 const entryBounds=(await actions(page).boundingBox())!,growthBounds=(await growth.boundingBox())!;
 expect(entryBounds.y+entryBounds.height).toBeLessThan(growthBounds.y);
 await expect(actions(page).getByText(/当前没有待处理反馈/)).toBeVisible();
 await expect(actions(page).getByRole('link')).toHaveCount(0);
 await expect(entries(page).getByRole('link')).toHaveCount(5);
 const [preset,dateInput]=await Promise.all([growth.getByRole('button',{name:'近7日'}).boundingBox(),growth.getByRole('button',{name:/指标开始日期/}).boundingBox()]);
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
 const growth=page.getByRole('region',{name:'注册增长与官网访问'});
 await expect(growth.locator('input[type=date]')).toHaveCount(2);
 await expect(growth.locator('.trend-paged-table')).toHaveCount(0);
 await expect(growth.getByText(/只展示实际采集日期/)).toBeVisible();
 await expect(growth.getByText(/日去重访客合计，不是跨日唯一人数/)).toBeVisible();
});

test.describe('PC admin growth controls',()=>{
 test.use({timezoneId:'America/Los_Angeles'});
 test('queries Beijing bounds, pages real-contract rows and leaves missing website dates unfilled',async({page},info)=>{
  const today='2026-12-02',yesterday=dayOffset(today,-1),firstAllowed=dayOffset(today,-89);
  await page.clock.setFixedTime(new Date('2026-12-01T16:15:00Z'));
  const f=await setup(page,'admin','simple',true);await locate(page,'/admin');
  const panel=page.getByRole('region',{name:'注册增长与官网访问'});
  const start=panel.getByRole('button',{name:/^指标开始日期/}),end=panel.getByRole('button',{name:/^指标结束日期/});
  const near30=panel.getByRole('button',{name:'近30日'}),near7=panel.getByRole('button',{name:'近7日'}),one=panel.getByRole('button',{name:'昨日'});
  const read=panel.getByRole('button',{name:'读取统计'});
  const registration=panel.locator('.trend').filter({has:page.getByRole('heading',{name:'每日新增注册',exact:true})});
  const table=registration.getByRole('table'),pager=registration.getByRole('navigation',{name:'每日新增注册数据表分页'});
  const dates=table.locator('tbody tr td:first-child');
  async function applied(from:string,to:string){
   await expect(panel.getByText(new RegExp(`北京时间 ${from} 至 ${to}`))).toBeVisible();
   const requests=f.live.metricQueries.slice(-2);
   expect(new Set(requests.map(r=>r.path))).toEqual(new Set(['/api/admin/metrics/growth','/api/admin/metrics/website']));
   for(const request of requests)expect(request).toMatchObject({from,to});
  }
  await applied(dayOffset(today,-6),today);
  await expect(near7).toHaveAttribute('aria-pressed','true');
  await near30.press('Enter');await applied(dayOffset(today,-29),today);
  await expect(near30).toHaveAttribute('aria-pressed','true');
  await registration.locator('summary').press('Enter');
  await expect(dates).toHaveCount(7);await expect(dates.first()).toHaveText(today);
  await expect(pager.getByRole('button',{name:'上一页'})).toBeDisabled();
  await pager.getByRole('button',{name:'下一页'}).press('Enter');await expect(dates.first()).toHaveText(dayOffset(today,-7));
  await expect(pager).toContainText('第 2 / 5 页');
  await page.screenshot({path:info.outputPath('admin-metrics-paged-wide.png'),fullPage:true});
  const pv=panel.locator('.trend').filter({has:page.getByRole('heading',{name:'官网有效浏览PV',exact:true})});
  const uv=panel.locator('.trend').filter({has:page.getByRole('heading',{name:'匿名访客估算（日去重）',exact:true})});
  await expect(pv.getByText(/只展示实际采集日期/)).toHaveCount(0);
  await expect(uv.getByText(/真实契约合成访客口径/)).toHaveCount(0);
  await pv.locator('summary').click();await expect(pv.getByRole('row',{name:`${dayOffset(today,-29)} 0`})).toBeVisible();
  await expect(pv.getByText(dayOffset(today,-28),{exact:true})).toHaveCount(0);
  await near7.click();await applied(dayOffset(today,-6),today);await expect(dates.first()).toHaveText(today);await expect(pager).toHaveCount(0);
  await one.click();await applied(yesterday,yesterday);await expect(dates).toHaveText([yesterday]);
  await end.press('Enter');
  const endCal=page.getByRole('dialog',{name:'选择指标结束日期'});
  await expect(endCal.locator(`[data-day="${today}"]`)).toHaveAttribute('aria-current','date');
  await expect(endCal.locator(`[data-day="${dayOffset(today,1)}"]`)).toBeDisabled();
  await expect(endCal.locator(`[data-day="${dayOffset(yesterday,-1)}"]`)).toBeDisabled();
  const beforeDateChange=f.live.metricQueries.length;
  await endCal.getByRole('button',{name:'今天',exact:true}).click();
  expect(f.live.metricQueries).toHaveLength(beforeDateChange);
  await start.press('Enter');const startCal=page.getByRole('dialog',{name:'选择指标开始日期'});
  for(let i=0;i<3;i++)await startCal.getByRole('button',{name:'上个月'}).click();
  await expect(startCal.locator(`[data-day="${dayOffset(firstAllowed,-1)}"]`)).toBeDisabled();
  await startCal.locator(`[data-day="${firstAllowed}"]`).click();await read.click();
  await applied(firstAllowed,today);await expect(pager).toContainText('第 1 / 13 页');
  f.live.metricsFailure=true;await read.click();
  await expect(panel.getByRole('alert')).toContainText('合成统计暂不可用');
  await expect(table).toHaveCount(0);
  f.live.metricsFailure=false;await read.click();await applied(firstAllowed,today);
  await registration.locator('summary').press('Enter');
  await expect(dates.first()).toHaveText(today);
  await page.setViewportSize({width:410,height:730});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('admin-metrics-narrow.png'),fullPage:true});
 });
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
