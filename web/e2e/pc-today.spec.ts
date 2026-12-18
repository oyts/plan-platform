import { expect, test, type Page } from '@playwright/test';
import type { Progress, Task, Today } from '../src/types';

const anchor = '2026-11-20';
const server = 'http://127.0.0.1:43192';
const user = { id: 'pc-today-isolated', email: 'pc-today@example.test', displayName: '今日页合成验收', role: 'USER', emailVerified: true };
const titles = [
  '论文长标题样例：把调研、文献整理、原型验证和后续论文写作串成一条可以落地复查的工作流程',
  '先跑一轮样例并记录需要重看的部分',
];
const long = '先完成可以验证的一小步。遇到暂时卡住的问题，记下来后继续按自己的节奏前进。'.repeat(8);
const planTimes = [['16:10:00', '16:30:00'], ['16:40:00', null], [null, '17:00:00'], [null, null]];

function tasks(): Task[] {
  return Array.from({ length: 31 }, (_, i) => ({
    id: `task-${i+1}`, planId: 'plan-synthetic', tagId: null, tagName: i % 2 ? '论文·准备' : '阶段复核', tagColor: '#7e4cad',
    date: anchor, startTime: planTimes[i % 4][0], endTime: planTimes[i % 4][1],
    plannedMinutes: 20, category: 'STUDY', title: titles[i] ?? `验收任务 ${i+1}`, description: long,
    acceptance: ['留下一份简短笔记', '用自己的话复述成果', '确定下一步行动'], required: true,
    sortOrder: i, version: 0, resourceUrl: '', recurrenceId: null, templateId: null,
    progress: {
      status: i >= 21 ? 'COMPLETED' : i === 20 ? 'SKIPPED' : i === 19 ? 'DEFERRED' : i === 18 ? 'PAUSED' : 'PENDING',
      accumulatedSeconds: i === 18 ? 120 : 0, startedAt: null, completedAt: i >= 21 ? anchor+'T07:00:00Z' : null,
      acceptanceChecks: [false, false, false], note: i === 1 ? '保留已写的结果。' : '',
      deferTo: i === 19 ? '2026-11-21' : null, skipReason: '', version: 1,
    },
  }));
}

type NativeRequest = { path: string; query: string|null; method: string; body: string|null };
async function fixture(page: Page, { native = true, theme = 'simple', partialSupport = true, legacyIp = 'off', size = 31 } = {}) {
  const records = tasks().slice(0,size);
  if(records[2])records[2].acceptance = [];
  let day = anchor;
  let hold: (() => void) | undefined;
  let holdNextStart = false;
  let fail = '';
  const writes: { path: string; query: string|null; body: unknown }[] = [];
  const tokens = { accessToken: 'local-test-only', expiresInSeconds: 3600, user };
  async function answer(request: NativeRequest) {
    const reply = (body: unknown, status = 200) => ({ status, headers: {'content-type':'application/json'}, body: JSON.stringify(body) });
    if (request.path === '/api/auth/config') return reply({ registrationEnabled: false, invitationEnabled: true, planRestDaysEnabled: true, todoEnabled: true, apiVersion: 1 });
    if (request.path === '/api/auth/refresh') return reply(tokens);
    if (request.path === '/api/auth/me') return reply(user);
    if (request.path === '/api/health') return reply({ service:'plan-platform-api', capabilities: { acceptanceAwareCompletion: partialSupport } });
    if (request.path === '/api/dashboard/today') return reply({
      date: day, tasks: records, total: records.length, completed: records.filter(t=>t.progress.status==='COMPLETED').length,
      plannedMinutes: records.length*20, actualSeconds: records.reduce((a,b)=>a+b.progress.accumulatedSeconds,0),
    } satisfies Today);
    if (request.path === '/api/daily/reminders') return reply({ enabled: false });
    if (request.path === '/api/reflection/guides/claim') return reply([]);
    const match = request.path.match(/^\/api\/tasks\/([^/]+)\/(timer\/(?:start|pause)|complete)$/);
    if (!match || request.method !== 'POST') return reply({},404);
    const task = records.find(t=>t.id===match[1])!;
    const body = request.body ? JSON.parse(request.body) : null;
    writes.push({path:request.path, query:request.query, body});
    if (holdNextStart && match[2]==='timer/start') {
      holdNextStart=false;
      await new Promise<void>(resolve=>{hold=resolve;});
    }
    if (fail === match[2]) { fail=''; return reply({message:'本次没有保存，请重试。'},503); }
    const instant = await page.evaluate(()=>Date.now());
    const prev = task.progress;
    const next: Progress = { ...prev, version: prev.version+1 };
    if (match[2]==='timer/start') {next.status='RUNNING';next.startedAt=new Date(instant).toISOString();}
    else {
      const partial = partialSupport && new URLSearchParams(request.query ?? '').get('useAcceptanceResult') === 'true' && task.acceptance.some((_, index) => body.acceptanceChecks[index] === false);
      next.status=match[2]==='complete'?(partial?'PARTIAL':'COMPLETED'):'PAUSED';
      next.accumulatedSeconds += prev.startedAt ? Math.floor((instant-Date.parse(prev.startedAt))/1000) : 0;
      next.startedAt=null;
      if(body){next.note=body.note;next.acceptanceChecks=body.acceptanceChecks;next.completedAt=partial?null:new Date(instant).toISOString();}
    }
    task.progress=next;
    return reply(next);
  }
  if (native) await page.exposeBinding('pcTodayReply', (_, request: NativeRequest) => answer(request));
  else await page.route(url=>url.pathname.startsWith('/api/'), async route => {
    const req=route.request(), url=new URL(req.url());
    await route.fulfill(await answer({path:url.pathname,query:url.search.slice(1)||null,body:req.postData(),method:req.method()}));
  });
  await page.addInitScript(({ native, key, theme, legacyIp }) => {
    if(legacyIp!=='none'&&!sessionStorage.getItem('today-theme-seeded')){
      localStorage.setItem(key,JSON.stringify({version:1,theme,chosen:true,...(legacyIp==='missing'?{}:{showIp:legacyIp==='on'})}));
      sessionStorage.setItem('today-theme-seeded','true');
    }
    if (!native) return;
    const w=window as unknown as {isTauri:boolean; pcTodayReply:(request:NativeRequest)=>Promise<unknown>; __TAURI_INTERNALS__: unknown};
    w.isTauri=true;
    w.__TAURI_INTERNALS__={invoke:async(command:string,args:{request:NativeRequest})=>{
      if(command==='desktop_info')return {version:'0.1.30',serverUrl:'http://127.0.0.1:43192',updatesEnabled:false};
      if(command==='reminder_status')return {enabled:false};
      if(command==='desktop_request')return w.pcTodayReply(args.request);
      return null;
    }};
  },{native,key:`plan-platform:ui:v1:${encodeURIComponent(native ? server : 'web:/api')}:${user.id}`,theme,legacyIp});
  await page.goto(native ? '/#/' : '/');
  await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'今天的任务'})).toBeVisible();
  const later=page.getByRole('button',{name:'稍后再看'});
  if(await later.isVisible())await later.click();
  return { records,writes, holdStart:()=>{holdNextStart=true;}, release:()=>hold?.(), failNext:(path:string)=>{fail=path;}, nextDay:()=>{day='2026-11-21';} };
}

async function selectTheme(page:Page,theme:'简约'|'星下同路'){
  await page.evaluate(()=>{location.hash='/settings?tab=appearance';});
  await page.getByRole('radio',{name:new RegExp(theme)}).check();
  await expect(page.getByRole('checkbox',{name:/双灵|桌宠/})).toHaveCount(0);
  await page.evaluate(()=>{location.hash='/';});
  await expect(page.getByRole('heading',{name:'今日控制台',exact:true})).toBeVisible();
}

test('first theme choice offers themes only and persists the selected style',async({page})=>{
  await fixture(page,{legacyIp:'none',size:1});
  const welcome=page.getByRole('complementary',{name:'首次主题选择'});
  await expect(welcome.getByRole('checkbox')).toHaveCount(0);
  await expect(welcome.getByText('珊瑚与星紫，搭配双轨纹样')).toBeVisible();
  await welcome.getByRole('radio',{name:/星下同路/}).click();await expect(welcome).toHaveCount(0);
  await expect(page.locator('.star-journey').getByRole('button',{name:'开始计时'})).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ui-theme','stars');
  await expect(page.locator('.star-journey').getByRole('button',{name:'开始计时'})).toBeVisible();
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem(`plan-platform:ui:v1:${encodeURIComponent('http://127.0.0.1:43192')}:pc-today-isolated`)!));
  expect(stored).toEqual({version:1,theme:'stars',chosen:true});
});

test('Windows Starbound: decorative hearts and readable hero actions in both window sizes',async({page},info)=>{
  await fixture(page,{theme:'stars',legacyIp:'off',size:1});
  const section=page.locator('.star-journey');
  const main=section.getByRole('button',{name:'开始计时'}),finish=section.getByRole('button',{name:'完成任务'});
  const rail=()=>page.locator('.workspace-shell').evaluate(el=>getComputedStyle(el,'::before').backgroundImage);
  async function contrast(button:typeof main){
    return button.evaluate(el=>{
      const style=getComputedStyle(el);
      const linear=(value:number)=>value/255<=.04045? value/255/12.92:((value/255+.055)/1.055)**2.4;
      const luminance=(rgb:string)=>{const [r,g,b]=(rgb.match(/[\d.]+/g)??[]).map(Number).map(linear);return .2126*r+.7152*g+.0722*b;};
      const a=luminance(style.color),b=luminance(style.backgroundColor);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    });
  }
  for(const width of [1280,410]){
    await page.setViewportSize({width,height:860});
    if(width>1000)expect(await rail()).toContain('linear-gradient');
    expect(await rail()).not.toContain('url(');
    await expect(page.locator('.scene-duo-hearts')).toBeVisible();
    await expect(page.locator('.scene-orbit,.scene-tanglu,.scene-chengling,.star-companion,.star-talk')).toHaveCount(0);
    for(const button of [main,finish]){expect(await contrast(button)).toBeGreaterThanOrEqual(4.5);await button.hover();expect(await contrast(button)).toBeGreaterThanOrEqual(4.5);}
    await main.press('Tab');await expect(finish).toBeFocused();await expect(finish).toHaveCSS('outline-style','solid');
  }
  await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await expect(main).toBeDisabled();await expect(finish).toBeDisabled();
  expect(await contrast(main)).toBeGreaterThanOrEqual(4.5);expect(await contrast(finish)).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({path:info.outputPath('starbound-contrast-offline.png')});
  await page.evaluate(()=>{location.hash='/plans';});
  await expect(page.locator('.starbound-today-page')).toHaveCount(0);
  expect(await rail()).not.toContain('url(');
});

test('Windows Starbound: timer, acceptance and confirmed completion survive without companion controls',async({page},info)=>{
  const f=await fixture(page,{theme:'stars',legacyIp:'on',size:1});
  const region=page.locator('.star-journey'),reply=page.getByRole('region',{name:'双灵互动'});
  const clasp=region.getByRole('img',{name:'双轨汇合'});
  await expect(reply).toHaveCount(0);await expect(clasp).toHaveCount(0);expect(f.writes).toEqual([]);
  await region.getByRole('button',{name:'开始计时',exact:true}).click();
  await expect(region.getByRole('timer')).toBeVisible();
  await expect(page.locator('.today-state[data-task-status=RUNNING]')).toHaveCSS('background-color','rgb(238, 229, 248)');
  await region.getByRole('button',{name:'暂停计时',exact:true}).click();
  await expect(region.getByText('已暂停',{exact:true})).toBeVisible();
  const complete=region.getByRole('button',{name:'完成任务',exact:true}),dialog=page.getByRole('dialog',{name:'完成任务'});
  await complete.click();
  await expect(dialog.getByText('留下一份简短笔记')).toBeVisible();
  await dialog.getByRole('checkbox').first().check();
  await expect(dialog.locator('.today-checklist-items label').first()).toHaveCSS('background-color','rgb(238, 229, 248)');
  f.failNext('complete');await dialog.getByRole('button',{name:'保存为部分完成'}).click();
  await expect(dialog.getByRole('alert')).toContainText('本次没有保存');
  await expect(dialog.getByRole('checkbox').first()).toBeChecked();await expect(clasp).toHaveCount(0);
  await dialog.getByRole('button',{name:'保存为部分完成'}).click();await expect(dialog).toBeHidden();
  await expect(region.getByText('部分完成',{exact:true})).toBeVisible();await expect(clasp).toHaveCount(0);
  await page.setViewportSize({width:410,height:740});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('starbound-today-partial.png'),fullPage:true});
  await complete.click();for(const check of await dialog.getByRole('checkbox').all())await check.check();
  await dialog.getByRole('button',{name:'确认完成',exact:true}).click();
  await expect(clasp).toBeVisible();await expect(reply).toHaveCount(0);
  await expect(page.getByRole('checkbox',{name:/双灵|桌宠/})).toHaveCount(0);
  await selectTheme(page,'简约');
  await expect(clasp).toHaveCount(0);await expect(region.locator('.star-trails')).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'今天的任务',exact:true})).toBeVisible();
});

test('Windows Starbound: no acceptance, skipped and empty days stay honest',async({page})=>{
  const f=await fixture(page,{theme:'stars',legacyIp:'missing',size:3});
  f.records[0].progress.status='SKIPPED';f.records[1].progress.status='DEFERRED';
  await page.reload();
  const region=page.locator('.star-journey');
  await expect(region.getByRole('button',{name:/聊聊这项任务/})).toHaveCount(0);
  await region.getByRole('button',{name:'完成任务'}).click();
  await expect(page.getByRole('dialog',{name:'完成任务'}).getByRole('checkbox')).toHaveCount(0);
  await page.getByRole('dialog',{name:'完成任务'}).getByRole('button',{name:'确认完成'}).click();
  await expect(region.getByText('已跳过或顺延 2 项。')).toBeVisible();
  await expect(region.getByRole('img',{name:'双轨汇合'})).toHaveCount(0);
  f.records.splice(0);await page.reload();
  await expect(region.getByRole('heading',{name:'今天还没有任务'})).toBeVisible();
  await expect(region.getByRole('img',{name:'双轨汇合'})).toHaveCount(0);
});

test('Windows Starbound shell: reserved pet switch and decorative hearts stay scoped',async({page,context},info)=>{
  await fixture(page,{theme:'stars',size:1});
  const go=async(path:string)=>page.evaluate(path=>{location.hash=path;},path);
  const art=page.locator('.scene-duo-hearts'),old=page.locator('.scene-orbit,.scene-tanglu,.scene-chengling');
  for(const [path,heading] of [['/reflection','跨工作区复盘'],['/route-progress','路线进展'],['/settings','设置']]){
    await go(path);await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible();
    await expect(old).toHaveCount(0);await expect(art).toBeVisible();
    await expect(art.locator('..')).toHaveAttribute('aria-hidden','true');
    await expect(art).toHaveCSS('pointer-events','none');
    expect(await page.locator('.workspace-shell').evaluate(el=>getComputedStyle(el,'::before').backgroundImage)).not.toContain('tanglu');
  }
  const pet=page.getByRole('region',{name:'桌宠',exact:true}),toggle=pet.getByRole('switch',{name:'显示桌宠'});
  const themes=page.getByRole('group',{name:'界面主题'});
  for(const width of [1280,410]){
    await page.setViewportSize({width,height:800});await expect(toggle).toBeDisabled();await expect(toggle).not.toBeChecked();
    await expect(toggle).toHaveAccessibleDescription('桌宠功能尚未开放。');
    await expect(page.locator('.preview-dual img')).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const bounds=(await art.boundingBox())!;expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
    await page.locator('.pc-appearance').screenshot({path:info.outputPath(`starbound-pet-settings-${width}.png`)});
  }
  await themes.getByRole('radio',{name:/简约/}).check();
  await expect(page.locator('html')).toHaveAttribute('data-ui-theme','simple');await expect(art).toHaveCount(0);
  await expect(toggle).toBeDisabled();await expect(toggle).not.toBeChecked();
  expect(await page.evaluate(()=>Object.keys(localStorage).some(key=>/desktop.?pet/i.test(key)))).toBe(false);

  const web=await context.newPage();await fixture(web,{native:false,theme:'stars',size:1});await web.goto('/settings');
  await expect(web.getByRole('heading',{name:'设置',exact:true})).toBeVisible();
  await expect(web.getByRole('switch',{name:'显示桌宠'})).toHaveCount(0);
  await expect(web.locator('.scene-duo-hearts')).toHaveCount(0);
  await expect(web.locator('.scene-orbit')).toHaveCount(1);
  await expect(web.locator('.preview-dual img')).toHaveCount(2);
  await web.close();
});

test('simple PC groups 31 rows, displays aligned ranges and a date-stable message',async({page},info)=>{
  const f=await fixture(page);
  const encouragement=page.locator('.today-encouragement');
  const line=await encouragement.textContent();
  expect(line?.length).toBeGreaterThan(10);
  await expect(page.getByText('待处理 19 项',{exact:true})).toBeVisible();
  await expect(page.getByRole('progressbar',{name:'今日任务完成进度'})).toHaveAttribute('max','31');
  await expect(page.locator('.today-task')).toHaveCount(6);
  await expect(page.locator('.today-task-time').first()).toHaveText('16:10 – 16:30');
  await expect(page.locator('.today-task-time').nth(1)).toHaveText('16:40 开始');
  await expect(page.locator('.today-task-time').nth(2)).toHaveText('17:00 结束');
  await expect(page.locator('.today-task-time').nth(3)).toHaveText('未排时段');
  const first=page.locator('.today-task').first();
  await expect(first.getByRole('heading')).toHaveText(titles[0]);
  await expect(first.locator('details p')).toBeHidden();
  await first.getByText('查看说明',{exact:true}).click();
  await expect(first.locator('details p')).toHaveText(long);
  await first.getByText('收起说明',{exact:true}).click();
  expect(await page.locator('.today-task').evaluateAll(rows=>rows.slice(0,2).map(e=>getComputedStyle(e).backgroundColor))).toEqual(['rgb(255, 255, 255)','rgb(247, 247, 248)']);
  await page.getByRole('button',{name:'下一页'}).click();
  await expect(page.getByText('第 2 / 4 页')).toBeVisible();
  await expect(page.getByText('待处理 19 项',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'已完成 10'}).click();
  await expect(page.locator('.today-state[data-task-status=COMPLETED]')).toHaveCount(6);
  await expect(page.locator('.today-state[data-task-status=COMPLETED] svg').first()).toBeVisible();
  await page.getByRole('button',{name:'跳过或顺延 2'}).click();
  await expect(page.locator('.today-task')).toHaveCount(2);
  await expect(page.getByText('已顺延',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'全部 31'}).click();
  await expect(page.getByText('第 1 / 6 页')).toBeVisible();
  await page.setViewportSize({width:900,height:600});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  expect(await page.locator('.date-block strong').evaluate(el=>{
    const text=document.createRange();text.selectNodeContents(el);
    return text.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right-6;
  })).toBe(true);
  const modeLabel=page.getByRole('button',{name:'工作模式：周期计划'}).locator('span');
  if (await modeLabel.count()) {
    expect(await modeLabel.evaluate(el=>{const text=document.createRange();text.selectNodeContents(el);return text.getClientRects().length;})).toBe(1);
  } else {
    const nativeMode = page.getByRole('combobox',{ name: '工作模式',exact:true });
    await expect(nativeMode).toBeVisible();
    expect(await nativeMode.evaluate(el=>el.getBoundingClientRect().right<=innerWidth)).toBe(true);
  }
  await page.evaluate(()=>window.scrollTo(0,0));
  expect((await page.locator('.today-task h3').first().boundingBox())!.y).toBeLessThan(600);
  await page.screenshot({path:info.outputPath('pc-short-today.png')});
  await page.reload(); await expect(encouragement).toHaveText(line!);
  f.nextDay(); await page.reload(); await expect(encouragement).not.toHaveText(line!);
});

test('timer waits for a real response; ticks, reloads, pauses and resumes independently',async({page},info)=>{
  await page.clock.install({time:new Date(anchor+'T08:00:00Z')});
  const f=await fixture(page);
  const first=page.locator('.today-task').first();
  f.holdStart(); await first.getByRole('button',{name:'开始'}).click();
  await expect(first.getByRole('button',{name:'启动中…'})).toBeDisabled();
  await expect(page.getByRole('timer')).toHaveCount(0);
  f.release(); await expect(page.getByRole('timer')).toBeVisible();
  await page.clock.fastForward(4900);
  await expect(page.getByRole('timer')).toHaveText(/00:00:0[4-9]/);
  await page.reload(); await expect(page.getByRole('timer')).toHaveText(/00:00:0[4-9]/);
  const second=page.locator('.today-task').nth(1);
  await second.getByRole('button',{name:'开始'}).click();
  const select=page.getByRole('combobox',{name:'选择正在计时的任务'});
  await expect(select).toHaveText((await second.getByRole('heading').textContent())!);
  await select.press('Home');await select.press('Enter');
  await expect(page.getByRole('timer')).toHaveText(/00:00:0[4-9]/);
  await page.screenshot({path:info.outputPath('pc-live-timer.png')});
  await page.getByRole('button',{name:'暂停计时',exact:true}).click();
  await expect(first.locator('.today-state')).toHaveText('已暂停');
  await expect(first.locator('.today-task-elapsed')).toHaveText(/00:00:0[4-9]/);
  await first.getByRole('button',{name:'继续'}).click();
  await expect(select).toHaveText((await first.getByRole('heading').textContent())!);
  await page.clock.fastForward(2200);
  await expect(page.getByRole('timer')).toHaveText(/00:00:0[6-9]|00:00:1[0-9]/);
  expect(f.writes.slice(0,4).map(w=>w.query)).toEqual(['version=1','version=1','version=2','version=3']);
});

test('completion keeps form after a failure, grows the note, then updates the whole-day progress', async({page},info)=>{
  const f=await fixture(page);
  const trigger=page.locator('.today-task').nth(1).getByRole('button',{name:'完成',exact:true});
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:'完成任务'});
  const note=dialog.getByLabel('结果备注');
  await expect(dialog.getByRole('heading')).toBeFocused();
  await expect(note).toHaveValue('保留已写的结果。');
  const alignment=await dialog.getByRole('checkbox').first().evaluate(el=>{
    const text=el.closest('label')!.querySelector('span')!;
    const a=el.getBoundingClientRect(),b=text.getBoundingClientRect();
    return {gap:b.left-a.right,offset:Math.abs(a.top+a.height/2-b.top-Number.parseFloat(getComputedStyle(text).lineHeight)/2)};
  });
  expect(alignment.gap).toBeGreaterThanOrEqual(8);
  expect(alignment.offset).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  const submit=dialog.getByRole('button',{name:'确认完成'});
  await expect(dialog.getByRole('button',{name:'保存为部分完成'})).toBeEnabled();
  await expect(submit).toHaveCount(0);
  const before=(await note.boundingBox())!.height;
  const noteText='本轮总结\n'+'练习时遇到一个问题，明天先把这一步拆开。\n'.repeat(6);
  await note.fill(noteText);
  expect((await note.boundingBox())!.height).toBeGreaterThan(before);
  expect(await note.evaluate(el=>getComputedStyle(el).resize)).toBe('none');
  for(const check of await dialog.getByRole('checkbox').all())await check.check();
  await expect(submit).toBeEnabled();
  await note.evaluate(el=>{el.scrollTop=0;});
  await page.screenshot({path:info.outputPath('pc-completion-dialog.png')});
  f.failNext('complete'); await submit.click();
  await expect(dialog.getByRole('alert')).toHaveText('本次没有保存，请重试。');
  await expect(note).toHaveValue(noteText);
  await expect(dialog.getByRole('checkbox',{checked:true})).toHaveCount(3);
  await submit.click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText('任务已完成，进度已更新。')).toBeVisible();
  await expect(page.getByText('待处理 18 项',{exact:true})).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveAttribute('value','11');
  await expect(page.getByRole('progressbar')).toHaveAttribute('max','31');
  await expect(page.getByRole('button',{name:'待处理 18'})).toBeFocused();
  expect(f.writes.at(-1)?.body).toEqual({note:noteText,acceptanceChecks:[true,true,true],version:1});
});

test('simple PC saves zero then some checks, keeps notes and time, then completes', async({page},info)=>{
  await page.clock.install({time:new Date(anchor+'T08:00:00Z')});
  const f=await fixture(page);
  const row=page.locator('.today-task').first();
  const dialog=page.getByRole('dialog',{name:'完成任务'});
  const submit=dialog.getByRole('button',{name:'保存为部分完成'});
  const note=dialog.getByLabel('结果备注');
  const bar=page.getByRole('progressbar');
  await row.getByRole('button',{name:'开始',exact:true}).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await page.clock.fastForward(5200);
  await row.getByRole('button',{name:'完成',exact:true}).click();
  await note.fill('首轮进度');
  await expect(dialog.getByText(/不计入已完成数量/)).toBeVisible();
  await page.screenshot({path:info.outputPath('pc-partial-review.png')});
  await submit.click();
  await expect(row.locator('.today-state')).toHaveText('部分完成');
  await expect(row.locator('.today-task-elapsed')).toHaveText(/00:00:0[5-9]/);
  await expect(bar).toHaveAttribute('value','10');
  await expect(page.getByRole('timer')).toHaveCount(0);
  expect(f.writes.map(x=>x.path.split('/').at(-1))).toEqual(['start','complete']);
  expect(f.writes[1]).toMatchObject({query:'useAcceptanceResult=true&taskVersion=0',body:{acceptanceChecks:[false,false,false],version:2,note:'首轮进度'}});
  await page.reload();
  await expect(row.getByRole('button',{name:'继续'})).toBeVisible();
  await row.getByRole('button',{name:'完成',exact:true}).click();
  await expect(note).toHaveValue('首轮进度');
  await dialog.getByRole('checkbox').first().check();
  await submit.click();
  await expect(bar).toHaveAttribute('value','10');
  await row.getByRole('button',{name:'继续'}).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await row.getByRole('button',{name:'完成',exact:true}).click();
  await expect(dialog.getByRole('checkbox',{checked:true})).toHaveCount(1);
  for(const check of await dialog.getByRole('checkbox').all())await check.check();
  await dialog.getByRole('button',{name:'确认完成'}).click();
  await expect(bar).toHaveAttribute('value','11');
  await page.locator('.today-task').filter({hasText:'验收任务 3'}).getByRole('button',{name:'完成',exact:true}).click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await dialog.getByRole('button',{name:'确认完成'}).click();
  await expect(bar).toHaveAttribute('value','12');
  expect(f.writes.slice(-2).every(write=>write.query==='useAcceptanceResult=true&taskVersion=0')).toBe(true);
});

test('old server never receives an incomplete result as a legacy completion', async({page})=>{
  const f=await fixture(page,{partialSupport:false});
  await page.locator('.today-task').first().getByRole('button',{name:'完成',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'完成任务'});
  await dialog.getByLabel('结果备注').fill('本次保留');
  await dialog.getByRole('button',{name:'保存为部分完成'}).click();
  await expect(dialog.getByRole('alert')).toContainText('当前服务器暂不支持部分完成');
  await expect(dialog.getByLabel('结果备注')).toHaveValue('本次保留');
  expect(f.writes).toHaveLength(0);
  for(const check of await dialog.getByRole('checkbox').all())await check.check();
  await dialog.getByRole('button',{name:'确认完成'}).click();
  await expect(page.getByRole('progressbar')).toHaveAttribute('value','11');
  expect(f.writes[0].query).toBeNull();
});

test('star layout: today stays read-only offline and shares the compact layout on Windows and web',async({page},info)=>{
  const f=await fixture(page);
  await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
  const first=page.locator('.today-task').first();
  await expect(first.getByRole('button',{name:'开始'})).toBeDisabled();
  await expect(first.getByRole('button',{name:'完成',exact:true})).toBeDisabled();
  expect(f.writes).toHaveLength(0);
  const stars=await page.context().newPage();
  await fixture(stars,{theme:'stars'});
  await expect(stars.locator('html')).toHaveAttribute('data-ui-theme','stars');
  await expect(stars.locator('.starbound-today-page')).toHaveCount(1);
  await expect(stars.locator('.today-focus-page')).toHaveCount(1);
  await expect(stars.locator('.today-task').first()).toBeVisible();
  await stars.close();
  const phone=await page.context().newPage();
  await phone.setViewportSize({width:390,height:740});
  await fixture(phone,{native:false,theme:'stars'});
  await expect(phone.locator('html')).toHaveAttribute('data-ui-ip','on');
  await expect(phone.locator('.starbound-today-page')).toHaveCount(0);
  await expect(phone.locator('.today-focus-page')).toHaveCount(1);
  await expect(phone.locator('.today-task').first()).toBeVisible();
  expect(await phone.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await phone.screenshot({path:info.outputPath('mobile-web-compact.png')});
});
