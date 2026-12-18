import {expect,test,type Page} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

const origin='http://127.0.0.1:43297';
type Identity={email:string;password:string;id:string};
type Role='admin'|'member'|'secondAdmin';
const handles=['/access','/overview','/invitations','/governance/members','/governance/audit','/ai/runtime','/ai/settings','/ai/users','/operations/status','/feedback','/metrics/growth?from=2026-12-01&to=2026-12-01'] as const;
const destinations=[
  ['成员与邀请','/admin/members'],['反馈处理','/admin/feedback'],
  ['AI资源与用量','/admin/ai'],['运行与安全','/admin/operations'],
] as const;
const locate=(page:Page,path:string)=>page.evaluate(dest=>{location.hash=dest;},path);
const entries=(page:Page)=>page.getByRole('navigation',{name:'管理导航'});
const actions=(page:Page)=>page.getByRole('region',{name:'当前事项'});
const summary=(page:Page)=>page.getByRole('region',{name:'当前概况'});
const dayOffset=(day:string,delta:number)=>new Date(Date.parse(day)+delta*86400000).toISOString().slice(0,10);
function syntheticOperations(){
 const observedAt='2026-12-02T02:00:00Z',name='synthetic-verified.sql.gz';
 const knownAlerts:Record<string,string>={OPS_DATA_UNAVAILABLE:'运维状态证据不足',BACKUP_STALE:'本地备份缺失或超过时限',OSS_UNVERIFIED:'OSS 备份尚未校验',RESTORE_UNVERIFIED:'缺少近期恢复演练证据',DISK_LOW:'备份磁盘空间不足',CATALOG_INCOMPLETE:'备份目录清单不完整',BACKUP_FAILED:'本地备份失败',OSS_FAILED:'OSS 备份操作失败',RESTORE_FAILED:'恢复演练失败',RUNTIME_UNAVAILABLE:'运行采集不可用',CPU_PRESSURE:'主机 CPU 使用率偏高',MEMORY_PRESSURE:'主机内存使用率偏高',SERVICE_UNAVAILABLE:'本机服务就绪检查失败',HTTP_5XX:'HTTP 5xx 错误增多',AUTH_FAILURES:'登录失败增多',RATE_SPIKE:'请求限流次数骤增',SCAN_SPIKE:'疑似扫描请求增多',TRAFFIC_SPIKE:'请求量骤增'};
 const counts={backup:9,preview:12};
 const backup=(i:number)=>i===0?name:`synthetic-${i+1}-${'long-name-'.repeat(10)}.sql.gz`;
 let policy={keepNewest:7,retentionDays:30,backupMaxHours:26,diskMinPercent:15,version:2};
 const evidence={backupName:name,verifiedAt:observedAt,verified:true};
 const attempts:typeof policy[]=[];
 return {attempts,counts,knownAlerts,handle(path:string,method:string,body?:string){
  if(path==='/api/admin/metrics/runtime'&&method==='GET')return {data:{enabled:true,available:true,logComplete:true,observedAt,mailAlertsEnabled:false,note:'合成采集技术说明',thresholds:'合成阈值',minutes:[],samples:[{minute:Date.parse(observedAt)/60000,cpuPercent:14.5,memoryUsedBytes:524288000,memoryTotalBytes:1073741824,healthy:true}]}};
  if(path==='/api/admin/operations/status'&&method==='GET')return {data:{enabled:true,mailAlertsEnabled:false,dataAvailable:true,observedAt,policy,oss:evidence,restore:evidence,diskFreeBytes:2**31,diskTotalBytes:2**33,checks:[{code:'BACKUP_OK',ok:true,message:'合成校验已核对'}],backups:Array.from({length:counts.backup},(_,i)=>({name:backup(i),completedAt:observedAt,bytes:1048576,localVerified:i===0})),cleanupPreview:Array.from({length:counts.preview},(_,i)=>({name:backup(i),candidate:i>4,reason:i===0?'合成恢复点':'合成保留检查'}))}};
  if(path==='/api/admin/operations/alerts'&&method==='GET')return {data:[...Object.keys(knownAlerts),'NEW_OPS_CODE'].map(code=>({code,active:code==='DISK_LOW',first_seen:observedAt,last_seen:observedAt,resolved_at:code==='DISK_LOW'?null:observedAt}))};
  if(path==='/api/admin/operations/policy'&&method==='PUT'){
   const submitted=JSON.parse(body??'{}') as typeof policy;attempts.push(submitted);
   if(attempts.length===1){policy={...policy,version:3};return {status:409,data:{message:'合成规则已更新，请重新读取'}};}
   if(submitted.version!==policy.version)return {status:409,data:{message:'合成规则版本不匹配'}};
   policy={...submitted,version:policy.version+1};return {data:policy};
  }
  return null;
 }};
}
function syntheticMetrics(path:string,q:{from:string;to:string}){
 const days=Array.from({length:Math.round((Date.parse(q.to)-Date.parse(q.from))/86400000)+1},(_,i)=>({date:dayOffset(q.from,i),registered:i%3===0?0:2}));
 const common={...q,observedAt:'2026-12-01T16:15:00Z'};
 if(path.endsWith('/growth'))return {...common,timezone:'Asia/Shanghai',totalRegistered:200,disabled:1,registeredInRange:days.reduce((n,d)=>n+d.registered,0),days,meaning:'真实契约合成注册口径'};
 const samples=days.filter((_,i)=>i%3!==1).map((d,i)=>({date:d.date,pv:i===0?0:1234,dailyVisitors:i===0?0:321,withoutVisitorEstimate:0}));
 return {...common,enabled:true,days:samples,pv:samples.reduce((n,d)=>n+d.pv,0),dailyVisitorSum:samples.reduce((n,d)=>n+d.dailyVisitors,0),withoutVisitorEstimate:0,visitorMeaning:'真实契约合成访客口径'};
}

async function setup(page:Page,role:Role,theme='simple',useMetricsFixture=false,useUsageFixture=false,desktop=true) {
 const file=process.env.PLAN_ADMIN_HOME_FIXTURE;
 if(!file)throw Error('An isolated admin fixture is required');
 const who=(JSON.parse(await readFile(file,'utf8')) as Record<Role,Identity>)[role];
 const state={headers:{} as Record<string,string>,loginStatus:0,requests:[] as {path:string;status:number}[],
  overviewFailure:false,overviewActive:false,quotaAuditFailure:false,hold:null as Promise<void>|null,metricsFailure:false,metricQueries:[] as {path:string;from:string;to:string}[],
  invitationRows:null as Record<string,unknown>[]|null,invitationReadFailure:false,loseCreateReplyOnce:false,createBodies:[] as unknown[],
  governanceFailure:false,operationsFailure:false,operations:null as ReturnType<typeof syntheticOperations>|null,feedbackListFailure:false,quotaReadFailure:false,quotaClampOnce:false,quotaQueries:[] as {query:string;page:number;size:number}[],usageFailure:false,usageQueries:[] as {from:string;to:string;page:number}[]};
 await page.exposeBinding('adminHomeBridge',async(_source,command:string,args:{request?:{path:string;method:string;query?:string;headers:Record<string,string>;body?:string}})=>{
   if(command==='desktop_info')return {serverUrl:origin,version:'0.1.30',updatesEnabled:false};
   if(command==='reminder_status')return {enabled:false};
   if(command!=='desktop_request')return null;
   const req=args.request!;
   if(state.quotaAuditFailure&&req.path==='/api/admin/ai/audit')return {status:503,headers:{'content-type':'application/json'},body:'{"message":"合成额度审计暂不可读"}'};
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
   if(state.feedbackListFailure&&req.path==='/api/admin/feedback'&&req.method==='GET')
     return {status:503,headers:{'content-type':'application/json'},body:'{"message":"合成反馈列表暂不可用"}'};
   if(state.operationsFailure&&req.path==='/api/admin/operations/status'&&req.method==='GET')
     return {status:503,headers:{'content-type':'application/json'},body:'{"message":"合成运行状态暂不可用"}'};
   if(role==='admin'&&state.loginStatus===200&&state.operations){
     const mocked=state.operations.handle(req.path,req.method,req.body);
     if(mocked)return {status:mocked.status??200,headers:{'content-type':'application/json'},body:JSON.stringify(mocked.data)};
     if(req.method!=='GET'&&req.path.startsWith('/api/admin/operations/'))throw Error('Unexpected operations mutation');
   }
   if(req.path==='/api/admin/ai/users'&&req.method==='GET'){
     const q=new URLSearchParams(req.query??''),index=Number(q.get('page')),size=Number(q.get('size'));
     state.quotaQueries.push({query:q.get('query')??'',page:index,size});
     if(state.quotaReadFailure)return {status:503,headers:{'content-type':'application/json'},body:'{"message":"合成额度读取暂不可用"}'};
     if(state.quotaClampOnce&&index>0){state.quotaClampOnce=false;return {status:200,headers:{'content-type':'application/json'},body:JSON.stringify({items:[],page:index,size,total:6})};}
   }
   if(role==='admin'&&req.path==='/api/admin/ai/usage'){
     const q=new URLSearchParams(req.query??''),from=q.get('from')??'',to=q.get('to')??'',index=Number(q.get('page'));
     if(!useUsageFixture&&state.usageFailure)return {status:503,headers:{'content-type':'application/json'},body:'{"message":"合成用量暂不可用"}'};
     if(useUsageFixture){
     state.usageQueries.push({from,to,page:index});
     const totals={requests:12,succeeded:10,failed:1,unknown:1,queued:0,running:0,untracked:0,inputTokens:541,outputTokens:1024,tokenKnownRequests:10};
     const previous=dayOffset(to,-1),days=[{date:to,totals},...(previous>=from?[{date:previous,totals:Object.fromEntries(Object.keys(totals).map(key=>[key,0]))}]:[])];
     const report={from,to,timezone:'Asia/Shanghai',totals,days,runtime:{enabled:false,maxConcurrent:1,queueCapacity:2,queued:0,running:0,circuit:{active:0,queued:0,circuitOpen:false,retryAfterSeconds:0}},recent:{page:index,size:10,total:12,items:Array.from({length:index?2:10},(_,i)=>({
       requestId:`synthetic-request-${index*10+i+1}`,member:`合成成员 ${index*10+i+1}`,email:'usage@example.test',quotaDate:to,state:i===0?'UNKNOWN':'SUCCEEDED',quotaState:'PENDING',errorCode:i===0?'UPSTREAM_UNKNOWN':null,createdAt:to+'T08:00:00+08:00',completedAt:null,durationMs:i===0?null:1100,inputTokens:i===0?null:54,outputTokens:i===0?null:102,
     }))}};
     return {status:state.usageFailure?503:200,headers:{'content-type':'application/json'},body:JSON.stringify(state.usageFailure?{message:'合成用量暂不可用'}:report)};
     }
   }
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
   if(req.path==='/api/admin/overview'&&status===200&&state.overviewActive)return {status,headers:response.headers(),body:JSON.stringify({...JSON.parse(body),queuedAi:2,runningAi:1})};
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
 if(!desktop)await page.route('**/api/**',async route=>{
   const req=route.request(),url=new URL(req.url());
   // The isolated proxy presents the browser and API under the same origin.
   const headers={...req.headers()};if(headers.origin===url.origin)headers.origin=origin;
   const response=await page.request.fetch(origin+url.pathname+url.search,{method:req.method(),headers,data:req.postData()??undefined,timeout:10000});
   if(url.pathname==='/api/auth/login')state.loginStatus=response.status();
   state.requests.push({path:url.pathname+url.search,status:response.status()});
   await route.fulfill({response});
 });
 await page.addInitScript(({id,origin,theme,desktop})=>{
   localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(origin)}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
   localStorage.setItem('plan-platform:release-highlights-seen',JSON.stringify([JSON.stringify(['native','0.1.30',''])]));
   const win=window as unknown as {adminHomeBridge:(cmd:string,args:unknown)=>unknown};
   if(desktop)Object.assign(win,{isTauri:true,__TAURI_INTERNALS__:{invoke:(cmd:string,args:unknown)=>win.adminHomeBridge(cmd,args)}});
 },{id:who.id,origin,theme,desktop});
 await page.goto(desktop?'/#/login':'/login');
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

test('PC consistency: quota audit retries independently, usage translates errors, and operations notice links cleanly',async({page},info)=>{
 const f=await setup(page,'admin','simple',false,true);f.live.operations=syntheticOperations();
 f.live.quotaAuditFailure=true;await page.evaluate(()=>{location.hash='/admin/ai';});
 await page.getByRole('button',{name:'成员额度',exact:true}).click();
 const quota=page.getByRole('region',{name:'AI 对话额度'});
 await expect(quota.getByRole('button',{name:'保存默认额度'})).toBeVisible();
 await expect(quota.getByRole('button',{name:'修改额度：管理中心合成member'})).toBeVisible();
 await quota.getByText('最近额度修改',{exact:true}).click();
 await expect(quota.getByRole('alert')).toContainText('合成额度审计暂不可读');
 f.live.quotaAuditFailure=false;
 await quota.getByRole('button',{name:'重试读取修改记录'}).click();
 await expect(quota.getByRole('alert')).toHaveCount(0);
 await page.getByRole('button',{name:'用量查询',exact:true}).click();
 const usage=page.getByRole('region',{name:'AI 用量与运行状态'});
 await usage.getByText('请求详情',{exact:true}).first().click();
 await expect(usage.getByText(/模型返回结果待核实.*原始码：UPSTREAM_UNKNOWN/)).toBeVisible();
 await page.evaluate(()=>{location.hash='/help';});await expect(page.getByRole('heading',{name:'帮助与版本'})).toBeVisible();
 await page.evaluate(()=>{location.hash='/admin/ai';});
 const notice=page.getByRole('complementary',{name:'运行状态提示'});
 const link=notice.getByRole('link',{name:'查看运行与安全'});
 await expect(notice).toContainText('有 1 项运行状态需要关注');await expect(link).toHaveCSS('text-decoration-line','none');
 await page.setViewportSize({width:410,height:630});await page.screenshot({path:info.outputPath('operation-notice-narrow.png')});
 await link.focus();await link.press('Enter');await expect(page).toHaveURL(/#\/admin\/operations/);
});

test('Windows star admin AI keeps three panels, policy draft and usage states at both widths',async({page},info)=>{
 const f=await setup(page,'admin','stars',false,true);await locate(page,'/admin/ai');
 const root=page.locator('.pc-admin-ai--star'),nav=root.getByRole('navigation',{name:'AI 管理功能'});
 const tab=(name:string)=>nav.getByRole('button',{name,exact:true});
 await expect(root).toBeVisible();
 await expect(tab('运行策略')).toHaveCSS('background-color','rgb(83, 52, 135)');
 const runtime=root.getByRole('region',{name:'AI运行策略'}),concurrency=runtime.getByRole('spinbutton',{name:'全局并发上限'});
 await expect(concurrency).toBeVisible();const value=(await concurrency.inputValue())==='2'?'1':'2';await concurrency.fill(value);
 await tab('成员额度').press('Enter');
 const quota=root.getByRole('region',{name:'AI 对话额度'});
 await expect(quota.locator('.pc-quota-tools')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect.poll(()=>f.live.quotaQueries.at(-1)?.size).toBe(6);
 await tab('运行策略').press('Enter');await expect(concurrency).toHaveValue(value);
 await tab('用量查询').press('Enter');
 const usage=root.getByRole('region',{name:'AI 用量与运行状态'});
 await expect(usage.locator('.usage-filter')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(usage.getByText('共 12 项',{exact:true})).toBeVisible();
 await expect(usage.locator('.usage-entries>article:nth-child(2)')).toHaveCSS('background-color','rgb(250, 245, 252)');
 await expect(usage.locator('.usage-day-summary tbody>tr:nth-child(2)')).toHaveCSS('background-color','rgb(250, 245, 252)');
 const totals=usage.locator('.usage-totals dd');await expect(totals).toHaveCount(6);
 for(const total of await totals.all())await expect(total).toHaveCSS('color','rgb(81, 50, 128)');
 await expect(usage.locator('.usage-daily-board .trend svg rect').first()).toHaveCSS('fill','rgb(83, 52, 135)');
 await expect(usage.locator('.usage-day-summary .usage-warn').first()).toHaveCSS('color','rgb(152, 97, 10)');
 const status=usage.locator('.usage-entries .plan-tag-pill').first();
 await expect(status).toHaveText('结果待核实');
 await expect(status).toHaveCSS('--tag-accent', '#98610A');
 await page.screenshot({path:info.outputPath('admin-ai-star-wide.png')});
 await page.setViewportSize({width:410,height:720});
 await usage.getByRole('navigation',{name:'AI 请求分页'}).getByRole('button',{name:'下一页'}).press('Enter');
 await expect(usage.getByText('合成成员 11',{exact:true})).toBeVisible();expect(f.live.usageQueries.at(-1)?.page).toBe(1);
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('admin-ai-star-narrow.png')});
});

test('Windows Starbound audit visits every shipped workspace surface in a short and wide window',async({page},info)=>{
 test.setTimeout(120_000);
 const f=await setup(page,'admin','stars');
 const stamp=new Date().toISOString().slice(0,10);
 const plan=await page.request.post(origin+'/api/plans',{headers:f.live.headers,data:{name:'布局审计合成计划',description:'合成布局审计，不含私人数据。',startDate:stamp,endDate:dayOffset(stamp,8),restDays:[7],overallTagName:'长标签文字换行测试',overallTagColor:'#996633'}});
 expect(plan.status()).toBe(201);
 const id=(await plan.json()).id;
 const routes=['/','/schedule','/plans',`/plans/${id}`,`/plans/${id}/studio`,'/routes','/mainlines','/route-progress','/route-records','/todos','/ai','/sync','/reflection','/overview','/templates','/settings','/stats','/reviews','/records','/reminders','/organize','/exports','/offline','/desktop','/help','/learn','/learn/plan','/feedback','/admin','/admin/members','/admin/ai','/admin/operations','/admin/feedback'];
 const compact=new Set(['/schedule','/reflection','/admin/ai','/admin/members','/admin/feedback','/admin/operations','/settings','/ai','/todos','/learn/plan']);
 const report=[] as unknown[],issues=[] as string[],errors=[] as string[];
 page.on('pageerror',error=>errors.push(error.message));
 for(const [index,route] of routes.entries()){
   await page.setViewportSize({width:1280,height:860});
   await locate(page,route);
   await expect(page.locator('h1:visible').first(),route).toBeVisible();
   await page.waitForTimeout(140);
   for(const width of compact.has(route)?[1280,410,370,320]:[1280,410]){
     await page.setViewportSize({width,height:width===1280?860:540});
     const metrics=await page.evaluate(()=>{
       const controls=Array.from(document.querySelectorAll<HTMLElement>('main :is(.btn.primary,.btn[aria-pressed=true]):not(:disabled,[aria-disabled=true])'));
       const luminance=(rgb:number[])=>rgb.slice(0,3).map(value=>value/255).reduce((sum,v,i)=>sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4),0);
       const flags=[] as {label:string;contrast:number}[];
       for(const control of controls){
         if(!control.getClientRects().length||!control.textContent?.trim())continue;
         const s=getComputedStyle(control),a=s.color.match(/[\d.]+/g)?.map(Number),b=s.backgroundColor.match(/[\d.]+/g)?.map(Number);
         if(!a||!b||a.length!==3||b.length!==3||s.backgroundImage!=='none')continue;
         const values=[luminance(a),luminance(b)].sort((x,y)=>y-x),contrast=(values[0]+.05)/(values[1]+.05);
         if(contrast<4.49)flags.push({label:control.textContent.trim(),contrast:Number(contrast.toFixed(2))});
       }
       return {path:location.hash,theme:document.documentElement.dataset.uiTheme,heading:document.querySelector('h1')?.textContent?.trim(),width:innerWidth,pageWidth:document.documentElement.scrollWidth,flags};
     });
     report.push({route,...metrics});
     if(metrics.path.split('?')[0]!==`#${route}`||metrics.theme!=='stars'||metrics.pageWidth>width+1||metrics.flags.length)issues.push(`${route} ${width}: ${JSON.stringify(metrics)}`);
     if(width===1280||width===410)await page.screenshot({path:info.outputPath(`${index}-${width}.png`),animations:'disabled'});
   }
 }
 await writeFile(info.outputPath('starbound-page-matrix.json'),JSON.stringify({report,issues,errors},null,2));
 expect(errors).toEqual([]);expect(issues).toEqual([]);
});

test('admin ai: preserves panel drafts, confirms live changes and keeps usage dates and pages coherent',async({page},info)=>{
 await page.setViewportSize({width:1282,height:891});
 const f=await setup(page,'admin','simple',false,true);
 const liveUsage=await (await f.api('/ai/usage')).json();
 expect(liveUsage.runtime).toBeTruthy();
 expect(liveUsage.recent.total).toBe(liveUsage.totals.requests);
 await locate(page,'/admin/ai');
 const nav=page.getByRole('navigation',{name:'AI 管理功能'});
 const tab=(name:string)=>nav.getByRole('button',{name,exact:true});
 const runtime=page.getByRole('region',{name:'AI运行策略'}),quota=page.getByRole('region',{name:'AI 对话额度'}),usage=page.getByRole('region',{name:'AI 用量与运行状态'});
 await expect(tab('运行策略')).toHaveAttribute('aria-pressed','true');
 const concurrency=runtime.getByRole('spinbutton',{name:'全局并发上限'});
 await expect(concurrency).toBeVisible();await expect(quota).toHaveCount(0);await expect(usage).toHaveCount(0);
 for(const title of ['并发与排队','输入与超时','输出 Token'])await expect(runtime.getByRole('group',{name:title,exact:true}).getByRole('spinbutton')).toHaveCount(2);
 const grid=()=>runtime.locator('fieldset').evaluate(node=>{
   const fields=Array.from(node.querySelectorAll('label')).map(el=>el.getBoundingClientRect());
   return {viewport:innerWidth,panel:node.closest('.pc-runtime')!.getBoundingClientRect().width,tracks:getComputedStyle(node).gridTemplateColumns,physicalColumns:new Set(fields.map(rect=>Math.round(rect.x))).size};
 });
 const wide=await grid();expect(wide.physicalColumns,JSON.stringify(wide)).toBe(3);
 await page.screenshot({path:info.outputPath('admin-ai-runtime.png')});
 const baseline=await (await f.api('/ai/runtime')).json(),newValue=baseline.limits.maxConcurrent===2?1:2;
 await concurrency.fill(String(newValue));
 await tab('成员额度').focus();await tab('成员额度').press('Enter');
 await expect(quota.getByRole('button',{name:'保存默认额度'})).toBeVisible();
 const defaultQuota=quota.getByRole('spinbutton',{name:'默认每日对话次数'});
 const originalQuota=await defaultQuota.inputValue();
 await defaultQuota.fill(originalQuota==='18'?'19':'18');
 const query=quota.getByLabel('搜索成员');
 await query.fill('合成member');
 f.live.quotaReadFailure=true;await quota.getByRole('button',{name:'搜索',exact:true}).click();
 await expect(quota.getByRole('alert')).toContainText('读取成员失败');
 f.live.quotaReadFailure=false;await quota.getByRole('button',{name:'重试成员查询'}).click();
 const memberRow=quota.getByRole('row').filter({hasText:'管理中心合成member'});
 const edit=memberRow.getByRole('button',{name:/^修改.*管理中心合成member/});await expect(edit).toBeVisible();
 await page.screenshot({path:info.outputPath('admin-ai-quota.png')});
 await edit.click();const editor=page.getByRole('dialog',{name:'修改成员额度'});
 await editor.getByLabel('使用默认额度').uncheck();await editor.getByRole('spinbutton').fill('17');
 await editor.getByRole('button',{name:'保存成员额度'}).click();
 await expect(quota.getByRole('status')).toContainText('成员额度已保存');
 await tab('运行策略').click();await expect(concurrency).toHaveValue(String(newValue));
 await runtime.getByRole('button',{name:'预览参数修改'}).click();
 const preview=runtime.getByRole('region',{name:'运行配置差异'}),submit=preview.getByRole('button',{name:'确认保存运行配置'});
 await expect(preview.getByRole('heading')).toBeFocused();await expect(submit).toBeDisabled();
 const files=(JSON.parse(await readFile(process.env.PLAN_ADMIN_HOME_FIXTURE!,'utf8')) as Record<Role,Identity>);
 const other=await page.request.post(origin+'/api/auth/login',{data:{email:files.secondAdmin.email,password:files.secondAdmin.password}});
 expect(other.status()).toBe(200);
 const headers={Authorization:'Bearer '+(await other.json()).accessToken};
 expect((await page.request.put(origin+'/api/admin/ai/runtime',{headers,data:{version:baseline.version,limits:{...baseline.limits,timeoutSeconds:baseline.limits.timeoutSeconds===69?68:69}}})).status()).toBe(200);
 await preview.getByRole('checkbox').check();await submit.click();
 await expect(runtime.getByRole('alert')).toContainText('当前输入保留');
 await expect(concurrency).toHaveValue(String(newValue));
 page.once('dialog',dialog=>dialog.accept());await runtime.getByRole('button',{name:'读取最新运行配置'}).click();
 await expect(concurrency).toHaveValue(String(baseline.limits.maxConcurrent));
 await runtime.getByText(/^运行配置审计/).click();
 await runtime.getByRole('button',{name:'预览恢复修改前参数'}).first().click();
 await expect(preview.getByRole('heading')).toBeFocused();await expect(submit).toBeDisabled();
 await preview.getByRole('checkbox').check();await submit.click();
 await expect(runtime.getByRole('status')).toContainText('配置已保存');
 await tab('成员额度').click();await expect(query).toHaveValue('合成member');await expect(defaultQuota).toHaveValue(originalQuota==='18'?'19':'18');
 await tab('用量查询').click();await expect(usage.getByText(/^统计范围：/)).toBeVisible();
 const first=f.live.usageQueries.at(-1)!;
 const start=usage.getByRole('button',{name:/统计开始日期/});await start.press('Enter');
 const dateDialog=page.getByRole('dialog');
 await expect(dateDialog).toBeVisible();
 const old=dayOffset(first.from,-36);
 const oldButton=dateDialog.locator(`button[data-day="${old}"]`);
 for(let i=0;i<3&&!(await oldButton.count());i++)await dateDialog.getByRole('button',{name:'上个月'}).click();
 await oldButton.click();
 await expect(start).toHaveAccessibleName(new RegExp(old));
 const end=usage.getByRole('button',{name:/统计结束日期/});
 await expect(end).toHaveAccessibleName(new RegExp(dayOffset(old,30)));
 const paging=usage.getByRole('navigation',{name:'AI 请求分页'});
 await paging.getByRole('button',{name:'下一页'}).click();
 await expect(paging).toContainText('2 / 2 页');
 expect(f.live.usageQueries.at(-1)).toEqual({...first,page:1});
 f.live.usageFailure=true;await usage.getByRole('button',{name:'刷新用量'}).click();
 await expect(usage.getByRole('alert')).toContainText('合成用量暂不可用');
 await expect(usage.getByText('所选范围没有请求记录。')).toHaveCount(0);
 f.live.usageFailure=false;await usage.getByRole('button',{name:'重试读取用量'}).click();
 await expect(paging).toContainText('1 / 2 页');
 expect(f.live.usageQueries.at(-1)).toEqual({from:old,to:dayOffset(old,30),page:0});
 await expect(usage.getByRole('heading',{name:'每日AI请求',exact:true})).toBeVisible();
 await expect(usage.getByRole('table',{name:'每日请求汇总'})).toBeVisible();
 const entry=usage.locator('.usage-entries article').first();
 await expect(entry.getByText('synthetic-request-1',{exact:false})).toBeHidden();
 await entry.getByText('请求详情',{exact:true}).click();await expect(entry.getByText(/synthetic-request-1/)).toBeVisible();
 await page.screenshot({path:info.outputPath('admin-ai-usage.png')});
 await page.setViewportSize({width:410,height:740});
 for(const name of ['用量查询','成员额度','运行策略']){await tab(name).click();await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
 await expect.poll(async()=>(await grid()).physicalColumns).toBe(1);
 const narrow=await grid();expect(narrow.viewport).toBe(410);
 await writeFile(info.outputPath('admin-ai-runtime-geometry.json'),JSON.stringify({wide,narrow}));
 await page.screenshot({path:info.outputPath('admin-ai-runtime-narrow.png'),fullPage:true});
});

test('admin ai: stars keep the three sections and native date fields',async({page})=>{
 const f=await setup(page,'secondAdmin','stars');
 await page.getByRole('button',{name:'更多',exact:true}).click();
 await page.getByRole('link',{name:'管理中心',exact:true}).click();
 await entries(page).getByRole('link',{name:/^AI资源与用量/}).click();
 await expect(page.getByRole('heading',{name:'AI资源与用量',exact:true})).toBeVisible();
 await expect(page.getByRole('navigation',{name:'AI 管理功能'})).toHaveCount(0);
 for(const section of ['AI运行策略','AI 对话额度','AI 用量与运行状态'])await expect(page.getByRole('region',{name:section})).toBeVisible();
 await expect(page.getByRole('group',{name:'并发与排队'})).toHaveCount(0);
 await expect(page.locator('.usage-filter input[type=date]')).toHaveCount(2);
 await expect(page.getByRole('button',{name:'查询请求'})).toHaveCount(0);
 await expect.poll(()=>f.live.quotaQueries.at(-1)?.size).toBe(10);
 for(const name of ['运行配置审计分页','成员额度分页','AI 请求分页']){
   const footer=page.getByRole('navigation',{name,exact:true});
   await expect(footer).toContainText(/共 \d+ (项|位成员)/);
   await expect(footer.getByRole('button',{name:/[上下]一页/})).toHaveCount(0);
 }
});

test('usage history: real 53 requests, paged daily tables and recent filters over all dates',async({page},info)=>{
 test.skip(!process.env.PLAN_USAGE_53_FIXTURE,'Requires the isolated 53-row usage fixture');
 await page.setViewportSize({width:1282,height:891});
 const f=await setup(page,'admin');
 await page.getByRole('button',{name:'更多',exact:true}).click();
 await page.getByRole('link',{name:'管理中心',exact:true}).click();
 await entries(page).getByRole('link',{name:/^AI资源与用量/}).click();
 await page.getByRole('button',{name:'用量查询',exact:true}).click();
 const usage=page.getByRole('region',{name:'AI 用量与运行状态'});
 await expect(usage.getByText(/^统计范围：/)).toBeVisible();
 const end=(await (await f.api('/ai/usage')).json()).to as string;
 const target=dayOffset(end,-8);
 const start=usage.getByRole('button',{name:/统计开始日期/});
 async function pickStart(day:string){
   await start.press('Enter');const dialog=page.getByRole('dialog',{name:'选择统计开始日期'});
   const button=dialog.locator(`button[data-day="${day}"]`);
   for(let i=0;i<2&&!(await button.count());i++)await dialog.getByRole('button',{name:'上个月'}).click();
   await button.click();
 }
 await pickStart(target);
 await usage.getByRole('button',{name:'刷新用量'}).click();
 await expect(usage.getByText('共 53 项',{exact:true})).toBeVisible();
 await expect(usage.getByText('每日趋势、失败分类与统计口径',{exact:true})).toHaveCount(0);
 await expect(usage.getByRole('heading',{name:'每日AI请求',exact:true})).toBeVisible();
 await expect(usage.getByRole('table',{name:'每日请求汇总'})).toBeVisible();
 await usage.getByText('查看每日AI请求数据表',{exact:true}).locator('..').press('Enter');
 const trend=usage.getByRole('table',{name:'每日AI请求数据表'}),daily=usage.getByRole('table',{name:'每日请求汇总'});
 const trendRows=trend.locator('tbody tr'),dailyRows=daily.locator('tbody tr');
 const board=usage.locator('.usage-daily-board');
 const [boardBox,fullTableBox]=await Promise.all([board.boundingBox(),usage.locator('.usage-full-table .date-value-trend').boundingBox()]);
 expect(fullTableBox!.y).toBeGreaterThanOrEqual(boardBox!.y+boardBox!.height-1);
 expect(Math.abs(fullTableBox!.width-boardBox!.width)).toBeLessThan(2);
 const chartCard=board.locator('.trend'),summaryCard=board.locator('.usage-day-summary');
 const [chartBox,summaryBox]=await Promise.all([chartCard.boundingBox(),summaryCard.boundingBox()]);
 for(const key of ['y','width','height'] as const)expect(Math.abs(chartBox![key]-summaryBox![key])).toBeLessThan(2);
 const method=usage.locator('details.usage-method');
 await expect(method.locator('details')).toHaveCount(0);
 await method.locator('summary').press('Enter');await expect(method.getByText(/请求元数据最多保留/)).toBeVisible();
 await expect(trendRows.first().getByRole('cell')).toHaveText([end,'6']);
 await expect(trend).toHaveCSS('font-variant-numeric','tabular-nums');
 await expect(usage.getByText(/这不是服务商账单/)).toHaveCount(0);
 expect(await board.evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(2);
 await expect(trendRows).toHaveCount(7);await expect(dailyRows).toHaveCount(7);
 await expect(trendRows.first().getByRole('cell').first()).toHaveText(end);
 await expect(dailyRows.first().getByRole('cell')).toHaveText(['6','6','0','0']);
 await expect(dailyRows.first().getByRole('cell').last()).toHaveCSS('text-align','right');
 await expect(daily.getByRole('columnheader',{name:'待核实'})).toHaveCSS('text-align','right');
 await expect(trendRows.first().getByRole('cell').last()).toHaveCSS('text-align','right');
 await page.screenshot({path:info.outputPath('ai-usage-daily-tables-wide.png'),fullPage:true});
 const trendPager=usage.getByRole('navigation',{name:'每日AI请求数据表分页'}),dailyPager=usage.getByRole('navigation',{name:'每日汇总分页'});
 await trendPager.getByRole('button',{name:'下一页'}).click();await dailyPager.getByRole('button',{name:'下一页'}).click();
 await expect(trendRows).toHaveCount(2);await expect(dailyRows).toHaveCount(2);
 await expect(dailyRows.last().getByRole('rowheader')).toHaveText(target);
 await page.setViewportSize({width:410,height:740});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect(await board.evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(1);
 const [smallChart,smallSummary]=await Promise.all([chartCard.boundingBox(),summaryCard.boundingBox()]);
 expect(smallSummary!.y).toBeGreaterThanOrEqual(smallChart!.y+smallChart!.height);
 await expect(daily.getByRole('columnheader',{name:'待核实'})).toBeVisible();
 await dailyPager.getByRole('button',{name:'上一页'}).click();await trendPager.getByRole('button',{name:'上一页'}).click();
 await page.screenshot({path:info.outputPath('ai-usage-daily-tables-narrow.png'),fullPage:true});
 await page.setViewportSize({width:1282,height:891});
 const recent=usage.locator('.usage-entries article'),pager=usage.getByRole('navigation',{name:'AI 请求分页'});
 const member=usage.getByRole('searchbox',{name:'成员姓名或邮箱'});
 const state=usage.getByRole('combobox',{name:'请求状态'});
 await member.fill('合成member');await state.press('Enter');await page.getByRole('option',{name:'失败／额度已退回',exact:true}).click();
 f.live.usageFailure=true;await usage.getByRole('button',{name:'查询请求'}).click();await expect(usage.getByRole('alert')).toContainText('读取最近请求失败');
 await expect(usage.locator('.usage-totals dd').first()).toHaveText('53');await expect(recent).toHaveCount(0);
 f.live.usageFailure=false;await usage.getByRole('button',{name:'重试最近请求'}).click();
 await expect(usage.getByText('共 18 项符合条件',{exact:true})).toBeVisible();
 await expect(pager).toContainText('1 / 2 页');await expect(recent).toHaveCount(10);
 await pager.getByRole('button',{name:'下一页'}).click();await expect(recent).toHaveCount(8);await expect(pager.getByRole('button',{name:'下一页'})).toBeDisabled();
 for(const row of await recent.all()){await expect(row).toContainText('失败／额度已退回');await expect(row).toContainText('合成member');}
 await page.screenshot({path:info.outputPath('ai-usage-filtered-requests.png')});
 await pickStart(dayOffset(end,-6));await usage.getByRole('button',{name:'刷新用量'}).click();
 await expect(pager).toContainText('1 / 2 页');await expect(usage.locator('.usage-totals dd').first()).toHaveText('42');
 await usage.getByRole('button',{name:'清除筛选'}).click();
 await expect(member).toHaveValue('');await expect(usage.getByText('共 42 项',{exact:true})).toBeVisible();
 await member.fill('无匹配成员');await usage.getByRole('button',{name:'查询请求'}).click();
 await expect(usage.getByText('没有符合筛选条件的请求。')).toBeVisible();
});

test('operations desk: separate evidence, retention and mail with read-only requests',async({page},info)=>{
 await page.setViewportSize({width:1282,height:891});
 const f=await setup(page,'admin');
 f.live.operationsFailure=true;
 await page.getByRole('button',{name:'更多',exact:true}).click();
 await page.getByRole('link',{name:'管理中心',exact:true}).click();
 await entries(page).getByRole('link',{name:/^运行与安全/}).click();
 const mode=page.getByRole('navigation',{name:'运行与安全功能'});
 const button=(name:string)=>mode.getByRole('button',{name,exact:true});
 await expect(button('服务概览')).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('alert')).toContainText('合成运行状态暂不可用');
 f.live.operationsFailure=false;await page.getByRole('button',{name:'重新读取状态'}).click();
 await expect(page.getByRole('region',{name:'服务概览'})).toContainText('未取得可信证据');
 await expect(page.getByRole('region',{name:'轻量运行与请求指标'})).toBeVisible();
 await expect(page.getByRole('button',{name:'核对并记录站内告警'})).toBeDisabled();
 for(const path of ['/api/admin/mail','/api/admin/operations/mail-status','/api/admin/operations/policy-audit'])
   expect(f.live.requests.some(req=>req.path===path)).toBe(false);
 await page.screenshot({path:info.outputPath('operations-service-wide.png')});
 await button('备份与保留').click();
 await expect(page.getByRole('heading',{name:'备份证据'})).toBeVisible();
 await page.getByRole('button',{name:/^查看保留预览/}).click();
 await expect(page.getByText('暂无可验证清单，未生成删除建议。')).toBeVisible();
 await page.getByText('规则审计',{exact:true}).click();
 await expect(page.getByText('暂无规则记录。')).toBeVisible();
 await page.screenshot({path:info.outputPath('operations-backup-wide.png')});
 await button('邮件服务').click();
 await expect(page.getByRole('region',{name:'账号邮件服务'})).toBeVisible();
 await expect(page.getByRole('button',{name:'发送管理员测试邮件'})).toBeDisabled();
 await expect(page.getByRole('region',{name:'告警邮件投递状态'})).toBeVisible();
 await page.setViewportSize({width:410,height:740});
 for(const name of ['邮件服务','备份与保留','服务概览']){
   await button(name).click();
   await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
 await page.screenshot({path:info.outputPath('operations-service-narrow.png'),fullPage:true});
});

test('Windows star operations themes samples, alerts, backup policy and mail without affecting members',async({page},info)=>{
 const f=await setup(page,'admin','stars'),fixture=syntheticOperations();f.live.operations=fixture;
 await locate(page,'/admin/operations');
 const root=page.locator('.pc-ops--star'),nav=root.getByRole('navigation',{name:'运行与安全功能'});
 const tab=(name:string)=>nav.getByRole('button',{name,exact:true});
 await expect(tab('服务概览')).toHaveCSS('background-color','rgb(83, 52, 135)');
 await expect(tab('服务概览')).toHaveCSS('color','rgb(255, 255, 255)');
 const runtime=root.getByRole('region',{name:'轻量运行与请求指标'});
 await expect(runtime.locator('svg rect').first()).toHaveCSS('fill','rgb(83, 52, 135)');
 const alerts=root.getByText(/^去重事件/);await alerts.press('Enter');
 await expect(alerts).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(root.locator('.pc-ops-alert--active')).toHaveCSS('background-color','rgb(255, 248, 235)');
 await expect(root.locator('.pc-ops-alert--resolved').first()).toHaveCSS('background-color','rgb(247, 250, 248)');
 await page.screenshot({path:info.outputPath('star-operations-overview.png')});
 await tab('备份与保留').press('Enter');
 await expect(root.locator('.form-grid')).toHaveCSS('background-color','rgb(245, 237, 248)');
 const files=root.getByRole('button',{name:/^备份文件与校验证据/});await files.press('Enter');
 const rows=root.getByRole('region',{name:/^备份文件与校验证据/}).locator('.pc-ops-ledger-row');
 await expect(rows).toHaveCount(5);
 await root.getByRole('navigation',{name:'备份文件与校验证据分页'}).getByRole('button',{name:'下一页'}).press('Enter');
 await expect(rows).toHaveCount(4);await expect(files).toHaveAttribute('aria-expanded','true');
 await page.screenshot({path:info.outputPath('star-operations-backups-wide.png'),fullPage:true});
 await page.setViewportSize({width:410,height:740});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('star-operations-backups-narrow.png'),fullPage:true});
 await tab('邮件服务').press('Enter');
 await expect(root.getByRole('region',{name:'告警邮件投递状态'})).toBeVisible();
 await expect(root.getByRole('button',{name:'发送管理员测试邮件'})).toBeDisabled();
 expect(fixture.attempts).toHaveLength(0);
 await locate(page,'/admin/members');await expect(page.getByRole('heading',{name:'成员与邀请',exact:true})).toBeVisible();
 await expect(root).toHaveCount(0);
});

test('operations followup: readable evidence, isolated policy conflict and no maintenance action',async({page},info)=>{
 await page.setViewportSize({width:1282,height:891});
 const f=await setup(page,'admin'),fixture=syntheticOperations();f.live.operations=fixture;
 await locate(page,'/admin/operations');
 const mode=page.getByRole('navigation',{name:'运行与安全功能'});
 const choose=(name:string)=>mode.getByRole('button',{name,exact:true}).click();
 await expect(page.getByRole('region',{name:'服务概览'})).toContainText('1 条');
 const runtime=page.getByRole('region',{name:'轻量运行与请求指标'});
 await expect(runtime.getByRole('definition').filter({hasText:'14.5%'})).toBeVisible();
 await expect(runtime.getByText('合成采集技术说明')).toBeHidden();
 await runtime.getByText('阈值与采集说明',{exact:true}).press('Enter');
 await expect(runtime.getByText('合成阈值')).toBeVisible();
 await page.getByText(/^去重事件/).click();
 const active=page.locator('.pc-ops-alert--active'),resolved=page.locator('.pc-ops-alert--resolved');
 await expect(active).toContainText('备份磁盘空间不足');await expect(active).toContainText('待处理');
 await expect(resolved).toHaveCount(18);
 for(const label of Object.values(fixture.knownAlerts))await expect(page.getByText(label,{exact:true})).toBeVisible();
 await expect(resolved.filter({hasText:'其他运维告警'})).toContainText('代码：NEW_OPS_CODE');
 await expect(resolved.filter({hasText:'OSS 备份尚未校验'})).toContainText(/首次.+最近.+恢复/);
 await page.screenshot({path:info.outputPath('operations-evidence-wide.png'),fullPage:true});
 await choose('备份与保留');
 const backupToggle=page.getByRole('button',{name:/^备份文件与校验证据/}),previewToggle=page.getByRole('button',{name:/^查看保留预览/});
 const backups=page.getByRole('region',{name:/^备份文件与校验证据/}),preview=page.getByRole('region',{name:/^查看保留预览/});
 const backupPager=page.getByRole('navigation',{name:'备份文件与校验证据分页'}),previewPager=page.getByRole('navigation',{name:'查看保留预览分页'});
 const rows='.pc-ops-ledger-row';
 await backupToggle.press('Enter');await expect(backups.getByText('本地已校验',{exact:true})).toBeVisible();
 await previewToggle.click();await expect(preview.getByText('受保护：合成恢复点')).toBeVisible();
 await expect(backups.locator(rows)).toHaveCount(5);await expect(preview.locator(rows)).toHaveCount(5);
 await backupPager.getByRole('button',{name:'下一页'}).press('Enter');
 await expect(backupToggle).toHaveAttribute('aria-expanded','true');await expect(backups.locator(rows)).toHaveCount(4);
 await expect(backupPager.getByRole('button',{name:'下一页'})).toBeDisabled();await expect(previewPager).toContainText('第 1 / 3 页');
 await previewPager.getByRole('button',{name:'下一页'}).click();await previewPager.getByRole('button',{name:'下一页'}).click();
 await expect(previewToggle).toHaveAttribute('aria-expanded','true');await expect(preview.locator(rows)).toHaveCount(2);
 await expect(backupPager).toContainText('第 2 / 2 页');
 expect(fixture.attempts).toHaveLength(0);
 await page.screenshot({path:info.outputPath('operations-paged-wide.png'),fullPage:true});
 await page.setViewportSize({width:410,height:740});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('operations-paged-narrow.png'),fullPage:true});
 await page.setViewportSize({width:1282,height:891});
 fixture.counts.backup=3;fixture.counts.preview=6;
 await page.getByRole('button',{name:'重新读取状态'}).click();
 await expect(backups.locator(rows)).toHaveCount(3);await expect(backupPager).toHaveCount(0);
 await expect(previewPager).toContainText('第 2 / 2 页');await expect(preview.locator(rows)).toHaveCount(1);
 const keep=page.getByRole('spinbutton',{name:'至少保留最近份数'}),save=page.getByRole('button',{name:'只保存预览规则'});
 await expect(save).toBeDisabled();await keep.fill('9');
 await choose('服务概览');await choose('备份与保留');await expect(keep).toHaveValue('9');
 await save.click();await expect(page.getByRole('alert')).toContainText('合成规则已更新');await expect(keep).toHaveValue('9');
 await page.getByRole('button',{name:'重新读取状态'}).click();await expect(keep).toHaveValue('9');
 await page.getByRole('button',{name:'重置为已读取规则'}).click();await expect(keep).toHaveValue('7');
 await keep.fill('9');await save.click();await expect(page.getByText('规则版本 4')).toBeVisible();
 expect(fixture.attempts.map(({version,keepNewest})=>[version,keepNewest])).toEqual([[2,9],[3,9]]);
 await expect(page.getByText(/没有删除文件/)).toBeVisible();await expect(save).toBeDisabled();
 await page.screenshot({path:info.outputPath('operations-policy-wide.png'),fullPage:true});
 await page.setViewportSize({width:410,height:740});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('operations-policy-narrow.png'),fullPage:true});
});

test('admin ai: desktop quota uses six per page and retries the applied query',async({page},info)=>{
 await page.setViewportSize({width:1282,height:891});
 const f=await setup(page,'admin');
 for(let i=1;i<=8;i++){
   const reply=await page.request.post(origin+'/api/auth/register',{data:{email:`quota-layout-${i}@example.test`,password:'Synthetic-Browser-Only-123!',displayName:`合成额度名单 ${i}`}});
   expect(reply.status()).toBe(201);
 }
 await locate(page,'/admin/ai');
 await page.getByRole('button',{name:'成员额度',exact:true}).click();
 const quota=page.getByRole('region',{name:'AI 对话额度'}),tools=quota.locator('.pc-quota-tools');
 const query=tools.getByLabel('搜索成员'),submit=tools.getByRole('button',{name:'搜索',exact:true});
 const pager=tools.getByRole('navigation',{name:'成员额度分页'}),next=pager.getByRole('button',{name:'下一页'}),previous=pager.getByRole('button',{name:'上一页'});
 const rows=quota.locator('.quota-table tbody tr');
 await expect(tools.getByRole('heading',{name:'成员列表'})).toBeVisible();
 await query.fill('合成额度名单');await submit.click();
 await expect(tools.getByText('共 8 人')).toBeVisible();
 await expect(rows).toHaveCount(6);await expect(previous).toBeDisabled();
 expect(f.live.quotaQueries.at(-1)).toEqual({query:'合成额度名单',page:0,size:6});
 const [inputBox,submitBox,pageBox]=await Promise.all([query.boundingBox(),submit.boundingBox(),next.boundingBox()]);
 const bottoms=[inputBox,submitBox,pageBox].map(box=>box!.y+box!.height);
 expect(Math.max(...bottoms)-Math.min(...bottoms)).toBeLessThanOrEqual(2);
 await page.screenshot({path:info.outputPath('admin-ai-quota-six-wide.png')});
 await query.fill('未提交的搜索');
 f.live.quotaReadFailure=true;await next.click();
 await expect(quota.getByRole('alert')).toContainText('读取成员失败');
 await expect(rows).toHaveCount(0);await expect(quota.getByText('没有找到成员。')).toHaveCount(0);
 f.live.quotaReadFailure=false;await quota.getByRole('button',{name:'重试成员查询'}).click();
 await expect(pager).toContainText('2 / 2 页');await expect(rows).toHaveCount(2);await expect(next).toBeDisabled();
 expect(f.live.quotaQueries.slice(-2)).toEqual([{query:'合成额度名单',page:1,size:6},{query:'合成额度名单',page:1,size:6}]);
 f.live.quotaClampOnce=true;await quota.getByRole('button',{name:'刷新额度'}).click();
 await expect(pager).toContainText('1 / 2 页');
 expect(f.live.quotaQueries.slice(-2)).toEqual([{query:'合成额度名单',page:1,size:6},{query:'合成额度名单',page:0,size:6}]);
 await next.click();await expect(pager).toContainText('2 / 2 页');
 await query.fill('quota-layout-8');await submit.click();
 await expect(rows).toHaveCount(1);await expect(pager).toHaveCount(0);
 expect(f.live.quotaQueries.at(-1)).toEqual({query:'quota-layout-8',page:0,size:6});
 await page.setViewportSize({width:410,height:740});
 await query.fill('合成额度名单');await submit.click();
 await expect(quota.locator('.quota-cards article')).toHaveCount(6);
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await expect(next).toBeVisible();await page.screenshot({path:info.outputPath('admin-ai-quota-six-narrow.png'),fullPage:true});
});

test('Windows star members themes invitations and embedded governance without affecting operations',async({page},info)=>{
 const f=await setup(page,'admin','stars');
 f.live.invitationRows=Array.from({length:8},(_,i)=>({
  id:'star-invite-'+i,email:`star-${i}@example.test`,createdBy:'合成管理员',expiresAt:new Date(Date.now()+86400000).toISOString(),
  acceptedAt:i===1?new Date().toISOString():null,revokedAt:null,deliveryStatus:'SENT',retryAt:null,
 }));
 await locate(page,'/admin/members');
 const root=page.locator('.pc-members--star'),tabs=root.getByRole('navigation',{name:'成员与邀请功能'});
 await expect(root).toBeVisible();
 await expect(tabs.getByRole('button',{name:'邀请记录'})).toHaveCSS('background-color','rgb(83, 52, 135)');
 const ledger=root.getByRole('region',{name:'最近邀请记录'});
 await expect(ledger.locator('.plan-tag-pill')).toHaveCount(6);
 await expect(ledger.getByRole('list',{name:'邀请列表'}).getByText('已接受',{exact:true})).toBeVisible();
 await ledger.getByRole('button',{name:'下一页'}).press('Enter');await expect(ledger.locator('.plan-tag-pill')).toHaveCount(2);
 await root.getByRole('button',{name:'创建邀请',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'创建邀请'});
 await expect(dialog.getByLabel('受邀邮箱')).toBeFocused();
 await expect(dialog.locator('.sheet-header')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await page.keyboard.press('Escape');await expect(dialog).toBeHidden();
 await page.screenshot({path:info.outputPath('members-star-wide.png')});
 await tabs.getByRole('button',{name:'成员状态'}).press('Enter');
 await expect(root.getByRole('list',{name:'成员列表'})).toBeVisible();
 await expect(root.locator('.governance-tools')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await page.setViewportSize({width:410,height:730});
 await tabs.getByRole('button',{name:'操作记录'}).press('Enter');
 await expect(root.getByRole('heading',{name:'成员状态操作记录'})).toBeVisible();
 await expect(root.getByRole('combobox',{name:'操作类型'})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('members-star-audit-narrow.png')});
 await locate(page,'/admin/operations');await expect(root).toHaveCount(0);
});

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
 await confirm.getByRole('checkbox').check();
 const reason=confirm.getByLabel('变更原因');
 await expect(confirm.locator('.grow-field textarea')).toHaveCount(1);
 await expect(reason).toHaveAttribute('maxlength','500');await expect(reason).toHaveAttribute('required','');
 await reason.fill('   ');await expect(confirm.getByRole('button',{name:'确认变更成员状态'})).toBeDisabled();
 await reason.fill('合成界面验收');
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
 await expect(page.locator('.operations-page .pagination-bar')).toContainText(/共 \d+ 人/);
 await expect(page.getByRole('button',{name:/[上下]一页成员/})).toHaveCount(0);
 await page.getByRole('button',{name:'成员审计',exact:true}).click();
 await expect(page.locator('.operations-page .pagination-bar')).toContainText(/共 \d+ 条/);
 await expect(page.getByRole('button',{name:/[上下]一页审计/})).toHaveCount(0);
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

test('Windows star admin overview keeps Beijing range, true zero and missing dates distinct',async({page},info)=>{
 await page.clock.setFixedTime(new Date('2026-12-01T16:15:00Z'));
 const f=await setup(page,'admin','stars',true);await locate(page,'/admin');
 const root=page.locator('.pc-admin-home--star'),panel=root.getByRole('region',{name:'注册增长与官网访问'});
 await expect(root).toBeVisible();await expect(summary(page).locator('dd').first()).toHaveText('3');
 const month=panel.getByRole('button',{name:'近30日'});await month.press('Enter');
 await expect(panel.getByText(/北京时间 2026-11-03 至 2026-12-02/)).toBeVisible();
 await expect(month).toHaveCSS('background-color','rgb(83, 52, 135)');await expect(month).toHaveCSS('color','rgb(255, 255, 255)');
 expect(f.live.metricQueries.slice(-2).every(q=>q.from==='2026-11-03'&&q.to==='2026-12-02')).toBe(true);
 const pv=panel.locator('.trend').filter({has:page.getByRole('heading',{name:'官网有效浏览PV',exact:true})});
 await pv.locator('summary').press('Enter');
 await expect(pv.locator('summary')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(pv.getByText(/天无记录，未按 0 计/)).toBeVisible();
 await page.screenshot({path:info.outputPath('admin-star-wide.png')});
 await page.setViewportSize({width:410,height:720});
 const next=pv.getByRole('button',{name:'下一页'});await next.press('Enter');await next.press('Enter');
 await expect(pv.getByRole('row',{name:'2026-11-03 0'})).toBeVisible();
 await expect(pv.getByRole('row',{name:/2026-11-04/})).toHaveCount(0);
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await pv.getByRole('table').scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('admin-star-table-narrow.png')});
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

test('compact admin shell keeps one narrow navigation height and opens AI usage directly',async({page},info)=>{
 await page.setViewportSize({width:410,height:730});
 const f=await setup(page,'admin');f.live.overviewActive=true;await locate(page,'/admin');
 const nav=entries(page),heights=()=>nav.getByRole('link').evaluateAll(items=>items.map(el=>el.getBoundingClientRect().height));
 const link=actions(page).getByRole('link',{name:/查看 AI 请求/});
 await expect(link).toHaveAttribute('href','#/admin/ai?section=usage');
 const baseline=await heights();expect(baseline).toHaveLength(5);expect(Math.max(...baseline)).toBeLessThan(45);
 await link.press('Enter');await expect(page).toHaveURL(/#\/admin\/ai\?section=usage$/);
 await expect(page.getByRole('button',{name:'用量查询',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('region',{name:'AI 用量与运行状态'})).toBeVisible();
 expect(await heights()).toEqual(baseline);
 for(const [label] of destinations.filter(([label])=>label!=='AI资源与用量')){
  await nav.getByRole('link',{name:new RegExp('^'+label)}).click();await expect(page.getByRole('heading',{name:label,exact:true})).toBeVisible();
  expect(await heights()).toEqual(baseline);
 }
 await locate(page,'/admin/ai?section=unknown');await expect(page.getByRole('button',{name:'运行策略',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.screenshot({path:info.outputPath('admin-shell-narrow.png')});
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
  await pv.locator('summary').click();
  await uv.locator('summary').press('Enter');
  await expect(panel.locator('.date-value-trend')).toHaveCount(3);
  await expect(pv.getByText(/天无记录，未按 0 计/)).toBeVisible();
  await expect(pv.getByRole('cell',{name:'1,234',exact:true}).first()).toBeVisible();
  await expect(uv.getByRole('cell',{name:'321',exact:true}).first()).toBeVisible();
  for(const metric of [registration,pv,uv]){
   const data=metric.getByRole('table');
   await expect(data).toHaveCSS('font-variant-numeric','tabular-nums');
   await expect(data.getByRole('columnheader')).toHaveCount(2);
   await expect(data.locator('tbody tr').first().getByRole('cell').last()).toHaveCSS('text-align','right');
  }
  const pvPager=pv.getByRole('navigation'),uvPager=uv.getByRole('navigation');
  for(const metric of [pv,uv])await expect(metric.locator('tbody tr')).toHaveCount(7);
  for(const pagination of [pvPager,uvPager])await expect(pagination).toContainText('第 1 / 3 页');
  await pvPager.getByRole('button',{name:'下一页'}).press('Enter');await pvPager.getByRole('button',{name:'下一页'}).press('Enter');
  await expect(pv.locator('tbody tr')).toHaveCount(6);
  await expect(pvPager.getByRole('button',{name:'下一页'})).toBeDisabled();await expect(uvPager).toContainText('第 1 / 3 页');
  const zero=pv.getByRole('row',{name:`${dayOffset(today,-29)} 0`}).locator('.zero-value');
  await expect(zero).toHaveText('0');
  await expect(pv.getByText(dayOffset(today,-28),{exact:true})).toHaveCount(0);
  await near7.click();await applied(dayOffset(today,-6),today);await expect(dates.first()).toHaveText(today);await expect(pager).toHaveCount(0);
  await expect(pvPager).toHaveCount(0);await expect(uvPager).toHaveCount(0);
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
 const admin=await setup(page,'admin','stars');
 const baseURL=new URL(page.url()).origin;
 const memberPage=await context.browser()!.newPage({baseURL});
 const secondPage=await context.browser()!.newPage({baseURL});
 try{
  const member=await setup(memberPage,'member');
  const second=await setup(secondPage,'secondAdmin','simple');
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
  await expect(page.getByRole('heading',{name:'反馈处理',exact:true})).toHaveCSS('font-size','22.4px');
  const list=page.getByRole('region',{name:'反馈列表'});
  const rows=list.locator('[data-feedback-item]'),pager=list.getByRole('group',{name:'反馈记录分页'});
  const group=list.getByRole('group',{name:'反馈分组'}),pending=group.getByRole('button',{name:'待处理',exact:true}),handled=group.getByRole('button',{name:'已处理',exact:true});
  await expect(pending).toHaveAttribute('aria-pressed','true');
  await expect(pending).toHaveCSS('background-color','rgb(83, 52, 135)');
  await expect(pending).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(list.locator('.feedback-filters')).toHaveCSS('background-color','rgb(245, 237, 248)');
  await handled.press('Enter');await expect(list.getByText('暂无已处理反馈。')).toBeVisible();
  await pending.press('Enter');
  await expect(rows).toHaveCount(5);
  await expect(rows.first().getByText('待处理',{exact:true})).toBeVisible();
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
  const longHistory='合成处理记录。\n'.repeat(100);
  expect((await secondPage.request.put(origin+'/api/admin/feedback/'+id,{headers:second.live.headers,data:{status:'OPEN',body:longHistory,version:0}})).status()).toBe(200);
  await rows.first().press('Enter');
  const sheet=page.getByRole('dialog',{name:'处理反馈'});
  await expect(sheet).toHaveClass(/pc-admin-feedback-sheet--star/);
  await expect(sheet.locator('.sheet-footer')).toHaveCSS('background-color','rgb(245, 237, 248)');
  await expect(sheet.getByRole('button',{name:'关闭面板'})).toBeFocused();
  await expect(sheet.getByRole('heading',{name:'反馈原文'})).toBeVisible();
  await expect(sheet.getByRole('heading',{name:'补充与处理记录'})).toBeVisible();
  await expect(sheet.getByRole('heading',{name:'更新状态与回复'})).toBeVisible();
  await expect(sheet.getByText('窗口没有变化。',{exact:true})).toBeVisible();
  const diag=sheet.locator('summary').filter({hasText:'诊断摘要与反馈编号'});
  await expect(sheet.getByText(/"clientVersion"/)).toBeHidden();
  await diag.press('Enter');await expect(sheet.getByText(/"clientVersion"/)).toBeVisible();
  const draft=sheet.getByRole('textbox',{name:'处理说明'});
  const save=sheet.getByRole('button',{name:'保存处理记录'});
  const reload=sheet.getByRole('button',{name:'读取最新记录（保留输入）'});
  const footer=sheet.locator('.sheet-footer'),reading=sheet.locator('.sheet-content');
  async function checkReplyLayout(){
   const geometry=await footer.evaluate(node=>{
    const rect=(part:string)=>node.querySelector(part)!.getBoundingClientRect().toJSON() as {x:number;y:number;right:number;bottom:number;height:number;width:number};
    const font=(part:string)=>{const style=getComputedStyle(node.querySelector(part)!);return [style.fontSize,style.fontWeight,style.lineHeight,style.color];};
    return {head:rect('h3'),read:rect('.pc-admin-reply-read'),state:rect('.select-trigger'),stateLabel:rect('.select-label'),bodyLabel:rect('.grow-field label'),body:rect('textarea'),save:rect('button[type="submit"]'),labelStyle:font('.select-label'),noteStyle:font('.grow-field label')};
   });
   expect(Math.abs(geometry.stateLabel.x-geometry.bodyLabel.x)).toBeLessThan(2);
   expect(Math.abs(geometry.stateLabel.y+geometry.stateLabel.height/2-geometry.state.y-geometry.state.height/2)).toBeLessThan(2);
   expect(geometry.labelStyle).toEqual(geometry.noteStyle);
   expect(geometry.read.x).toBeGreaterThan(geometry.head.right);
   expect(geometry.body.width).toBeGreaterThan(geometry.state.width*2);
   expect(geometry.read.bottom).toBeLessThan(geometry.state.y);
   expect(geometry.save.y).toBeGreaterThan(geometry.body.bottom);
  }
  await checkReplyLayout();
  await page.screenshot({path:info.outputPath('admin-feedback-reply-wide.png')});
  async function choose(name:string){
   await sheet.getByRole('combobox',{name:'更新状态'}).click();
   await sheet.getByRole('option',{name,exact:true}).click();
  }
  await page.setViewportSize({width:410,height:540});
  await page.screenshot({path:info.outputPath('admin-feedback-star-reply-narrow.png')});
  await checkReplyLayout();
  await draft.fill('长回复输入。\n'.repeat(150));
  await expect.poll(()=>draft.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
  const beforeScroll=(await footer.boundingBox())!.y;
  await reading.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await expect.poll(()=>reading.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  expect(Math.abs((await footer.boundingBox())!.y-beforeScroll)).toBeLessThan(1);
  await expect(save).toBeInViewport();
  await page.screenshot({path:info.outputPath('admin-feedback-fixed-footer-short.png')});
  await draft.fill('');
  await choose('已解决');await expect(save).toBeDisabled();
  await draft.fill('合成管理员输入，应在冲突后保留。');
  const latest=await admin.api('/feedback/'+id);
  expect(latest.status()).toBe(200);
  expect((await secondPage.request.put(origin+'/api/admin/feedback/'+id,{headers:second.live.headers,data:{
    status:'IN_PROGRESS',body:'另一位合成管理员已开始处理。',version:(await latest.json()).ticket.version,
  }})).status()).toBe(200);
  await save.click();
  await expect(sheet.getByRole('alert')).toContainText('当前文字仍保留');
  await expect(reload).toHaveClass(/needs-read/);await expect(reload).toBeInViewport();await expect(save).toBeInViewport();
  await expect(reload).toHaveCSS('border-top-color','rgb(83, 52, 135)');
  await expect(reload).toHaveCSS('background-color','rgb(245, 237, 248)');
  await expect(draft).toHaveValue('合成管理员输入，应在冲突后保留。');await expect(save).toBeDisabled();
  await reload.click();
  await expect(sheet.getByRole('status').filter({hasText:'处理说明已保留'})).toBeVisible();
  await expect(sheet.getByText('另一位合成管理员已开始处理。')).toBeVisible();
  await expect(draft).toHaveValue('合成管理员输入，应在冲突后保留。');
  await choose('已解决');await save.click();
  await expect(sheet.getByText('处理记录已保存。')).toBeVisible();
  await expect(sheet.getByText('合成管理员输入，应在冲突后保留。')).toBeVisible();
  await expect(sheet.getByText('管理员处理',{exact:true})).toHaveCount(3);
  await page.setViewportSize({width:1282,height:891});
  await page.screenshot({path:info.outputPath('admin-feedback-detail-wide.png')});
  await page.setViewportSize({width:410,height:730});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('admin-feedback-detail-narrow.png')});
  await page.keyboard.press('Escape');await expect(sheet).toBeHidden();await expect(list.getByRole('heading',{name:'反馈列表'})).toBeFocused();
  await expect(rows).toHaveCount(5);await expect(list.getByText('共 6 条')).toBeVisible();
  await page.screenshot({path:info.outputPath('admin-feedback-list.png'),fullPage:true});
  await list.getByRole('combobox',{name:'处理状态'}).click();await page.getByRole('option',{name:'全部状态',exact:true}).click();
  await pager.getByRole('button',{name:'下一页'}).click();await expect(rows).toHaveCount(1);
  await rows.first().press('Enter');await expect(draft).toBeVisible();
  await choose('已关闭');await draft.fill('最后一条进入已处理队列。');await save.click();
  await expect(sheet.getByText('处理记录已保存。')).toBeVisible();await page.keyboard.press('Escape');
  await expect(rows).toHaveCount(5);await expect(pager).toHaveCount(0);await expect(list.getByText('共 5 条')).toBeVisible();
  await handled.press('Enter');await expect(rows).toHaveCount(2);
  await expect(rows.filter({hasText:'已解决'})).toHaveCount(1);await expect(rows.filter({hasText:'已关闭'})).toHaveCount(1);
  admin.live.feedbackListFailure=true;
  await list.getByRole('combobox',{name:'处理状态'}).click();await page.getByRole('option',{name:'已解决',exact:true}).click();
  await expect(list.getByRole('alert')).toContainText('合成反馈列表暂不可用');
  await expect(rows).toHaveCount(0);
  admin.live.feedbackListFailure=false;await list.getByRole('button',{name:'刷新列表'}).click();
  await expect(rows).toHaveCount(1);await expect(rows.first().getByText('已解决',{exact:true})).toBeVisible();
  await locate(memberPage,'/feedback');await expect(memberPage.getByRole('heading',{name:'反馈与诊断'})).toBeVisible();
  await expect(memberPage.getByRole('button',{name:'我的反馈'})).toBeVisible();await expect(memberPage.locator('.pc-admin-feedback')).toHaveCount(0);
  await locate(secondPage,'/admin/feedback');await expect(secondPage.getByRole('heading',{name:'反馈列表'})).toBeVisible();
  await expect(secondPage.locator('.pc-admin-feedback--star')).toHaveCount(0);
  await expect(secondPage.getByRole('combobox',{name:'处理状态',exact:true})).toBeVisible();
  const states=admin.live.requests.filter(item=>item.path==='/api/admin/feedback/'+id).map(item=>item.status);
  expect(states).toContain(409);
  await writeFile(info.outputPath('real-feedback-handling.json'),JSON.stringify({created:7,pageSize:5,scope:'isolated',conflict:409,replyRetained:true,finalStatus:'RESOLVED'}));
 }finally{await memberPage.close();await secondPage.close();}
});

test('web feedback keeps exact status filters without the desktop footer',async({page})=>{
 const f=await setup(page,'admin','simple',false,false,false);
 await page.getByRole('button',{name:'更多',exact:true}).click();
 await page.getByRole('link',{name:'管理中心',exact:true}).click();
 await entries(page).getByRole('link',{name:/^反馈处理/}).click();
 const list=page.getByRole('region',{name:'管理员处理'});
 const filter=list.getByRole('combobox',{name:'处理状态',exact:true});
 await expect(filter).toBeVisible();await expect(filter).toHaveText('全部');
 await filter.click();await list.getByRole('option',{name:'处理中',exact:true}).click();
 await expect.poll(()=>f.live.requests.some(item=>item.path.includes('/api/admin/feedback?status=IN_PROGRESS')&&item.status===200)).toBe(true);
 await expect(list.getByRole('group',{name:'反馈分组'})).toHaveCount(0);
 await expect(page.locator('.sheet-footer')).toHaveCount(0);
});
