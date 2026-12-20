import {randomUUID} from 'node:crypto';
import {expect,test,type Page} from '@playwright/test';

const syntheticDay='2026-12-04';
const shortDate='2026-12-02';
const inbox=(page:Page)=>page.getByRole('combobox',{name:'日期范围'});
const noOverflow=async(page:Page)=>expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
async function fixture(page:Page,theme:'simple'|'stars'='simple'){
  const email=`web-simple-${randomUUID().slice(0,10)}@example.test`, password=`Synth-Web-${randomUUID()}-8`;
  const origin=process.env.PLAN_WEB_SIMPLE_ORIGIN;
  if(!origin||!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error('Only an isolated loopback fixture is allowed');
  const registration=await page.request.post(origin+'/api/auth/register',{data:{email,password,displayName:'网页合成验收'}});
  expect(registration.status()).toBeLessThan(300);const identity=await registration.json(),authorization='Bearer '+identity.accessToken;
  const call=async(path:string,data?:unknown)=>{
    const r=await page.request.fetch(origin+'/api'+path,{method:data?'POST':'GET',headers:{Authorization:authorization},data});
    expect(r.status(),path).toBeLessThan(300);return await r.json();
  };
  const plan=await call('/plans',{name:'网页合成周期计划',startDate:'2026-12-01',endDate:'2026-12-07',restDays:[7]});
  const task=await call(`/plans/${plan.id}/tasks`,{title:'网页跨端合成任务',date:syntheticDay,plannedMinutes:20,category:'STUDY',acceptance:[],required:true,sortOrder:0});
  const old=await call('/todos',{title:'原有有日期待办',note:'合成内容',dueDate:shortDate});
  await page.context().clearCookies();
  await page.clock.setFixedTime(new Date(syntheticDay+'T12:00:00+08:00'));
  await page.addInitScript(({user,theme})=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${encodeURIComponent(user)}`,JSON.stringify({version:1,theme,showIp:false,chosen:true})),{user:identity.user.id,theme});
  await page.goto('/login');
  await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill(password);
  await page.getByRole('button',{name:'登录',exact:true}).click();
  await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-ui-theme',theme);
  expect(await page.evaluate(()=>Boolean((window as Window&{isTauri?:boolean}).isTauri))).toBe(false);
  return {plan,task,old,call};
}

test('ordinary web opens, refreshes and syncs the undated inbox against real V35',async({page,context},info)=>{
  const f=await fixture(page);await page.goto('/todos');
  await expect(inbox(page)).toContainText('全部日期（含未安排）');
  await expect(page.getByRole('heading',{name:f.old.title})).toBeVisible();
  const title='没有日期的网页待办',offline='网页离线合成待办';
  const heading=(value:string)=>page.getByRole('heading',{name:value,exact:true});
  async function add(value:string){await page.getByLabel('快速记录').fill(value);await page.getByRole('button',{name:'记一件事'}).click();await expect(heading(value)).toBeVisible();}
  await add(title);
  expect((await f.call('/todos?scope=INBOX')).find((row:{title:string})=>row.title===title)).toMatchObject({dueDate:null,done:false,version:0});
  await page.getByRole('checkbox',{name:'完成 '+title,exact:true}).check();await expect(heading(title)).toBeHidden();
  await page.getByRole('button',{name:/^已完成/}).click();await expect(heading(title)).toBeVisible();
  await page.getByRole('checkbox',{name:'重新打开 '+title,exact:true}).uncheck();
  await page.getByRole('button',{name:/^待完成/}).click();await expect(heading(title)).toBeVisible();
  await page.goto('/todos?date='+shortDate);await expect(heading(f.old.title)).toBeVisible();await expect(heading(title)).toBeHidden();
  await page.reload();await expect(heading(f.old.title)).toBeVisible();await expect(heading(title)).toBeHidden();
  await page.goto('/todos');await expect(heading(title)).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller)),{timeout:15_000}).toBe(true);
  await context.setOffline(true);
  await add(offline);await expect(heading(offline).locator('..').getByRole('link',{name:'本地修改 · 待同步'})).toBeVisible();
  await heading(offline).locator('..').getByRole('link',{name:'本地修改 · 待同步'}).click();
  const totals=page.locator('.pc-sync-totals dd');await expect(totals).toHaveText(['1','0']);
  await expect(page.getByRole('button',{name:'同步等待项'})).toBeDisabled();
  await context.setOffline(false);
  await page.getByRole('button',{name:'恢复连接',exact:true}).click();
  await expect(totals).toHaveText(['1','0']);
  expect((await f.call('/todos?scope=INBOX')).filter((row:{title:string})=>row.title===offline)).toHaveLength(0);
  await page.getByRole('button',{name:'同步等待项'}).click();await expect(totals).toHaveText(['0','0']);
  const queued=(await f.call('/todos?scope=INBOX')).filter((row:{title:string})=>row.title===offline);
  expect(queued).toHaveLength(1);expect(queued[0]).toMatchObject({dueDate:null,version:0});
  await page.reload();await expect(totals).toHaveText(['0','0']);await noOverflow(page);
  await page.screenshot({path:info.outputPath('sync-clear.png')});
});

test('ordinary web opens plans and schedule deep links with native-only actions excluded',async({page},info)=>{
  const f=await fixture(page);const mobile=info.project.name==='mobile-web';
  await page.goto('/plans');await expect(page.locator('.plans-page.pc-plan')).toBeVisible();
  const newName='从网页界面创建的合成计划';
  await page.getByRole('button',{name:'新建计划',exact:true}).click();
  const sheet=page.getByRole('dialog',{name:'新建计划'});
  await sheet.getByLabel('计划名称').fill(newName);await sheet.getByRole('button',{name:'保存计划'}).click();
  await expect(sheet).toBeHidden();await expect(page.getByRole('heading',{name:newName,exact:true})).toBeVisible();
  expect((await f.call('/plans')).filter((plan:{name:string})=>plan.name===newName)).toHaveLength(1);
  await page.goto('/plans');
  await page.getByRole('link',{name:/网页合成周期计划/}).click();
  await expect(page.getByRole('heading',{name:f.plan.name})).toBeVisible();await page.reload();
  await expect(page.getByRole('navigation',{name:'计划操作'})).toBeVisible();
  await page.getByRole('link',{name:'阶段与模板',exact:true}).click();await expect(page.locator('.studio-page.pc-plan')).toBeVisible();
  const nav=page.getByRole('navigation',{name:mobile?'手机主导航':'主导航',exact:true});
  const visibleMarks=nav.locator(mobile?'a.active,button.active':'a.is-current,.more-button.active');
  await expect(visibleMarks).toHaveCount(1);await expect(visibleMarks.first()).toContainText('计划');
  await nav.getByRole('button',{name:'更多',exact:true}).click();
  const menu=page.getByRole('dialog',{name:'更多功能'});await expect(menu.getByRole('link',{name:/^客户端/})).toHaveCount(0);
  await expect(menu.getByRole('link',{name:/^周复盘/})).toBeVisible();await menu.getByRole('button',{name:'关闭面板'}).click();
  await page.goto('/schedule?plan='+f.plan.id+'&date='+syntheticDay);
  await expect(page.getByRole('combobox',{name:'显示计划'})).toContainText(f.plan.name);
  await page.reload();await expect(page.getByRole('combobox',{name:'显示计划'})).toContainText(f.plan.name);
  await page.getByRole('button',{name:new RegExp(f.task.title)}).click();
  await expect(page.getByText('计划 20 分钟',{exact:false}).last()).toBeVisible();
  expect(await page.evaluate(()=>location.pathname)).toBe('/schedule');
  await noOverflow(page);await page.screenshot({path:info.outputPath('schedule-plan.png')});
});

test('short mobile viewport leaves the focused editor and its scroll-to-save action reachable',async({page},info)=>{
  test.skip(info.project.name!=='mobile-web','Mobile visual viewport simulation');
  await fixture(page);await page.goto('/todos');
  await page.getByRole('button',{name:'添加待办',exact:true}).click();
  const form=page.getByRole('dialog',{name:'添加待办'}),title=form.getByLabel('待办标题');
  await title.click();await expect(title).toBeFocused();await title.fill('小屏输入验收');
  const result=await page.evaluate(()=>{
    const vv=window.visualViewport!;const full=innerHeight;
    Object.defineProperties(vv,{height:{configurable:true,value:310},offsetTop:{configurable:true,value:0},scale:{configurable:true,value:1}});
    vv.dispatchEvent(new Event('resize'));return {full,height:vv.height};
  });
  expect(result.full).toBeGreaterThan(result.height);
  await expect.poll(async()=>(await form.boundingBox())!.height).toBeLessThanOrEqual(310);
  await expect(title).toBeInViewport();
  const save=form.getByRole('button',{name:'保存待办'});await save.scrollIntoViewIfNeeded();
  const bounds=(await save.boundingBox())!;expect(bounds.y+bounds.height).toBeLessThanOrEqual(312);
  await page.screenshot({path:info.outputPath('mobile-keyboard-geometry.png')});
  await save.click();await expect(form).toBeHidden();await expect(page.getByRole('heading',{name:'小屏输入验收'})).toBeVisible();
});

test('ordinary star web keeps the shared todo and date workflow',async({page})=>{
  const f=await fixture(page,'stars');await page.goto('/todos');
  await expect(page.locator('.pc-todos--star, .schedule-select--star')).toHaveCount(0);
  await expect(inbox(page)).toContainText('全部日期（含未安排）');
  const datedTodo=page.getByRole('heading',{name:f.old.title,exact:true});
  await expect(datedTodo).toBeVisible();
  await inbox(page).click();
  await page.getByRole('option',{name:'指定日期',exact:true}).click();
  await expect(datedTodo).toBeHidden();
  await page.getByRole('button',{name:/查看日期/}).click();
  const calendar=page.getByRole('dialog');
  await expect(calendar).toBeVisible();
  await expect(calendar).not.toHaveClass(/schedule-calendar--star/);
  await calendar.locator(`[data-day="${shortDate}"]`).click();
  await expect(datedTodo).toBeVisible();
});
