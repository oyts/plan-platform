import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Progress, Task } from '../src/types';

const friday='2026-11-20';
const longCheck='用不超过三句话复述今天真正理解的内容，检查整行可点击、折行后文字仍从第一行对齐。'.repeat(3);
const planSet=[
 {id:'alpha',name:'毕业论文：从草稿到终稿',startDate:'2026-01-01',endDate:'2027-12-31',restDays:[7],archived:false},
 {id:'bravo',name:'周末跑步与训练',startDate:'2026-01-01',endDate:'2027-12-31',restDays:[6],archived:false},
];
const user={id:'pc-schedule-test',email:'pc-schedule@example.test',displayName:'日程合成验收',role:'USER',emailVerified:true};
const key=`plan-platform:ui:v1:${encodeURIComponent('http://127.0.0.1:43192')}:${user.id}`;
const progress=(status:string,seconds:number,placement:string|null=null):Progress=>({
 status,accumulatedSeconds:seconds,startedAt:null,completedAt:null,note:'',acceptanceChecks:[],deferTo:placement,skipReason:'',version:1,
});
const task=(id:string,planId:string,title:string,date:string,p:Progress):Task=>({
 id,planId,tagId:null,tagName:'准备',tagColor:'#663fbb',title,date,startTime:'09:30:00',endTime:'10:15:00',plannedMinutes:45,
 category:'STUDY',description:'合成验收数据',acceptance:[longCheck,'记录下一步'],resourceUrl:'',required:true,sortOrder:0,
 recurrenceId:null,templateId:null,version:0,progress:p,
});
type Request={path:string;query:string|null;method:string;body:string|null};
async function fixture(page:Page,{theme='simple',route='',legacy=false,statusColors=false,showMilestones=false}:{theme?:string;route?:string;legacy?:boolean;statusColors?:boolean;showMilestones?:boolean}={}){
 const alpha={...task('a','alpha','文献条目核查',friday,progress('PAUSED',420)),resourceUrl:'https://course.example.test/resources'};
 const bravo=task('b','bravo','周五基础训练',friday,progress('PENDING',0));
 const placed=task('carry','bravo','上周热身补做','2026-11-10',progress('DEFERRED',60,friday));
 const moved=task('duplicate','alpha','本周跨日只显示一次','2026-11-19',progress('DEFERRED',0,friday));
 const records=[alpha,bravo,placed,moved];
 if(statusColors){
   alpha.progress.status='COMPLETED';bravo.progress.status='COMPLETED';placed.progress.status='PARTIAL';
   records.push(task('short-day','alpha','周一单行任务','2026-11-16',progress('PENDING',0)));
 }
 const reads:{path:string;params:URLSearchParams}[]=[];
 const writes:{path:string;data:any;params:URLSearchParams}[]=[];
 await page.clock.setFixedTime(new Date(friday+'T04:00:00Z'));
 await page.exposeBinding('scheduleTestApi',(_,req:Request)=>{
   const params=new URLSearchParams(req.query??'');
   const respond=(data:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(data)});
   switch(req.path){
     case '/api/auth/config':return respond({registrationEnabled:false,invitationEnabled:true,planRestDaysEnabled:true,todoEnabled:true,apiVersion:1});
     case '/api/auth/refresh':return respond({accessToken:'test-scope',expiresInSeconds:3600,user});
     case '/api/auth/me':return respond(user);
     case '/api/daily/reminders':return respond({enabled:false});
     case '/api/reflection/guides/claim':return respond([]);
     case '/api/dashboard/today':return respond({date:friday,total:0,completed:0,plannedMinutes:0,actualSeconds:0,tasks:[]});
     case '/api/plans':return respond(planSet);
     case '/api/tasks/carryover':
       reads.push({path:req.path,params});
       return respond(records.filter(row=>row.progress.deferTo && (row.progress.status==='DEFERRED'||!legacy&&params.has('includePlaced')) && row.progress.deferTo>=params.get('from')!&&row.progress.deferTo<=params.get('to')!));
     case '/api/time-entries':return respond({content:[{id:'ledger-time',taskTitle:alpha.title,startedAt:friday+'T03:00:00Z',seconds:-720,source:'MANUAL'}],totalPages:1,totalElements:1,page:0});
     case '/api/trash':return respond([]);
   }
   let match=req.path.match(/^\/api\/plans\/([^/]+)\/(tasks\/page|tags|milestones)$/);
   if(match){
     reads.push({path:req.path,params});
     if(match[2]==='tags')return respond([]);
     if(match[2]==='milestones')return respond(showMilestones&&match[1]==='alpha'?[{id:'m1',name:'料理节点 1：列出采购清单',date:friday},{id:'m2',name:'普通日的长里程碑用于确认换行'.repeat(4),date:'2026-11-19'}]:[]);
     const rows=records.filter(row=>row.planId===match![1]&&row.date>=params.get('from')!&&row.date<=params.get('to')!);
     return respond({content:rows,totalElements:rows.length,totalPages:rows.length?1:0,page:0,size:100});
   }
   match=req.path.match(/^\/api\/tasks\/([^/]+)\/(progress|complete|defer|manual-time|timer\/start|timer\/pause)$/);
   if(!match)return respond({},404);
   const target=records.find(row=>row.id===match![1])!, current=target.progress;
   const data=req.body?JSON.parse(req.body):null;
   if(Number(data?.version??params.get('version'))!==current.version)return respond({message:'版本已经改变'},409);
   writes.push({path:req.path,data,params});
   const patch:Progress={...current,version:current.version+1};
   switch(match[2]){
    case 'progress':Object.assign(patch,data,{version:patch.version});break;
    case 'defer':patch.deferTo=data.deferTo;patch.status='DEFERRED';break;
    case 'manual-time':patch.accumulatedSeconds+=data.seconds;break;
    case 'timer/start':patch.status='RUNNING';patch.startedAt=friday+'T04:00:00Z';break;
    case 'timer/pause':patch.status='PAUSED';patch.startedAt=null;break;
    case 'complete':patch.status='COMPLETED';patch.startedAt=null;if(legacy||!params.has('keepPlacement'))patch.deferTo=null;break;
   }
   target.progress=patch;
   return respond(patch);
 });
 await page.addInitScript(({key,theme})=>{
   localStorage.setItem(key,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
   const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;scheduleTestApi:(req:Request)=>Promise<unknown>};
   w.isTauri=true;
   w.__TAURI_INTERNALS__={invoke:(command:string,args:{request:Request})=>{
     if(command==='desktop_request')return w.scheduleTestApi(args.request);
     if(command==='desktop_info')return {version:'0.1.30',serverUrl:'http://127.0.0.1:43192',updatesEnabled:false};
     if(command==='reminder_status')return {enabled:false};
     return null;
   }};
 },{key,theme});
 await page.goto('/#/');
 const link=page.getByRole('link',{name:'日程',exact:true});
 await expect(link).toBeVisible();
 // Bootstrap can replace the initial login route after signed-in navigation is rendered.
 // Use the router link to enter the schedule before assigning the deep-link query.
 await link.click();
 await expect(page.getByRole('heading',{name:'执行日程',exact:true})).toBeVisible();
 if(route){
  await page.evaluate(query=>{location.hash='/schedule'+query;},route);
  await expect(page).toHaveURL(url=>url.hash==='#/schedule'+route);
 }
 return {reads,writes};
}

async function choose(control:Locator, page:Page, option:string) {
  await control.click();
  await page.getByRole('option',{name:option,exact:true}).click();
}
const dateRow=(page:Page,date=friday)=>page.locator(`[data-date="${date}"]`);
const card=(page:Page,name:string)=>page.locator('.rail-task').filter({hasText:name});

test('PC calendar removes the empty bands; status surfaces survive hover and selection',async({page},info)=>{
 await fixture(page,{statusColors:true});
 const cells=dateRow(page).locator('.rail-task');
 await expect(cells).toHaveCount(4);
 const completed=dateRow(page).locator('[data-progress=COMPLETED]');
 const partial=card(page,'上周热身补做');
 const pending=card(page,'周一单行任务');
 const background=(element:Locator)=>element.evaluate(el=>getComputedStyle(el).backgroundColor);
 const green=await background(completed.first());
 expect(green).toBe('rgb(238, 248, 240)');
 expect(await background(completed.nth(1))).toBe(green);
 expect(await background(partial)).toBe('rgb(255, 246, 223)');
 expect(await background(pending)).toBe('rgb(255, 255, 255)');
 for(const date of ['2026-11-16',friday]) {
   const gap=await dateRow(page,date).evaluate(day=>{
     const tasks=[...day.querySelectorAll('.rail-task')];
     const bottom=Math.max(...tasks.map(task=>task.getBoundingClientRect().bottom));
     return {gap:day.getBoundingClientRect().bottom-bottom,rule:getComputedStyle(day).borderBottomWidth,cardBottom:getComputedStyle(tasks[0]).borderBottomWidth};
   });
   expect(gap).toEqual({gap:1,rule:'1px',cardBottom:'0px'});
 }
 await partial.hover();
 expect(await background(partial)).toBe('rgb(255, 246, 223)');
 await partial.click();
 await expect(partial).toHaveAttribute('aria-pressed','true');
 expect(await background(partial)).toBe('rgb(255, 246, 223)');
 await page.screenshot({path:info.outputPath('pc-schedule-status-surfaces.png')});
});

function checkboxGeometry(control:Locator) {
  return control.evaluate(el=>{
    const label=el.closest('label')!,text=label.querySelector('span')!;
    const a=el.getBoundingClientRect(),b=text.getBoundingClientRect();
    return {gap:b.left-a.right,offset:Math.abs(a.top+a.height/2-b.top-parseFloat(getComputedStyle(text).lineHeight)/2),textHeight:b.height};
  });
}

test('ISO weeks and plan filtering preserve task placement, ownership and query date',async({page},info)=>{
 const {reads}=await fixture(page,{route:'?date=2026-11-20'});
 const filter=page.getByRole('combobox',{name:'显示计划'});
 await expect(filter).toHaveText('全部计划');
 await expect(page.getByText('2026 年第 47 周')).toBeVisible();
 await expect(page.getByText('2026-11-16 至 2026-11-22')).toBeVisible();
 await expect(page.getByRole('region',{name:'七日日程'}).locator('.rail-day')).toHaveCount(7);
 await expect(dateRow(page).locator('.rail-task')).toHaveCount(4);
 await expect(card(page,'上周热身补做')).toContainText('周末跑步与训练');
 await expect(card(page,'本周跨日只显示一次')).toHaveCount(1);
 await expect(dateRow(page,'2026-11-19').locator('.rail-task')).toHaveCount(0);
 await choose(filter,page,planSet[0].name);
 await expect(page).toHaveURL(/date=2026-11-20.*plan=alpha/);
 await expect(dateRow(page).locator('.rail-task')).toHaveCount(2);
 await expect(card(page,'上周热身补做')).toHaveCount(0);
 await filter.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Home');await page.keyboard.press('Enter');
 await expect(dateRow(page).locator('.rail-task')).toHaveCount(4);
 expect(reads.some(r=>r.path==='/api/tasks/carryover'&&r.params.get('includePlaced')==='true')).toBe(true);
 await page.getByRole('button',{name:'下一周'}).click();await expect(page.getByText('2026 年第 48 周')).toBeVisible();
 await page.getByRole('button',{name:'回到今天'}).click();await expect(page.getByText('2026 年第 47 周')).toBeVisible();
 await page.goto('/#/schedule?date=2027-01-02');
 await expect(page.getByText('2026 年第 53 周')).toBeVisible();
 await expect(page.getByText('2026-12-28 至 2027-01-03')).toBeVisible();
 await page.goto('/#/schedule?date=2027-01-04');
 await expect(page.getByText('2027 年第 1 周')).toBeVisible();
 await page.getByRole('button',{name:'回到今天'}).click();await expect(dateRow(page).locator('.rail-task')).toHaveCount(4);
 await page.screenshot({path:info.outputPath('pc-schedule-week.png')});
});

test('PC task resource is a centered and keyboard-visible external action',async({page},info)=>{
 const {writes}=await fixture(page);
 await card(page,'文献条目核查').click();
 const link=page.getByRole('link',{name:'打开任务资料'});
 await expect(link).toHaveAttribute('href','https://course.example.test/resources');
 await expect(link).toHaveAttribute('target','_blank');await expect(link).toHaveAttribute('rel','noreferrer');
 await expect(link).toHaveCSS('justify-content','center');await expect(link).toHaveCSS('text-decoration-line','none');
 await page.keyboard.press('Tab');await link.focus();await expect(link).toHaveCSS('outline-style','solid');
 expect(writes).toHaveLength(0);
 await page.screenshot({path:info.outputPath('schedule-resource.png')});
});

test('carried task opens pending without writes, then starts and completes without losing its effective day',async({page},info)=>{
 const {writes}=await fixture(page);
 const carry=card(page,'上周热身补做');
 await expect(carry).toContainText('待开始');
 await carry.click();
 const state=page.getByRole('combobox',{name:'执行状态'});
 await expect(state).toHaveText('待开始');
 expect(writes).toHaveLength(0);
 const note=page.getByLabel('执行备注');
 const before=(await note.boundingBox())!.height;
 await note.fill('记录中文行\n'.repeat(7));
 expect((await note.boundingBox())!.height).toBeGreaterThan(before);
 expect(await note.evaluate(el=>getComputedStyle(el).resize)).toBe('none');
 const check=page.getByRole('checkbox',{name:longCheck,exact:true});
 const geometry=await checkboxGeometry(check);
 expect(geometry.gap).toBeGreaterThanOrEqual(8);
 expect(geometry.offset).toBeLessThanOrEqual(1);
 expect(geometry.textHeight).toBeGreaterThan(22);
 await page.getByRole('button',{name:'保存状态',exact:true}).click();
 await expect(page.getByText('执行状态已保存。')).toBeVisible();
 expect(writes.at(-1)?.data).toMatchObject({status:'DEFERRED',deferTo:friday});
 await page.getByRole('button',{name:'开始计时'}).click();
 await expect(carry).toContainText('进行中');
 await expect(page.getByRole('spinbutton',{name:'总实际用时（分钟）'})).toBeDisabled();
 await page.reload();await carry.click();await expect(state).toHaveText('进行中');
 await check.check();await page.getByRole('checkbox',{name:'记录下一步'}).check();
 await choose(state,page,'已完成');
 await page.getByRole('button',{name:'保存状态',exact:true}).click();
 await expect(carry).toContainText('已完成');
 expect(writes.at(-1)?.params.get('keepPlacement')).toBe('true');
 await page.reload();
 await expect(dateRow(page).locator('.rail-task').filter({hasText:'上周热身补做'})).toContainText('补做自 2026-11-10');
 await page.setViewportSize({width:900,height:600});await carry.click();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 await page.screenshot({path:info.outputPath('pc-schedule-inspector.png')});
});

test('Starbound schedule dropdown receives clicks above the week controls',async({page},info)=>{
 const {reads}=await fixture(page,{theme:'stars'});
 const picker=page.getByRole('combobox',{name:'显示计划'}),list=page.getByRole('listbox',{name:'显示计划'});
 for(const width of [1280,410]){
  await page.setViewportSize({width,height:820});await picker.press('Enter');
  const option=list.getByRole('option',{name:'周末跑步与训练'});
  await expect(option).toBeVisible();
  const hit=await option.evaluate(el=>{
   const rect=el.getBoundingClientRect();
   return [.25,.5,.75].map(f=>{
    const top=document.elementFromPoint(rect.left+rect.width*f,rect.top+rect.height/2);
    return {hit:!!top&&el.contains(top),text:top?.textContent?.trim().slice(0,90)};
   });
  });
  await info.attach(`option-hit-${width}`,{body:JSON.stringify(hit),contentType:'application/json'});
  expect(hit.map(x=>x.hit),JSON.stringify(hit)).toEqual([true,true,true]);
  await picker.press('Escape');await expect(list).toBeHidden();await expect(picker).toBeFocused();
 }
 await page.setViewportSize({width:1280,height:860});await picker.click();
 const option=list.getByRole('option',{name:'周末跑步与训练'}),today=page.getByRole('button',{name:'回到今天',exact:true});
 // Recreate the native overlap even if the synthetic plans give the toolbar a different width.
 const a=(await option.boundingBox())!,b=(await today.boundingBox())!;
 await today.evaluate((el,{dx,dy})=>Object.assign((el as HTMLElement).style,{position:'relative',left:dx+'px',top:dy+'px'}),{dx:a.x+a.width/2-b.x-b.width/2,dy:a.y+a.height/2-b.y-b.height/2});
 const x=a.x+a.width/2,y=a.y+a.height/2;
 expect(await option.evaluate((el,{x,y})=>el.contains(document.elementFromPoint(x,y)),{x,y})).toBe(true);
 await page.mouse.click(x,y);
 await expect(picker).toHaveText('周末跑步与训练');
 await expect.poll(()=>reads.some(r=>r.path.includes('/bravo/tasks/page'))).toBe(true);
});

test('Starbound schedule dropdown opens within the viewport near the bottom of short windows',async({page},info)=>{
 const {reads}=await fixture(page,{theme:'stars'});
 const picker=page.getByRole('combobox',{name:'显示计划'}),list=page.getByRole('listbox',{name:'显示计划'});
 for(const [index,width] of [410,320].entries()){
   await page.setViewportSize({width,height:540});
   await expect(picker).toBeEnabled();
   await picker.evaluate(el=>{
     document.querySelector('[data-audit-notice-stack]')?.remove();window.scrollTo(0,0);
     const nav=document.querySelector('.mobile-navigation')?.getBoundingClientRect();
     const workBottom=nav&&nav.height?nav.top:innerHeight;
     const offset=workBottom-14-el.getBoundingClientRect().bottom;
     if(offset<0){window.scrollBy(0,-offset);return;}
     const spacer=document.createElement('div');spacer.dataset.auditNoticeStack='';spacer.style.height=`${offset}px`;
     el.closest('.schedule-head')!.before(spacer);
   });
   const trigger=(await picker.boundingBox())!;
   const point={x:trigger.x+trigger.width/2,y:trigger.y+trigger.height/2};
   expect(await picker.evaluate((el,{x,y})=>el.contains(document.elementFromPoint(x,y)),point),JSON.stringify(point)).toBe(true);
   await page.mouse.click(point.x,point.y);
   await expect(list).toBeVisible();
   const options=list.getByRole('option'),target=options.nth(index===0?1:0);
   await expect.poll(()=>target.evaluate(el=>{
     const box=el.getBoundingClientRect();
     return box.bottom<=innerHeight&&el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2));
   })).toBe(true);
   const option=(await target.boundingBox())!,name=(await target.textContent())!.trim();
   const panel=(await list.boundingBox())!;
   expect(panel.y).toBeGreaterThanOrEqual(0);
   expect(panel.y+panel.height).toBeLessThan(trigger.y);
   await page.screenshot({path:info.outputPath(`schedule-dropdown-short-${width}.png`)});
   await page.mouse.click(option.x+option.width/2,option.y+option.height/2);
   await expect(picker).toHaveText(name);await expect(picker).toBeEnabled();
   await picker.press('End');await expect(list).toBeVisible();
   await picker.press('Escape');await expect(list).toBeHidden();await expect(picker).toBeFocused();
 }
 await expect.poll(()=>reads.some(r=>r.path.includes('/bravo/tasks/page'))).toBe(true);
});

test('Starbound schedule colors use purple while preserving completed and partial surfaces',async({page},info)=>{
 await fixture(page,{theme:'stars',statusColors:true,showMilestones:true});
 await expect(page.locator('.week-readout b')).toHaveCSS('color','rgb(97, 67, 155)');
 await expect(page.locator('.rail-day--today>header')).toHaveCSS('background-color','rgb(238, 229, 248)');
 const task=card(page,'文献条目核查');await task.click();
 await expect(task).toHaveCSS('background-color','rgb(238, 248, 240)');
 await expect(task).toHaveCSS('box-shadow',/rgb\(97, 67, 155\)/);
 await expect(card(page,'上周热身补做')).toHaveCSS('background-color','rgb(255, 246, 223)');
 const check=page.locator('.inspector-checklist input').first();await check.check();
 await expect(check.locator('..')).toHaveCSS('background-color','rgb(238, 229, 248)');
 await page.screenshot({path:info.outputPath('starbound-schedule-colors.png')});
});

test('date picker uses day focus and constraints; Escape returns without saving',async({page},info)=>{
 const {writes}=await fixture(page);
 await card(page,'周五基础训练').click();
 const opener=page.getByRole('button',{name:/补做日期/});
 await opener.focus();await page.keyboard.press('ArrowDown');
 const dialog=page.getByRole('dialog',{name:'选择补做日期'});
 await expect(dialog).toBeVisible();
 await expect(dialog).not.toHaveClass(/schedule-calendar--star/);
 await expect(dialog.locator('.star-date-mark')).toHaveCount(0);
 await expect(dialog.locator('header')).toHaveCSS('background-image','none');
 await expect(dialog.getByRole('button',{name:'2026 年 11 月 19 日',exact:true})).toBeDisabled();
 await expect(dialog.getByRole('button',{name:'2026 年 11 月 20 日',exact:true})).toBeFocused();
 await page.keyboard.press('ArrowRight');await expect(dialog.getByRole('button',{name:'2026 年 11 月 21 日',exact:true})).toBeFocused();
 await page.screenshot({path:info.outputPath('pc-schedule-picker.png')});
 await page.keyboard.press('Escape');
 await expect(opener).toBeFocused();await expect(opener).toHaveText('请选择日期');expect(writes).toHaveLength(0);
 await opener.click();await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
 await expect(opener).toHaveText('2026-11-21');expect(writes).toHaveLength(0);
 await page.getByRole('button',{name:'安排补做'}).click();
 await expect(dateRow(page,'2026-11-21').locator('.rail-task').filter({hasText:'周五基础训练'})).toBeVisible();
 expect(writes.at(-1)?.data.deferTo).toBe('2026-11-21');
});

test('Starbound schedule date keeps optional clearing and distinct today, outside and blocked days',async({page},info)=>{
 const {writes}=await fixture(page,{theme:'stars'});
 await card(page,'周五基础训练').click();
 const opener=page.getByRole('button',{name:/补做日期/}),dialog=page.getByRole('dialog',{name:'选择补做日期'});
 const day=(iso:string)=>dialog.locator(`[data-day="${iso}"]`);
 await opener.click();
 await expect(dialog.locator('header')).toHaveCSS('background-image',/linear-gradient/);
 await expect(dialog.getByText(`不能早于原计划日期 ${friday}。`)).toBeVisible();
 await expect(dialog.locator('.star-date-mark')).toHaveAttribute('aria-hidden','true');
 await expect(dialog.getByRole('button',{name:'下个月'})).toHaveCSS('border-radius','50%');
 await expect(day(friday)).toHaveCSS('border-top-color','rgb(175, 70, 81)');
 expect(await day(friday).evaluate(el=>getComputedStyle(el,'::after').backgroundColor)).toBe('rgb(175, 70, 81)');
 await expect(day('2026-11-19')).toBeDisabled();
 await expect(day('2026-11-19')).toHaveCSS('text-decoration-line','line-through');
 await expect(day('2026-12-01')).toHaveCSS('text-decoration-style','dotted');
 await expect(dialog.getByRole('button',{name:'清除选择'})).toBeDisabled();
 await dialog.screenshot({path:info.outputPath('starbound-schedule-date-1280.png')});
 await dialog.getByRole('button',{name:'下个月'}).click();
 await expect(dialog.getByRole('grid',{name:'2026 年 12 月'})).toBeVisible();
 await dialog.getByRole('button',{name:'今天',exact:true}).click();
 await expect(opener).toHaveText(friday);await expect(opener).toBeFocused();
 await opener.press('ArrowDown');await dialog.getByRole('button',{name:'清除选择'}).click();
 await expect(opener).toHaveText('请选择日期');await expect(opener).toBeFocused();expect(writes).toHaveLength(0);
 await opener.press('ArrowDown');await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
 await page.getByRole('button',{name:'安排补做'}).click();
 await expect(dateRow(page,'2026-11-21').locator('.rail-task').filter({hasText:'周五基础训练'})).toBeVisible();
 expect(writes.at(-1)?.data.deferTo).toBe('2026-11-21');
});

test('time is an absolute amount; signed correction, blank, zero, repeats, reload and legacy scope',async({page})=>{
 const {writes}=await fixture(page);
 const alpha=card(page,'文献条目核查');
 await alpha.click();
 const manual=page.getByRole('spinbutton',{name:'总实际用时（分钟）'});
 const button=page.getByRole('button',{name:'更新实际用时'});
 await expect(button).toBeDisabled();
 for(const [value,expected] of [['20','00:20:00'],['8','00:08:00'],['0','00:00:00']]){
   await manual.fill(value);await button.click();
   await expect(page.getByText(`实际用时已更新为 ${expected}。`)).toBeVisible();
 }
 expect(writes.map(w=>w.data.seconds)).toEqual([780,-720,-480]);
 await manual.fill('0');await button.click();
 await expect(page.getByText('实际用时未变更。')).toBeVisible();expect(writes).toHaveLength(3);
 await page.reload();await alpha.click();
 await expect(page.getByText(/当前记录：00:00:00/)).toBeVisible();
 await page.goto('/#/records');
 await expect(page.getByText('−00:12:00',{exact:true})).toBeVisible();
 const other=await page.context().newPage(); await fixture(other,{theme:'stars'});
 await expect(other.locator('.schedule-focus')).toHaveCount(0);
 await expect(other.getByLabel('当前计划')).toBeVisible();
 await expect(other.getByText(`${friday} — 2026-11-26`)).toBeVisible();
});

test('PC preloads and opens the matching ISO week with the single-plan cache key',async({page})=>{
 const {reads}=await fixture(page);
 await page.goto('/#/offline');
 await page.getByRole('button',{name:/周内日期/}).click();
 await page.locator('.schedule-calendar [data-day="2026-11-20"]').click();
 await page.getByRole('button',{name:'预加载这 7 天'}).click();
 await expect(page.getByText(/已核对 2026-11-16 至 2026-11-22/)).toBeVisible();
 await page.getByRole('link',{name:'打开此日程窗口'}).click();
 await expect(page.getByRole('combobox',{name:'显示计划'})).toHaveText(planSet[0].name);
 expect(reads.filter(r=>r.path==='/api/tasks/carryover').every(x=>x.params.get('includePlaced')==='true')).toBe(true);
});
test('PC today milestone stays legible on the soft-blue rail',async({page},info)=>{
 await fixture(page,{showMilestones:true});
 const today=page.locator('.rail-day--today .rail-milestone');
 await expect(today).toContainText('料理节点 1：列出采购清单');
 const ordinary=page.locator('.rail-day:not(.rail-day--today) .rail-milestone');
 await expect(ordinary).toHaveCount(1);
 await expect(today).not.toHaveCSS('color','rgb(255, 255, 255)');
 await expect(today).toHaveCSS('background-color','rgb(255, 255, 255)');
 expect(await ordinary.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBe(true);
 await today.screenshot({path:info.outputPath('today-milestone.png')});
});
