import { test, expect, type Page } from '@playwright/test';

const day='2026-11-26', next='2026-11-27', server='http://127.0.0.1:43222';
const person={id:'synthetic-overview-user',email:'pc-overview@example.test',displayName:'提醒合成验收',role:'USER',emailVerified:true};
type Req={path:string;method:string;query:string|null;body:string|null};
const demo={enabled:false,includePlans:true,includeTodos:true,showOverdue:true,lookAheadDays:3,version:1};
async function fixture(page:Page,{theme='simple',empty=false}={}){
  await page.clock.setFixedTime(new Date(`${day}T04:00:00Z`));
  const seen:Req[]=[];
  let settings={...demo},failRoutes=false,holdItems=false,release:()=>void=()=>undefined,overdue=22;
  const reply=(body:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  await page.exposeBinding('pcOverviewApi',async(_,req:Req)=>{
    const p=req.path,q=new URLSearchParams(req.query??''),d=q.get('date')??day,pg=Number(q.get('page')??0);
    if(p==='/api/auth/config')return reply({registrationEnabled:false,invitationEnabled:true,todoEnabled:true});
    if(p==='/api/auth/refresh')return reply({accessToken:'synthetic-overview-session',expiresInSeconds:3600,user:person});
    if(p==='/api/dashboard/today')return reply({date:day,tasks:[],total:0,completed:0,actualSeconds:0,plannedMinutes:0});
    if(p.startsWith('/api/daily/'))seen.push(req);
    if(p==='/api/daily/summary')return reply({date:d,through:d,plan:{today:empty?0:21,overdue:empty?0:overdue,upcoming:empty?0:overdue},todo:{today:empty?0:1,overdue:0,upcoming:0},activeRoutes:empty?0:1});
    if(p==='/api/daily/items'){
      if(holdItems){holdItems=false;await new Promise<void>(resolve=>{release=resolve;});}
      if(q.get('bucket')==='OVERDUE'||q.get('bucket')==='UPCOMING'){
        const upcoming=q.get('bucket')==='UPCOMING';
        const total=empty||q.get('mode')==='TODO'?0:overdue;
        const content=Array.from({length:Math.max(0,Math.min(20,total-pg*20))},(_,index)=>{const n=pg*20+index+1;return {kind:'PLAN',id:`${q.get('bucket')}-${n}`,parentId:'plan-synthetic',title:`${upcoming?'即将到期':'逾期'}事项 ${n}`,parentName:'论文练习',dueDate:upcoming?next:'2026-11-25',status:'PENDING'};});
        return reply({content,page:pg,size:20,totalElements:total,totalPages:Math.ceil(total/20)});
      }
      const todo=q.get('mode')==='TODO', kind=todo?'TODO':'PLAN', content=empty||q.get('bucket')!=='TODAY'?[]:[{kind,id:`${kind}-${pg}`,parentId:'plan-synthetic',title:`${todo?'合成待办':'合成计划'} ${d} · 第 ${pg+1} 页`,parentName:todo?'':'论文练习',dueDate:d,status:'PENDING'}];
      return reply({content,page:pg,size:20,totalElements:content.length?(todo?1:21):0,totalPages:content.length?(todo?1:2):0});
    }
    if(p==='/api/daily/routes')return failRoutes?reply({message:'路线暂时无法读取'},503):reply({content:empty?[]:[{id:'route-synthetic',name:'合成吉他路线',completed:2,total:5}],page:pg,size:10,totalElements:empty?0:1,totalPages:empty?0:1});
    if(p==='/api/daily/reminders'){
      if(req.method==='PUT')settings={...JSON.parse(req.body??'{}'),version:settings.version+1};
      return reply(settings);
    }
    return reply([]);
  });
  await page.route('**/api/**',route=>route.abort());
  await page.addInitScript(({server,person,theme})=>{
    localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(server)}:${person.id}`,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
    const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;pcOverviewApi:(req:Req)=>Promise<unknown>};
    w.isTauri=true;w.__TAURI_INTERNALS__={invoke:async(cmd:string,args:{request:Req})=>cmd==='desktop_info'?{version:'0.1.30',serverUrl:server,updatesEnabled:false}:cmd==='desktop_request'?w.pcOverviewApi(args.request):cmd==='reminder_status'?{enabled:false}:null};
  },{server,person,theme});
  await page.goto('/#/');await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();
  return {seen,failRoutes:(on:boolean)=>{failRoutes=on;},hold:()=>{holdItems=true;},release:()=>release(),setOverdue:(n:number)=>{overdue=n;},open:async()=>{await page.evaluate(()=>{location.hash='/overview';});await expect(page.getByRole('heading',{name:'今日与提醒',exact:true})).toBeVisible();}};
}
async function choose(page:Page,name:string,value:string){await page.getByRole('combobox',{name,exact:true}).click();await page.getByRole('listbox').getByRole('option',{name:value,exact:true}).click();}

test('Starbound overview preserves item kind colors, category contrast and independent paging',async({page},info)=>{
 const f=await fixture(page,{theme:'stars'});await f.open();
 const root=page.locator('.pc-overview--star'), list=root.getByRole('region',{name:'汇总事项列表'});
 const categories=root.getByRole('navigation',{name:'事项日期分类'});
 const today=categories.getByRole('button',{name:/今日待完成/}),overdue=categories.getByRole('button',{name:/已逾期/});
 await expect(root.getByRole('heading',{name:'今日与提醒'})).toHaveCSS('color','rgb(81, 50, 128)');
 await expect(root.getByRole('region',{name:'事项筛选'})).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(list.getByRole('heading',{name:/合成计划.*第 1 页/})).toBeVisible();
 await expect(list.locator('.plan-tag-pill i')).toHaveCSS('background-color','rgb(0, 47, 167)');
 await expect(today).toHaveCSS('background-color','rgb(83, 52, 135)');
 await expect(today).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(today.locator('strong')).toHaveCSS('color','rgb(255, 255, 255)');
 await today.hover();await expect(today).toHaveCSS('background-color','rgb(67, 39, 111)');
 await expect(today).toHaveCSS('color','rgb(255, 255, 255)');
 await page.mouse.move(0,0);await today.focus();await page.keyboard.press('Tab');
 await expect(overdue).toBeFocused();await expect(overdue).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await page.keyboard.press('Enter');
 await expect(overdue).toHaveAttribute('aria-pressed','true');await expect(overdue).toHaveCSS('color','rgb(255, 255, 255)');
 await list.getByRole('button',{name:'下一页',exact:true}).click();
 await expect(list.getByRole('heading',{name:'逾期事项 6'})).toBeVisible();
 await page.screenshot({path:info.outputPath('star-overview-overdue-wide.png')});
 await page.setViewportSize({width:410,height:820});
 const upcoming=categories.getByRole('button',{name:/即将到期/});await upcoming.press('Enter');
 await expect(upcoming).toHaveAttribute('aria-pressed','true');await expect(upcoming).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(list.getByRole('heading',{name:'即将到期事项 1'})).toBeVisible();
 await list.getByRole('button',{name:'下一页',exact:true}).click();
 await expect(list.getByRole('heading',{name:'即将到期事项 6'})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(410);
 await page.screenshot({path:info.outputPath('star-overview-upcoming-410.png')});
 await today.press('Enter');await choose(page,'模式','今日待办');
 await expect(list.locator('.plan-tag-pill i')).toHaveCSS('background-color','rgb(14, 116, 144)');
 await expect(list.getByRole('link',{name:'查看并处理'})).toHaveAttribute('href',`#/todos?date=${day}&focus=TODO-0`);
 const settings=root.getByRole('button',{name:'站内提醒设置'});await settings.press('Enter');
 await expect(settings).toHaveAttribute('aria-expanded','true');await expect(settings).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(root.getByRole('button',{name:'保存提醒设置'})).toBeVisible();
 expect(f.seen.filter(req=>req.method==='PUT')).toHaveLength(0);
});

test('Starbound overview styles do not apply to Windows simple or ordinary star Web',async({page,browser})=>{
 const f=await fixture(page);await f.open();
 await expect(page.locator('.pc-overview')).toBeVisible();
 await expect(page.locator('.pc-overview--star')).toHaveCount(0);
 const web=await browser.newPage({baseURL:new URL(page.url()).origin});
 try{
  await web.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),person.id);
  await web.route('**/api/**',route=>{
   const replies:Record<string,unknown>={
    '/api/auth/config':{apiVersion:1,registrationEnabled:false},'/api/auth/refresh':{accessToken:'synthetic-overview',user:person},
    '/api/auth/me':person,'/api/daily/reminders':demo,'/api/daily/items':{content:[],page:0,totalElements:0,totalPages:0}
   };
   return route.fulfill({json:replies[new URL(route.request().url()).pathname]??[]});
  });
  await web.goto('/overview');
  await expect(web.locator('html')).toHaveAttribute('data-ui-theme','stars');
  await expect(web.getByRole('heading',{name:'今日与提醒',exact:true})).toBeVisible();
  await expect(web.locator('.pc-overview--star')).toHaveCount(0);
 }finally{await web.close();}
});

test('workbench uses the same query keys, restores page one after filter changes and ignores older results',async({page},info)=>{
  const f=await fixture(page);await f.open();
  const work=page.locator('.overview-workbench');
  const list=work.getByRole('region',{name:'汇总事项列表'});
  await expect(list.getByRole('heading',{name:/合成计划.*第 1 页/})).toBeVisible();
  const pill=list.locator('.plan-tag-pill');
  await expect(pill).toHaveText('周期计划');
  const planColor=await pill.locator('i').evaluate(e=>getComputedStyle(e).backgroundColor);
  await expect(work.getByRole('button',{name:/今日待完成/})).toContainText('22');
  await work.getByRole('button',{name:'下一页',exact:true}).click();
  await expect(list.getByRole('heading',{name:/第 2 页/})).toBeVisible();
  await page.getByRole('button',{name:/查看日期/}).click();
  await page.locator(`[data-day="${next}"]`).click();
  await expect(work.getByRole('button',{name:/所选日期待完成/})).toBeVisible();
  await expect(list.getByRole('heading',{name:`合成计划 ${next} · 第 1 页`})).toBeVisible();
  f.hold();await choose(page,'提前查看','未来 7 天');
  await expect(work.getByText('正在读取事项…')).toBeVisible();
  await choose(page,'模式','今日待办');
  const title=list.getByRole('heading',{name:`合成待办 ${next} · 第 1 页`});await expect(title).toBeVisible();
  f.release();await expect(title).toBeVisible();
  const params=new URLSearchParams(f.seen.filter(r=>r.path.endsWith('/items')).at(-1)?.query??'');
  expect(Object.fromEntries(params)).toEqual({date:next,days:'7',bucket:'TODAY',mode:'TODO',page:'0',size:'20'});
  const link=list.getByRole('link',{name:'查看并处理'});await expect(link).toHaveAttribute('href',`#/todos?date=${next}&focus=TODO-0`);await expect(link).toHaveCSS('text-decoration-line','none');
  await expect(pill).toHaveText('今日待办');await expect(pill).toHaveCSS('border-radius','999px');
  expect(await pill.locator('i').evaluate(e=>getComputedStyle(e).backgroundColor)).not.toBe(planColor);
  await expect(page.locator('.overview-routes')).toHaveCount(0);
  const route=page.getByRole('link',{name:'继续路线',exact:true});
  await expect(route).toHaveCount(1);await expect(route).toHaveAttribute('href','#/routes');
  expect(f.seen.some(r=>r.path.endsWith('/routes'))).toBe(false);
  await page.screenshot({path:info.outputPath('overview-desktop.png'),fullPage:true});
  await route.click();await expect(page.getByRole('heading',{name:'继续路线',exact:true})).toBeVisible();
});

test('reminder opt-in preserves draft on canceled reload and disables saving offline',async({page,context},info)=>{
  const f=await fixture(page);await f.open();
  await expect(page.getByRole('heading',{name:/合成计划/})).toBeVisible();
  await page.getByRole('button',{name:'站内提醒设置',exact:true}).click();
  const enable=page.getByLabel('启用站内提醒'),ahead=page.getByLabel('提前提醒天数'),save=page.getByRole('button',{name:'保存提醒设置'});
  await expect(enable).not.toBeChecked();await enable.check();await ahead.fill('7');
  page.once('dialog',d=>d.dismiss());await page.getByRole('button',{name:'读取云端设置',exact:true}).click();await expect(ahead).toHaveValue('7');
  await save.click();await expect(page.getByText(/站内提醒设置已保存/)).toBeVisible();
  expect(f.seen.filter(r=>r.method==='PUT').map(r=>JSON.parse(r.body??''))).toEqual([{...demo,enabled:true,lookAheadDays:7}]);
  await context.setOffline(true);
  await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await expect(save).toBeDisabled();
  await page.setViewportSize({width:410,height:690});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('overview-offline-narrow.png'),fullPage:true});
});

test('simple theme keeps the item empty state; alternate theme retains native filters and the route list',async({page},info)=>{
  const f=await fixture(page,{empty:true});await f.open();
  await expect(page.getByText('这个分类没有未完成事项。')).toBeVisible();
  await page.screenshot({path:info.outputPath('overview-empty.png'),fullPage:true});
  const alternate=await page.context().newPage();
  const other=await fixture(alternate,{theme:'stars'});other.failRoutes(true);await other.open();
  await expect(alternate.locator('html')).toHaveAttribute('data-ui-theme','stars');
  await expect(alternate.locator('.pc-overview')).toHaveCount(0);await expect(alternate.locator('input[type=date]')).toBeVisible();
  await expect(alternate.getByRole('button',{name:'站内提醒设置',exact:true})).toHaveCount(0);
  await expect(alternate.locator('#reminder-settings')).toBeVisible();
  await expect(alternate.getByRole('alert').filter({hasText:'路线暂时无法读取'})).toBeVisible();
  await expect(alternate.locator('.overview-workbench article .tag')).toHaveText('周期计划');
  other.failRoutes(false);await alternate.getByRole('button',{name:'重新读取路线'}).click();
  await expect(alternate.getByRole('heading',{name:'合成吉他路线'})).toBeVisible();
  expect(Object.fromEntries(new URLSearchParams(other.seen.filter(r=>r.path.endsWith('/routes')).at(-1)?.query??''))).toEqual({page:'0',size:'10'});
});

test('overdue uses five rows with the same 20-row server batches, including last page, shrink and filter reset',async({page},info)=>{
  const f=await fixture(page);await f.open();
  const region=page.getByRole('region',{name:'汇总事项列表'}),rows=region.locator('article h2');
  const nextPage=region.getByRole('button',{name:'下一页'}),previous=region.getByRole('button',{name:'上一页'});
  const reads=()=>f.seen.filter(r=>r.path==='/api/daily/items').map(r=>new URLSearchParams(r.query??'')).filter(q=>q.get('bucket')==='OVERDUE');
  await page.getByRole('button',{name:/已逾期/}).click();await expect(rows).toHaveCount(5);
  await expect(region.getByText('共 22 项 · 第 1 / 5 页')).toBeVisible();await expect(previous).toBeDisabled();
  await page.screenshot({path:info.outputPath('overview-overdue-five.png')});
  for(let i=0;i<3;i++)await nextPage.click();
  await expect(rows.first()).toHaveText('逾期事项 16');expect(reads().map(q=>q.get('page'))).toEqual(['0']);
  f.hold();await nextPage.click();await expect(region.getByText('正在读取事项…')).toBeVisible();f.release();
  await expect(rows).toHaveText(['逾期事项 21','逾期事项 22']);await expect(nextPage).toBeDisabled();
  expect(reads().map(q=>`${q.get('page')}/${q.get('size')}`)).toEqual(['0/20','1/20']);
  f.setOverdue(6);await page.getByRole('button',{name:'刷新事项'}).click();
  await expect(rows).toHaveText(['逾期事项 6']);await expect(region.getByText('共 6 项 · 第 2 / 2 页')).toBeVisible();
  expect(reads().slice(-2).map(q=>q.get('page'))).toEqual(['1','0']);
  await choose(page,'模式','周期计划');await expect(rows.first()).toHaveText('逾期事项 1');
  await expect(region.getByText('共 6 项 · 第 1 / 2 页')).toBeVisible();
  expect(reads().at(-1)?.get('page')).toBe('0');
  f.setOverdue(5);await page.getByRole('button',{name:'刷新事项'}).click();
  await expect(region.getByText('共 5 项',{exact:true})).toBeVisible();await expect(nextPage).toHaveCount(0);await expect(previous).toHaveCount(0);
});

test('actual reminder deep link opens the single form near the top and collapsing preserves its route-leave guard',async({page},info)=>{
  const f=await fixture(page);await f.open();
  const toggle=page.getByRole('button',{name:'站内提醒设置',exact:true});
  const panel=page.locator('#reminder-settings'),openForm=panel.locator('form');
  await expect(toggle).toHaveAttribute('aria-expanded','false');await expect(panel).toBeHidden();
  await page.evaluate(()=>{location.hash='/reminders';});
  await page.getByRole('link',{name:'站内提醒设置',exact:true}).click();
  await expect(page).toHaveURL(/\/overview#reminder-settings$/);
  await expect(toggle).toHaveAttribute('aria-expanded','true');await expect(openForm).toBeVisible();
  expect(await panel.evaluate(el=>el.compareDocumentPosition(document.querySelector('.overview-workbench')!)&Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
  const days=panel.getByLabel('提前提醒天数');await days.fill('8');
  await toggle.click();await expect(panel).toBeHidden();
  page.once('dialog',d=>d.dismiss());await page.getByRole('link',{name:'本周复盘',exact:true}).click();
  await expect(page).toHaveURL(/\/overview#reminder-settings$/);
  await toggle.click();await expect(days).toHaveValue('8');await expect(page.locator('#reminder-settings form')).toHaveCount(1);
  expect(f.seen.filter(r=>r.method==='PUT')).toHaveLength(0);
  await page.screenshot({path:info.outputPath('overview-reminders-top.png')});
});

test('upcoming inherits compact pagination without changing the cache query',async({page})=>{
  const f=await fixture(page);await f.open();
  const list=page.getByRole('region',{name:'汇总事项列表'}), rows=list.locator('article h2');
  const button=list.getByRole('button',{name:'下一页'});
  await page.getByRole('button',{name:/即将到期/}).click();await expect(rows).toHaveCount(5);
  for(let i=0;i<4;i++)await button.click();
  await expect(rows).toHaveText(['即将到期事项 21','即将到期事项 22']);await expect(button).toBeDisabled();
  const queries=f.seen.filter(r=>r.path==='/api/daily/items').map(r=>Object.fromEntries(new URLSearchParams(r.query??''))).filter(q=>q.bucket==='UPCOMING');
  expect(queries).toEqual(['0','1'].map(page=>({date:day,days:'3',bucket:'UPCOMING',mode:'ALL',page,size:'20'})));
  await choose(page,'提前查看','未来 7 天');await expect(rows.first()).toHaveText('即将到期事项 1');
  await expect(list.getByText('共 22 项 · 第 1 / 5 页')).toBeVisible();
});
