import {test,expect,type Page} from '@playwright/test';

const original='https://isolated-plan.example.test';
const user={id:'01000000-0000-4000-8000-000000000001',role:'USER',email:'client@example.test',displayName:'客户端合成验收'};
const btn=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const updatePanel=(page:Page)=>page.getByRole('region',{name:'客户端更新',exact:true});
const connection=(page:Page)=>page.getByRole('region',{name:'服务器连接',exact:true});
const optional={version:'0.1.31',notes:'合成版本说明：保留现有数据。',mandatory:false};
async function fixture(page:Page,{updates=true,mandatory=false,theme='simple',url=original}:{updates?:boolean;mandatory?:boolean;theme?:'simple'|'stars';url?:string}={}){
 const state={url,signedIn:true,target:mandatory?{...optional,mandatory:true}:null as typeof optional|null,checkError:'',downloadError:'',probeError:'',
   checks:0,downloads:0,installs:0,probes:[] as string[],saved:[] as string[],hold:null as Promise<void>|null};
 const respond=(body:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 await page.exposeBinding('pcClientApi',async(_,command:string,args:{serverUrl?:string;request?:{path:string}})=>{
   if(command==='desktop_info')return {serverUrl:state.url,version:'0.1.30',updatesEnabled:updates,updateChannel:updates?'https://updates.example.test/windows/latest.json':''};
   if(command==='desktop_check_update'){state.checks++;if(state.hold)await state.hold;if(state.checkError)throw Error(state.checkError);return state.target;}
   if(command==='desktop_download_update'){state.downloads++;if(state.hold)await state.hold;if(state.downloadError)throw Error(state.downloadError);return;}
   if(command==='desktop_install_update'){state.installs++;return;}
   if(command==='desktop_probe'){state.probes.push(args.serverUrl!);if(state.probeError)throw Error(state.probeError);return '连接成功，已识别 Spring Boot 多用户服务。';}
   if(command==='desktop_save_server'){state.saved.push(args.serverUrl!);state.url=args.serverUrl!;state.signedIn=false;return {serverUrl:state.url};}
   if(command==='reminder_status')return {enabled:false};
   if(command==='desktop_request'){
     switch(args.request?.path){
       case '/api/auth/config':return respond({apiVersion:1,serverVersion:'0.1.30',invitationEnabled:true,registrationEnabled:false});
       case '/api/auth/refresh':return state.signedIn?respond({accessToken:'synthetic-client-token',user}):respond({},401);
       case '/api/auth/me':return state.signedIn?respond(user):respond({},401);
       case '/api/daily/reminders':return respond({enabled:false});
       default:return respond([]);
     }
   }
   return null;
 });
 await page.addInitScript(({id,url,theme})=>{
   localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(url)}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
   const win=window as unknown as {pcClientApi:(cmd:string,args:unknown)=>unknown};
   Object.assign(win,{isTauri:true,__TAURI_INTERNALS__:{invoke:(cmd:string,args:unknown)=>win.pcClientApi(cmd,args)}});
 },{id:user.id,url,theme});
 await page.goto('/#/desktop');
 await expect(page.getByRole('heading',{name:'桌面客户端'})).toBeVisible();
 await expect(page.getByRole('button',{name:/客户端合成验收.*退出/})).toBeVisible();
 return state;
}

test('Windows star client preserves update consent and keeps address probes separate',async({page},info)=>{
 const f=await fixture(page,{theme:'stars'}),root=page.locator('.pc-client-page--star');
 const panel=updatePanel(page),server=connection(page),check=btn(page,'检查新版本');
 await expect(root).toBeVisible();
 await expect(check).toHaveCSS('background-color','rgb(83, 52, 135)');
 await check.hover();await expect(check).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(panel.getByRole('checkbox',{name:'自动下载更新（安装前仍需确认）'})).not.toBeChecked();
 f.target=optional;await check.click();
 await expect(panel.getByRole('heading',{name:'可更新至 0.1.31'})).toBeVisible();expect(f.downloads).toBe(0);
 await panel.getByText('查看完整更新说明',{exact:true}).press('Enter');
 await expect(panel.locator('details[open] .release-text')).toHaveText(optional.notes);
 await page.screenshot({path:info.outputPath('client-star-update-wide.png')});
 await btn(page,'测试连接').click();await expect(server.getByText(/当前地址：连接成功/)).toBeVisible();
 const edit=btn(page,'更改地址');await edit.click();
 const input=server.getByRole('textbox',{name:'服务器根地址'});
 await expect(input).toBeFocused();
 await input.fill('https://other.example.test');f.probeError='合成地址证书失败';
 await btn(page,'测试新地址').click();await expect(server.getByRole('alert')).toContainText('新地址：合成地址证书失败');
 await expect(server.getByText(/当前地址：连接成功/)).toBeVisible();
 await page.setViewportSize({width:410,height:720});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await expect(server.locator('form')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await page.screenshot({path:info.outputPath('client-star-address-narrow.png')});
 await btn(page,'取消更改').press('Enter');await expect(edit).toBeFocused();await expect(input).toBeHidden();
 await edit.click();await expect(input).toHaveValue(original);
 expect(f.probes).toEqual([original,'https://other.example.test']);expect(f.saved).toHaveLength(0);expect(f.installs).toBe(0);
});

test('Windows star mandatory update keeps history and the upgrade gate',async({page})=>{
 const f=await fixture(page,{theme:'stars',mandatory:true}),panel=updatePanel(page);
 await expect(panel.getByRole('heading',{name:'必须更新至 0.1.31'})).toBeVisible();
 const summary=panel.getByText('查看本机版本说明与历史',{exact:true});
 await summary.press('Enter');
 await expect(summary).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(panel.getByRole('region',{name:'版本说明与历史'})).toBeVisible();
 await expect(panel.getByRole('button',{name:'忽略此版本'})).toHaveCount(0);
 await page.evaluate(()=>{location.hash='/plans';});await expect(page).toHaveURL(/#\/desktop$/);
 expect(f.downloads).toBe(0);expect(f.installs).toBe(0);
});

test('PC client prioritizes version and gives a truthful offline-source and saved address state',async({page},info)=>{
 const address='https://'+'long-isolated-segment.'.repeat(5)+'example.test';
 const f=await fixture(page,{updates:false,url:address});
 const panel=updatePanel(page),server=connection(page);
 await expect(panel.getByText('0.1.30',{exact:true})).toBeVisible();
 await expect(panel.getByText('尚未配置发布源',{exact:true})).toBeVisible();
 await expect(panel.getByRole('button',{name:'检查新版本'})).toHaveCount(0);
 await expect(panel.getByRole('checkbox')).toHaveCount(0);
 await expect(panel.getByRole('link',{name:'查看本机版本说明与历史'})).toHaveAttribute('href','#/help#release-history');
 for(const link of [page.getByRole('link',{name:'返回设置',exact:true}),panel.getByRole('link',{name:'查看本机版本说明与历史'})]){
   await expect(link).toHaveCSS('align-items','center');
   await expect(link).toHaveCSS('justify-content','center');
   const offset=await link.evaluate(node=>{
     const range=document.createRange();range.selectNodeContents(node);
     const text=range.getBoundingClientRect(),box=node.getBoundingClientRect();
     return Math.max(Math.abs(text.x+text.width/2-box.x-box.width/2),Math.abs(text.y+text.height/2-box.y-box.height/2));
   });
   expect(offset).toBeLessThan(2);
 }
 const savedAddress=server.locator('code').filter({hasText:address});
 await expect(savedAddress).toHaveText(address);await expect(savedAddress).toHaveCSS('user-select','text');
 await expect(server.getByText(address,{exact:true})).toHaveCount(1);
 await expect(server.getByRole('textbox',{name:'服务器根地址'})).toBeHidden();
 await expect(server.getByText(/连接成功|已连接/)).toHaveCount(0);expect(f.checks).toBe(0);
 expect((await panel.boundingBox())!.y).toBeLessThan((await server.boundingBox())!.y);
 await page.screenshot({path:info.outputPath('client-no-source-wide.png')});
 await page.setViewportSize({width:420,height:720});
 const details=server.locator('summary');
 await details.focus();await page.keyboard.press('Enter');await expect(server.getByText(/Windows 凭据管理器/)).toBeVisible();
 const edit=btn(page,'更改地址');await edit.focus();await page.keyboard.press('Enter');
 await expect(server.getByRole('textbox',{name:'服务器根地址'})).toBeFocused();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('client-connection-narrow.png')});
});

test('PC checks, reports optional update failures, verifies a retry and never installs on cancel',async({page},info)=>{
 const f=await fixture(page),panel=updatePanel(page);
 await expect(panel.getByText('当前已是最新版本。',{exact:true})).toBeVisible();
 await expect(panel.getByRole('checkbox',{name:'自动下载更新（安装前仍需确认）'})).not.toBeChecked();
 let resume!:()=>void;
 f.hold=new Promise<void>(resolve=>{resume=resolve;});f.checkError='更新清单暂不可用，请稍后重试。';
 await panel.getByRole('button',{name:'检查新版本'}).click();
 try{await expect(panel.getByRole('button',{name:'正在检查…'})).toBeDisabled();}finally{resume();f.hold=null;}
 await expect(panel.getByRole('alert')).toContainText('更新清单暂不可用');
 f.checkError='';f.target={...optional};await panel.getByRole('button',{name:'检查新版本'}).click();
 const download=panel.getByRole('button',{name:'下载更新',exact:true});
 await expect(panel.getByRole('heading',{name:'可更新至 0.1.31'})).toBeVisible();expect(f.downloads).toBe(0);
 f.downloadError='更新包签名校验失败';await download.click();
 await expect(panel.getByRole('alert')).toContainText('更新包签名校验失败');
 const install=panel.getByRole('button',{name:'安装并重新打开'});await expect(install).toHaveCount(0);
 f.downloadError='';f.hold=new Promise<void>(resolve=>{resume=resolve;});await download.click();
 try{await expect(panel.getByText('正在下载与校验',{exact:true})).toBeVisible();}finally{resume();f.hold=null;}
 await expect(install).toBeEnabled();page.once('dialog',dialog=>dialog.dismiss());await install.click();
 expect(f.installs).toBe(0);expect(f.downloads).toBe(2);
 await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:info.outputPath('client-update-ready.png')});
});

test('PC mandatory policy retains the business gate and exposes history without an exit',async({page})=>{
 await fixture(page,{mandatory:true});
 const panel=updatePanel(page);
 await expect(panel.getByRole('heading',{name:'必须更新至 0.1.31'})).toBeVisible();
 await expect(panel.getByRole('button',{name:'忽略此版本'})).toHaveCount(0);
 await panel.getByText('查看本机版本说明与历史',{exact:true}).click();
 const history=panel.getByRole('region',{name:'版本说明与历史'});
 await expect(history).toBeVisible();
 expect(await history.locator('summary').allTextContents()).toEqual(expect.arrayContaining([
   '0.1.30 · 2026-11-19 · 正式发布','0.1.29 · 2026-11-18 · 本地体验',
   '0.1.28 · 2026-11-16 · 本地体验','0.1.27 · 2026-11-10 · 本地体验',
 ]));
 await expect(history.locator('summary').first()).toHaveText('0.1.30 · 2026-11-19 · 正式发布');
 await expect(history.getByText(/本版修复：今日页/)).toBeVisible();
 await page.evaluate(()=>{location.hash='/plans';});await expect(page).toHaveURL(/#\/desktop$/);
 await expect(panel.getByText('低于最低支持版本',{exact:false})).toBeVisible();
});

test('PC server checks the draft independently and only saves a successfully probed address',async({page})=>{
 const f=await fixture(page,{updates:false}),server=connection(page);
 const input=server.getByRole('textbox',{name:'服务器根地址'});
 const draft='https://second.example.test',newDraft='https://third.example.test';
 const edit=btn(page,'更改地址'),cancel=btn(page,'取消更改');
 await expect(input).toBeHidden();
 await btn(page,'测试连接').click();
 await expect(server.getByRole('status')).toContainText('当前地址：连接成功');
 await edit.click();await expect(input).toHaveValue(original);await expect(input).toBeFocused();
 f.probeError='证书校验失败';await input.fill(draft);await btn(page,'测试新地址').click();
 await expect(server.getByRole('alert')).toContainText('新地址：证书校验失败');await expect(input).toBeEnabled();
 await expect(server.getByRole('status')).toContainText('当前地址：连接成功');
 await btn(page,'保存并重新连接').click();
 await expect(server.getByRole('alert')).toContainText('证书校验失败');expect(f.saved).toHaveLength(0);
 f.probeError='';await btn(page,'测试新地址').click();await expect(server.getByText(/新地址：连接成功/)).toBeVisible();
 await expect(server.getByText(original,{exact:true})).toBeVisible();
 await cancel.click();await expect(input).toBeHidden();await expect(edit).toBeFocused();
 await expect(server.getByText(/新地址：连接成功/)).toHaveCount(0);expect(f.saved).toHaveLength(0);
 await edit.click();await expect(input).toHaveValue(original);
 await input.fill(newDraft);await expect(server.getByRole('status')).toHaveCount(1);
 await btn(page,'保存并重新连接').click();await expect(page).toHaveURL(/#\/login$/);
 expect(f.saved).toEqual([newDraft]);expect(f.probes).toEqual([original,draft,draft,draft,newDraft]);
});

test('star theme retains its original panels, update opt-in and server form',async({page})=>{
 await fixture(page,{theme:'stars'});
 await expect(page.locator('.desktop-grid')).toBeVisible();
 await expect(page.locator('.pc-client-page')).toHaveCount(0);
 await expect(updatePanel(page).getByRole('checkbox',{name:'自动下载更新（安装前仍需确认）'})).not.toBeChecked();
 await expect(page.locator('.desktop-grid input[type=url]')).toHaveValue(original);
});
