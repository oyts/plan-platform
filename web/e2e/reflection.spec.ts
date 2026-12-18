import {test,expect,type Page,type Locator} from '@playwright/test';
const id='20000000-0000-4000-8000-000000000001',sessionId='30000000-0000-4000-8000-000000000001';
const notes=()=>({wins:'',blockers:'',nextFocus:'',energy:'UNSPECIFIED',burden:'UNSPECIFIED',reviewed:false,openToIncrease:false,version:null as number|null,updatedAt:null as string|null});
async function setup(page:Page,week=false){
 const state={notes:notes(),offline:false,conflict:false,puts:0,jobs:0,analyses:0,business:0,guide:false,guideClaimed:false,includeTarget:false,trend:true,
 longItems:false,longTargets:false,weeklyDates:[] as string[],weekBatches:[] as number[],failWeekBatch:false,failPreferencesRead:false,failPreferencesWrite:false,preferencesWrites:0,prefs:{completionGuide:true,dailyEnabled:false,dailyTime:'22:30',weeklyEnabled:false,weekDay:7,weeklyTime:'22:30',trendEnabled:true,version:null as number|null}};
 await page.route('**/api/**',async route=>{if(state.offline)return route.abort('failed');const request=route.request(),path=new URL(request.url()).pathname,params=new URL(request.url()).searchParams;
  if(path==='/api/auth/config')return route.fulfill({json:{apiVersion:1,serverVersion:'0.1.17',registrationEnabled:false,invitationEnabled:true}});
  if(path==='/api/auth/refresh')return route.fulfill({json:{accessToken:'synthetic-review-only',user:{id,displayName:'复盘合成用户',email:'reflection@example.test',role:'USER'}}});
  if(path==='/api/reflection/guides/claim'){const first=state.guide&&!state.guideClaimed;state.guideClaimed||=first;return route.fulfill({json:first?[{message:'今天安排的周期任务与待办已收尾，要花一分钟回顾吗？',path:'/reflection?kind=DAY&date=2026-10-20'}]:[]});}
  if(path==='/api/reflection/facts')return route.fulfill({json:{kind:params.get('kind')??'DAY',start:params.get('start'),end:params.get('kind')==='WEEK'?'2026-10-18':params.get('start'),calculatedAt:'2026-10-20T02:00:00Z',timezone:'Asia/Shanghai',plan:{arranged:3,arrangedCompleted:1,open:1,skipped:1,actuallyCompleted:2,completedWithoutTime:0},todo:{arranged:1,arrangedCompleted:0,open:1,skipped:0,actuallyCompleted:0,completedWithoutTime:1},routeCompleted:2,recordedPlanSeconds:1500,hasApplicableItems:true,allApplicableComplete:false}});
  if(path==='/api/weekly/reviews'){
   const p=Number(params.get('page')),size=Number(params.get('size'));state.weekBatches.push(p);
   if(p===1&&state.failWeekBatch)return route.fulfill({status:503,json:{message:'合成历史暂不可读'}});
   return route.fulfill({json:{page:p,size,totalElements:state.weeklyDates.length,totalPages:Math.ceil(state.weeklyDates.length/size),content:state.weeklyDates.slice(p*size,(p+1)*size).map(weekStart=>({...state.notes,weekStart,nextFocus:'合成周重点'}))}});
  }
  if(path.startsWith('/api/reflection/days/')||path.startsWith('/api/weekly/reviews/')){
   if(request.method()==='PUT'){if(state.conflict)return route.fulfill({status:409,json:{message:'日复盘已在其他设备变化，当前输入已保留。请比较最新版本后再保存。'}});state.puts++;state.notes={...state.notes,...request.postDataJSON(),version:(state.notes.version??-1)+1,updatedAt:'2026-10-20T03:00:00Z'};}
   return route.fulfill({json:{...state.notes,date:'2026-10-20',weekStart:path.split('/').at(-1)}});
  }
  if(path==='/api/reflection/preferences'){
   if(request.method()==='PUT'){
    const body=request.postDataJSON();if(state.failPreferencesWrite||body.version!==state.prefs.version)return route.fulfill({status:409,json:{message:'复盘偏好已变化，请重新读取。'}});
    state.preferencesWrites++;state.prefs={...state.prefs,...body,version:(state.prefs.version??-1)+1};
   }else if(state.failPreferencesRead)return route.fulfill({status:503,json:{message:'合成复盘提醒读取失败'}});
   return route.fulfill({json:state.prefs});
  }
  if(path==='/api/reminders/preferences')return route.fulfill({json:{zone:'Asia/Shanghai',advanceEnabled:false,advanceMinutes:15,startEnabled:false,todoEnabled:false,todoTime:'21:00',quietEnabled:false,quietFrom:'23:00',quietUntil:'07:00',hideDetails:true,primaryDeviceId:null,version:null}});
  if(path==='/api/reflection/items'){
   const pg=Number(params.get('page')??0),total=params.get('bucket')==='ACTUAL'?0:params.get('bucket')==='OPEN'?1:state.longItems?23:1;
   const content=Array.from({length:Math.min(20,total-pg*20)},(_,index)=>({kind:params.get('mode'),id:index===0&&pg===0?id:`${String(pg*20+index+1).padStart(8,'0')}-0000-4000-8000-000000000001`,parentId:id,title:index===0&&pg===0?'合成事项：按所选口径显示'+(state.longItems?'，这是一段用来验收窄窗中可以完整换行的较长任务名称。':''):`合成明细 ${pg*20+index+1}`,arrangedDate:'2026-10-20',status:'PENDING',completedAt:null}));
   return route.fulfill({json:{content,totalElements:total,totalPages:Math.ceil(total/20),page:pg,size:20}});
  }
  if(path==='/api/reflection/trend')return route.fulfill({json:{eligible:state.trend,reason:state.trend?'已有两周有效记录，可以先讨论阻塞与负担；完成率不等于还有精力。':'上次节奏讨论后的14天冷却中，可先回顾调整感受。',nextEligibleAt:state.trend?null:'2026-11-03T02:00:00Z',increaseAllowed:false,weeks:[],lastDecision:state.trend?null:'DECLINED'}});
  if(path.endsWith('/decision')){state.trend=false;return route.fulfill({json:{eligible:false,reason:'主动提示冷却14天，手动分析仍可用。',nextEligibleAt:'2026-11-03T02:00:00Z',increaseAllowed:false,weeks:[],lastDecision:'DECLINED'}});}
  if(path==='/api/reflection/targets'){
   const pg=Number(params.get('page')??0),size=Number(params.get('size')??20),total=params.get('mode')==='TODO'?0:state.longTargets&&params.get('mode')!=='ROUTE'?size+1:1;
   const content=Array.from({length:Math.min(size,total-pg*size)},(_,i)=>({id:i?`${String(i).padStart(8,'0')}-0000-4000-8000-000000000002`:id,name:pg?'第二页合成计划':i?`合成规划 ${i+1}`:'合成选中周期计划'}));
   return route.fulfill({json:{content,totalElements:total,totalPages:Math.ceil(total/size),page:pg,size}});
  }
  if(path==='/api/reflection/analysis-preview'){const b=request.postDataJSON();state.includeTarget=!!b.relatedId;return route.fulfill({json:{kind:b.kind,start:b.start,fingerprint:'a'.repeat(64),contentJson:JSON.stringify({kind:b.kind,facts:{planActuallyCompleted:2},notesIncluded:b.includeNotes,...(b.relatedId?{selectedPlanning:{name:'合成选中周期计划'}}:{})})}});}
  if(path==='/api/reflection/analyses'){if(request.method()==='POST'){state.analyses++;return route.fulfill({json:session()});}return route.fulfill({json:state.analyses?[{id:sessionId,version:0,kind:week?'WEEK':'DAY',start:'2026-10-20',createdAt:'2026-10-20T02:00:00Z',expiresAt:'2026-11-19T02:00:00Z'}]:[]});}
  if(path===`/api/ai/sessions/${sessionId}/jobs`){state.jobs++;return route.fulfill({status:202,json:{id:'synthetic-job',state:'SUCCEEDED',error:null}});}
  if(path===`/api/ai/sessions/${sessionId}`)return route.fulfill({json:session()});
  if(path==='/api/ai/sessions')return route.fulfill({json:[]});
  if(!['GET','HEAD'].includes(request.method())&&/\/(plans|todos|mainlines|apply)/.test(path))state.business++;
  return route.fulfill({json:[]});
 });
 function session(){return{id:sessionId,mode:null,recommendedMode:null,version:state.jobs,expiresAt:'2026-11-19T02:00:00Z',draft:null,applied:null,adjustment:null,review:{kind:week?'WEEK':'DAY'},turns:state.jobs?[{id:'synthetic-job',state:'SUCCEEDED',message:'合成请求',reply:'合成分析：先识别阻塞，保持小步前进。本次未修改任何计划。',error:null,createdAt:'2026-10-20T02:00:00Z'}]:[]};}
 return state;
}
test('separate arranged and actual facts, unknown time, and no route debt',async({page},info)=>{await setup(page);await page.goto('/reflection?kind=DAY&date=2026-10-20');await expect(page.getByRole('heading',{name:'日周复盘',exact:true})).toBeVisible();await expect(page.getByText('不设每日配额，不计作未完成或逾期')).toBeVisible();await expect(page.getByText('无法归属具体日期',{exact:false})).toBeVisible();await expect(page.getByLabel('精力自述（可选）')).toHaveValue('UNSPECIFIED');await expect(page.getByLabel('我已完成这次复盘，不再提醒本期复盘')).not.toBeChecked();await page.screenshot({path:info.outputPath('reflection-facts.png'),fullPage:true});});
test('private notes reopen offline without replaying AI or cloud writes',async({page})=>{const f=await setup(page);await page.goto('/reflection?date=2026-10-20');await page.getByLabel('收获',{exact:true}).fill('合成本机复盘');await page.getByRole('button',{name:'保存本机草稿',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'已存本机'})).toBeVisible();f.offline=true;await page.reload();await expect(page.getByLabel('收获',{exact:true})).toHaveValue('合成本机复盘');await expect(page.getByRole('button',{name:'保存云端复盘',exact:true})).toBeDisabled();expect(f.puts).toBe(0);expect(f.jobs).toBe(0);});
test('409 keeps input, compares cloud, and requires a second explicit save',async({page})=>{const f=await setup(page);await page.goto('/reflection?date=2026-10-20');await page.getByLabel('收获',{exact:true}).fill('本机编辑');f.conflict=true;await page.getByRole('button',{name:'保存云端复盘',exact:true}).click();await expect(page.getByRole('alert')).toContainText('其他设备');expect(f.puts).toBe(0);f.notes={...f.notes,wins:'云端编辑',version:1};f.conflict=false;await page.getByRole('button',{name:'读取最新云端版本',exact:true}).click();await expect(page.getByLabel('收获',{exact:true})).toHaveValue('本机编辑');await expect(page.getByText('云端收获：云端编辑')).toBeVisible();page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'已比较，采用最新版本号'}).click();expect(f.puts).toBe(0);await page.getByRole('button',{name:'保存云端复盘',exact:true}).click();expect(f.puts).toBe(1);});
test('preview and consent are separate from paid submission, with no daily adjustment entry',async({page})=>{const f=await setup(page);await page.goto('/reflection?date=2026-10-20');await page.getByRole('button',{name:'预览将发送的内容'}).click();await expect(page.getByRole('heading',{name:'只发送以下内容'})).toBeVisible();await expect(page.getByRole('button',{name:'建立分析会话，尚不调用AI'})).toBeDisabled();expect(f.jobs).toBe(0);await page.getByRole('checkbox',{name:'我已核对本次范围，同意发送给DeepSeek处理；不包含账号凭据'}).check();await page.getByRole('button',{name:'建立分析会话，尚不调用AI'}).click();await expect(page.getByLabel('与AI讨论')).not.toHaveValue('');expect(f.jobs).toBe(0);await page.getByRole('button',{name:'发送分析请求'}).click();await expect(page.getByText('合成分析：先识别阻塞',{exact:false})).toBeVisible();expect(f.jobs).toBe(1);expect(f.business).toBe(0);await expect(page.getByRole('heading',{name:'从建议到调整'})).toHaveCount(0);});
test('weekly trend can be declined, and only selected planning enters preview',async({page})=>{const f=await setup(page,true);f.notes={...f.notes,reviewed:true};await page.goto('/reflection?kind=WEEK&date=2026-10-12');await page.getByRole('button',{name:'保持现状，不调整'}).click();await expect(page.getByText('主动提示冷却14天，手动分析仍可用。')).toBeVisible();await page.getByText('选择一份相关规划（可选）',{exact:true}).click();await page.getByRole('button',{name:'读取本人对象',exact:true}).click();await page.getByLabel('本人相关规划').selectOption(id);await page.getByRole('checkbox',{name:'在本次分析中附带这份规划的必要结构与说明'}).check();await page.getByRole('button',{name:'预览将发送的内容'}).click();await expect(page.locator('.analysis-preview pre')).toContainText('合成选中周期计划');expect(f.includeTarget).toBe(true);await expect(page.getByRole('link',{name:'预览所选对象的AI调整'})).toHaveAttribute('href',`/ai?mode=PLAN&target=${id}`);});
test('completion guide is nonblocking and 320px review controls do not overflow',async({page},info)=>{const f=await setup(page);f.guide=true;await page.setViewportSize({width:320,height:740});await page.goto('/reflection?date=2026-10-20');await expect(page.getByRole('complementary',{name:'日复盘引导'})).toBeVisible();await page.getByRole('button',{name:'暂时不用',exact:true}).click();await expect(page.getByRole('complementary',{name:'日复盘引导'})).toHaveCount(0);await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:info.outputPath('reflection-320.png'),fullPage:true});});

async function setupDesktop(page:Page,theme:'simple'|'stars'='simple'){
 await page.clock.setFixedTime(new Date('2026-10-20T12:00:00+08:00'));
 await page.addInitScript(({theme,id})=>{
   localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent('http://127.0.0.1:43276')}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
   const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown};
   w.isTauri=true;w.__TAURI_INTERNALS__={invoke:async(cmd:string,args:{request:{path:string;method:string;query:string|null;body:string|null;headers:Record<string,string>}})=>{
     if(cmd==='desktop_info')return {version:'0.1.30',serverUrl:'http://127.0.0.1:43276',updatesEnabled:false};
     if(cmd==='reminder_status')return {enabled:false};
     if(cmd!=='desktop_request')return null;
     const {path,query,method,body,headers}=args.request;
     const response=await fetch(query?`${path}?${query}`:path,{method,body,headers});
     return {status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()};
   }};
 },{theme,id});
}
for(const width of [1280,410])test(`action spacing: reflection details and AI object pagination at ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:850});const f=await setup(page);f.longItems=true;f.longTargets=true;
 await setupDesktop(page);await page.goto('/#/reflection?date=2026-10-20');
 await page.getByText('查看事项明细',{exact:true}).click();
 const box=page.locator('.pc-reflection-items'),last=box.locator('.reflection-item').last();
 const next=box.getByRole('button',{name:'下一页事项'}),prev=box.getByRole('button',{name:'上一页事项'});
 await expect(box.locator('.reflection-item')).toHaveCount(20);
 const gap=async(upper:ReturnType<Page['locator']>,lower:ReturnType<Page['locator']>)=>{
  const a=await upper.boundingBox(),b=await lower.boundingBox();return b!.y-a!.y-a!.height;
 };
 const itemGap=await gap(last,box.locator('.button-row'));
 const bottomGap=await box.evaluate(el=>el.getBoundingClientRect().bottom-el.lastElementChild!.getBoundingClientRect().bottom);
 expect.soft(itemGap,'space after the last item').toBeGreaterThanOrEqual(12);
 expect.soft(bottomGap,'space below item paging').toBeGreaterThanOrEqual(16);
 await next.focus();await next.press('Enter');await expect(last).toContainText('合成明细 23');
 await box.evaluate(el=>el.scrollIntoView({block:'center'}));
 await box.screenshot({path:info.outputPath('reflection-item-pager.png')});
 await prev.focus();await prev.press('Enter');await expect(last).toContainText('合成明细 20');
 const picker=page.locator('.pc-ai-prepare details');await picker.locator('summary').click();
 await picker.getByRole('button',{name:'读取本人对象'}).click();
 const nextTarget=picker.getByRole('button',{name:'下一页对象'}),prevTarget=picker.getByRole('button',{name:'上一页对象'});
 const targetBefore=await gap(picker.locator('.self-report'),picker.locator('.button-row'));
 const targetAfter=await gap(picker.locator('.button-row'),picker.locator('.check'));
 expect.soft(targetBefore,'space between chooser and its actions').toBeGreaterThanOrEqual(12);
 expect.soft(targetAfter,'space between actions and inclusion option').toBeGreaterThanOrEqual(12);
 await nextTarget.focus();await nextTarget.press('Enter');
 const target=picker.getByRole('combobox',{name:'本人相关规划'});await target.click();
 await expect(page.getByRole('option',{name:'第二页合成计划'})).toBeVisible();await target.press('Escape');
 await prevTarget.focus();await prevTarget.press('Enter');await target.click();
 await expect(page.getByRole('option',{name:'合成选中周期计划'})).toBeVisible();await target.press('Escape');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect(f.jobs).toBe(0);expect(f.business).toBe(0);
 await info.attach('geometry',{body:JSON.stringify({width,itemGap,bottomGap,targetBefore,targetAfter}),contentType:'application/json'});
 await picker.evaluate(el=>el.scrollIntoView({block:'center'}));
 await picker.screenshot({path:info.outputPath('reflection-ai-objects.png')});
});

test('PC consistency: reflection discussion grows after consent without sending a request',async({page})=>{
 const f=await setup(page);await setupDesktop(page);await page.goto('/#/reflection?date=2026-10-20');
 const preview=page.getByRole('button',{name:'预览将发送的内容'});await preview.focus();await preview.press('Enter');
 const begin=page.getByRole('button',{name:'建立分析会话，尚不调用AI'});await expect(begin).toBeDisabled();
 await page.getByRole('checkbox',{name:/同意发送给DeepSeek处理/}).check();await begin.click();
 const input=page.getByLabel('与AI讨论');await expect(input).toHaveCSS('resize','none');await input.fill('合成内容\n用于验证桌面讨论输入');
 await expect(input).toBeFocused();expect(f.jobs).toBe(0);expect(f.business).toBe(0);
});

test('single page: reflection preserves counts on empty and one-page filtered lists',async({page})=>{
 const f=await setup(page);f.longItems=true;f.longTargets=true;f.weeklyDates=['2026-10-12'];
 await page.setViewportSize({width:410,height:850});await setupDesktop(page);await page.goto('/#/reflection?kind=WEEK&date=2026-10-12');
 await expect(page.getByText('2026-10-12 这一周')).toBeVisible();await expect(page.getByRole('group',{name:'按月翻阅周复盘'})).toHaveCount(0);
 await page.getByText('查看事项明细',{exact:true}).click();const region=page.locator('.pc-reflection-items');
 const prev=region.getByRole('button',{name:'上一页事项'}),next=region.getByRole('button',{name:'下一页事项'});
 await expect(region.getByText('共 23 项')).toBeVisible();await expect(prev).toBeDisabled();await next.press('Enter');
 await expect(region.getByText('合成明细 23')).toBeVisible();await expect(next).toBeDisabled();
 const bucket=region.getByRole('combobox',{name:'列表口径'});
 await bucket.click();await page.getByRole('option',{name:/本期安排且当前未完成/}).click();
 await expect(region.getByText('共 1 项')).toBeVisible();await expect(prev).toHaveCount(0);await expect(next).toHaveCount(0);
 await bucket.click();await page.getByRole('option',{name:'本期实际完成'}).click();
 await expect(region.getByText('共 0 项')).toBeVisible();await expect(region.getByText('所选口径暂无事项。')).toBeVisible();await expect(next).toHaveCount(0);
 const picker=page.locator('.pc-ai-prepare details');await picker.locator('summary').click();
 const read=picker.getByRole('button',{name:'读取本人对象'}),targetNext=picker.getByRole('button',{name:'下一页对象'}),targetPrev=picker.getByRole('button',{name:'上一页对象'});
 await read.click();await expect(targetNext).toBeEnabled();await expect(targetPrev).toBeDisabled();
 const type=picker.getByRole('combobox',{name:'相关对象类型'});await type.click();await page.getByRole('option',{name:'目标路线'}).click();
 await expect(targetNext).toHaveCount(0);await expect(targetPrev).toHaveCount(0);await expect(read).toBeEnabled();
 await type.click();await page.getByRole('option',{name:'今日待办'}).click();await expect(targetNext).toHaveCount(0);await expect(read).toBeEnabled();
 expect(f.jobs).toBe(0);
});

async function expectPressedContrast(button:Locator,hovered=false){
 await expect(button).toBeEnabled();
 await expect(button).toHaveAttribute('aria-pressed','true');
 await expect(button).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(button).toHaveCSS('background-color',hovered?'rgb(67, 39, 111)':'rgb(83, 52, 135)');
 await expect(button).toHaveCSS('border-top-color',hovered?'rgb(67, 39, 111)':'rgb(83, 52, 135)');
 const ratio=await button.evaluate(el=>{
  const brightness=(value:string)=>value.match(/[\d.]+/g)!.slice(0,3).map(v=>Number(v)/255)
   .map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4)
   .reduce((sum,c,i)=>sum+c*[0.2126,0.7152,0.0722][i],0);
  const css=getComputedStyle(el),l=[brightness(css.color),brightness(css.backgroundColor)];
  return (Math.max(...l)+0.05)/(Math.min(...l)+0.05);
 });
 expect(ratio).toBeGreaterThanOrEqual(4.5);
}

test('Starbound reflection header leaves the day and week controls clear and keeps local editing',async({page},info)=>{
 const f=await setup(page);f.longItems=true;await setupDesktop(page,'stars');await page.goto('/#/reflection?kind=DAY&date=2026-10-20');
 const title=page.getByRole('heading',{name:'跨工作区复盘',exact:true}),art=page.locator('.reflection-duo-hearts'),scope=page.getByRole('region',{name:'复盘范围'});
 const tabs=scope.getByRole('group',{name:'日周切换'});
 await expect(title).toBeVisible();await expect(art).toHaveAttribute('alt','');await expect(art).toHaveAttribute('aria-hidden','true');
 await expect(title).toHaveCSS('color','rgb(81, 50, 128)');
 await expect(page.locator('.pc-reflection-editor>h2')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(page.locator('.pc-reflection-facts article').first()).toHaveCSS('background-color','rgb(245, 237, 248)');
 const day=tabs.getByRole('button',{name:'日复盘',exact:true});
 await expectPressedContrast(day);await day.hover();await expectPressedContrast(day,true);await page.mouse.move(0,0);
 await expect(page.locator('.reflection-metrics strong').first()).toHaveCSS('color','rgb(97, 67, 155)');
 await expect.poll(()=>art.evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
 let wide=0;
 for(const width of [1280,410]){
  await page.setViewportSize({width,height:820});
  const [h,i,s]=await Promise.all([title.boundingBox(),art.boundingBox(),scope.boundingBox()]);
  expect(h!.x+h!.width).toBeLessThanOrEqual(i!.x);
  expect(i!.y+i!.height).toBeLessThanOrEqual(s!.y);
  if(width===1280)wide=i!.width;else expect(i!.width).toBeLessThan(wide);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath(`starbound-reflection-overview-${width}.png`)});
 }
 const week=tabs.getByRole('button',{name:'周复盘',exact:true});
 await day.focus();await page.keyboard.press('Tab');
 await expect(week).toBeFocused();await expect(week).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await page.keyboard.press('Enter');await expectPressedContrast(week);
 await week.hover();await expectPressedContrast(week,true);await page.mouse.move(0,0);
 await expect(scope).toContainText('本周范围');
 await expect(day).toBeEnabled();await day.press('Enter');await expect(day).toHaveAttribute('aria-pressed','true');
 await page.getByRole('textbox',{name:'收获',exact:true}).fill('合成复盘草稿');
 await page.getByRole('button',{name:'保存本机草稿',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'已存本机'})).toBeVisible();
 const detail=page.locator('.pc-reflection-items');
 await detail.locator('summary').press('Enter');
 await detail.getByRole('button',{name:'下一页事项'}).press('Enter');
 await expect(detail.locator('.reflection-item').last()).toContainText('合成明细 23');
 await expect(detail.getByRole('combobox',{name:'事项类型'})).toBeVisible();
 await expect(detail.getByRole('combobox',{name:'列表口径'})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('starbound-reflection-details-410.png')});
 expect(f.puts).toBe(0);
 expect(f.jobs).toBe(0);
});

test('Starbound reflection decoration stays off simple Windows and ordinary stars Web',async({page,context})=>{
 await setup(page);await setupDesktop(page);await page.goto('/#/reflection?date=2026-10-20');
 await expect(page.getByRole('heading',{name:'跨工作区复盘',exact:true})).toBeVisible();
 await expect(page.locator('.reflection-duo-hearts,.pc-reflection--star')).toHaveCount(0);
 const simpleSelected=page.getByRole('button',{name:'日复盘',exact:true});
 await expect(simpleSelected).toBeEnabled();
 await expect(simpleSelected).toHaveCSS('background-color','rgb(237, 242, 252)');
 const web=await context.newPage();await setup(web);
 await web.addInitScript(user=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${user}`,JSON.stringify({version:1,chosen:true,theme:'stars'})),id);
 await web.goto('/reflection?date=2026-10-20');
 await expect(web.locator('html')).toHaveAttribute('data-ui-theme','stars');
 await expect(web.getByRole('heading',{name:'跨工作区复盘',exact:true})).toBeVisible();
 await expect(web.locator('.reflection-duo-hearts,.pc-reflection--star')).toHaveCount(0);
 await web.close();
});

test('PC reflection switches day and week, protects editing and folds item details',async({page},info)=>{
 const f=await setup(page);f.longItems=true;await setupDesktop(page);
 await page.goto('/#/');
 await expect(page.getByRole('button',{name:/复盘合成用户.*退出/})).toBeVisible();
 await page.locator('.desktop-navigation').getByRole('button',{name:'更多',exact:true}).click();
 const more=page.getByRole('dialog',{name:'更多功能'});
 await expect(more.getByRole('link',{name:'周复盘',exact:true})).toHaveCount(0);
 await more.getByRole('link',{name:'跨工作区复盘',exact:true}).click();
 const tabs=page.getByRole('group',{name:'日周切换'}),daily=tabs.getByRole('button',{name:'日复盘',exact:true}),weekly=tabs.getByRole('button',{name:'周复盘',exact:true});
 const edit=page.getByRole('textbox',{name:'收获',exact:true});
 await expect(daily).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('.pc-reflection-period')).toContainText('2026-10-20');
 const date=await page.getByRole('button',{name:/选择日期 2026/}).boundingBox();
 const view=await page.getByRole('button',{name:'查看所选日期'}).boundingBox();
 expect(Math.abs(date!.y+date!.height-view!.y-view!.height)).toBeLessThanOrEqual(2);
 await expect(page.getByRole('link',{name:'周期计划每日复盘'})).toHaveAttribute('href','#/reviews');
 await expect(page.getByRole('link',{name:'原周复盘入口'})).toHaveCount(0);
 await expect(edit).toBeEnabled();
 await edit.fill('合成待保存');
 page.once('dialog',d=>d.dismiss());await weekly.click();
 await expect(daily).toHaveAttribute('aria-pressed','true');await expect(edit).toHaveValue('合成待保存');
 page.once('dialog',d=>d.accept());await weekly.focus();await page.keyboard.press('Enter');
 await expect(weekly).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('.pc-reflection-period')).toContainText('2026-10-19（周一）至 2026-10-25（周日）');
 await expect(edit).toHaveValue('');
 await expect(page.getByText('按你的感受填写精力和负担，也可以留空。',{exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'事项摘要'})).toBeVisible();
 await expect(page.locator('.reflection-metrics strong').first()).toHaveText('实际完成 2');
 expect((await page.locator('.pc-reflection-editor').boundingBox())!.width).toBeGreaterThan((await page.locator('.pc-reflection-facts').boundingBox())!.width*1.6);
 await expect(page.getByText('无法归属具体日期',{exact:false})).toBeHidden();
 const top=page.locator('.pc-reflection-workspace'),panels=page.locator('#reflection-full-width-details');
 const before=(await top.boundingBox())!;
 await page.getByText('统计口径与时间来源',{exact:true}).click();
 await expect(page.getByText('无法归属具体日期',{exact:false})).toBeVisible();
 const item=page.getByRole('link',{name:/合成事项/});await expect(item).toBeHidden();
 await page.getByText('查看事项明细',{exact:true}).click();await expect(item).toBeVisible();
 const after=(await top.boundingBox())!,below=(await panels.boundingBox())!;
 expect(Math.abs(before.height-after.height)).toBeLessThanOrEqual(1);
 expect(below.y).toBeGreaterThanOrEqual(after.y+after.height-1);
 expect(Math.abs(below.width-after.width)).toBeLessThanOrEqual(1);
 await expect(panels.locator('.reflection-item')).toHaveCount(20);
 await expect(item).toHaveCSS('text-decoration-line','none');
 await item.focus();await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
 await expect(item).toBeFocused();await expect(item).toHaveCSS('outline-style','solid');
 async function pick(label:string,option:string){await page.getByRole('combobox',{name:label,exact:true}).click();await page.getByRole('listbox',{name:label}).getByRole('option',{name:option,exact:true}).click();}
 await pick('事项类型','今日待办');await expect(item).toBeVisible();
 await expect(item).toHaveAttribute('href',`#/todos?date=2026-10-20&focus=${id}`);
 await page.getByRole('button',{name:'下一页事项'}).click();await expect(panels.locator('.reflection-item')).toHaveCount(3);
 await page.getByRole('button',{name:'上一页事项'}).click();await expect(item).toBeVisible();
 const energy=page.getByRole('group',{name:'精力自述（可选）'}),burden=page.getByRole('group',{name:'负担自述（可选）'});
 const low=energy.getByRole('radio',{name:'精力偏低'}),high=energy.getByRole('radio',{name:'精力较充足'});
 await high.dispatchEvent('pointermove',{pointerType:'touch'});await expect(energy.locator('.lit')).toHaveCount(0);
 await high.hover();await expect(energy.locator('.lit')).toHaveCount(3);
 await expect(high).not.toBeChecked();expect(f.puts).toBe(0);
 await page.getByRole('heading',{name:'事项摘要'}).hover();await expect(energy.locator('.lit')).toHaveCount(0);
 await low.click();await expect(low).toBeChecked();await page.keyboard.press('ArrowRight');
 await expect(energy.getByRole('radio',{name:'精力平稳'})).toBeChecked();
 const heavy=burden.getByRole('radio',{name:'负担偏重'});
 await heavy.hover();await expect(burden.locator('.lit')).toHaveCount(3);await expect(heavy).not.toBeChecked();
 await heavy.click();await expect(heavy).toBeChecked();
 await burden.getByRole('button',{name:'清除'}).click();await expect(burden.locator('.lit')).toHaveCount(0);
 await page.emulateMedia({reducedMotion:'reduce'});await heavy.hover();
 await expect(burden.locator('.preview svg')).toHaveCSS('transition-duration','0s');
 await heavy.click();await page.getByRole('button',{name:'保存云端复盘'}).click();
 await expect.poll(()=>f.puts).toBe(1);
 expect(f.notes).toMatchObject({energy:'STEADY',burden:'HEAVY'});
 await expect(page.getByText('复盘已保存，原任务和计时记录没有改变。',{exact:true})).toBeVisible();
 await page.evaluate(()=>scrollTo(0,0));
 await page.screenshot({path:info.outputPath('day-week-wide.png')});
 await page.setViewportSize({width:385,height:680});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await item.scrollIntoViewIfNeeded();
 expect((await item.boundingBox())!.height).toBeGreaterThan(50);
 await page.screenshot({path:info.outputPath('item-link-narrow.png')});
 await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:info.outputPath('day-week-narrow.png')});
 const ai=page.locator('.pc-reflection-ai');
 await ai.getByRole('button',{name:'预览将发送的内容'}).click();
 const establish=ai.getByRole('button',{name:'建立分析会话，尚不调用AI'});
 await expect(establish).toBeDisabled();expect(f.jobs).toBe(0);
 await ai.getByRole('checkbox',{name:/我已核对本次范围/}).check();await establish.click();
 const send=ai.getByRole('button',{name:'发送分析请求'});await expect(send).toBeEnabled();expect(f.jobs).toBe(0);
 await send.click();await expect.poll(()=>f.jobs).toBe(1);
 await page.getByText('复盘引导与节奏设置',{exact:true}).click();
 await expect(page.getByRole('link',{name:'设置日周复盘提醒'})).toHaveAttribute('href','#/reminders#reflection-reminders');
 await item.focus();await page.keyboard.press('Enter');
 await expect(page).toHaveURL(/#\/todos\?date=2026-10-20&focus=/);
});

test('PC weekly legacy URL, month boundaries and two private drafts share a single cloud record',async({page},info)=>{
 const f=await setup(page,true);await setupDesktop(page,'stars');
 f.weeklyDates=['2026-10-26','2026-10-19','2026-10-05','2026-09-28','2026-09-21','2026-09-14','2026-09-07','2026-08-31','2026-08-17','2026-01-26','2026-01-19','2025-12-29'];
 f.notes={...f.notes,energy:'HIGH',burden:'HEAVY',reviewed:true,openToIncrease:true,version:2};
 await page.goto('/#/weekly-review?date=2026-10-21');
 await expect(page).toHaveURL(/#\/reflection\?kind=WEEK&date=2026-10-19$/);
 const history=page.getByRole('region',{name:'周复盘历史'});
 await expect(history.getByRole('heading',{name:'2026 年 10 月'})).toBeVisible();
 const previous=history.getByRole('button',{name:'上一月'});
 for(const month of [9,8]){await previous.click();await expect(history.getByRole('heading',{name:`2026 年 ${month} 月`})).toBeVisible();}
 f.failWeekBatch=true;await previous.click();await expect(history.getByRole('alert')).toHaveText('合成历史暂不可读');
 await expect(history.getByRole('heading',{name:'2026 年 8 月'})).toBeVisible();
 f.failWeekBatch=false;await history.getByRole('button',{name:'重新读取历史'}).click();
 await expect(history.getByRole('heading',{name:'2026 年 1 月'})).toBeVisible();
 await expect(history.locator('[aria-current=true]')).toHaveCount(0);
 await expect(history.getByRole('button',{name:/这一周/})).toHaveCount(2);
 await previous.click();await expect(history.getByRole('heading',{name:'2025 年 12 月'})).toBeVisible();
 await history.getByRole('button',{name:'下一月'}).click();await expect(history.getByRole('heading',{name:'2026 年 1 月'})).toBeVisible();
 await history.getByRole('button',{name:/2026-01-19 这一周/}).click();
 const edit=page.getByRole('textbox',{name:'收获',exact:true});
 await expect(edit).toBeEnabled();await expect(page).toHaveURL(/date=2026-01-19$/);
 await edit.fill('统一页草稿');await page.getByRole('button',{name:'保存本机草稿'}).click();
 await expect(page.getByText(/已存本机，关闭重开可恢复/)).toBeVisible();
 await page.evaluate(async id=>{
   const db=await new Promise<IDBDatabase>((resolve,reject)=>{const open=indexedDB.open('plan-platform-private-drafts',1);open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error);});
   await new Promise<void>((resolve,reject)=>{const tx=db.transaction('drafts','readwrite');
   const scope='http://127.0.0.1:43276';
   tx.objectStore('drafts').put({schemaVersion:1,weekStart:'2026-01-19',baseVersion:1,savedAt:'2026-01-19T00:00:00Z',content:{wins:'旧页草稿',blockers:'',nextFocus:''}},JSON.stringify([scope,scope+'|'+id,'weekly:2026-01-19']));
   tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);});
 },id);
 await page.reload();await expect(edit).toHaveValue('统一页草稿');
 const drafts=page.getByRole('group',{name:'周复盘本机草稿'});
 const olderDraft=drafts.getByRole('button',{name:'旧周复盘草稿'});
 await olderDraft.click();await expect(edit).toHaveValue('旧页草稿');
 await page.mouse.move(0,0);await expectPressedContrast(olderDraft);await olderDraft.hover();await expectPressedContrast(olderDraft,true);
 await expect(page.getByRole('radio',{name:'精力较充足'})).toBeChecked();await expect(page.getByRole('radio',{name:'负担偏重'})).toBeChecked();
 const save=page.getByRole('button',{name:'保存云端复盘'});await expect(save).toBeDisabled();expect(f.puts).toBe(0);
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'已比较，采用最新版本号'}).click();
 f.conflict=true;await save.click();await expect(page.getByRole('alert')).toContainText('当前输入已保留');await expect(edit).toHaveValue('旧页草稿');
 f.conflict=false;await save.click();await expect.poll(()=>f.puts).toBe(1);
 expect(f.notes).toMatchObject({wins:'旧页草稿',energy:'HIGH',burden:'HEAVY',reviewed:true,openToIncrease:true});
 await drafts.getByRole('button',{name:'跨工作区复盘草稿'}).click();await expect(edit).toHaveValue('统一页草稿');
 await expect(page.locator('.pc-reflection-ai').getByRole('heading',{name:'从建议到调整'})).toBeVisible();expect(f.jobs).toBe(0);
 await page.screenshot({path:info.outputPath('unified-history.png')});
});

test('PC separate reflection and reminder forms preserve newer fields and fail without pretending to save',async({page},info)=>{
 const f=await setup(page);await setupDesktop(page);
 f.prefs={...f.prefs,dailyEnabled:true,dailyTime:'21:45',weeklyEnabled:true,weekDay:4,weeklyTime:'20:00',version:3};
 await page.goto('/#/reflection');await page.getByText('复盘引导与节奏设置',{exact:true}).click();
 const trend=page.getByRole('checkbox',{name:/符合两周记录/});await expect(trend).toBeChecked();await trend.uncheck();
 f.prefs={...f.prefs,dailyTime:'21:30',version:4};
 await page.getByRole('button',{name:'保存复盘引导设置'}).click();await expect.poll(()=>f.prefs).toMatchObject({dailyTime:'21:30',trendEnabled:false,version:5});
 f.failPreferencesRead=true;await page.getByRole('link',{name:'设置日周复盘提醒'}).click();
 const reminders=page.getByRole('region',{name:'复盘提醒',exact:true});
 await expect(reminders.getByRole('alert')).toHaveText('合成复盘提醒读取失败');
 await expect(reminders.getByRole('button',{name:'保存复盘提醒'})).toHaveCount(0);
 f.failPreferencesRead=false;await reminders.getByRole('button',{name:'重试读取复盘提醒'}).click();
 await expect(reminders.getByRole('checkbox',{name:'日复盘定时提醒'})).toBeChecked();
 const time=reminders.getByRole('textbox',{name:'日复盘时间（北京时间）'});await expect(time).toHaveValue('21:30');await time.fill('19:15');
 await reminders.getByRole('combobox',{name:'周复盘提醒日'}).click();await page.getByRole('option',{name:'星期一',exact:true}).click();
 f.prefs={...f.prefs,completionGuide:false,version:6};f.failPreferencesWrite=true;
 const save=reminders.getByRole('button',{name:'保存复盘提醒'});await save.click();await expect(reminders.getByRole('alert')).toContainText('复盘偏好已变化');await expect(time).toHaveValue('19:15');expect(f.preferencesWrites).toBe(1);
 f.failPreferencesWrite=false;await save.click();await expect(reminders.getByRole('status')).toHaveText(/复盘提醒已保存/);
 expect(f.prefs).toMatchObject({completionGuide:false,trendEnabled:false,weeklyTime:'20:00',dailyEnabled:true,dailyTime:'19:15',weekDay:1});
 await page.setViewportSize({width:385,height:680});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await reminders.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('reflection-reminders-narrow.png')});
});

test('PC star theme retains old weekly entry and old reflection settings',async({page})=>{
 await setup(page,true);await setupDesktop(page,'stars');await page.goto('/#/weekly-review?date=2026-10-12');
 await expect(page).toHaveURL(/#\/weekly-review\?date=2026-10-12$/);
 await expect(page.locator('.weekly-review')).toBeVisible();
 await page.goto('/#/reflection?kind=WEEK&date=2026-10-12');
 await expect(page.getByRole('heading',{name:'日周复盘',exact:true})).toBeVisible();
 await page.getByText('复盘引导与时间设置',{exact:true}).click();
 await expect(page.getByLabel('日复盘定时提醒')).toBeVisible();
});
