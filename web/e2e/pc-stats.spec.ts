import {test,expect,type Page} from '@playwright/test';

const server='http://127.0.0.1:43250',user={id:'stats-synthetic',email:'stats@example.test',displayName:'统计验收',role:'USER'};
const start='2026-11-01',end='2026-11-28';
const plans=[{id:'plan-a',name:'合成阅读',startDate:start,endDate:end},{id:'plan-b',name:'合成写作',startDate:start,endDate:end}];
type Req={path:string;query:string|null;method:string};
async function fixture(page:Page,{empty=false,failPlans=false,theme='simple'}={}){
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
      return reply({from,to,...tag,tags:[tag]});
    }
    if(failDaily)return reply({message:'逐日读取失败'},503);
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

test('PC stats compares duration, paginates only daily data and resets for date and size changes',async({page},info)=>{
 const f=await fixture(page);await f.open();
 const summary=page.getByRole('region',{name:'投入与完成'}),ledger=page.getByRole('region',{name:'逐日明细'});
 await expect(summary).toContainText('1 小时 30 分');await expect(summary).toContainText('2 小时 0 分');await expect(summary).toContainText('63%');
 await expect(summary.locator('.pc-stats-bar i').first()).toHaveAttribute('style','width: 75%;');
 await expect(page.getByRole('region',{name:'统计筛选'}).getByText('每页天数')).toHaveCount(0);
 await expect(ledger.locator('tbody tr')).toHaveCount(14);
 await page.screenshot({path:info.outputPath('stats-desktop.png')});
 await ledger.getByRole('button',{name:'下一页'}).click();await expect(ledger.getByText('第 2 / 2 页')).toBeVisible();
 expect(f.reads.filter(r=>r.path.endsWith('/stats'))).toHaveLength(1);
 await page.getByRole('button',{name:/开始日期/}).click();await page.locator('dialog[open] [data-day="2026-11-09"]').click();
 await expect(ledger.getByText('第 1 / 2 页')).toBeVisible();
 await expect(ledger.locator('tbody time').first()).toHaveAttribute('datetime','2026-11-09');
 await ledger.getByRole('button',{name:'下一页'}).click();await expect(ledger.getByText('第 2 / 2 页')).toBeVisible();
 await pick(page,'每页天数','7 天');await expect(ledger.getByText('第 1 / 3 页')).toBeVisible();
 const latest=new URLSearchParams(f.reads.filter(r=>r.path.endsWith('/daily')).at(-1)?.query??'');
 expect([latest.get('from'),latest.get('page'),latest.get('size')]).toEqual(['2026-11-09','0','7']);
 await page.setViewportSize({width:380,height:680});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await ledger.getByRole('button',{name:'下一页'}).click({trial:true});
 await page.screenshot({path:info.outputPath('stats-narrow.png')});
});

test('PC stats keeps current results after competing reads and supports independent failures',async({page})=>{
 const f=await fixture(page);f.summary(true);await f.open();
 const summary=page.getByRole('region',{name:'投入与完成'}),ledger=page.getByRole('region',{name:'逐日明细'});
 await expect(summary.getByRole('alert')).toHaveText('总览暂不可用');await expect(ledger.locator('tbody tr')).toHaveCount(14);
 f.summary(false);await summary.getByRole('button',{name:'重新读取统计'}).click();await expect(summary).toContainText('63%');
 f.daily(true);f.hold();await pick(page,'计划','合成写作');
 await expect.poll(()=>f.reads.filter(r=>r.path.includes('plan-b')).length).toBe(2);
 await pick(page,'计划','合成阅读');await expect(ledger.getByRole('alert')).toHaveText('逐日读取失败');
 await expect(page.getByText('合成阅读标签')).toBeVisible();
 f.daily(false);await ledger.getByRole('button',{name:'重新读取逐日明细'}).click();await expect(ledger.locator('tbody tr')).toHaveCount(14);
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
 }finally{await separate.close();}
});
