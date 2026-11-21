import {expect,test,type Locator,type Page} from '@playwright/test';
import type {Milestone,Plan,RecurrenceBatch,Tag,Task,TaskTemplate} from '../src/types';

const start='2026-11-21', end='2026-12-10', server='http://127.0.0.1:43192';
const user={id:'pc-plan-fixture',email:'pc-plans@example.test',displayName:'周期计划合成验收',role:'USER',emailVerified:true};
type Request={path:string;query:string|null;method:string;body:string|null};
async function setup(page:Page,{native=true,theme='simple'}={}){
 const plan:Plan={id:'alpha',name:'厨房实验室：一周备菜',description:'合成计划说明',startDate:start,endDate:end,archived:false,version:2,taskCount:1,completedCount:0,restDays:[7]};
 const tags:Tag[]=[{id:'total',name:'通用',color:'#7851AD',overall:true,version:1},{id:'prep',name:'料理准备',color:'#217A55',overall:false,version:2}];
 const tasks:Task[]=[{id:'task-1',planId:'alpha',tagId:'prep',tagName:'料理准备',tagColor:'#217A55',date:start,startTime:'09:17:25',endTime:'10:43:00',plannedMinutes:64,category:'料理实验',title:'练习备菜',description:'复用已有步骤',acceptance:['复核用量','记录做法'],resourceUrl:'',required:true,sortOrder:0,version:2,progress:{status:'PARTIAL',accumulatedSeconds:96,startedAt:null,completedAt:null,acceptanceChecks:[true,false],note:'保留计时',deferTo:null,skipReason:'',version:2}}];
 const templates:TaskTemplate[]=Array.from({length:23},(_,i)=>({id:`template-${i+1}`,name:`料理 · 模板 ${String(i+1).padStart(2,'0')}`,category:'模板练习',title:`复用任务 ${i+1}`,description:'模板内容',acceptance:['原验收标准'],plannedMinutes:40,resourceUrl:'',required:true,version:3}));
 const milestones:Milestone[]=[{id:'mile-1',planId:'alpha',name:'第一次备菜',date:start,description:'两步验证后保存证据',acceptance:['写用量','写配方'],checks:[false,false],note:'',reviewedAt:null,version:1},{id:'mile-2',planId:'alpha',name:'第二次备菜',date:'2026-11-23',description:'复盘',acceptance:[],checks:[],note:'',reviewedAt:null,version:1}];
 const batches:RecurrenceBatch[]=[{recurrenceId:'batch-1',title:'周末备菜',category:'料理实验',firstDate:start,lastDate:'2026-11-29',taskCount:4,completedCount:1,openCount:3}];
 const writes:{method:string;path:string;body:any}[]=[]; let failure='';const advance=<T extends {version:number}>(row:T,body:any)=>Object.assign(row,body,{version:row.version+1});
 async function respond(req:Request){
  const reply=(data:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const p=req.path;
  if(req.method==='GET'){
   if(p==='/api/auth/config')return reply({registrationEnabled:false,invitationEnabled:true,planRestDaysEnabled:true,todoEnabled:true,apiVersion:1});
   if(p==='/api/auth/me')return reply(user);
   if(p==='/api/plans')return reply([plan]);
   if(p==='/api/plans/alpha/tags')return reply(tags);
   if(p==='/api/plans/alpha/tasks')return reply(tasks);
   if(p==='/api/templates')return reply(templates);
   if(p==='/api/plans/alpha/milestones')return reply(milestones);
   if(p==='/api/plans/alpha/recurrences')return reply(batches);
   if(p==='/api/dashboard/today')return reply({date:start,tasks:[],total:0,completed:0,actualSeconds:0,plannedMinutes:0});
   if(p==='/api/daily/reminders')return reply({enabled:false});
   if(p==='/api/reflection/guides/claim')return reply([]);
  }
  if(p==='/api/auth/refresh')return reply({accessToken:'local-synthetic-scope',expiresInSeconds:3600,user});
  if(p==='/api/reflection/guides/claim')return reply([]);
  const body=req.body?JSON.parse(req.body):null;
  if(!['POST','PUT','DELETE'].includes(req.method))return reply({},404);
  writes.push({method:req.method,path:p,body});
  if(p===failure){failure='';return reply({message:'合成验收：服务器暂未保存。'},409);}
  if(p==='/api/plans/alpha'){advance(plan,body);return reply(plan);}
  if(p==='/api/plans/alpha/tags'){const row={...body,id:'custom',overall:false,version:0};tags.push(row);return reply(row,201);}
  if(p.startsWith('/api/tags/')){const row=tags.find(item=>item.id===p.split('/').at(-1))!;if(req.method==='DELETE'){if(row.id==='prep')return reply({message:'该标签仍被任务使用。'},409);tags.splice(tags.indexOf(row),1);return reply({});}return reply(advance(row,body));}
  if(p==='/api/plans/alpha/tasks'){const row={...tasks[0],...body,id:'new-task',version:1};tasks.push(row);return reply(row,201);}
  if(p.startsWith('/api/tasks/')){const row=tasks.find(item=>item.id===p.split('/').at(-1))!;if(req.method==='DELETE'){tasks.splice(tasks.indexOf(row),1);return reply({});}return reply(advance(row,body));}
  if(p==='/api/templates'){const row={...body,id:'new-template',version:0};templates.unshift(row);return reply(row,201);}
  if(p.startsWith('/api/templates/')){if(p.endsWith('/instantiate'))return reply({},201);const row=templates.find(item=>item.id===p.split('/').at(-1))!;if(req.method==='DELETE'){templates.splice(templates.indexOf(row),1);return reply({});}return reply(advance(row,body));}
  if(p==='/api/plans/alpha/milestones'){const row={...body,id:'new-milestone',planId:plan.id,version:0,checks:[],note:'',reviewedAt:null};milestones.push(row);return reply(row,201);}
  if(p.startsWith('/api/milestones/')){const row=milestones.find(item=>item.id===p.split('/')[3])!;if(req.method==='DELETE'){milestones.splice(milestones.indexOf(row),1);return reply({});}return reply(advance(row,body));}
  if(p==='/api/plans/alpha/tasks/recurring'){batches.push({recurrenceId:'new-batch',title:body.task.title,category:body.task.category,firstDate:body.task.date,lastDate:body.until,taskCount:2,completedCount:0,openCount:2});return reply([],201);}
  if(p==='/api/plans/alpha/recurrences/batch-1/stop'){batches[0].openCount=0;return reply({stoppedCount:3});}
  return reply({},404);
 }
 if(native)await page.exposeBinding('pcPlanApi',(_,req:Request)=>respond(req));
 else await page.route(url=>url.pathname.startsWith('/api/'),async route=>{const request=route.request(),url=new URL(request.url());await route.fulfill(await respond({path:url.pathname,query:url.search.slice(1)||null,method:request.method(),body:request.postData()}));});
 await page.addInitScript(({native,theme,server,owner})=>{
  localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(native?server:'web:/api')}:${owner}`,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
  if(!native)return;
  const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;pcPlanApi:(req:Request)=>Promise<unknown>};
  w.isTauri=true;w.__TAURI_INTERNALS__={invoke:async(cmd:string,args:{request:Request})=>cmd==='desktop_info'?{version:'0.1.30',serverUrl:server,updatesEnabled:false}:cmd==='desktop_request'?w.pcPlanApi(args.request):cmd==='reminder_status'?{enabled:false}:null};
 },{native,theme,server,owner:user.id});
 await page.goto(native?'/#/':'/');
 await page.locator('.site-header').waitFor({state:'attached'});
 return {writes, failNext:(path:string)=>{failure=path;}, native};
}
async function navigate(page:Page,path:string,native=true){if(native)await page.evaluate(path=>{location.hash=path;},path);else await page.goto(path);}
async function choose(trigger:Locator,option:string){await trigger.click();await trigger.page().getByRole('option',{name:option,exact:true}).click();}
async function date(trigger:Locator,label:string,value:string){await trigger.click();const dialog=trigger.page().getByRole('dialog',{name:`选择${label}`});await dialog.locator(`[data-day="${value}"]`).click();}

test('PC plan list, toolbar and label editor stay aligned and save the five-color palette only on success',async({page},info)=>{
 const f=await setup(page);await navigate(page,'/plans');
 const organize=page.getByRole('link',{name:'复制与批量调整'});await expect(organize).toHaveCSS('text-decoration-line','none');await expect(organize).toHaveCSS('align-items','center');await expect(organize).toHaveCSS('justify-content','center');
 await expect(page.locator('.plan-date-range')).toContainText('至');await page.getByRole('link',{name:/厨房实验室/}).click();
 const toolbar=page.getByRole('navigation',{name:'计划操作'});await expect(toolbar.getByRole('link',{name:/AI 调整/})).toHaveAttribute('href',/#\/ai\?mode=PLAN&target=alpha/);
 await expect(toolbar.getByRole('link',{name:'阶段与模板'})).toHaveCSS('text-decoration-line','none');
 const tags=page.getByRole('region',{name:'计划标签'});await expect(tags.locator('.plan-tag-pill')).toHaveCount(2);
 const before=await tags.boundingBox();await tags.getByRole('button',{name:'编辑标签 料理准备'}).click();
 const sheet=page.getByRole('dialog',{name:'编辑标签'});await expect(sheet.getByLabel('标签名称')).toHaveValue('料理准备');
 const swatches=sheet.getByRole('group',{name:'五个常用颜色'}).getByRole('button');await expect(swatches).toHaveCount(5);
 const heights=await swatches.evaluateAll(items=>items.map(el=>el.getBoundingClientRect().top));expect(new Set(heights).size).toBe(1);expect((await tags.boundingBox())?.height).toBe(before?.height);
 await sheet.getByLabel('HEX',{exact:true}).fill('#112233');await sheet.getByRole('button',{name:'取消',exact:true}).click();expect(f.writes).toHaveLength(0);
 await tags.getByRole('button',{name:'添加标签'}).click();const add=page.getByRole('dialog',{name:'添加标签'});
 await add.getByRole('button',{name:'保存标签'}).click();await expect(add.getByRole('alert')).toHaveText('请输入标签名称。');await expect(add.getByLabel('标签名称')).toBeFocused();
 await add.getByLabel('标签名称').fill('试验色');await add.getByLabel('HEX',{exact:true}).fill('#12345Z');await expect(add.getByRole('button',{name:'保存标签'})).toBeDisabled();
 await add.getByLabel('HEX',{exact:true}).fill('#112233');f.failNext('/api/plans/alpha/tags');
 await add.getByRole('button',{name:'保存标签'}).click();await expect(add.getByRole('alert')).toHaveText('合成验收：服务器暂未保存。');await expect(add.getByLabel('HEX',{exact:true})).toHaveValue('#112233');await expect(add.getByRole('button',{name:'使用 #002FA7'})).toBeVisible();
 await page.screenshot({path:info.outputPath('pc-plan-tag-editor.png')});
 await add.getByRole('button',{name:'保存标签'}).click();await expect(add).not.toBeVisible();await expect(tags.getByText('试验色')).toBeVisible();
 await page.reload();await tags.getByRole('button',{name:'编辑标签 试验色'}).click();await expect(sheet.getByRole('button',{name:'使用 #112233'})).toBeVisible();await page.keyboard.press('Escape');
 await tags.getByRole('button',{name:'删除标签 料理准备'}).click();const confirm=page.getByRole('dialog',{name:'移除标签'});await expect(confirm.getByRole('button',{name:'取消'})).toBeFocused();await page.keyboard.press('Escape');
 expect(f.writes.filter(w=>w.method==='DELETE')).toHaveLength(0);
 await tags.getByRole('button',{name:'删除标签 料理准备'}).click();await confirm.getByRole('button',{name:'移除标签'}).click();await expect(confirm.getByRole('alert')).toContainText('仍被任务使用');await confirm.getByRole('button',{name:'取消'}).click();await expect(tags.getByText('料理准备')).toBeVisible();
});

test('PC plan settings and task forms reuse dates, checklist, categorization and precise time',async({page},info)=>{
 const f=await setup(page);await navigate(page,'/plans/alpha');await page.getByRole('button',{name:'编辑计划设置'}).click();
 const settings=page.getByRole('form',{name:'编辑计划设置'});const notes=settings.getByLabel('说明');const height=(await notes.boundingBox())!.height;
 await notes.fill('说明自然增高\n'.repeat(8));expect((await notes.boundingBox())!.height).toBeGreaterThan(height);await expect(notes).toHaveCSS('resize','none');
 const days=settings.getByRole('group',{name:'每周休息日'}).getByRole('checkbox');await expect(days).toHaveCount(7);
 const sizes=await days.evaluateAll(items=>items.map(el=>{const rect=el.parentElement!.getBoundingClientRect();return [rect.top,Math.round(rect.width)];}));expect(new Set(sizes.map(([top])=>top)).size).toBe(1);expect(Math.max(...sizes.map(x=>x[1]))-Math.min(...sizes.map(x=>x[1]))).toBeLessThanOrEqual(1);
 await settings.getByRole('checkbox',{name:'星期六'}).check();await date(settings.getByRole('button',{name:/开始日期/}),'开始日期','2026-11-24');
 await settings.getByRole('button',{name:'保存计划设置'}).click();await expect(settings).not.toBeVisible();expect(f.writes.at(-1)?.body).toMatchObject({startDate:'2026-11-24',restDays:[7,6]});
 await page.reload();await expect(page.locator('.plan-date-range')).toContainText('2026-11-24');
 await choose(page.getByRole('combobox',{name:'任务状态'}),'已完成');await expect(page.getByText(/没有匹配的任务/)).toBeVisible();await choose(page.getByRole('combobox',{name:'任务状态'}),'全部任务');
 await page.getByRole('button',{name:'添加任务'}).click();const sheet=page.getByRole('dialog',{name:'添加任务'});
 await sheet.getByLabel('任务标题').fill('新验收任务');await sheet.getByLabel('任务内容').fill('下次复查');
 await choose(sheet.getByRole('combobox',{name:'已有分类'}),'料理实验');await expect(sheet.getByLabel('分类',{exact:true})).toHaveValue('料理实验');
 await sheet.getByLabel('开始时间',{exact:true}).fill('09:17');await sheet.getByRole('button',{name:'选择结束时间刻度'}).click();await sheet.getByRole('button',{name:'10:30',exact:true}).click();
 await choose(sheet.getByRole('combobox',{name:'标签',exact:true}),'料理准备');await date(sheet.getByRole('button',{name:/^日期/}),'日期','2026-11-25');
 await sheet.getByRole('button',{name:'添加验收项'}).click();await sheet.getByRole('textbox',{name:'验收项 2'}).fill('可独立复查');
 await sheet.getByRole('button',{name:'移除验收项 1'}).click();await expect(sheet.getByRole('textbox',{name:'验收项 1'})).toHaveValue('可独立复查');
 await page.screenshot({path:info.outputPath('pc-plan-task-editor.png')});
 await sheet.getByRole('button',{name:'保存任务'}).click();await expect(sheet).not.toBeVisible();expect(f.writes.at(-1)?.body).toMatchObject({date:'2026-11-25',startTime:'09:17',endTime:'10:30',category:'料理实验',tagId:'prep',acceptance:['可独立复查']});
 const newRow=page.locator('.task-row').filter({hasText:'新验收任务'});await expect(newRow.locator('.plan-tag-pill')).toHaveText('料理准备');
 await newRow.getByRole('button',{name:'编辑'}).click();const edit=page.getByRole('dialog',{name:'编辑任务'});await expect(edit.getByLabel('开始时间',{exact:true})).toHaveValue('09:17');
 await edit.getByLabel('分类',{exact:true}).fill('自定义新类');await edit.getByRole('button',{name:'保存修改'}).click();await expect(edit).not.toBeVisible();expect(f.writes.at(-1)?.body).toMatchObject({category:'自定义新类',version:1});
 await page.locator('.task-row').filter({hasText:'练习备菜'}).getByRole('button',{name:'编辑'}).click();await expect(edit.getByLabel('开始时间',{exact:true})).toHaveValue('09:17:25');await page.keyboard.press('Escape');
 await newRow.getByRole('button',{name:'删除'}).click();const remove=page.getByRole('dialog',{name:'将任务移入回收站'});await expect(remove).toContainText('新验收任务');await remove.getByRole('button',{name:'移入回收站'}).click();await expect(newRow).toHaveCount(0);
});

test('PC studio edits milestones and paginated templates in place, then creates and stops repeats',async({page},info)=>{
 const f=await setup(page);await navigate(page,'/plans/alpha/studio');
 const headings=page.getByRole('heading',{name:'厨房实验室：一周备菜'});await expect(headings).toBeVisible();
 const milestone=page.getByRole('region',{name:'阶段里程碑'});
 expect(Math.abs((await headings.boundingBox())!.x-(await milestone.boundingBox())!.x)).toBeLessThanOrEqual(2);
 const first=milestone.locator('article').first(),second=milestone.locator('article').nth(1);
 await second.getByLabel('复盘备注').fill('其他未保存备注');await first.getByRole('checkbox').first().check();await first.getByLabel('复盘备注').fill('一条可核实的证据');await first.getByRole('button',{name:'保存证据'}).click();
 await expect(page.getByText(/已记录.+完成证据/)).toBeVisible();await expect(second.getByLabel('复盘备注')).toHaveValue('其他未保存备注');
 await milestone.getByRole('button',{name:'新增里程碑'}).click();const milestoneSheet=page.getByRole('dialog',{name:'新增里程碑'});
 await milestoneSheet.getByLabel('名称',{exact:true}).fill('核对后验收');await date(milestoneSheet.getByRole('button',{name:/目标日期/}),'目标日期','2026-11-25');
 await milestoneSheet.getByLabel('说明').fill('说明');await milestoneSheet.getByRole('button',{name:'添加验收项'}).click();await milestoneSheet.getByRole('textbox',{name:'验收项 1'}).fill('保留回看');await milestoneSheet.getByRole('button',{name:'保存里程碑'}).click();
 await expect(milestone.getByRole('heading',{name:'核对后验收'})).toBeVisible();expect(f.writes.at(-1)?.body).toMatchObject({acceptance:['保留回看'],date:'2026-11-25'});
 const library=page.getByRole('region',{name:'任务模板'});await expect(library.locator('article')).toHaveCount(6);
 await library.getByRole('button',{name:'下一页'}).click();await expect(library.getByText('第 2 / 4 页 · 23 项')).toBeVisible();
 const editButton=library.getByRole('button',{name:'编辑模板 料理 · 模板 07'});await editButton.click();const edit=page.getByRole('dialog',{name:'编辑任务模板'});
 await expect(edit.getByLabel('模板名称')).toHaveValue('料理 · 模板 07');await choose(edit.getByRole('combobox',{name:'已有分类'}),'料理实验');
 await edit.getByRole('button',{name:'添加验收项'}).click();await edit.getByRole('textbox',{name:'验收项 2'}).fill('模板新验收');await edit.getByRole('button',{name:'保存模板'}).click();
 await expect(edit).not.toBeVisible();await expect(library.getByText('第 2 / 4 页 · 23 项')).toBeVisible();expect(f.writes.at(-1)?.body).toMatchObject({category:'料理实验',acceptance:['原验收标准','模板新验收'],version:3});
 await library.getByLabel('搜索模板').fill('料理 · 模板 23');await expect(library.locator('article')).toHaveCount(1);
 await library.getByRole('button',{name:'删除模板 料理 · 模板 23'}).click();const remove=page.getByRole('dialog',{name:'删除任务模板'});await expect(remove.getByRole('button',{name:'取消'})).toBeFocused();await page.keyboard.press('Escape');await expect(library.locator('article')).toHaveCount(1);
 const make=page.getByRole('region',{name:'创建任务实例'});await expect(make.getByRole('combobox',{name:'选择模板'})).toBeVisible();
 await choose(make.getByRole('combobox',{name:'选择模板'}),'料理 · 模板 01');await choose(make.getByRole('combobox',{name:'标签'}),'料理准备');await choose(make.getByRole('combobox',{name:'重复规则'}),'每天');
 await date(make.getByRole('button',{name:/任务日期/}),'任务日期','2026-11-25');await make.getByRole('button',{name:/重复至/}).click();
 const until=page.getByRole('dialog',{name:'选择重复至'});await expect(until.locator('[data-day="2026-12-11"]')).toBeDisabled();await until.locator('[data-day="2026-12-01"]').click();
 await make.getByLabel('开始时间',{exact:true}).fill('07:37');await make.getByRole('button',{name:'创建重复任务'}).click();
 const batches=page.getByRole('region',{name:'重复任务批次'});await expect(batches.getByText('复用任务 1',{exact:true})).toBeVisible();expect(f.writes.at(-1)?.body).toMatchObject({task:{date:'2026-11-25',startTime:'07:37',tagId:'prep'},mode:'DAILY',until:'2026-12-01'});
 const original=batches.locator('article').filter({hasText:'周末备菜'}),stop=original.getByRole('button',{name:'停止未来任务'});
 expect(Math.abs((await stop.boundingBox())!.y+(await stop.boundingBox())!.height-(await original.getByRole('button',{name:/^停止自/}).boundingBox())!.y-(await original.getByRole('button',{name:/^停止自/}).boundingBox())!.height)).toBeLessThanOrEqual(1);
 await stop.click();const confirmation=page.getByRole('dialog',{name:'停止未来任务'});await expect(confirmation).toContainText('已完成和已跳过的记录会保留');await confirmation.getByRole('button',{name:'停止未来任务'}).click();await expect(stop).toBeDisabled();expect(f.writes.at(-1)?.body.from).toBe(start);
 await page.screenshot({path:info.outputPath('pc-plan-studio.png'),fullPage:true});
});

test('narrow PC fits and other platforms keep their original controls',async({page})=>{
 await setup(page);await page.setViewportSize({width:900,height:600});await navigate(page,'/plans/alpha');
 await expect(page.getByRole('heading',{name:'计划标签'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 await page.getByRole('button',{name:'添加标签'}).click();const sheet=page.getByRole('dialog',{name:'添加标签'});await expect(sheet.getByRole('button',{name:'保存标签'})).toBeVisible();
 const star=await page.context().newPage();await setup(star,{theme:'stars'});await navigate(star,'/plans/alpha');await expect(star.locator('.pc-plan')).toHaveCount(0);await expect(star.getByRole('region',{name:'计划标签'}).locator('.color-picker')).toBeVisible();await star.close();
 const phone=await page.context().newPage();await phone.setViewportSize({width:390,height:740});await setup(phone,{native:false});await navigate(phone,'/plans/alpha/studio',false);await expect(phone.locator('.pc-plan')).toHaveCount(0);await expect(phone.getByText('选择模板并创建任务')).toBeVisible();await phone.close();
});
