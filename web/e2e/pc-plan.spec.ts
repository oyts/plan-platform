import {expect,test,type Locator,type Page} from '@playwright/test';
import type {Milestone,Plan,RecurrenceBatch,Tag,Task,TaskTemplate} from '../src/types';
import {keepSheetOpenAcrossPointerMoves} from './sheet-backdrop-check';
import {rect,sameCenter} from './starbound-control-geometry';

test.use({serviceWorkers:'block'});

const start='2026-11-21', end='2026-12-10', server='http://127.0.0.1:43192';
const user={id:'pc-plan-fixture',email:'pc-plans@example.test',displayName:'周期计划合成验收',role:'USER',emailVerified:true};
type Request={path:string;query:string|null;method:string;body:string|null};
async function setup(page:Page,{native=true,theme='simple',many=false,batchCount=1,supportsRestDays=true,planSurfaces=false}={}){
 const plan:Plan={id:'alpha',name:'厨房实验室：一周备菜',description:'合成计划说明',startDate:start,endDate:end,archived:false,version:2,taskCount:1,completedCount:0,restDays:[7]};
 const secondPlan:Plan={...plan,id:'beta',name:'第二个合成计划',restDays:[2,4]};
 const tags:Tag[]=[{id:'total',name:'通用',color:'#7851AD',overall:true,version:1},{id:'prep',name:'料理准备',color:'#217A55',overall:false,version:2}];
 const tasks:Task[]=[{id:'task-1',planId:'alpha',tagId:'prep',tagName:'料理准备',tagColor:'#217A55',date:start,startTime:'09:17:25',endTime:'10:43:00',plannedMinutes:64,category:'料理实验',title:'练习备菜',description:'复用已有步骤',acceptance:['复核用量','记录做法'],resourceUrl:'',required:true,sortOrder:0,version:2,progress:{status:'PARTIAL',accumulatedSeconds:96,startedAt:null,completedAt:null,acceptanceChecks:[true,false],note:'保留计时',deferTo:null,skipReason:'',version:2}}];
 const templates:TaskTemplate[]=Array.from({length:23},(_,i)=>({id:`template-${i+1}`,name:`料理 · 模板 ${String(i+1).padStart(2,'0')}`,category:'模板练习',title:`复用任务 ${i+1}`,description:i===5?'需要查看完整的模板说明。'.repeat(20):'模板内容',acceptance:i===5?['明确验收一','明确验收二','明确验收三']:['原验收标准'],plannedMinutes:40,resourceUrl:'',required:true,version:3}));
 const milestones:Milestone[]=[{id:'mile-1',planId:'alpha',name:'第一次备菜',date:start,description:'两步验证后保存证据',acceptance:['写用量','写配方'],checks:[false,false],note:'',reviewedAt:null,version:1},{id:'mile-2',planId:'alpha',name:'第二次备菜',date:'2026-11-23',description:'复盘',acceptance:[],checks:[],note:'',reviewedAt:null,version:1}];
 const batches:RecurrenceBatch[]=[{recurrenceId:'batch-1',title:'周末备菜',category:'料理实验',firstDate:start,lastDate:'2026-11-29',taskCount:4,completedCount:1,openCount:3}];
 if(batchCount===0)batches.length=0;
 else for(let i=2;i<=batchCount;i++)batches.push({...batches[0],recurrenceId:`batch-${i}`,title:i===3?'很长的批次标题用于检查列宽和自然换行'.repeat(6):`补充批次 ${i}`,openCount:2});
 if(many){
  for(let i=2;i<=13;i++)tasks.push({...tasks[0],id:`task-${i}`,title:`批量合成任务 ${i}`,sortOrder:i});
  plan.taskCount=tasks.length;
  for(let i=3;i<=8;i++)milestones.push({...milestones[1],id:`mile-${i}`,name:`补充里程碑 ${i}`});
 }
 let hasPlan=true,failReadPath='';
 if(planSurfaces){tasks.push({...tasks[0],id:'task-completed',title:'已经收尾的验收',progress:{...tasks[0].progress,status:'COMPLETED'}});plan.taskCount=2;plan.completedCount=1;}
 const gates=new Map<string,Promise<void>>();
 const writes:{method:string;path:string;body:any}[]=[],reads:{path:string;query:URLSearchParams}[]=[];
 const preview={checksum:'synthetic-checksum',tasks:2,stages:0,tags:1,milestones:0,changes:[],protectedItems:[],warnings:[]};
 const routes=[{id:'route-a',name:'合成长期路线',version:2,paused:false,archived:false,deletedAt:null,total:2,completed:1}];
 const resultPage=(content:unknown[])=>({content,totalElements:content.length,totalPages:content.length?1:0,number:0,size:10});
 let failure='';const advance=<T extends {version:number}>(row:T,body:any)=>Object.assign(row,body,{version:row.version+1});
 async function respond(req:Request){
  const reply=(data:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const p=req.path;
  if(req.method==='GET'){
   reads.push({path:p,query:new URLSearchParams(req.query??'')});
   const gate=gates.get(p);if(gate)await gate;
   if(p===failReadPath){failReadPath='';return reply({message:'合成读取暂时失败。'},422);}
   if(p==='/api/auth/config')return reply({registrationEnabled:false,invitationEnabled:true,planRestDaysEnabled:supportsRestDays,todoEnabled:true,apiVersion:1});
   if(p==='/api/auth/me')return reply(user);
   if(p==='/api/plans')return reply(hasPlan?[plan,secondPlan].map(value=>supportsRestDays?value:{...value,restDays:undefined}):[]);
   if(p==='/api/plans/alpha/tags')return reply(tags);
   if(p==='/api/plans/alpha/tasks')return reply(tasks);
   if(p==='/api/templates')return reply(templates);
   if(p==='/api/plans/alpha/milestones')return reply(milestones);
   if(p==='/api/plans/alpha/recurrences')return reply(batches);
   if(p==='/api/plans/beta/recurrences')return reply([{...batches[0],recurrenceId:'batch-beta',title:'第二个计划批次',taskCount:2}]);
   if(p==='/api/plans/beta/tags')return reply([{id:'beta-tag',name:'第二个计划标签',color:'#123456',overall:false,version:1}]);
   if(p==='/api/organize/routes')return reply(resultPage(routes));
   if(p==='/api/mainlines/route-a/steps/page')return reply(resultPage([]));
   if(p==='/api/todos/page')return reply(resultPage([{id:'todo-a',title:'合成历史待办',note:'保留备注',dueDate:start,done:true}]));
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
  if(p==='/api/plans')return reply({...plan,...body},201);
  if(/^\/api\/organize\/(copy|batch)\/preview$/.test(p))return reply(preview);
  if(/^\/api\/organize\/(copy|batch)\/apply$/.test(p))return reply({id:'result-a',changed:2,kind:p.split('/')[3]});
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
  if(p.startsWith('/api/plans/alpha/recurrences/')&&p.endsWith('/stop')){const row=batches.find(item=>item.recurrenceId===p.split('/')[5]);if(!row)return reply({},404);const stoppedCount=row.openCount;row.openCount=0;return reply({stoppedCount});}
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
 if(native){
  await expect(page.getByRole('button',{name:`${user.displayName} · 退出`})).toBeVisible();
  await expect(page).not.toHaveURL(/#\/login/);
 }
 return {
   writes,reads,native,failNext:(path:string)=>{failure=path;},failRead:(path:string)=>{failReadPath=path;},emptyPlans:()=>{hasPlan=false;},
   changeFirstMilestone:()=>{advance(milestones[0],{acceptance:['新版验收'],checks:[false],note:'云端新版复盘'});},
   deferRead:(path:string)=>{let release!:()=>void;gates.set(path,new Promise<void>(resolve=>{release=resolve;}));return ()=>{gates.delete(path);release();};},
 };
}
async function navigate(page:Page,path:string,native=true){if(native)await page.evaluate(path=>{location.hash=path;},path);else await page.goto(path);}
async function choose(trigger:Locator,option:string){await trigger.click();await trigger.page().getByRole('listbox').getByRole('option',{name:option,exact:true}).click();}
async function date(trigger:Locator,label:string,value:string){await trigger.click();const dialog=trigger.page().getByRole('dialog',{name:`选择${label}`});await dialog.locator(`[data-day="${value}"]`).click();}

test('Starbound plan surfaces preserve list navigation, business colors and task filters',async({page},info)=>{
 await setup(page,{theme:'stars',planSurfaces:true});await navigate(page,'/plans');
 const list=page.locator('.plans-page.pc-plan--star'),card=list.getByRole('link',{name:/厨房实验室/});
 await expect(card.locator('.plan-progress')).toHaveText('1/2');
 await expect(card.locator('.plan-progress b')).toHaveAttribute('style',/50%/);
 await expect(card.locator('.plan-progress b')).toHaveCSS('background-image',/linear-gradient/);
 await card.hover();await expect(card).toHaveCSS('background-color','rgb(238, 229, 248)');
 await page.screenshot({path:info.outputPath('star-plan-list-wide.png')});
 await card.press('Enter');
 const detail=page.locator('.plan-detail-page.pc-plan--star');
 await expect(detail.getByRole('heading',{name:/厨房实验室/})).toBeVisible();
 const label=detail.getByRole('region',{name:'计划标签'}).locator('.plan-tag-pill').filter({hasText:'料理准备'});
 await expect(label.locator('i')).toHaveCSS('background-color','rgb(33, 122, 85)');
 const partial=detail.locator('.task-row').filter({hasText:'练习备菜'}),done=detail.locator('.task-row').filter({hasText:'已经收尾的验收'});
 await expect(partial.locator('.task-state strong')).toHaveCSS('color','rgb(118, 81, 23)');
 await expect(done.locator('.task-state strong')).toHaveCSS('color','rgb(37, 100, 81)');
 await page.setViewportSize({width:410,height:800});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const filter=detail.getByRole('combobox',{name:'任务状态'});
 await filter.press('Enter');
 const opts=detail.getByRole('listbox',{name:'任务状态'});
 await expect(opts.getByRole('option',{name:'全部任务'})).toHaveAttribute('aria-selected','true');
 await filter.press('End');await filter.press('Enter');
 await expect(filter).toHaveText('已完成');await expect(done).toBeVisible();await expect(partial).toHaveCount(0);
 await page.screenshot({path:info.outputPath('star-plan-detail-narrow.png')});
});

for(const [native,theme] of [[true,'simple'],[false,'stars']] as const) test(`Plan surfaces respect the theme on ${native?'Windows simple':'Starbound Web'}`,async({page})=>{
 await setup(page,{native,theme,planSurfaces:true});await navigate(page,'/plans',native);
 const card=page.getByRole('link',{name:/厨房实验室/});
 await expect(card.locator('.plan-progress')).toHaveText('1/2');
 await expect(card.locator('.plan-progress b')).toHaveCSS('background-image',theme==='stars'?/linear-gradient/:'none');
 await card.click();await expect(page.getByRole('heading',{name:/厨房实验室/})).toBeVisible();
 await expect(page.locator('.pc-plan--star')).toHaveCount(theme==='stars'?1:0);
});

test('PC plan list, toolbar and label editor stay aligned and save the five-color palette only on success',async({page},info)=>{
 const f=await setup(page);await navigate(page,'/plans');
 const organize=page.getByRole('link',{name:'复制与批量调整'});await expect(organize).toHaveCSS('text-decoration-line','none');await expect(organize).toHaveCSS('align-items','center');await expect(organize).toHaveCSS('justify-content','center');
 await expect(page.getByRole('link',{name:/厨房实验室/}).locator('.plan-date-range')).toContainText('至');await page.getByRole('link',{name:/厨房实验室/}).click();
 const toolbar=page.getByRole('navigation',{name:'计划操作'});await expect(toolbar.getByRole('link',{name:/AI 调整/})).toHaveAttribute('href',/#\/ai\?mode=PLAN&target=alpha/);
 await expect(toolbar.getByRole('link',{name:'阶段与模板'})).toHaveCSS('text-decoration-line','none');
 const tags=page.getByRole('region',{name:'计划标签'});await expect(tags.locator('.plan-tag-pill')).toHaveCount(2);
 const before=await tags.boundingBox();await tags.getByRole('button',{name:'编辑标签 料理准备'}).click();
 const sheet=page.getByRole('dialog',{name:'编辑标签'});await expect(sheet.getByLabel('标签名称')).toHaveValue('料理准备');
 const swatches=sheet.getByRole('group',{name:'五个常用颜色'}).getByRole('button');await expect(swatches).toHaveCount(5);
 const basics=sheet.getByRole('group',{name:'基础颜色'}).getByRole('button');await expect(basics).toHaveCount(12);
 const preview=sheet.getByRole('group',{name:'标签预览'});
 await sheet.getByLabel('标签名称').fill('修改中的标签');await expect(preview).toContainText('修改中的标签');
 await sheet.getByRole('group',{name:'基础颜色'}).getByRole('button',{name:'使用 #006C67'}).click();await expect(preview.locator('.plan-tag-pill')).toHaveAttribute('style',/--.*#006C67/i);
 const panel=(await sheet.boundingBox())!,inside={clientX:panel.x+8,clientY:panel.y+panel.height/2};
 await page.mouse.click(inside.clientX,inside.clientY);await expect(sheet).toBeVisible();
 // Exercise dialog-retargeted input even when the current CSS covers the dialog with content.
 await sheet.dispatchEvent('pointerdown',inside);await sheet.dispatchEvent('click',inside);
 await expect(sheet).toBeVisible();await expect(preview).toContainText('修改中的标签');
 const heights=await swatches.evaluateAll(items=>items.map(el=>el.getBoundingClientRect().top));expect(new Set(heights).size).toBe(1);expect((await tags.boundingBox())?.height).toBe(before?.height);
 await sheet.getByLabel('HEX',{exact:true}).fill('#112233');await sheet.getByRole('button',{name:'取消',exact:true}).click();expect(f.writes).toHaveLength(0);
 await tags.getByRole('button',{name:'添加标签'}).click();const add=page.getByRole('dialog',{name:'添加标签'});
 await add.getByRole('button',{name:'保存标签'}).click();await expect(add.getByRole('alert')).toHaveText('请输入标签名称。');await expect(add.getByLabel('标签名称')).toBeFocused();
 await add.getByLabel('标签名称').fill('试验色');await add.getByLabel('HEX',{exact:true}).fill('#12345Z');await expect(add.getByRole('button',{name:'保存标签'})).toBeDisabled();
 await add.getByLabel('HEX',{exact:true}).fill('#112233');f.failNext('/api/plans/alpha/tags');
 await add.getByRole('button',{name:'保存标签'}).click();await expect(add.getByRole('alert')).toHaveText('合成验收：服务器暂未保存。');await expect(add.getByLabel('HEX',{exact:true})).toHaveValue('#112233');await expect(add.getByRole('group',{name:'五个常用颜色'}).getByRole('button',{name:'使用 #002FA7'})).toBeVisible();
 await page.screenshot({path:info.outputPath('pc-plan-tag-editor.png')});
 await add.getByRole('button',{name:'保存标签'}).click();await expect(add).not.toBeVisible();await expect(tags.getByText('试验色')).toBeVisible();
 await page.reload();await tags.getByRole('button',{name:'编辑标签 试验色'}).click();await expect(sheet.getByRole('button',{name:'使用 #112233'})).toBeVisible();await page.keyboard.press('Escape');
 await tags.getByRole('button',{name:'编辑标签 试验色'}).click();await page.mouse.click(10,120);await expect(sheet).not.toBeVisible();
 await tags.getByRole('button',{name:'删除标签 料理准备'}).click();const confirm=page.getByRole('dialog',{name:'移除标签'});await expect(confirm.getByRole('button',{name:'取消'})).toBeFocused();await page.keyboard.press('Escape');
 expect(f.writes.filter(w=>w.method==='DELETE')).toHaveLength(0);
 await tags.getByRole('button',{name:'删除标签 料理准备'}).click();await confirm.getByRole('button',{name:'移除标签'}).click();await expect(confirm.getByRole('alert')).toContainText('仍被任务使用');await confirm.getByRole('button',{name:'取消'}).click();await expect(tags.getByText('料理准备')).toBeVisible();
});

test('sheet backdrop: new plan and task keep drafts through blank clicks and both drag directions',async({page},info)=>{
 await page.setViewportSize({width:1282,height:891});
 const f=await setup(page);await navigate(page,'/plans');
 const trigger=page.getByRole('button',{name:'新建计划',exact:true});
 await trigger.click();
 const plan=page.getByRole('dialog',{name:'新建计划',exact:true});
 const name=plan.getByLabel('计划名称');await name.fill('合成计划草稿');
 const backdrop=await keepSheetOpenAcrossPointerMoves(page,plan);await expect(name).toHaveValue('合成计划草稿');
 await page.screenshot({path:info.outputPath('plan-sheet-blank-keeps-draft.png')});
 await page.mouse.click(backdrop.x,backdrop.y);await expect(plan).toBeHidden();
 await trigger.click();await page.keyboard.press('Escape');await expect(plan).toBeHidden();
 await navigate(page,'/plans/alpha');
 const add=page.getByRole('button',{name:'添加任务',exact:true});await add.click();
 const task=page.getByRole('dialog',{name:'添加任务',exact:true});
 const title=task.getByLabel('任务标题');await title.fill('合成任务草稿');
 await keepSheetOpenAcrossPointerMoves(page,task);await expect(title).toHaveValue('合成任务草稿');
 await task.getByRole('button',{name:'关闭面板',exact:true}).click();await expect(task).toBeHidden();
 expect(f.writes.filter(write=>write.method==='POST')).toHaveLength(0);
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
 await sheet.getByRole('textbox',{name:'开始时间',exact:true}).fill('09:17');await sheet.getByRole('button',{name:'选择结束时间',exact:true}).click();
 const time=page.getByRole('dialog',{name:'结束时间',exact:true});
 await expect(time.locator('.star-time-head,.star-time-mark')).toHaveCount(0);
 await expect(time.getByRole('spinbutton',{name:'小时'})).toHaveAttribute('aria-valuetext','10');
 const minuteWheel=time.getByRole('spinbutton',{name:'分钟'});await minuteWheel.press('End');
 for(let step=0;step<4;step++)await minuteWheel.press('PageUp');
 await minuteWheel.press('ArrowUp');await minuteWheel.press('ArrowUp');
 await expect(time.getByText('10:37',{exact:true})).toBeVisible();await page.screenshot({path:info.outputPath('pc-plan-time-picker.png')});await time.getByRole('button',{name:'应用时间'}).click();
 await choose(sheet.getByRole('combobox',{name:'标签',exact:true}),'料理准备');await date(sheet.getByRole('button',{name:/^日期/}),'日期','2026-11-25');
 await sheet.getByRole('button',{name:'添加验收项'}).click();
 const check=sheet.getByRole('textbox',{name:'验收项 2'});await expect(check).toBeFocused();const initialHeight=(await check.boundingBox())!.height;
 await check.fill('一条可独立复查的验收项\n第二行是相同验收项的补充'.repeat(10));
 await expect(check).toHaveCSS('resize','none');expect((await check.boundingBox())!.height).toBeGreaterThan(initialHeight);
 expect(await check.evaluate(node=>node.scrollHeight>node.clientHeight)).toBeTruthy();
 await check.fill('可独立复查');await sheet.getByRole('button',{name:'移除验收项 1'}).click();await expect(sheet.getByRole('textbox',{name:'验收项 1'})).toHaveValue('可独立复查');await expect(sheet.getByRole('textbox',{name:'验收项 1'})).toBeFocused();
 await page.screenshot({path:info.outputPath('pc-plan-task-editor.png')});
 await sheet.getByRole('button',{name:'保存任务'}).click();await expect(sheet).not.toBeVisible();expect(f.writes.at(-1)?.body).toMatchObject({date:'2026-11-25',startTime:'09:17',endTime:'10:37',category:'料理实验',tagId:'prep',acceptance:['可独立复查']});
 const newRow=page.locator('.task-row').filter({hasText:'新验收任务'});await expect(newRow.locator('.plan-tag-pill')).toHaveText('料理准备');
 await newRow.getByRole('button',{name:'编辑'}).click();const edit=page.getByRole('dialog',{name:'编辑任务'});await expect(edit.getByRole('textbox',{name:'开始时间',exact:true})).toHaveValue('09:17');
 await edit.getByLabel('分类',{exact:true}).fill('自定义新类');await edit.getByRole('button',{name:'保存修改'}).click();await expect(edit).not.toBeVisible();expect(f.writes.at(-1)?.body).toMatchObject({category:'自定义新类',version:1});
 await page.locator('.task-row').filter({hasText:'练习备菜'}).getByRole('button',{name:'编辑'}).click();
 const input=edit.getByRole('textbox',{name:'开始时间',exact:true}), trigger=edit.getByRole('button',{name:'选择开始时间',exact:true});
 await expect(input).toHaveValue('09:17');await trigger.focus();await page.keyboard.press('Enter');
 const startPicker=page.getByRole('dialog',{name:'开始时间',exact:true});
 await expect(startPicker.getByRole('spinbutton',{name:'小时'})).toBeFocused();await page.keyboard.press('ArrowUp');await page.keyboard.press('Tab');await page.keyboard.press('ArrowDown');
 await expect(startPicker.getByText('08:18',{exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(input).toHaveValue('09:17');await expect(edit).toBeVisible();await expect(trigger).toBeFocused();
 await trigger.click();await startPicker.getByRole('button',{name:'07:00',exact:true}).click();await startPicker.getByRole('button',{name:'应用时间'}).click();await expect(input).toHaveValue('07:00');await page.keyboard.press('Escape');
 await newRow.getByRole('button',{name:'删除'}).click();const remove=page.getByRole('dialog',{name:'将任务移入回收站'});await expect(remove).toContainText('新验收任务');await remove.getByRole('button',{name:'移入回收站'}).click();await expect(newRow).toHaveCount(0);
});

test('Starbound Windows plan time keeps minute precision, cyclic wheels and focus',async({page},info)=>{
 const f=await setup(page,{theme:'stars'});await page.setViewportSize({width:410,height:680});await navigate(page,'/plans/alpha');
 await page.locator('.task-row').filter({hasText:'练习备菜'}).getByRole('button',{name:'编辑'}).click();
 const editor=page.getByRole('dialog',{name:'编辑任务'}),input=editor.getByRole('textbox',{name:'开始时间',exact:true}),trigger=editor.getByRole('button',{name:'选择开始时间',exact:true});
 await trigger.press('Enter');
 const dialog=page.getByRole('dialog',{name:'开始时间',exact:true}),hours=dialog.getByRole('spinbutton',{name:'小时'}),minutes=dialog.getByRole('spinbutton',{name:'分钟'});
 await expect(dialog.locator('.star-time-head')).toHaveCSS('background-image',/linear-gradient/);
 await expect(dialog.locator('.star-time-mark[aria-hidden=true]')).toHaveCount(2);
 await expect(hours).toBeFocused();
 await expect(hours).toHaveAttribute('aria-valuetext','09');await expect(minutes).toHaveAttribute('aria-valuetext','17');
 await expect(dialog.locator('.time-column').first().locator('.cycle-time-band')).toHaveCSS('background-color','rgb(250, 233, 235)');
 await expect(dialog.locator('.time-column').last().locator('.cycle-time-band')).toHaveCSS('background-color','rgb(231, 239, 253)');
 await page.keyboard.press('ArrowUp');await page.keyboard.press('Tab');await page.keyboard.press('ArrowDown');
 await expect(dialog.locator('.time-preview')).toHaveText('08:18');
 await dialog.screenshot({path:info.outputPath('starbound-time-narrow.png')});
 await page.keyboard.press('Escape');await expect(input).toHaveValue('09:17');await expect(trigger).toBeFocused();
 await trigger.click();await dialog.getByRole('button',{name:'07:00'}).click();await dialog.getByRole('button',{name:'应用时间'}).click();
 await expect(input).toHaveValue('07:00');await expect(trigger).toBeFocused();expect(f.writes).toHaveLength(0);
});

for(const native of [true,false]) test(`Starbound plan date preserves required ISO selection on ${native?'Windows':'Web'}`,async({page},info)=>{
 await page.clock.setFixedTime(new Date(start+'T12:00:00'));
 const f=await setup(page,{theme:'stars',native});
 await page.setViewportSize({width:410,height:700});
 await navigate(page,'/plans/alpha',native);
 await page.locator('.task-row').filter({hasText:'练习备菜'}).getByRole('button',{name:'编辑'}).click();
 const editor=page.getByRole('dialog',{name:'编辑任务'}),opener=editor.getByRole('button',{name:/^日期/});
 await opener.press('ArrowDown');
 const dialog=page.getByRole('dialog',{name:'选择日期'}),day=(iso:string)=>dialog.locator(`[data-day="${iso}"]`);
 await expect(dialog.getByText(`可选范围：${start} 至 ${end}。`)).toBeVisible();
 await expect(dialog.getByRole('button',{name:'清除选择'})).toHaveCount(0);
 await expect(dialog.locator('.star-date-mark')).toHaveCount(1);
 await expect(dialog.locator('header')).toHaveCSS('background-image',/linear-gradient/);
 await expect(day(start)).toBeFocused();
 await expect(day(start)).toHaveAttribute('aria-current','date');
 await expect(day(start).locator('..')).toHaveAttribute('aria-selected','true');
 await expect(day('2026-11-20')).toBeDisabled();
 if(native){
  await expect(dialog.getByRole('heading',{name:'选择日期'})).toBeVisible();
  await expect(day(start)).toHaveCSS('background-color','rgb(99, 64, 154)');
  await expect(day(start)).toHaveCSS('border-top-color','rgb(175, 70, 81)');
  await expect(day(start)).toHaveCSS('outline-color','rgb(37, 87, 189)');
  expect(await day(start).evaluate(el=>getComputedStyle(el,'::after').backgroundColor)).toBe('rgb(255, 255, 255)');
  await dialog.screenshot({path:info.outputPath('starbound-plan-date-410.png')});
 }
 await page.keyboard.press('PageDown');await expect(day(end)).toBeFocused();
 await expect(dialog.getByRole('button',{name:'下个月'})).toBeDisabled();
 await expect(day('2026-12-11')).toBeDisabled();
 await page.keyboard.press('Escape');await expect(opener).toBeFocused();await expect(opener).toHaveText(start);
 await opener.press('ArrowDown');await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
 await expect(opener).toHaveText('2026-11-22');await expect(dialog).not.toBeVisible();
 expect(f.writes).toHaveLength(0);
 await editor.getByRole('button',{name:'保存修改'}).click();
 await expect(editor).not.toBeVisible();expect(f.writes.at(-1)?.body).toMatchObject({date:'2026-11-22'});
});

for(const [native,theme] of [[true,'stars'],[true,'simple'],[false,'stars']] as const) test(`Starbound select plan filter ${native?'Windows':'Web'} ${theme}`,async({page})=>{
 await setup(page,{native,theme});await navigate(page,'/plans/alpha',native);
 const select=page.getByRole('combobox',{name:'任务状态'}),list=page.getByRole('listbox',{name:'任务状态'}),star=theme==='stars';
 await select.press('ArrowDown');
 const selected=list.getByRole('option',{name:'全部任务'}),last=list.getByRole('option',{name:'已完成'});
 await expect(selected).toHaveAttribute('aria-selected','true');await expect(select).toBeFocused();
 await expect(select.locator('svg')).toHaveCSS('width',star?'18px':'16px');
 expect(await list.evaluate(el=>getComputedStyle(el,'::before').backgroundImage)).toMatch(star?/linear-gradient/:/^none$/);
 await select.press('End');
 await expect(select).toHaveAttribute('aria-activedescendant',(await last.getAttribute('id'))!);
 await expect(last).toHaveAttribute('aria-selected','false');
 if(star)await expect(last).toHaveCSS('background-color','rgb(238, 230, 250)');
 await select.press('Escape');await expect(list).toBeHidden();
 await expect(select).toHaveText('全部任务');await expect(select).toBeFocused();
 await select.press('End');await select.press('Enter');
 await expect(select).toHaveText('已完成');await expect(page.getByText(/没有匹配的任务/)).toBeVisible();
});

for(const theme of ['stars','simple']) test(`Starbound fields plan task ${theme}`,async({page},info)=>{
 const f=await setup(page,{theme});await page.setViewportSize({width:410,height:700});await navigate(page,'/plans/alpha');
 await page.locator('.task-row').filter({hasText:'练习备菜'}).getByRole('button',{name:'编辑'}).click();
 const editor=page.getByRole('dialog',{name:'编辑任务'}),title=editor.getByRole('textbox',{name:'任务标题'}),note=editor.getByRole('textbox',{name:'任务内容'});
 await expect(title).toHaveValue('练习备菜');await expect(note).toHaveValue('复用已有步骤');
 await expect(title).toHaveAttribute('maxlength','180');await expect(title).toHaveAttribute('required','');
 await expect(note).toHaveAttribute('maxlength','2000');await expect(note).toHaveCSS('resize','none');
 const hasTrack=await title.evaluate(el=>el.parentElement!.classList.contains('starbound-field'));expect(hasTrack).toBe(theme==='stars');
 if(theme==='stars'){await expect(title).toHaveCSS('border-top-color','rgb(188, 170, 207)');await expect(note).toHaveCSS('background-color','rgb(255, 255, 255)');}
 await note.fill('短说明');const small=(await note.boundingBox())!.height;
 await note.press('End');await note.press('Enter');await page.keyboard.insertText('次行验收');
 await expect(note).toHaveValue('短说明\n次行验收');
 if(theme==='stars')await expect(note).toHaveCSS('outline-color','rgb(40, 87, 181)');
 await note.fill('复查细节\n'.repeat(65));expect((await note.boundingBox())!.height).toBeGreaterThan(small);
 expect(await note.evaluate(el=>el.clientHeight<=230&&el.scrollHeight>el.clientHeight)).toBe(true);
 await note.fill('保留键入结果');expect((await note.boundingBox())!.height).toBe(small);
 if(theme==='stars')await note.screenshot({path:info.outputPath('starbound-plan-note-410.png')});
 await editor.getByRole('button',{name:'保存修改'}).click();await expect(editor).not.toBeVisible();
 expect(f.writes.at(-1)?.body).toMatchObject({title:'练习备菜',description:'保留键入结果'});
});

test('Starbound alignment keeps task checklist actions next to the first line',async({page},info)=>{
 await setup(page,{theme:'stars'});await navigate(page,'/plans/alpha');
 const search=await rect(page.getByRole('searchbox',{name:'搜索任务'}));
 const status=await rect(page.getByRole('combobox',{name:'任务状态'}));
 expect(Math.abs(search.y+search.height-status.y-status.height)).toBeLessThanOrEqual(1);
 await page.getByRole('button',{name:'添加任务'}).click();
 const editor=page.getByRole('dialog',{name:'添加任务'});
 const field=editor.getByRole('textbox',{name:'验收项 1',exact:true}),remove=editor.getByRole('button',{name:'移除验收项 1',exact:true});
 for(const width of [1280,410]){
  await page.setViewportSize({width,height:820});await field.fill('阅读并写下要点');await sameCenter(field,remove);
  const short=await rect(field),shortAction=await rect(remove);
  expect(Math.abs(short.y-shortAction.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(short.y+short.height-shortAction.y-shortAction.height)).toBeLessThanOrEqual(1);
  await editor.locator('.plan-checklist').screenshot({path:info.outputPath(`starbound-checklist-short-${width}.png`)});
  await field.fill('第二段可以完整显示\n'.repeat(8));
  const long=await rect(field),longAction=await rect(remove);
  expect(long.height).toBeGreaterThan(short.height);expect(Math.abs((longAction.y-long.y)-(shortAction.y-short.y))).toBeLessThanOrEqual(1);
  expect(Math.abs(longAction.height-shortAction.height)).toBeLessThanOrEqual(1);
 }
 await editor.locator('.plan-checklist').screenshot({path:info.outputPath('starbound-checklist-410.png')});
 await editor.getByRole('button',{name:'添加验收项'}).click();
 await expect(editor.getByRole('textbox',{name:'验收项 2'})).toBeFocused();
 await field.press('Tab');await expect(remove).toBeFocused();
 await remove.press('Enter');await expect(editor.getByRole('textbox',{name:'验收项 1'})).toBeFocused();
});

test('Starbound alignment reaches milestones and preserves the other task checklist branches',async({page,browser})=>{
 await setup(page,{theme:'stars'});await navigate(page,'/plans/alpha/studio');
 await page.getByRole('button',{name:'新增里程碑'}).click();
 const editor=page.getByRole('dialog',{name:'新增里程碑'});await editor.getByRole('button',{name:'添加验收项'}).click();
 await sameCenter(editor.getByRole('textbox',{name:'验收项 1'}),editor.getByRole('button',{name:'移除验收项 1'}));
 for(const [native,theme] of [[true,'simple'],[false,'stars']] as const){
  const other=await browser.newPage();
  try{
   await setup(other,{native,theme});await navigate(other,'/plans/alpha',native);
   await other.getByRole('button',{name:'添加任务'}).click();
   await expect(other.getByRole('dialog',{name:'添加任务'}).locator('.plan-checklist--star')).toHaveCount(theme==='stars'?1:0);
  }finally{await other.close();}
 }
});

test('PC studio edits milestones and paginated templates in place, then creates and stops repeats',async({page},info)=>{
 const f=await setup(page);await navigate(page,'/plans/alpha/studio');
 const headings=page.getByRole('heading',{name:'厨房实验室：一周备菜'});await expect(headings).toBeVisible();
 const milestone=page.getByRole('region',{name:'阶段里程碑'});
 expect(Math.abs((await headings.boundingBox())!.x-(await milestone.boundingBox())!.x)).toBeLessThanOrEqual(2);
 const first=milestone.locator('article').first(),second=milestone.locator('article').nth(1);
 await expect(milestone.getByRole('button',{name:'紧凑列表'})).toHaveAttribute('aria-pressed','true');
 await first.getByRole('button',{name:'展开 第一次备菜'}).click();await second.getByRole('button',{name:'展开 第二次备菜'}).click();
 await second.getByLabel('复盘备注').fill('其他未保存备注');await first.getByRole('checkbox').first().check();await first.getByLabel('复盘备注').fill('一条可核实的证据');
 await expect(first.getByText('保存此里程碑的验收勾选和复盘备注。')).toBeVisible();await first.getByRole('button',{name:'保存',exact:true}).click();
 await expect(page.getByText('已保存「第一次备菜」的验收与复盘。')).toBeVisible();await expect(second.getByLabel('复盘备注')).toHaveValue('其他未保存备注');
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
 await expect(library.locator('.pagination-bar')).toHaveText('1 项');await expect(library.getByRole('button',{name:'下一页'})).toHaveCount(0);
 await library.getByRole('button',{name:'删除模板 料理 · 模板 23'}).click();const remove=page.getByRole('dialog',{name:'删除任务模板'});await expect(remove.getByRole('button',{name:'取消'})).toBeFocused();await page.keyboard.press('Escape');await expect(library.locator('article')).toHaveCount(1);
 const make=page.getByRole('region',{name:'创建任务实例'});await expect(make.getByRole('combobox',{name:'选择模板'})).toBeVisible();
 await choose(make.getByRole('combobox',{name:'选择模板'}),'料理 · 模板 01');await choose(make.getByRole('combobox',{name:'标签'}),'料理准备');await choose(make.getByRole('combobox',{name:'重复规则'}),'每天');
 await date(make.getByRole('button',{name:/任务日期/}),'任务日期','2026-11-25');await make.getByRole('button',{name:/重复至/}).click();
 const until=page.getByRole('dialog',{name:'选择重复至'});await expect(until.locator('[data-day="2026-12-11"]')).toBeDisabled();await until.locator('[data-day="2026-12-01"]').click();
 await make.getByRole('textbox',{name:'开始时间',exact:true}).fill('07:37');await make.getByRole('button',{name:'创建重复任务'}).click();
 const batches=page.getByRole('region',{name:'重复任务批次'});await expect(batches.getByText('复用任务 1',{exact:true})).toBeVisible();expect(f.writes.at(-1)?.body).toMatchObject({task:{date:'2026-11-25',startTime:'07:37',tagId:'prep'},mode:'DAILY',until:'2026-12-01'});
 const makeBox=(await make.boundingBox())!,batchBox=(await batches.boundingBox())!,libraryBox=(await library.boundingBox())!;
 expect(batches.locator('.pc-batch-toggle')).toHaveCount(2);
 expect(Math.abs(libraryBox.x-batchBox.x)).toBeLessThanOrEqual(1);expect(batchBox.width).toBeGreaterThan(makeBox.width);expect(batchBox.y).toBeGreaterThan(Math.max(makeBox.y+makeBox.height,libraryBox.y+libraryBox.height));
 const original=batches.locator('article').filter({hasText:'周末备菜'}),stop=original.getByRole('button',{name:'停止未来任务'});
 await original.getByRole('button',{name:'展开 周末备菜'}).click();
 expect(Math.abs((await stop.boundingBox())!.y+(await stop.boundingBox())!.height-(await original.getByRole('button',{name:/^停止自/}).boundingBox())!.y-(await original.getByRole('button',{name:/^停止自/}).boundingBox())!.height)).toBeLessThanOrEqual(1);
 await stop.click();const confirmation=page.getByRole('dialog',{name:'停止未来任务'});await expect(confirmation).toContainText('已完成和已跳过的记录会保留');await confirmation.getByRole('button',{name:'停止未来任务'}).click();await expect(original.getByText('此批次没有可停止的未来任务。')).toBeVisible();expect(f.writes.at(-1)?.body.from).toBe(start);
 await page.screenshot({path:info.outputPath('pc-plan-studio.png'),fullPage:true});
});

test('initial list, studio and detail distinguish loading, failure and successful results',async({page})=>{
 const f=await setup(page);
 let resume=f.deferRead('/api/plans');f.failRead('/api/plans');await navigate(page,'/plans');
 await expect(page.getByRole('status').filter({hasText:'正在读取计划'})).toBeVisible();await expect(page.getByText('0 项',{exact:true})).toHaveCount(0);await expect(page.locator('.plans-empty, .plans-page .empty')).toHaveCount(0);
 resume();await expect(page.getByRole('alert')).toContainText('计划读取失败');await expect(page.locator('.plans-empty, .plans-page .empty')).toHaveCount(0);
 f.emptyPlans();await page.getByRole('button',{name:'重试读取'}).click();await expect(page.getByText('0 项',{exact:true})).toBeVisible();await expect(page.locator('.plans-empty, .plans-page .empty')).toBeVisible();
 const detail=await page.context().newPage(),data=await setup(detail);
 resume=data.deferRead('/api/plans/alpha/tasks');await navigate(detail,'/plans/alpha');
 await expect(detail.getByRole('heading',{name:'读取计划中…'})).toBeVisible();await expect(detail.getByText(/0 项任务/)).toHaveCount(0);
 resume();await expect(detail.locator('.plan-date-range')).toContainText('1 项任务');
 resume=data.deferRead('/api/plans/alpha/milestones');data.failRead('/api/plans/alpha/milestones');await navigate(detail,'/plans/alpha/studio');
 await expect(detail.getByText('正在读取计划工作台…',{exact:true})).toBeVisible();await expect(detail.getByRole('heading',{name:'阶段里程碑'})).toHaveCount(0);
 resume();await expect(detail.getByRole('alert')).toContainText('工作台读取失败');await expect(detail.getByText(/尚无里程碑/)).toHaveCount(0);
 await detail.getByRole('button',{name:'重试读取'}).click();await expect(detail.getByRole('heading',{name:'第一次备菜'})).toBeVisible();await detail.close();
});

test('dense view paginates milestones and tasks and keeps draft checks and versions across refresh',async({page},info)=>{
 const data=await setup(page,{many:true});await navigate(page,'/plans/alpha/studio');
 const region=page.getByRole('region',{name:'阶段里程碑'}),first=region.getByRole('article').filter({hasText:'第一次备菜'});
 await expect(region.getByRole('article')).toHaveCount(6);await expect(first.getByLabel('复盘备注')).not.toBeVisible();
 await first.getByRole('button',{name:'展开 第一次备菜'}).click();await first.getByRole('checkbox').first().check();await first.getByLabel('复盘备注').fill('保留这份未提交草稿');
 await region.getByRole('button',{name:'卡片'}).click();await expect(first.getByLabel('复盘备注')).toHaveValue('保留这份未提交草稿');
 await region.getByRole('button',{name:'下一页'}).click();await expect(region.getByRole('article')).toHaveCount(2);await expect(region.getByRole('heading',{name:'补充里程碑 8'})).toBeVisible();
 await region.getByRole('button',{name:'上一页'}).click();await region.getByRole('button',{name:'紧凑列表'}).click();
 let resume=data.deferRead('/api/plans/alpha/milestones');data.failRead('/api/plans/alpha/milestones');
 await page.getByRole('button',{name:'刷新工作台'}).click();await expect(page.getByText('正在刷新计划工作台…',{exact:true})).toBeVisible();await expect(first.getByLabel('复盘备注')).toHaveValue('保留这份未提交草稿');resume();
 await expect(page.getByRole('alert')).toContainText('草稿未清除');await expect(first.getByRole('checkbox').first()).toBeChecked();
 data.changeFirstMilestone();await page.getByRole('button',{name:'重试读取'}).click();
 await expect(first.getByText(/草稿仍基于原版本/)).toBeVisible();await expect(first.getByRole('button',{name:'保存',exact:true})).toBeDisabled();await expect(first.getByLabel('复盘备注')).toHaveValue('保留这份未提交草稿');expect(data.writes).toHaveLength(0);
 await page.screenshot({path:info.outputPath('pc-plan-compact-draft.png'),fullPage:true});
 await first.getByRole('button',{name:'查看最新版本'}).click();const confirm=page.getByRole('dialog',{name:'放弃此条草稿？'});await confirm.getByRole('button',{name:'读取最新'}).click();await expect(first.getByLabel('复盘备注')).toHaveValue('云端新版复盘');
 await navigate(page,'/plans/alpha');const pager=page.getByLabel('任务分页');
 await expect(page.locator('.task-row')).toHaveCount(6);await pager.getByRole('button',{name:'下一页'}).click();await expect(page.locator('.task-row')).toHaveCount(6);
 await pager.getByRole('button',{name:'下一页'}).click();await expect(page.locator('.task-row')).toHaveCount(1);await expect(page.getByRole('heading',{name:'批量合成任务 13'})).toBeVisible();
 await page.getByLabel('搜索任务').fill('练习备菜');await expect(page.locator('.task-row')).toHaveCount(1);await expect(pager).toHaveText('1 项');
 await expect(pager.getByRole('button',{name:'下一页'})).toHaveCount(0);
});

test('new PC plan groups the total label and aligns weekdays; only successful creation remembers color',async({page},info)=>{
 const f=await setup(page);await navigate(page,'/plans');await page.getByRole('button',{name:'新建计划',exact:true}).click();
 const sheet=page.getByRole('dialog',{name:'新建计划'}),week=sheet.getByRole('group',{name:'每周休息日'});
 const weekdays=week.getByRole('checkbox');await expect(weekdays).toHaveCount(7);
 await expect(weekdays.first()).toHaveAccessibleName('星期一');await expect(weekdays.last()).toHaveAccessibleName('星期日');
 const boxes=await weekdays.evaluateAll(items=>items.map(el=>el.parentElement!.getBoundingClientRect().toJSON() as {top:number;width:number;left:number}));
 expect(new Set(boxes.map(r=>r.top)).size).toBe(1);expect(Math.max(...boxes.map(x=>x.width))-Math.min(...boxes.map(x=>x.width))).toBeLessThanOrEqual(1);
 await week.getByRole('checkbox',{name:'星期三'}).check();await week.getByRole('checkbox',{name:'星期日'}).check();
 const group=sheet.getByRole('group',{name:'总标签设置'});await expect(group.getByLabel('总标签名称')).toHaveValue('总计');await expect(group.getByLabel('HEX',{exact:true})).toHaveValue('#002FA7');
 expect((await group.getByLabel('总标签名称').boundingBox())!.y).toBeLessThan((await group.getByLabel('HEX',{exact:true}).boundingBox())!.y);
 await sheet.getByLabel('计划名称').fill('新建计划合成验收');await group.getByLabel('总标签名称').fill('合成总览');
 await group.getByLabel('HEX',{exact:true}).fill('#00000Q');await expect(sheet.getByRole('button',{name:'保存计划'})).toBeDisabled();
 await group.getByLabel('HEX',{exact:true}).fill('#5294C6');await expect(group.getByRole('group',{name:'总标签预览'})).toContainText('合成总览');
 f.failNext('/api/plans');await sheet.getByRole('button',{name:'保存计划'}).click();await expect(sheet.getByRole('alert')).toHaveText('合成验收：服务器暂未保存。');
 const saved=group.getByRole('group',{name:'五个常用颜色'});await expect(saved.getByRole('button',{name:'使用 #5294C6'})).toHaveCount(0);
 await page.screenshot({path:info.outputPath('new-plan-total-tag.png')});await week.screenshot({path:info.outputPath('new-plan-weekdays.png')});
 await sheet.getByRole('button',{name:'保存计划'}).click();await expect(page.getByRole('heading',{name:'计划标签'})).toBeVisible();
 expect(f.writes.filter(x=>x.path==='/api/plans').at(-1)?.body).toMatchObject({restDays:[3,7],overallTagName:'合成总览',overallTagColor:'#5294C6'});
 await navigate(page,'/plans');await page.getByRole('button',{name:'新建计划',exact:true}).click();await expect(saved.getByRole('button',{name:'使用 #5294C6'})).toBeVisible();
});

for(const [native,theme] of [[true,'stars'],[true,'simple'],[false,'stars']] as const) test(`Starbound rest days new plan ${native?'Windows':'Web'} ${theme}`,async({page},info)=>{
 await page.clock.setFixedTime(new Date('2026-11-23T12:00:00'));
 const f=await setup(page,{native,theme});await navigate(page,'/plans',native);
 const create=page.getByRole('button',{name:'新建计划',exact:true});await create.click();
 const sheet=page.getByRole('dialog',{name:'新建计划'}),week=sheet.getByRole('group',{name:'每周休息日'});
 const boxes=week.getByRole('checkbox'),day=(name:string)=>week.getByRole('checkbox',{name:`星期${name}`,exact:true});
 const stars=theme==='stars';
 await expect(boxes).toHaveCount(7);
 await expect(week.locator('label>span')).toHaveText(['周一','周二','周三','周四','周五','周六','周日']);
 await expect(week.locator('input:checked')).toHaveCount(0);
 expect(await week.evaluate(e=>e.classList.contains('rest-days--star'))).toBe(stars);
 const ornament=await week.locator('legend').evaluate(e=>getComputedStyle(e,'::before').maskImage);
 expect(ornament).toMatch(stars?/^url\(/:/^none$/);
 await day('二').press('Space');await expect(day('二')).toBeChecked();
 if(stars){
  const badge=day('二').locator('..');
  await expect(badge).toHaveCSS('background-color','rgb(238, 230, 250)');
  await expect(badge).toHaveCSS('outline-color','rgb(37, 87, 189)');
  await expect(badge).toHaveCSS('outline-offset','1px');
  await week.screenshot({path:info.outputPath('starbound-rest-days-wide.png')});
  await page.setViewportSize({width:370,height:750});
  const geometry=await week.locator('.weekdays').evaluate(grid=>{
   const children=Array.from(grid.children,x=>x.getBoundingClientRect()),bounds=grid.getBoundingClientRect();
   return {columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,inside:children.every(x=>x.left>=bounds.left-1&&x.right<=bounds.right+1)};
  });
  expect(geometry).toEqual({columns:4,inside:true});
  await week.screenshot({path:info.outputPath('starbound-rest-days-narrow.png')});
 }
 await day('日').check();await day('二').press('Space');await expect(day('二')).not.toBeChecked();
 await sheet.getByRole('button',{name:'关闭面板'}).click();await expect(sheet).toBeHidden();expect(f.writes).toHaveLength(0);
 await create.click();
 await day('二').check();await day('日').check();
 await sheet.getByRole('textbox',{name:'计划名称'}).fill('每周安排合成验收');
 await sheet.getByRole('button',{name:'保存计划'}).click();await expect(sheet).toBeHidden();
 expect(f.writes.at(-1)).toMatchObject({path:'/api/plans',body:{restDays:[7,2]}});
});

test('Starbound rest days stay disabled when the server lacks support',async({page})=>{
 const f=await setup(page,{theme:'stars',supportsRestDays:false});await navigate(page,'/plans');
 await page.getByRole('button',{name:'新建计划',exact:true}).click();
 const week=page.getByRole('group',{name:'每周休息日'});
 await expect(week).toHaveClass(/rest-days--star/);
 await expect(week.getByRole('checkbox',{name:'星期一'})).toBeDisabled();
 await week.locator('label').first().click({force:true});await expect(week.locator('input:checked')).toHaveCount(0);
 expect(f.writes).toHaveLength(0);
});

test('Starbound rest days are shared by the Windows plan lesson',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-11-23T12:00:00'));
 const f=await setup(page,{theme:'stars'});await navigate(page,'/learn/plan');
 await page.getByLabel('练习计划名称',{exact:true}).fill('七天阅读练习');
 await date(page.getByRole('button',{name:/练习开始日期/}),'练习开始日期','2026-11-23');
 await date(page.getByRole('button',{name:/练习结束日期/}),'练习结束日期','2026-11-29');
 const next=page.getByRole('button',{name:'下一步',exact:true});await next.click();
 const week=page.getByRole('group',{name:'每周休息日'}),sunday=week.getByRole('checkbox',{name:'星期日'});
 await expect(week).toHaveClass(/rest-days--star/);await expect(next).toBeDisabled();
 await sunday.press('Space');await expect(sunday).toBeChecked();await expect(next).toBeEnabled();
 await page.getByRole('button',{name:'保存练习'}).click();
 await expect(page.getByText('练习已保存在当前设备。')).toBeVisible();
 await expect(sunday).toBeChecked();expect(f.writes.filter(req=>/^\/api\/plans/.test(req.path))).toEqual([]);
});

test('Starbound tag colors retain white and dark swatches, validation and success-only memory',async({page},info)=>{
 const f=await setup(page,{theme:'stars'});await navigate(page,'/plans');
 const newPlan=page.getByRole('button',{name:'新建计划',exact:true});await newPlan.click();
 const sheet=page.getByRole('dialog',{name:'新建计划'}),colors=sheet.getByRole('group',{name:'标签颜色',exact:true});
 const basics=colors.getByRole('group',{name:'基础颜色'}),common=colors.getByRole('group',{name:'五个常用颜色'});
 const dark=basics.getByRole('button',{name:'使用 #282F3B'}),hex=colors.getByLabel('HEX',{exact:true});
 const pill=sheet.getByRole('group',{name:'总标签预览'}).locator('.plan-tag-pill');
 const marker=(button:Locator)=>button.evaluate(el=>{const mark=getComputedStyle(el,'::after'),plate=getComputedStyle(el,'::before');return {mask:mark.maskImage,ink:mark.backgroundColor,plate:plate.backgroundColor};});
 await expect(colors).toHaveClass(/tag-colors--star/);
 await basics.getByRole('button',{name:'使用 #565E6E'}).press('Tab');
 await expect(dark).toBeFocused();await expect(dark).toHaveAttribute('aria-pressed','false');
 await expect(dark).toHaveCSS('outline-color','rgb(37, 87, 189)');
 expect((await marker(dark)).mask).toBe('none');
 await dark.press('Enter');await expect(dark).toHaveAttribute('aria-pressed','true');
 await expect(dark).toHaveCSS('background-color','rgb(40, 47, 59)');
 expect(await marker(dark)).toMatchObject({mask:expect.stringMatching(/^url\(/),ink:'rgb(55, 36, 78)',plate:'rgb(255, 255, 255)'});
 await expect(pill.locator('i')).toHaveCSS('background-color','rgb(40, 47, 59)');
 await expect(pill).not.toHaveAttribute('tabindex',/.+/);
 await sheet.getByLabel('计划名称').fill('颜色验收计划');
 const save=sheet.getByRole('button',{name:'保存计划'});
 await hex.fill('#00XY00');await expect(hex).toHaveAttribute('aria-invalid','true');await expect(save).toBeDisabled();
 await expect(pill.locator('i')).toHaveCSS('background-color','rgb(40, 47, 59)');
 await dark.press('Space');await expect(hex).toHaveValue('#282F3B');
 const red=colors.getByLabel('R',{exact:true});
 await red.fill('256');await expect(red).toHaveAttribute('aria-invalid','true');await expect(save).toBeDisabled();
 await red.fill('40');await expect(save).toBeEnabled();
 await colors.locator('input[type=color]').fill('#FFFFFF');await expect(hex).toHaveValue('#FFFFFF');
 await expect(pill.locator('i')).toHaveCSS('background-color','rgb(255, 255, 255)');
 const white=common.getByRole('button',{name:'使用 #FFFFFF'});
 await expect(white).toHaveCount(0);
 f.failNext('/api/plans');await save.click();await expect(sheet.getByRole('alert')).toHaveText('合成验收：服务器暂未保存。');
 await expect(white).toHaveCount(0);await expect(hex).toHaveValue('#FFFFFF');
 await save.click();await expect(sheet).toBeHidden();expect(f.writes.at(-1)).toMatchObject({path:'/api/plans',body:{overallTagColor:'#FFFFFF'}});
 await navigate(page,'/plans');await newPlan.click();await page.setViewportSize({width:410,height:780});
 await white.press('Space');await expect(white).toHaveAttribute('aria-pressed','true');
 await expect(white).toHaveCSS('background-color','rgb(255, 255, 255)');
 expect(await marker(white)).toMatchObject({mask:expect.stringMatching(/^url\(/),ink:'rgb(55, 36, 78)',plate:'rgb(255, 255, 255)'});
 expect(await colors.evaluate(el=>Array.from(el.querySelectorAll('.tag-slots button')).every(button=>button.getBoundingClientRect().right<=el.getBoundingClientRect().right))).toBe(true);
 await colors.screenshot({path:info.outputPath('starbound-tag-colors-410.png')});
});

for(const [native,theme] of [[true,'simple'],[false,'stars']] as const) test(`Starbound tag colors preserve ${native?'Windows simple':'star Web'}`,async({page})=>{
 await setup(page,{native,theme});await navigate(page,'/plans',native);
 await page.getByRole('button',{name:'新建计划',exact:true}).click();
 const sheet=page.getByRole('dialog',{name:'新建计划'}),colors=sheet.getByRole('group',{name:'标签颜色',exact:true});
 const swatch=colors.getByRole('group',{name:'基础颜色'}).getByRole('button',{name:'使用 #002FA7'});
 await expect(swatch).toHaveAttribute('aria-pressed','true');if(theme==='stars'){
  await expect(colors).toHaveClass(/tag-colors--star/);
  expect(await swatch.evaluate(el=>getComputedStyle(el,'::after').maskImage)).toMatch(/^url\(/);
  await expect(sheet.locator('.plan-tag-pill')).toHaveClass(/plan-tag-pill--star/);
 }else{
  await expect(colors).not.toHaveClass(/tag-colors--star/);
  expect(await swatch.evaluate(el=>getComputedStyle(el,'::after').maskImage)).toBe('none');
  await expect(sheet.locator('.plan-tag-pill')).not.toHaveClass(/plan-tag-pill--star/);
 }
});

test('Starbound tag colors also preserve the saved business accent on existing plan labels',async({page})=>{
 const f=await setup(page,{theme:'stars'});await navigate(page,'/plans/alpha');
 const tags=page.getByRole('region',{name:'计划标签'}),pill=tags.locator('.plan-tag-pill').filter({hasText:'料理准备'});
 await expect(pill).toHaveClass(/plan-tag-pill--star/);await expect(pill.locator('i')).toHaveCSS('background-color','rgb(33, 122, 85)');
 await tags.getByRole('button',{name:'编辑标签 料理准备'}).click();
 const editor=page.getByRole('dialog',{name:'编辑标签'});
 await editor.getByLabel('HEX',{exact:true}).fill('#123456');await editor.getByRole('button',{name:'保存标签'}).click();
 await expect(editor).toBeHidden();expect(f.writes.at(-1)).toMatchObject({path:'/api/tags/prep',body:{color:'#123456'}});
 await expect(pill.locator('i')).toHaveCSS('background-color','rgb(18, 52, 86)');
});

test('PC organize preserves copy and batch previews, dates and route and todo filter payloads',async({page},info)=>{
 await page.clock.setFixedTime(new Date('2026-11-21T12:00:00'));
 const f=await setup(page);await navigate(page,'/organize');
 const sync=page.getByRole('link',{name:'查看同步队列'});
 await expect(sync).toHaveCSS('text-decoration-line','none');await expect(sync).toHaveCSS('justify-content','center');await expect(sync).toHaveAttribute('href',/#\/sync/);
 const pick=(label:string,value:string)=>choose(page.getByRole('combobox',{name:label,exact:true}),value);
 await pick('来源','厨房实验室：一周备菜');await expect(page.getByLabel('副本名称')).toHaveValue('厨房实验室：一周备菜（副本）');
 await expect(page.getByRole('checkbox',{name:'星期日'})).toBeChecked();await page.getByRole('checkbox',{name:'星期三'}).check();
 await date(page.getByRole('button',{name:/^副本开始日期/}),'副本开始日期','2026-11-22');await date(page.getByRole('button',{name:/^副本结束日期/}),'副本结束日期','2026-12-08');
 await page.getByRole('button',{name:'预览结构复制'}).click();const pane=page.getByRole('region',{name:'编排差异预览'});await expect(pane).toBeVisible();
 expect(f.writes.at(-1)?.body).toEqual({kind:'PLAN',sourceId:'alpha',name:'厨房实验室：一周备菜（副本）',startDate:'2026-11-22',endDate:'2026-12-08',restDaysMask:68});
 const confirm=pane.getByRole('button',{name:'确认创建副本'});await expect(confirm).toBeDisabled();await pane.getByRole('checkbox').check();await confirm.click();
 await expect(page.getByRole('status').filter({hasText:'结构副本已创建'})).toBeVisible();
 expect(f.writes.find(x=>x.path==='/api/organize/copy/apply')?.body).toMatchObject({request:{sourceId:'alpha',restDaysMask:68},checksum:'synthetic-checksum',confirmed:true,operationKey:expect.any(String)});
 await pick('复制模式','目标路线');await expect(page.getByRole('button',{name:'预览结构复制'})).toBeDisabled();await pick('来源','合成长期路线');await page.getByRole('button',{name:'预览结构复制'}).click();await expect(pane).toBeVisible();
 expect(f.writes.at(-1)?.body).toMatchObject({kind:'ROUTE',sourceId:'route-a',startDate:null,endDate:null});
 await page.getByRole('navigation',{name:'编排功能'}).getByRole('button',{name:'批量调整',exact:true}).click();await pick('选择计划','厨房实验室：一周备菜');
 await pick('重复批次','周末备菜 · 4 项');await page.getByRole('checkbox',{name:'同时替换标签'}).check();await pick('目标标签','料理准备');
 const batchDate=page.getByRole('button',{name:/^从此日期起/});await batchDate.click();const calendar=page.getByRole('dialog',{name:'选择从此日期起'});await expect(calendar.locator('[data-day="2026-11-21"]')).toBeDisabled();await calendar.locator('[data-day="2026-11-25"]').click();
 await page.getByLabel('统一平移天数').fill('2');await page.getByRole('button',{name:'预览批量差异'}).click();await expect(pane).toBeVisible();
 expect(f.writes.at(-1)?.body).toMatchObject({planId:'alpha',recurrenceId:'batch-1',from:'2026-11-25',shiftDays:2,plannedMinutes:null,replaceTag:true,tagId:'prep'});
 await pick('选择计划','第二个合成计划');await expect(pane).toHaveCount(0);await expect(page.getByRole('combobox',{name:'目标标签'})).toHaveText('未分类');
 await pick('重复批次','第二个计划批次 · 2 项');await page.getByRole('button',{name:'预览批量差异'}).click();await expect(pane).toBeVisible();
 expect(f.writes.at(-1)?.body).toMatchObject({planId:'beta',recurrenceId:'batch-beta',tagId:null});
 await pane.getByRole('checkbox').check();await pane.getByRole('button',{name:'确认应用批量调整'}).click();await expect(page.getByRole('status').filter({hasText:'已调整 2 项未来实例'})).toBeVisible();
 expect(f.reads.filter(x=>x.path==='/api/plans/alpha/recurrences')).toHaveLength(1);expect(f.reads.filter(x=>x.path==='/api/plans/beta/recurrences')).toHaveLength(1);
 await page.getByRole('navigation',{name:'编排功能'}).getByRole('button',{name:'历史查询',exact:true}).click();await pick('路线状态','暂停中');await page.getByLabel('搜索路线').fill('合成');await page.getByRole('button',{name:'查询路线'}).click();
 await expect.poll(()=>Object.fromEntries(f.reads.filter(x=>x.path==='/api/organize/routes').at(-1)?.query??[])).toMatchObject({page:'0',size:'10',state:'PAUSED',search:'合成'});
 await page.getByRole('button',{name:'查看步骤'}).click();await pick('步骤状态','已完成');await page.getByRole('checkbox',{name:'只看已删除步骤'}).check();await page.getByLabel('搜索步骤').fill('步骤名');await page.getByRole('button',{name:'查询步骤'}).click();
 await expect.poll(()=>Object.fromEntries(f.reads.filter(x=>x.path==='/api/mainlines/route-a/steps/page').at(-1)?.query??[])).toMatchObject({page:'0',size:'10',status:'COMPLETED',deleted:'true',search:'步骤名'});
 await page.getByRole('navigation',{name:'历史分类'}).getByRole('button',{name:'待办',exact:true}).click();await date(page.getByRole('button',{name:/^历史结束日期/}),'历史结束日期','2026-11-25');
 await page.getByRole('button',{name:/^历史开始日期/}).click();const from=page.getByRole('dialog',{name:'选择历史开始日期'});await from.getByRole('button',{name:'今天'}).click();
 await pick('历史状态','已完成');await page.getByLabel('历史关键词').fill('备菜');await page.getByRole('checkbox',{name:'只看待办回收站'}).check();await page.getByRole('button',{name:'查询待办历史'}).click();await expect(page.getByText('合成历史待办')).toBeVisible();
 expect(Object.fromEntries(f.reads.filter(x=>x.path==='/api/todos/page').at(-1)!.query)).toMatchObject({page:'0',size:'10',status:'DONE',deleted:'true',search:'备菜',from:'2026-11-21',to:'2026-11-25'});
 await page.screenshot({path:info.outputPath('organize-history.png')});
});

test('batch summary is independent of template and instance height and expands only one row',async({page},info)=>{
 const empty=await page.context().newPage();await setup(empty,{batchCount:0});await navigate(empty,'/plans/alpha/studio');await expect(empty.getByText('还没有重复任务批次。')).toBeVisible();await expect(empty.getByLabel('批次分页')).toHaveCount(0);await empty.close();
 const one=await page.context().newPage();await setup(one);await navigate(one,'/plans/alpha/studio');const lone=one.getByRole('region',{name:'重复任务批次'});await expect(lone.getByText('1 批')).toBeVisible();await expect(lone.getByRole('button',{name:/^停止自/})).toHaveCount(0);await expect(one.getByLabel('批次分页')).toHaveCount(0);await one.close();
 const f=await setup(page,{batchCount:6});await navigate(page,'/plans/alpha/studio');const list=page.getByRole('region',{name:'重复任务批次'});
 const pane=page.getByRole('region',{name:'创建任务实例'});await expect(list.locator('article')).toHaveCount(4);
 const longHeading=list.getByRole('heading',{name:/很长的批次标题/});
 await expect(longHeading).toHaveCSS('-webkit-line-clamp','2');const compactHeight=(await longHeading.boundingBox())!.height;
 await list.getByRole('button',{name:/^展开 很长的批次标题/}).click();expect((await longHeading.boundingBox())!.height).toBeGreaterThan(compactHeight);
 const initial=(await pane.boundingBox())!.height;
 await list.getByRole('button',{name:'展开 周末备菜'}).press('Enter');
 await date(list.getByRole('button',{name:/^停止自/}),'停止自','2026-11-24');
 await list.getByRole('button',{name:'展开 补充批次 2'}).click();await expect(list.getByRole('button',{name:'停止未来任务'})).toHaveCount(1);
 await list.getByRole('button',{name:'展开 周末备菜'}).click();await expect(list.getByRole('button',{name:/^停止自/})).toHaveText('2026-11-24');
 expect((await pane.boundingBox())!.height).toBe(initial);
 await list.getByRole('button',{name:'下一页'}).click();await expect(list.locator('article')).toHaveCount(2);await expect(list.getByRole('heading',{name:'补充批次 6'})).toBeVisible();await expect(list.getByRole('button',{name:'停止未来任务'})).toHaveCount(0);
 await list.getByRole('button',{name:'上一页'}).click();await expect(list.locator('article')).toHaveCount(4);await expect(list.getByRole('button',{name:'停止未来任务'})).toHaveCount(0);
 await list.screenshot({path:info.outputPath('full-width-batches.png')});
 await page.setViewportSize({width:720,height:580});const template=page.getByRole('region',{name:'任务模板'});
 const tb=(await template.boundingBox())!,ib=(await pane.boundingBox())!,bb=(await list.boundingBox())!;
 expect(Math.abs(tb.x-ib.x)).toBeLessThanOrEqual(1);expect(ib.y).toBeGreaterThanOrEqual(tb.y+tb.height-1);expect(bb.y).toBeGreaterThan(ib.y+ib.height);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 expect(f.writes).toHaveLength(0);
});

test('Starbound studio keeps milestone modes, template selection and the real instance request',async({page},info)=>{
 const f=await setup(page,{theme:'stars'});await navigate(page,'/plans/alpha/studio');
 const studio=page.locator('.studio-page.pc-studio--star'),milestones=studio.getByRole('region',{name:'阶段里程碑'}),work=studio.getByRole('region',{name:'模板与实例'});
 const view=milestones.getByRole('button',{name:'卡片',exact:true});await view.press('Enter');
 await expect(view).toHaveAttribute('aria-pressed','true');await expect(view).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await expect(milestones.locator('.milestone-card').first()).toHaveCSS('background-color','rgb(245, 237, 248)');
 await milestones.getByRole('button',{name:'紧凑列表'}).click();
 const expand=milestones.getByRole('button',{name:'展开 第一次备菜'});await expand.click();
 await expect(milestones.getByRole('textbox',{name:'复盘备注'})).toBeVisible();
 await milestones.getByRole('button',{name:'收起 第一次备菜'}).click();
 const template=work.getByRole('button',{name:'选用模板 料理 · 模板 06'}),preview=work.getByRole('region',{name:'所选模板内容'});
 await template.click();await expect(template).toHaveAttribute('aria-pressed','true');
 await expect(work.locator('.pc-template-selected')).toHaveCSS('background-color','rgb(238, 229, 248)');
 await expect(preview).toContainText('复用任务 6');await preview.getByRole('button',{name:'查看完整内容'}).click();await expect(preview.getByText('明确验收三')).toBeVisible();
 await page.screenshot({path:info.outputPath('star-studio-wide.png')});
 const select=work.getByRole('combobox',{name:'选择模板'});await choose(select,'请选择模板');
 const create=work.getByRole('button',{name:'创建任务',exact:true});await expect(create).toBeDisabled();await expect(preview).toContainText('从左侧选用模板');
 await page.setViewportSize({width:410,height:820});
 await choose(select,'料理 · 模板 06');await expect(create).toBeEnabled();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const [a,b]=await Promise.all([work.getByRole('region',{name:'任务模板'}).boundingBox(),work.getByRole('region',{name:'创建任务实例'}).boundingBox()]);
 expect(b!.y).toBeGreaterThanOrEqual(a!.y+a!.height-1);
 await work.getByRole('textbox',{name:'开始时间',exact:true}).fill('09:17');
 await create.click();await expect.poll(()=>f.writes.at(-1)?.body).toMatchObject({planId:'alpha',date:start,startTime:'09:17'});
 expect(f.writes.at(-1)?.path).toBe('/api/templates/template-6/instantiate');
 await work.getByRole('region',{name:'创建任务实例'}).screenshot({path:info.outputPath('star-studio-instance-410.png')});
});

test('Studio applies Starbound to Web and preserves Windows simple',async({page,context})=>{
 await setup(page);await navigate(page,'/plans/alpha/studio');
 await expect(page.getByRole('region',{name:'创建任务实例'})).toBeVisible();
 await expect(page.locator('.pc-studio--star')).toHaveCount(0);
 const web=await context.newPage();await setup(web,{native:false,theme:'stars'});await navigate(web,'/plans/alpha/studio',false);
 await expect(web.getByRole('region',{name:'创建任务实例'})).toBeVisible();
 await expect(web.locator('.pc-studio--star')).toHaveCount(1);await web.close();
});

test('template and instance share one workspace; selected summary uses real details and does not alter batches',async({page},info)=>{
 const f=await setup(page,{batchCount:6});await navigate(page,'/plans/alpha/studio');
 const workspace=page.getByRole('region',{name:'模板与实例'}),item=workspace.getByRole('region',{name:'所选模板内容'});
 await expect(item).toContainText('料理 · 模板 01 · 40 分钟');await expect(item).toContainText('原验收标准');
 await choose(workspace.getByRole('combobox',{name:'选择模板'}),'请选择模板');await expect(item).toContainText('从左侧选用模板');
 await workspace.getByRole('button',{name:'选用模板 料理 · 模板 06'}).click();await expect(item).toContainText('复用任务 6');await expect(item).toContainText('验收项 · 3 条');await expect(item.getByText('明确验收三')).toHaveCount(0);
 await item.getByRole('button',{name:'查看完整内容'}).click();await expect(item.getByText('明确验收三')).toBeVisible();await item.getByRole('button',{name:'收起内容'}).click();
 await workspace.getByLabel('搜索模板').fill('料理 · 模板 23');await expect(item).toContainText('复用任务 6');
 await workspace.getByRole('button',{name:'选用模板 料理 · 模板 23'}).click();await expect(item).toContainText('复用任务 23');
 await workspace.getByLabel('搜索模板').clear();await workspace.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('template-workspace.png')});
 const batches=page.getByRole('region',{name:'重复任务批次'});await expect(batches.locator('article')).toHaveCount(4);
 expect((await batches.boundingBox())!.y).toBeGreaterThan((await workspace.boundingBox())!.y+(await workspace.boundingBox())!.height);
 await page.setViewportSize({width:780,height:540});const template=workspace.getByRole('region',{name:'任务模板'}),form=workspace.getByRole('region',{name:'创建任务实例'});
 expect((await form.boundingBox())!.y).toBeGreaterThan((await template.boundingBox())!.y);expect(f.writes).toHaveLength(0);
});

test('narrow PC and mobile Starbound Web show usable plan controls',async({page})=>{
 await setup(page);await page.setViewportSize({width:900,height:600});await navigate(page,'/plans/alpha');
 await expect(page.getByRole('heading',{name:'计划标签'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 await page.getByRole('button',{name:'添加标签'}).click();const sheet=page.getByRole('dialog',{name:'添加标签'});await expect(sheet.getByRole('button',{name:'保存标签'})).toBeVisible();
 const star=await page.context().newPage();await setup(star,{native:false,theme:'stars'});await navigate(star,'/plans/alpha',false);
 await expect(star.locator('.pc-plan--star')).toHaveCount(1);
 await star.getByRole('region',{name:'计划标签'}).getByRole('button',{name:'添加标签'}).click();
 const starSheet=star.getByRole('dialog',{name:'添加标签'});
 await expect(starSheet.getByRole('group',{name:'标签颜色',exact:true})).toHaveClass(/tag-colors--star/);
 await expect(starSheet.getByRole('button',{name:'保存标签'})).toBeVisible();await star.close();
 const phone=await page.context().newPage();await phone.setViewportSize({width:390,height:740});const mobile=await setup(phone,{native:false,theme:'stars'});await navigate(phone,'/plans/alpha/studio',false);await expect(phone.locator('.pc-studio--star')).toHaveCount(1);await expect(phone.getByRole('region',{name:'创建任务实例'})).toBeVisible();
 await navigate(phone,'/organize',false);await expect(phone.getByRole('combobox',{name:'来源',exact:true})).toBeVisible();await expect(phone.getByRole('button',{name:/^副本(开始|结束)日期/})).toHaveCount(2);
 await phone.getByRole('navigation',{name:'编排功能'}).getByRole('button',{name:'历史查询',exact:true}).click();
 await expect(phone.getByRole('button',{name:'查询路线',exact:true})).toBeVisible();
 await expect.poll(()=>mobile.reads.some(x=>x.path==='/api/organize/routes')).toBeTruthy();await phone.close();
 await page.keyboard.press('Escape');await page.setViewportSize({width:390,height:740});await navigate(page,'/plans');await page.getByRole('button',{name:'新建计划',exact:true}).click();
 const week=page.getByRole('group',{name:'每周休息日'});await expect(week.getByRole('checkbox')).toHaveCount(7);
 const tops=await week.getByRole('checkbox').evaluateAll(items=>items.map(item=>item.parentElement!.getBoundingClientRect().top));
 expect(tops.filter(top=>top===tops[0])).toHaveLength(4);expect(new Set(tops).size).toBe(2);
});
