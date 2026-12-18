import {expect,test,type Page} from '@playwright/test';

async function open(page:Page,{path='/learn',theme='simple',id='10000000-0000-4000-8000-000000000001'}={}){
  const url='https://learn.example.test';
  const user={id,role:'USER',email:'learn@example.test',displayName:'教学合成用户'};
  const writes:string[]=[];
  const response=(body:unknown)=>({status:200,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  await page.exposeBinding('learnBridge',(_,cmd:string,args:{request?:{path:string;method:string}})=>{
    if(cmd==='desktop_info')return {version:'0.1.30',serverUrl:url,updatesEnabled:false};
    if(cmd==='reminder_status')return {enabled:false};
    if(cmd!=='desktop_request')return null;
    const {path,method}=args.request!;
    if(/\/api\/(plans|tasks|mainlines|todos|sync)(\/|\?|$)/.test(path)&&!['GET','HEAD'].includes(method))writes.push(path);
    switch(path){
      case '/api/auth/config':return response({apiVersion:1,serverVersion:'0.1.30',invitationEnabled:true,registrationEnabled:false});
      case '/api/auth/refresh':return response({accessToken:'synthetic-learning-session',user});
      case '/api/auth/me':return response(user);
      case '/api/daily/reminders':return response({enabled:false});
      default:return response([]);
    }
  });
  await page.addInitScript(({id,url,theme})=>{
    localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(url)}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
    localStorage.setItem('plan-platform:release-highlights-seen',JSON.stringify([JSON.stringify(['native','0.1.30',''])]));
    const win=window as unknown as {learnBridge:(cmd:string,args:unknown)=>unknown};
    Object.assign(win,{isTauri:true,__TAURI_INTERNALS__:{invoke:(cmd:string,args:unknown)=>win.learnBridge(cmd,args)}});
  },{id,url,theme});
  await page.goto('/#/help');
  await enter(page,path);
  return writes;
}
async function enter(page:Page,path:string){
  await expect(page.getByRole('link',{name:'反馈与诊断',exact:true})).toBeVisible();
  await page.evaluate(target=>{location.hash=target;},path);
  await expect(page.getByRole('heading',{name:'使用教学',exact:true})).toBeVisible();
}
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const link=(page:Page,name:string)=>page.getByRole('link',{name,exact:true});

test('Windows star teaching restores prior practice, keeps the selected step legible and writes no business data',async({page},info)=>{
 const writes=await open(page,{theme:'stars'}),root=page.locator('.pc-learning-page--star');
 await expect(root.locator('.pc-lesson-card')).toHaveCount(6);
 const first=root.locator('.pc-lessons-core .pc-lesson-entry a').first();
 await expect(first).toHaveCSS('background-color','rgb(83, 52, 135)');
 await page.screenshot({path:info.outputPath('learn-star-home-wide.png')});
 const model=await import('../src/learningModel'),progress=model.freshProgress();
 Object.assign(progress.todo,{step:1});Object.assign(progress.todo.practice,{task:'旧练习待办',note:'旧练习备注'});
 await page.evaluate(({key,payload})=>new Promise<void>((resolve,reject)=>{
  const req=indexedDB.open('plan-platform-learning',1);req.onerror=()=>reject(req.error);
  req.onsuccess=()=>{const db=req.result,tx=db.transaction('progress','readwrite');tx.objectStore('progress').put(payload,key);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};
 }),{key:model.learningKey('https://learn.example.test','https://learn.example.test|10000000-0000-4000-8000-000000000001'),payload:JSON.stringify({version:1,progress})});
 await page.goto('/#/help');await page.reload();await enter(page,'/learn');
 await root.locator('a[href="#/learn/todo"]').press('Enter');
 const note=root.getByRole('textbox',{name:'练习待办备注'});await expect(note).toHaveValue('旧练习备注');
 const current=root.locator('.lesson-steps [aria-current=step]');
 await expect(current).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(current).toHaveCSS('background-color','rgb(83, 52, 135)');
 await page.setViewportSize({width:410,height:720});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await button(page,'下一步').press('Enter');await expect(root.getByText('旧练习待办',{exact:true})).toBeVisible();
 await button(page,'上一步').press('Enter');await expect(note).toHaveValue('旧练习备注');
 await page.screenshot({path:info.outputPath('learn-star-practice-narrow.png')});
 expect(writes).toEqual([]);
});

test('ordinary star Web teaching does not acquire Windows surfaces',async({page})=>{
 const user={id:'web-learning-star',role:'USER',email:'learning@example.test',displayName:'网页教学合成用户'};
 await page.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),user.id);
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname,replies:Record<string,unknown>={'/api/auth/config':{registrationEnabled:false},'/api/auth/refresh':{accessToken:'synthetic-learning-session',user},'/api/auth/me':user};
  await route.fulfill({json:replies[path]??[]});
 });
 await page.goto('/learn');await expect(page.locator('html')).toHaveAttribute('data-ui-theme','stars');
 await expect(page.getByRole('heading',{name:'使用教学'})).toBeVisible();
 await expect(page.locator('.pc-learning-page--star')).toHaveCount(0);
});

test('PC places the three modes ahead of advanced lessons and their real links open practice',async({page},info)=>{
  await open(page);
  const core=page.getByRole('region',{name:'三种规划模式'}),advanced=page.getByRole('region',{name:'进阶练习'});
  await expect(core.getByRole('heading',{level:3})).toHaveText(['周期计划','目标路线','今日待办']);
  await expect(advanced.getByRole('heading',{level:3})).toHaveText(['离线与同步','AI 规划','整套模板']);
  await expect(core.getByText(/约 3 分钟/)).toHaveCount(2);
  for(const group of [core,advanced]){
    const rows=await group.locator('.pc-lesson-entry').evaluateAll(elements=>elements.map(element=>Array.from(element.children,child=>{
      const box=child.getBoundingClientRect();return box.top+box.height/2;
    })));
    expect(rows.flat().every(center=>Math.abs(center-rows[0][0])<=1)).toBe(true);
  }
  await expect(page.getByRole('navigation',{name:'教学课程'})).toHaveCount(0);
  await page.screenshot({path:info.outputPath('learn-home-wide.png')});
  for(const [course,label] of [['目标路线','练习目标名称'],['今日待办','练习待办标题']]){
    await link(page,course+'：开始练习').press('Enter');
    await expect(page.getByLabel(label)).toBeVisible();
    await link(page,'全部课程').click();
  }
  await link(page,'离线与同步：开始练习').click();
  await expect(page.getByRole('heading',{name:'准备离线'})).toBeVisible();
});

test('PC plan deep link validates, saves, reopens and focuses steps without writing business data',async({page},info)=>{
  const legacy=await page.context().newPage();
  await open(legacy,{theme:'stars',path:'/learn/plan'});
  await legacy.getByLabel('练习计划名称').fill('隔离阅读练习');
  await legacy.getByLabel('练习开始日期').fill('2026-12-02');
  await legacy.getByLabel('练习结束日期').fill('2027-01-02');
  await button(legacy,'保存练习').click();await expect(legacy.getByText('练习已保存在当前设备。')).toBeVisible();
  await legacy.close();
  await page.clock.setFixedTime(new Date(2026,11,1,12));
  const writes=await open(page,{path:'/learn/plan'});
  const name=page.getByLabel('练习计划名称',{exact:true});
  const start=page.getByRole('button',{name:/^练习开始日期/}),end=page.getByRole('button',{name:/^练习结束日期/});
  const next=button(page,'下一步');
  await expect(next).toBeDisabled();await expect(button(page,'上一步')).toBeDisabled();
  await expect(name).toHaveValue('隔离阅读练习');
  await expect(end).toContainText('2027-01-02');
  await start.press('ArrowDown');
  const startCal=page.getByRole('dialog',{name:'选择练习开始日期'});
  await expect(startCal.getByRole('button',{name:'2026 年 12 月 02 日'})).toBeFocused();
  await page.keyboard.press('ArrowLeft');await page.keyboard.press('Enter');
  await expect(start).toContainText('2026-12-01');await expect(end).toContainText('2027-01-02');
  await expect(next).toBeDisabled();await expect(next).toHaveAccessibleDescription(/最多 31 天/);
  await expect(page.getByText(/最多 31 天/)).toHaveCount(1);
  const steps=page.locator('.lesson-instructions'),form=page.locator('.lesson-practice');
  expect((await steps.boundingBox())!.height).toBeLessThan((await form.boundingBox())!.height);
  await button(page,'保存练习').click();await expect(page.getByText('练习已保存在当前设备。')).toBeVisible();
  await link(page,'全部课程').click();await expect(link(page,'周期计划：继续练习')).toBeVisible();
  await link(page,'周期计划：继续练习').click();await expect(name).toHaveValue('隔离阅读练习');
  await page.setViewportSize({width:420,height:680});
  await end.click();
  const endCal=page.getByRole('dialog',{name:'选择练习结束日期'});
  await expect(endCal.getByRole('button',{name:'2027 年 01 月 01 日'})).toBeDisabled();
  await expect(endCal.getByRole('button',{name:'2026 年 12 月 31 日'})).toBeFocused();
  await endCal.screenshot({path:info.outputPath('learn-calendar-narrow.png')});
  await page.keyboard.press('Enter');await expect(end).toBeFocused();
  await expect(page.locator('#practice-period-help')).toContainText('当前选择 31 天');
  await next.press('Enter');
  await expect(page.getByRole('heading',{name:'选择休息日',exact:true})).toBeFocused();
  await page.goto('/#/help');await page.reload();await enter(page,'/learn/plan');
  await expect(page.getByRole('heading',{name:'选择休息日',exact:true})).toBeVisible();
  await page.getByRole('checkbox',{name:'星期三'}).check();await next.click();
  await page.getByLabel('练习任务标题').fill('阅读');
  const task=page.getByRole('button',{name:/^练习任务日期/});
  await task.click();
  const taskCal=page.getByRole('dialog',{name:'选择练习任务日期'});
  await taskCal.getByRole('button',{name:'2026 年 12 月 02 日'}).click();
  await expect(task).toHaveAccessibleDescription(/休息日/);await expect(next).toBeDisabled();
  await task.click();await taskCal.getByRole('button',{name:'2026 年 12 月 03 日'}).click();
  await expect(next).toBeEnabled();
  await button(page,'上一步').click();
  await button(page,'上一步').click();await expect(name).toHaveValue('隔离阅读练习');
  expect((await form.boundingBox())!.y).toBeLessThan((await steps.boundingBox())!.y);
  await next.scrollIntoViewIfNeeded();await expect(next).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await form.screenshot({path:info.outputPath('learn-plan-narrow.png')});
  const other=await page.context().newPage();
  await open(other,{path:'/learn/plan',id:'10000000-0000-4000-8000-000000000002'});
  await expect(other.getByLabel('练习计划名称')).toHaveValue('');
  await other.close();
  expect(writes).toEqual([]);
});

test('older theme retains the original navigation and practice layout',async({page})=>{
  await open(page,{theme:'stars',path:'/learn/todo'});
  await expect(page.getByRole('navigation',{name:'教学课程'})).toBeVisible();
  await expect(page.locator('.pc-learning-page')).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'动手试一试'})).toBeVisible();
  await expect(page.getByLabel('练习待办标题')).toBeVisible();
});
