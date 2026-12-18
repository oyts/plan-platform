import {expect,test,type Page} from '@playwright/test';
import type {TimeEntry,TrashItem} from '../src/types';

const server='http://127.0.0.1:43266',day='2026-11-29';
const plans=[{id:'a',name:'合成阅读'},{id:'b',name:'合成写作'}];
const body='\ufeff开始,任务,秒数\n2026-11-29,合成记录,3605';
const user={id:'records-fixture',email:'records@example.test',displayName:'记录验收',role:'USER'};
type Request={path:string;query:string|null;method:string};
const sample = (index:number):TimeEntry => {
 const id=(index%2===0?'a':'b');
 return {id:`time-${index}`,planId:id,taskId:`${id}-task`,taskTitle:index===0?'较长的合成任务标题测试跨行以后仍能看到全部计时信息以及编号':`${id==='a'?'阅读':'写作'}记录 ${index}`,
  tagName:index===0?'阅读合成标签':'',tagColor:'#4b6595',startedAt:`2026-11-${29-Math.floor(index/12)}T${String(21-index%12).padStart(2,'0')}:10:06+08:00`,
  endedAt:'2026-11-29T23:10:10+08:00',seconds:index===0?3605:63,source:['TIMER','MANUAL','LEGACY'][index%3]};
};
const trashItem=(type:TrashItem['type'],id:string,title:string):TrashItem=>({id,type,title,detail:'合成详情',deletedAt:'2026-11-27T12:30:00+08:00'});
async function fixture(page:Page,{theme='simple',mixedTrash=false}={}){
 await page.clock.setFixedTime(new Date('2026-11-29T12:00:00+08:00'));
 const rows=Array.from({length:24},(_,i)=>sample(i));
 let trash=[...Array.from({length:10},(_,i)=>trashItem('TASK',`task-${i}`,`已删任务 ${i+1}`)),
  trashItem('TASK','task-last','仅末页的合成任务'),trashItem('PLAN','plan-bin','暂存计划'),trashItem('MAINLINE','route-bin','暂存路线')];
 if(mixedTrash)trash=[
  trashItem('PLAN','typed-plan','合成计划'),trashItem('TASK','typed-task','合成任务'),
  trashItem('MILESTONE','typed-milestone','合成里程碑'),trashItem('TEMPLATE','typed-template','合成模板'),
  trashItem('TAG','typed-tag','合成标签'),
  trashItem('FUTURE_TYPE' as TrashItem['type'],'typed-future','用于验证窄窗能读清完整名称的未知类型合成名称'),
  trashItem('MAINLINE','route-bin','不属于周期计划的路线'),trashItem('MAINLINE_ITEM','route-step-bin','合成路线步骤'),
 ];
 const ledgerReads:URLSearchParams[]=[],exports:URLSearchParams[]=[],mutations:Request[]=[],files:{fileName:string;body:string}[]=[];
 const holds=new Map<string,Promise<void>>();
 let replies=0,trashFail=false,timeFail=false,optionsFail=false,exportFail=false,restoreFail=false,purgeFail=false,recordSaved=true;
 const reply=(payload:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
 async function wait(key:string){const hold=holds.get(key);if(hold){await hold;replies++;}}
 async function respond(r:Request){
  const q=new URLSearchParams(r.query??''),path=r.path;
  if(path==='/api/auth/config')return reply({registrationEnabled:false});
  if(path==='/api/auth/refresh')return reply({accessToken:'synthetic-records-session',expiresInSeconds:3600,user});
  if(path==='/api/dashboard/today')return reply({date:day,tasks:[],total:0,completed:0,actualSeconds:0,plannedMinutes:0});
  if(path==='/api/plans')return reply(plans);
  const [,id,kind]=path.match(/^\/api\/plans\/([^/]+)\/(tags|tasks)$/)??[];
  if(id){
   const fails=optionsFail;await wait(`options:${id}`);
   if(fails)return reply({message:'计划选项暂不可读'},503);
   return reply(kind==='tags'?[{id:`${id}-tag`,name:id==='a'?'阅读标签':'写作标签'}]:[{id:`${id}-task`,date:day,title:id==='a'?'阅读演练':'写作演练'}]);
  }
  if(path==='/api/time-entries'){
   ledgerReads.push(q);const failed=timeFail;await wait(`ledger:${q.get('planId')}`);
   if(failed)return reply({message:'流水暂不可读'},503);
   const items=rows.filter(row=>(!q.get('planId')||row.planId===q.get('planId')) && (!q.get('source')||row.source===q.get('source')) &&
        row.startedAt.slice(0,10)>=q.get('from')! && row.startedAt.slice(0,10)<=q.get('to')! && (!q.get('taskId')||q.get('taskId')===row.taskId));
   const page=Number(q.get('page')),size=Number(q.get('size'));
   return reply({content:items.slice(page*size,(page+1)*size),page,size,totalElements:items.length,totalPages:Math.ceil(items.length/size)});
  }
  if(path==='/api/time-entries/export'){
   exports.push(q);
   return exportFail?reply({message:'导出暂不可用'},503):{status:200,headers:{'content-type':'text/csv;charset=UTF-8'},body};
  }
  if(path==='/api/trash'){
   if(trashFail)return reply({message:'回收站暂不可读'},503);
   return reply(trash);
  }
  const [,deleteType,deleteId,suffix]=path.match(/^\/api\/trash\/([^/]+)\/([^/]+)(\/restore)?$/)??[];
  if(deleteType){
   mutations.push(r);
   if(suffix?restoreFail:purgeFail)return reply({message:suffix?'恢复暂未成功':'项目仍有依赖，未删除'},409);
   trash=trash.filter(item=>item.id!==deleteId||item.type!==deleteType);
   return reply({});
  }
  return reply([]);
 }
 await page.exposeBinding('pcRecordsApi',async(_,r:Request)=>respond(r));
 await page.exposeBinding('pcRecordsFile',async(_,f:{fileName:string;body:string})=>{files.push(f);return recordSaved;});
 await page.route('**/api/**',route=>route.abort());
 await page.addInitScript(({server,user,theme})=>{
  localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(server)}:${user.id}`,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
  const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;pcRecordsApi:(r:Request)=>Promise<unknown>;pcRecordsFile:(f:unknown)=>Promise<unknown>};
  w.isTauri=true;w.__TAURI_INTERNALS__={invoke:async(cmd:string,args:{request:Request})=>cmd==='desktop_info'?{version:'0.1.30',serverUrl:server,updatesEnabled:false}:
   cmd==='desktop_request'?w.pcRecordsApi(args.request):cmd==='desktop_save_file'?w.pcRecordsFile(args):cmd==='reminder_status'?{enabled:false}:null};
 },{server,user,theme});
 async function open(){
  await page.goto('/#/');
  await expect(page.getByRole('button',{name:/记录验收.*退出/}).first()).toBeVisible();
  await page.locator('.desktop-navigation').getByRole('button',{name:'更多',exact:true}).click();
  await page.getByRole('dialog',{name:'更多功能'}).getByRole('link',{name:'记录',exact:true}).click();
  await expect(page.getByRole('heading',{name:'记录与恢复',exact:true})).toBeVisible();
 }
 return {open,ledgerReads,exports,mutations,files,replies:()=>replies,hold:(key:string)=>{
  let release=()=>{};holds.set(key,new Promise<void>(done=>{release=done;}));return ()=>{holds.delete(key);release();};
 },fail:(value:Partial<Record<'trash'|'time'|'options'|'export'|'restore'|'purge',boolean>>)=>{
  trashFail=value.trash??trashFail;timeFail=value.time??timeFail;optionsFail=value.options??optionsFail;
  exportFail=value.export??exportFail;restoreFail=value.restore??restoreFail;purgeFail=value.purge??purgeFail;
 },saveFile:(v:boolean)=>{recordSaved=v;}};
}
const ledger=(page:Page)=>page.getByRole('region',{name:'计时流水'});
const bin=(page:Page)=>page.getByRole('region',{name:'回收站'});
async function pick(target:Page|ReturnType<typeof ledger>,label:string,value:string){
 await target.getByRole('combobox',{name:label,exact:true}).click();
 await target.getByRole('listbox',{name:label,exact:true}).getByRole('option',{name:value,exact:true}).click();
}
async function selectPane(page:Page,name:'计时流水'|'回收站',keyboard=false){
 const button=page.getByRole('group',{name:'记录分类'}).getByRole('button',{name,exact:true});
 if(keyboard){await button.focus();await page.keyboard.press('Enter');}else await button.click();
 await expect(button).toHaveAttribute('aria-pressed','true');
}

test('records opens from More and keeps time precision, filters, paging and whole-range CSV',async({page},info)=>{
 const f=await fixture(page);await f.open();
 const panel=ledger(page),table=panel.getByRole('table',{name:'计时流水明细'}),pager=panel.getByRole('group',{name:'计时流水分页'});
 await expect(table.locator('tbody tr')).toHaveCount(6);
 await expect(table.getByText('01:00:05')).toBeVisible();
 await expect(table.getByText('计时器').first()).toBeVisible();await expect(table.getByText('手动补录').first()).toBeVisible();await expect(table.getByText('旧版迁移').first()).toBeVisible();
 await expect(table.locator('.plan-tag-pill')).toHaveText('阅读合成标签');
 await expect(table.locator('tbody tr').first().locator('.pc-records-duration')).toHaveCSS('text-align','right');
 await expect(panel.getByRole('combobox',{name:'任务',exact:true})).toHaveCount(0);
 await expect(pager.getByText('第 1 / 4 页')).toBeVisible();
 const exportButton=panel.locator('header').getByRole('button',{name:'导出 CSV'});
 await expect(exportButton).toBeInViewport();
 const filters=panel.getByRole('group',{name:'计时筛选'});
 expect((await filters.boundingBox())!.height).toBeLessThanOrEqual(53);
 const ys=await filters.locator('.calendar-trigger,.select-trigger').evaluateAll(nodes=>nodes.map(node=>Math.round(node.getBoundingClientRect().y)));
 expect(new Set(ys).size).toBe(1);
 await page.screenshot({path:info.outputPath('records-wide.png')});
 await page.setViewportSize({width:385,height:680});await expect(exportButton).toBeInViewport();
 await page.setViewportSize({width:1280,height:840});
 await pager.getByRole('button',{name:'下一页'}).click();await expect(pager.getByText('第 2 / 4 页')).toBeVisible();
 await pick(pager,'每页','10 条');await expect(pager.getByText('第 1 / 3 页')).toBeVisible();
 await pick(pager,'每页','6 条');await expect(pager.getByText('第 1 / 4 页')).toBeVisible();
 await pager.getByRole('button',{name:'下一页'}).click();await expect(pager.getByText('第 2 / 4 页')).toBeVisible();
 await pick(panel,'计划','合成阅读');await expect(pager.getByText('第 1 / 2 页')).toBeVisible();
 await pick(panel,'标签','阅读标签');await pick(panel,'任务','2026-11-29 · 阅读演练');await pick(panel,'来源','计时器');
 await panel.getByRole('button',{name:/^开始日期 /}).click();
 const calendar=page.getByRole('dialog',{name:'选择开始日期'});
 await calendar.getByRole('button',{name:'下个月'}).click();
 await calendar.locator('[data-day="2026-11-29"]').click();
 await expect(table.locator('tbody tr')).toHaveCount(2);
 expect(Object.fromEntries(f.ledgerReads.at(-1)!)).toEqual({from:day,to:day,page:'0',size:'6',planId:'a',tagId:'a-tag',taskId:'a-task',source:'TIMER'});
 await panel.getByRole('button',{name:'导出 CSV'}).click();
 await expect(panel.getByRole('status')).toHaveText('已导出计时流水。');
 expect(Object.fromEntries(f.exports[0])).toEqual({from:day,to:day,planId:'a',tagId:'a-tag',taskId:'a-task',source:'TIMER'});
 expect(f.files[0]).toEqual({fileName:`plan-time-ledger-${day}-${day}.csv`,body});
 f.saveFile(false);await panel.getByRole('button',{name:'导出 CSV'}).click();
 await expect(panel.getByRole('status')).toHaveText('已取消保存文件。');
 await page.setViewportSize({width:385,height:680});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await table.locator('tbody tr').first().scrollIntoViewIfNeeded();
 await expect(table.getByText('01:00:05')).toBeVisible();await page.screenshot({path:info.outputPath('records-narrow.png')});
 await panel.getByRole('button',{name:/^开始日期 /}).click();
 await calendar.locator('[data-day="2026-11-01"]').click();
 await panel.getByRole('button',{name:/^结束日期 /}).click();
 await page.getByRole('dialog',{name:'选择结束日期'}).locator('[data-day="2026-11-02"]').click();
 await expect(panel.getByText('所选范围没有计时记录。')).toBeVisible();
 await expect(pager.getByText(/第 .* 页/)).toHaveCount(0);
});

test('records keeps independent errors and ignores late options and ledger results',async({page})=>{
 const f=await fixture(page);f.fail({time:true,trash:true});await f.open();
 await expect(ledger(page).getByRole('alert')).toHaveText('流水暂不可读');
 await expect(ledger(page).getByText('所选范围没有计时记录。')).toHaveCount(0);
 await selectPane(page,'回收站',true);await expect(bin(page).getByRole('alert')).toHaveText('回收站暂不可读');
 f.fail({trash:false,time:false});await bin(page).getByRole('button',{name:'重新读取回收站'}).click();
 await expect(bin(page).getByRole('listitem')).toHaveCount(10);
 await selectPane(page,'计时流水');await ledger(page).getByRole('button',{name:'重新读取流水'}).click();
 await expect(ledger(page).getByRole('table')).toBeVisible();
 const a=f.hold('options:a'),time=f.hold('ledger:a');
 await pick(ledger(page),'计划','合成阅读');
 await expect(ledger(page).getByText('正在读取标签和任务…')).toBeVisible();
 await expect(ledger(page).getByText('正在读取计时流水…')).toBeVisible();
 await expect(ledger(page).getByRole('button',{name:'下一页'})).toHaveCount(0);
 f.fail({options:true});await pick(ledger(page),'计划','合成写作');
 await expect(ledger(page).getByRole('alert')).toHaveText('计划选项暂不可读');
 await expect(ledger(page).getByRole('cell',{name:'写作记录 1',exact:true})).toBeVisible();
 f.fail({options:false});await ledger(page).getByRole('button',{name:'重新读取选项'}).click();
 a();time();await expect.poll(f.replies).toBe(3);
 await pick(ledger(page),'标签','写作标签');
 await expect(ledger(page).getByRole('cell',{name:'写作记录 1',exact:true})).toBeVisible();
 f.fail({export:true});await ledger(page).getByRole('button',{name:'导出 CSV'}).click();
 await expect(ledger(page).getByRole('alert')).toHaveText('导出暂不可用');
});

test('recycle bin filters, clamps the last page, and restores or purges only explicit selections',async({page},info)=>{
 const f=await fixture(page);await f.open();await selectPane(page,'回收站',true);
 const panel=bin(page);
 await expect(panel.getByRole('listitem')).toHaveCount(10);
 await expect(panel.getByText('暂存路线')).toHaveCount(0);
 const gap=async()=>{
   const row=panel.getByRole('listitem').first(),recover=await row.getByRole('button',{name:'恢复',exact:true}).boundingBox(),
     destructive=await row.getByRole('button',{name:'永久删除',exact:true}).boundingBox();
   return destructive!.x-(recover!.x+recover!.width);
 };
 expect(await gap()).toBeGreaterThanOrEqual(26);
 await page.screenshot({path:info.outputPath('recycle-wide.png')});
 await pick(panel,'类型','标签');await expect(panel.getByText('该类型没有已删除的项目。')).toBeVisible();
 await expect(panel.getByText('0 / 12 条')).toBeVisible();
 await pick(panel,'类型','任务');await expect(panel.getByText('11 / 12 条')).toBeVisible();
 await panel.getByRole('button',{name:'下一页'}).click();
 const last=panel.getByRole('listitem').filter({hasText:'仅末页的合成任务'});
 await expect(last).toBeVisible();await expect(panel.getByText('第 2 / 2 页')).toBeVisible();
 f.fail({restore:true});await last.getByRole('button',{name:'恢复'}).click();
 await expect(panel.getByRole('alert')).toHaveText('恢复暂未成功');await expect(last).toBeVisible();
 f.fail({restore:false});await last.getByRole('button',{name:'恢复'}).click();
 await expect(panel.getByText('已恢复。')).toBeVisible();
 await expect(panel.getByRole('listitem')).toHaveCount(10);
 await expect(panel.getByRole('button',{name:'下一页'})).toHaveCount(0);
 expect(f.mutations.map(r=>[r.method,r.path])).toEqual([['POST','/api/trash/TASK/task-last/restore'],['POST','/api/trash/TASK/task-last/restore']]);
 await pick(panel,'类型','周期计划');
 const purge=panel.getByRole('listitem').filter({hasText:'暂存计划'}).getByRole('button',{name:'永久删除'});
 await purge.click();const confirm=page.getByRole('dialog',{name:'永久删除项目？'});
 await expect(confirm).toContainText('暂存计划');await expect(confirm.getByRole('button',{name:'取消'})).toBeFocused();
 await page.keyboard.press('Escape');await expect(confirm).toBeHidden();await expect(purge).toBeFocused();expect(f.mutations).toHaveLength(2);
 await purge.click();f.fail({purge:true});await confirm.getByRole('button',{name:'永久删除'}).click();
 await expect(confirm.getByRole('alert')).toHaveText('项目仍有依赖，未删除');
 f.fail({purge:false});await confirm.getByRole('button',{name:'永久删除'}).click();
 await expect(confirm).toBeHidden();await expect(panel.getByText('已永久删除。')).toBeVisible();
 await expect(panel.getByText('0 / 10 条')).toBeVisible();
 expect(f.mutations.slice(2).map(r=>[r.method,r.path])).toEqual([['DELETE','/api/trash/PLAN/plan-bin'],['DELETE','/api/trash/PLAN/plan-bin']]);
 await page.setViewportSize({width:385,height:680});await pick(panel,'类型','任务');
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await expect(panel.getByRole('listitem').first().getByRole('button',{name:'恢复'})).toBeVisible();
 expect(await gap()).toBeGreaterThanOrEqual(26);
 await page.screenshot({path:info.outputPath('recycle-narrow.png')});
});

test('star theme and the dedicated route records keep the original layout and scope',async({page})=>{
 const f=await fixture(page,{theme:'stars'});await f.open();
 await expect(page.getByRole('group',{name:'记录分类'})).toHaveCount(0);
 await expect(page.getByRole('combobox',{name:'每页'})).toHaveValue('20');
 await expect(page.locator('.records-section tbody tr')).toHaveCount(20);
 const reads=f.ledgerReads.length;
 await page.evaluate(()=>{location.hash='/route-records';});
 await expect(page.getByRole('heading',{name:'路线记录与恢复'})).toBeVisible();
 await expect(page.getByRole('heading',{name:'计时流水'})).toHaveCount(0);
 await expect(page.getByText('暂存路线')).toBeVisible();
 await expect(page.getByText('暂存计划')).toHaveCount(0);
 expect(f.ledgerReads).toHaveLength(reads);
});

test('narrow PC installed highlights are compact, dismiss once and open the bundled history',async({page},info)=>{
 const f=await fixture(page);await f.open();
 await page.setViewportSize({width:410,height:680});
 const notice=page.getByRole('status',{name:'本版更新亮点'});
 await expect(notice).toContainText('0.1.30');
 await expect(notice.getByRole('list')).toHaveCount(0);
 expect((await notice.boundingBox())!.height).toBeLessThan(145);
 await page.screenshot({path:info.outputPath('compact-installed-highlights.png')});
 await notice.getByRole('link',{name:'查看版本说明'}).click();
 await expect(page.getByRole('region',{name:'版本说明与历史'})).toBeVisible();
 await notice.getByRole('button',{name:'知道了'}).click();await expect(notice).toHaveCount(0);
 await page.reload();await expect(page.getByRole('heading',{name:'帮助与版本'})).toBeVisible();await expect(notice).toHaveCount(0);
});

test('simple route records show distinct route and step pills and keep their actions',async({page},info)=>{
 const f=await fixture(page,{mixedTrash:true});await f.open();
 await page.evaluate(()=>{location.hash='/route-records';});
 await expect(page.getByRole('heading',{name:'路线记录与恢复'})).toBeVisible();
 const rows=bin(page).getByRole('listitem'),pills=rows.locator('.plan-tag-pill');
 await expect(pills).toHaveText(['目标路线','路线步骤']);
 expect(new Set(await pills.evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).getPropertyValue('--tag-accent').trim()))).size).toBe(2);
 await expect(rows.getByRole('button',{name:'恢复'})).toHaveCount(2);
 await expect(rows.getByRole('button',{name:'永久删除'})).toHaveCount(2);
 await bin(page).getByRole('combobox',{name:'类型'}).click();
 await page.getByRole('option',{name:'路线步骤'}).click();
 await expect(pills).toHaveText(['路线步骤']);
 await rows.getByRole('button',{name:'永久删除'}).click();
 await page.getByRole('dialog',{name:'永久删除项目？'}).getByRole('button',{name:'取消'}).click();
 f.fail({trash:true});await page.reload();
 await expect(bin(page).getByRole('alert')).toHaveText('回收站暂不可读');
 f.fail({trash:false});await bin(page).getByRole('button',{name:'重新读取回收站'}).click();
 await expect(pills).toHaveCount(2);
 await page.setViewportSize({width:385,height:680});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('route-recycle-types.png')});
 expect(f.mutations).toHaveLength(0);
});

test('Windows star records preserves tag colors, ledger export and guarded recycle actions',async({page},info)=>{
 const f=await fixture(page,{theme:'stars',mixedTrash:true});await f.open();
 const root=page.locator('.pc-records--star'),table=ledger(page),panel=bin(page);
 const ledgerTab=root.getByRole('button',{name:'计时流水',exact:true}),binTab=root.getByRole('button',{name:'回收站',exact:true});
 await expect(root).toBeVisible();
 await expect(ledgerTab).toHaveCSS('background-color','rgb(83, 52, 135)');
 await expect(ledgerTab).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(table.getByRole('table').locator('thead')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(table.locator('.plan-tag-pill i').first()).toHaveCSS('background-color','rgb(75, 101, 149)');
 await expect(table.locator('.pc-records-duration').first()).toContainText('01:00:05');
 await binTab.hover();await expect(binTab).toHaveCSS('background-color','rgb(245, 237, 248)');
 await page.screenshot({path:info.outputPath('records-star-ledger.png')});
 await table.getByRole('button',{name:'下一页'}).click();await expect(table).toContainText('第 2 / 4 页');
 await table.getByRole('button',{name:'导出 CSV'}).click();await expect(table.getByRole('status')).toHaveText('已导出计时流水。');
 expect(f.exports.at(-1)?.has('page')).toBe(false);
 await page.keyboard.press('Tab');await binTab.focus();
 await expect(binTab).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await page.keyboard.press('Enter');await expect(binTab).toHaveAttribute('aria-pressed','true');
 const pills=panel.locator('.plan-tag-pill');
 expect(new Set(await pills.locator('i').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).backgroundColor))).size).toBe(6);
 await pick(panel,'类型','里程碑');await expect(pills).toHaveText(['里程碑']);
 const restore=panel.getByRole('button',{name:'恢复',exact:true}),purge=panel.getByRole('button',{name:'永久删除',exact:true});
 await expect(restore).toHaveCSS('background-color','rgb(83, 52, 135)');
 const danger=await purge.evaluate(el=>getComputedStyle(el).color);
 expect(danger).not.toBe('rgb(81, 50, 128)');
 await page.setViewportSize({width:410,height:720});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('records-star-trash-narrow.png')});
 await purge.click();await expect(page.getByRole('dialog',{name:'永久删除项目？'})).toBeVisible();
 await page.getByRole('dialog',{name:'永久删除项目？'}).getByRole('button',{name:'取消'}).click();
 expect(f.mutations).toHaveLength(0);
 await expect(purge).toBeFocused();
 await page.evaluate(()=>{location.hash='/route-records';});
 await expect(page.getByRole('heading',{name:'路线记录与恢复'})).toBeVisible();
 await expect(root).toHaveCount(0);
 await expect(page.getByText('合成路线步骤')).toBeVisible();
});

test('ordinary star Web records does not acquire Windows star card surfaces',async({page})=>{
 await page.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),user.id);
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  const replies:Record<string,unknown>={'/api/auth/config':{registrationEnabled:false},'/api/auth/refresh':{accessToken:'synthetic-records-session',user},'/api/auth/me':user,'/api/plans':[],
   '/api/time-entries':{content:[],page:0,size:6,totalPages:0,totalElements:0}};
  await route.fulfill({json:replies[path]??[]});
 });
 await page.goto('/records');await expect(page.locator('html')).toHaveAttribute('data-ui-theme','stars');
 await expect(page.locator('.pc-records')).toBeVisible();
 await expect(page.locator('.pc-records--star')).toHaveCount(0);
});

test('recycle bin displays distinct category pills and a neutral fallback',async({page},info)=>{
 const f=await fixture(page,{mixedTrash:true});await f.open();await selectPane(page,'回收站');
 const panel=bin(page),rows=panel.getByRole('listitem'),pills=rows.locator('.plan-tag-pill');
 const colors=['#3157A6','#087E74','#9A610B','#7343B3','#B34873','#64748B'];
 await expect(pills).toHaveText(['周期计划','任务','里程碑','模板','标签','其他']);
 expect(await pills.evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).getPropertyValue('--tag-accent').trim()))).toEqual(colors);
 expect(new Set(await pills.locator('i').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).backgroundColor))).size).toBe(6);
 await page.screenshot({path:info.outputPath('trash-types-desktop.png')});
 await page.setViewportSize({width:385,height:680});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect(new Set(await pills.evaluateAll(nodes=>nodes.map(node=>Math.round(node.getBoundingClientRect().width)))).size).toBe(1);
 expect(new Set(await rows.locator('.pc-trash-title strong').evaluateAll(nodes=>nodes.map(node=>Math.round(node.getBoundingClientRect().x)))).size).toBe(1);
 await page.screenshot({path:info.outputPath('trash-types-narrow.png')});
 await pick(panel,'类型','里程碑');await expect(rows).toHaveCount(1);await expect(pills).toHaveText('里程碑');
 await expect(pills).toHaveCSS('--tag-accent',colors[2]);
 expect(f.mutations).toHaveLength(0);
});
