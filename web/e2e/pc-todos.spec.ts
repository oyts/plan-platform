import {expect,test,type Page} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import type {Todo} from '../src/types';
import {rect,sameCenter} from './starbound-control-geometry';

const date='2026-12-01', from='2026-11-01';
const record=(id:string,title:string,options:Partial<Todo>={}):Todo=>({id,title,note:'',dueDate:date,done:false,deleted:false,version:1,updatedAt:date+'T07:00:00Z',...options});
const url='https://todos.example.test', user={id:'01900000-0000-4000-8000-000000000011',role:'USER',email:'todos@example.test',displayName:'待办合成验收'};
const group=(page:Page,title:string)=>page.getByRole('region',{name:new RegExp('^'+title)});
const statusSwitch=(page:Page,title:string)=>page.getByRole('group',{name:'待办分组'}).getByRole('button',{name:new RegExp('^'+title)});
const hash=(page:Page,query='')=>page.evaluate(path=>{location.hash=path;},'/todos?date='+date+query);
const inbox=(page:Page,focus='')=>page.evaluate(path=>{location.hash=path;},focus?'/todos?focus='+focus:'/todos');
async function denyResponseCache(page:Page){
 await page.addInitScript(()=>{
  const open=indexedDB.open.bind(indexedDB);
  indexedDB.open=(name,version)=>{
   if(name==='plan-platform-cache')throw new DOMException('Synthetic cache failure','QuotaExceededError');
   return open(name,version);
  };
 });
}
async function fixture(page:Page, data:Todo[], theme='simple', showRelease=false, reminderEnabled=false, notices:{guide?:boolean;admin?:boolean}={}) {
 const sessionUser=notices.admin?{...user,role:'ADMIN'}:user;
 await page.clock.setFixedTime(new Date('2026-12-01T12:00:00+08:00'));
 const state={data,reads:[] as Record<string,string>[],writes:[] as {method:string,path:string,body:Partial<Todo>}[],readFail:false,conflict:false,hold:null as Promise<void>|null,reconnectHold:null as Promise<void>|null,reconnectFailure:false,reminderEnabled,reminderIncludes:[] as string[]};
 const reply=(body:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 await page.exposeBinding('todoBridge',async(_,cmd:string, args:{request?:{path:string;method:string;query?:string;body?:string}})=>{
  if(cmd==='desktop_info')return {serverUrl:url,version:'0.1.30',updatesEnabled:false};
  if(cmd==='reminder_status')return {enabled:false};
  if(cmd!=='desktop_request')return null;
  const {path,method,query,body}=args.request!;
  if(path==='/api/auth/config'){if(state.reconnectHold)await state.reconnectHold;return reply({apiVersion:1,serverVersion:'0.1.26',invitationEnabled:true,registrationEnabled:false,operationsAvailable:!!notices.admin});}
  if(path==='/api/auth/refresh'){if(state.reconnectFailure)throw Error('Synthetic reconnect failure');return reply({accessToken:'synthetic-todo-session',user:sessionUser});}
  if(path==='/api/auth/me')return reply(sessionUser);
  if(path==='/api/daily/reminders')return reply({enabled:state.reminderEnabled,includePlans:false,includeTodos:true,showOverdue:false,lookAheadDays:2,version:1});
  if(path==='/api/daily/summary'){
   const q=new URLSearchParams(query);state.reminderIncludes.push(q.get('days')??'');
   return reply({date,through:'2026-12-03',plan:{today:20,upcoming:10,overdue:4},todo:{today:1,upcoming:2,overdue:8},activeRoutes:0});
  }
  if(path==='/api/daily/items')return reply({content:[],totalElements:0,totalPages:0,page:0,size:20});
  if(path==='/api/reflection/guides/claim')return reply(notices.guide?[{message:'合成日复盘引导',path:'/reflection?kind=DAY&date='+date}]:null);
  if(path==='/api/admin/operations/alerts')return reply(notices.admin?[{active:true},{active:false}]:[]);
  if(!/^\/api\/todos(?:\/|$)/.test(path))return reply([]);
  if(method==='GET'){
   const q=Object.fromEntries(new URLSearchParams(query));state.reads.push(q);
   if(state.hold)await state.hold;
   if(state.readFail)return reply({message:'合成读取失败'},503);
   return reply(state.data.filter(row=>(q.scope==='INBOX'||(row.dueDate!==null&&row.dueDate>=q.from&&row.dueDate<=q.to))&&row.deleted===(q.deleted==='true')));
  }
  const input=JSON.parse(body??'{}') as Partial<Todo>;state.writes.push({method,path,body:input});
  if(method==='POST'){
   const row=record('new-'+state.writes.length,input.title!,input);state.data=[row,...state.data];return reply(row,201);
  }
  const previous=state.data.find(row=>row.id===path.split('/').at(-1));
  if(state.conflict||!previous||input.version!==previous.version)return reply({message:'版本已变化，请重新读取。'},409);
  const next={...previous,...input,version:previous.version+1};
  state.data=state.data.map(row=>row.id===next.id?next:row);
  return reply(next);
 });
 await page.addInitScript(({id,url,theme,showRelease})=>{
  localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(url)}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
  if(!showRelease)localStorage.setItem('plan-platform:release-highlights-seen',JSON.stringify([JSON.stringify(['native','0.1.30',''])]));
  const win=window as unknown as {todoBridge:(cmd:string,args:unknown)=>unknown};
  Object.assign(win,{isTauri:true,__TAURI_INTERNALS__:{invoke:(cmd:string,args:unknown)=>win.todoBridge(cmd,args)}});
 },{id:user.id,url,theme,showRelease});
 await page.goto('/#/help');
 await expect(page.locator('#main-content').getByRole('link',{name:'反馈与诊断',exact:true})).toBeVisible();
 return state;
}
async function selectRange(page:Page,label:string){
 await page.getByRole('combobox',{name:'日期范围'}).click();
 await page.getByRole('option',{name:label,exact:true}).click();
}

test('Starbound learning notices share the standard card on all six entry points',async({page},info)=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 const state=await fixture(page,[],'stars',true,true);await inbox(page);
 const teaching=page.getByRole('complementary',{name:'首次使用教学'});
 const release=page.getByRole('status',{name:'本版更新亮点'});
 const reminder=page.getByRole('complementary',{name:'站内事项提醒'});
 const start=teaching.getByRole('link',{name:'开始教学'});
 const later=teaching.getByRole('button',{name:'稍后再看'});
 await expect(teaching).toContainText('第一次使用今日待办？');
 const expectGuidance=async()=>{
  await expect(teaching.locator('.pc-work-notice-copy p')).toHaveText('4 步练习，使用示例数据。');
  await expect(teaching.locator('.learning-reopen')).toHaveText('随时从“使用教学”重新打开。');
 };
 await expect(start).toHaveClass(/\bprimary\b/);
 await expect(later).toHaveClass(/notice-quiet/);
 const measure=(node:Element)=>{
  const css=getComputedStyle(node);
  const square=node.querySelector('.pc-work-notice-icon')!.getBoundingClientRect();
  return {paper:css.backgroundColor,rule:css.borderInlineStartColor,ruleWidth:css.borderInlineStartWidth,icon:[square.width,square.height],
   actions:[...node.querySelectorAll('.pc-work-notice-actions .btn')].map(btn=>{const {left,width,height}=btn.getBoundingClientRect();return [left,width,height];})};
 };
 for(const width of [1282,410]){
  await page.setViewportSize({width,height:860});
  await expect(reminder).toBeVisible();await expect(release).toBeVisible();
  await expectGuidance();
  expect(await teaching.evaluate(measure)).toEqual(await release.evaluate(measure));
  expect(await teaching.evaluate(measure)).toEqual(await reminder.evaluate(measure));
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  await page.screenshot({path:info.outputPath(`star-learning-stack-${width}.png`)});
 }
 await start.focus();
 await page.keyboard.press('Tab');
 await expect(later).toBeFocused();await expect(later).toHaveCSS('outline-style','solid');
 await page.keyboard.press('Enter');
 await expect(teaching).toHaveCount(0);
 await page.goto('/#/help');await inbox(page);await expect(teaching).toHaveCount(0);
 for(const [path,id] of [['/plans','plan'],['/routes','route'],['/ai','ai'],['/templates','template'],['/sync','sync']]){
  await page.evaluate(target=>location.hash=target,path);
  await expect(start).toHaveAttribute('href',`#/learn/${id}`);
  await expect(start).toHaveClass(/\bprimary\b/);
  await expect(teaching).not.toHaveClass(/pc-work-notice--compact/);
  for(const width of [1282,410]){
   await page.setViewportSize({width,height:860});
   await expectGuidance();
   expect(await teaching.evaluate(measure)).toEqual(await release.evaluate(measure));
  }
 }
 await start.press('Enter');await expect(page).toHaveURL(/#\/learn\/sync$/);
 expect(state.writes).toHaveLength(0);
});

test('Starbound learning notice audit aligns reflection and single-action operations cards',async({page,browser})=>{
 await fixture(page,[],'stars',true,false,{guide:true});await inbox(page);
 const guide=page.getByRole('complementary',{name:'日复盘引导'});
 const release=page.getByRole('status',{name:'本版更新亮点'});
 await expect(guide).toHaveClass(/pc-work-notice--paired/);
 await expect(guide).toContainText('合成日复盘引导');
 await expect(guide.getByRole('link',{name:'回顾今天'})).toHaveAttribute('href','#/reflection?kind=DAY&date='+date);
 const background=await release.evaluate(el=>getComputedStyle(el).backgroundColor);
 await expect(guide).toHaveCSS('background-color',background);
 await guide.getByRole('button',{name:'暂时不用'}).press('Enter');
 await expect(guide).toHaveCount(0);
 const desktop=await browser.newPage({baseURL:new URL(page.url()).origin});
 try{
  await fixture(desktop,[],'stars',false,false,{admin:true});
  await desktop.goto('/#/admin');
  const ops=desktop.locator('.pc-work-notice--operations');
  await expect(ops).toContainText('有 1 项运行状态需要关注');
  await expect(ops).not.toHaveClass(/compact|paired/);
  await expect(ops).toHaveCSS('border-inline-start-width','3px');
  await expect(ops).toHaveCSS('background-color',background);
  await expect(ops.getByRole('link')).toHaveCount(1);
  await expect(ops.getByRole('link')).toHaveAttribute('href','#/admin/operations');
 }finally{await desktop.close();}
});

test('Starbound todo surfaces keep independent groups and focus without changing state colors',async({page},info)=>{
 const state=await fixture(page,Array.from({length:14},(_,i)=>record('theme-'+i,'待办样例 '+i,{done:i>=7})),'stars');
 await inbox(page);
 const root=page.locator('.pc-todos--star');
 await expect(root.locator('.pc-todo-quick')).toHaveCSS('background-color','rgb(245, 237, 248)');
 const open=statusSwitch(page,'待完成'), done=statusSwitch(page,'已完成');
 await expect(open).toHaveAttribute('aria-pressed','true');
 await expect(open).toHaveCSS('background-color','rgb(83, 52, 135)');
 await expect(root.locator('.pc-todo-item>input').first()).toHaveCSS('accent-color','rgb(143, 69, 111)');
 await expect(root.locator('.pc-todo-actions .danger').first()).toHaveCSS('color','rgb(173, 40, 75)');
 await group(page,'待完成').getByRole('button',{name:'下一页'}).click();
 await open.focus();
 await page.keyboard.press('Tab');
 await expect(done).toBeFocused();
 await expect(done).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await page.keyboard.press('Space');
 await expect(done).toHaveAttribute('aria-pressed','true');
 await expect(group(page,'已完成').getByText('1 / 2 页')).toBeVisible();
 await expect(group(page,'已完成').locator('.pc-todo-item--done')).toHaveCount(6);
 await open.press('Enter');
 await expect(group(page,'待完成').getByText('2 / 2 页')).toBeVisible();
 await root.getByLabel('快速记录').fill('新的随手记');
 await root.getByRole('button',{name:'记一件事'}).click();
 await expect.poll(()=>state.writes.at(-1)?.body).toMatchObject({title:'新的随手记',dueDate:null});
 await page.screenshot({path:info.outputPath('star-todos-wide.png')});
 await page.setViewportSize({width:410,height:780});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(410);
 await done.press('Enter');
 await page.screenshot({path:info.outputPath('star-todos-410.png')});
});

test('Starbound todo surfaces stay off simple Windows and ordinary star Web',async({page,browser})=>{
 await fixture(page,[record('regular','简约待办')]);await inbox(page);
 await expect(page.getByText('简约待办',{exact:true})).toBeVisible();
 await expect(page.locator('.pc-todos--star')).toHaveCount(0);
 const web=await browser.newPage();
 try{
  await web.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),user.id);
  await web.route('**/api/**',req=>{
   const data:Record<string,unknown>={'/api/auth/config':{apiVersion:1,serverVersion:'0.1.32'},'/api/auth/refresh':{accessToken:'synthetic-web-todo',user},'/api/auth/me':user,'/api/todos':[record('web','网页星主题待办')]};
   return req.fulfill({json:data[new URL(req.request().url()).pathname]??[]});
  });
  await web.goto(new URL('/todos?date='+date,page.url()).href);
  await expect(web.getByText('网页星主题待办',{exact:true})).toBeVisible();
  await expect(web.locator('.pc-todos--star')).toHaveCount(0);
 }finally{await web.close();}
});

test('PC inbox records without a date by default and the sheet can set or clear the date',async({page},info)=>{
 const f=await fixture(page,[record('read','阅读资料'),record('previous','很久以前的待办',{dueDate:'2026-09-01'}),record('later','未来的待办',{dueDate:'2027-01-01'}),record('untimed','另一个无日期',{dueDate:null})]);
 await inbox(page);
 const quick=page.getByRole('textbox',{name:'快速记录'});
 const prompt=page.getByRole('complementary',{name:'首次使用教学'});
 await expect(prompt).toContainText('第一次使用今日待办');
 await expect(prompt.getByText('4 步练习，使用示例数据。')).toHaveCount(0);
 await expect(prompt).toHaveClass(/pc-work-notice--compact/);
 await expect(prompt.getByRole('link',{name:'开始教学'})).toHaveAttribute('href','#/learn/todo');
 await expect(page.getByRole('button',{name:'记一件事'})).toHaveClass(/primary/);
 await expect(group(page,'待完成').getByRole('heading',{name:'很久以前的待办'})).toBeVisible();
 await expect(group(page,'待完成').getByRole('heading',{name:'未来的待办'})).toBeVisible();
 await expect(page.getByRole('button',{name:/查看日期/})).toHaveCount(0);
 expect(f.reads.at(-1)).toEqual({scope:'INBOX',deleted:'false'});
 await quick.fill('合成速记'); await quick.press('Enter');
 await expect(group(page,'待完成').getByRole('heading',{name:'合成速记'})).toBeVisible();
 await expect(quick).toHaveValue('');
 expect(f.writes[0].body).toEqual({title:'合成速记',note:'',dueDate:null});
 await expect(group(page,'待完成').locator('article').filter({hasText:'合成速记'})).toContainText('未安排日期');
 const create=page.getByRole('button',{name:'添加待办',exact:true});
 await create.press('Enter');
 const sheet=page.getByRole('dialog',{name:'添加待办'});
 const title=sheet.getByRole('textbox',{name:'待办标题'});
 await expect(title).toBeFocused();
 await title.fill('带日期的合成待办');
 await sheet.getByRole('textbox',{name:'备注'}).fill('只保存合成备注。');
 await sheet.getByRole('button',{name:/安排日期/}).click();
 await page.getByRole('dialog',{name:'选择安排日期（选填）'}).locator('[data-day="2026-12-02"]').click();
 await page.screenshot({path:info.outputPath('todos-sheet.png')});
 await sheet.getByRole('button',{name:'保存待办'}).click();
 await expect(sheet).toBeHidden();
 await expect(page.getByText('已添加待办，安排在 2026-12-02。')).toBeVisible();
 expect(f.writes[1].body).toMatchObject({title:'带日期的合成待办',note:'只保存合成备注。',dueDate:'2026-12-02'});
 await expect(page.getByRole('link',{name:'查询更早的待办历史'})).toHaveAttribute('href','#/organize');
 await expect(page.getByRole('link',{name:'使用 AI 构建今日待办'})).toHaveAttribute('href','#/ai?mode=TODO');
 const newRow=group(page,'待完成').locator('article').filter({hasText:'带日期的合成待办'});
 await expect(newRow.getByRole('link',{name:'AI 调整'})).toBeVisible();
 await newRow.getByRole('button',{name:'编辑'}).click();
 const edit=page.getByRole('dialog',{name:'编辑待办'});
 await edit.getByRole('button',{name:'清除日期'}).click();
 await expect(edit.getByText(/使用 AI 调整，请先安排日期/)).toBeVisible();
 await edit.getByRole('button',{name:'保存待办'}).click();
 await expect(edit).toBeHidden();
 expect(f.writes[2].body).toMatchObject({dueDate:null,note:'只保存合成备注。',version:1});
 await expect(newRow.getByRole('link',{name:'AI 调整'})).toHaveCount(0);
 await create.click();await title.fill('取消不保存');await page.keyboard.press('Escape');
 await expect(sheet).toBeHidden();
 expect(f.writes).toHaveLength(3);
 await page.screenshot({path:info.outputPath('todos-wide.png')});
});

test('Starbound fields to-do quick entry and search keep their native behavior',async({page})=>{
 const f=await fixture(page,[record('read','阅读资料')],'stars');await inbox(page);
 const quick=page.getByRole('textbox',{name:'快速记录'}),search=page.getByRole('searchbox',{name:'搜索'});
 await expect(quick).toHaveCSS('border-top-color','rgb(188, 170, 207)');await expect(search).toHaveCSS('border-top-color','rgb(188, 170, 207)');
 await quick.fill('相册整理');await quick.press('Enter');
 await expect(group(page,'待完成').getByRole('heading',{name:'相册整理'})).toBeVisible();
 expect(f.writes[0].body).toEqual({title:'相册整理',note:'',dueDate:null});
 await search.fill('相册');await expect(group(page,'待完成').getByRole('heading',{name:'阅读资料'})).toHaveCount(0);
 await search.fill('');await expect(group(page,'待完成').getByRole('heading',{name:'阅读资料'})).toBeVisible();
});

test('Starbound alignment keeps the todo quick, date and search actions together',async({page})=>{
 await fixture(page,[record('a','测试待办')],'stars');await inbox(page);
 const quick=page.getByRole('textbox',{name:'快速记录'}),action=page.getByRole('button',{name:'记一件事'});
 await sameCenter(quick,action);
 await selectRange(page,'指定日期');
 const search=await rect(page.getByRole('searchbox',{name:'搜索'}));
 const datePicker=await rect(page.getByRole('button',{name:/查看日期/}));
 const range=await rect(page.getByRole('combobox',{name:'日期范围'}));
 expect.soft(Math.abs(search.y+search.height-datePicker.y-datePicker.height)).toBeLessThanOrEqual(1);
 expect.soft(Math.abs(search.y+search.height-range.y-range.height)).toBeLessThanOrEqual(1);
 await page.getByRole('button',{name:'添加待办',exact:true}).click();
 const sheet=page.getByRole('dialog',{name:'添加待办'}),opener=sheet.getByRole('button',{name:/安排日期/});
 await opener.click();await page.getByRole('dialog',{name:'选择安排日期（选填）'}).getByRole('button',{name:'今天',exact:true}).click();
 const clear=sheet.getByRole('button',{name:'清除日期',exact:true});
 await sameCenter(opener,clear);
 await page.setViewportSize({width:410,height:700});
 await sameCenter(opener,clear);
 await clear.click();await expect(clear).toHaveCount(0);
});

test('PC trash confirmation cancels without a write and preserves versions and errors',async({page})=>{
 const f=await fixture(page,[record('undated','无日期移除',{dueDate:null})]);await inbox(page);
 const open=page.getByRole('button',{name:'移入回收站',exact:true});await open.click();
 const confirm=page.getByRole('dialog',{name:'移入待办回收站？'});
 await confirm.getByRole('button',{name:'取消'}).click();expect(f.writes).toHaveLength(0);await expect(open).toBeFocused();
 f.conflict=true;await open.click();await confirm.getByRole('button',{name:'移入回收站'}).click();
 await expect(confirm.getByRole('alert')).toContainText('版本已变化');
 f.conflict=false;await confirm.getByRole('button',{name:'移入回收站'}).click();await expect(confirm).toBeHidden();
 expect(f.writes.map(write=>write.body)).toEqual(Array(2).fill({title:'无日期移除',note:'',dueDate:null,done:false,deleted:true,version:1}));
 await selectRange(page,'回收站');await expect(page.getByText('无日期移除')).toBeVisible();
});

test('PC completion and reopening use the correct versions, clear grouping and honest failure feedback',async({page})=>{
 const f=await fixture(page,[record('one','合成练习',{version:7})]);await hash(page);
 const open=group(page,'待完成'),done=group(page,'已完成');
 const complete=open.getByRole('checkbox',{name:'完成 合成练习'});
 const doneSwitch=statusSwitch(page,'已完成'),openSwitch=statusSwitch(page,'待完成');
 await expect(openSwitch).toHaveAttribute('aria-pressed','true');
 await expect(doneSwitch).toHaveAttribute('aria-pressed','false');
 f.conflict=true;await complete.press('Space');
 await expect(page.getByRole('alert')).toContainText('版本已变化');
 await expect(complete).not.toBeChecked();
 await expect(doneSwitch).toContainText('0 项');
 f.conflict=false;await complete.press('Space');
 await expect(page.getByText('已完成待办。')).toBeVisible();
 await expect(open.getByRole('heading',{name:'合成练习'})).toHaveCount(0);
 await expect(doneSwitch).toContainText('1 项');await expect(openSwitch).toBeFocused();
 await doneSwitch.press('Enter');
 await done.getByRole('checkbox',{name:'重新打开 合成练习'}).press('Space');
 await expect(page.getByText('已重新打开待办。')).toBeVisible();
 await expect(doneSwitch).toBeFocused();
 await expect(openSwitch).toContainText('1 项');
 await openSwitch.press('Enter');
 await expect(complete).not.toBeChecked();
 expect(f.writes.map(entry=>[entry.body.version,entry.body.done])).toEqual([[7,true],[7,true],[8,false]]);
});

test('PC independent pagination, grouped search, recent range, and trash keep their actions in a narrow window',async({page},info)=>{
 const data=[...Array.from({length:8},(_,i)=>record('open'+i,'待办 '+i)),
  ...Array.from({length:8},(_,i)=>record('done'+i,'完成 '+i,{done:true,note:i===7?'唯一笔记':''})),
  record('earlier','更早的待办',{dueDate:'2026-11-06'}),record('trash','回收项',{deleted:true})];
 const f=await fixture(page,data);await hash(page);
 const open=group(page,'待完成'),done=group(page,'已完成');
 await expect(open.locator('article')).toHaveCount(6);
 const openSwitch=statusSwitch(page,'待完成'),doneSwitch=statusSwitch(page,'已完成');
 await expect(doneSwitch).toContainText('8 项');
 await expect(done.getByRole('heading',{name:'完成 0'})).toHaveCount(0);
 await open.getByRole('button',{name:'下一页'}).press('Enter');
 await expect(open.locator('article')).toHaveCount(2);
 await doneSwitch.press('Enter');
 await expect(done.locator('article')).toHaveCount(6);
 await done.getByRole('button',{name:'下一页'}).click();
 await expect(done.getByRole('heading',{name:'完成 7'})).toBeVisible();
 await openSwitch.press('Enter');
 await expect(open.getByRole('navigation')).toContainText('2 / 2 页');
 await doneSwitch.press('Enter');
 await expect(done.getByRole('navigation')).toContainText('2 / 2 页');
 const search=page.getByRole('searchbox',{name:'搜索'});
 await search.fill('唯一笔记');
 await expect(doneSwitch).toContainText('1 项');
 await expect(openSwitch).toContainText('0 项');
 await expect(done.getByRole('heading',{name:'完成 7'})).toBeVisible();
 await expect(done.getByRole('navigation')).toHaveCount(0);
 await openSwitch.press('Enter');await expect(open.getByText('没有匹配的待办。')).toBeVisible();
 await doneSwitch.press('Enter');await expect(done.getByRole('heading',{name:'完成 7'})).toBeVisible();
 await search.clear();await openSwitch.press('Enter');await expect(open.locator('article')).toHaveCount(6);
 await selectRange(page,'截至此日的近 31 天');
 await expect.poll(()=>f.reads.at(-1)).toEqual({from,to:date,deleted:'false'});
 await selectRange(page,'回收站');
 const trash=group(page,'待办回收站');
 await expect(trash.getByRole('heading',{name:'回收项'})).toBeVisible();
 await expect(page.getByRole('group',{name:'待办分组'})).toHaveCount(0);
 await expect(page.getByRole('textbox',{name:'快速记录'})).toHaveCount(0);
 await trash.getByRole('button',{name:'恢复待办'}).click();
 await expect(trash.getByText('回收站为空。')).toBeVisible();
 expect(f.writes.at(-1)?.body).toMatchObject({deleted:false,version:1});
 await selectRange(page,'指定日期');await page.setViewportSize({width:390,height:720});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await expect(openSwitch).toBeInViewport({ratio:1});
 await expect(doneSwitch).toBeInViewport({ratio:1});
 const bounds=await page.getByRole('group',{name:'待办分组'}).getByRole('button').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
 expect(bounds[0].top).toBeCloseTo(bounds[1].top);
 await page.screenshot({path:info.outputPath('todos-narrow.png')});
});

test('PC separates loading, recovery, undated deep links and the real offline queue',async({page},info)=>{
 const state=await fixture(page,[record('offline','本机练习',{note:'旧备注',dueDate:null})]);
 let release!:()=>void;
 state.hold=new Promise<void>(done=>{release=done;});state.readFail=true;
 await inbox(page,'offline');
 await expect(page.getByText('正在读取待办…')).toBeVisible();
 await expect(page.getByText('没有待完成的待办。')).toHaveCount(0);
 release();state.hold=null;
 await expect(page.getByText('合成读取失败')).toBeVisible();
 state.readFail=false;await page.getByRole('button',{name:'重新读取待办'}).click();
 const sheet=page.getByRole('dialog',{name:'编辑待办'});
 await expect(sheet.getByRole('textbox',{name:'待办标题'})).toHaveValue('本机练习');
 await page.keyboard.press('Escape');await expect(sheet).toBeHidden();
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 const reads=state.reads.length;
 await group(page,'待完成').getByRole('checkbox',{name:'完成 本机练习'}).press('Space');
 await expect(page.getByText('改动已保存在本机，联网后可在同步中心提交。')).toBeVisible();
 await expect(page.getByText('正在查看本机缓存。')).toBeVisible();
 const quick=page.getByRole('textbox',{name:'快速记录'});
 await quick.fill('离线速记');await quick.press('Enter');
 const notice=page.getByRole('complementary',{name:'离线入队提示'});
 await expect(notice.getByRole('status')).toContainText('已存到这台设备');
 const local=group(page,'待完成').locator('article').filter({hasText:'离线速记'});
 await expect(local).toContainText('未安排日期');
 await expect(local.getByRole('link',{name:'本地修改 · 待同步'})).toBeVisible();
 const done=group(page,'已完成');await statusSwitch(page,'已完成').click();
 await expect(done.getByRole('link',{name:'本地修改 · 待同步'})).toHaveAttribute('href','#/sync');
 await expect(done.getByRole('checkbox',{name:'重新打开 本机练习'})).toBeDisabled();
 expect(state.writes).toHaveLength(0);expect(state.reads).toHaveLength(reads);
 await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width:410,height:540});
 await expect(notice.getByRole('link',{name:'查看队列'})).toHaveCSS('transition-duration','0s');
 await expect(notice.getByRole('link',{name:'查看队列'})).toBeInViewport();
 await page.screenshot({path:info.outputPath('in-app-queue-short.png')});
 await notice.getByRole('link',{name:'查看队列'}).press('Enter');await expect(page).toHaveURL(/#\/sync$/);
 await expect(notice).toBeHidden({timeout:6500});
 const connection=page.getByRole('complementary',{name:'连接状态'});
 await expect(connection).toContainText('离线工作区');
 await expect(connection).toHaveClass(/pc-work-notice--offline/);
 const offlinePending=connection.getByRole('link',{name:'待同步 2'}),offlineFeedback=connection.getByRole('link',{name:'反馈与诊断'});
 await expect(offlinePending).toHaveCSS('text-decoration-line','none');await expect(offlineFeedback).toHaveCSS('text-decoration-line','none');
 await expect(offlinePending).not.toHaveClass(/primary/);await expect(offlineFeedback).not.toHaveClass(/primary/);
 const teaching=page.getByRole('complementary',{name:'首次使用教学'});
 await expect(teaching).toHaveClass(/pc-work-notice--learning/);
 await page.screenshot({path:info.outputPath('offline-learning-short.png')});
 const restart=connection.getByRole('button',{name:'恢复连接'});
 state.reconnectFailure=true;await restart.press('Enter');
 await expect(connection.getByRole('status')).toHaveText('未能恢复连接，请检查网络后重试。');
 await expect(offlinePending).toBeVisible();
 state.reconnectFailure=false;
 let releaseReconnect!:()=>void;
 state.reconnectHold=new Promise<void>(resolve=>{releaseReconnect=resolve;});
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await restart.focus();await expect(restart).toBeFocused();await restart.press('Enter');
 await expect(connection.getByRole('button',{name:'检查连接中…'})).toBeDisabled();
 releaseReconnect();state.reconnectHold=null;
 await expect(connection).toContainText('已连接服务器');
 const pending=connection.getByRole('link',{name:'待同步 2'}),feedback=connection.getByRole('link',{name:'反馈与诊断'});
 state.reminderEnabled=true;await page.evaluate(()=>window.dispatchEvent(new Event('plan-platform:reminders-changed')));
 const reminder=page.getByRole('complementary',{name:'站内事项提醒'});
 await expect(reminder).toContainText('有 3 项未完成事项');
 await inbox(page);
 await expect(teaching).toHaveClass(/pc-work-notice--compact/);
 for(const width of [1282,410,320]){
  await page.setViewportSize({width,height:width===1282?840:540});
  await expect(connection).toHaveClass(/pc-work-notice--connection/);
  await expect(pending).toHaveCSS('text-decoration-line','none');await expect(feedback).toHaveCSS('text-decoration-line','none');
  const [a,b]=await Promise.all([pending.boundingBox(),feedback.boundingBox()]);
  expect(a!.x).toBeLessThan(b!.x);
  expect(Math.abs(a!.y-b!.y)).toBeLessThan(2);
  const [base,items,lesson]=await Promise.all([connection.boundingBox(),reminder.boundingBox(),teaching.boundingBox()]);
  for(const card of [lesson,items]){expect(Math.abs(base!.x-card!.x)).toBeLessThan(2);expect(Math.abs(base!.width-card!.width)).toBeLessThan(2);}
  expect(items!.y-(base!.y+base!.height)).toBeLessThanOrEqual(5);
  expect(lesson!.y-(items!.y+items!.height)).toBeLessThanOrEqual(5);
  expect(lesson!.height).toBeLessThan(items!.height);
  const columns=await Promise.all([connection,reminder,teaching].map(card=>card.locator('.pc-work-notice-actions .btn').evaluateAll(buttons=>buttons.map(button=>{
   const rect=button.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(button);
   const text=range.getBoundingClientRect();
   return {left:rect.left,right:rect.right,center:rect.x+rect.width/2,textCenter:text.x+text.width/2};
  }))));
  for(const pair of columns){
   expect(pair).toHaveLength(2);
   for(const [index,action] of pair.entries()){
    for(const edge of ['left','right','center'] as const)expect(Math.abs(action[edge]-columns[0][index][edge])).toBeLessThan(2);
    expect(Math.abs(action.center-action.textCenter)).toBeLessThan(2);
   }
  }
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(width!==320)await page.screenshot({path:info.outputPath(width===1282?'connection-wide.png':'connection-short.png')});
 }
 const dismiss=teaching.getByRole('button',{name:'稍后再看'});
 await dismiss.focus();await expect(dismiss).toBeFocused();
 await dismiss.press('Enter');await expect(teaching).toHaveCount(0);
 await feedback.press('Enter');await expect(page).toHaveURL(/#\/feedback$/);
 await pending.press('Enter');await expect(page).toHaveURL(/#\/sync$/);
 await expect(pending).toBeVisible();
 expect(state.writes).toHaveLength(0);
});

test('polish: the PC update highlights align with the two standard notice cards',async({page},info)=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 const state=await fixture(page,[record('notice-seed','用于读取缓存的合成待办')],'simple',true);await inbox(page);
 await expect(page.getByRole('heading',{name:'用于读取缓存的合成待办'})).toBeVisible();
 const connection=page.getByRole('complementary',{name:'连接状态'});
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await expect(connection).toContainText('离线工作区');
 const quick=page.getByRole('textbox',{name:'快速记录'});await quick.fill('通知布局合成待办');await quick.press('Enter');
 await expect(connection.getByRole('link',{name:'待同步 1'})).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));await connection.getByRole('button',{name:'恢复连接'}).click();
 await expect(connection).toContainText('已连接服务器');
 state.reminderEnabled=true;await page.evaluate(()=>window.dispatchEvent(new Event('plan-platform:reminders-changed')));
 const reminder=page.getByRole('complementary',{name:'站内事项提醒'}),release=page.getByRole('status',{name:'本版更新亮点'});
 await expect(release).toContainText('本版更新亮点 0.1.30');
 await expect(release).toHaveClass(/pc-work-notice--paired/);await expect(release).not.toHaveClass(/pc-work-notice--compact/);
 const compactTeaching=page.getByRole('complementary',{name:'首次使用教学'});
 await expect(compactTeaching).toHaveClass(/pc-work-notice--compact/);
 await expect(compactTeaching.locator('.pc-work-notice-copy p,.learning-reopen')).toHaveCount(0);
 const history=release.getByRole('link',{name:'查看版本说明'});
 await expect(history).toHaveClass(/\bprimary\b/);await expect(history).toHaveCSS('text-decoration-line','none');
 await expect(release.getByRole('button',{name:'知道了'})).toHaveClass(/notice-quiet/);
 await expect(page.locator('.pc-work-notice--queue')).toBeHidden({timeout:6500});
 await page.mouse.move(0,0);
 for(const width of [1282,410]){
  await page.setViewportSize({width,height:width===1282?860:650});
  const cards=await Promise.all([connection,release,reminder].map(card=>card.evaluate(node=>({
   background:getComputedStyle(node).backgroundColor,border:getComputedStyle(node).borderInlineStartColor,
   actions:[...node.querySelectorAll('.pc-work-notice-actions .btn')].map(button=>{
    const {left,right,height}=button.getBoundingClientRect();
    return {left,right,height,color:getComputedStyle(button).backgroundColor};
   })
  }))));
  for(const card of cards){
   expect(card.background).toBe(cards[0].background);expect(card.border).toBe(cards[0].border);expect(card.actions).toHaveLength(2);
   for(const [i,action] of card.actions.entries()){
    for(const key of ['left','right','height'] as const)expect(Math.abs(action[key]-cards[0].actions[i][key])).toBeLessThan(2);
    expect(action.color).toBe(cards[0].actions[i].color);
   }
  }
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath(`release-notice-${width}.png`)});
 }
 await release.getByRole('button',{name:'知道了'}).click();await expect(release).toBeHidden();expect(state.writes).toHaveLength(0);
});

test('connection notice keeps the online cache warning without inventing a queue',async({page})=>{
 await denyResponseCache(page);await fixture(page,[]);
 const bar=page.getByRole('complementary',{name:'连接状态'});
 await expect(bar).toContainText('已连接服务器');
 await expect(bar).toContainText('本地缓存不可用');
 await expect(bar.getByRole('link',{name:/待同步/})).toHaveCount(0);
 await expect(bar.getByRole('link',{name:'反馈与诊断'})).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await expect(bar).toContainText('离线工作区');
 await expect(bar).toContainText('本地缓存不可用');
});

test('work notice shows enabled and counted items, retains keyboard dismissal, and leaves the star theme unchanged',async({page,context},info)=>{
 const state=await fixture(page,[]);
 state.reminderEnabled=true;
 const notice=page.getByRole('complementary',{name:'站内事项提醒'});
 await page.evaluate(()=>window.dispatchEvent(new Event('plan-platform:reminders-changed')));
 await expect(notice).toContainText('有 3 项未完成事项');
 await expect(notice).toContainText('待办 · 今天、未来 2 天');
 await expect(notice).not.toContainText(/周期计划|逾期/);
 expect(state.reminderIncludes).toContain('2');
 await page.screenshot({path:info.outputPath('in-app-reminder-wide.png')});
 await notice.getByRole('link',{name:'查看事项'}).press('Enter');await expect(page).toHaveURL(/#\/overview$/);
 await notice.getByRole('button',{name:'今天不再提示'}).press('Enter');await expect(notice).toHaveCount(0);
 const readsBefore=state.reminderIncludes.length;
 await page.goto('/#/help');await page.reload();
 await expect.poll(()=>state.reminderIncludes.length).toBeGreaterThan(readsBefore);
 await expect(notice).toHaveCount(0);
 const old=await context.browser()!.newPage({baseURL:new URL(page.url()).origin});
 try{
  const legacy=await fixture(old,[],'stars');legacy.reminderEnabled=true;
  await old.evaluate(()=>window.dispatchEvent(new Event('plan-platform:reminders-changed')));
  await expect(old.locator('.in-app-reminder')).toContainText('3 项事项值得留意');
  await expect(old.locator('.pc-work-notice')).toHaveCount(0);
 }finally{await old.close();}
});

test('notice focus keeps the keyboard skip target without drawing a line around main',async({page},info)=>{
 await page.setViewportSize({width:1282,height:840});await fixture(page,[]);
 await inbox(page);await expect(page.getByRole('heading',{name:'今日待办',exact:true})).toBeVisible();
 const main=page.locator('main#main-content'),skip=page.getByRole('link',{name:'跳到主要内容'});
 const teaching=page.getByRole('complementary',{name:'首次使用教学'});
 await expect(teaching).toBeVisible();
 const geometry=()=>main.evaluate(el=>{
  const css=getComputedStyle(el),mainBox=el.getBoundingClientRect(),card=document.querySelector('.pc-work-notice--learning')?.getBoundingClientRect();
  return {active:document.activeElement?.id,focusVisible:el.matches(':focus-visible'),outlineStyle:css.outlineStyle,width:css.outlineWidth,offset:css.outlineOffset,color:css.outlineColor,mainTop:mainBox.top,cardBottom:card?.bottom};
 });
 await skip.focus();await skip.press('Enter');await expect(main).toBeFocused();
 const result=await geometry(),baseline=process.env.PLAN_EXPECT_MAIN_OUTLINE==='solid';
 await writeFile(info.outputPath('main-focus-geometry.json'),JSON.stringify(result,null,2));
 await page.screenshot({path:info.outputPath('notice-main-focus.png')});
 expect(result).toMatchObject({active:'main-content',focusVisible:true,outlineStyle:baseline?'solid':'none'});
 if(baseline){expect(result.width).toBe('2px');expect(result.mainTop-Number.parseFloat(result.offset)-Number.parseFloat(result.width)).toBeCloseTo(result.cardBottom!,0);}
 await page.keyboard.press('Tab');await expect(main.locator(':focus-visible')).toHaveCount(1);
 await skip.focus();
 const start=teaching.getByRole('link',{name:'开始教学'}),later=teaching.getByRole('button',{name:'稍后再看'});
 for(let i=0;i<30&&!(await start.evaluate(el=>document.activeElement===el));i++)await page.keyboard.press('Tab');
 await expect(start).toBeFocused();await expect(start).toHaveCSS('outline-style','solid');
 await page.keyboard.press('Tab');await expect(later).toBeFocused();await expect(later).toHaveCSS('outline-style','solid');
});

test('star theme keeps the original single-list state control and native input',async({page})=>{
 await denyResponseCache(page);
 await fixture(page,[record('old','原版待办')],'stars');await hash(page);
 await expect(page.getByRole('heading',{name:'原版待办'})).toBeVisible();
 await expect(page.getByRole('combobox',{name:'状态'})).toHaveValue('OPEN');
 await expect(page.locator('input[type=date]').first()).toHaveValue(date);
 await expect(page.locator('.pc-todos')).toHaveCount(0);
 await expect(page.getByRole('complementary',{name:'首次使用教学'})).not.toHaveClass(/learning-prompt-route-compact/);
 await expect(page.getByRole('complementary',{name:'首次使用教学'})).toHaveClass(/learning-prompt/);
 await expect(page.locator('.pc-work-notice--learning')).toHaveCount(0);
 await expect(page.locator('.connection-bar')).toContainText('本地缓存不可用');
 await expect(page.locator('.pc-work-notice--learning')).toHaveCount(0);
});

test('ordinary simple web preserves edit-on-arrival with the adapted controls',async({page})=>{
 await denyResponseCache(page);
 await page.route('**/api/**',request=>{
  const path=new URL(request.request().url()).pathname;
  const data:Record<string,unknown>={'/api/auth/config':{apiVersion:1,serverVersion:'0.1.26'},
   '/api/auth/refresh':{accessToken:'synthetic-web-todo',user},'/api/auth/me':user,
   '/api/todos':[record('web','网页合成待办',{note:'沿用原备注'})]};
  return request.fulfill({json:data[path]??[]});
 });
 await page.goto('/todos?date='+date+'&focus=web');
 const sheet=page.getByRole('dialog',{name:'编辑待办'});
 await expect(sheet.getByLabel('待办标题')).toHaveValue('网页合成待办');
 await expect(sheet.getByRole('button',{name:new RegExp('安排日期.*'+date)})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('combobox',{name:'日期范围'})).toContainText('指定日期');
 await expect(page.locator('.pc-todos')).toHaveCount(1);
 await expect(page.locator('.connection-bar')).toContainText('本地缓存不可用');
});
