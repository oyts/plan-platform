import {randomUUID} from 'node:crypto';
import {expect,test,type Page} from '@playwright/test';

const day='2026-12-04';
export const fits=async(page:Page)=>expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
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
 await page.addInitScript(({id,theme})=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme,showIp:false,chosen:true})),{id:user.user.id,theme});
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
