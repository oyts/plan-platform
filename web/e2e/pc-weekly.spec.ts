import { test, expect, type Page } from '@playwright/test';
import type { WeeklyReview } from '../src/dailyExperience';

const today='2026-11-27',week='2026-11-23',prior='2026-11-16',server='http://127.0.0.1:43229';
const user={id:'pc-weekly-synthetic',email:'pc-weekly@example.test',displayName:'周复盘合成验收',role:'USER'};
type Req={path:string;method:string;query:string|null;body:string|null};
const sample=(weekStart:string,version=1):WeeklyReview=>({weekStart,wins:`已保存收获 ${weekStart}`,blockers:'',nextFocus:'合成下周重点',version,updatedAt:`${weekStart}T04:00:00Z`});
async function fixture(page:Page,theme='simple'){
  await page.clock.setFixedTime(new Date(`${today}T04:00:00Z`));
  const reads:Req[]=[],writes:Req[]=[],reviews=new Map([[week,sample(week)],[prior,sample(prior)]]);
  let failHistory=false,failMetrics=false,holdOlder=false,releaseHistory=()=>{};
  const archived=['2026-09-28','2026-09-21','2026-07-13','2026-04-27','2026-04-20','2026-03-30','2026-03-23','2026-03-16','2026-03-09','2026-03-02','2025-12-29'].map(d=>sample(d));
  const reply=(value:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(value)});
  await page.exposeBinding('pcWeeklyApi',async(_,r:Req)=>{
    if(r.path==='/api/auth/config')return reply({registrationEnabled:false,invitationEnabled:true,todoEnabled:true});
    if(r.path==='/api/auth/refresh')return reply({accessToken:'synthetic-weekly-session',expiresInSeconds:3600,user});
    if(r.path==='/api/dashboard/today')return reply({date:today,tasks:[],total:0,completed:0,actualSeconds:0,plannedMinutes:0});
    if(!r.path.startsWith('/api/weekly/'))return reply([]);
    const params=new URLSearchParams(r.query??'');
    if(r.method==='GET')reads.push(r);
    if(r.path==='/api/weekly/summary'){
      const start=params.get('start')!;const end=new Date(Date.parse(start)+6*86400000).toISOString().slice(0,10);
      return failMetrics?reply({message:'统计暂时无法读取'},503):reply({start,end,planCompleted:4,planScheduled:12,todoCompleted:6,todoScheduled:9,routeCompleted:3,recordedPlanSeconds:447720,openPlansThroughEnd:8,openTodosThroughEnd:2,calculatedAt:'2026-11-27T04:00:00Z',legacyCompletedTodosUntimed:2});
    }
    if(r.path==='/api/weekly/reviews'){
      const pg=Number(params.get('page')),all=[...reviews.values(),...archived].sort((a,b)=>b.weekStart.localeCompare(a.weekStart));
      if(pg===1&&holdOlder){holdOlder=false;await new Promise<void>(resolve=>{releaseHistory=resolve;});}
      return failHistory?reply({message:'历史暂时无法读取'},503):reply({page:pg,size:10,totalElements:all.length,totalPages:Math.ceil(all.length/10),content:all.slice(pg*10,pg*10+10)});
    }
    const requested=r.path.split('/').at(-1)!;
    const review=reviews.get(requested)??{weekStart:requested,wins:'',blockers:'',nextFocus:'',version:null,updatedAt:null};
    if(r.method==='GET')return reply(review);
    if(r.method==='PUT'){
      writes.push(r);const data=JSON.parse(r.body??'{}');
      if(data.version!==review.version)return reply({message:'云端版本已变化，请重新读取后再试。'},409);
      const value={...review,...data,version:(review.version??0)+1,updatedAt:`${today}T04:00:00Z`};reviews.set(requested,value);return reply(value);
    }
    return reply({},404);
  });
  await page.route('**/api/**',route=>route.abort());
  await page.addInitScript(({server,user,theme})=>{
    localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(server)}:${user.id}`,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
    const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;pcWeeklyApi:(req:Req)=>Promise<unknown>};
    w.isTauri=true;w.__TAURI_INTERNALS__={invoke:async(cmd:string,args:{request:Req})=>cmd==='desktop_info'?{version:'0.1.30',serverUrl:server,updatesEnabled:false}:cmd==='desktop_request'?w.pcWeeklyApi(args.request):cmd==='reminder_status'?{enabled:false}:null};
  },{server,user,theme});
  await page.goto('/#/');await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();
  return {reads,writes,reviews,holdOlder:()=>{holdOlder=true;},releaseHistory:()=>releaseHistory(),failHistory:(v:boolean)=>{failHistory=v;},failMetrics:(v:boolean)=>{failMetrics=v;},open:async()=>{await page.evaluate(()=>{location.hash='/weekly-review';});await expect(page.getByRole('heading',{name:'周复盘',exact:true})).toBeVisible();}};
}

test('select an earlier week, keep its native reload URL, and restore the current week',async({page},info)=>{
  const f=await fixture(page);await f.open();
  const pick=page.getByRole('button',{name:/选择一周中的任意日期/});
  await expect(page.getByRole('heading',{name:`${week} 至 2026-11-29`})).toBeVisible();
  await expect(page.locator('.weekly-metrics article')).toHaveCount(4);
  await expect(page.getByText('124 小时 22 分钟')).toHaveCSS('white-space','nowrap');
  await expect(page.getByText('查看统计口径',{exact:true})).toHaveCount(0);
  await expect(page.getByText('进度按当前已同步数据计算。',{exact:false})).toBeVisible();
  await expect(page.getByText('2 项旧待办缺少完成时间，未计入本周完成数。')).toBeVisible();
  await page.screenshot({path:info.outputPath('weekly-desktop.png'),fullPage:true});
  await pick.click();await page.locator('[data-day="2026-11-19"]').click();
  await page.getByRole('button',{name:'查看这一周'}).click();await expect(page).toHaveURL(new RegExp(`date=${prior}$`));
  const wins=page.getByLabel('本周收获',{exact:true});await expect(wins).toHaveValue(`已保存收获 ${prior}`);
  await page.reload();await expect(wins).toHaveValue(`已保存收获 ${prior}`);
  await expect(page.getByRole('heading',{name:`${prior} 至 2026-11-22`})).toBeVisible();
  await page.getByRole('button',{name:'回本周'}).click();await expect(page).toHaveURL(new RegExp(`date=${week}$`));
  expect(f.writes).toHaveLength(0);
});

test('growing local draft stays intact across 409, reread, explicit adoption and offline mode',async({page,context})=>{
  const f=await fixture(page);await f.open();
  const wins=page.getByLabel('本周收获',{exact:true});await expect(wins).toHaveValue(`已保存收获 ${week}`);
  const height=(await wins.boundingBox())!.height;
  const text='本机合成内容\n'.repeat(8);await wins.fill(text);await expect.poll(async()=>(await wins.boundingBox())!.height).toBeGreaterThan(height);
  f.reviews.set(week,{...sample(week,2),wins:'其他设备的合成文字'});
  const save=page.getByRole('button',{name:'保存本周复盘',exact:true});await save.click();
  await expect(page.getByRole('alert').filter({hasText:'云端版本已变化'})).toBeVisible();await expect(wins).toHaveValue(text);
  await page.getByRole('button',{name:'保存本机草稿'}).click();await expect(page.getByRole('status').filter({hasText:'已存本机'})).toBeVisible();
  await page.getByRole('button',{name:'读取云端版本'}).click();await expect(page.getByText('其他设备的合成文字',{exact:true})).toBeVisible();
  await expect(wins).toHaveValue(text);await expect(save).toBeDisabled();
  page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'已比较，按最新版本准备保存'}).click();await save.click();
  await expect(page.getByRole('status').filter({hasText:'本周复盘已保存'})).toBeVisible();
  expect(f.writes.map(r=>JSON.parse(r.body??'').version)).toEqual([1,2]);
  await context.setOffline(true);await expect(save).toBeDisabled();await expect(page.getByRole('button',{name:'保存本机草稿'})).toBeEnabled();
});

test('history and metrics failures are distinct and narrow layout keeps all actions reachable',async({page},info)=>{
  const f=await fixture(page);f.failMetrics(true);f.failHistory(true);await f.open();
  const history=page.locator('.weekly-history');
  await expect(page.getByRole('alert').filter({hasText:'统计暂时无法读取'})).toBeVisible();
  await expect(history.getByRole('alert').filter({hasText:'历史暂时无法读取'})).toBeVisible();
  await expect(history.getByText('保存第一篇周复盘后，会在这里列出。')).toHaveCount(0);
  await expect(page.getByLabel('本周收获',{exact:true})).toBeVisible();
  f.failHistory(false);await history.getByRole('button',{name:'重新读取历史'}).click();
  await history.getByRole('button',{name:'上一月'}).click();await expect(history.getByRole('button',{name:/2026-09-28/})).toBeVisible();
  f.failMetrics(false);await page.getByRole('button',{name:'重新读取',exact:true}).click();
  await page.setViewportSize({width:410,height:690});await expect(page.locator('.weekly-metrics article')).toHaveCount(4);
  await expect(page.getByRole('button',{name:'保存本机草稿'})).toHaveCSS('white-space','nowrap');
  const nav=history.locator('.weekly-month-heading').getByRole('group',{name:'按月翻阅周复盘'});
  await expect(nav.getByRole('button',{name:'上一月'})).toBeVisible();
  await expect(nav.getByRole('button',{name:'下一月'})).toBeVisible();
  const daily=history.locator('footer').getByRole('link',{name:'周期计划每日复盘'});
  await expect(daily).toHaveAttribute('href','#/reviews');
  await expect(daily).toHaveCSS('text-decoration-line','none');
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('weekly-narrow.png'),fullPage:true});
  const alternate=await page.context().newPage();const old=await fixture(alternate,'stars');await old.open();
  await expect(alternate.locator('.weekly-controls input[type=date]')).toBeVisible();await expect(alternate.locator('.pc-weekly')).toHaveCount(0);
  await expect(alternate.locator('.weekly-history-item')).toHaveCount(10);
  await expect(alternate.getByText('计时流水按开始时间归属',{exact:false})).toBeVisible();
});

test('history browses recorded months, joins a split month and reuses adjacent cached batches',async({page,context},info)=>{
  const f=await fixture(page);await f.open();
  const history=page.locator('.weekly-history'),title=history.locator('.weekly-month-heading h3'),items=history.locator('.weekly-history-item strong');
  const older=history.getByRole('button',{name:'上一月'}),newer=history.getByRole('button',{name:'下一月'});
  const requests=()=>f.reads.filter(r=>r.path==='/api/weekly/reviews').map(r=>r.query);
  await expect(title).toHaveText('2026 年 11 月');await expect(items).toHaveCount(2);await expect(newer).toBeDisabled();
  for(const month of [9,7,4,3]){await older.click();await expect(title).toHaveText(`2026 年 ${month} 月`);}
  await expect(items).toHaveText(['30','23','16','09','02'].map(d=>`2026-03-${d} 这一周`));
  await page.screenshot({path:info.outputPath('weekly-history-split-month.png'),fullPage:true});
  await context.setOffline(true);await older.click();await expect(title).toHaveText('2025 年 12 月');await expect(items).toHaveText(['2025-12-29 这一周']);await expect(older).toBeDisabled();
  await newer.click();await expect(title).toHaveText('2026 年 3 月');await expect(items).toHaveCount(5);
  expect(requests()).toEqual(['page=0&size=10','page=1&size=10']);
});

test('saving refreshes the most recent month without letting an outstanding older batch replace it',async({page})=>{
  const f=await fixture(page);await f.open();
  const history=page.locator('.weekly-history'),title=history.locator('.weekly-month-heading h3');
  const older=history.getByRole('button',{name:'上一月'});
  for(const month of [9,7,4]){await older.click();await expect(title).toHaveText(`2026 年 ${month} 月`);}
  f.holdOlder();await older.click();await expect(history.getByText('正在读取历史…')).toBeVisible();
  await expect.poll(()=>f.reads.some(r=>r.path==='/api/weekly/reviews'&&r.query==='page=1&size=10')).toBe(true);
  await page.getByLabel('下周重点',{exact:true}).fill('本轮刷新校验');
  await page.getByRole('button',{name:'保存本周复盘',exact:true}).click();
  await expect(title).toHaveText('2026 年 11 月');await expect(history.getByText('本轮刷新校验')).toBeVisible();
  f.releaseHistory();await expect(history.getByText('正在读取历史…')).toHaveCount(0);
  await expect(title).toHaveText('2026 年 11 月');
});
