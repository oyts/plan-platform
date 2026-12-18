import {expect,test,type Page} from '@playwright/test';

async function open(page:Page,theme:string,width:number){
  page.on('pageerror',error=>console.error(error.stack??error.message));
  await page.setViewportSize({width,height:820});
  const user={id:'shared-select',email:'select@example.test',displayName:'选择框测试',role:'ADMIN',emailVerified:true};
  const calls:{path:string;query:string;method:string;body?:Record<string,unknown>}[]=[];
  let reminders={advanceEnabled:false,advanceMinutes:5,startEnabled:false,todoEnabled:false,todoTime:'22:30',zone:'Asia/Shanghai',quietEnabled:false,quietFrom:'23:00',quietUntil:'07:00',hideDetails:true,primaryDeviceId:'device-1' as string|null,version:1};
  let reflection={completionGuide:true,dailyEnabled:false,dailyTime:'22:30',weeklyEnabled:false,weekDay:7,weeklyTime:'22:30',trendEnabled:true,version:1};
  const device={id:'device-1',label:'合成手机',platform:'ANDROID',enabled:true,expiresAt:'2027-01-01T00:00:00Z'};
  const batches=['甲','乙'].map((name,i)=>({importId:`batch-${i}`,sourceVersion:`合成批次${name}`,status:'COMPLETED'}));
  const ticket={id:'sample',title:'合成反馈',category:'BUG',status:'OPEN',version:1,updatedAt:'2026-12-12T00:00:00Z'};
  const feedback=()=>({ticket,steps:'合成步骤',expectedResult:'合成预期',actualResult:'合成实际',messages:[]});
  const facts={arranged:0,arrangedCompleted:0,open:0,skipped:0,actuallyCompleted:0,completedWithoutTime:0};
  await page.addInitScript(({id,theme})=>{
    localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent('web:/api')}:${id}`,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
  },{id:user.id,theme});
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url()),path=url.pathname,method=route.request().method();
    const body=route.request().postDataJSON()??undefined;
    calls.push({path,query:url.search,method,body});
    const reply=(json:unknown)=>route.fulfill({json});
    if(path.startsWith('/api/reflection/days/'))return reply({wins:'',blockers:'',nextFocus:'',energy:'UNSPECIFIED',burden:'UNSPECIFIED',reviewed:false,openToIncrease:false,version:null});
    switch(path){
      case '/api/auth/config':return reply({registrationEnabled:false,invitationEnabled:true,todoEnabled:true,planRestDaysEnabled:true});
      case '/api/auth/refresh':return reply({accessToken:'synthetic-select',user});
      case '/api/auth/me':return reply(user);
      case '/api/admin/access':return reply({allowed:true});
      case '/api/admin/metrics/growth':return reply({from:url.searchParams.get('from'),to:url.searchParams.get('to'),totalRegistered:0,registeredInRange:0,disabled:0,days:[]});
      case '/api/admin/metrics/website':return reply({from:url.searchParams.get('from'),to:url.searchParams.get('to'),days:[]});
      case '/api/admin/ai/usage':return reply({from:url.searchParams.get('from'),to:url.searchParams.get('to'),totals:{requests:0,succeeded:0,failed:0,unknown:0,inputTokens:0,outputTokens:0},days:[],runtime:{enabled:false,circuit:{}},recent:{items:[],page:0,size:10,total:0}});
      case '/api/daily/reminders':return reply({enabled:false});
      case '/api/reminders/devices':return reply([device,{...device,id:'disabled',label:'已关闭的手机',enabled:false}]);
      case '/api/reminders/preferences':if(method==='PUT')reminders={...reminders,...body};return reply(reminders);
      case '/api/reflection/preferences':if(method==='PUT')reflection={...reflection,...body};return reply(reflection);
      case '/api/reflection/facts':return reply({kind:'DAY',start:url.searchParams.get('start'),end:url.searchParams.get('start'),calculatedAt:'2026-12-12T00:00:00Z',plan:facts,todo:facts,routeCompleted:0,recordedPlanSeconds:0,hasApplicableItems:false,allApplicableComplete:false});
      case '/api/reflection/items':case '/api/weekly/reviews':return reply({content:[],totalElements:0,totalPages:0});
      case '/api/reflection/trend':return reply({eligible:false,weeks:[]});
      case '/api/migrations/legacy':return reply(batches);
      case '/api/data/restores':return reply({content:[],totalElements:0,totalPages:0});
      case '/api/migrations/legacy/batch-0/recycling-preview':return reply({alreadyIncluded:true,entries:[]});
      case '/api/admin/feedback':return reply({content:[ticket],page:0,size:10,totalElements:1,totalPages:1});
      case '/api/admin/feedback/sample':if(method==='PUT'&&body?.status)ticket.status=String(body.status);return reply(feedback());
      default:return reply([]);
    }
  });
  return calls;
}
async function choose(page:Page,label:string,option:string){
  const combo=page.getByRole('combobox',{name:label,exact:true});
  await combo.click();
  await page.getByRole('option',{name:option,exact:true}).click();
  await expect(combo).toHaveText(option);
}

for(const [theme,width] of [['simple',1280],['stars',410]] as const){
  test(`template copy confirmation is grouped apart from lesson navigation (${theme})`,async({page},info)=>{
    const calls=await open(page,theme,1280);await page.goto('/learn/template');
    await expect(page.locator('html')).toHaveAttribute('data-ui-theme',theme);
    const plan=theme==='simple';
    await choose(page,'练习结构来源',plan?'一周阅读周期':'吉他入门路线');
    await page.getByRole('textbox',{name:'练习模板名称'}).fill('合成模板');
    const next=page.getByRole('button',{name:'下一步',exact:true});
    await next.click();
    await page.getByRole('checkbox',{name:'我已核对练习结构和保存范围'}).check();
    await page.getByRole('button',{name:'保存为练习模板'}).click();
    await next.click();
    const group=page.getByRole('group',{name:'确认练习副本',exact:true}),confirm=group.getByRole('checkbox'),create=group.getByRole('button',{name:'建立练习副本'});
    await expect(group).toBeVisible();await expect(create).toBeDisabled();await expect(next).toBeDisabled();
    await page.getByRole('textbox',{name:'练习副本名称'}).fill('合成副本');
    if(plan){
      const month=await page.evaluate(()=>new Date().toLocaleDateString('sv-SE').slice(0,7));
      for(const [label,day] of [[/练习新周期开始/,'02'],[/练习新周期结束/,'08']] as const){
        await page.getByRole('button',{name:label}).click();
        await page.getByRole('dialog').locator(`[data-day="${month}-${day}"]`).click();
      }
    }else await expect(page.getByRole('group',{name:'每周休息日'})).toHaveCount(0);
    const actions=page.locator('.lesson-actions');
    await expect(actions.getByRole('button')).toHaveText(['上一步','保存练习','下一步']);
    await expect(page.locator('.lesson-practice .btn.primary')).toHaveText('下一步');
    const geometry=()=>group.evaluate(el=>{
      const area=el.getBoundingClientRect(),label=el.querySelector('label')!.getBoundingClientRect(),button=el.querySelector('button')!.getBoundingClientRect();
      return {area:area.width,button:button.width,sideBySide:Math.abs((label.top+label.bottom-button.top-button.bottom)/2)<2,buttonBelow:button.top>=label.bottom+4};
    });
    const wide=await geometry();expect(wide.sideBySide).toBe(true);expect(wide.button).toBeLessThan(wide.area*.65);
    await create.scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath('template-confirm-wide.png')});
    await page.setViewportSize({width:410,height:720});
    const narrow=await geometry();expect(narrow.buttonBelow).toBe(true);expect(narrow.button).toBeLessThan(narrow.area*.8);
    await expect(create).toBeDisabled();await expect(next).toBeDisabled();
    await confirm.press('Space');await expect(confirm).toBeChecked();await expect(create).toBeEnabled();await expect(next).toBeDisabled();
    await page.keyboard.press('Tab');await expect(create).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(group.getByRole('status')).toHaveText('已建立练习副本，没有创建真实计划或路线。');
    await expect(next).toBeEnabled();await expect(actions.getByRole('button',{name:'上一步'})).toBeEnabled();
    await actions.getByRole('button',{name:'保存练习'}).click();
    await expect(page.getByText('练习已保存在当前设备。')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('textbox',{name:'练习副本名称'})).toHaveValue('合成副本');
    await expect(confirm).not.toBeChecked();await expect(create).toBeDisabled();await expect(next).toBeDisabled();
    await confirm.press('Space');await page.keyboard.press('Tab');await expect(create).toBeFocused();await create.press('Enter');
    await expect(group.getByRole('status')).toBeVisible();await expect(next).toBeEnabled();
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await create.scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath('template-confirm-narrow.png')});
    await next.click();await expect(page.getByRole('heading',{name:'验证互不影响',exact:true})).toBeVisible();
    expect(calls.filter(c=>c.method!=='GET'&&/\/api\/(plans|mainlines|structure-templates)(\/|$)/.test(c.path))).toEqual([]);
  });

  test(`lesson rest days match new plan cards and keep practice rules (${theme})`,async({page},info)=>{
    const calls=await open(page,theme,width);
    const picker=()=>page.getByRole('group',{name:'每周休息日'});
    async function compareCards(){
      const group=picker();
      await expect(group).toHaveClass(/rest-days--wide/);
      await expect(group.getByRole('checkbox')).toHaveCount(7);
      await expect(group.locator('label>span')).toHaveText(['周一','周二','周三','周四','周五','周六','周日']);
      return group.evaluate(el=>{
        const grid=el.querySelector('.weekdays')!,items=Array.from(grid.querySelectorAll('label'));
        const box=items[0].getBoundingClientRect();
        return {layout:getComputedStyle(grid).display,columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,
          rows:new Set(items.map(item=>Math.round(item.getBoundingClientRect().top))).size,
          within:items.every(item=>item.getBoundingClientRect().right<=grid.getBoundingClientRect().right+1),
          minHeight:getComputedStyle(items[0]).minHeight,actualHeight:box.height};
      });
    }
    await page.goto('/plans');
    await expect(page.locator('html')).toHaveAttribute('data-ui-theme',theme);
    await page.getByRole('button',{name:'新建计划',exact:true}).click();
    const reference=await compareCards();
    expect(reference.layout).toBe('grid');expect(reference.within).toBe(true);
    await page.goto('/learn/plan');
    const name=page.getByLabel('练习计划名称',{exact:true});
    await name.fill('七天阅读练习');
    const month=await page.evaluate(()=>new Date().toLocaleDateString('sv-SE').slice(0,7));
    async function pick(label:RegExp,day:string){
      await page.getByRole('button',{name:label}).click();
      await page.getByRole('dialog').locator(`[data-day="${month}-${day}"]`).click();
    }
    await pick(/练习开始日期/,'02');await pick(/练习结束日期/,'08');
    const next=page.getByRole('button',{name:'下一步',exact:true});await next.click();
    const actual=await compareCards();
    expect(actual).toMatchObject({layout:reference.layout,minHeight:reference.minHeight,within:true});
    if(width===1280)expect(actual.rows).toBe(1);else expect(actual.rows).toBeGreaterThan(1);
    await expect(next).toBeDisabled();
    const last=picker().getByRole('checkbox',{name:'星期日'});
    await last.press('Space');await expect(last).toBeChecked();await expect(last).toBeFocused();
    await expect(picker().locator('label.selected')).toHaveText('周日');
    await expect(next).toBeEnabled();
    for(const day of ['一','二','三','四','五','六'])await picker().getByRole('checkbox',{name:`星期${day}`}).check();
    await expect(next).toBeDisabled();
    for(const day of ['一','二','四','五','六'])await picker().getByRole('checkbox',{name:`星期${day}`}).uncheck();
    await page.getByRole('button',{name:'保存练习'}).click();
    await expect(page.getByText('练习已保存在当前设备。')).toBeVisible();
    await page.reload();
    await expect(picker().locator('label.selected')).toHaveText(['周三','周日']);
    await picker().screenshot({path:info.outputPath('plan-lesson-rest-days.png')});
    expect(calls.filter(c=>c.method!=='GET'&&/\/api\/(plans|tasks)(\/|$)/.test(c.path))).toEqual([]);
  });

  test(`template lesson dates use the shared calendar and retain the practice (${theme})`,async({page},info)=>{
    const calls=await open(page,theme,width);await page.goto('/learn/template');
    await choose(page,'练习结构来源','一周阅读周期');
    await page.getByRole('textbox',{name:'练习模板名称'}).fill('合成模板');
    const next=page.getByRole('button',{name:'下一步',exact:true});
    await next.click();
    await page.getByRole('checkbox',{name:'我已核对练习结构和保存范围'}).check();
    await page.getByRole('button',{name:'保存为练习模板'}).click();
    await next.click();
    await page.getByRole('textbox',{name:'练习副本名称'}).fill('合成副本');
    const start=page.getByRole('button',{name:/练习新周期开始/}),end=page.getByRole('button',{name:/练习新周期结束/});
    await start.press('Enter');await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');await expect(start).toBeFocused();
    const month=await page.evaluate(()=>new Date().toLocaleDateString('sv-SE').slice(0,7));
    async function pick(trigger:typeof start,day:string){await trigger.click();await page.getByRole('dialog').locator(`[data-day="${month}-${day}"]`).click();await expect(trigger).toBeFocused();}
    await pick(start,'02');await pick(end,'07');
    await expect(page.getByText(/完整七天/)).toBeVisible();
    await pick(end,'01');await expect(page.getByText('结束日期不能早于开始日期。')).toBeVisible();
    await pick(end,'08');
    const rest=page.getByRole('group',{name:'每周休息日'}),sunday=rest.getByRole('checkbox',{name:'星期日',exact:true});
    await expect(rest).toHaveClass(/rest-days--wide/);await expect(rest.getByRole('checkbox')).toHaveCount(7);
    const rows=await rest.locator('.weekdays label').evaluateAll(labels=>new Set(labels.map(el=>Math.round(el.getBoundingClientRect().top))).size);
    expect(rows).toBe(width===1280?1:2);
    await sunday.press('Space');await expect(sunday).toBeChecked();await expect(sunday).toBeFocused();
    await page.getByRole('button',{name:'保存练习'}).click();await expect(page.getByText('练习已保存在当前设备。')).toBeVisible();
    await page.reload();
    await expect(start).toContainText(`${month}-02`);await expect(end).toContainText(`${month}-08`);
    await expect(page.getByRole('checkbox',{name:'星期日',exact:true})).toBeChecked();
    await page.getByRole('checkbox',{name:'确认建立练习副本，不修改来源'}).check();
    await expect(page.getByRole('button',{name:'建立练习副本'})).toBeEnabled();
    expect(calls.filter(c=>c.method!=='GET'&&/\/(ai|plans|structure-templates)(\/|$)/.test(c.path))).toEqual([]);
    await page.screenshot({path:info.outputPath('template-lesson-dates.png')});
  });
  test(`shared lesson choices honor commit, Escape and draft state (${theme})`,async({page},info)=>{
    const calls=await open(page,theme,width);
    await page.goto('/learn/ai');
    const mode=page.getByRole('combobox',{name:'选择练习模式'});
    await expect(page.locator('html')).toHaveAttribute('data-ui-theme',theme);
    await mode.press('Enter');await expect(page.getByRole('listbox',{name:'选择练习模式'})).toBeVisible();
    await expect(page.getByRole('listbox',{name:'选择练习模式'})).toHaveCSS('background-color',theme==='stars'?'rgb(255, 252, 255)':'rgb(255, 255, 255)');
    await mode.press('End');await mode.press('Escape');await expect(mode).toBeFocused();
    await expect(mode).toHaveText('由我确认模式');await expect(mode).toHaveAttribute('aria-expanded','false');
    await page.getByRole('textbox',{name:'练习目标'}).fill('两周复习英语');
    await page.getByRole('checkbox',{name:'已阅读对话处理说明（练习）'}).check();
    await choose(page,'选择练习模式','目标路线');
    await expect(page.getByRole('button',{name:'下一步',exact:true})).toBeDisabled();
    await mode.press('ArrowUp');await mode.press('ArrowUp');await mode.press('Enter');
    await expect(mode).toHaveText('周期计划');
    await page.getByRole('button',{name:'保存练习'}).click();await expect(page.getByText('练习已保存在当前设备。')).toBeVisible();
    await page.reload();await expect(mode).toHaveText('周期计划');
    await mode.click();await page.screenshot({path:info.outputPath('lesson-picker.png')});await mode.press('Escape');
    await page.goto('/learn/template');
    await choose(page,'练习结构来源','吉他入门路线');
    await page.getByRole('textbox',{name:'练习模板名称'}).fill('吉他课');
    await page.getByRole('button',{name:'下一步',exact:true}).click();
    await expect(page.getByRole('region',{name:'练习模板结构'})).toContainText('认识琴弦');
    await page.getByRole('checkbox',{name:'我已核对练习结构和保存范围'}).check();
    await page.getByRole('button',{name:'保存为练习模板'}).click();
    await page.getByRole('button',{name:'下一步',exact:true}).click();
    await expect(page.getByRole('button',{name:/练习新周期开始|练习新周期结束/})).toHaveCount(0);
    await expect(page.getByRole('group',{name:'每周休息日'})).toHaveCount(0);
    expect(calls.filter(c=>c.method!=='GET'&&/\/(ai|plans|structure-templates)(\/|$)/.test(c.path))).toEqual([]);
  });

  test(`shared web release choices retain numeric, optional and admin state (${theme})`,async({page})=>{
    const calls=await open(page,theme,width);
    await page.goto('/reminders');
    const reminderSave=page.getByRole('button',{name:'保存提醒规则'}),todo=page.getByRole('textbox',{name:'每日时间',exact:true});
    const timePicker=page.getByRole('button',{name:'选择每日时间'});
    await timePicker.press('Enter');await expect(page.getByRole('dialog',{name:'每日时间'})).toBeVisible();
    await page.keyboard.press('Escape');await expect(timePicker).toBeFocused();await expect(todo).toHaveValue('22:30');
    await todo.fill('25:00');await reminderSave.click();
    expect(calls.filter(c=>c.path==='/api/reminders/preferences'&&c.method==='PUT')).toHaveLength(0);
    await timePicker.click();await page.getByRole('dialog',{name:'每日时间'}).getByRole('button',{name:'18:00',exact:true}).click();
    await page.getByRole('button',{name:'应用时间'}).click();
    await expect(timePicker).toBeFocused();
    await page.getByRole('textbox',{name:'免打扰开始',exact:true}).fill('23:10');
    await page.getByRole('textbox',{name:'免打扰结束',exact:true}).fill('07:05');
    await choose(page,'提醒时区','东京');
    await choose(page,'主提醒设备','各已开启设备分别提醒');
    await page.getByRole('button',{name:'保存提醒规则'}).click();
    await expect(page.getByText(/提醒规则已保存/)).toBeVisible();
    expect(calls.find(c=>c.path==='/api/reminders/preferences'&&c.method==='PUT')?.body).toMatchObject({zone:'Asia/Tokyo',primaryDeviceId:null,todoTime:'18:00',quietFrom:'23:10',quietUntil:'07:05'});
    await page.reload();await expect(page.getByRole('combobox',{name:'提醒时区'})).toHaveText('东京');
    await expect(page.getByRole('combobox',{name:'主提醒设备'})).toHaveText('各已开启设备分别提醒');
    await page.goto('/reflection');
    await page.getByText('复盘引导与时间设置',{exact:true}).click();
    await choose(page,'周复盘提醒日','星期四');
    await page.getByRole('textbox',{name:'日复盘时间（北京时间）'}).fill('21:15');
    await page.getByRole('textbox',{name:'周复盘时间（北京时间）'}).fill('20:30');
    await page.getByRole('button',{name:'保存复盘引导设置'}).click();
    await expect.poll(()=>calls.find(c=>c.path==='/api/reflection/preferences'&&c.method==='PUT')?.body?.weekDay).toBe(4);
    expect(calls.find(c=>c.path==='/api/reflection/preferences'&&c.method==='PUT')?.body).toMatchObject({dailyTime:'21:15',weeklyTime:'20:30'});
    await page.goto('/settings?tab=data');
    await page.getByText('旧版迁移工具',{exact:true}).click();
    const recycle=page.getByRole('region',{name:'补迁旧版回收站'});
    await recycle.getByRole('combobox',{name:'已完成批次'}).click();
    await recycle.getByRole('option',{name:/合成批次甲/}).click();
    await recycle.getByRole('button',{name:'只读预检'}).click();
    await expect(recycle.getByText(/无需重复补迁/)).toBeVisible();
    await recycle.getByRole('combobox',{name:'已完成批次'}).click();
    await recycle.getByRole('option',{name:'请选择批次'}).click();
    await expect(recycle.getByText(/无需重复补迁/)).toHaveCount(0);
    await expect(recycle.getByRole('button',{name:'只读预检'})).toBeDisabled();
    await page.goto('/admin/feedback');
    await choose(page,'处理状态','待处理');
    await expect.poll(()=>calls.some(c=>c.path==='/api/admin/feedback'&&c.query.includes('status=OPEN'))).toBe(true);
    await page.getByRole('button',{name:/合成反馈/}).click();
    await choose(page,'更新状态','已解决');
    await page.getByRole('textbox',{name:'处理说明'}).fill('合成处理结果');
    await page.getByRole('button',{name:'保存处理记录'}).click();
    await expect.poll(()=>calls.find(c=>c.path==='/api/admin/feedback/sample'&&c.method==='PUT')?.body?.status).toBe('RESOLVED');
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  });

  test(`web admin date choices keep Beijing range and API values (${theme})`,async({page})=>{
    const calls=await open(page,theme,width);
    const today=await page.evaluate(()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date()));
    const wire=(date:string,days:number)=>{const day=new Date(date+'T00:00:00Z');day.setUTCDate(day.getUTCDate()+days);return day.toISOString().slice(0,10);};
    async function change(route:string,startName:RegExp,endName:RegExp,submitName:string,path:string){
      await page.goto(route);
      const start=page.getByRole('button',{name:startName}),end=page.getByRole('button',{name:endName});
      await end.press('Enter');let dialog=page.getByRole('dialog');
      await expect(dialog.locator(`[data-day="${wire(today,1)}"]`)).toBeDisabled();
      await page.keyboard.press('Escape');await expect(end).toBeFocused();
      await start.press('Enter');dialog=page.getByRole('dialog');
      const chosen=wire(today,-4);
      await dialog.locator(`[data-day="${chosen}"]`).click();
      await expect(start).toBeFocused();
      await page.getByRole('button',{name:submitName,exact:true}).click();
      await expect.poll(()=>calls.filter(c=>c.path===path).at(-1)?.query).toContain(`from=${chosen}`);
      expect(calls.filter(c=>c.path===path).at(-1)?.query).toContain(`to=${today}`);
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
    await change('/admin',/指标开始日期/,/指标结束日期/,'读取统计','/api/admin/metrics/growth');
    await change('/admin/ai',/统计开始日期/,/统计结束日期/,'刷新用量','/api/admin/ai/usage');
  });
}
