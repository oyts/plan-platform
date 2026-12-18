import {test,expect,type Page} from '@playwright/test';

const id='01000000-0000-4000-8000-000000000001',planA='02000000-0000-4000-8000-000000000001',planB='02000000-0000-4000-8000-000000000002';
const btn=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const scope='http://127.0.0.1:43293';
const plans=[{id:planA,name:'合成周期甲'},{id:planB,name:'合成周期乙'}];
async function setup(page:Page,theme:'simple'|'stars'='simple'){
 const state={mode:'normal' as 'normal'|'oversized'|'limit'|'disconnect',gets:[] as {path:string;query:string}[],writes:0,holdSecond:null as Promise<void>|null};
 await page.clock.setFixedTime(new Date('2026-11-30T12:00:00+08:00'));
 await page.addInitScript(({id,scope,theme})=>{
   localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(scope)}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
   Object.assign(window,{isTauri:true,__TAURI_INTERNALS__:{async invoke(command:string,args:{request:{path:string;query:string|null;method:string;body:string|null;headers:Record<string,string>}}){
     if(command==='desktop_info')return {serverUrl:scope,version:'0.1.30',updatesEnabled:false};
     if(command==='reminder_status')return {enabled:false};
     if(command!=='desktop_request')return null;
     const {path,query,method,body,headers}=args.request;
     const response=await fetch(query?`${path}?${query}`:path,{method,body,headers});
     return {status:response.status,body:await response.text(),headers:Object.fromEntries(response.headers)};
   }}});
 },{id,scope,theme});
 await page.route('**/api/**',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname;
   const ok=(json:unknown)=>route.fulfill({json});
   if(p==='/api/auth/config')return ok({apiVersion:1,serverVersion:'0.1.30',registrationEnabled:false,invitationEnabled:true});
   if(p==='/api/auth/refresh')return ok({accessToken:'synthetic-offline-test',user:{id,role:'USER',email:'offline@example.test',displayName:'离线合成用户'}});
   if(p==='/api/reflection/guides/claim')return ok([]);
   if(req.method()!=='GET')state.writes++;
   else state.gets.push({path:p,query:url.search});
   if(p==='/api/plans')return ok(plans);
   if(p.endsWith('/tasks/page')){
     const pageNum=Number(url.searchParams.get('page')??0);
     if(state.mode==='disconnect')return route.abort('failed');
     if(pageNum===1&&state.holdSecond)await state.holdSecond;
     const count=state.mode==='limit'?501:state.mode==='oversized'?100:105;
     const rows=Array.from({length:Math.min(100,count-pageNum*100)},(_,i)=>({id:'task-'+(i+pageNum*100),title:state.mode==='oversized'?'X'.repeat(12000):'合成任务 '+i}));
     return ok({content:rows,page:pageNum,size:100,totalPages:Math.ceil(count/100),totalElements:count});
   }
   return ok([]);
 });
 await page.goto('/#/');
 await expect(page.getByRole('button',{name:/离线合成用户.*退出/})).toBeVisible();
 await page.locator('.desktop-navigation').getByRole('button',{name:'更多',exact:true}).click();
 await page.getByRole('dialog',{name:'更多功能'}).getByRole('link',{name:'离线范围',exact:true}).click();
 await expect(page.getByRole('heading',{name:'离线范围与预加载'})).toBeVisible();
 return state;
}
async function date(page:Page,day:string){
 const picker=page.getByRole('button',{name:/^周内日期 /});
 await picker.focus();await page.keyboard.press('Enter');
 await page.locator(`.schedule-calendar [data-day="${day}"]`).click();
 await expect(picker).toBeFocused();
}
test('Windows star offline keeps selected days, cache read-back and sync link usable',async({page},info)=>{
 const f=await setup(page,'stars'),root=page.locator('.pc-offline--star');
 const week=root.getByRole('list',{name:'本周七天'}),load=btn(page,'预加载这 7 天');
 await expect(root.getByText('已连接',{exact:true})).toBeVisible();
 await date(page,'2026-11-20');
 const friday=week.getByRole('button',{name:'周五 2026-11-20'});
 await expect(friday).toHaveCSS('background-color','rgb(83, 52, 135)');
 await friday.hover();await expect(friday).toHaveCSS('color','rgb(255, 255, 255)');
 await friday.focus();await page.keyboard.press('ArrowRight');
 const saturday=week.getByRole('button',{name:'周六 2026-11-21'});
 await expect(saturday).toBeFocused();await expect(saturday).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await expect(saturday).toHaveAttribute('aria-pressed','true');
 await page.screenshot({path:info.outputPath('offline-star-wide.png')});
 await load.click();await expect(root.getByRole('status').filter({hasText:'已核对 2026-11-16 至 2026-11-22'})).toBeVisible();
 await expect(root.getByRole('region',{name:'缓存明细'}).getByText('2026-11-16 至 2026-11-22 · 第 2 页')).toBeVisible();
 expect(f.writes).toBe(0);
 await page.setViewportSize({width:410,height:720});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await expect(saturday).toHaveCSS('color','rgb(255, 255, 255)');
 await saturday.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('offline-star-narrow.png')});
 const sync=root.getByRole('link',{name:'同步中心'});
 await expect(sync).toHaveAttribute('href','#/sync');await sync.click();await expect(page).toHaveURL(/#\/sync$/);
});

test('ordinary star Web offline does not acquire Windows surfaces',async({page})=>{
 await page.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),id);
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname,user={id,role:'USER',email:'offline@example.test',displayName:'网页离线合成用户'};
  const replies:Record<string,unknown>={'/api/auth/config':{registrationEnabled:false},'/api/auth/refresh':{accessToken:'synthetic-offline-test',user},'/api/auth/me':user,'/api/plans':plans};
  await route.fulfill({json:replies[path]??[]});
 });
 await page.goto('/offline');await expect(page.locator('html')).toHaveAttribute('data-ui-theme','stars');
 await expect(page.getByRole('heading',{name:'离线范围与预加载'})).toBeVisible();
 await expect(page.locator('.pc-offline--star')).toHaveCount(0);
});

test('PC previews one ISO week, reads multiple pages, verifies cache and keeps the schedule link exact',async({page},info)=>{
 const f=await setup(page);let release!:()=>void;f.holdSecond=new Promise<void>(resolve=>{release=resolve;});
 await page.getByRole('combobox',{name:'预加载计划'}).click();await page.getByRole('option',{name:'合成周期乙'}).click();
 await date(page,'2026-11-20');
 const week=page.getByRole('list',{name:'本周七天'});
 await expect(week.getByRole('listitem')).toHaveCount(7);
 await expect(week.getByRole('listitem').first()).toContainText(/周一.*11-16/);
 await expect(week.getByRole('listitem').last()).toContainText(/周日.*11-22/);
 await expect(week.locator('[aria-current=date]')).toContainText('11-20');
 await week.getByRole('button',{name:'周四 2026-11-19'}).click();await page.keyboard.press('ArrowRight');
 await expect(week.getByRole('button',{name:'周五 2026-11-20'})).toBeFocused();
 await expect(page.getByRole('button',{name:'周内日期 2026-11-20'})).toBeVisible();
 await expect(page.getByRole('link',{name:'同步中心'})).toHaveAttribute('href','#/sync');
 await expect(page.getByRole('link',{name:'打开此日程窗口'})).toHaveAttribute('href',`#/schedule?plan=${planB}&date=2026-11-20`);
 await btn(page,'预加载这 7 天').click();
 try{await expect(page.getByRole('status').filter({hasText:'正在读取第 2 页日程任务…'})).toBeVisible();
   await expect(week.getByRole('button',{name:'周五 2026-11-20'})).toBeDisabled();
   await expect(page.getByText(/已核对 2026/)).toHaveCount(0);
 }finally{release();}
 await expect(page.getByRole('status').filter({hasText:'已核对 2026-11-16 至 2026-11-22'})).toContainText('6 次读取');
 const requests=f.gets.filter(q=>q.path===`/api/plans/${planB}/tasks/page`);
 expect(requests.map(q=>new URLSearchParams(q.query).get('page'))).toEqual(['0','1']);
 expect(requests.every(q=>q.query.includes('from=2026-11-16')&&q.query.includes('to=2026-11-22')&&q.query.includes('size=100'))).toBe(true);
 expect(f.gets.some(q=>q.path==='/api/tasks/carryover'&&q.query.includes('includePlaced=true'))).toBe(true);
 const inventory=page.getByRole('region',{name:'缓存明细'});
 await expect(inventory.getByText('日程分页',{exact:true})).toHaveCount(2);
 await expect(inventory.getByText('· 合成周期乙',{exact:true})).toHaveCount(4);
 await expect(inventory.getByText('2026-11-16 至 2026-11-22 · 第 2 页')).toBeVisible();expect(f.writes).toBe(0);
 await week.getByRole('button',{name:'周六 2026-11-21'}).click();
 await expect(page.getByRole('link',{name:'打开此日程窗口'})).toHaveAttribute('href',`#/schedule?plan=${planB}&date=2026-11-21`);
 await expect(page.getByText(/已核对 2026/)).toHaveCount(0);
 await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:info.outputPath('offline-wide.png')});
});
test('PC over-cap, missing read-back and disconnection never announce a complete preload',async({page})=>{
 const f=await setup(page);f.mode='limit';const start=btn(page,'预加载这 7 天');
 await start.click();await expect(page.getByRole('alert')).toContainText('超过 500 项任务');
 expect(f.gets.filter(item=>item.path.endsWith('/tasks/page'))).toHaveLength(1);
 await date(page,'2026-11-20');f.mode='oversized';await start.click();
 await expect(page.getByRole('alert')).toContainText('部分响应过大、缓存不可用或已被回收');
 await expect(page.getByText(/部分可能已保存/)).toBeVisible();await expect(page.getByText(/已核对 2026/)).toHaveCount(0);
 await date(page,'2026-11-13');f.mode='disconnect';await start.click();
 await expect(page.getByRole('alert')).toContainText('连接中断');
 await expect(start).toBeDisabled();await expect(page.getByText('离线',{exact:true})).toBeVisible();expect(f.writes).toBe(0);
});
test('PC inventory distinguishes failed, empty and paginated snapshots by scope and expiration',async({page},info)=>{
 await setup(page);
 const overview=page.getByRole('region',{name:'连接与本机缓存'});
 await expect(overview.getByText(/份快照/)).toBeVisible();
 await page.evaluate(()=>{const original=indexedDB.open.bind(indexedDB);Object.assign(window,{offlineOriginalOpen:original});indexedDB.open=((name:string,version?:number)=>{if(name==='plan-platform-cache')throw Error('合成缓存读取失败');return original(name,version);}) as typeof indexedDB.open;});
 await btn(page,'刷新缓存清单').click();await expect(overview.getByRole('alert')).toHaveText('合成缓存读取失败');
 await expect(overview.getByText(/份快照|没有可用快照/)).toHaveCount(0);
 async function seed(populate:boolean){
   await page.evaluate(async({populate,scope,id,planA})=>{
     const saved=(window as unknown as {offlineOriginalOpen:typeof indexedDB.open}).offlineOriginalOpen;indexedDB.open=saved;
     const db=await new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open('plan-platform-cache',1);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
     await new Promise<void>((resolve,reject)=>{
       const tx=db.transaction('responses','readwrite'),store=tx.objectStore('responses');store.clear();
       const owner=scope+'|'+id;
       function put(i:number,ownerId=owner,savedAt=Date.now()-i){
         const url=i===0?'/reflection/days/2026-11-20':i===1?`/plans/${planA}/stats/daily`:'/tasks/carryover';
         const params=i===0?null:[['from',`2026-11-${String(i+1).padStart(2,'0')}`],['to','2026-11-30']];
         store.put({key:JSON.stringify([scope,ownerId,url,params,'']),scope,owner:ownerId,savedAt,data:[]});
       }
       if(populate){for(let i=0;i<9;i++)put(i);put(9,'另一个账号');put(10,owner,Date.now()-8*86400000);}
       tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);
     });
   },{populate,scope,id,planA});
 }
 await seed(false);await btn(page,'重试读取缓存').click();await expect(overview.getByText('当前没有可用快照。')).toBeVisible();
 await seed(true);await btn(page,'刷新缓存清单').click();await expect(overview.getByText('9 份快照')).toBeVisible();
 const inventory=page.getByRole('region',{name:'缓存明细'});
 await expect(inventory.getByText('跨工作区日复盘',{exact:true})).toBeVisible();
 await expect(inventory.getByText('2026-11-20',{exact:true})).toBeVisible();
 await expect(inventory.getByText('计划逐日统计',{exact:true})).toBeVisible();
 await expect(inventory.getByText('· 合成周期甲',{exact:true})).toBeVisible();
 await expect(inventory.locator('header').getByRole('button',{name:'下一页快照'})).toBeVisible();
 await expect(inventory.getByRole('listitem')).toHaveCount(8);await btn(page,'下一页快照').click();
 await expect(inventory.getByRole('listitem')).toHaveCount(1);
 await expect(inventory.getByText('2026-11-09 至 2026-11-30')).toBeVisible();
 await page.setViewportSize({width:420,height:720});await inventory.getByRole('heading').scrollIntoViewIfNeeded();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('offline-narrow.png')});
});
test('star theme keeps the existing start-date control and no desktop-only summary',async({page})=>{
 await setup(page,'stars');await expect(page.getByLabel('日程起始日期',{exact:true})).toHaveAttribute('type','date');
 await expect(page.getByRole('region',{name:'连接与本机缓存'})).toHaveCount(0);
 await expect(btn(page,'预加载这 7 天')).toBeEnabled();
});
