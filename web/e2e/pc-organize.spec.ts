import { test, expect, type Page } from '@playwright/test';

const userId='01000000-0000-4000-8000-000000000001';
const planId='02000000-0000-4000-8000-000000000001';
const emptyPlan='02000000-0000-4000-8000-000000000002';
const routeA='03000000-0000-4000-8000-000000000001',routeB='03000000-0000-4000-8000-000000000002';
const recurrence='04000000-0000-4000-8000-000000000001';
const consent='我已核对预览，确认应用以上变更。';
const list=<T>(all:T[],page:number)=>({content:all.slice(page*10,(page+1)*10),page,size:10,totalPages:Math.ceil(all.length/10),totalElements:all.length});
const line=(id:string,name:string)=>({id,name,version:1,paused:false,archived:false,deletedAt:null,total:12,completed:1});
const changes={checksum:'synthetic-preview',tasks:1,stages:0,tags:0,milestones:0,changes:[{id:'a',title:'合成未来任务',beforeDate:'2026-12-02',afterDate:'2026-12-04',beforeMinutes:25,afterMinutes:30,beforeTag:null,afterTag:null}],protectedItems:[{id:'b',title:'合成已开始任务',reason:'已有计时'}],warnings:[]};

async function setup(page:Page,theme:'simple'|'stars'|'web'='simple',failRoutes=false){
 const state={failRoutes,failPlans:false,failBatch:false,failSteps:false,failTodoPage:false,failApply:false,longTodoNotes:false,
   preview:[] as Record<string,unknown>[],apply:[] as {operationKey:string;request:Record<string,unknown>}[],todos:[] as {page:number;size:number;q:string}[]};
 await page.clock.setFixedTime(new Date('2026-11-30T12:00:00+08:00'));
 if(theme!=='web')await page.addInitScript(({id,theme})=>{
   const origin='http://127.0.0.1:43285';
   localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(origin)}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
   Object.assign(window,{isTauri:true,__TAURI_INTERNALS__:{async invoke(command:string,args:{request:{path:string;query:string|null;method:string;body:string|null;headers:Record<string,string>}}){
     if(command==='desktop_info')return {serverUrl:origin,version:'0.1.30',updatesEnabled:false};
     if(command==='reminder_status')return {enabled:false};
     if(command!=='desktop_request')return null;
     const {path,query,method,body,headers}=args.request;
     const result=await fetch(query?`${path}?${query}`:path,{method,body,headers});
     return {status:result.status,body:await result.text(),headers:Object.fromEntries(result.headers)};
   }}});
 },{id:userId,theme});
 await page.route('**/api/**',async route=>{
   const request=route.request(),url=new URL(request.url()),p=url.pathname,search=url.searchParams,n=Number(search.get('page')??0);
   const ok=(json:unknown)=>route.fulfill({json}),fail=(message:string)=>route.fulfill({status:503,json:{message}});
   if(p==='/api/auth/config')return ok({apiVersion:1,serverVersion:'0.1.30',registrationEnabled:false,invitationEnabled:true});
   if(p==='/api/auth/refresh')return ok({accessToken:'synthetic-test',user:{id:userId,role:'USER',email:'organize@example.test',displayName:'编排合成用户'}});
   if(p==='/api/plans')return state.failPlans?fail('合成计划读取失败'):ok([
     {id:planId,name:'合成周期计划',startDate:'2026-12-01',endDate:'2026-12-31',restDays:[7]},
     {id:emptyPlan,name:'无批次计划',startDate:'2026-12-01',endDate:'2026-12-31',restDays:[]},
   ]);
   if(p==='/api/organize/routes')return state.failRoutes?fail('合成路线查询失败'):ok(list([line(routeA,'合成路线甲'),line(routeB,'合成路线乙')],n));
   if(p.endsWith('/steps/page')){
     if(p.includes(routeB)&&state.failSteps)return fail('合成步骤查询失败');
     const part=p.includes(routeA)?'甲':'乙';
     return ok(list(Array.from({length:12},(_,index)=>({id:part+index,title:`${part}步骤 ${index+1}`,status:'PENDING',accumulatedSeconds:0,unlocked:index===0,description:'合成步骤说明'})),n));
   }
   if(p.endsWith('/recurrences'))return state.failBatch?fail('合成批次读取失败'):ok(p.includes(emptyPlan)?[]:[{recurrenceId:recurrence,title:'合成重复练习',taskCount:4}]);
   if(p.endsWith('/tags'))return ok([{id:'tag-test',name:'合成标签'}]);
   if(p.endsWith('/preview')){state.preview.push(request.postDataJSON());return ok(changes);}
   if(p.endsWith('/apply')){state.apply.push(request.postDataJSON());return state.failApply?fail('合成提交结果待核对'):ok({id:planId,kind:'PLAN',changed:1});}
   if(p==='/api/todos/page'){
     const q=search.get('search')??'',size=Number(search.get('size'));
     state.todos.push({page:n,size,q});
     if(n===1&&state.failTodoPage)return fail('合成待办第二页读取失败');
     return ok(list(Array.from({length:12},(_,index)=>({id:'todo-'+index,title:`合成待办 ${index+1}`,done:search.get('status')==='DONE',note:state.longTodoNotes?(['这是一条用于检验多行换行和操作入口的合成长备注。'.repeat(14)+'\n第二段原文。','LONG_UNBROKEN_NOTE_'.repeat(22),'  \n  '][index]??'合成待办说明'):'合成待办说明',dueDate:'2026-10-10'})).filter(row=>row.title.includes(q)),n));
   }
   return ok([]);
 });
 await page.goto(theme==='web'?'/organize':'/#/');
 if(theme!=='web')await openFromDesktop(page);
 await expect(page.getByRole('heading',{name:'编排与历史',exact:true})).toBeVisible();
 return state;
}
async function openFromDesktop(page:Page){
 await expect(page.getByRole('button',{name:/编排合成用户.*退出/})).toBeVisible();
 await page.locator('.desktop-navigation').getByRole('button',{name:'更多',exact:true}).click();
 await page.getByRole('dialog',{name:'更多功能'}).getByRole('link',{name:'编排与历史',exact:true}).click();
}
async function choose(page:Page,label:string,value:string){
 await page.getByRole('combobox',{name:label,exact:true}).click();
 await page.getByRole('listbox',{name:label,exact:true}).getByRole('option',{name:value,exact:true}).click();
}
const btn=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});

test('Windows star organize keeps previews guarded and selection legible at both widths',async({page},info)=>{
 const state=await setup(page,'stars'),root=page.locator('.organize-page--star');
 const copy=btn(page,'计划复制'),batch=btn(page,'批量调整');
 await expect(root).toBeVisible();
 await expect(copy).toHaveCSS('background-color','rgb(83, 52, 135)');
 await expect(copy).toHaveCSS('color','rgb(255, 255, 255)');
 await copy.hover();await expect(copy).toHaveCSS('color','rgb(255, 255, 255)');
 await choose(page,'来源','合成周期计划');await expect(btn(page,'预览结构复制')).toBeEnabled();
 await page.screenshot({path:info.outputPath('star-copy-wide.png')});
 await page.keyboard.press('Tab');await batch.focus();
 await expect(batch).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await page.keyboard.press('Enter');
 await choose(page,'选择计划','合成周期计划');await choose(page,'重复批次','合成重复练习 · 4 项');
 await page.setViewportSize({width:410,height:720});
 await page.getByLabel('统一平移天数').fill('2');await btn(page,'预览批量差异').click();
 await expect(page.getByText('合成已开始任务：已有计时')).toBeVisible();
 await expect(btn(page,'确认应用批量调整')).toBeDisabled();
 await page.getByLabel(consent,{exact:true}).check();await btn(page,'返回修改').click();
 await btn(page,'预览批量差异').click();await expect(btn(page,'确认应用批量调整')).toBeDisabled();
 expect(state.apply).toHaveLength(0);
 await page.screenshot({path:info.outputPath('star-batch-narrow.png')});
 await page.getByLabel(consent,{exact:true}).check();await btn(page,'确认应用批量调整').click();
 await expect(root.getByRole('status').filter({hasText:'已调整 1 项未来实例'})).toBeVisible();
 expect(state.apply).toHaveLength(1);
 await btn(page,'历史查询').click();
 await expect(root.locator('.organize-route-filters')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await btn(page,'查看步骤').first().click();
 await expect(btn(page,'查看步骤').first()).toHaveCSS('color','rgb(255, 255, 255)');
 await btn(page,'下一页步骤').click();await expect(page.getByText('甲步骤 11')).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('ordinary star Web organize does not acquire Windows surfaces',async({page})=>{
 await page.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),userId);
 await setup(page,'web');
 await expect(page.locator('html')).toHaveAttribute('data-ui-theme','stars');
 await expect(page.locator('.organize-page--simple')).toBeVisible();
 await expect(page.locator('.organize-page--star')).toHaveCount(0);
});

test('PC plan and route copy source, date details and explicit confirmation',async({page},info)=>{
 const state=await setup(page);
 const tabs=page.getByRole('navigation',{name:'编排功能'});
 await expect(tabs.getByRole('button')).toHaveText(['计划复制','批量调整','历史查询']);
 await choose(page,'来源','合成周期计划');
 await expect(page.getByLabel('副本名称',{exact:true})).toHaveValue('合成周期计划（副本）');
 await expect(page.getByRole('heading',{name:'日期与休息日'})).toBeVisible();
 await page.screenshot({path:info.outputPath('copy-wide.png')});
 await choose(page,'复制模式','目标路线');await expect(page.getByRole('heading',{name:'日期与休息日'})).toHaveCount(0);
 await choose(page,'来源','合成路线乙');await btn(page,'预览结构复制').click();
 await expect(page.getByRole('heading',{name:'确认前预览'})).toBeFocused();
 await expect(btn(page,'预览结构复制')).not.toHaveClass(/\bprimary\b/);
 await expect(btn(page,'确认创建副本')).toBeDisabled();expect(state.apply).toHaveLength(0);
 expect(state.preview[0]).toMatchObject({kind:'ROUTE',sourceId:routeB,name:'合成路线乙（副本）',startDate:null,endDate:null});
 await page.getByLabel(consent,{exact:true}).check();await btn(page,'返回修改').click();
 await expect(btn(page,'预览结构复制')).toBeFocused();
 await expect(btn(page,'确认创建副本')).toHaveCount(0);
 await btn(page,'预览结构复制').click();await expect(btn(page,'确认创建副本')).toBeDisabled();
 await page.getByLabel('副本名称',{exact:true}).fill('修改后的副本');
 await expect(btn(page,'确认创建副本')).toHaveCount(0);
 await btn(page,'预览结构复制').click();await expect(btn(page,'确认创建副本')).toBeDisabled();
 await page.getByLabel(consent,{exact:true}).check();await btn(page,'确认创建副本').click();
 await expect(page.locator('.organize-page').getByRole('status').filter({hasText:'结构副本已创建'})).toBeVisible();
 expect(state.apply[0].operationKey).toMatch(/^[0-9a-f-]{36}$/);
});

test('PC batch read failure, empty selection, protection and unknown result reuse',async({page})=>{
 const state=await setup(page);await btn(page,'批量调整').click();
 await expect(page.getByText('先选一个计划，再选重复批次。')).toBeVisible();
 state.failBatch=true;await choose(page,'选择计划','合成周期计划');
 await expect(page.getByRole('alert')).toHaveText('合成批次读取失败');
 await expect(btn(page,'预览批量差异')).toBeDisabled();
 state.failBatch=false;await btn(page,'重新读取重复批次').click();
 await choose(page,'选择计划','无批次计划');await expect(page.getByText('这个计划没有重复批次。')).toBeVisible();
 await choose(page,'选择计划','合成周期计划');await choose(page,'重复批次','合成重复练习 · 4 项');
 await page.setViewportSize({width:420,height:720});
 await page.getByLabel('统一平移天数').fill('2');await btn(page,'预览批量差异').click();
 await expect(page.getByText('合成已开始任务：已有计时')).toBeVisible();
 await expect(page.getByRole('heading',{name:'确认前预览'})).toBeFocused();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await expect(btn(page,'确认应用批量调整')).toBeDisabled();await page.getByLabel(consent,{exact:true}).check();
 state.failApply=true;await btn(page,'确认应用批量调整').click();await expect(page.getByRole('alert')).toHaveText('合成提交结果待核对');
 const key=state.apply[0].operationKey;await expect(page.getByRole('region',{name:'待确认的编排结果'})).toBeVisible();
 await page.setViewportSize({width:1280,height:840});
 await page.reload();await openFromDesktop(page);await expect(page.getByRole('region',{name:'待确认的编排结果'})).toBeVisible();
 state.failApply=false;await btn(page,'原样重试确认结果').click();await expect(page.getByRole('status')).toContainText('已调整 1 项未来实例');
 expect(state.apply[1]).toEqual(state.apply[0]);expect(state.apply[1].operationKey).toBe(key);
});

test('PC route results remain independent; failed new selection never shows previous steps',async({page},info)=>{
 const state=await setup(page);await btn(page,'历史查询').click();
 const routeRegion=page.getByRole('region',{name:'查询路线',exact:true});
 await routeRegion.locator('article').filter({hasText:'合成路线甲'}).getByRole('button',{name:'查看步骤'}).click();
 const steps=page.getByRole('region',{name:'分页步骤'});
 await expect(steps.locator('article')).toHaveCount(10);
 await expect(steps.locator('article').first()).toContainText('未开始 · 0 秒');
 await btn(page,'下一页步骤').click();await expect(steps.locator('article')).toHaveCount(2);
 await expect(steps.locator('.organize-result-head')).toContainText('第 2 页');
 state.failSteps=true;
 await routeRegion.locator('article').filter({hasText:'合成路线乙'}).getByRole('button',{name:'查看步骤'}).click();
 await expect(steps.getByRole('alert')).toHaveText('合成步骤查询失败');
 await expect(steps.locator('article')).toHaveCount(0);
 state.failSteps=false;await btn(page,'重试步骤查询').click();
 await expect(steps.getByRole('heading',{name:'乙步骤 1',exact:true})).toBeVisible();
 await expect(steps.locator('article')).toHaveCount(10);
 await page.evaluate(()=>document.activeElement instanceof HTMLElement&&document.activeElement.blur());await page.evaluate(()=>scrollTo(0,0));
 await page.screenshot({path:info.outputPath('routes-wide.png')});
});

test('PC todo pager only advances on success and keeps applied filters; narrow keyboard use',async({page},info)=>{
 const state=await setup(page);await page.setViewportSize({width:420,height:660});
 await btn(page,'历史查询').focus();await page.keyboard.press('Enter');
 await btn(page,'待办').focus();await page.keyboard.press('Enter');
 await expect(page.getByText('选择日期范围后查询待办。')).toBeVisible();
 await page.getByRole('combobox',{name:'历史状态'}).focus();await page.keyboard.press('End');await page.keyboard.press('Enter');
 await expect(page.getByRole('combobox',{name:'历史状态'})).toHaveText('已完成');
 await btn(page,'查询待办历史').click();await expect(page.locator('.record-row')).toHaveCount(10);
 state.failTodoPage=true;
 await page.getByLabel('历史关键词').fill('未应用的筛选');
 await btn(page,'下一页待办').click();await expect(page.getByRole('alert')).toHaveText('合成待办第二页读取失败');
 await expect(page.locator('.organize-result-head')).toContainText('第 1 页');await expect(page.locator('.record-row')).toHaveCount(10);
 state.failTodoPage=false;await btn(page,'重试待办查询').click();await expect(page.locator('.organize-result-head')).toContainText('第 2 页');
 expect(state.todos).toEqual([{page:0,size:10,q:''},{page:1,size:10,q:''},{page:1,size:10,q:''}]);
 await expect(page.getByRole('link',{name:'返回当天待办'}).first()).toHaveAttribute('href',/#\/todos\?date=2026-10-10&focus=/);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.evaluate(()=>document.activeElement instanceof HTMLElement&&document.activeElement.blur());await page.evaluate(()=>scrollTo(0,0));
 await page.screenshot({path:info.outputPath('todos-narrow.png')});
});

test('PC route preload failure leaves plan copy available; route source can retry',async({page})=>{
 const state=await setup(page,'simple',true);await btn(page,'历史查询').click();
 await expect(page.getByRole('alert')).toHaveText('合成路线查询失败');
 await btn(page,'计划复制').click();await choose(page,'来源','合成周期计划');await expect(btn(page,'预览结构复制')).toBeEnabled();
 await choose(page,'复制模式','目标路线');await expect(btn(page,'预览结构复制')).toBeDisabled();
 state.failRoutes=false;await btn(page,'重新读取来源').click();await choose(page,'来源','合成路线甲');
 await expect(btn(page,'预览结构复制')).toBeEnabled();
});

for(const theme of ['web','stars'] as const)test(`${theme} retains the original four controls and native inputs`,async({page})=>{
 await setup(page,theme);
 await expect(page.getByRole('navigation',{name:'编排功能'}).getByRole('button')).toHaveText(['结构复制','未来批量调整','长路线查询','待办历史']);
 await expect(page.getByLabel('来源',{exact:true}).locator('option')).toHaveCount(3);
 await btn(page,'待办历史').click();await expect(page.getByLabel('历史开始日期')).toHaveAttribute('type','date');
});

test('PC todo history long notes leave the entire link readable at desktop and narrow widths',async({page},info)=>{
 const state=await setup(page);state.longTodoNotes=true;
 await page.setViewportSize({width:1282,height:900});
 await btn(page,'历史查询').click();await btn(page,'待办').click();await btn(page,'查询待办历史').click();
 const rows=page.locator('.organize-todo-row');await expect(rows).toHaveCount(10);
 const first=rows.nth(0),second=rows.nth(1),initial=first.getByRole('button',{name:'展开备注'});
 await expect(first.locator('p')).toHaveText(/…$/);
 await expect(initial).toHaveAttribute('aria-expanded','false');
 expect(Array.from((await first.locator('p').textContent())??'').length).toBeLessThanOrEqual(91);
 await expect(rows.nth(2).locator('p')).toHaveCount(0);
 await expect(rows.nth(3).locator('p')).toHaveText('合成待办说明');
 await expect(rows.nth(3).getByRole('button')).toHaveCount(0);
 await first.scrollIntoViewIfNeeded();
 await first.screenshot({path:info.outputPath('long-note-summary.png')});
 await initial.focus();await page.keyboard.press('Enter');
 const collapse=first.getByRole('button',{name:'收起备注'});await expect(collapse).toBeFocused();
 await expect(collapse).toHaveAttribute('aria-expanded','true');
 expect(await first.locator('p').textContent()).toContain('\n第二段原文。');
 await expect(second.getByRole('button',{name:'展开备注'})).toHaveAttribute('aria-expanded','false');
 await second.getByRole('button',{name:'展开备注'}).click();
 const geometry=async(narrow:boolean)=>{
   const rows=page.locator('.organize-todo-row');await expect(rows).toHaveCount(10);
   const data=await rows.evaluateAll(nodes=>nodes.slice(0,2).map(row=>{
     const description=row.querySelector('p')!,body=row.firstElementChild!,link=row.querySelector('a')!;
     const range=document.createRange();range.selectNodeContents(link);
     const button=link.getBoundingClientRect(),bounds=body.getBoundingClientRect();
     return {lines:range.getClientRects().length,wrapped:description.scrollHeight>Number.parseFloat(getComputedStyle(description).lineHeight)*1.8,
       buttonLeft:button.left,buttonTop:button.top,bodyRight:bounds.right,bodyBottom:bounds.bottom,overflow:description.scrollWidth>description.clientWidth+1};
   }));
   for(const row of data){
     expect(row.lines).toBe(1);expect(row.wrapped).toBe(true);expect(row.overflow).toBe(false);
     if(narrow)expect(row.buttonTop).toBeGreaterThanOrEqual(row.bodyBottom);
     else expect(row.buttonLeft).toBeGreaterThanOrEqual(row.bodyRight);
   }
   const link=rows.first().getByRole('link',{name:'返回当天待办'});
   await expect(link).toHaveAttribute('href',/#\/todos\?date=2026-10-10&focus=todo-0$/);
   await link.focus();await expect(link).toBeFocused();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await rows.first().screenshot({path:info.outputPath(narrow?'long-note-narrow.png':'long-note-wide.png')});
 };
 await geometry(false);
 await page.setViewportSize({width:420,height:700});
 await geometry(true);
 await collapse.focus();await page.keyboard.press('Space');
 await expect(first.getByRole('button',{name:'展开备注'})).toBeFocused();
 await expect(first.locator('p')).toHaveText(/…$/);
 await expect(second.getByRole('button',{name:'收起备注'})).toHaveAttribute('aria-expanded','true');
 await btn(page,'下一页待办').click();await btn(page,'上一页待办').click();
 await expect(first.getByRole('button',{name:'展开备注'})).toHaveAttribute('aria-expanded','false');
 await expect(second.getByRole('button',{name:'展开备注'})).toHaveAttribute('aria-expanded','false');
});
