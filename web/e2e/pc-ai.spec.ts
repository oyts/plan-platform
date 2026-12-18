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
async function fixture(page:Page,{enabled=true,existing=false,mode='PLAN',theme='simple',adjustment=false,native=true}:{enabled?:boolean;existing?:boolean;mode?:AiMode;theme?:string;adjustment?:boolean;native?:boolean}={}){
 let value:AiSession|null=existing?{id:sid,mode,recommendedMode:mode,version:0,draft:sample(mode),applied:null,requirementsText:'已记录目标和时间，保留每周休息日。',expiresAt:'2027-01-02T00:00:00Z',turns:Array.from({length:18},(_,i)=>({id:`turn-${i}`,state:'SUCCEEDED',message:`历史要求 ${i+1}`,reply:'这是一段不会调用外部服务的合成回复，用来验收长历史。'.repeat(6),error:null,createdAt:'2026-11-22T00:00:00Z'}))}:null;
 const calls:{path:string;method:string;body:any}[]=[];
 if(value&&adjustment)value.adjustment={original:sample(mode),protectedItems:['i0'],path:'/plans/alpha'};
 let unblock:()=>void=()=>undefined,held:Promise<void>|null=null;
 let conflictOnUpdate=false;
 const cloud=new Map(Array.from({length:12},(_,i)=>{const id=`cloud-${i+1}`;return [id,{id,name:`合成云端草稿 ${i+1}`,version:1,updatedAt:'2026-11-22T00:00:00Z',processing:false,adjustment:false,content:{schemaVersion:1,mode,message:'',importJson:'',draft:sample(mode),sourceSessionId:null,sourceVersion:null}}];}));
 const respond=async(req:Request)=>{
  const reply=(data:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const p=req.path,m=req.method,body=req.body?JSON.parse(req.body):{};
  if(p==='/api/auth/refresh')return reply({accessToken:'local-pc-ai-fixture',expiresInSeconds:3600,user:person});
  if(p==='/api/auth/config')return reply({invitationEnabled:true,aiEnabled:true,planRestDaysEnabled:true,todoEnabled:true,apiVersion:1});
  if(p==='/api/auth/me')return reply(person);
  if(m!=='GET')calls.push({path:p,method:m,body});
  if(p==='/api/ai/capabilities')return reply({available:enabled,message:'AI 暂未开放，可继续手动创建或导入草稿。',maxInputChars:8000,adjustmentEnabled:true,intentEnabled:true,requirementsEnabled:true,longPlanningEnabled:true,collaborationEnabled:true,limits});
  if(p==='/api/ai/quota')return reply({dailyLimit:enabled?20:0,remaining:enabled?18:0,used:enabled?2:0,pending:0});
  if(p==='/api/ai/sessions'&&m==='GET')return reply(value?[{id:sid,mode:value.mode,createdAt:'2026-11-22T00:00:00Z',updatedAt:'2026-11-22T00:00:00Z',adjustment:false,applied:false,processing:false}]:[]);
  if(p==='/api/ai/sessions'&&m==='POST'){value={id:sid,mode:body.mode,recommendedMode:null,version:0,draft:null,applied:null,turns:[],requirementsText:'',expiresAt:'2027-01-02T00:00:00Z'};return reply(value,201);}
  if(p===`/api/ai/sessions/${sid}`&&value)return reply(value);
  if(p.endsWith('/requirements')&&value){value.requirementsText=body.text;value.version++;return reply(value);}
  if(p.endsWith('/draft')&&value){value.draft=JSON.parse(body.draftJson);value.version++;return reply(value);}
  if(p.endsWith('/jobs')&&value){
   if(held)await held;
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
 return {calls,current:()=>value,conflictOnUpdate:()=>{conflictOnUpdate=true;},hold:()=>{held=new Promise<void>(resolve=>{unblock=resolve;});},release:()=>{unblock();held=null;}};
}

async function onPath(page:Page,path:string){await page.evaluate(to=>{location.hash=to;},path);await expect(page).toHaveURL(url=>url.hash==='#'+path);}
async function ai(page:Page,existing=false){await onPath(page,existing?`/ai?session=${sid}`:'/ai');await expect(page.getByRole('heading',{name:'AI 规划助手',exact:true})).toBeVisible();}

test('Starbound AI surfaces distinguish the three panels without changing long drafts and collaboration',async({page},info)=>{
 const f=await fixture(page,{theme:'stars',existing:true,mode:'ROUTE'});await ai(page,true);
 const root=page.locator('.ai-desktop--star');
 const chat=tab(page,'对话'), draft=tab(page,'草稿预览'), transfer=tab(page,'导入与协作');
 await expect(root.getByText('历史要求 18',{exact:true})).toBeVisible();
 for(const label of ['.ai-chat>.section-title>strong','.ai-user-message>strong','.ai-assistant-message>strong'])
  await expect(root.locator(label).first()).toHaveCSS('color','rgb(81, 50, 128)');
 await expect(root.locator('.ai-user-message').first()).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(root.locator('.ai-assistant-message').first()).not.toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(root.locator('.ai-turns')).toHaveCSS('max-height','none');
 await expect(chat).toHaveCSS('background-color','rgb(83, 52, 135)');
 await expect(root.getByRole('region',{name:'本日 AI 额度'})).toContainText(/剩余\s*18/);
 await page.screenshot({path:info.outputPath('star-ai-chat-wide.png')});
 await chat.press('ArrowRight');
 await expect(draft).toBeFocused();await expect(draft).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await expect(draft).toHaveCSS('background-color','rgb(83, 52, 135)');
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

test('Starbound AI surfaces stay off Windows simple and ordinary star Web',async({page,browser})=>{
 await fixture(page);await ai(page);
 await expect(page.getByRole('tablist',{name:'AI 工作区'})).toBeVisible();
 await expect(page.locator('.ai-desktop--star')).toHaveCount(0);
 const web=await browser.newPage({baseURL:new URL(page.url()).origin});
 try{
  await fixture(web,{theme:'stars',native:false});
  await web.goto('/ai');await expect(web.getByRole('heading',{name:'AI 规划助手',exact:true})).toBeVisible();
  await expect(web.locator('.ai-desktop--star')).toHaveCount(0);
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

test('polish: star web recovery keeps the description and gives both actions space',async({page})=>{
 const {calls}=await fixture(page,{existing:true,native:false,theme:'stars'});
 await page.goto(`/ai?session=${sid}`);
 const shelf=page.getByRole('region',{name:'规划草稿箱'}),message=page.getByRole('textbox',{name:'你的目标或修改要求'});
 await message.fill('星主题合成本机草稿');await shelf.getByRole('button',{name:'保存到本机',exact:true}).click();
 await expect(shelf.getByRole('status').first()).toHaveText('已存本机');await page.reload();
 await expect(shelf.getByText(/发现此工作区上次的本机内容/)).toBeVisible();
 const restore=shelf.getByRole('button',{name:'恢复本机草稿'}),later=shelf.getByRole('button',{name:'暂不恢复'});
 await expect(restore).not.toHaveClass(/\bprimary\b/);await expect(restore.locator('..')).toHaveCSS('flex-wrap','wrap');
 for(const width of [1280,410]){
   await page.setViewportSize({width,height:650});
   const a=await restore.boundingBox(),b=await later.boundingBox();expect(a&&b&&(b.x>=a.x+a.width+7||b.y>=a.y+a.height+7)).toBeTruthy();
 }
 await restore.click();await expect(message).toHaveValue('星主题合成本机草稿');expect(calls.filter(x=>x.path.startsWith('/api/ai/'))).toHaveLength(0);
});

async function expectReleaseHistoryInView(page:Page){
 const region=page.getByRole('region',{name:'版本说明与历史',exact:true});
 await expect(region).toBeFocused();
 await expect.poll(()=>region.getByRole('heading').evaluate(title=>{
   const rect=title.getBoundingClientRect(),header=document.querySelector('.site-header')?.getBoundingClientRect();
   return rect.top>=Math.max(0,header?.bottom??0)&&rect.bottom<=window.innerHeight;
 })).toBe(true);
}

test('polish: button links keep text centered and focus visible without changing ordinary links',async({page})=>{
 await page.route('**/api/**',r=>{
   const path=new URL(r.request().url()).pathname;
   return r.fulfill({json:path==='/api/auth/refresh'?{accessToken:'local-pc-ai-fixture',expiresInSeconds:3600,user:person}:path==='/api/auth/me'?person:path==='/api/auth/config'?{apiVersion:1}:[]});
 });
 await page.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',showIp:false,chosen:true})),owner);
 await page.goto('/help');
 const history=page.getByRole('link',{name:'回看版本说明'});
 await expect(history).toBeVisible();await expect(history).toHaveCSS('text-decoration-line','none');await expect(history).toHaveCSS('justify-content','center');
 await page.keyboard.press('Tab');await history.focus();await expect(history).toHaveCSS('outline-style','solid');
 await page.setViewportSize({width:410,height:600});await expect(history).toHaveCSS('text-decoration-line','none');
 await history.press('Enter');await expect(page).toHaveURL(/\/help#release-history$/);
 await expectReleaseHistoryInView(page);
 const ordinary=page.locator('.help-capabilities a:not(.btn)').first();await expect(ordinary).toHaveCSS('text-decoration-line','underline');
});

for(const theme of ['simple','stars']){
 test(`polish: native ${theme} update notice scrolls to visible version history`,async({page})=>{
  await fixture(page,{theme});
  const link=page.getByRole('link',{name:theme==='simple'?'查看版本说明':'回看版本说明',exact:true});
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

test('long chat and draft share document scroll; tab switching retains edits and never duplicates a pending send',async({page},info)=>{
 const f=await fixture(page,{existing:true});await ai(page,true);
 await expect(page.getByText('历史要求 18',{exact:true})).toBeVisible();
 const work=page.getByRole('tablist',{name:'AI 工作区'}),chat=tab(page,'对话'),draft=tab(page,'草稿预览');
 const message=page.getByRole('textbox',{name:'你的目标或修改要求'});
 await expect(page.locator('.ai-chat-body')).toHaveCSS('overflow-y','visible');await expect(page.locator('.ai-turns')).toHaveCSS('max-height','none');
 await chat.focus();await chat.press('ArrowRight');await expect(draft).toBeFocused();await expect(draft).toHaveAttribute('aria-selected','true');
 await expect(page.locator('.ai-preview-body')).toHaveCSS('overflow-y','visible');await expect(page.getByRole('textbox',{name:'任务标题',exact:true})).toHaveCount(10);
 await page.getByRole('button',{name:'下一组',exact:true}).click();await expect(page.getByRole('textbox',{name:'任务标题',exact:true}).first()).toHaveValue('合成事项 11');
 await draft.press('Home');await expect(chat).toBeFocused();await message.fill('确认调用模拟接口，并保留输入状态。');
 f.hold();await page.getByRole('button',{name:'发送并讨论',exact:true}).click();await expect.poll(()=>f.calls.filter(x=>x.path.endsWith('/jobs')).length).toBe(1);
 await tab(page,'导入与协作').click();f.release();await expect.poll(()=>f.current()?.turns.length).toBe(19);
 await expect(tab(page,'导入与协作')).toHaveAttribute('aria-selected','true');await chat.click();await expect(page.getByText('本轮合成回复已完成，切换不重复发送。')).toBeVisible();
 await page.getByRole('button',{name:'跳到最新回复'}).click();expect(await page.evaluate(()=>window.scrollY)).toBeGreaterThan(200);
 await page.setViewportSize({width:880,height:470});expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 await expect(work).toBeInViewport();await message.fill('留在编辑中的文字，切换后仍存在。');
 await draft.click();await expect(page.getByRole('textbox',{name:'任务标题',exact:true}).first()).toHaveValue('合成事项 1');
 await chat.click();await expect(message).toHaveValue('留在编辑中的文字，切换后仍存在。');await expect(page.getByRole('button',{name:'保存需求笔记',exact:true})).toBeVisible();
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
