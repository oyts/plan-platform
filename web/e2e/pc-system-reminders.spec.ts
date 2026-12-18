import {expect,test,type Page} from '@playwright/test';
import type {ReminderDevice,ReminderNativeStatus,ReminderPreferences} from '../src/reminders';

const server='http://127.0.0.1:43273',date='2026-11-29';
const user={id:'synthetic-reminders-user',email:'reminders@example.test',displayName:'系统提醒验收',role:'USER'};
const id='synthetic-local-windows';
const fakeTime=new Date('2026-11-29T12:00:00+08:00');
const defaults:ReminderPreferences={advanceEnabled:false,advanceMinutes:5,startEnabled:false,todoEnabled:false,todoTime:'22:30',zone:'Asia/Shanghai',
 quietEnabled:false,quietFrom:'23:00',quietUntil:'07:00',hideDetails:true,primaryDeviceId:null,version:4};
const phone:ReminderDevice={id:'synthetic-phone',platform:'ANDROID',label:'合成手机',enabled:true,expiresAt:'2026-12-12T10:00:00Z',lastSeenAt:null};
const closed:ReminderDevice={...phone,id:'synthetic-closed',label:'已关闭的合成设备',enabled:false};
const expired:ReminderDevice={...phone,id:'synthetic-expired',label:'已过期的合成设备',expiresAt:'2026-11-11T10:00:00Z'};
type Req={path:string;method:string;body:string|null};
type Invoke={cmd:string;args:{request?:Req;owner?:string;registration?:{id:string}}};
const local=(page:Page)=>page.getByRole('region',{name:'本机通知'});
const rules=(page:Page)=>page.getByRole('region',{name:'提醒规则',exact:true});
const devices=(page:Page)=>page.getByRole('region',{name:'提醒设备',exact:true});
async function fixture(page:Page,{theme='simple',existingDevices=[] as ReminderDevice[]}={}){
 await page.clock.setFixedTime(fakeTime);
 let prefs:ReminderPreferences={...defaults},list=[...existingDevices];
 let permission:boolean|null=true,enabled=false,statusError=false,prefsError=false,devicesError=false,conflict=false,revokeError=false;
 let statusWait:Promise<void>|undefined;
 const requests:Req[]=[],actions:string[]=[];
 const reply=(data:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(data)});
 function status():ReminderNativeStatus{return {enabled,permission,deviceId:enabled?id:null,owner:enabled?user.id:null,platform:'WINDOWS'};}
 async function api(req:Req){
  const {path,method}=req;
  if(path==='/api/auth/config')return reply({registrationEnabled:false});
  if(path==='/api/auth/refresh')return reply({accessToken:'synthetic-reminders-session',expiresInSeconds:3600,user});
  if(path==='/api/reflection/preferences')return reply({dailyEnabled:false,dailyTime:'22:00',weeklyEnabled:false,weeklyTime:'21:00',weekDay:7,version:1});
  if(path==='/api/dashboard/today')return reply({date,tasks:[],total:0,completed:0,actualSeconds:0,plannedMinutes:0});
  if(path.startsWith('/api/reminders'))requests.push(req);
  if(path==='/api/reminders/preferences'){
   if(method==='PUT'){
    if(conflict)return reply({message:'提醒设置已在其他设备修改，请重新读取后再保存。'},409);
    prefs={...JSON.parse(req.body!),version:(prefs.version??0)+1};
   }else if(prefsError)return reply({message:'规则暂不可读'},503);
   return reply(prefs);
  }
  if(path==='/api/reminders/devices'){
   if(method==='POST'){
    const expiresAt='2026-12-29T04:00:00Z';
    list=[{id,platform:'WINDOWS',label:'合成本机',enabled:true,expiresAt,lastSeenAt:null},...list];
    return reply({id,expiresAt,token:'synthetic-marker-not-a-credential'});
   }
   return devicesError?reply({message:'设备列表暂不可读'},503):reply(list);
  }
  if(path.startsWith('/api/reminders/devices/')&&method==='DELETE'){
   if(revokeError)return reply({message:'服务器暂未关闭该设备'},409);
   list=list.map(item=>item.id===path.split('/').at(-1)?{...item,enabled:false}:item);return reply({});
  }
  if(path==='/api/daily/reminders')return reply({enabled:false,includePlans:true,includeTodos:true,showOverdue:true,lookAheadDays:3,version:null});
  if(path==='/api/daily/summary')return reply({date,plan:{today:0,upcoming:0,overdue:0},todo:{today:0,upcoming:0,overdue:0}});
  if(path==='/api/daily/items')return reply({content:[],page:0,size:20,totalPages:0,totalElements:0});
  return reply([]);
 }
 await page.route('**/api/**',route=>route.abort());
 await page.exposeBinding('pcSystemReminder',async(_,inv:Invoke)=>{
  const {cmd,args}=inv;
  if(cmd==='desktop_info')return {version:'0.1.30',serverUrl:server,updatesEnabled:false};
  if(cmd==='desktop_request')return api(args.request!);
  if(cmd==='reminder_status'){
   if(statusWait)await statusWait;
   if(statusError)throw new Error('本机状态读取失败');
   return status();
  }
  if(cmd==='reminder_enable'){
   actions.push(cmd);expect(args.owner).toBe(user.id);expect(args.registration?.id).toBe(id);
   enabled=true;return status();
  }
  if(cmd==='reminder_clear'){actions.push(cmd);enabled=false;return null;}
  if(cmd.startsWith('reminder_'))actions.push(cmd);
  return null;
 });
 await page.addInitScript(({server,user,theme})=>{
  localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(server)}:${user.id}`,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
  const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;pcSystemReminder:(r:Invoke)=>Promise<unknown>};
  w.isTauri=true;w.__TAURI_INTERNALS__={invoke:(cmd:string,args:Invoke['args'])=>w.pcSystemReminder({cmd,args:args??{}})};
 },{server,user,theme});
 async function home(){await page.goto('/#/');await expect(page.getByRole('button',{name:/系统提醒验收.*退出/})).toBeVisible();}
 async function open(){
  await page.locator('.desktop-navigation').getByRole('button',{name:'更多',exact:true}).click();
  await page.getByRole('dialog',{name:'更多功能'}).getByRole('link',{name:'系统提醒',exact:true}).click();
  await expect(page.getByRole('heading',{name:'系统通知与事项提醒'})).toBeVisible();
 }
 return {home,open,requests,actions,holdStatus:()=>{
  let release=()=>{};statusWait=new Promise<void>(r=>{release=r;});return ()=>{statusWait=undefined;release();};
 },permission:(value:boolean|null)=>{permission=value;},fail:(which:Partial<Record<'status'|'prefs'|'devices'|'conflict'|'revoke',boolean>>)=>{
  statusError=which.status??statusError;prefsError=which.prefs??prefsError;devicesError=which.devices??devicesError;conflict=which.conflict??conflict;revokeError=which.revoke??revokeError;
 }};
}
const allow=(page:Page)=>local(page).getByRole('button',{name:'开启本设备提醒'});
const readLocal=(page:Page)=>local(page).getByRole('button',{name:/读取本机状态|刷新本机状态/});

test('PC system reminders keeps local permission states and switches only the synthetic device',async({page},info)=>{
 const f=await fixture(page);await f.home();
 const release=f.holdStatus();f.fail({status:true});await f.open();
 await expect(local(page).getByText('正在读取…')).toHaveCount(2);
 await expect(local(page).getByText('本机未开启')).toHaveCount(0);await expect(allow(page)).toBeDisabled();
 await expect(rules(page).getByLabel('提前分钟')).toHaveValue('5');
 await rules(page).getByLabel('提前分钟').fill('12');
 release();await expect(local(page).getByRole('alert')).toContainText('本机状态读取失败');
 await expect(local(page).getByText('尚未获得本机状态')).toBeVisible();
 f.fail({status:false});f.permission(null);await readLocal(page).click();
 await expect(local(page).getByText('许可状态未知')).toBeVisible();
 await expect(local(page).getByText('本机未开启')).toBeVisible();
 f.permission(false);await readLocal(page).click();
 await expect(local(page).getByText('未允许通知',{exact:true})).toBeVisible();await expect(allow(page)).toBeDisabled();
 expect(f.actions).toHaveLength(0);
 f.permission(true);await readLocal(page).click();await expect(allow(page)).toBeEnabled();
 const box=await rules(page).getByRole('checkbox',{name:'提前提醒',exact:true}).boundingBox();
 expect(box?.width).toBeLessThanOrEqual(22);expect(box?.height).toBeLessThanOrEqual(22);
 await expect(allow(page)).toHaveClass(/\bprimary\b/);
 await expect(readLocal(page)).not.toHaveClass(/\bprimary\b/);
 const nativeHeight=(await local(page).boundingBox())!.height;
 expect(nativeHeight).toBeLessThanOrEqual(150);
 const layout=await rules(page).locator('.pc-reminder-rule').evaluateAll(rows=>rows.map(row=>{
   const input=row.querySelector('input:not([type=checkbox])');
   return {height:row.getBoundingClientRect().height,inputX:input?.getBoundingClientRect().x};
 }));
 expect(layout).toHaveLength(3);
 expect(layout[0].inputX).toBeDefined();
 expect(Math.abs(layout[0].inputX!-layout[2].inputX!)).toBeLessThanOrEqual(2);
 expect(layout[1].height).toBeLessThanOrEqual(49);
 await expect(page.locator('.pc-reminder-page-head').getByRole('link',{name:'站内提醒设置'})).toBeInViewport();
 await page.screenshot({path:info.outputPath('reminders-desktop.png'),fullPage:true});
 await allow(page).click();
 await expect(local(page).getByText('本机已开启',{exact:true})).toBeVisible();
 await expect(local(page).getByText('云端授权：已授权',{exact:false})).toBeVisible();
 await expect(rules(page).getByLabel('提前分钟')).toHaveValue('12');
 await expect(rules(page).getByText('有未保存的修改')).toBeVisible();
 expect(f.requests.filter(r=>r.method==='POST').map(r=>r.path)).toEqual(['/api/reminders/devices']);
 f.permission(false);await readLocal(page).click();
 await expect(local(page).getByText('未允许通知',{exact:true})).toBeVisible();
 await local(page).getByRole('button',{name:'关闭本设备提醒'}).click();
 await expect(local(page).getByText('本机未开启',{exact:true})).toBeVisible();
 expect(f.actions).toEqual(['reminder_enable','reminder_clear']);
 expect(f.requests.filter(r=>r.method==='DELETE').map(r=>r.path)).toEqual([`/api/reminders/devices/${id}`]);
 expect(f.requests.filter(r=>r.method==='PUT')).toHaveLength(0);
});

test('PC reminder rules handle independent reads, conflicts and explicit reload without enabling the device',async({page})=>{
 const f=await fixture(page);f.fail({prefs:true,devices:true});await f.home();await f.open();
 const panel=rules(page),list=devices(page);
 await expect(panel.getByRole('alert')).toHaveText('规则暂不可读');
 await expect(panel.getByRole('button',{name:'保存提醒规则'})).toHaveCount(0);
 await expect(list.getByRole('alert')).toHaveText('设备列表暂不可读');
 await expect(list.getByText('尚未开启任何提醒设备。')).toHaveCount(0);
 await expect(local(page).getByText('本机未开启',{exact:true})).toBeVisible();
 f.fail({prefs:false,devices:false});await panel.getByRole('button',{name:'重试读取规则'}).click();
 await expect(list.getByRole('alert')).toHaveText('设备列表暂不可读');
 await list.getByRole('button',{name:'重试读取设备'}).click();await expect(list.getByText('尚未开启任何提醒设备。')).toBeVisible();
 await panel.getByLabel('提前分钟').fill('12');
 await panel.getByLabel('提前提醒',{exact:true}).check();
 await panel.getByLabel('到点提醒',{exact:true}).check();
 await panel.getByRole('button',{name:'选择每日收尾时间'}).click();
 const timeDialog=page.getByRole('dialog',{name:'每日收尾时间'});
 await expect(timeDialog.getByRole('listbox',{name:'小时'})).toBeFocused();
 await timeDialog.getByRole('button',{name:'18:00'}).click();
 await timeDialog.getByRole('button',{name:'应用时间'}).click();
 await panel.getByLabel('待办收尾提醒',{exact:true}).check();
 f.fail({conflict:true});const submit=panel.getByRole('button',{name:'保存提醒规则'});
 await submit.click();await expect(panel.getByRole('alert')).toContainText('其他设备修改');
 await expect(panel.getByLabel('提前分钟')).toHaveValue('12');await expect(panel.getByRole('textbox',{name:'每日收尾时间',exact:true})).toHaveValue('18:00');
 page.once('dialog',d=>d.dismiss());await panel.getByRole('button',{name:'重新读取规则'}).click();
 await expect(panel.getByLabel('提前分钟')).toHaveValue('12');
 page.once('dialog',d=>d.accept());await panel.getByRole('button',{name:'重新读取规则'}).click();
 await expect(panel.getByLabel('提前分钟')).toHaveValue('5');
 await panel.getByLabel('提前分钟').fill('10');f.fail({conflict:false});
 await submit.click();await expect(panel.getByRole('status')).toContainText('提醒规则已保存');
 const writes=f.requests.filter(r=>r.method==='PUT').map(r=>JSON.parse(r.body!));
 expect(writes).toHaveLength(2);expect(writes[0]).toMatchObject({version:4,advanceEnabled:true,advanceMinutes:12,startEnabled:true,todoEnabled:true,todoTime:'18:00'});
 expect(writes[1]).toMatchObject({version:4,advanceMinutes:10});
 await expect.poll(()=>f.actions).toEqual(['reminder_refresh']);expect(f.requests.filter(r=>r.method==='POST')).toHaveLength(0);
});

test('Starbound Windows reminder time uses minutes and explicit apply',async({page},info)=>{
 const f=await fixture(page,{theme:'stars'});await f.home();await f.open();
 const panel=rules(page),trigger=panel.getByRole('button',{name:'选择每日收尾时间'}),input=panel.getByRole('textbox',{name:'每日收尾时间',exact:true});
 const dialog=page.getByRole('dialog',{name:'每日收尾时间'});
 await trigger.click();await dialog.getByRole('button',{name:'18:00'}).click();
 await expect(dialog.locator('.star-time-head [aria-live=polite]')).toHaveText('18:00');
 await dialog.screenshot({path:info.outputPath('starbound-time-reminder.png')});
 await dialog.getByRole('button',{name:'取消'}).click();await expect(input).toHaveValue('22:30');await expect(trigger).toBeFocused();
 await trigger.click();await dialog.getByRole('button',{name:'18:00'}).click();await dialog.getByRole('button',{name:'应用时间'}).click();
 await expect(input).toHaveValue('18:00');await panel.getByRole('button',{name:'保存提醒规则'}).click();
 await expect.poll(()=>f.requests.filter(r=>r.method==='PUT').map(r=>JSON.parse(r.body!).todoTime)).toEqual(['18:00']);
});

test('Starbound select reminder devices keep full labels, pointer focus and Tab commits empty',async({page},info)=>{
 const longLabel='X'+('会议室东侧的共享提醒设备').repeat(11);
 const f=await fixture(page,{theme:'stars',existingDevices:[phone,{...phone,id:'long-device',label:longLabel}]});
 f.fail({devices:true});await f.home();await f.open();await page.setViewportSize({width:410,height:720});
 const panel=rules(page),select=panel.getByRole('combobox',{name:'通知设备'}),list=panel.getByRole('listbox',{name:'通知设备'});
 await panel.getByText('更多提醒设置',{exact:true}).click();
 await expect(select).toBeDisabled();await expect(list).toBeHidden();
 f.fail({devices:false});await devices(page).getByRole('button',{name:'重试读取设备'}).click();
 await expect(select).toBeEnabled();await select.press('x');
 const all=list.getByRole('option',{name:'各已开启设备分别提醒'}),long=list.getByRole('option',{name:longLabel,exact:true});
 await expect(select).toHaveAttribute('aria-activedescendant',(await long.getAttribute('id'))!);
 await expect(select).toBeFocused();await expect(all).toHaveAttribute('aria-selected','true');
 await expect(long).toHaveAttribute('aria-selected','false');
 await expect(long).toHaveCSS('background-color','rgb(238, 230, 250)');
 expect(await long.evaluate(el=>el.clientHeight>40&&el.scrollWidth<=el.clientWidth)).toBe(true);
 expect(await all.evaluate(el=>getComputedStyle(el,'::after').content)).toBe('""');
 expect(await list.evaluate(el=>Math.abs(el.getBoundingClientRect().width-el.previousElementSibling!.getBoundingClientRect().width))).toBeLessThanOrEqual(1);
 await list.screenshot({path:info.outputPath('starbound-device-select-410.png')});
 await select.press('Escape');await expect(select).toHaveText('各已开启设备分别提醒');
 await select.click();await long.hover();
 await expect(select).toBeFocused();await expect(select).toHaveAttribute('aria-activedescendant',(await long.getAttribute('id'))!);
 await long.click();await expect(select).toHaveText(longLabel);
 expect(await select.locator('span').evaluate(el=>el.scrollWidth>el.clientWidth&&getComputedStyle(el).textOverflow==='ellipsis')).toBe(true);
 const save=panel.getByRole('button',{name:'保存提醒规则'});
 await save.click();await expect(panel.getByRole('status')).toContainText('已保存');
 await select.press('Home');await select.press('Tab');
 await expect(list).toBeHidden();await expect(select).not.toBeFocused();await expect(select).toHaveText('各已开启设备分别提醒');
 await save.click();
 expect(f.requests.filter(r=>r.method==='PUT').map(r=>JSON.parse(r.body!).primaryDeviceId)).toEqual(['long-device',null]);
});

test('PC reminder options, authorized devices, and in-app deep link work in a narrow window',async({page},info)=>{
 const f=await fixture(page,{existingDevices:[phone,closed,expired]});await f.home();await f.open();
 const panel=rules(page),list=devices(page),settings=panel.getByText('更多提醒设置',{exact:true});
 await expect(panel.getByRole('heading',{name:'免打扰',exact:true})).toBeHidden();
 await page.setViewportSize({width:385,height:680});
 await expect(page.locator('.pc-reminder-page-head').getByRole('link',{name:'站内提醒设置'})).toBeInViewport();
 await settings.focus();await page.keyboard.press('Enter');
 await expect(panel.getByRole('heading',{name:'免打扰',exact:true})).toBeVisible();
 await panel.getByLabel('启用免打扰').check();
 await panel.getByRole('textbox',{name:'免打扰开始',exact:true}).fill('22:15');
 await panel.getByRole('textbox',{name:'免打扰结束',exact:true}).fill('06:45');
 const select=panel.getByRole('combobox',{name:'通知设备',exact:true});await select.click();
 await panel.getByRole('listbox',{name:'通知设备'}).getByRole('option',{name:'合成手机',exact:true}).click();
 await panel.getByRole('button',{name:'保存提醒规则'}).click();await expect(panel.getByRole('status')).toContainText('已保存');
 expect(f.requests.filter(r=>r.method==='PUT').map(r=>JSON.parse(r.body!))).toMatchObject([{quietEnabled:true,quietFrom:'22:15',quietUntil:'06:45',primaryDeviceId:phone.id}]);
 await expect(list.getByRole('listitem').filter({hasText:expired.label})).toContainText('已过期');
 await expect(list.getByRole('listitem').filter({hasText:closed.label}).getByRole('button')).toHaveCount(0);
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.evaluate(()=>scrollTo(0,0));
 await page.screenshot({path:info.outputPath('reminders-narrow.png'),fullPage:true});
 const revoke=list.getByRole('listitem').filter({hasText:phone.label}).getByRole('button',{name:'关闭这台设备提醒'});
 await revoke.click();const dialog=page.getByRole('dialog',{name:'关闭设备提醒？'});
 await expect(dialog).toContainText(phone.label);await expect(dialog.getByRole('button',{name:'取消'})).toBeFocused();
 await page.keyboard.press('Escape');await expect(dialog).toBeHidden();
 expect(f.requests.filter(r=>r.method==='DELETE')).toHaveLength(0);
 await revoke.click();f.fail({revoke:true});await dialog.getByRole('button',{name:'关闭设备提醒',exact:true}).click();
 await expect(dialog.getByRole('alert')).toHaveText('服务器暂未关闭该设备');
 f.fail({revoke:false});await dialog.getByRole('button',{name:'关闭设备提醒',exact:true}).click();
 await expect(list.getByRole('status').filter({hasText:'已关闭这台设备的后续提醒。'})).toBeVisible();
 await expect(list.getByRole('listitem').filter({hasText:phone.label})).toContainText('已关闭');
 expect(f.requests.filter(r=>r.method==='DELETE').map(r=>r.path)).toEqual(Array(2).fill(`/api/reminders/devices/${phone.id}`));
 await expect.poll(()=>f.actions).toEqual(['reminder_refresh']);
 await page.getByRole('link',{name:'站内提醒设置'}).click();await expect(page).toHaveURL(/#\/overview#reminder-settings$/);
 await expect(page.getByRole('button',{name:'站内提醒设置'})).toHaveAttribute('aria-expanded','true');
});

test('Star theme still has the original reminder settings and exact PC actions',async({page})=>{
 const f=await fixture(page,{theme:'stars'});await f.home();await f.open();
 await expect(page.locator('.pc-reminders')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'重新读取状态'})).toBeVisible();
 await expect(page.locator('input[type=time]').first()).toBeVisible();
 await expect(page.getByRole('button',{name:'开启本设备提醒'})).toBeEnabled();
 await expect(page.getByRole('button',{name:'申请精确提醒'})).toHaveCount(0);
 expect(f.actions).toHaveLength(0);
});

test('Windows star reminder surfaces keep synthetic permission and rule actions independent',async({page},info)=>{
 const f=await fixture(page,{theme:'stars',existingDevices:[phone,expired]});
 f.permission(false);await f.home();await f.open();
 const root=page.locator('.pc-reminders--star'),panel=rules(page),list=devices(page);
 const link=root.getByRole('link',{name:'站内提醒设置'});
 await expect(root).toBeVisible();
 await expect(local(page).getByText('未允许通知',{exact:true})).toBeVisible();
 await expect(allow(page)).toBeDisabled();
 await expect(local(page).locator('.pc-reminder-status')).toHaveCSS('background-color','rgb(245, 237, 248)');
 f.permission(true);await readLocal(page).click();
 await expect(allow(page)).toHaveCSS('background-color','rgb(83, 52, 135)');
 await expect(allow(page)).toHaveCSS('color','rgb(255, 255, 255)');
 await readLocal(page).hover();
 await expect(readLocal(page)).toHaveCSS('background-color','rgb(245, 237, 248)');
 const check=panel.getByRole('checkbox',{name:'提前提醒',exact:true});
 await page.keyboard.press('Tab');await check.focus();
 await expect(check).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await page.keyboard.press('Space');await expect(check).toBeChecked();
 await expect(check).toHaveCSS('accent-color','rgb(83, 52, 135)');
 const reflectionCheck=root.getByRole('checkbox',{name:'日复盘定时提醒'});
 await expect(reflectionCheck).toHaveCSS('width','18px');
 await expect(reflectionCheck).toHaveCSS('accent-color','rgb(83, 52, 135)');
 await panel.getByLabel('提前分钟').fill('13');
 await panel.getByRole('button',{name:'保存提醒规则'}).click();
 await expect(panel.getByRole('status')).toContainText('提醒规则已保存');
 expect(f.requests.filter(r=>r.method==='PUT').map(r=>JSON.parse(r.body!))).toEqual([expect.objectContaining({advanceEnabled:true,advanceMinutes:13,version:4})]);
 await expect(local(page).getByText('本机未开启',{exact:true})).toBeVisible();
 await expect(list.getByRole('listitem').filter({hasText:expired.label})).toContainText('已过期');
 await page.screenshot({path:info.outputPath('reminders-star-wide.png'),fullPage:true});
 await page.setViewportSize({width:410,height:720});
 await panel.getByText('更多提醒设置',{exact:true}).click();
 await expect(panel.getByRole('combobox',{name:'提醒时区'})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('reminders-star-narrow.png'),fullPage:true});
 await link.click();await expect(page).toHaveURL(/#\/overview#reminder-settings$/);
 expect(f.requests.filter(r=>['POST','DELETE'].includes(r.method))).toHaveLength(0);
});

test('ordinary star Web reminders do not acquire Windows surface or authorization controls',async({page})=>{
 await page.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),user.id);
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  const replies:Record<string,unknown>={'/api/auth/config':{registrationEnabled:false},'/api/auth/refresh':{accessToken:'synthetic-reminders-session',user},'/api/auth/me':user,'/api/reminders/preferences':defaults};
  await route.fulfill({json:replies[path]??[]});
 });
 await page.goto('/reminders');await expect(page.locator('html')).toHaveAttribute('data-ui-theme','stars');
 await expect(page.getByRole('heading',{name:'系统通知与事项提醒'})).toBeVisible();
 await expect(page.locator('.pc-reminders--star')).toHaveCount(0);
 await expect(allow(page)).toHaveCount(0);
});
