import {randomUUID} from 'node:crypto';
import {expect,test,type Page} from '@playwright/test';

const day='2026-12-04';
const fits=async(page:Page)=>expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
async function prepare(page:Page,theme:'simple'|'stars'='simple'){
 const origin=process.env.PLAN_WEB_SIMPLE_ORIGIN;
 if(!origin||!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error('Expected isolated loopback API');
 const email=`web-related-${randomUUID().slice(0,10)}@example.test`,password=`Fixture-${randomUUID()}-8`;
 const response=await page.request.post(origin+'/api/auth/register',{data:{email,password,displayName:'关联页合成账号'}});
 expect(response.ok()).toBe(true);const user=await response.json();
 async function call(path:string,data?:unknown,method=data?'POST':'GET'){
  const result=await page.request.fetch(origin+'/api'+path,{method,headers:{Authorization:'Bearer '+user.accessToken},data});
  expect(result.ok(),path).toBe(true);return result.status()===204?null:await result.json();
 }
 const plan=await call('/plans',{name:'合成周期统计',startDate:'2026-11-30',endDate:'2026-12-20',restDays:[7]});
 const task=await call('/plans/'+plan.id+'/tasks',{title:'合成待执行任务',date:day,plannedMinutes:20,category:'STUDY',required:true,acceptance:[],sortOrder:0});
 const todo=await call('/todos',{title:'合成当期待办',note:'测试',dueDate:day});
 await page.context().clearCookies();
 await page.clock.setFixedTime(new Date(day+'T12:00:00+08:00'));
 await page.addInitScript(({id,theme})=>{
   const key=`plan-platform:ui:v1:web%3A%2Fapi:${id}`;
   if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
 },{id:user.user.id,theme});
 await page.goto('/login');await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);
 await page.getByRole('button',{name:'登录',exact:true}).click();await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();
 await expect(page.locator('html')).toHaveAttribute('data-ui-theme',theme);
 return {plan,task,todo,call};
}

test('web overview combines due items with the standby reminder form on a direct URL',async({page},info)=>{
 const f=await prepare(page);await page.goto('/overview#reminder-settings');
 await expect(page.locator('.pc-overview')).toBeVisible();
 const toggle=page.getByRole('button',{name:'站内提醒设置',exact:true});
 await expect(toggle).toHaveAttribute('aria-expanded','true');
 await expect(page.getByRole('checkbox',{name:'启用站内提醒'})).not.toBeChecked();
 const list=page.getByRole('region',{name:'汇总事项列表'});
 const row=list.locator('article').filter({has: page.getByRole('heading',{name:f.todo.title})});
 await expect(row.getByRole('link',{name:'查看并处理'})).toHaveAttribute('href',new RegExp('^/todos.*focus='+f.todo.id));
 await toggle.click();await expect(page.getByRole('heading',{name:'站内提醒设置',exact:true})).toBeHidden();
 await page.reload();await expect(toggle).toHaveAttribute('aria-expanded','true');
 await expect(page.getByRole('button',{name:'保存提醒设置'})).toBeEnabled();
 await fits(page);await page.screenshot({path:info.outputPath('overview.png')});
 expect((await f.call('/daily/reminders')).enabled).toBe(false);
});

test('web offline range preloads a real week and opens its task without the network',async({page,context},info)=>{
 const f=await prepare(page);await page.goto('/offline');
 const preload=page.getByRole('region',{name:'预加载本周日程'});
 await expect(preload.getByRole('combobox',{name:'预加载计划'})).toContainText(f.plan.name);
 await expect(preload.getByRole('list',{name:'本周七天'}).getByRole('button')).toHaveCount(7);
 await preload.getByRole('button',{name:'预加载这 7 天'}).click();
 await expect(preload.getByText(/已核对 2026-11-30 至 2026-12-06/)).toBeVisible();
 await expect(page.getByRole('region',{name:'缓存明细'})).toContainText(f.plan.name);
 await fits(page);await page.screenshot({path:info.outputPath('offline-preload.png')});
 await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
 await context.setOffline(true);
 const open=preload.getByRole('link',{name:'打开此日程窗口'});
 await expect(open).toHaveAttribute('href',new RegExp('^/schedule\\?plan='+f.plan.id+'&date='+day));
 await open.click();await expect(page.getByRole('button',{name:new RegExp(f.task.title)})).toBeVisible();
 await expect(page.getByRole('heading',{name:'执行日程'})).toBeVisible();
 await context.setOffline(false);
});

test('web stats uses the real compact summary and closes the calendar without changing the range',async({page},info)=>{
 await prepare(page);await page.goto('/stats');await expect(page.locator('.pc-stats')).toBeVisible();
 const filter=page.getByRole('region',{name:'统计筛选'});const from=filter.getByRole('button',{name:/^开始日期/});
 await expect(from).toContainText('2026-11-30');await from.click();
 await page.getByRole('dialog',{name:'选择开始日期'}).getByRole('button',{name:'取消'}).click();
 await expect(from).toBeFocused();await expect(from).toContainText('2026-11-30');
 await expect(page.getByRole('region',{name:'逐日明细'}).getByRole('table')).toBeVisible();
 await expect(page.getByRole('combobox',{name:'每页天数'})).toContainText('7');
 await page.reload();await expect(from).toContainText('2026-11-30');
 await fits(page);await page.screenshot({path:info.outputPath('stats.png')});
});

test('web route continuation, management and recorded progress use real routes and stable deep links',async({page},info)=>{
 const {call}=await prepare(page);
 const line=await call('/mainlines',{name:'合成吉他路线',description:'用于网页路线验证',color:'#002FA7'});
 await call(`/mainlines/${line.id}/items`,{title:'调好琴弦',description:'',acceptance:[],plannedMinutes:10,sortOrder:0});
 await page.goto('/routes');await expect(page.locator('.pc-route-continue')).toBeVisible();
 await expect(page.getByText('调好琴弦',{exact:true}).first()).toBeVisible();await fits(page);
 await page.getByRole('link',{name:'继续这条路线',exact:true}).click();
 await expect(page).toHaveURL(new RegExp(`/mainlines\\?line=${line.id}$`));
 await expect(page.locator('.pc-route-manage')).toBeVisible();await page.reload();
 await expect(page.getByText('调好琴弦',{exact:true}).first()).toBeVisible();
 const create=page.getByRole('button',{name:'新建目标路线',exact:true});await create.click();
 const sheet=page.getByRole('dialog',{name:'新建目标路线'});
 await expect(sheet.getByLabel('路线名称')).toBeFocused();
 await sheet.getByRole('button',{name:'取消'}).click();await expect(create).toBeFocused();
 await fits(page);await page.screenshot({path:info.outputPath('routes-manage.png')});
 await page.goto('/route-progress');
 await expect(page.locator('.pc-route-progress')).toBeVisible();
 await expect(page.getByRole('link',{name:`查看路线：${line.name}`})).toHaveAttribute('href',`/mainlines?line=${line.id}`);
 await fits(page);await page.screenshot({path:info.outputPath('routes-progress.png')});
 expect((await call('/mainlines')).length).toBe(1);
});

test('web records, daily review and data center separate browser export from restore',async({page},info)=>{
 const {plan,call}=await prepare(page);
 await page.goto('/records');await expect(page.locator('.pc-records')).toBeVisible();
 await page.getByRole('button',{name:'回收站',exact:true}).click();
 await expect(page.getByText('回收站为空。',{exact:true})).toBeVisible();await fits(page);
 await page.goto('/route-records');await expect(page.locator('.pc-records')).toBeVisible();
 await expect(page.getByRole('heading',{name:'路线记录与恢复'})).toBeVisible();
 await page.goto('/reviews');await expect(page.locator('.pc-review')).toBeVisible();
 await expect(page.getByRole('heading',{name:'复盘记录'})).toBeVisible();await fits(page);
 await page.goto('/exports');await expect(page.locator('.pc-data-center')).toBeVisible();
 await expect(page.getByRole('combobox',{name:'计划',exact:true})).toContainText(plan.name);
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'下载任务 CSV'}).click();
 expect((await download).suggestedFilename()).toMatch(/^plan-tasks-.*\.csv$/);
 await expect(page.getByText('已请求浏览器下载导出文件。',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'备份与恢复',exact:true}).click();
 await expect(page.getByRole('button',{name:'选择私有 JSON 备份'})).toBeVisible();
 await expect(page.getByText('未选择文件',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:/确认恢复/})).toBeHidden();await fits(page);
 await page.screenshot({path:info.outputPath('data-backup.png')});
 expect((await call('/data/restores?page=0&size=5')).totalElements).toBe(0);
});

test('web review, templates and organization keep real reads and existing review links',async({page},info)=>{
 await prepare(page);
 await page.goto(`/reflection?kind=WEEK&date=${day}`);
 await expect(page.locator('.pc-reflection')).toBeVisible();
 const range=page.getByRole('region',{name:'复盘范围'});
 await expect(range.getByRole('button',{name:'周复盘',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(range.getByRole('button',{name:'查看所选日期'})).toBeEnabled();
 await page.getByText('复盘引导与时间设置',{exact:true}).click();
 await expect(page.getByRole('checkbox',{name:'日复盘定时提醒'})).toBeVisible();
 await expect(page.getByRole('link',{name:'查看设备系统提醒'})).toHaveAttribute('href','/reminders');
 await fits(page);await page.screenshot({path:info.outputPath('workspace-review.png')});
 await page.goto(`/weekly-review?date=${day}`);
 await expect(page.locator('.pc-weekly')).toBeVisible();
 await expect(page.getByRole('region',{name:'选择复盘周'})).toBeVisible();
 await page.reload();await expect(page.locator('.pc-weekly')).toBeVisible();await fits(page);
 await page.goto('/organize');await expect(page.locator('.organize-page--simple')).toBeVisible();
 await expect(page.getByRole('link',{name:'查看同步队列'})).toHaveAttribute('href','/sync');await fits(page);
 await page.goto('/templates');await expect(page.locator('.pc-template')).toBeVisible();
 await expect(page.getByText(/还没有模板/).first()).toBeVisible();await fits(page);
});

test('web help and learning keep browser-only capabilities and the demonstration does not write',async({page},info)=>{
 const {call}=await prepare(page);
 await page.goto('/help#release-history');await expect(page.locator('#release-history')).toBeVisible();
 await expect(page.getByText('当前浏览器加载的界面版本')).toBeVisible();
 await expect(page.getByRole('link',{name:'客户端连接与更新'})).toHaveCount(0);
 await expect(page.getByText('本机安装 · Windows')).toHaveCount(0);await fits(page);
 await page.getByRole('link',{name:'开始 3—5 分钟演示'}).click();
 await expect(page.locator('.pc-demo')).toBeVisible();
 const modes=page.getByRole('navigation',{name:'演示模式'});
 await modes.getByRole('button',{name:'目标路线'}).click();
 await page.getByRole('button',{name:'查看本地示例建议'}).click();
 await page.getByRole('button',{name:'仅应用到演示'}).click();
 await expect(page.getByText(/演示调整完成/)).toBeVisible();
 await modes.getByRole('button',{name:'今日待办'}).click();
 await expect(page.getByText(/演示调整完成/)).toBeHidden();await fits(page);
 await page.goto('/learn');await expect(page.locator('.pc-learning-page')).toBeVisible();
 await expect(page.getByRole('heading',{name:'使用教学',exact:true})).toBeVisible();await fits(page);
 await page.screenshot({path:info.outputPath('learning.png')});
 expect((await call('/mainlines')).length).toBe(0);
});

test('web preferences, personal feedback and unavailable AI respect browser capabilities',async({page},info)=>{
 await prepare(page);
 await page.goto('/settings?tab=security');
 await expect(page.getByRole('tab',{name:'账号与安全'})).toHaveAttribute('aria-selected','true');
 await expect(page.getByText('当前设备',{exact:true}).first()).toBeVisible();await fits(page);
 const appearance=page.getByRole('tab',{name:'外观偏好'});await appearance.click();
 await expect(page.getByRole('tabpanel',{name:'外观偏好'})).toBeVisible();
 await page.goto('/feedback');await expect(page.locator('.pc-feedback-page')).toBeVisible();
 await expect(page.getByText('这个列表还没有反馈。',{exact:true})).toBeVisible();await fits(page);
 await page.goto('/ai');await expect(page.locator('.ai-desktop')).toBeVisible();
 const fallback=page.getByRole('region',{name:'AI 服务不可用'});
 await expect(fallback.getByRole('navigation',{name:'手动规划'}).getByRole('link').first()).toBeVisible();
 await page.screenshot({path:info.outputPath('ai-unavailable.png')});await fits(page);
 await page.goto('/reminders');await expect(page.getByText(/网页版仅提供打开页面且联网时的站内提醒/)).toBeVisible();
 await expect(page.getByRole('button',{name:'开启本设备提醒'})).toHaveCount(0);await fits(page);
});
