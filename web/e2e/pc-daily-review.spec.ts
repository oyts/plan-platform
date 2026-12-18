import {expect,test,type Page} from '@playwright/test';
import type {Reflection} from '../src/types';

const server='http://127.0.0.1:43259',start='2026-11-01',end='2026-11-30';
const user={id:'daily-review-synthetic',email:'review@example.test',displayName:'每日复盘验收',role:'USER'};
const plans=[{id:'plan-a',name:'合成阅读',startDate:start,endDate:end},{id:'plan-b',name:'合成写作',startDate:start,endDate:end}];
const day=(n:number)=>`2026-11-${String(n).padStart(2,'0')}`;
type Req={path:string;query:string|null;method:string;body:string|null};
function row(plan:string,n:number):Reflection {
 return {id:`${plan}-${n}`,date:day(n),completedSummary:`${plan==='plan-a'?'阅读':'写作'}记录 ${n}`,unfinishedSummary:'原未完成',blockers:'原阻塞',firstTaskTomorrow:'原下一步',energy:3,note:'原备注',version:4};
}
async function fixture(page:Page,{theme='simple',failPlans=false,emptyPlans=false}={}){
 const data:Record<string,Reflection[]>={'plan-a':[14,13,12,11,10,9,8,7,6,5,4,3,1].map(n=>row('plan-a',n)),'plan-b':[row('plan-b',1)]};
 const reads:{id:string;from:string;to:string;page:number;size:number}[]=[],writes:Req[]=[],exports:Req[]=[],files:{fileName:string;body:string}[]=[];
 let dayError=false,historyError=false,saveError=false,exportError=false,replies=0,saveFile=true;
 const holds=new Map<string,Promise<void>>();
 const reply=(value:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(value)});
 await page.exposeBinding('pcReviewSaveFile',async(_,file:{fileName:string;body:string})=>{files.push(file);return saveFile;});
 await page.exposeBinding('pcReviewApi',async(_,request:Req)=>{
   const path=request.path,q=new URLSearchParams(request.query??'');
   if(path==='/api/auth/config')return reply({registrationEnabled:false});
   if(path==='/api/auth/refresh')return reply({accessToken:'synthetic-review-session',expiresInSeconds:3600,user});
   if(path==='/api/dashboard/today')return reply({date:start,tasks:[],total:0,completed:0,actualSeconds:0,plannedMinutes:0});
   if(path==='/api/plans')return failPlans?reply({message:'计划暂不可读'},503):reply(emptyPlans?[]:plans);
   const [,id,action]=path.match(/^\/api\/plans\/([^/]+)\/reflections\/([^/]+)$/)??[];
   if(!id)return reply([]);
   if(request.method.toUpperCase()==='PUT'){
     writes.push(request); const hold=holds.get(`${id}:save`);
     if(hold){await hold;replies++;}
     if(saveError)return reply({message:'记录已在其他设备更新'},409);
     const values=JSON.parse(request.body??'{}'),current=data[id].find(r=>r.date===action);
     const saved={id:current?.id??`${id}-new`,date:action,...values,version:(current?.version??0)+1};
     data[id]=[saved,...data[id].filter(r=>r.date!==action)].sort((a,b)=>b.date.localeCompare(a.date));return reply(saved);
   }
   if(action==='export'){
     exports.push(request);
     if(exportError)return reply({message:'导出暂不可用'},503);
     const markdown=q.get('format')==='MARKDOWN';
     return {status:200,headers:{'content-type':markdown?'text/markdown;charset=UTF-8':'text/csv;charset=UTF-8'},body:markdown?'\ufeff# 合成复盘':'\ufeff日期,完成\n2026-11-01,合成记录'};
   }
   const from=q.get('from')!,to=q.get('to')!,index=Number(q.get('page')),size=Number(q.get('size')),single=size===1;
   const filtered=data[id].filter(r=>r.date>=from&&r.date<=to);
   reads.push({id,from,to,page:index,size});
   const failing=single?dayError:historyError;
   const hold=holds.get(`${id}:${single?from:`history-${index}`}`);
   if(hold){await hold;replies++;}
   return failing?reply({message:single?'当天暂不可读':'记录暂不可读'},503):
       reply({content:filtered.slice(size*index,size*(index+1)),page:index,size,totalPages:Math.ceil(filtered.length/size),totalElements:filtered.length});
 });
 await page.route('**/api/**',route=>route.abort());
 await page.addInitScript(({server,user,theme})=>{
   localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(server)}:${user.id}`,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
   const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;pcReviewApi:(r:Req)=>Promise<unknown>;pcReviewSaveFile:(r:unknown)=>Promise<unknown>};
   w.isTauri=true;w.__TAURI_INTERNALS__={invoke:async(cmd:string,args:{request:Req})=>cmd==='desktop_info'?{version:'0.1.30',serverUrl:server,updatesEnabled:false}:cmd==='desktop_request'?w.pcReviewApi(args.request):cmd==='desktop_save_file'?w.pcReviewSaveFile(args):cmd==='reminder_status'?{enabled:false}:null};
 },{server,user,theme});
 async function open(){
   await page.goto('/#/');
   await expect(page.getByRole('button',{name:/每日复盘验收.*退出/})).toBeVisible();
   await page.locator('.desktop-navigation').getByRole('button',{name:'更多',exact:true}).click();
   await page.getByRole('dialog',{name:'更多功能'}).getByRole('link',{name:'复盘',exact:true}).click();
   await expect(page.getByRole('heading',{name:'每日复盘'})).toBeVisible();
 }
 return {open,reads,writes,exports,files,replies:()=>replies,hold:(key:string)=>{let release=()=>{};holds.set(key,new Promise<void>(r=>{release=r;}));return ()=>{holds.delete(key);release();};},errors:(all:Partial<Record<'day'|'history'|'save'|'export',boolean>>)=>{
    if(all.day!==undefined)dayError=all.day;if(all.history!==undefined)historyError=all.history;if(all.save!==undefined)saveError=all.save;if(all.export!==undefined)exportError=all.export;
 },plansFail:(v:boolean)=>{failPlans=v;},fileSaves:(v:boolean)=>{saveFile=v;}};
}
async function pick(page:Page,label:string,value:string){
 await page.getByRole('combobox',{name:label,exact:true}).click();
 await page.getByRole('listbox',{name:label,exact:true}).getByRole('option',{name:value,exact:true}).click();
}
async function chooseDate(page:Page,label:string,n:number){
 await page.getByRole('button',{name:new RegExp('^'+label+' ')}).click();
 await page.locator(`dialog[open] [data-day="${day(n)}"]`).click();
}
const finished=(page:Page)=>page.getByRole('textbox',{name:'完成了什么'});
const history=(page:Page)=>page.getByRole('region',{name:'复盘记录'});
const editor=(page:Page)=>page.getByRole('region',{name:'记录当天'});

test('daily review opens from More, aligns the editor and history, and isolates history paging and filters',async({page},info)=>{
 const f=await fixture(page);await f.open();
 await expect(finished(page)).toHaveValue('阅读记录 1');
 const ledger=history(page);
 await expect(ledger.getByRole('listitem')).toHaveCount(5);
 await expect(ledger.locator('header').getByRole('group',{name:'复盘记录分页'}).getByText('第 1 / 3 页')).toBeVisible();
 expect((await ledger.boundingBox())!.x).toBeGreaterThan((await editor(page).boundingBox())!.x);
 expect((await ledger.boundingBox())!.y).toBe((await editor(page).boundingBox())!.y);
 const bottom=await editor(page).getByRole('button',{name:'保存复盘'}).boundingBox();
 const exportBox=await ledger.getByText('导出',{exact:true}).boundingBox();
 expect(Math.abs((bottom!.y+bottom!.height)-(exportBox!.y+exportBox!.height))).toBeLessThanOrEqual(2);
 await ledger.getByRole('button',{name:/2026-11-14/}).click();
 await expect(finished(page)).toHaveValue('阅读记录 14');
 await expect(ledger.locator('.pc-review-row[aria-current=date]')).toContainText('2026-11-14');
 await page.screenshot({path:info.outputPath('daily-review-wide.png')});
 await ledger.getByRole('button',{name:'下一页'}).click();
 await expect(ledger.getByText('第 2 / 3 页')).toBeVisible();
 await chooseDate(page,'历史开始日期',10);
 await expect(ledger.locator('.pc-review-history-head > div:first-child')).toContainText('5 条');
 await expect(ledger.getByRole('button',{name:'下一页'})).toHaveCount(0);
 expect(f.reads.filter(r=>r.size!==1).at(-1)).toMatchObject({from:day(10),page:0,size:5});
 await expect(finished(page)).toHaveValue('阅读记录 14');
 await pick(page,'每页','10 条');
 await expect.poll(()=>f.reads.filter(r=>r.size!==1).at(-1)?.size).toBe(10);
 await chooseDate(page,'历史开始日期',28);
 await expect(ledger.getByText('所选范围没有已保存的复盘。')).toBeVisible();
 await expect(ledger.getByText(/第 .* 页/)).toHaveCount(0);
 await expect(ledger.getByRole('button',{name:'下一页'})).toHaveCount(0);
 await expect(ledger.getByRole('combobox',{name:'每页'})).toBeVisible();
 await page.setViewportSize({width:830,height:495});
 await expect.poll(async()=>Math.round((await ledger.boundingBox())!.x)).toBe(Math.round((await editor(page).boundingBox())!.x));
 await expect(ledger.getByText('导出',{exact:true})).toHaveAttribute('aria-disabled','false');
 await page.setViewportSize({width:390,height:680});await page.evaluate(()=>scrollTo(0,0));
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('daily-review-narrow.png')});
});

test('daily review protects unsaved input and versions during racing reads and saves',async({page})=>{
 const f=await fixture(page);await f.open();
 await expect(finished(page)).toHaveValue('阅读记录 1');
 const releaseOld=f.hold('plan-a:2026-11-03'),releaseHistory=f.hold('plan-a:history-1');
 await chooseDate(page,'复盘日期',3);
 await expect(editor(page).getByRole('status')).toContainText('正在读取当天复盘');
 await history(page).getByRole('button',{name:'下一页'}).click();
 await expect(history(page).getByRole('status')).toContainText('正在读取复盘记录');
 await pick(page,'计划','合成写作');
 await expect(finished(page)).toHaveValue('写作记录 1');
 releaseOld();releaseHistory();await expect.poll(f.replies).toBe(2);
 await expect(finished(page)).toHaveValue('写作记录 1');
 await expect(history(page).getByRole('listitem')).toHaveCount(1);
 await pick(page,'计划','合成阅读'); // Both plans use the same first date.
 await expect(finished(page)).toHaveValue('阅读记录 1');
 const height=(await finished(page).boundingBox())!.height;
 const text='合成完成\n第二行\n第三行\n第四行';
 await finished(page).fill(text);
 expect((await finished(page).boundingBox())!.height).toBeGreaterThan(height);
 page.once('dialog',async d=>{expect(d.message()).toContain('未保存');await d.dismiss();});
 await chooseDate(page,'复盘日期',3);
 await expect(finished(page)).toHaveValue(text);
 page.once('dialog',d=>d.dismiss());
 await pick(page,'计划','合成写作');
 await expect(page.getByRole('combobox',{name:'计划',exact:true})).toHaveText('合成阅读');
 await page.getByRole('textbox',{name:'哪些未完成'}).fill('待办仍在');
 await page.getByRole('textbox',{name:'阻塞因素'}).fill('合成阻塞');
 await page.getByRole('textbox',{name:'明日第一件事'}).fill('整理要点');
 const rating=editor(page).getByRole('group',{name:'精力评分'});
 const three=rating.getByRole('radio',{name:'3 星'}),five=rating.getByRole('radio',{name:'5 星'});
 await expect(three).toBeChecked();await expect(rating.locator('.lit')).toHaveCount(3);
 await three.focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');
 await expect(five).toBeChecked();await expect(rating.locator('.lit')).toHaveCount(5);
 await page.getByRole('textbox',{name:'补充备注'}).fill('合成备注');
 const request={completedSummary:text,unfinishedSummary:'待办仍在',blockers:'合成阻塞',firstTaskTomorrow:'整理要点',energy:5,note:'合成备注',version:4};
 f.errors({save:true});await page.getByRole('button',{name:'保存复盘'}).click();
 await expect(editor(page).getByRole('alert')).toContainText('记录已在其他设备更新');
 await expect(finished(page)).toHaveValue(text);
 expect(JSON.parse(f.writes[0].body!)).toEqual(request);
 f.errors({save:false});
 const save=f.hold('plan-a:save');
 await page.getByRole('button',{name:'保存复盘'}).click();
 await expect(page.getByRole('combobox',{name:'计划',exact:true})).toBeDisabled();
 await expect(finished(page)).toBeDisabled();
 const oldPage=f.hold('plan-a:history-1');
 await history(page).getByRole('button',{name:'下一页'}).click();
 await expect(history(page).getByText('正在读取复盘记录…')).toBeVisible();
 await pick(page,'每页','20 条');
 save();await expect(editor(page).getByText('当日复盘已保存。')).toBeVisible();
 oldPage();await expect.poll(f.replies).toBe(4);
 await expect(history(page).getByRole('list').getByRole('button',{name:/2026-11-01/})).toContainText('合成完成');
 await expect(history(page).getByRole('button',{name:'下一页'})).toHaveCount(0);
 expect(JSON.parse(f.writes[1].body!)).toEqual(request);
 await f.open();
 await expect(finished(page)).toHaveValue(text);
 await expect(five).toBeChecked();
 await rating.getByRole('button',{name:'清除评分'}).click();
 await expect(rating.getByText('未评分')).toBeVisible();await expect(rating.locator('.lit')).toHaveCount(0);
 await page.getByRole('button',{name:'保存复盘'}).click();
 await expect(editor(page).getByText('当日复盘已保存。')).toBeVisible();
 expect(JSON.parse(f.writes[2].body!)).toMatchObject({energy:null,version:5});
 await f.open();await expect(rating.getByRole('radio',{checked:true})).toHaveCount(0);
});

test('daily review distinguishes plans, day and history failures and exports the selected range',async({page})=>{
 const f=await fixture(page,{failPlans:true});f.errors({day:true,history:true});await f.open();
 await expect(page.getByRole('alert')).toHaveText('计划暂不可读');
 await expect(page.getByText('创建周期计划后')).toHaveCount(0);
 f.plansFail(false);await page.getByRole('button',{name:'重新读取计划'}).click();
 await expect(editor(page).getByRole('alert')).toHaveText('当天暂不可读');
 await expect(history(page).getByRole('alert')).toHaveText('记录暂不可读');
 await expect(page.getByText('所选范围没有已保存的复盘。')).toHaveCount(0);
 f.errors({day:false,history:false});await editor(page).getByRole('button',{name:'重新读取当天'}).click();
 await expect(finished(page)).toHaveValue('阅读记录 1');
 await expect(history(page).getByRole('alert')).toHaveText('记录暂不可读');
 await history(page).getByRole('button',{name:'重新读取记录'}).click();
 await expect(history(page).getByRole('listitem')).toHaveCount(5);
 await chooseDate(page,'复盘日期',2);
 await expect(editor(page).getByText('这一天还没有复盘。')).toBeVisible();
 await expect(finished(page)).toHaveValue('');
 await chooseDate(page,'历史开始日期',5);
 const trigger=history(page).getByText('导出',{exact:true}),csv=history(page).getByRole('button',{name:'导出 CSV'});
 await trigger.focus();await page.keyboard.press('Enter');await page.keyboard.press('Tab');await expect(csv).toBeFocused();
 await page.keyboard.press('Escape');await expect(csv).toBeHidden();await expect(trigger).toBeFocused();
 await page.keyboard.press('Enter');await page.keyboard.press('Tab');await page.keyboard.press('Enter');
 await expect(history(page).getByRole('status')).toHaveText('已导出复盘。');
 expect(f.files[0]).toEqual({fileName:'plan-reflections-2026-11-05-2026-11-30.csv',body:'\ufeff日期,完成\n2026-11-01,合成记录'});
 f.fileSaves(false);await trigger.click();await page.getByRole('button',{name:'导出 Markdown'}).click();
 await expect(history(page).getByRole('status')).toHaveText('已取消保存文件。');
 expect(f.files[1]).toEqual({fileName:'plan-reflections-2026-11-05-2026-11-30.md',body:'\ufeff# 合成复盘'});
 expect(f.exports.map(r=>new URLSearchParams(r.query??'').get('format'))).toEqual(['CSV','MARKDOWN']);
 f.errors({export:true});await trigger.click();await csv.click();
 await expect(history(page).getByRole('alert')).toHaveText('导出暂不可用');
});

test('daily review keeps the other theme controls and the zero-plan state',async({page,context})=>{
 const empty=await fixture(page,{emptyPlans:true});await empty.open();
 await expect(page.getByText('创建周期计划后，可以开始记录每日复盘。')).toBeVisible();
 expect(empty.reads).toHaveLength(0);
 const stars=await context.newPage();
 try{
   const f=await fixture(stars,{theme:'stars'});await f.open();
   await expect(stars.locator('.pc-review')).toHaveCount(0);
   await expect(stars.locator('input[type=date]').first()).toBeVisible();
   await expect(stars.getByRole('combobox',{name:'每页',exact:true})).toHaveValue('10');
   await expect(stars.locator('.review-history-row')).toHaveCount(10);
   await expect(finished(stars)).toHaveValue('阅读记录 1');
 }finally{await stars.close();}
});

test('daily review previews mouse stars without changing the draft, and keeps reduced motion and touch',async({page,browser},info)=>{
 const f=await fixture(page);await f.open();
 const area=editor(page),rating=area.getByRole('group',{name:'精力评分'}),three=rating.getByRole('radio',{name:'3 星'}),five=rating.getByRole('radio',{name:'5 星'}),one=rating.getByRole('radio',{name:'1 星'});
 await expect(three).toBeChecked();
 await five.hover();await expect(rating.locator('.lit')).toHaveCount(5);
 await expect(three).toBeChecked();
 await expect(area.getByText('有未保存的修改')).toHaveCount(0);
 expect(f.writes).toHaveLength(0);
 await page.screenshot({path:info.outputPath('stars-hover.png')});
 await one.hover();await expect(rating.locator('.lit')).toHaveCount(1);
 await area.getByRole('heading',{name:'记录当天'}).hover();
 await expect(rating.locator('.lit')).toHaveCount(3);
 await expect(three).toBeChecked();
 await chooseDate(page,'复盘日期',2);
 await expect(rating.getByText('未评分')).toBeVisible();
 await expect(rating.locator('.lit')).toHaveCount(0);
 await page.emulateMedia({reducedMotion:'reduce'});
 await five.hover();await expect(rating.locator('.lit')).toHaveCount(5);
 const preview=rating.locator('label.previewed svg');
 await expect(preview).toHaveCSS('transform','none');
 await expect(preview).toHaveCSS('transition-duration','0s');
 await expect(rating.getByRole('radio',{checked:true})).toHaveCount(0);
 await five.click();
 await expect(five).toBeChecked();await expect(area.getByText('有未保存的修改')).toBeVisible();
 await area.getByRole('heading',{name:'记录当天'}).hover();
 await expect(rating.locator('.lit')).toHaveCount(5);
 expect(f.writes).toHaveLength(0);
 await area.getByRole('button',{name:'保存复盘'}).click();
 await expect(area.getByText('当日复盘已保存。')).toBeVisible();
 expect(JSON.parse(f.writes[0].body!).energy).toBe(5);
 const touch=await browser.newContext({baseURL:new URL(page.url()).origin,hasTouch:true,viewport:{width:1280,height:840}});
 try{
  const touchPage=await touch.newPage(),fixtureTouch=await fixture(touchPage);await fixtureTouch.open();
  const touchRating=editor(touchPage).getByRole('group',{name:'精力评分'});
  await touchRating.getByRole('radio',{name:'2 星'}).tap();
  await expect(touchRating.getByRole('radio',{name:'2 星'})).toBeChecked();
  await expect(touchRating.locator('.lit')).toHaveCount(2);
  await expect(touchRating.locator('.previewed')).toHaveCount(0);
 }finally{await touch.close();}
});

test('Windows star daily review separates checked, preview and empty stars, and keeps history and export operable',async({page},info)=>{
 const f=await fixture(page,{theme:'stars'});await f.open();
 const root=page.locator('.pc-review--star'),area=editor(page),records=history(page);
 const rating=area.getByRole('group',{name:'精力评分'});
 const three=rating.getByRole('radio',{name:'3 星'}),five=rating.getByRole('radio',{name:'5 星'});
 const checked=rating.locator('label:has(input:checked)');
 await expect(root).toBeVisible();
 await expect(three).toBeChecked();
 await expect(checked).toHaveCSS('background-color','rgb(238, 228, 246)');
 await expect(checked.locator('svg')).toHaveCSS('fill','rgb(83, 52, 135)');
 await expect(five.locator('..').locator('svg')).toHaveCSS('fill','rgba(0, 0, 0, 0)');
 await five.hover();
 await expect(rating.locator('.previewed svg')).toHaveCSS('fill','rgb(155, 66, 86)');
 await expect(three).toBeChecked();expect(f.writes).toHaveLength(0);
 await page.screenshot({path:info.outputPath('review-star-preview.png')});
 await area.getByRole('heading').hover();
 await expect(rating.locator('.lit')).toHaveCount(3);
 await expect(checked.locator('svg')).toHaveCSS('fill','rgb(83, 52, 135)');
 const next=records.getByRole('button',{name:'下一页'});
 await page.keyboard.press('Tab');await next.focus();
 await expect(next).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await page.keyboard.press('Enter');await expect(records).toContainText('第 2 / 3 页');
 const latest=records.locator('.pc-review-row').first();
 await latest.click();await expect(latest).toHaveAttribute('aria-current','date');
 await expect(latest).toHaveCSS('border-inline-start-color','rgb(83, 52, 135)');
 await rating.getByRole('button',{name:'清除评分'}).click();
 await expect(rating.getByText('未评分')).toBeVisible();
 await expect(rating.locator('.lit')).toHaveCount(0);
 await area.getByRole('button',{name:'保存复盘'}).click();
 await expect(area.getByText('当日复盘已保存。')).toBeVisible();
 expect(JSON.parse(f.writes[0].body!).energy).toBeNull();
 const trigger=records.getByText('导出',{exact:true});
 await trigger.press('Enter');await expect(records.getByRole('button',{name:'导出 CSV'})).toBeVisible();
 await records.getByRole('button',{name:'导出 Markdown'}).press('Escape');
 await expect(trigger).toBeFocused();
 await page.setViewportSize({width:410,height:720});
 await trigger.click();await expect(records.getByRole('button',{name:'导出 Markdown'})).toBeInViewport();
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('review-star-narrow-export.png')});
 await records.getByRole('button',{name:'导出 Markdown'}).click();
 await expect.poll(()=>new URLSearchParams(f.exports.at(-1)?.query??'').get('format')).toBe('MARKDOWN');
});

test('ordinary star Web daily review does not acquire Windows star card surfaces',async({page})=>{
 await page.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),user.id);
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  const replies:Record<string,unknown>={'/api/auth/config':{registrationEnabled:false},'/api/auth/refresh':{accessToken:'synthetic-review-session',user},'/api/auth/me':user,'/api/plans':[]};
  await route.fulfill({json:replies[path]??[]});
 });
 await page.goto('/reviews');await expect(page.locator('html')).toHaveAttribute('data-ui-theme','stars');
 await expect(page.locator('.pc-review')).toBeVisible();
 await expect(page.locator('.pc-review--star')).toHaveCount(0);
});
