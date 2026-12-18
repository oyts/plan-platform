import {expect,test,type Page} from '@playwright/test';

async function open(page:Page,path:string,theme:string,width:number){
  await page.setViewportSize({width,height:820});
  const server='https://form-rhythm.example.test';
  const user={id:'form-rhythm',role:'USER',email:'form-rhythm@example.test',displayName:'表单测试账号'};
  const calls:string[]=[];
  const response=(body:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  await page.route('**/api/**',route=>route.abort());
  await page.exposeBinding('formRhythm',(_,command:string,args:{request:{path:string;method:string;body?:string}})=>{
    if(command==='desktop_info')return {version:'0.1.32',serverUrl:server,updatesEnabled:false};
    if(command==='reminder_status')return {enabled:false};
    if(command!=='desktop_request')return null;
    const {path,body}=args.request;
    calls.push(path);
    switch(path){
      case '/api/auth/config':return response({registrationEnabled:false,invitationEnabled:true,todoEnabled:true});
      case '/api/auth/refresh':return response({accessToken:'synthetic-form-session',user});
      case '/api/auth/me':return response(user);
      case '/api/daily/reminders':return response({enabled:false});
      case '/api/dashboard/today':return response({date:'2026-12-12',tasks:[],total:0,completed:0,actualSeconds:0,plannedMinutes:0});
      case '/api/data/restores':return response({content:[],totalElements:0,totalPages:0});
      case '/api/migrations/legacy/preview':return JSON.parse(body??'{}').fail
        ? response({message:'合成文件未通过预检'},422)
        : response({ready:true,plans:2,tasks:4,mainlines:1,mainlineItems:3,reflections:0,timeEntries:1,warnings:['合成预检提示'],errors:[]});
      case '/api/migrations/legacy/import':return response({tasks:4,mainlineItems:3,timeEntries:1});
      default:return response([]);
    }
  });
  await page.addInitScript(({server,user,theme})=>{
    localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(server)}:${user.id}`,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
    localStorage.setItem('plan-platform:release-highlights-seen',JSON.stringify([JSON.stringify(['native','0.1.32',''])]));
    const win=window as unknown as {formRhythm:(command:string,args:unknown)=>unknown};
    Object.assign(win,{isTauri:true,__TAURI_INTERNALS__:{invoke:win.formRhythm}});
  },{server,user,theme});
  await page.goto('/#/help');
  await expect(page.getByRole('link',{name:'反馈与诊断',exact:true})).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-ui-theme',theme);
  await page.evaluate(target=>{location.hash=target;},path);
  return calls;
}

for(const [theme,width] of [['simple',1280],['simple',410],['stars',1280],['stars',410]] as const){
  test(`migration controls have space and preserve preview/confirm (${theme}/${width})`,async({page},info)=>{
    const calls=await open(page,'/settings?tab=data',theme,width);
    const summary=page.locator('.pc-settings-legacy > summary');
    await summary.press('Enter');
    const card=page.getByRole('region',{name:'旧版备份迁移'});
    const select=card.getByRole('button',{name:'选择旧版备份文件'});
    const confirm=card.getByRole('button',{name:'确认迁移'});
    await expect(confirm).toBeDisabled();
    const margin=await card.locator('.pc-migration-flow').evaluate(el=>{
      const file=el.querySelector('.ai-json-file')!.getBoundingClientRect();
      const button=el.querySelector(':scope > button')!.getBoundingClientRect();
      return button.top-file.bottom;
    });
    expect(margin).toBeGreaterThanOrEqual(10);
    const file=(json:string)=>({name:'synthetic-backup.json',mimeType:'application/json',buffer:Buffer.from(json)});
    const picker=page.waitForEvent('filechooser');
    await select.press('Enter');
    await (await picker).setFiles(file('{"fail":true}'));
    await expect(card.getByRole('alert')).toContainText('合成文件未通过预检');
    await expect(confirm).toBeDisabled();
    await card.locator('input[type=file]').setInputFiles(file('{}'));
    await expect(card.getByRole('alert')).toHaveCount(0);
    await expect(card.getByRole('heading',{name:'预检结果'})).toBeVisible();
    await expect(confirm).toBeEnabled();
    expect(calls.filter(path=>path.endsWith('/legacy/import'))).toEqual([]);
    await select.focus();await page.keyboard.press('Tab');await expect(confirm).toBeFocused();
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await card.screenshot({path:info.outputPath('migration-card.png')});
    await confirm.press('Enter');
    await expect(page.getByRole('status').filter({hasText:'迁移完成'})).toBeVisible();
    expect(calls.filter(path=>path.endsWith('/legacy/import'))).toHaveLength(1);
  });

  test(`teaching grows and shrinks without manual resize (${theme}/${width})`,async({page},info)=>{
    const calls=await open(page,'/learn/ai',theme,width);
    const target=page.getByRole('textbox',{name:'练习目标'});
    await expect(target).toBeVisible();
    await expect(target).toHaveCSS('resize','none');
    await expect(target).toHaveAttribute('maxlength','180');
    await target.focus();await expect(target).toBeFocused();
    await expect(target).toHaveCSS('outline-style','solid');
    const height=()=>target.evaluate(el=>el.getBoundingClientRect().height);
    await target.fill('');
    const empty=await height();
    const expanded=Array.from({length:24},(_,i)=>`练习${i+1}`).join('\n');
    await target.fill(expanded);
    await expect.poll(height).toBeGreaterThan(empty+20);
    expect(await height()).toBeLessThanOrEqual(230);
    expect(await target.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
    await target.fill('两周复习英语\n每天二十分钟');
    await expect.poll(height).toBeLessThan(empty+30);
    await page.getByRole('button',{name:'保存练习'}).click();
    await expect(page.getByText('练习已保存在当前设备。')).toBeVisible();
    await page.goto('/#/help');
    await page.reload();
    await expect(page.getByRole('link',{name:'反馈与诊断',exact:true})).toBeVisible();
    await page.evaluate(()=>{location.hash='/learn/ai';});
    await expect(target).toHaveValue('两周复习英语\n每天二十分钟');
    await target.screenshot({path:info.outputPath('learning-goal.png')});
    await page.getByRole('link',{name:'全部课程'}).click();
    await page.getByRole('link',{name:'今日待办：开始练习'}).click();
    await page.getByLabel('练习待办标题').fill('寄出资料');
    await page.getByRole('button',{name:'下一步'}).click();
    const note=page.getByRole('textbox',{name:'练习待办备注'});
    await expect(note).toHaveCSS('resize','none');
    await expect(note).toHaveAttribute('maxlength','180');
    await expect(page.getByRole('button',{name:'下一步'})).toBeDisabled();
    await note.fill('确认收件地址');
    await page.getByRole('button',{name:'下一步'}).click();
    await expect(page.getByText('确认收件地址',{exact:true})).toBeVisible();
    expect(calls.filter(path=>/\/api\/(ai|todos|tasks)\//.test(path))).toEqual([]);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  });
}
