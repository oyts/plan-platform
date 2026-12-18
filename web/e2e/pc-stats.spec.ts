import {test,expect,type Page} from '@playwright/test';

const server='http://127.0.0.1:43250',user={id:'stats-synthetic',email:'stats@example.test',displayName:'统计验收',role:'USER'};
const start='2026-11-01',end='2026-11-28';
const plans=[{id:'plan-a',name:'合成阅读',startDate:start,endDate:end},{id:'plan-b',name:'合成写作',startDate:start,endDate:end}];
type Req={path:string;query:string|null;method:string};
async function fixture(page:Page,{empty=false,emptyLedger=false,failPlans=false,theme='simple'}={}){
  let failSummary=false,failDaily=false,holdB=false,releaseB=()=>{},releasedReplies=0;
  const waitingB=new Promise<void>(r=>{releaseB=r;});
  const reads:Req[]=[];
  const reply=(body:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  await page.exposeBinding('pcStatsApi',async(_,r:Req)=>{
    if(r.path==='/api/auth/config')return reply({registrationEnabled:false});
    if(r.path==='/api/auth/refresh')return reply({accessToken:'synthetic-stats-session',expiresInSeconds:3600,user});
    if(r.path==='/api/dashboard/today')return reply({date:end,tasks:[],total:0,completed:0,actualSeconds:0,plannedMinutes:0});
    if(r.path==='/api/plans')return failPlans?reply({message:'计划读取失败'},503):reply(empty?[]:plans);
    if(!r.path.includes('/stats'))return reply([]);
    reads.push(r);
    const q=new URLSearchParams(r.query??''),from=q.get('from')!,to=q.get('to')!,pg=Number(q.get('page')),size=Number(q.get('size'));
    const b=r.path.includes('plan-b');
    if(b&&holdB){await waitingB;releasedReplies++;}
    if(!r.path.endsWith('/daily')){
      if(failSummary)return reply({message:'总览暂不可用'},503);
      const tag={tagId:'sample',tagName:b?'合成写作标签':'合成阅读标签',color:'#2a6d91',taskCount:8,completedCount:5,plannedMinutes:120,actualSeconds:5400};
      return reply({from,to,...tag,tags:[
        {...tag,taskCount:7,actualSeconds:5341},
        {...tag,tagId:'under-minute',tagName:'不足一分钟的长标签，用于验证窄窗换行后仍能读出两列分钟',taskCount:1,completedCount:0,plannedMinutes:0,actualSeconds:59},
      ]});
    }
    if(failDaily)return reply({message:'逐日读取失败'},503);
    if(emptyLedger)return reply({page:pg,size,totalElements:0,totalPages:0,content:[]});
    const dates=Array.from({length:(Date.parse(to)-Date.parse(from))/86400000+1},(_,i)=>new Date(Date.parse(from)+i*86400000).toISOString().slice(0,10));
    return reply({page:pg,size,totalElements:dates.length,totalPages:Math.ceil(dates.length/size),content:dates.slice(pg*size,(pg+1)*size).map(date=>({
      date,taskCount:2,completedCount:1,plannedMinutes:b?45:30,actualSeconds:2200,partialCount:1,skippedCount:0,deferredCount:0,
    }))});
  });
  await page.route('**/api/**',route=>route.abort());
  await page.addInitScript(({server,user,theme})=>{
    localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(server)}:${user.id}`,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
    const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;pcStatsApi:(r:Req)=>Promise<unknown>};
    w.isTauri=true;w.__TAURI_INTERNALS__={invoke:async(cmd:string,args:{request:Req})=>cmd==='desktop_info'?{version:'0.1.30',serverUrl:server,updatesEnabled:false}:cmd==='desktop_request'?w.pcStatsApi(args.request):cmd==='reminder_status'?{enabled:false}:null};
  },{server,user,theme});
  await page.goto('/#/');await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();
  return {reads,hold:()=>{holdB=true;},release:releaseB,replies:()=>releasedReplies,summary:(v:boolean)=>{failSummary=v;},daily:(v:boolean)=>{failDaily=v;},plans:(v:boolean)=>{failPlans=v;},open:async()=>{
    await page.evaluate(()=>{location.hash='/stats';});
    await expect(page.getByRole('heading',{name:theme==='simple'?'统计':'计划与实际',exact:true})).toBeVisible();
  }};
}
async function pick(page:Page,field:string,option:string){
  await page.getByRole('combobox',{name:field,exact:true}).click();
  await page.getByRole('listbox',{name:field,exact:true}).getByRole('option',{name:option,exact:true}).click();
}

test('PC stats compacts filters, shows minutes and keeps pagination in the daily heading',async({page},info)=>{
 const f=await fixture(page);await f.open();
 const summary=page.getByRole('region',{name:'投入与完成'}),ledger=page.getByRole('region',{name:'逐日明细'});
 await expect(summary).toContainText('1 小时 30 分');await expect(summary.getByText('2 小时',{exact:true})).toBeVisible();await expect(summary).toContainText('63%');
 await expect(summary.locator('.pc-stats-bar i').first()).toHaveAttribute('style','width: 75%;');
 const filters=page.getByRole('region',{name:'统计筛选'}),pager=ledger.locator('header').getByRole('group',{name:'逐日分页'});
 await expect(filters.getByText('每页天数')).toHaveCount(0);
 await expect(pager.getByRole('combobox',{name:'每页天数'})).toHaveText('7 天');
 await expect(ledger.locator('tbody tr')).toHaveCount(7);
 expect((await filters.boundingBox())!.height).toBeLessThanOrEqual(62);
 expect((await summary.boundingBox())!.height).toBeLessThanOrEqual(115);
 const positions=await filters.locator('.select-trigger,.calendar-trigger').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().y));
 expect(Math.max(...positions)-Math.min(...positions)).toBeLessThanOrEqual(2);
 const tags=page.getByRole('region',{name:'标签投入'}).getByRole('listitem');
 const columns=await tags.evaluateAll(rows=>rows.map(row=>Array.from(row.children,child=>Math.round(child.getBoundingClientRect().x))));
 expect(columns[0].slice(0,3)).toEqual(columns[1].slice(0,3));
 expect(columns[0][3]-columns[0][2]).toBeGreaterThan(80);
 const actualRight=await tags.evaluateAll(rows=>rows.map(row=>Math.round(row.lastElementChild!.getBoundingClientRect().right)));
 expect(actualRight[0]).toBe(actualRight[1]);
 await expect(tags.filter({hasText:'合成阅读标签'}).locator(':scope > *')).toHaveText(['合成阅读标签','完成 5 / 7','计划 120 分','实际 89 分']);
 await expect(tags.filter({hasText:'不足一分钟'}).locator('.pc-tag-planned')).toHaveText('计划 0 分');
 await expect(tags.filter({hasText:'不足一分钟'}).locator('.pc-tag-actual')).toHaveText('实际 0 分');
 await page.screenshot({path:info.outputPath('stats-desktop.png')});
 await pager.getByRole('button',{name:'下一页'}).click();await expect(pager.getByText('第 2 / 4 页')).toBeVisible();
 expect(f.reads.filter(r=>r.path.endsWith('/stats'))).toHaveLength(1);
 await page.getByRole('button',{name:/开始日期/}).click();await page.locator('dialog[open] [data-day="2026-11-09"]').click();
 await expect(pager.getByText('第 1 / 3 页')).toBeVisible();
 await expect(ledger.locator('tbody time').first()).toHaveAttribute('datetime','2026-11-09');
 await pager.getByRole('button',{name:'下一页'}).click();await expect(pager.getByText('第 2 / 3 页')).toBeVisible();
 await pick(page,'每页天数','14 天');await expect(pager.getByText('第 1 / 2 页')).toBeVisible();
 await pager.getByRole('button',{name:'下一页'}).click();await expect(pager.getByText('第 2 / 2 页')).toBeVisible();
 await pick(page,'每页天数','5 天');await expect(pager.getByText('第 1 / 4 页')).toBeVisible();
 await expect(ledger.locator('tbody tr')).toHaveCount(5);
 const latest=new URLSearchParams(f.reads.filter(r=>r.path.endsWith('/daily')).at(-1)?.query??'');
 expect([latest.get('from'),latest.get('page'),latest.get('size')]).toEqual(['2026-11-09','0','5']);
 await page.setViewportSize({width:380,height:680});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const narrow=await tags.first().evaluate(row=>Array.from(row.children,child=>Math.round(child.getBoundingClientRect().y)));
 expect(narrow[0]).toBeLessThan(narrow[2]);expect(narrow[2]).toBe(narrow[3]);
 await expect(tags.filter({hasText:'不足一分钟'}).locator('.plan-tag-pill')).toBeVisible();
 await ledger.getByRole('button',{name:'下一页'}).click({trial:true});
 await page.screenshot({path:info.outputPath('stats-narrow.png')});
});

test('PC stats keeps current results after competing reads and supports independent failures',async({page})=>{
 const f=await fixture(page);f.summary(true);await f.open();
 const summary=page.getByRole('region',{name:'投入与完成'}),ledger=page.getByRole('region',{name:'逐日明细'});
 await expect(summary.getByRole('alert')).toHaveText('总览暂不可用');await expect(ledger.locator('tbody tr')).toHaveCount(7);
 f.summary(false);await summary.getByRole('button',{name:'重新读取统计'}).click();await expect(summary).toContainText('63%');
 f.daily(true);f.hold();await pick(page,'计划','合成写作');
 await expect(ledger.getByText('正在读取逐日明细…')).toBeVisible();
 await expect(ledger.getByRole('button',{name:'下一页'})).toHaveCount(0);
 await expect.poll(()=>f.reads.filter(r=>r.path.includes('plan-b')).length).toBe(2);
 await pick(page,'计划','合成阅读');await expect(ledger.getByRole('alert')).toHaveText('逐日读取失败');
 await expect(page.getByText('合成阅读标签')).toBeVisible();
 f.daily(false);await ledger.getByRole('button',{name:'重新读取逐日明细'}).click();await expect(ledger.locator('tbody tr')).toHaveCount(7);
 f.release();await expect.poll(f.replies).toBe(2);
 await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 await expect(ledger.locator('tbody tr').first()).toContainText('30 分');await expect(page.getByText('合成写作标签')).toHaveCount(0);
});

test('PC stats distinguishes plan read failure from empty and preserves the other theme',async({page,browser})=>{
 const f=await fixture(page,{empty:true,failPlans:true});await f.open();
 await expect(page.getByRole('alert')).toHaveText('计划读取失败');
 await expect(page.getByText('创建周期计划后，就能在这里查看统计。')).toHaveCount(0);
 f.plans(false);await page.getByRole('button',{name:'重新读取计划'}).click();
 await expect(page.getByText('创建周期计划后，就能在这里查看统计。')).toBeVisible();expect(f.reads).toHaveLength(0);
 const separate=await browser.newContext({baseURL:new URL(page.url()).origin});
 try{const stars=await separate.newPage(),old=await fixture(stars,{theme:'stars'});await old.open();
   await expect(stars.locator('.pc-stats')).toHaveCount(0);await expect(stars.locator('input[type=date]').first()).toBeVisible();
   await expect(stars.getByRole('combobox',{name:/每页/})).toHaveValue('14');
   await expect(stars.locator('.daily-panel tbody tr')).toHaveCount(14);
 }finally{await separate.close();}
});

test('PC stats renders an empty daily result without a fake current page',async({page})=>{
 const f=await fixture(page,{emptyLedger:true});await f.open();
 const ledger=page.getByRole('region',{name:'逐日明细'});
 await expect(ledger.getByText('所选日期没有逐日明细。')).toBeVisible();
 await expect(ledger.getByText(/第 .* 页/)).toHaveCount(0);
 await expect(ledger.getByRole('button',{name:'上一页'})).toHaveCount(0);
 await expect(ledger.getByRole('button',{name:'下一页'})).toHaveCount(0);
 await expect(ledger.getByRole('combobox',{name:'每页天数'})).toBeVisible();
});

test('Windows star stats preserves series values, tag ink, keyboard pagination and narrow layout',async({page},info)=>{
 const f=await fixture(page,{theme:'stars'});
 await page.evaluate(()=>{location.hash='/stats';});
 const root=page.locator('.pc-stats--star'),summary=root.getByRole('region',{name:'投入与完成'});
 const ledger=root.getByRole('region',{name:'逐日明细'});
 await expect(summary).toContainText('63%');
 await expect(summary).toContainText('已完成 5 / 8 项');
 const actual=summary.locator('.pc-stats-bar:not(.pc-stats-planned) i'),planned=summary.locator('.pc-stats-planned i');
 await expect(actual).toHaveAttribute('style','width: 75%;');
 await expect(planned).toHaveAttribute('style','width: 100%;');
 await expect(actual).toHaveCSS('background-color','rgb(101, 64, 150)');
 await expect(planned).toHaveCSS('background-color','rgb(153, 83, 99)');
 const tags=root.getByRole('region',{name:'标签投入'});
 await expect(tags.locator('.plan-tag-pill i').first()).toHaveCSS('background-color','rgb(42, 109, 145)');
 await expect(tags.getByText('实际 0 分',{exact:true})).toBeVisible();
 await expect(ledger.locator('tbody tr').first()).toContainText('跳过 0');
 const button=ledger.getByRole('button',{name:'下一页'});
 await button.hover();await expect(button).toHaveCSS('background-color','rgb(245, 237, 248)');
 await page.keyboard.press('Tab');
 await button.focus();await expect(button).toBeFocused();await expect(button).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await expect(button).toHaveCSS('outline-width','2px');
 await page.screenshot({path:info.outputPath('star-stats-wide.png')});
 await page.keyboard.press('Enter');await expect(ledger).toContainText('第 2 / 4 页');
 const request=f.reads.filter(r=>r.path.endsWith('/daily')).at(-1);
 expect(new URLSearchParams(request?.query??'').get('page')).toBe('1');
 await page.setViewportSize({width:410,height:720});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await expect(ledger.getByRole('button',{name:'上一页'})).toBeVisible();
 await page.screenshot({path:info.outputPath('star-stats-narrow.png')});
});

test('ordinary star Web stats does not acquire Windows star card surfaces',async({page})=>{
 await page.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),user.id);
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  const replies:Record<string,unknown>={'/api/auth/config':{registrationEnabled:false},'/api/auth/refresh':{accessToken:'synthetic-stats-session',user},'/api/auth/me':user,'/api/plans':[]};
  await route.fulfill({json:replies[path]??[]});
 });
 await page.goto('/stats');await expect(page.locator('html')).toHaveAttribute('data-ui-theme','stars');
 await expect(page.getByRole('heading',{name:'统计',exact:true})).toBeVisible();
 await expect(page.locator('.pc-stats--star')).toHaveCount(0);
});
