import {expect,test,type Page} from '@playwright/test';

async function open(page:Page,{path='/help',theme='simple',signedIn=true}:{path?:string;theme?:string;signedIn?:boolean}={}){
 const user={id:'01000000-0000-4000-8000-000000000001',role:'USER',email:'help@example.test',displayName:'帮助合成验收'};
 const url='https://help.example.test',json=(body:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const state={healthReads:0,available:true};
 await page.exposeBinding('pcHelpBridge',(_,cmd:string,args:{request?:{path:string}})=>{
   switch(cmd){
    case 'desktop_info':return {version:'0.1.30',serverUrl:url,updatesEnabled:false};
    case 'reminder_status':return {enabled:false};
    case 'desktop_request':switch(args.request?.path){
     case '/api/auth/config':return json({apiVersion:1,serverVersion:'0.1.26',invitationEnabled:true,registrationEnabled:false});
     case '/api/auth/refresh':return signedIn?json({accessToken:'synthetic-help-token',user}):json({},401);
     case '/api/auth/me':return signedIn?json(user):json({},401);
     case '/api/health':state.healthReads++;return state.available?json({ok:true,service:'plan-platform-api',apiVersion:1,version:'0.1.26'}):json({message:'合成服务器暂不可用'},503);
     case '/api/daily/reminders':return json({enabled:false});
     default:return json([]);
    }
    default:return null;
   }
 });
 await page.addInitScript(({id,url,theme})=>{
  localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(url)}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
  localStorage.setItem('plan-platform:release-highlights-seen',JSON.stringify([JSON.stringify(['native','0.1.30',''])]));
  const win=window as unknown as {pcHelpBridge:(cmd:string,args:unknown)=>unknown};
  Object.assign(win,{isTauri:true,__TAURI_INTERNALS__:{invoke:(cmd:string,args:unknown)=>win.pcHelpBridge(cmd,args)}});
 },{id:user.id,url,theme});
 await page.goto('/#'+path);
 return state;
}

test('PC Help separates its three versions and checks the server only on request',async({page},info)=>{
 const state=await open(page);
 await expect(page.getByRole('heading',{name:'帮助与版本',exact:true})).toBeVisible();
 const facts=page.getByRole('region',{name:'设备与服务器'});
 await expect(facts.getByText('0.1.30',{exact:true})).toHaveCount(2);
 await expect(facts.getByText('尚未检查')).toBeVisible();expect(state.healthReads).toBe(0);
 const check=facts.getByRole('button',{name:'检查服务器版本'});
 await check.click();await expect(facts.getByText('0.1.26',{exact:true})).toBeVisible();
 state.available=false;await check.click();await expect(facts.getByRole('alert')).toBeVisible();
 await expect(facts.getByText('0.1.26',{exact:true})).toHaveCount(0);
 state.available=true;await check.click();await expect(facts.getByText('0.1.26',{exact:true})).toBeVisible();
 expect(state.healthReads).toBe(3);
 for(const [label,href] of [['打开使用教学','#/learn'],['开始 3—5 分钟演示','#/help/demo'],['客户端连接与更新','#/desktop'],['反馈与诊断','#/feedback'],['查看产品介绍','#/welcome']]){
   await expect(page.getByRole('link',{name:label,exact:true})).toHaveAttribute('href',href);
 }
 await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:info.outputPath('help-start-wide.png')});
 const guide=page.locator('summary').filter({hasText:'功能指南'});
 await expect(page.getByRole('heading',{name:'跨工作区复盘'})).toBeHidden();
 await guide.focus();await page.keyboard.press('Enter');await expect(page.getByRole('heading',{name:'跨工作区复盘'})).toBeVisible();
});

test('the client and direct version links place keyboard focus at visible history, including on a narrow window',async({page},info)=>{
 await open(page,{path:'/desktop'});
 await page.getByRole('link',{name:'查看本机版本说明与历史'}).click();
 const history=page.getByRole('region',{name:'版本说明与历史'});
 await expect(page).toHaveURL(/#\/help#release-history$/);await expect(history).toBeFocused();
 await expect(history.getByRole('heading',{name:'版本说明与历史'})).toBeInViewport();
 await expect(history.getByText('当前安装',{exact:true})).toBeVisible();
 const former=history.locator('summary',{hasText:'0.1.29'});
 await expect(former).toContainText('本地体验');await former.focus();await page.keyboard.press('Enter');
 await expect(history.getByText(/桌面侧栏使用各功能独立图标/)).toBeVisible();
 await page.setViewportSize({width:430,height:700});
 await page.reload();await expect(history).toBeFocused();
 await expect(history.getByRole('heading',{name:'版本说明与历史'})).toBeInViewport();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('help-history-narrow.png')});
});

test('stars retains the existing help presentation',async({page})=>{
 await open(page,{theme:'stars'});
 await expect(page.locator('.pc-help-page')).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'先看一段本地演示'})).toBeVisible();
 await expect(page.getByRole('heading',{name:'功能与边界'})).toBeVisible();
});
