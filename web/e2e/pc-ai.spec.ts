import {test,expect,type Page,type Locator} from '@playwright/test';
import type {AiDraft,AiMode,AiSession} from '../src/aiPlanning';
import type {WorkspaceContent} from '../src/aiWorkbench';

const sid='10000000-0000-4000-8000-000000000001',owner='pc-ai-synthetic',server='http://127.0.0.1:43192';
const begin='2026-11-22',end='2026-12-10';
const person={id:owner,email:'pc-ai-synthetic@example.test',displayName:'PC AI 模拟账号',role:'USER',emailVerified:true};
const limits={items:100,stages:30,draftChars:128000,workspaceBytes:245760,contextChars:16000};
const sample=(mode:AiMode='PLAN'):AiDraft=>({schemaVersion:1,mode,revision:0,title:'合成阶段草稿',startDate:mode==='PLAN'?begin:null,endDate:mode==='PLAN'?end:null,restDays:mode==='PLAN'?[7]:[],stages:mode==='ROUTE'?[{localId:'s1',title:'基础阶段'},{localId:'s2',title:'实践阶段'}]:[],items:Array.from({length:21},(_,i)=>({localId:`i${i}`,title:`合成事项 ${i+1}`,note:'合成事项说明，帮助检查长内容是否被折叠。',dueDate:mode==='ROUTE'?null:begin,plannedMinutes:30,stageId:mode==='ROUTE'?'s1':null,prerequisites:[]}))});
const material=(draft:AiDraft)=>({format:'plan-cabin-ai-collaboration',schemaVersion:1,reference:'synthetic-reference',mode:draft.mode,instructions:'仅调整合成事项',protectedItemIds:[],draft,prompt:'合成协作'});
type Request={path:string;method:string;query:string|null;body:string|null};
async function fixture(page:Page,{enabled=true,existing=false,mode='PLAN',theme='simple',adjustment=false,native=true,guided=false,coverage=false,repairFlow=false,agentStudy=false,natural=false,automation=false}:{enabled?:boolean;existing?:boolean;mode?:AiMode;theme?:string;adjustment?:boolean;native?:boolean;guided?:boolean;coverage?:boolean;repairFlow?:boolean;agentStudy?:boolean;natural?:boolean;automation?:boolean}={}){
 let value:AiSession|null=existing?{id:sid,mode,recommendedMode:mode,version:0,draft:sample(mode),applied:null,requirementsText:'已记录目标和时间，保留每周休息日。',expiresAt:'2027-01-02T00:00:00Z',turns:Array.from({length:18},(_,i)=>({id:`turn-${i}`,state:'SUCCEEDED',message:`历史要求 ${i+1}`,reply:'这是一段不会调用外部服务的合成回复，用来验收长历史。'.repeat(6),error:null,createdAt:'2026-11-22T00:00:00Z'}))}:null;
 const calls:{path:string;method:string;body:any}[]=[];
 if(value&&adjustment)value.adjustment={original:sample(mode),protectedItems:['i0'],path:'/plans/alpha'};
 let unblock:()=>void=()=>undefined,held:Promise<void>|null=null;
 let conflictOnUpdate=false;
 let conflictOnDelete=false;
 const cloud=new Map(Array.from({length:12},(_,i)=>{const id=`cloud-${i+1}`;return [id,{id,name:`合成云端草稿 ${i+1}`,version:1,updatedAt:'2026-11-22T00:00:00Z',processing:false,adjustment:false,content:{schemaVersion:1,mode,message:'',importJson:'',draft:sample(mode),sourceSessionId:null,sourceVersion:null}}];}));
 const respond=async(req:Request)=>{
  const reply=(data:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const p=req.path,m=req.method,body=req.body?JSON.parse(req.body):{};
  if(p==='/api/auth/refresh')return reply({accessToken:'local-pc-ai-fixture',expiresInSeconds:3600,user:person});
  if(p==='/api/auth/config')return reply({invitationEnabled:true,aiEnabled:true,planRestDaysEnabled:true,todoEnabled:true,apiVersion:1});
  if(p==='/api/auth/me')return reply(person);
  if(m!=='GET')calls.push({path:p,method:m,body});
  if(p==='/api/ai/capabilities')return reply({available:enabled,message:'AI 暂未开放，可继续手动创建或导入草稿。',maxInputChars:8000,adjustmentEnabled:true,intentEnabled:true,requirementsEnabled:true,conversationTitleEnabled:true,planCoverageEnabled:coverage,longPlanningEnabled:true,collaborationEnabled:true,naturalConversationEnabled:natural,automaticLongPlanningEnabled:automation,limits});
  if(p==='/api/ai/quota')return reply({dailyLimit:enabled?20:0,remaining:enabled?18:0,used:enabled?2:0,pending:0});
  if(p==='/api/ai/sessions'&&m==='GET')return reply(value?[{id:sid,title:value.title,mode:value.mode,createdAt:'2026-11-22T00:00:00Z',updatedAt:'2026-11-22T00:00:00Z',adjustment:false,applied:false,processing:false}]:[]);
  if(p==='/api/ai/sessions'&&m==='POST'){value={id:sid,mode:body.mode,recommendedMode:null,version:0,draft:null,applied:null,turns:[],requirementsText:'',expiresAt:'2027-01-02T00:00:00Z'};return reply(value,201);}
  if(p===`/api/ai/sessions/${sid}`&&value&&m==='GET')return reply(value);
  if(p===`/api/ai/sessions/${sid}`&&value&&m==='DELETE'){
   if(conflictOnDelete){conflictOnDelete=false;return reply({message:'对话已变化，请刷新后删除。'},409);}
   if(new URLSearchParams(req.query??'').get('version')!==String(value.version))return reply({message:'对话版本不匹配。'},409);
   value=null;
   return {status:204,headers:{},body:''};
  }
  if(p===`/api/ai/sessions/${sid}/title`&&m==='PUT'&&value){
   if(body.version!==value.version)return reply({message:'对话已变化，请刷新后重试改名。'},409);
   value.title=body.title;
   value.version++;
   return reply(value);
  }
  if(guided&&p.endsWith('/mode')&&m==='PUT'&&value){value.mode=body.mode;value.version++;return reply(value);}
  if(p.endsWith('/requirements')&&value){value.requirementsText=body.text;value.version++;return reply(value);}
  if(p.endsWith('/draft')&&value){value.draft=JSON.parse(body.draftJson);value.version++;return reply(value);}
  if(p.endsWith('/long-plan/automation')&&value?.longPlan&&automation){
   value.longPlan.autoState=body.enabled?'RUNNING':'PAUSED';value.version++;
   return reply(value);
  }
  if(p.endsWith('/jobs')&&value){
   if(held)await held;
   if(natural){
    const job={id:'natural-'+ ++value.version,state:'RUNNING',error:null};
    value.turns.push({...job,message:body.message,reply:null,createdAt:'2026-11-22T00:00:00Z'});
    return reply(job,202);
   }
   if(repairFlow){
    const attempt={number:1,state:'REJECTED',reason:'DRAFT_INVALID',inputChars:300,outputChars:219,inputTokens:150,outputTokens:90,durationMs:22,validationHint:'第2项引用了不存在的前置事项。',fieldPath:'$.draft.items[1].prerequisites'};
    const dialogue=body.intent==='DIALOGUE', revise=body.intent==='REVISE';
    value.version++;
    value.turns.push({
     id:`repair-${value.version}`,state:dialogue?'SUCCEEDED':revise?'FAILED':'RUNNING',message:body.message,
     reply:dialogue?'先做两次对照观察，再确定练习重点。':revise?'已保存一份计划。':null,error:revise?'INVALID_OUTPUT':null,
     createdAt:'2026-11-22T00:00:00Z',diagnostic:dialogue?undefined:{
      requestId:'synthetic-repair-request',reason:'DRAFT_INVALID',attempts:2,repairing:!revise,replyOnly:revise,
      details:revise?[attempt,{...attempt,number:2}]:[attempt],
     },
    });
    return reply(value,202);
   }
   if(coverage&&body.coverage){
    value.coverage=body.coverage;
    const complete=body.coverage.frequency==='WEEKLY';
    const expectedDays=agentStudy?18:1;
    const report={complete,scheduledDays:complete?expectedDays:0,expectedDays,calendarChanged:false,missingDates:complete?[]:[body.coverage.startDate],weeks:[],restDates:[],outsideDates:[],overLimit:complete?[]:[{date:body.coverage.startDate,minutes:120}]};
    value.coverageIssue=complete?null:{intent:body.intent,report};
    value.draftCoverage=complete?report:null;
    if(complete)value.draft=sample(value.mode??'PLAN');
    if(complete&&agentStudy&&value.draft){
     const titles=['对话原型','工具调用','评估与收尾'];
     value.draft={...value.draft,title:'Agent 开发六周练习',startDate:body.coverage.startDate,endDate:body.coverage.endDate,restDays:body.coverage.restDays,
       items:value.draft.items.slice(0,18).map((item,i)=>({...item,title:`第 ${Math.floor(i/3)+1} 周 · ${titles[i%3]}`,
         dueDate:new Date(Date.parse(body.coverage.startDate)+(7*Math.floor(i/3)+2*(i%3))*86400000).toISOString().slice(0,10),plannedMinutes:body.coverage.dailyMinutes}))};
    }
    value.version++;
    value.turns.push({id:`coverage-${value.version}`,state:complete?'SUCCEEDED':'FAILED',message:body.message,reply:complete?'已按确认的每周频率生成。':null,error:complete?null:'COVERAGE_MISMATCH',createdAt:'2026-11-22T00:00:00Z'});
    return reply(value,202);
   }
   if(guided){
    const first=value.turns.length===0;
    value.version++;
    value.title??='六周练习计划';
    value.recommendedMode='PLAN';
    if(body.intent==='GENERATE') value.draft=sample(value.mode??'PLAN');
    value.turns.push({id:`guided-${value.version}`,state:'SUCCEEDED',message:body.message,reply:first?'适合按天安排。':'已记录你的练习偏好。',error:null,createdAt:'2026-11-22T00:00:00Z',followUp:first?{question:'你想先练哪一项？',options:['案例阅读','项目实操','面试练习','基础概念']}:null});
    return reply(value,202);
   }
   value.draft=sample(value.mode??'PLAN');value.version++;
   value.turns.push({id:'new-turn',state:'SUCCEEDED',message:body.message,reply:'本轮合成回复已完成，切换不重复发送。',error:null,createdAt:'2026-11-22T00:00:00Z'});
   return reply(value,202);
  }
  if(p.endsWith('/collaboration/export')&&value?.draft)return reply(material(value.draft));
  if(p.endsWith('/collaboration/preview')&&value?.draft)return reply({binding:'BOUND',message:'协作只读预检通过',original:value.draft,proposed:JSON.parse(body.source).draft,fingerprint:'synthetic-diff',canSave:true});
  if(p.endsWith('/collaboration/accept')&&value){value.draft=JSON.parse(body.source).draft;value.version++;return reply(value);}
  if(p==='/api/ai/saved-drafts')return reply([...cloud.values()].map(({content,...info})=>info));
  if(p.startsWith('/api/ai/saved-drafts/')){
   const id=p.split('/').at(-1)!;
   if(m==='PUT'){if(conflictOnUpdate&&cloud.has(id))return reply({message:'合成云端草稿版本已变化'},409);const content=JSON.parse(body.contentJson);const saved={id,name:body.name,version:body.version+1,updatedAt:'2026-11-22T00:00:00Z',processing:false,adjustment:false,content};cloud.set(id,saved);return reply(saved);}
   return reply(cloud.get(id));
  }
  if(p==='/api/dashboard/today')return reply({date:begin,tasks:[],total:0,completed:0,actualSeconds:0,plannedMinutes:0});
  return reply([]);
 };
 if(native) await page.exposeBinding('pcAiApi',(_,req:Request)=>respond(req));
 else await page.route('**/api/**',async route=>{
   const request=route.request(),url=new URL(request.url());
   await route.fulfill(await respond({path:url.pathname,query:url.search,method:request.method(),body:request.postData()}));
 });
 await page.addInitScript(({theme,owner,server,native})=>{
  localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(server)}:${owner}`,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
  if(!native)return;
  const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;pcAiApi:(x:Request)=>Promise<unknown>};
  w.isTauri=true;w.__TAURI_INTERNALS__={invoke:async(cmd:string,args:{request:Request})=>cmd==='desktop_info'?{version:'0.1.30',serverUrl:server,updatesEnabled:false}:cmd==='desktop_request'?w.pcAiApi(args.request):cmd==='reminder_status'?{enabled:false}:null};
 },{theme,owner,server:native?server:'web:/api',native});
 await page.goto(native?'/#/':'/help');
 if(native&&(page.viewportSize()?.width??1280)<=480)await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();
 else await expect(page.getByRole('button',{name:'PC AI 模拟账号 · 退出'})).toBeVisible();
 await expect(page).not.toHaveURL(/#\/login/);
 return {calls,current:()=>value,conflictOnUpdate:()=>{conflictOnUpdate=true;},rejectNextDelete:()=>{conflictOnDelete=true;},hold:()=>{held=new Promise<void>(resolve=>{unblock=resolve;});},release:()=>{unblock();held=null;}};
}

async function onPath(page:Page,path:string){await page.evaluate(to=>{location.hash=to;},path);await expect(page).toHaveURL(url=>url.hash==='#'+path);}
async function ai(page:Page,existing=false){await onPath(page,existing?`/ai?session=${sid}`:'/ai');await expect(page.getByRole('heading',{name:'AI 规划助手',exact:true})).toBeVisible();}
async function openDraftGroup(page:Page, name?:RegExp) {
  await page.getByRole('button',{name:name??/^查看明细 ·/}).first().click();
}
async function expectReplyHeadingHit(reply:Locator) {
  await expect.poll(()=>reply.locator('strong').evaluate(heading=>{
    const rect=heading.getBoundingClientRect();
    return document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)?.closest('[data-ai-assistant-turn]')===heading.closest('[data-ai-assistant-turn]');
  })).toBe(true);
}

for (const theme of ['simple','stars']) {
 test(`AI latest assistant anchor ignores nested diagnostics in ${theme}`,async({page})=>{
  const mock=await fixture(page,{theme,existing:true});
  for(const turn of mock.current()!.turns)turn.diagnostic={
   requestId:turn.id,reason:null,attempts:1,repairing:false,replyOnly:false,
   details:[{number:1,state:'ACCEPTED',reason:null,inputChars:50,outputChars:300,inputTokens:null,outputTokens:null,durationMs:20}],
  };
  await ai(page,true);
  await page.locator('.ai-assistant-message details summary').first().click();
  const latest=page.locator('[data-ai-assistant-turn="turn-17"]');
  await page.getByRole('button',{name:'跳到最新回复'}).click();
  await expect(latest).toBeFocused();
  await expect(latest).toHaveClass(/ai-assistant-highlighted/);
  await expect.poll(()=>latest.locator('strong').evaluate(heading=>{
   const bounds=heading.getBoundingClientRect();
   const container=heading.closest('ol')!.getBoundingClientRect();
   return bounds.top>=Math.max(0,container.top)-2&&bounds.bottom<=Math.min(innerHeight,container.bottom);
  })).toBe(true);
  await expectReplyHeadingHit(latest);
 });
 test(`AI latest assistant heading stays clear of sticky tabs in mobile Web ${theme}`,async({page})=>{
  const mock=await fixture(page,{theme,existing:true,native:false,natural:true});
  for(const turn of mock.current()!.turns)turn.diagnostic={
   requestId:turn.id,reason:null,attempts:1,repairing:false,replyOnly:false,
   details:[{number:1,state:'ACCEPTED',reason:null,inputChars:50,outputChars:300,inputTokens:null,outputTokens:null,durationMs:20}],
  };
  await page.setViewportSize({width:375,height:812});
  await page.goto(`/ai?session=${sid}`);
  await page.locator('.ai-assistant-message details summary').first().click();
  await page.getByRole('button',{name:'跳到最新回复'}).click();
  const last=page.locator('[data-ai-assistant-turn]').last();
  await expect(last).toBeFocused();
  await expectReplyHeadingHit(last);
  await expect(page.getByRole('button',{name:'发送给 AI',exact:true})).toBeVisible();
 });
}

test('AI natural reply keeps the history position and reports completion after switching pages',async({page})=>{
 const mock=await fixture(page,{existing:true,theme:'stars',natural:true});
 await ai(page,true);
 const box=page.getByRole('textbox',{name:'你的目标或修改要求'});
 await box.fill('每周学习五天，每天半小时，剩下的请帮我安排。');
 await page.getByRole('button',{name:'发送给 AI',exact:true}).click();
 const active=mock.current()!;
 await expect(page.getByText('正在处理', {exact:false}).first()).toBeVisible();
 expect(mock.calls.find(call=>call.path.endsWith('/jobs'))?.body.intent).toBe('CONVERSATION');
 const history=page.locator('.ai-turns');
 await history.evaluate(el=>{el.scrollTop=0;el.scrollIntoView({block:'start'});});
 const turn=active.turns.at(-1)!;
 turn.state='SUCCEEDED';turn.reply='已完成本次合成回复。';
 await expect(page.getByRole('button',{name:'AI 规划有新回复 · 查看'})).toBeVisible();
 expect(await history.evaluate(el=>el.scrollTop)).toBeLessThan(30);
 await page.getByRole('button',{name:'AI 规划有新回复 · 查看'}).click();
 await expect(page.locator('[data-ai-assistant-turn]').last()).toBeFocused();
 await expect(page.getByRole('button',{name:'AI 规划有新回复 · 查看'})).toHaveCount(0);
 await expectReplyHeadingHit(page.locator('[data-ai-assistant-turn]').last());
 await box.fill('下一轮也只使用本机模拟回应。');
 await page.getByRole('button',{name:'发送给 AI',exact:true}).click();
 await expect.poll(()=>active.turns.at(-1)?.state).toBe('RUNNING');
 await onPath(page,'/help');
 const next=active.turns.at(-1)!;
 next.state='FAILED';next.error='INVALID_OUTPUT';
 const banner=page.locator('.ai-activity-notice');
 await expect(banner).toContainText('AI 规划需要处理',{timeout:9000});
 await expect(page.locator('.ai-unread-badge').first()).toHaveText('1');
 await expect.poll(()=>page.evaluate(()=>Object.entries(localStorage)
   .filter(([key])=>key.startsWith('plan-cabin:ai-activity:'))
   .map(([,value])=>value).join(''))).not.toContain('下一轮也只使用本机模拟回应');
 await banner.getByRole('link',{name:'查看回复'}).click();
 const focusedReply=page.locator(`[data-ai-assistant-turn="${next.id}"]`);
 await expect(focusedReply).toBeFocused();
 await expect(page.locator('.ai-unread-badge').first()).toHaveCount(0);
 await expectReplyHeadingHit(focusedReply);
});

test('Windows AI completion requests native window gating while WebView stays visible',async({page})=>{
 const mock=await fixture(page,{existing:true,natural:true});
 await ai(page,true);
 await page.evaluate(({server,user})=>{
  const w=window as typeof window&{__TAURI_INTERNALS__:{invoke:(cmd:string,args:unknown)=>Promise<unknown>};desktopAiProbe:{minimized:boolean;focused:boolean;probed:string[];posted:string[]}};
  const probe=w.desktopAiProbe={minimized:true,focused:false,probed:[],posted:[]};
  localStorage.setItem('plan-cabin:ai-activity:'+JSON.stringify([server,user])+':notifications','enabled');
  Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>probe.focused});
  Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'});
  const former=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(cmd,args)=>{
   if(cmd!=='ai_result_notification')return former(cmd,args);
   const turnId=(args as {turnId:string}).turnId;
   probe.probed.push(turnId);
   if(probe.minimized)probe.posted.push(turnId);
   return probe.minimized;
  };
 },{server,user:owner});
 const input=page.getByRole('textbox',{name:'你的目标或修改要求'});
 const send=page.getByRole('button',{name:'发送给 AI',exact:true});
 await input.fill('合成的最小化完成回归');
 await send.click();
 await expect.poll(()=>mock.current()?.turns.at(-1)?.state).toBe('RUNNING');
 const minimized=mock.current()!.turns.at(-1)!;
 minimized.state='SUCCEEDED';minimized.reply='测试结果一。';
 const probe=()=>page.evaluate(()=>(window as typeof window&{desktopAiProbe:{minimized:boolean;focused:boolean;probed:string[];posted:string[]}}).desktopAiProbe);
 await expect.poll(async()=>(await probe()).posted).toEqual([minimized.id]);
 await expect(page.locator('.ai-unread-badge').first()).toHaveText('1');
 await expect(page.getByRole('button',{name:'AI 规划有新回复 · 查看'})).toBeVisible();
 await page.evaluate(()=>{(window as typeof window&{desktopAiProbe:{minimized:boolean}}).desktopAiProbe.minimized=false;});
 await input.fill('合成的非最小化回归');
 await send.click();
 await expect.poll(()=>mock.current()?.turns.at(-1)?.state).toBe('RUNNING');
 const visible=mock.current()!.turns.at(-1)!;
 visible.state='SUCCEEDED';visible.reply='测试结果二。';
 await expect.poll(async()=>(await probe()).probed).toEqual([minimized.id,visible.id]);
 expect((await probe()).posted).toEqual([minimized.id]);
});

test('mobile AI banner opens the chosen turn and preserves another unread reply',async({page})=>{
 await fixture(page,{theme:'stars',existing:true,native:false,natural:true});
 await page.setViewportSize({width:375,height:812});
 await page.evaluate(({sessionId,owner})=>{
   const key='plan-cabin:ai-activity:'+JSON.stringify(['web:/api',owner]), updatedAt=Date.now();
   const data=['turn-0','turn-10'].map(turnId=>({sessionId,turnId,state:'SUCCEEDED',unread:true,updatedAt}));
   localStorage.setItem(key,JSON.stringify(data));
   window.dispatchEvent(new StorageEvent('storage',{key}));
 },{sessionId:sid,owner});
 const banner=page.locator('.ai-activity-notice').getByRole('link',{name:'查看回复'});
 await expect(banner).toHaveAttribute('href',/turnId=turn-10/);
 await banner.click();
 const selected=page.locator('[data-ai-assistant-turn="turn-10"]');
 await expect(selected).toBeFocused();
 await expect.poll(()=>new URL(page.url()).searchParams.get('turnId')).toBeNull();
 await expectReplyHeadingHit(selected);
 const unread=await page.evaluate(({owner})=>{
   const key='plan-cabin:ai-activity:'+JSON.stringify(['web:/api',owner]);
   return JSON.parse(localStorage.getItem(key)??'[]').filter((item:{unread:boolean})=>item.unread).map((item:{turnId:string})=>item.turnId);
 },{owner});
 expect(unread).toEqual(['turn-0']);
 await page.goto(`/ai?session=${sid}&turnId=missing-turn`);
 await expect(page.getByText('这条回复在当前对话中已不可查看。')).toBeVisible();
 await expect(page.locator('[data-ai-assistant-turn]:focus')).toHaveCount(0);
});

test('AI long automation confirms quota, pauses and resumes without manual batch calls',async({page})=>{
 const mock=await fixture(page,{existing:true,automation:true});
 const value=mock.current()!;
 value.longPlan={coverage:'合成分批大纲',batches:[{number:1,itemIds:['i0'],complete:true,lastState:'SUCCEEDED'},{number:2,itemIds:['i1'],complete:false,lastState:'FAILED'}],submissions:2,maxSubmissions:12,reservedCalls:4,maxCalls:24,reservedInputTokens:16000,maxInputTokens:1536000,reservedOutputTokens:1000,maxOutputTokens:98304,reservedComputeSeconds:45,maxComputeSeconds:1440,expiresAt:'2099-12-31T00:00:00Z',complete:false,autoState:'PAUSED'};
 await ai(page,true);
 await tab(page,'草稿预览').click();
 const panel=page.getByRole('region',{name:'长规划分批细化'});
 const start=panel.getByRole('button',{name:'继续自动分批'});
 await expect(start).toBeDisabled();
 await panel.getByRole('checkbox',{name:/每批成功计 1 次每日额度/}).check();
 await start.click();
 await expect(panel.getByText('自动分批进行中',{exact:false})).toBeVisible();
 await expect(panel.getByRole('button',{name:'发送第2批给 AI'})).toHaveCount(0);
 await panel.getByRole('button',{name:'暂停自动分批'}).click();
 await expect(panel.getByText('自动分批已暂停',{exact:false})).toBeVisible();
 expect(mock.calls.filter(call=>call.path.endsWith('/long-plan/automation')).map(call=>call.body)).toEqual([
  {version:0,enabled:true,confirmed:true},{version:1,enabled:false,confirmed:false},
 ]);
 expect(mock.calls.filter(call=>call.path.endsWith('/jobs'))).toHaveLength(0);
});

test('AI validation shows readable dialogue, one repair status and one actionable failure',async({page},info)=>{
 const mock=await fixture(page,{theme:'stars',existing:true,mode:'ROUTE',repairFlow:true});
 mock.current()!.draft=null;
 await ai(page,true);
 const input=page.getByRole('textbox',{name:'你的目标或修改要求'});
 await input.fill('合成需求，先讨论可行的练习。');
 await page.getByRole('button',{name:'发送并讨论',exact:true}).click();
 const latest=page.locator('.ai-assistant-message').last();
 await expect(latest).toContainText('先做两次对照观察，再确定练习重点。');
 await expect(latest.getByRole('status')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'自定义输入'})).toHaveCount(0);

 await page.getByRole('button',{name:'生成规划草稿',exact:true}).click();
 await expect(latest.getByRole('status')).toHaveText('正在自动修复本次回复，额度仍按一次请求计算。');
 const current=mock.current()!;
 const repairing=current.turns.at(-1)!;
 repairing.state='SUCCEEDED';repairing.reply='已修复前置依赖，请核对草稿。';repairing.diagnostic!.repairing=false;
 current.draft=sample('ROUTE');
 await expect(latest.getByRole('status')).toHaveText('本次回复已自动修复。');
 await tab(page,'草稿预览').click();
 await expect(page.getByRole('heading',{name:'规划概览'})).toBeVisible();
 await tab(page,'对话').click();
 await page.getByRole('button',{name:'按要求修改草稿',exact:true}).click();
 await expect(latest.getByRole('status')).toHaveCount(1);
 await expect(latest.getByRole('status')).toHaveText('第2项引用了不存在的前置事项。本次额度已退回。可重新生成，或打开已有草稿手动调整。');
 await expect(latest).not.toContainText('已保存一份计划。');
 await expect(latest.getByText('$.draft.items[1].prerequisites',{exact:true}).first()).toBeHidden();
 await latest.getByText('请求诊断',{exact:true}).click();
 await expect(latest.getByText('$.draft.items[1].prerequisites',{exact:true})).toHaveCount(2);
 await expect(latest.getByText('$.draft.items[1].prerequisites',{exact:true}).first()).toBeVisible();
 await latest.scrollIntoViewIfNeeded();
 await page.screenshot({path:info.outputPath('ai-validation-one-actionable-error.png')});
 expect(mock.calls.filter(call=>call.path.endsWith('/jobs'))).toHaveLength(3);
 expect(mock.calls.filter(call=>call.path.endsWith('/apply'))).toHaveLength(0);
});

for(const [theme,width] of [['simple',1280],['stars',410]] as const){
 test(`themed conversation deletion preserves cancellation and version checks in ${theme}`,async({page},info)=>{
  await page.setViewportSize({width,height:780});
  const mock=await fixture(page,{theme,existing:true});
  let nativeDialogs=0;
  page.on('dialog',async popup=>{nativeDialogs++;await popup.dismiss();});
  await ai(page,true);
  const composer=page.getByRole('textbox',{name:'你的目标或修改要求'});
  await composer.fill('保留这段未发送的模拟文字');
  const wipe=page.getByRole('button',{name:'删除对话',exact:true});
  await wipe.click();
  const dialog=page.getByRole('dialog',{name:'删除这段对话？'});
  const cancel=dialog.getByRole('button',{name:'取消',exact:true});
  await expect(cancel).toBeFocused();
  await expect(dialog).toContainText('已生成的计划、独立保存的草稿和额度记录会保留');
  expect(await dialog.evaluate(el=>el.classList.contains('plan-confirm--star'))).toBe(theme==='stars');
  expect(await dialog.evaluate(el=>{const rect=el.getBoundingClientRect();return rect.left>=0&&rect.right<=innerWidth;})).toBeTruthy();
  await page.screenshot({path:info.outputPath(`conversation-delete-${theme}-${width}.png`)});
  await cancel.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(wipe).toBeFocused();
  expect(mock.calls.filter(x=>x.method==='DELETE')).toHaveLength(0);
  await expect(composer).toHaveValue('保留这段未发送的模拟文字');

  mock.rejectNextDelete();
  await wipe.click();
  await dialog.getByRole('button',{name:'删除对话',exact:true}).click();
  await expect(dialog.getByRole('alert')).toHaveText('对话已变化，请刷新后删除。');
  await expect(composer).toHaveValue('保留这段未发送的模拟文字');
  await cancel.click();
  await wipe.click();
  await dialog.getByRole('button',{name:'删除对话',exact:true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button',{name:'新建对话',exact:true})).toBeFocused();
  await expect(composer).toHaveValue('');
  expect(mock.current()).toBeNull();
  expect(mock.calls.filter(x=>x.method==='DELETE')).toEqual([
   {path:`/api/ai/sessions/${sid}`,method:'DELETE',body:{}},
   {path:`/api/ai/sessions/${sid}`,method:'DELETE',body:{}},
  ]);
  expect(nativeDialogs).toBe(0);
 });
}

test('plan coverage confirms before sending and lets the user refill or change frequency',async({page})=>{
 const mock=await fixture(page,{theme:'stars',existing:true,coverage:true});
 mock.current()!.draft=null;
 await ai(page,true);
 await page.getByRole('button',{name:'生成规划草稿',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'确认周期安排'});
 const send=dialog.getByRole('button',{name:'确认并发送给 AI'});
 await expect(send).toBeDisabled();
 expect(mock.calls.filter(call=>call.path.endsWith('/jobs'))).toHaveLength(0);
 await dialog.getByRole('radio',{name:'每个工作日都安排'}).check();
 for(const label of ['周期开始日期','周期结束日期']){
  await dialog.getByRole('button',{name:new RegExp(label)}).click();
  await page.getByRole('button',{name:'今天',exact:true}).click();
 }
 await dialog.getByRole('spinbutton',{name:'每天最多安排多少分钟'}).fill('90');
 await dialog.getByRole('checkbox',{name:'不设固定休息日'}).check();
 await send.click();
 const report=page.getByRole('region',{name:'计划覆盖检查'});
 await expect(report).toContainText('漏排 1 天');
 await expect(report).toContainText('120 分钟');
 expect(mock.calls.filter(call=>call.path.endsWith('/jobs'))[0].body.coverage).toMatchObject({frequency:'WORKDAYS',dailyMinutes:90});
 await report.getByRole('button',{name:'按确认规则补齐'}).click();
 await expect.poll(()=>mock.calls.filter(call=>call.path.endsWith('/jobs')).length).toBe(2);
 await report.getByRole('button',{name:'调整频率'}).click();
 await expect(dialog.getByRole('radio',{name:'每个工作日都安排'})).toBeChecked();
 await dialog.getByRole('radio',{name:'每周安排指定天数'}).check();
 await dialog.getByRole('spinbutton',{name:'每周安排天数'}).fill('2');
 await send.click();
 await expect(report).toContainText('计划覆盖已通过');
 expect(mock.calls.filter(call=>call.path.endsWith('/jobs'))[2].body.coverage).toMatchObject({frequency:'WEEKLY',weeklyDays:2,dailyMinutes:90});
 expect(mock.calls.filter(call=>call.path.endsWith('/apply'))).toHaveLength(0);
});

test('requirements card only asks for missing conditions in a six-week Agent plan',async({page},info)=>{
 await page.setViewportSize({width:1280,height:900});
 await page.clock.setFixedTime(new Date('2027-01-04T12:00:00Z'));
 const mock=await fixture(page,{theme:'stars',existing:true,coverage:true,agentStudy:true});
 const session=mock.current()!;
 session.draft=null;
 session.requirementsText='我想用六周学习 Agent 开发，周末休息，每天最多三个半小时。';
 session.turns=[{id:'agent-study',state:'SUCCEEDED',message:session.requirementsText,reply:'建议从周三开始，每周安排四次，每天两小时。',error:null,createdAt:'2027-01-04T00:00:00Z'}];
 await ai(page,true);
 const generate=page.getByRole('button',{name:'生成规划草稿',exact:true});
 await generate.click();
 const card=page.getByRole('dialog',{name:'确认周期安排'});
 await expect(card.getByRole('status')).toHaveText('待补 开始日期、安排频率');
 await expect(card.getByRole('textbox',{name:'规划目标'})).toHaveValue(/学习 Agent 开发/);
 await expect(card.getByRole('spinbutton',{name:'每天最多安排多少分钟'})).toHaveValue('210');
 await expect(card.getByRole('checkbox',{name:'星期六'})).toBeChecked();
 await expect(card.getByRole('checkbox',{name:'星期日'})).toBeChecked();
 await expect(card.getByRole('button',{name:'确认并发送给 AI'})).toBeDisabled();
 await page.screenshot({path:info.outputPath('requirements-card-wide.png')});
 await page.keyboard.press('Escape');
 await expect(generate).toBeFocused();
 expect(mock.calls.filter(call=>call.path.endsWith('/jobs'))).toHaveLength(0);

 await page.setViewportSize({width:410,height:640});
 await generate.click();
 await card.getByRole('button',{name:/周期开始日期/}).click();
 await page.getByRole('button',{name:'今天',exact:true}).click();
 await expect(card.getByRole('button',{name:/周期结束日期/})).toContainText('2027-02-14');
 await card.getByRole('radio',{name:'每周安排指定天数'}).check();
 await expect(card.getByRole('status')).toHaveText('待补 每周安排天数');
 await card.getByRole('spinbutton',{name:'每周安排天数'}).fill('3');
 await card.getByRole('spinbutton',{name:'每天最多安排多少分钟'}).fill('200');
 await card.getByRole('textbox',{name:'规划目标'}).fill('学习 Agent 开发并交付一个工具调用练习');
 const dimensions=await card.evaluate(node=>({width:node.clientWidth,content:node.scrollWidth}));
 expect(dimensions.content).toBeLessThanOrEqual(dimensions.width+1);
 await page.screenshot({path:info.outputPath('requirements-card-narrow.png')});
 await card.getByRole('button',{name:'确认并发送给 AI'}).click();
 await expect(page.getByRole('region',{name:'计划覆盖检查'})).toContainText('计划覆盖已通过');
 const jobs=mock.calls.filter(call=>call.path.endsWith('/jobs'));
 expect(jobs).toHaveLength(1);
 expect(jobs[0].body).toMatchObject({
  intent:'GENERATE', message:expect.stringContaining('本轮确认的规划目标：学习 Agent 开发并交付一个工具调用练习'),
  coverage:{startDate:'2027-01-04',endDate:'2027-02-14',restDays:[6,7],frequency:'WEEKLY',weeklyDays:3,dailyMinutes:200},
 });
 await tab(page,'草稿预览').click();
 await expect(page.getByText('18 项',{exact:true}).first()).toBeVisible();
 await expect(page.getByText('Agent 开发六周练习',{exact:true}).first()).toBeVisible();
 expect(mock.calls.filter(call=>call.path.endsWith('/apply'))).toHaveLength(0);
});

test('draft overview drills into editable weeks and keeps the outline confirmation spaced',async({page},info)=>{
 const mock=await fixture(page,{theme:'stars',existing:true});
 const value=mock.current()!;
 value.outlineOnly=true;
 for (const [index,item] of value.draft!.items.entries()) item.dueDate=index<10?'2026-11-23':'2026-11-30';
 await ai(page,true);
 await tab(page,'草稿预览').click();
 await expect(page.getByRole('heading',{name:'规划概览',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'学习内容一览'})).toBeVisible();
 await expect(page.getByRole('heading',{name:'合成事项 1',exact:true})).toBeVisible();
 await expect(page.getByText('630 分钟',{exact:true})).toBeVisible();
 await expect(page.getByRole('textbox',{name:'任务标题',exact:true})).toHaveCount(0);
 const group=page.getByRole('button',{name:'查看明细 · 2026-11-23',exact:true});
 await group.press('Enter');
 await expect(page.getByRole('heading',{name:'2026-11-23',exact:true})).toBeFocused();
 await page.getByRole('spinbutton',{name:'预计分钟',exact:true}).first().fill('45');
 await page.getByRole('button',{name:'返回规划概览'}).click();
 await expect(group).toBeFocused();
 await expect(page.getByText('645 分钟',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'保存草稿修改',exact:true}).click();
 await expect.poll(()=>mock.current()?.draft?.items[0].plannedMinutes).toBe(45);
 const long=page.getByRole('region',{name:'长规划分批细化'});
 for(const width of [1280,410]){
  await page.setViewportSize({width,height:780});
  const spacing=await long.locator('.outline-confirmation').evaluate(node=>{
   const [field,box,budget,action]=[...node.children].map(el=>el.getBoundingClientRect());
   return [box.top-field.bottom,budget.top-box.bottom,action.top-budget.bottom];
  });
  expect(Math.min(...spacing)).toBeGreaterThanOrEqual(12);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  await long.screenshot({path:info.outputPath(`outline-confirmation-${width}.png`)});
 }
});

test('period overview explains its strategy and stages before opening the matching draft items',async({page},info)=>{
 const mock=await fixture(page,{theme:'stars',existing:true});
 const session=mock.current()!;
 session.draft!.title='四周室内植物观察';
 const durations=[30,30,45,45];
 session.draft!.items.length=4;
 const names=['认识光照条件','记录一周的叶片变化','比较两种摆放位置','写出养护建议'];
 for(const [index,item] of session.draft!.items.entries()){
  item.title=names[index];
  item.dueDate=['2026-11-23','2026-11-30','2026-12-01','2026-12-08'][index];
  item.plannedMinutes=durations[index];
 }
 session.planOverview={
  approach:'利用短时重复观察先积累证据，再比较条件并给出养护建议。',
  phases:[
   {title:'建立观察基线',focus:'辨认光照条件，记录叶片变化',outcome:'两份可比较的观察记录',itemIds:['i0','i1']},
   {title:'比较环境并给出建议',focus:'对照摆放位置和观察结果',outcome:'一份附观察证据的养护建议',itemIds:['i2','i3']},
  ],
 };
 await ai(page,true);
 await tab(page,'草稿预览').click();
 const scope=page.locator('.ai-draft-navigation');
 await expect(scope.getByRole('heading',{name:'为什么这样安排'})).toBeVisible();
 await expect(scope).toContainText('利用短时重复观察先积累证据');
 const phase=scope.locator('.ai-learning-phase').filter({has:page.getByRole('heading',{name:'建立观察基线'})});
 await expect(phase).toContainText('两份可比较的观察记录');
 await expect(phase).toContainText('记录一周的叶片变化');
 await expect(page.getByRole('textbox',{name:'任务标题',exact:true})).toHaveCount(0);
 await phase.getByRole('button',{name:/查看明细/}).press('Enter');
 await expect(scope.getByRole('heading',{name:'建立观察基线'})).toBeFocused();
 const titles=page.getByRole('textbox',{name:'任务标题',exact:true});
 await expect(titles).toHaveCount(2);
 await expect(titles.nth(1)).toHaveValue('记录一周的叶片变化');
 await titles.nth(1).fill('记录两次叶片变化');
 await page.getByRole('button',{name:'返回规划概览'}).click();
 await expect(phase).toContainText('记录两次叶片变化');
 await expect(phase.getByRole('button',{name:/查看明细/})).toBeFocused();
 await page.getByRole('button',{name:'保存草稿修改',exact:true}).click();
 await expect.poll(()=>mock.current()?.draft?.items[1].title).toBe('记录两次叶片变化');
 for(const width of [1280,410]){
  await page.setViewportSize({width,height:820});
  const positions=await scope.evaluate(el=>({
   stages:el.querySelector('.ai-learning-phases')!.getBoundingClientRect().bottom,
   metrics:el.querySelector('.ai-draft-metrics')!.getBoundingClientRect().top,
  }));
  expect(positions.stages).toBeLessThan(positions.metrics);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  await scope.screenshot({path:info.outputPath(`learning-overview-${width}.png`)});
 }
 expect(mock.calls.filter(call=>call.path.endsWith('/jobs')||call.path.endsWith('/apply'))).toHaveLength(0);
});

test('conversation title can be renamed without sending or losing the composer',async({page})=>{
 const mock=await fixture(page,{theme:'stars',guided:true,existing:true});
 mock.current()!.title='室内静物摄影练习';
 await ai(page,true);
 const conversations=page.getByRole('combobox',{name:'最近对话'});
 await expect(conversations).toContainText('室内静物摄影练习');
 const composer=page.getByRole('textbox',{name:'你的目标或修改要求'});
 await composer.fill('还没发送的练习要求');
 const rename=page.getByRole('button',{name:'重命名',exact:true});
 await rename.click();
 const sheet=page.getByRole('dialog',{name:'重命名对话'});
 const title=sheet.getByRole('textbox',{name:'对话标题'});
 await expect(title).toBeFocused();
 await expect(title).toHaveValue('室内静物摄影练习');
 await title.fill('静物摄影六周安排');
 await title.press('Enter');
 await expect(sheet).toBeHidden();
 await expect(rename).toBeFocused();
 await expect(conversations).toContainText('静物摄影六周安排');
 await expect(composer).toHaveValue('还没发送的练习要求');
 expect(mock.calls.filter(call=>call.path.endsWith('/title'))).toMatchObject([{method:'PUT',body:{title:'静物摄影六周安排',version:0}}]);
 expect(mock.calls.filter(call=>call.path.endsWith('/jobs'))).toHaveLength(0);
});

for(const theme of ['simple','stars']){
 test(`guided AI replies keep mode, choices and the composer together in ${theme}`,async({page})=>{
  const mock=await fixture(page,{theme,guided:true});
  await ai(page);
  const composer=page.getByRole('textbox',{name:'你的目标或修改要求',exact:true});
  const send=page.getByRole('button',{name:'发送并讨论',exact:true});
  const jobs=()=>mock.calls.filter(call=>call.path.endsWith('/jobs'));
  await composer.fill('一个半月，每天三个半小时，想学习 AI 知识。');
  await page.getByRole('checkbox',{name:/我同意将本次对话/}).check();
  await send.click();
  await expect(page.getByRole('heading',{name:'你想先练哪一项？'})).toBeVisible();
  await page.getByRole('button',{name:'选择周期计划'}).click();
  await expect(composer).toBeFocused();
  expect(jobs()).toHaveLength(1);
  await composer.fill('每周日休息');
  const option=page.getByRole('button',{name:'项目实操',exact:true});
  await option.click();
  await option.hover();
  await expect(option.locator('.ai-option-label')).toHaveCSS('color','rgb(255, 255, 255)');
  const contrast=await option.evaluate(button=>{
   const luminance=(color:string)=>{
    const values=color.match(/\d+/g)!.slice(0,3).map(value=>Number(value)/255)
      .map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
    return .2126*values[0]+.7152*values[1]+.0722*values[2];
   };
   const text=luminance(getComputedStyle(button.querySelector('.ai-option-label')!).color);
   const surface=luminance(getComputedStyle(button).backgroundColor);
   return (Math.max(text,surface)+.05)/(Math.min(text,surface)+.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await expect(composer).toHaveValue('我的选择：项目实操\n每周日休息');
  await page.getByRole('button',{name:'面试练习',exact:true}).click();
  await expect(composer).toHaveValue('我的选择：面试练习\n每周日休息');
  if (theme === 'stars') await page.setViewportSize({ width: 460, height: 540 });
  await page.getByRole('button',{name:'自定义输入'}).click();
  await expect(composer).toBeFocused();
  await expect(composer).toBeInViewport();
  await expect(composer).toHaveValue('每周日休息');
  expect(jobs()).toHaveLength(1);
  await page.getByRole('button',{name:'项目实操',exact:true}).click();
  await send.click();
  await expect(page.getByRole('heading',{name:'你想先练哪一项？'})).toHaveCount(0);
  const requirements=page.locator('.ai-requirements');
  await requirements.locator('summary').click();
  expect(await requirements.evaluate(section=>{
   const field=section.querySelector('textarea')!.getBoundingClientRect();
   return section.querySelector('button')!.getBoundingClientRect().top-field.bottom;
  })).toBeGreaterThanOrEqual(10);
  await requirements.locator('summary').click();
  expect(jobs()).toHaveLength(2);
  expect(jobs()[1].body).toMatchObject({intent:'DIALOGUE',message:'我的选择：项目实操\n每周日休息'});
  expect(mock.current()?.draft).toBeNull();
  await composer.fill('开始生成草稿');
  await page.getByRole('button',{name:'生成规划草稿'}).click();
  await expect.poll(()=>mock.current()?.draft?.title).toBe('合成阶段草稿');
  expect(mock.calls.some(call=>call.path.endsWith('/apply'))).toBe(false);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 });
}

test('Starbound AI surfaces distinguish the three panels without changing long drafts and collaboration',async({page},info)=>{
 const f=await fixture(page,{theme:'stars',existing:true,mode:'ROUTE'});await ai(page,true);
 const root=page.locator('.ai-desktop--star');
 const chat=tab(page,'对话'), draft=tab(page,'草稿预览'), transfer=tab(page,'导入与协作');
 await expect(root.getByText('历史要求 18',{exact:true})).toBeVisible();
 for(const label of ['.ai-chat>.section-title>strong','.ai-user-message>strong','.ai-assistant-message>strong'])
  await expect(root.locator(label).first()).toHaveCSS('color','rgb(81, 50, 128)');
 await expect(root.locator('.ai-user-message').first()).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(root.locator('.ai-assistant-message').first()).not.toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(root.locator('.ai-turns')).toHaveCSS('overflow-y','auto');
 await expect(chat).toHaveCSS('background-color','rgb(83, 52, 135)');
 await expect(root.getByRole('region',{name:'本日 AI 额度'})).toContainText(/剩余\s*18/);
 await page.screenshot({path:info.outputPath('star-ai-chat-wide.png')});
 await chat.press('ArrowRight');
 await expect(draft).toBeFocused();await expect(draft).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await expect(draft).toHaveCSS('background-color','rgb(83, 52, 135)');
 await openDraftGroup(page,/查看明细 · 基础阶段/);
 await expect(root.locator('.ai-draft-item>header').first()).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(root.locator('.ai-draft-item .danger').first()).toHaveCSS('color','rgb(173, 40, 75)');
 await root.getByRole('button',{name:'下一组',exact:true}).click();
 await expect(root.getByRole('textbox',{name:'任务标题',exact:true}).first()).toHaveValue('合成事项 11');
 await root.locator('.ai-draft-item').first().scrollIntoViewIfNeeded();
 await page.screenshot({path:info.outputPath('star-ai-draft-wide.png')});
 await draft.press('End');await expect(transfer).toBeFocused();
 await expect(root.locator('.ai-transfer-step')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(root.locator('.ai-collab-step').first()).toHaveCSS('background-color','rgb(245, 237, 248)');
 const pane=root.getByRole('tabpanel',{name:'导入与协作'});
 const selected=page.waitForEvent('filechooser');await pane.getByRole('button',{name:'选择草稿 JSON 文件'}).press('Enter');
 await (await selected).setFiles(file('隔离路线草稿.json',sample('ROUTE')));
 await expect(pane.getByText('隔离路线草稿.json',{exact:true})).toBeVisible();
 await page.setViewportSize({width:410,height:780});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(410);
 await pane.locator('.ai-transfer-step').scrollIntoViewIfNeeded();
 await page.screenshot({path:info.outputPath('star-ai-transfer-410.png')});
 expect(f.calls.filter(x=>x.path.startsWith('/api/ai/'))).toHaveLength(0);
});

test('Starbound AI surfaces follow the theme in Windows and ordinary Web',async({page,browser})=>{
 await fixture(page);await ai(page);
 await expect(page.getByRole('tablist',{name:'AI 工作区'})).toBeVisible();
 await expect(page.locator('.ai-desktop--star')).toHaveCount(0);
 const web=await browser.newPage({baseURL:new URL(page.url()).origin});
 try{
  await fixture(web,{theme:'stars',native:false});
  await web.goto('/ai');await expect(web.getByRole('heading',{name:'AI 规划助手',exact:true})).toBeVisible();
  await expect(web.locator('.ai-desktop--star')).toHaveCount(1);
 }finally{await web.close();}
});

for(const width of [1280,410])test(`action spacing: desktop draft conflict actions at ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:850});const f=await fixture(page,{existing:true});await ai(page,true);
 const shelf=page.getByRole('region',{name:'规划草稿箱'}),save=shelf.getByRole('button',{name:'保存到云端草稿箱'});
 await save.click();await expect(shelf).toContainText('已保存云端');f.conflictOnUpdate();
 await shelf.getByRole('button',{name:'打开草稿箱'}).click();await save.click();
 const conflict=shelf.locator('.shelf-conflict'),details=conflict.locator('details'),summary=details.locator('summary');
 const copy=conflict.getByRole('button',{name:'将本机内容另存新草稿'});await expect(copy).toBeVisible();
 const measure=async()=>{const a=await details.boundingBox(),b=await copy.boundingBox();return b!.y-a!.y-a!.height;};
 const closed=await measure();expect.soft(closed).toBeGreaterThanOrEqual(12);
 await summary.focus();await summary.press('Enter');await expect(details).toHaveAttribute('open','');
 const opened=await measure();expect.soft(opened).toBeGreaterThanOrEqual(12);
 await info.attach('geometry',{body:JSON.stringify({width,closed,opened}),contentType:'application/json'});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await summary.press('Enter');await expect(details).not.toHaveAttribute('open');
 await conflict.evaluate(el=>el.scrollIntoView({block:'center'}));
 await conflict.screenshot({path:info.outputPath('draft-conflict-spacing.png')});
 await copy.focus();await copy.press('Enter');await expect(conflict).toHaveCount(0);
 expect(f.calls.filter(x=>x.path.startsWith('/api/ai/saved-drafts/')&&x.method==='PUT').map(x=>x.body.version)).toEqual([-1,0,-1]);
 expect(f.calls.filter(x=>x.path.endsWith('/jobs'))).toHaveLength(0);
});

test('polish: local recovery actions stay separate and preserve the draft without sending',async({page})=>{
 const {calls}=await fixture(page,{existing:true});await ai(page,true);
 const shelf=page.getByRole('region',{name:'规划草稿箱'}),message=page.getByRole('textbox',{name:'你的目标或修改要求'});
 await message.fill('仅存在本机的合成草稿');await shelf.getByRole('button',{name:'保存到本机',exact:true}).click();
 await expect(shelf.getByRole('status').first()).toHaveText('已存本机');
 await page.reload();
 const restore=shelf.getByRole('button',{name:'恢复本机草稿'}),later=shelf.getByRole('button',{name:'暂不恢复'}),row=restore.locator('..');
 await expect(restore).toBeVisible();await expect(row.locator('..')).not.toContainText('发现此工作区上次的本机内容');
 await expect(restore).toHaveClass(/\bprimary\b/);await expect(later).not.toHaveClass(/\bprimary\b/);
 const fits=async()=>{const a=await restore.boundingBox(),b=await later.boundingBox();expect(a&&b&&(b.x>=a.x+a.width+7||b.y>=a.y+a.height+7)).toBeTruthy();};
 await fits();await page.setViewportSize({width:410,height:600});await expect(row).toHaveCSS('flex-wrap','wrap');await fits();
 await restore.focus();await page.keyboard.press('Tab');await expect(later).toBeFocused();await page.keyboard.press('Enter');
 await expect(restore).toBeHidden();await expect(message).not.toHaveValue('仅存在本机的合成草稿');
 await page.reload();await restore.click();await expect(message).toHaveValue('仅存在本机的合成草稿');
 expect(calls.filter(x=>x.path.startsWith('/api/ai/'))).toHaveLength(0);
});

test('polish: star web recovery uses the shared compact layout and gives both actions space',async({page})=>{
 const {calls}=await fixture(page,{existing:true,native:false,theme:'stars'});
 await page.goto(`/ai?session=${sid}`);
 const shelf=page.getByRole('region',{name:'规划草稿箱'}),message=page.getByRole('textbox',{name:'你的目标或修改要求'});
 await message.fill('星主题合成本机草稿');await shelf.getByRole('button',{name:'保存到本机',exact:true}).click();
 await expect(shelf.getByRole('status').first()).toHaveText('已存本机');await page.reload();
 const restore=shelf.getByRole('button',{name:'恢复本机草稿'}),later=shelf.getByRole('button',{name:'暂不恢复'});
 await expect(restore).toBeVisible();await expect(shelf.getByText(/发现此工作区上次的本机内容/)).toHaveCount(0);
 await expect(restore).toHaveClass(/\bprimary\b/);await expect(restore.locator('..')).toHaveCSS('flex-wrap','wrap');
 for(const width of [1280,410]){
   await page.setViewportSize({width,height:650});
   const a=await restore.boundingBox(),b=await later.boundingBox();expect(a&&b&&(b.x>=a.x+a.width+7||b.y>=a.y+a.height+7)).toBeTruthy();
 }
 await restore.click();await expect(message).toHaveValue('星主题合成本机草稿');expect(calls.filter(x=>x.path.startsWith('/api/ai/'))).toHaveLength(0);
});

for (const theme of ['simple','stars']) test(`local recovery waits for the active conversation in ${theme}`, async ({page}) => {
 const {calls}=await fixture(page,{existing:true,native:false,theme});
 await page.goto(`/ai?session=${sid}`);
 const message=page.getByRole('textbox',{name:'你的目标或修改要求'});
 const draftShelf=page.getByRole('region',{name:'规划草稿箱'});
 const restore=draftShelf.getByRole('button',{name:'恢复本机草稿'});
 await expect(page.getByText('历史要求 18',{exact:true})).toBeVisible();
 await message.fill('从慢速对话恢复的本机文字');
 await draftShelf.getByRole('button',{name:'保存到本机',exact:true}).click();
 await expect(draftShelf.getByRole('status').first()).toHaveText('已存本机');
 let release!:()=>void, requested!:()=>void;
 const hold=new Promise<void>(resolve=>{release=resolve;});
 const requestStarted=new Promise<void>(resolve=>{requested=resolve;});
 await page.clock.install();
 await page.route(`**/api/ai/sessions/${sid}`,async route=>{
   requested();
   await hold;
   await route.fallback();
 },{times:1});
 await page.reload();
 try{
   await requestStarted;
   await expect(message).toBeDisabled();
   await expect(restore).not.toBeVisible();
 }finally{release();}
 await expect(page.getByText('历史要求 18',{exact:true})).toBeVisible();
 await draftShelf.getByRole('button',{name:'暂不恢复',exact:true}).click();
 await expect(message).toHaveValue('');
 await page.clock.runFor(600);
 await expect(draftShelf).toContainText(/本机\s*1/);
 await page.reload();
 await restore.click();
 await expect(message).toHaveValue('从慢速对话恢复的本机文字');
 await expect(page.getByRole('status').filter({hasText:'已恢复本机内容'})).toBeVisible();
 expect(calls.filter(x=>x.path.startsWith('/api/ai/'))).toHaveLength(0);
});

async function expectReleaseHistoryInView(page:Page){
 const region=page.getByRole('region',{name:'版本说明与历史',exact:true});
 await expect(region).toBeFocused();
 await expect.poll(()=>region.getByRole('heading').evaluate(title=>{
   const rect=title.getBoundingClientRect(),header=document.querySelector('.site-header')?.getBoundingClientRect();
   return rect.top>=Math.max(0,header?.bottom??0)&&rect.bottom<=window.innerHeight;
 })).toBe(true);
}

test('polish: version history and feature guide links use the shared web controls',async({page})=>{
 await page.route('**/api/**',r=>{
   const path=new URL(r.request().url()).pathname;
   return r.fulfill({json:path==='/api/auth/refresh'?{accessToken:'local-pc-ai-fixture',expiresInSeconds:3600,user:person}:path==='/api/auth/me'?person:path==='/api/auth/config'?{apiVersion:1}:[]});
 });
 await page.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',showIp:false,chosen:true})),owner);
 await page.goto('/help');
 const history=page.getByRole('link',{name:'查看版本历史',exact:true});
 await expect(history).toBeVisible();await expect(history).toHaveCSS('text-decoration-line','none');await expect(history).toHaveCSS('justify-content','center');
 await page.keyboard.press('Tab');await history.focus();await expect(history).toHaveCSS('outline-style','solid');
 await page.setViewportSize({width:410,height:600});await expect(history).toHaveCSS('text-decoration-line','none');
 await history.press('Enter');await expect(page).toHaveURL(/\/help#release-history$/);
 await expectReleaseHistoryInView(page);
 await page.getByText('功能指南',{exact:true}).click();
 const guide=page.getByRole('link',{name:'前往三种规划模式'});
 await expect(guide).toBeVisible();
 await expect(guide).toHaveAttribute('href','/learn');
});

for(const theme of ['simple','stars']){
 test(`polish: native ${theme} update notice scrolls to visible version history`,async({page})=>{
  await fixture(page,{theme});
  const link=page.getByRole('link',{name:'查看版本说明',exact:true});
  await expect(link).toBeVisible();await expect(link).toHaveCSS('text-decoration-line','none');
  await link.click();await expect(page).toHaveURL(/#\/help#release-history$/);
  await expectReleaseHistoryInView(page);
 });
}
function tab(page:Page,name:string){return page.getByRole('tab',{name:new RegExp(`^${name}`)});}
async function choose(select:Locator,label:string){await select.click();await select.page().getByRole('listbox').getByRole('option',{name:label,exact:true}).click();}
const file=(name:string,value:unknown)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});

test('the shared teaching prompt covers all lesson destinations, supports keyboard and dismiss/reopen in narrow and alternate themes',async({page},info)=>{
 await fixture(page);
 const banner=page.getByRole('complementary',{name:'首次使用教学'});
 for(const [path,topic] of [['/plans','周期计划'],['/routes','目标路线'],['/todos','今日待办'],['/sync','离线与同步'],['/ai','AI 规划'],['/templates','整套模板']]){
  await onPath(page,path);await expect(banner).toContainText('第一次使用'+topic);
  const link=banner.getByRole('link',{name:'开始教学'});await expect(link).toHaveCSS('text-decoration-line','none');await expect(link).toHaveCSS('justify-content','center');
  await expect(banner).toHaveClass(/pc-work-notice--learning/);
  if(path==='/todos')await expect(banner.getByText(/步练习，使用示例数据/)).toHaveCount(0);
  else await expect(banner.getByText(/步练习，使用示例数据/)).toBeVisible();
  if(path!=='/routes'&&path!=='/todos')await expect(banner.getByText('随时从“使用教学”重新打开。')).toBeVisible();
 }
 await banner.screenshot({path:info.outputPath('teaching-prompt.png')});
 await page.setViewportSize({width:600,height:520});await onPath(page,'/ai');
 await expect(banner.getByRole('link',{name:'开始教学'})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 await banner.getByRole('button',{name:'稍后再看'}).click();await expect(banner).toHaveCount(0);
 await onPath(page,'/plans');const lesson=banner.getByRole('link',{name:'开始教学'});await lesson.focus();await expect(lesson).toBeFocused();await lesson.press('Enter');await expect(page).toHaveURL(/\/learn\/plan/);
 const isolated=await page.context().browser()!.newContext({baseURL:new URL(page.url()).origin,serviceWorkers:'block'});
 try{const stars=await isolated.newPage();await fixture(stars,{theme:'stars',enabled:false});await ai(stars);await expect(stars.getByRole('complementary',{name:'首次使用教学'}).getByRole('link',{name:'开始教学'})).toHaveCSS('text-decoration-line','none');}finally{await isolated.close();}
});

test('PC fallback, quota, real draft counts, help and offline-safe JSON import use the new controls',async({page},info)=>{
 const f=await fixture(page,{enabled:false});await ai(page);
 const fallback=page.getByRole('region',{name:'AI 服务不可用'});
 for(const name of ['手动周期计划','手动目标路线','手动待办'])await expect(fallback.getByRole('link',{name})).toHaveCSS('text-decoration-line','none');
 const shelf=page.getByRole('region',{name:'规划草稿箱'});await expect(shelf).toContainText(/本机\s*0/);await expect(shelf).toContainText(/云端\s*12/);await expect(shelf.getByRole('status').first()).toHaveText('尚未保存');
 await expect(page.getByRole('region',{name:'本日 AI 额度'})).toContainText(/剩余\s*0/);
 await page.locator('.ai-help summary').click();await expect(page.getByRole('link',{name:'进入 AI 四步教学'})).toHaveAttribute('href',/#\/learn\/ai/);await expect(page.getByLabel('AI 规划容量')).toContainText('100 项');
 await page.locator('.ai-help summary').click();await page.screenshot({path:info.outputPath('ai-command-area.png')});
 await tab(page,'导入与协作').click();
 const pane=page.getByRole('tabpanel',{name:'导入与协作'}),importBtn=pane.getByRole('button',{name:'导入并校验草稿'});
 const chooseFile=pane.getByRole('button',{name:'选择草稿 JSON 文件'});await expect(chooseFile).toBeVisible();
 const selected=page.waitForEvent('filechooser');await chooseFile.press('Enter');const selectedFile=await selected;await selectedFile.setFiles(file('local-synthetic-draft.json',sample()));
 await expect(pane.getByText('local-synthetic-draft.json',{exact:true})).toBeVisible();expect(f.calls.filter(x=>x.path.startsWith('/api/ai/'))).toHaveLength(0);
 await expect(importBtn).toBeDisabled();await choose(pane.getByRole('combobox',{name:'草稿模式'}),'周期计划');await expect(importBtn).toBeDisabled();
 const consent=pane.getByRole('checkbox',{name:/同意上方对话处理说明/});
 await expect(consent.locator('..')).toHaveCSS('align-items','start');await consent.check();await importBtn.click();
 await expect(pane.getByRole('button',{name:'查看草稿预览'})).toBeVisible();expect(f.calls.filter(x=>x.path.endsWith('/jobs')||x.path.endsWith('/apply'))).toHaveLength(0);
 await pane.getByRole('button',{name:'查看草稿预览'}).click();await expect(tab(page,'草稿预览')).toBeFocused();await expect(page.getByRole('button',{name:'确认生成',exact:true})).toBeDisabled();
});

test('long chat keeps the composer reachable; tab switching retains edits and never duplicates a pending send',async({page},info)=>{
 const f=await fixture(page,{existing:true});await ai(page,true);
 await expect(page.getByText('历史要求 18',{exact:true})).toBeVisible();
 const work=page.getByRole('tablist',{name:'AI 工作区'}),chat=tab(page,'对话'),draft=tab(page,'草稿预览');
 const message=page.getByRole('textbox',{name:'你的目标或修改要求'});
 await expect(page.locator('.ai-chat-body')).toHaveCSS('overflow-y','visible');await expect(page.locator('.ai-turns')).toHaveCSS('overflow-y','auto');
 await chat.focus();await chat.press('ArrowRight');await expect(draft).toBeFocused();await expect(draft).toHaveAttribute('aria-selected','true');
 await expect(page.locator('.ai-preview-body')).toHaveCSS('overflow-y','visible');await openDraftGroup(page);await expect(page.getByRole('textbox',{name:'任务标题',exact:true})).toHaveCount(10);
 await page.getByRole('button',{name:'下一组',exact:true}).click();await expect(page.getByRole('textbox',{name:'任务标题',exact:true}).first()).toHaveValue('合成事项 11');
 await draft.press('Home');await expect(chat).toBeFocused();await message.fill('确认调用模拟接口，并保留输入状态。');
 f.hold();await page.getByRole('button',{name:'发送并讨论',exact:true}).click();await expect.poll(()=>f.calls.filter(x=>x.path.endsWith('/jobs')).length).toBe(1);
 await tab(page,'导入与协作').click();f.release();await expect.poll(()=>f.current()?.turns.length).toBe(19);
 await expect(tab(page,'导入与协作')).toHaveAttribute('aria-selected','true');await chat.click();await expect(page.getByText('本轮合成回复已完成，切换不重复发送。')).toBeVisible();
 await page.getByRole('button',{name:'跳到最新回复'}).click();
 expect(await page.locator('.ai-turns').evaluate(node=>node.scrollHeight-node.scrollTop-node.clientHeight)).toBeLessThan(2);
 await page.setViewportSize({width:880,height:470});expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 await page.getByRole('button',{name:'继续输入'}).click();
 await expect(message).toBeFocused();await expect(message).toBeInViewport();
 await work.scrollIntoViewIfNeeded();await expect(work).toBeInViewport();
 await message.fill('留在编辑中的文字，切换后仍存在。');
 await draft.click();await openDraftGroup(page);await expect(page.getByRole('textbox',{name:'任务标题',exact:true}).first()).toHaveValue('合成事项 1');
 await chat.click();await expect(message).toHaveValue('留在编辑中的文字，切换后仍存在。');
 await expect(page.getByRole('button',{name:'保存需求笔记',exact:true})).toBeHidden();
 await page.locator('.ai-requirements > summary').click();
 await expect(page.getByRole('button',{name:'保存需求笔记',exact:true})).toBeVisible();
 await page.screenshot({path:info.outputPath('ai-chat-short-window.png')});expect(f.calls.filter(x=>x.path.endsWith('/jobs'))).toHaveLength(1);
});

test('collaboration file cancellation, reselection, read-only preview and new-chat navigation preserve the intended steps',async({page},info)=>{
 const f=await fixture(page,{existing:true,mode:'ROUTE'});await ai(page,true);await expect(page.getByText('历史要求 18',{exact:true})).toBeVisible();await tab(page,'导入与协作').click();
 const panel=page.getByRole('region',{name:'外部AI协作'});
 const format=page.locator('details.ai-external-format');
 await format.locator('summary').click();
 const formatGap=()=>format.evaluate(el=>el.querySelector('button')!.getBoundingClientRect().top-el.querySelector('textarea')!.getBoundingClientRect().bottom);
 expect(await formatGap()).toBeGreaterThanOrEqual(8);
 await panel.getByLabel('外部修改要求',{exact:true}).fill('只改第一条事项说明。');await expect(panel.getByRole('button',{name:/准备协作材料/})).toBeDisabled();await panel.getByRole('checkbox',{name:/我已核对所选草稿/}).check();
 await panel.getByRole('button',{name:/准备协作材料/}).click();await expect(panel.getByText('已准备所选协作材料；尚未发给任何外部服务。')).toBeVisible();
 const source=panel.getByRole('textbox',{name:'外部返回协作JSON'}),input=panel.locator('input[type=file]');
 const data=material(sample('ROUTE'));data.draft.items[0].note='合成返回的新说明';
 await input.setInputFiles(file('returned-synthetic.json',data));await expect(panel.getByText('returned-synthetic.json',{exact:true})).toBeVisible();
 await input.setInputFiles([]);await expect(source).toHaveValue(JSON.stringify(data));await expect(panel.getByText('returned-synthetic.json',{exact:true})).toBeVisible();
 await input.setInputFiles(file('wrong-file.json',{format:'plan-cabin-ai-draft'}));await expect(panel.getByRole('alert')).toContainText('工作区备份');await expect(source).toHaveValue(JSON.stringify(data));
 await input.setInputFiles(file('returned-synthetic.json',data));await expect(panel.getByRole('alert')).toHaveCount(0);
 await tab(page,'对话').click();await tab(page,'导入与协作').click();await expect(panel.getByText('returned-synthetic.json',{exact:true})).toBeVisible();
 const before=f.current()?.version;await panel.getByRole('button',{name:'只读预检协作材料'}).click();await expect(panel.getByRole('region',{name:'协作差异预览'})).toContainText('合成返回的新说明');
 const apply=panel.getByRole('button',{name:'确认保存返回草稿'});await expect(apply).toBeDisabled();expect(f.current()?.version).toBe(before);
 for(const width of [1280,410]){
   await page.setViewportSize({width,height:820});
   expect(await formatGap()).toBeGreaterThanOrEqual(8);
   const gap=await apply.evaluate(el=>el.getBoundingClientRect().top-el.previousElementSibling!.getBoundingClientRect().bottom);
   expect(gap).toBeGreaterThanOrEqual(8);
 }
 await panel.getByRole('checkbox',{name:/我已核对差异/}).check();await apply.click();await expect(panel.getByRole('status').filter({hasText:'已保存到对话草稿'})).toBeVisible();
 expect(f.current()?.applied).toBeNull();expect(f.calls.filter(x=>x.path.endsWith('/jobs')||x.path.endsWith('/apply'))).toHaveLength(0);
 await panel.getByRole('button',{name:'选择协作JSON文件'}).scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('ai-collaboration-file.png')});
 await page.getByRole('button',{name:'新建对话',exact:true}).click();await expect(tab(page,'对话')).toHaveAttribute('aria-selected','true');await expect(page.getByRole('textbox',{name:'你的目标或修改要求'})).toHaveValue('');
});

test('desktop draft controls, cloud/local copies and file restore keep private workspace and confirmations',async({page})=>{
 const f=await fixture(page,{existing:true,mode:'ROUTE'});await ai(page,true);await expect(page.getByText('历史要求 18',{exact:true})).toBeVisible();await tab(page,'草稿预览').click();
 await openDraftGroup(page,/查看明细 · 基础阶段/);
 const item=page.locator('.ai-draft-item').first();await choose(item.getByRole('combobox',{name:'所属阶段'}),'实践阶段');
 const changed=page.locator('.ai-draft-item').filter({has:page.getByText('步骤 2',{exact:true})});await changed.getByText(/前置步骤/).click();await changed.getByRole('checkbox',{name:'合成事项 1',exact:true}).check();
 await page.getByRole('button',{name:'保存草稿修改',exact:true}).click();await expect.poll(()=>f.current()?.draft?.items[0].stageId).toBe('s2');
 expect(f.current()?.draft?.items.some(i=>i.prerequisites.includes('i0'))).toBe(true);
 const shelf=page.getByRole('region',{name:'规划草稿箱'});await shelf.getByRole('button',{name:'保存到云端草稿箱'}).click();await expect(shelf).toContainText('已保存云端');await expect(shelf).toContainText(/云端\s*13/);
 await shelf.getByRole('button',{name:'打开草稿箱'}).click();
 const data:WorkspaceContent={schemaVersion:1,mode:'ROUTE',message:'本机文件内的输入',importJson:'',draft:sample('ROUTE'),sourceSessionId:null,sourceVersion:null};
 page.once('dialog',d=>d.dismiss());await shelf.locator('input[type=file]').setInputFiles(file('private-synthetic.json',{format:'plan-cabin-ai-draft',schemaVersion:1,name:'恢复候选',content:data}));await expect(shelf.getByText('private-synthetic.json')).toHaveCount(0);
 page.once('dialog',d=>d.accept());await shelf.locator('input[type=file]').setInputFiles(file('private-synthetic.json',{format:'plan-cabin-ai-draft',schemaVersion:1,name:'恢复候选',content:data}));await expect(shelf).toContainText('private-synthetic.json');
 await tab(page,'对话').click();await expect(page.getByRole('textbox',{name:'你的目标或修改要求'})).toHaveValue('本机文件内的输入');await tab(page,'草稿预览').click();await expect(page.getByRole('button',{name:'确认生成',exact:true})).toBeDisabled();
 expect(f.calls.filter(x=>x.path.endsWith('/jobs')||x.path.endsWith('/apply'))).toHaveLength(0);
});

test('pacing examples keep replacement confirmation and return from another tab without sending',async({page})=>{
 const f=await fixture(page,{existing:true,adjustment:true});await ai(page,true);await expect(page.getByText('历史要求 18',{exact:true})).toBeVisible();
 const message=page.getByRole('textbox',{name:'你的目标或修改要求'}),guide=page.getByRole('region',{name:'调整节奏指南'});
 await expect(guide.getByRole('link',{name:'查看 AI 教学'})).toHaveCSS('text-decoration-line','none');
 await message.fill('仍未发送的原需求');await tab(page,'草稿预览').click();
 const idea=guide.getByRole('button').first();
 page.once('dialog',d=>d.dismiss());await idea.click();await expect(tab(page,'草稿预览')).toHaveAttribute('aria-selected','true');
 page.once('dialog',d=>d.accept());await idea.click();await expect(tab(page,'对话')).toHaveAttribute('aria-selected','true');
 await expect(message).not.toHaveValue('仍未发送的原需求');await expect(message).not.toHaveValue('');expect(f.calls.filter(x=>x.path.endsWith('/jobs')).length).toBe(0);
});
